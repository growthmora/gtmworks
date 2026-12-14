'use client';
import { useCallback, useSyncExternalStore } from 'react';
import type { BoardCard } from '@/lib/company-board.mjs';
import { followBoard } from '@/app/board-live';
import { boardSlugOf } from '@/lib/board-slug.mjs';

// The board's read in the browser (spec #831, #834; the Kanban board #2154): the Company's Engine's own Kanban board,
// asked of gtmworks's own /api/board after the page has drawn (ADR 0030). One read for each Company is shared by
// everything on the page that shows it: the board, its list and calendar (#845), and what waits on the reader beside the
// sidebar's Inbox and in Waiting on you (#841), so one change the Engine reports is read once.
//
// The last good read stays: it is shown while the board reads again and kept when the Engine does not answer. It lives in
// this browser's memory only, never in storage, and never in a table.
//
// The board a person works on (#2162) is their own choice, kept in this browser under the Company's key and sent as
// `board` on every Kanban call. Choosing one reads it afresh; nothing is written to the Engine's own current board.
//
// The read follows the Engine live (#840): a change the Engine reports, through gtmworks's own web server
// (app/board-live.ts), reads the board again at once. While the stream is down the board reads again on a slow timer.
// A Task is what the server's board read answers (lib/company-board.mjs), one type for both. The columns, their order,
// their labels and the moves a person may ask for are the Engine's own workflow, which every read carries.
export type { BoardCard };
type Agent={id:string,name:string};
// The Company's Business lines come with every board read (#1158): the line filter offers each, Tasks or none. An answer
// that carries none (a write's answer drawn before the board read it) keeps the lines last read.
export type BoardLine={slug:string,name:string};
export type BoardColumn={key:string,label:string,icon:string,dragTarget:boolean};
export type Board={cards:BoardCard[],archivedDone?:BoardCard[],main:Agent|null,lines?:BoardLine[],columns?:BoardColumn[],manual?:Record<string,string[]>};
export type BoardRead={board:Board|null,state:'reading'|'read'|'failed'};

// A read that failed is asked again after a pause, longer each time; a good one is read again when the board's live
// stream reports a change, when the window comes back to the board, and on a slow timer while the stream is down. A
// change reported while a read is on its way reads again once that read has answered.
const againAfter=[3000,10000,30000];
const slowRead=30000;
// A border that comes due (lib/board-stale.mjs) is drawn by a read, and a quiet stream asks for none: the board reads again a
// second after the soonest one is due, never sooner than every five seconds and never later than every hour.
const dueIn=(cards:BoardCard[])=>{ const soonest=Math.min(...cards.map(card=>card.staleIn??Infinity)); return Number.isFinite(soonest)?Math.min(Math.max(soonest*1000+1000,5000),3600000):null; };

type Reader={read:BoardRead,listeners:Set<()=>void>,set:(read:BoardRead)=>void,stop?:()=>void,again?:()=>void};
type Selection={value:string,listeners:Set<()=>void>};
const kept=new Map<string,Board>();
const readers=new Map<string,Reader>();
const selections=new Map<string,Selection>();
// The week's read (#3339) is a read of its own, asked for only where Numbers draws the agents' week: it carries the stop
// time of each stopped Card and the Tasks finished this week that a person has archived, and no other part pays for them.
const readerKey=(company:string,board:string,week=false)=>`${company}\n${board}${week?'\nweek':''}`;
const storageKey=(company:string)=>`gtmworks.kanban.${company}`;
const reading=(company:string,board:string,week=false):BoardRead=>({board:kept.get(readerKey(company,board,week))??null,state:'reading'});

// The board this browser last chose for the Company, `default` when it never did. A choice is a slug the Engine reads.
function storedBoard(company:string):string {
 try { return boardSlugOf(localStorage.getItem(storageKey(company)))??'default'; } catch { return 'default'; }
}
function selectionOf(company:string):Selection {
 let selection=selections.get(company);
 if(!selection) { selection={value:typeof window==='undefined'?'default':storedBoard(company),listeners:new Set()}; selections.set(company,selection); }
 return selection;
}
/** The board this browser chose for the Company, or `default`. */
export function boardChoice(company:string):string { return selectionOf(company).value; }
/** Chooses the board this browser reads and writes, and reads it afresh. */
export function chooseBoard(company:string,slug:string) {
 const chosen=boardSlugOf(slug); if(!chosen) return;
 const selection=selectionOf(company);
 if(selection.value===chosen) return;
 selection.value=chosen;
 try { localStorage.setItem(storageKey(company),chosen); } catch { /* storage is the browser's to refuse */ }
 selection.listeners.forEach(listener=>listener());
}
/** The board this browser chose for the Company, as a part sees it change. */
export function useBoardChoice(company:string):string {
 return useSyncExternalStore(useCallback((listener:()=>void)=>{
  const selection=selectionOf(company); selection.listeners.add(listener);
  return ()=>{ selection.listeners.delete(listener); };
 },[company]),()=>selectionOf(company).value,()=>'default');
}

function readerOf(company:string,board:string,week=false):Reader {
 const key=readerKey(company,board,week);
 let reader=readers.get(key);
 if(!reader) {
  const made:Reader={read:reading(company,board,week),listeners:new Set(),set:given=>{
   const before=kept.get(key);
   const board=given.board?{...given.board,
    lines:Array.isArray(given.board.lines)?given.board.lines:before?.lines??[],
    columns:Array.isArray(given.board.columns)?given.board.columns:before?.columns??[],
    archivedDone:Array.isArray(given.board.archivedDone)?given.board.archivedDone:before?.archivedDone??[],
    manual:given.board.manual??before?.manual??{}}:null;
   const read={...given,board};
   if(read.board) kept.set(key,read.board); made.read=read; made.listeners.forEach(listener=>listener()); }};
  readers.set(key,made); reader=made;
 }
 return reader;
}

function start(company:string,board:string,week:boolean,reader:Reader) {
 let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined; let tries=0; let asking=false; let stale=false; let live=false;
 const controller=new AbortController();
 const next=(after:number)=>{ clearTimeout(timer); timer=setTimeout(ask,after); };
 function ask() {
  if(stopped) return;
  if(asking) { stale=true; return; }
  asking=true; stale=false;
  void fetch(`/api/board?company=${encodeURIComponent(company)}&board=${encodeURIComponent(board)}${week?'&week=1':''}`,{cache:'no-store',signal:controller.signal})
   // The answer is read whole either way, so a refused read leaves no response open behind it.
   .then(async response=>{ const body=await response.json().catch(()=>null) as {cards?:unknown,archivedDone?:unknown,main?:Agent|null,lines?:unknown,columns?:unknown,manual?:unknown}|null; return response.ok?body:null; },()=>null)
   .then(body=>{
    asking=false;
    if(stopped) return;
    if(body&&Array.isArray(body.cards)) {
     tries=0; reader.set({board:{cards:body.cards as BoardCard[],main:body.main??null,...Array.isArray(body.lines)?{lines:body.lines as BoardLine[]}:{},
      ...Array.isArray(body.archivedDone)?{archivedDone:body.archivedDone as BoardCard[]}:{},
      ...Array.isArray(body.columns)?{columns:body.columns as BoardColumn[]}:{},...body.manual&&typeof body.manual==='object'?{manual:body.manual as Record<string,string[]>}:{}},state:'read'});
     const due=dueIn(body.cards as BoardCard[]);
     if(stale) ask(); else if(live) { clearTimeout(timer); if(due!==null) next(due); } else next(due===null?slowRead:Math.min(slowRead,due));
     return;
    }
    reader.set({board:kept.get(readerKey(company,board,week))??null,state:'failed'});
    next(againAfter[Math.min(tries++,againAfter.length-1)]);
   });
 }
 const back=()=>{ if(document.visibilityState==='visible') ask(); };
 reader.again=ask;
 ask();
 const unfollow=followBoard(company,board,{changed:()=>ask(),live:on=>{ live=on; if(!on&&!asking&&!tries) next(slowRead); }});
 window.addEventListener('focus',ask); document.addEventListener('visibilitychange',back);
 return ()=>{ stopped=true; reader.again=undefined; clearTimeout(timer); controller.abort(); unfollow(); window.removeEventListener('focus',ask); document.removeEventListener('visibilitychange',back); };
}

// The first part that shows a Company's board starts its read, and the last one to go stops it; one that comes later
// starts from the read as it stands. A read starts afresh each time, from the last good read kept.
// No Company (a part drawn outside one) reads nothing.
function subscribe(company:string,board:string,week:boolean,listener:()=>void) {
 if(!company) return ()=>{};
 const reader=readerOf(company,board,week);
 reader.listeners.add(listener);
 if(!reader.stop) { reader.read=reading(company,board,week); reader.stop=start(company,board,week,reader); }
 return ()=>{
  reader.listeners.delete(listener);
  if(reader.listeners.size) return;
  reader.stop?.(); reader.stop=undefined; readers.delete(readerKey(company,board,week));
 };
}

const serverRead:BoardRead={board:null,state:'reading'};

/** The `board` of a request, read as it is sent: every Kanban call carries it (#2162). */
export const boardQuery=(company:string)=>`board=${encodeURIComponent(boardChoice(company))}`;

// A change the board's live stream does not report, made on this page (a Business line made in Settings, #1158), reads
// the Company's board again at once where a part shows it; a part that starts later reads afresh anyway. `board` names the
// board the change was made on, when an answer may come after a switch (#3103): another board's read is left as it is.
export function rereadBoard(company:string,board:string=boardChoice(company)) {
 for(const key of [readerKey(company,board),readerKey(company,board,true)]) readers.get(key)?.again?.();
}

// `accept` takes the board a write answered with (#836): it is a read like any other, for every part that shows it.
// `week` reads the week's own extras too (#3339), for the Numbers page's agents' week alone.
export function useBoard(company:string,week=false):BoardRead&{accept:(board:Board)=>void} {
 const board=useBoardChoice(company);
 const read=useSyncExternalStore(useCallback((listener:()=>void)=>subscribe(company,board,week,listener),[company,board,week]),()=>readerOf(company,board,week).read,()=>serverRead);
 const accept=useCallback((made:Board)=>readerOf(company,board).set({board:made,state:'read'}),[company,board]);
 return {...read,accept};
}

/**
 * The Cards of the Company's board that wait on the reader (#841): a question or a review they may decide, or a Card
 * given to them, in the board's order; worked out on the server for each read and never written anywhere. Undefined
 * while the first read is on its way; while the Engine does not answer, those of the last good read, and none when there
 * has been none. `company` empty reads nothing.
 */
export function useWaitingCards(company:string):BoardCard[]|undefined {
 const read=useBoard(company);
 if(!company) return noCards;
 // Waiting on you lists the newest first (ADR 0013): the board keeps the Engine's order, this list its own.
 if(read.board) return read.board.cards.filter(card=>card.waits?.mine).sort((a,b)=>(b.createdAt??0)-(a.createdAt??0));
 return read.state==='failed'?noCards:undefined;
}
const noCards:BoardCard[]=[];
