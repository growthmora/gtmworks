'use client';
import { useCallback, useSyncExternalStore } from 'react';
import type { BoardCard } from '@/lib/company-board.mjs';
import { followBoard } from '@/app/board-live';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import { read as readRoute } from '@/lib/together.mjs';
import { readOrder, type ReadOrder } from '@/lib/read-order';

// The board's read in the browser (spec #831, #834; the Kanban board #2154): the Company's Engine's own Kanban board,
// asked of gtmworks's own /api/board after the page has drawn (ADR 0030). One read for each Company is shared by
// everything on the page that shows it: the board, its list and calendar (#845).
//
// What waits on the reader is the Company's, not that one board's (#3338): the menu's count, Waiting on you, Home and
// Numbers read every board at once through /api/board/every, one read for all of them, and Numbers' Agents' week with
// them. Each Card names its board there and opens on it. The board a person works on stays their own choice.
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
// `orchestrator` says whether the Engine breaks new Triage Tasks up by itself (#4908); null when it did not say.
export type Board={cards:BoardCard[],main:Agent|null,orchestrator?:{auto:boolean}|null,lines?:BoardLine[],columns?:BoardColumn[],manual?:Record<string,string[]>};
// `gone` (#3403): the read answered that this person is no Member of the Company (404 `boardNotFound`, app/api/board/route.ts),
// removed while the tab was open. The board it last read is dropped, not shown as the last good read.
export type BoardRead={board:Board|null,state:'reading'|'read'|'failed'|'gone'};
// Every board of the Company's Engine, read at once (#3338): the Cards of all of them, each naming its board. What waits
// on the reader and the Agents' week read this, not the one board this browser chose, so a question on another board is
// never missed. It is whole: a board that does not answer leaves the last good read standing, as the board's own read does.
export type EveryBoardRead={cards:BoardCard[]|undefined,at?:number,archivedDone?:BoardCard[],lines?:BoardLine[],columns?:BoardColumn[],manual?:Record<string,string[]>,state:'reading'|'read'|'failed'};

// A read that failed is asked again after a pause, longer each time; a good one is read again when the board's live
// stream reports a change, when the window comes back to the board, and on a slow timer while the stream is down. A
// change reported while a read is on its way reads again once that read has answered.
const againAfter=[3000,10000,30000];
const slowRead=30000;
// A read never answered (a phone changes network, a computer sleeps in the middle of it) is over at its limit and counts as
// one that failed, its answer's body included, so it is asked again (#5015). The limit is as long as the install's proxy
// waits for the server (nginx's default, scripts/install-nginx.conf), so a slow board is still read.
const answerWithin=60000;
export async function withinLimit<T>(signal:AbortSignal,read:(signal:AbortSignal)=>Promise<T>):Promise<T> {
 // One controller for both ends: `AbortSignal.any` came in Firefox 124, after the oldest this app is built for (package.json).
 const over=new AbortController();
 const ended=new Promise<never>((_,late)=>over.signal.addEventListener('abort',()=>late(over.signal.reason),{once:true}));
 const timer=setTimeout(()=>over.abort(),answerWithin); signal.addEventListener('abort',()=>over.abort(),{once:true});
 try { return await Promise.race([read(over.signal),ended]); } finally { clearTimeout(timer); }
}
// The stream opened: the board is read again only when the read it has, or the one on its way, began before the moment the
// server names, as a change may have come between them (lib/board-stream.mjs, #4510). `answered` takes when a read that is
// drawn began, and says whether it began too early for a stream that opened meanwhile.
function afterOpen(asking:()=>boolean,ask:()=>void) {
 let read=0; let waits:number|null=null;
 return {
  opened:(since:number|null)=>{ if(since===null) ask(); else if(asking()) waits=since; else if(read<since) ask(); },
  answered:(at:unknown)=>{ read=typeof at==='number'?at:0; const early=waits!==null&&read<waits; waits=null; return early; },
 };
}
// A border that comes due (lib/board-stale.mjs) is drawn by a read, and a quiet stream asks for none: the board reads again a
// second after the soonest one is due, never sooner than every five seconds and never later than every hour.
const dueIn=(cards:BoardCard[])=>{ const soonest=Math.min(...cards.map(card=>card.staleIn??Infinity)); return Number.isFinite(soonest)?Math.min(Math.max(soonest*1000+1000,5000),3600000):null; };

// `reads` is the order of the board's reads (ADR 0063): a write's answer drawn (`accept`) fences those asked before it, which
// may not hold what it saved (#4210), and so does another person signed in on this tab (`forgetBoardReads`, #3338). `at` is
// when the server began to read the board drawn now: two writes' answers may cross on their way, and the one read before it,
// a Task given another to wait for and its answer landing after the next move's, never puts the board back (#4455).
type Reader={read:BoardRead,at:number,listeners:Set<()=>void>,set:(read:BoardRead)=>void,stop?:()=>void,again?:()=>void,reads:ReadOrder};
type Selection={value:string,listeners:Set<()=>void>};
const kept=new Map<string,Board>();
// The boards a read last found this person no Member of (#3403), kept past the reader of the parts that showed it (#3423):
// a write's answer landing after the last of them has gone is refused all the same, and only a good read clears the mark.
const removed=new Set<string>();
const readers=new Map<string,Reader>();
const selections=new Map<string,Selection>();
const readerKey=(company:string,board:string)=>`${company}\n${board}`;
const storageKey=(company:string)=>`gtmworks.kanban.${company}`;
// A part drawn after a read found no Member says so again at once, until a read says otherwise.
const reading=(company:string,board:string):BoardRead=>removed.has(readerKey(company,board))?{board:null,state:'gone'}:{board:kept.get(readerKey(company,board))??null,state:'reading'};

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

function readerOf(company:string,board:string):Reader {
 const key=readerKey(company,board);
 let reader=readers.get(key);
 if(!reader) {
  const made:Reader={read:reading(company,board),at:0,listeners:new Set(),reads:readOrder(),set:given=>{
   const before=kept.get(key);
   const board=given.board?{...given.board,
    lines:Array.isArray(given.board.lines)?given.board.lines:before?.lines??[],
    columns:Array.isArray(given.board.columns)?given.board.columns:before?.columns??[],
    manual:given.board.manual??before?.manual??{},
    orchestrator:given.board.orchestrator===undefined?before?.orchestrator??null:given.board.orchestrator}:null;
   const read={...given,board};
   if(read.board) kept.set(key,read.board); made.read=read; made.listeners.forEach(listener=>listener()); }};
  readers.set(key,made); reader=made;
 }
 return reader;
}

// The answer of a read that found this person no Member, told apart from a failed read by identity.
type Answer={at?:unknown,cards?:unknown,main?:Agent|null,orchestrator?:Board["orchestrator"],lines?:unknown,columns?:unknown,manual?:unknown,error?:unknown};
const gone:Answer={};
function start(company:string,board:string,reader:Reader) {
 const key=readerKey(company,board);
 let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined; let tries=0; let asking=false; let stale=false; let live=false;
 const controller=new AbortController();
 const next=(after:number)=>{ clearTimeout(timer); timer=setTimeout(ask,after); };
 const open=afterOpen(()=>asking,()=>ask());
 function ask() {
  if(stopped) return;
  if(asking) { stale=true; return; }
  asking=true; stale=false;
  void reader.reads.take(until=>withinLimit(until,signal=>fetch(`/api/board?company=${encodeURIComponent(company)}&board=${encodeURIComponent(board)}`,{cache:'no-store',signal})
   // The answer is read whole either way, so a refused read leaves no response open behind it.
   .then(async response=>{ const body=await response.json().catch(()=>null) as Answer|null;
    return response.ok?body:response.status===404&&body?.error==='boardNotFound'?gone:null; })),controller.signal)
   .then(taken=>{
    asking=false;
    if(stopped) return;
    // Fenced while it was on its way: the Tasks a write moved are not put back where they were, another person's board is
    // not drawn, and the board is read again.
    if(!taken) { ask(); return; }
    const body=taken.answer;
    if(body&&Array.isArray(body.cards)) {
     tries=0; removed.delete(key); reader.at=typeof body.at==='number'?body.at:0; reader.set({board:{cards:body.cards as BoardCard[],main:body.main??null,...body.orchestrator!==undefined?{orchestrator:body.orchestrator}:{},...Array.isArray(body.lines)?{lines:body.lines as BoardLine[]}:{},
      ...Array.isArray(body.columns)?{columns:body.columns as BoardColumn[]}:{},...body.manual&&typeof body.manual==='object'?{manual:body.manual as Record<string,string[]>}:{}},state:'read'});
     const due=dueIn(body.cards as BoardCard[]);
     if(open.answered(body.at)||stale) ask(); else if(live) { clearTimeout(timer); if(due!==null) next(due); } else next(due===null?slowRead:Math.min(slowRead,due));
     return;
    }
    // No longer a Member: nothing kept is drawn. A read asked meanwhile is still made, and a slow timer reads again, so a
    // person added back sees the board without a reload.
    if(body===gone) { tries=0; kept.delete(key); removed.add(key); reader.set({board:null,state:'gone'}); if(stale) ask(); else next(slowRead); return; }
    // A read that fails after one found no Member keeps saying so, in a part drawn since too: nothing is known to have changed.
    if(removed.has(key)) { if(reader.read.state!=='gone') reader.set({board:null,state:'gone'}); next(slowRead); return; }
    reader.set({board:kept.get(key)??null,state:'failed'});
    next(againAfter[Math.min(tries++,againAfter.length-1)]);
   });
 }
 const back=()=>{ if(document.visibilityState==='visible') ask(); };
 reader.again=ask;
 ask();
 const unfollow=followBoard(company,board,{changed:()=>ask(),opened:open.opened,live:on=>{ live=on; if(!on&&!asking&&!tries) next(slowRead); }});
 window.addEventListener('focus',ask); document.addEventListener('visibilitychange',back);
 return ()=>{ stopped=true; reader.again=undefined; clearTimeout(timer); controller.abort(); unfollow(); window.removeEventListener('focus',ask); document.removeEventListener('visibilitychange',back); };
}

// The first part that shows a Company's board starts its read, and the last one to go stops it; one that comes later
// starts from the read as it stands. A read starts afresh each time, from the last good read kept.
// No Company (a part drawn outside one) reads nothing.
function subscribe(company:string,board:string,listener:()=>void) {
 if(!company) return ()=>{};
 const reader=readerOf(company,board);
 reader.listeners.add(listener);
 if(!reader.stop) { reader.read=reading(company,board); reader.stop=start(company,board,reader); }
 return ()=>{
  reader.listeners.delete(listener);
  if(reader.listeners.size) return;
  reader.stop?.(); reader.stop=undefined; readers.delete(readerKey(company,board));
 };
}

const serverRead:BoardRead={board:null,state:'reading'};

/** The `board` of a request, read as it is sent: every Kanban call carries it (#2162). `board` names the Card's own board
 * when the part drawn is not the board page's (#3338): a Card opened from Waiting on you or Numbers writes on its board. */
export const boardQuery=(company:string,board:string=boardChoice(company))=>`board=${encodeURIComponent(board)}`;

// A change the board's live stream does not report, made on this page (a Business line made in Settings, #1158), reads
// the Company's board again at once where a part shows it; a part that starts later reads afresh anyway. `board` names the
// board the change was made on, when an answer may come after a switch (#3103): another board's read is left as it is.
export function rereadBoard(company:string,board:string=boardChoice(company)) { readers.get(readerKey(company,board))?.again?.(); }

// `accept` takes the board a write answered with (#836): it is a read like any other, for every part that shows it.
export function useBoard(company:string):BoardRead&{accept:(board:Board,at?:unknown)=>void} {
 const board=useBoardChoice(company);
 const read=useSyncExternalStore(useCallback((listener:()=>void)=>subscribe(company,board,listener),[company,board]),()=>readerOf(company,board).read,()=>serverRead);
 // A write's answer landing after a read found the person no Member draws nothing: only a read of the board draws it again.
 // The mark outlives the reader (#3423): an answer after the last part showing the board has gone is not kept for the next.
 // An answer read before the board drawn now holds nothing newer than it: it is not drawn, and the board is read once more.
 const accept=useCallback((made:Board,at?:unknown)=>{ if(removed.has(readerKey(company,board))) return; const reader=readerOf(company,board);
  const read=typeof at==='number'?at:0; if(read&&read<reader.at) { reader.again?.(); return; }
  reader.reads.fence(); reader.at=read||reader.at; reader.set({board:made,state:'read'}); },[company,board]);
 return {...read,accept};
}

/**
 * The Cards of the Company's Engine's every board that wait on the reader (#841, #3338): a question or a review they
 * may decide, or a Card given to them, newest first (ADR 0013); worked out on the server for each read and never written
 * anywhere. Undefined while the first read is on its way, and while the Engine does not answer with nothing kept before:
 * no screen may say nothing waits when it does not know (#3338). `company` empty reads nothing.
 */
export function useWaitingCards(company:string):BoardCard[]|undefined {
 const {cards}=useEveryBoardCards(company);
 if(!company) return noCards;
 if(!cards) return undefined;
 return cards.filter(card=>card.waits?.mine).sort((a,b)=>(b.createdAt??0)-(a.createdAt??0));
}

// Every board's read (#3338): one for each Company, shared by every part that shows one. Numbers' Agents' week (#3339) asks
// each board for its stop times and its archived finished Tasks too: while a part shows the week, or the page is Numbers, the
// one read carries it and serves both (#4510), and the last answer that carried it is kept apart, so a week is never drawn
// from an answer without it. Each is followed live on the boards its answer names, as the board's own read is; a read that
// failed keeps the last good one.
type EveryReader={read:EveryBoardRead,weekRead:EveryBoardRead,listeners:Map<()=>void,boolean>,set:(read:EveryBoardRead,week:boolean)=>void,failed:()=>void,stop?:()=>void,again?:()=>void,weekWanted?:()=>void,reads:ReadOrder};
const everyReaders=new Map<string,EveryReader>();
const everyKept=new Map<string,EveryBoardRead>();
const weekKept=new Map<string,EveryBoardRead>();
const unread:EveryBoardRead={cards:undefined,state:'reading'};

function everyReaderOf(company:string):EveryReader {
 let reader=everyReaders.get(company);
 if(!reader) {
  const told=()=>made.listeners.forEach((_,listener)=>listener());
  const made:EveryReader={read:everyKept.get(company)??unread,weekRead:weekKept.get(company)??unread,listeners:new Map(),reads:readOrder(),set:(given,week)=>{
   const before=everyKept.get(company);
   const read={...given,...!given.lines&&before?.lines?{lines:before.lines}:{},...!given.columns&&before?.columns?{columns:before.columns}:{},
    ...!given.manual&&before?.manual?{manual:before.manual}:{}};
   everyKept.set(company,read); made.read=read;
   if(week) {
    const last=weekKept.get(company);
    made.weekRead={...read,...!given.archivedDone&&last?.archivedDone?{archivedDone:last.archivedDone}:{}};
    weekKept.set(company,made.weekRead);
   }
   told();
  },failed:()=>{ made.read={...made.read,state:'failed'}; made.weekRead={...made.weekRead,state:'failed'};
   if(made.read.cards) everyKept.set(company,made.read);
   if(made.weekRead.cards) weekKept.set(company,made.weekRead);
   told(); }};
  everyReaders.set(company,made); reader=made;
 }
 return reader;
}

// Numbers' own page shows the week, in parts that mount after the shell's count has asked already.
const onNumbers=()=>/^\/c\/[^/]+\/numbers(?:\/|$)/.test(window.location.pathname);

function startEvery(company:string,reader:EveryReader) {
 let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined; let tries=0; let asking=false; let stale=false; let week=false;
 const controller=new AbortController();
 const following=new Map<string,()=>void>();
 // Each board the answer names is followed live: a change on any of them reads every board again at once. A board the
 // answer no longer names is let go, so a board deleted elsewhere holds no socket or retry (#3338).
 const follow=(boards:string[])=>{
  const wanted=new Set(boards);
  for(const [board,unfollow] of following) if(!wanted.has(board)) { unfollow(); following.delete(board); }
  for(const board of boards) if(!following.has(board)) following.set(board,followBoard(company,board,{changed:()=>ask(),opened:open.opened}));
 };
 const next=(after:number)=>{ clearTimeout(timer); timer=setTimeout(ask,after); };
 const open=afterOpen(()=>asking,()=>ask());
 function ask() {
  if(stopped) return;
  if(asking) { stale=true; return; }
  asking=true; stale=false; week=onNumbers()||[...reader.listeners.values()].includes(true); 
  void reader.reads.take(until=>withinLimit(until,signal=>readRoute(`/api/board/every?company=${encodeURIComponent(company)}${week?'&week=1':''}`,{signal})
   .then(async response=>{ const body=await response.json().catch(()=>null) as {at?:unknown,cards?:unknown,archivedDone?:unknown,boards?:unknown,lines?:unknown,columns?:unknown,manual?:unknown}|null; return response.ok?body:null; })),controller.signal)
   .then(taken=>{
    asking=false;
    if(stopped) return;
    // An answer read for another person signed in on this tab is not drawn: read again (#3338).
    if(!taken) { ask(); return; }
    const body=taken.answer;
    if(body&&Array.isArray(body.cards)) {
     tries=0; const early=open.answered(body.at);
     reader.set({cards:body.cards as BoardCard[],...typeof body.at==='number'?{at:body.at}:{},...Array.isArray(body.archivedDone)?{archivedDone:body.archivedDone as BoardCard[]}:{},
      ...Array.isArray(body.lines)?{lines:body.lines as BoardLine[]}:{},
      ...Array.isArray(body.columns)?{columns:body.columns as BoardColumn[]}:{},
      ...body.manual&&typeof body.manual==='object'?{manual:body.manual as Record<string,string[]>}:{},state:'read'},week);
     follow(Array.isArray(body.boards)?body.boards.flatMap((board:{slug?:unknown})=>typeof board?.slug==='string'?[board.slug]:[]):[]);
     if(early||stale) ask(); else next(slowRead);
     return;
    }
    reader.failed();
    next(againAfter[Math.min(tries++,againAfter.length-1)]);
   });
 }
 const back=()=>{ if(document.visibilityState==='visible') ask(); };
 reader.again=ask;
 // The first part that shows the week, while the last read asked was without it.
 reader.weekWanted=()=>{ if(!week) ask(); };
 ask();
 window.addEventListener('focus',ask); document.addEventListener('visibilitychange',back);
 return ()=>{ stopped=true; reader.again=undefined; reader.weekWanted=undefined; clearTimeout(timer); controller.abort(); for(const unfollow of following.values()) unfollow(); window.removeEventListener('focus',ask); document.removeEventListener('visibilitychange',back); };
}

function subscribeEvery(company:string,week:boolean,listener:()=>void) {
 if(!company) return ()=>{};
 const reader=everyReaderOf(company);
 reader.listeners.set(listener,week);
 if(!reader.stop) reader.stop=startEvery(company,reader);
 else if(week) reader.weekWanted?.();
 return ()=>{
  reader.listeners.delete(listener);
  if(reader.listeners.size) return;
  reader.stop?.(); reader.stop=undefined; everyReaders.delete(company);
 };
}

/**
 * Every board of the Company's Engine, read once (#3338): the Cards of all of them, each naming its board in `board`, for
 * what waits on the reader, and with `week` the board's week's own reads too (#3339): each stopped Card's stop and the
 * Tasks finished this week that a person has since archived, each naming its board. Undefined Cards while the first read
 * is on its way; while the Engine does not answer, the last good read, and none when there has been none. The chosen
 * board plays no part: this is the Company's, not the one board this browser chose. `company` empty reads nothing.
 */
export function useEveryBoardCards(company:string,week=false):EveryBoardRead&{reread:()=>void} {
 const read=useSyncExternalStore(useCallback((listener:()=>void)=>subscribeEvery(company,week,listener),[company,week]),()=>everyReaderOf(company)[week?'weekRead':'read'],()=>unread);
 const reread=useCallback(()=>everyReaders.get(company)?.again?.(),[company]);
 return {...read,reread};
}

/**
 * Drops every Card a read kept and reads again (#3338): the server answers each person its own Cards, so what one account
 * read must never be drawn to the next one signed in on this tab (CWE-524). `app/company-apps-read.ts` calls it where the
 * Shell sees a different person signed in; a read still on its way for the person before is not drawn either.
 */
export function forgetBoardReads() {
 kept.clear(); removed.clear();
 for(const reader of readers.values()) { reader.reads.fence(); reader.read={board:null,state:'reading'}; reader.listeners.forEach(listener=>listener()); reader.again?.(); }
 everyKept.clear(); weekKept.clear();
 for(const reader of everyReaders.values()) { reader.reads.fence(); reader.read=unread; reader.weekRead=unread; reader.listeners.forEach((_,listener)=>listener()); reader.again?.(); }
}
const noCards:BoardCard[]=[];
