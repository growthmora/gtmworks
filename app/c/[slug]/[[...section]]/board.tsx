'use client';
import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { later } from '@/lib/later';
import { noChange, useHydrated } from '@/lib/hydrated';
import { useSearchParams } from 'next/navigation';
import { counted } from '@/lib/i18n.mjs';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { BoardNotMember } from '@/app/board-not-member';
import { BoardIcon } from '@/components/board-icon';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { BoardPager, columnsInSight, columnsOf, KanbanBoard, KanbanCard, KanbanColumn } from '@/components/paperclip/KanbanBoard';
import { boardAddress, cardAddress } from '@/lib/card-address.mjs';
import { isTaskId } from '@/lib/task-id.mjs';
import { opensHere } from '@/lib/opens-here';
import { canDrop, columnText, handMoves, moveTarget, refusalKey } from '@/lib/board-columns.mjs';
import { CardWindow } from '@/app/card-window';
import { boardChoice, boardQuery, chooseBoard, rereadBoard, useBoard, useBoardChoice, type BoardCard, type BoardLine } from '@/app/board-read';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import BoardSwitcher from '@/app/board-switcher';
import { BoardTabs } from '@/app/board-tabs';
import { collapsedColumns, lanesChoice, useBoards, useKept } from '@/app/board-kept';
import { useEscapeClears } from '@/app/escape-clears';
import { onNewTask } from '@/lib/new-task-key';
import { BoardCardBody,onTile, useCardLabel } from '@/app/board-card';
import { ArchivedList, useArchive } from '@/app/board-archive';
import { BulkBar, useBulk, useBulkText } from '@/app/board-bulk';
import TaskMenu, { taskCarried } from '@/app/board-menu';
import { useDelete, useDeleteText } from '@/app/board-delete';
import { useNarrowed } from '@/app/narrowed';
import { BoardFilterMenu, BoardFilters, everything, matchesSearch, shown, type BoardFilter } from '@/app/board-filters';
import { AttentionStrip, WaitsStrip } from '@/app/board-attention';
import { lineChoices, lineSlugOfKey } from '@/lib/board-lines.mjs';
import { moveCard } from '@/app/card-move';
import { useTaskSteps } from '@/app/task-steps';
import { toast } from '@/app/toast';
import '@/app/board.css';
import '@/app/kanban-look.css';
import type { MadeBoard } from './new-card';
import { compareNames } from '@/lib/arabic-search.mjs';
import { named } from '@/addons/plan-board/public/meant.mjs';
import { useTabName } from '@/app/tab-name';
import { TryAgain } from '@/app/try-again';

// New card (#836), loaded only when it is opened, so the board's first load stays small.
const NewCard=later(()=>import('./new-card'),file=>file.default);
// The board's orchestration settings (spec #2118, #2163), loaded only when an Administrator opens them.
const BoardOrchestration=later(()=>import('@/app/board-orchestration'),file=>file.default);

// The Kanban board (spec #2118, #2154; ADR 0050): the Company's Engine's own Kanban board in gtmworks's look. Its columns,
// their order, their labels and the moves a person may ask for are the Engine's own workflow, read by the browser with
// the Tasks after the page has drawn (ADR 0030); gtmworks writes no column, no order and no move rule. The last good
// read stays (app/board-read.ts): it is shown while the board reads again and kept when the Engine does not answer,
// which the board says in one line. The board follows the Engine live (#840).
//
// The hand marks the Tasks that wait on the reader (#841, app/board-card.tsx); "Waiting on you" is its own page
// (/approvals), never a column here.
//
// Archive (#842, app/board-archive.tsx): a Member who may write archives the chosen Tasks or everything shown in Done, with
// Undo; "Show archived" shows the archived Tasks in place of the columns, with their search, and Restore. Without it they
// are on no column.
//
// Several Tasks at once (#2160, app/board-bulk.tsx; the Engine's own page: selectedIds, BulkActionBar): a Member who may write
// chooses Tasks with the box on each, Shift or Ctrl with a press, or a column's select-all box, and the bulk bar acts on all
// of them with one call of the Engine's bulk route: → Todo, → Ready, Block, Unblock, Complete, Archive, a priority, an Agent.
// Dragging one chosen Task carries all of them into the column, with the same refusals a single Task gets.
//
// Delete for good (#2161, app/board-delete.tsx): an Administrator or a Manager (`manager`) alone has the Trash zone under the columns, Delete
// on the bulk bar and in the Task window's More menu, each asking once and naming what goes with the Tasks; every other Role has none of them.
//
// The Engine's own page, above and on the columns (#2156): the attention strip of the Tasks the Engine flags, search by id,
// title, description, result, latest summary, Agent or Business line (#2941, app/board-filters.tsx matchesSearch), the Agent
// and Business line filters, "Running by Agent" (the Running column grouped by Agent), Clear filters, Refresh and, for a
// Member who may write, "Start ready tasks" (one dispatcher tick now). A Task's face and
// its amber or red border come from the Engine's own read (app/board-card.tsx).
//
// A Member who may write moves a Task (#837; design-reference-card: boardMove, dragEnd, the Shift and arrow keys): carried
// with the mouse or a finger, or Shift with Left or Right, into a column the Engine's workflow offers as a drop target
// (its manual move allow-list, and drag_target not false), told with Undo where the Engine takes the Task back. A column
// it does not offer (Running or Review, where the work goes by itself; Scheduled, a person's park from the Task window)
// shows refused and says why, and a Task dropped there stays where it was. The board filters by Assignee
// and by Business line (app/board-filters.tsx, #1158); a Task made while a line is chosen is made in it, and "Archive
// everything in Done" and "Select all visible" take the Tasks the filters show. A line value no longer offered (a name that is not a
// line, whose last Task left) filters nothing.

export type { BoardCard } from '@/app/board-read';
// The Engine's own page carries its manifest's one line (plugins/kanban/dashboard/manifest.json `description`) and a `?` beside its
// board switcher that opens its Kanban docs in a new tab (dist/index.js DOCS_URL, DocsLink); the board carries both (#2941).
const kanbanDocs='https://hermes-agent.nousresearch.com/docs/user-guide/features/kanban';
type Agent={id:string,name:string};
// A move asked of the board: the Tasks that go, the one carried or under the keyboard, and the column.
type Move={ids:string[],id:string,to:string,/** The column each Task was seen in, where the move began before the board was last drawn (a drag). */seen?:ReadonlyMap<string,string>};
const taskLink=(id:string)=>document.querySelector<HTMLElement>(`#board-cols .kcard[data-card="${CSS.escape(id)}"] a`);
const intoView=(element?:Element|null)=>element?.scrollIntoView({block:'nearest',inline:'center'});

// What a board is narrowed by: the filters once the person chose one, and the search words.
type Narrowed={filter:BoardFilter|null,query:string};
const unnarrowed:Narrowed={filter:null,query:''};
const narrowedBoard=({filter,query}:{filter?:Partial<BoardFilter>|null,query?:unknown}):Narrowed=>({
 filter:typeof filter?.who==='string'&&typeof filter.line==='string'?{who:filter.who,line:filter.line}:null,query:typeof query==='string'?query:''});
// How many Tasks of a column the first drawing of a board holds: more than the tallest screen shows.
const firstTasks=30;
// The columns a new Task lands in (the Engine: Triage from its form, ready else); any other column's "+" promises nothing.
const madeIn=new Set(['triage','ready']);
// The Engine's own columns explained; one it adds later says nothing until a word is written for it.
const columnAbout:Record<string,string>={triage:'boardAboutTriage',todo:'boardAboutTodo',scheduled:'boardAboutScheduled',ready:'boardAboutReady',running:'boardAboutRunning',blocked:'boardAboutBlocked',review:'boardAboutReview',done:'boardAboutDone'};
export default function Board({company,name,slug,writer,manager=false,admin=false,me='',creating=false,plan=null}:{company:string,name:string,slug:string,writer:boolean,manager?:boolean,admin?:boolean,me?:string,creating?:boolean,plan?:string|null}) {
 const {t}=useI18n(); const b=useBulkText(); const dl=useDeleteText();
 const read=useBoard(company); const board=useBoardChoice(company);
 // The address names the board (#5171), so each has a tab and a link of its own, and Back goes to the one before: the page goes
 // there before it draws, and a card in the address opens on it (#3338). The switcher's fallback from a board deleted elsewhere wins: the
 // window follows the board the page read. An address that names none is given the board chosen last, once the router hears of it
 // (it does from the page's own script on), but for the list of the boards (`list`), which is of none.
 const asked=useSearchParams(); const askedBoard=boardSlugOf(asked.get('board')??''), listing=asked.has('list'); const hydrated=useHydrated();
 useLayoutEffect(()=>{ if(askedBoard&&askedBoard!==boardChoice(company)) chooseBoard(company,askedBoard); },[company,askedBoard]);
 useLayoutEffect(()=>{
  if(!hydrated||askedBoard||listing) return;
  const named=new URLSearchParams(location.search); named.set('board',boardChoice(company)); history.replaceState(null,'',`${location.pathname}?${named}`);
 },[company,hydrated,askedBoard,listing]);
 // The window reads and writes the board the page read has, named by the address only once they agree: never another one.
 const cardOn=askedBoard===board?askedBoard:undefined;
 // What the board starts from until the person chooses otherwise is the Engine's own (#4908; its GET /config, read with the
 // boards): its Business line, whether archived Tasks show, and whether Running is grouped by Agent, a choice this browser keeps.
 const known=useBoards(company), defaults=known?.defaults;
 // The browser tab names the board on screen (#5418), and that it is a Kanban board: a Company's first is called "Default".
 const boardName=known?.boards.find(one=>one.slug===board)?.name; useTabName(boardName&&`${boardName} · ${t('workKanban')}`);
 const start:BoardFilter=defaults?.line?{...everything,line:`line:${defaults.line}`}:everything;
 // The search words and the filters are there again when the board is come back to (#5420, app/narrowed.ts), each board's its own.
 // The words are the board's own while the live columns show, and the archived list's own while it shows: one box.
 const [{filter:picking,query},narrow]=useNarrowed('kanban',{whole:unnarrowed,read:narrowedBoard,board:{company,slug:board}}); const chosen=picking??start;
 const setQuery=(words:string)=>narrow({filter:picking,query:words}); const setFilter=(next:BoardFilter)=>narrow({filter:next,query});
 // New card is open (#836): at /work/new it opens with the page, and closing it leaves the board at its own address.
 // It is drawn by the page's script only, never in the server's answer (#1251): the server's copy was a closed dialog that
 // could still be typed in before the page was ready, and what was typed there was lost when the script drew it again.
 // Its button is held until then too, as the board's filters are (#62): a press before the script has it does nothing.
 // The column whose "+" opened New task (null when the top button did), and the element the keyboard goes back to.
 const [making,setMaking]=useState<{column?:string,opening?:number}|null>(creating&&writer?{}:null); const formFrom=useRef<HTMLElement|null>(null);
 // Each opening is a form of its own: one asked for before the last one's `close` event is in (Chrome sends it at the next
 // frame) would else redraw that shut dialog, and the late event take it away. Events of a part taken away reach nobody.
 const openings=useRef(0); const openForm=(column?:string)=>setMaking({column,opening:++openings.current});
 const opener=useRef<HTMLButtonElement>(null); const [made,setMade]=useState<string|null>(null); const shownNext=useRef<string|null>(null);
 const cards=read.board?.cards??null; const main=read.board?.main??null; const lines=read.board?.lines??[];
 // The Engine's workflow, as its own read carries it: the columns, their order, their labels and the manual moves.
 const workflow=read.board?.columns?{columns:read.board.columns,manual:read.board.manual??{},archived:'archived'}:null;
 const lineValues=lineChoices(lines,cards??[]);
 const filter:BoardFilter=lineValues.some(choice=>choice.key===chosen.line)?chosen:{...chosen,line:'all'};
 const lanes=useKept(lanesChoice,company)??defaults?.lanes??true; const setLanes=(on:boolean)=>lanesChoice.write(company,on);
 const filtered=filter.who!=='all'||filter.line!=='all'||!!query.trim();
 const drawn=named((cards??[]).filter(card=>shown(card,filter)),query,matchesSearch);
 // A board that has just been read draws each column's first Tasks at once, more than a screen holds, and the rest right after
 // (#5319): a year's finished Tasks do not keep the open ones waiting. Everything else counts and reaches them all from the start.
 const whole=useDeferredValue(cards!==null,false); const atFirst=(list:BoardCard[])=>whole?list:list.slice(0,firstTasks);
 // The columns this browser keeps collapsed (#4908): their Tasks are out of sight, so no act on a selection reaches them.
 const collapsed=useKept(collapsedColumns,company); const inView=drawn.filter(card=>!collapsed.includes(card.column));
 // The person changed the search words or a filter (#4979): where no column in sight has a match, the first that has one comes
 // into view, so "No tasks match" never stands alone while the match is columns away, as on a phone, one column wide. The
 // focus stays where it is, and a collapsed column counts only when every match is in one.
 const searchChanged=useRef(false);
 useEffect(()=>{
  if(!searchChanged.current||!cards) return; searchChanged.current=false; if(!filtered) return;
  const matched=new Set((inView.length?inView:drawn).map(card=>card.column)); const scroller=document.getElementById('board-cols'); if(!scroller) return;
  if(columnsInSight(scroller).some(column=>matched.has(column.dataset.column??''))) return;
  const first=columnsOf(scroller).find(column=>matched.has(column.dataset.column??''));
  intoView(first?.querySelector('.kcard')??first);
 });
 const pickFilter=(next:BoardFilter)=>{ searchChanged.current=true; setFilter(next); };
 const flipColumn=(column:string)=>collapsedColumns.write(company,collapsed.includes(column)?collapsed.filter(one=>one!==column):[...collapsed,column]);
 const accept=(answer:{at?:unknown,orchestrator?:unknown,cards?:unknown,main?:Agent|null,lines?:unknown,columns?:unknown,manual?:unknown})=>{ if(Array.isArray(answer.cards)) read.accept({cards:answer.cards as BoardCard[],main:answer.main??null,
  ...answer.orchestrator!==undefined?{orchestrator:answer.orchestrator as {auto:boolean}|null}:{},
  ...Array.isArray(answer.lines)?{lines:answer.lines as BoardLine[]}:{},...Array.isArray(answer.columns)?{columns:answer.columns as import('@/app/board-read').BoardColumn[]}:{},
  ...answer.manual&&typeof answer.manual==='object'?{manual:answer.manual as Record<string,string[]>}:{}},answer.at); };
 // The Tasks chosen for the bulk bar (#2160), and the one the last press chose, where Shift's range starts. Archive (#842): the
 // archived list in place of the columns with its search, and how many Tasks are archived once the list has said. `version`
 // reads the list again after a change.
 const [picked,setSelected]=useState<Set<string>>(()=>new Set()); const [anchor,setAnchor]=useState<string|null>(null);
 // A Task that left the board (archived, moved out of reach) or that a filter or a collapsed column hides is no longer chosen, so an act never reaches
 // a Task the bar's count does not show.
 const selected=new Set([...picked].filter(id=>inView.some(card=>card.id===id)));
 const filterMenu=useRef<HTMLButtonElement>(null);
 const [archivedChoice,setShowArchived]=useState<boolean|null>(null); const showArchived=archivedChoice??false;
 // Where the Engine shows archived Tasks at first, their list starts under the board, which stays (#3189, #4908).
 const archivedUnder=archivedChoice===null&&!!defaults?.archived; const archivedOn=showArchived||archivedUnder; const [searching,setSearching]=useState(false);
 const [archivedTotal,setArchivedTotal]=useState<number|null>(null); const [version,setVersion]=useState(0); const searchField=useRef<HTMLInputElement>(null);
 // A selection belongs to the board it was made on (#2162): another board starts with nothing selected and its own rows.
 // eslint-disable-next-line react-hooks/set-state-in-effect -- the chosen board is an external store, so its change resets the page's own tools
 useEffect(()=>{ setSelected(new Set()); setAnchor(null); setShowArchived(null); setSearching(false); setVersion(0); },[board]);
 // The board's orchestration settings, opened only by an Administrator (#2163). The server refuses every other Role.
 const [orchestrating,setOrchestrating]=useState(false); const orchOpener=useRef<HTMLButtonElement>(null);
 const archiving=useArchive({company,cards:cards??[],onBoard:accept,onChange:()=>setVersion(now=>now+1)});
 useEffect(()=>{ if(searching) searchField.current?.focus(); },[searching]);
 const toggleArchived=()=>{ setShowArchived(!archivedOn); setSearching(!!query.trim()); setSelected(new Set()); archiving.clearLeft(); bulk.clearLeft(); deleting.clearLeft(); };
 // Clear filters, as the Engine's own page does it: the search words, the Agent, the Business line and the archived list.
 const cleared=filter.who==='all'&&filter.line==='all'&&!query&&!showArchived;
 const clearAll=()=>{ narrow({filter:everything,query:''}); setSearching(false); if(showArchived) { setShowArchived(false); setSelected(new Set()); archiving.clearLeft(); deleting.clearLeft(); } };
 // Start ready tasks: one dispatcher tick on the Engine now (POST /api/board/dispatch), on the board chosen at the press
 // (#3103): the board is read when the button is pressed, never when the answer comes, and the answer reads that board
 // again only, so an answer after a switch neither moves the choice nor draws the old board. One press at a time on each board.
 const [attentionHidden,setAttentionHidden]=useState(false);
 // Refresh reads what is shown again: the board, or the archived list.
 const refresh=()=>{ if(archivedOn) setVersion(now=>now+1); if(!showArchived) rereadBoard(company); };
 const nudging=useRef(new Set<string>());
 const nudge=async()=>{
  const pressed=boardChoice(company);
  if(nudging.current.has(pressed)) return; nudging.current.add(pressed);
  try {
   const response=await fetch(`/api/board/dispatch?board=${encodeURIComponent(pressed)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company})}).catch(()=>null);
   // A board the Engine no longer has (deleted or archived elsewhere) started nothing, and says so in its own words; any
   // other refusal (a person no longer a Member is the guard's 404 too) keeps the general words.
   if(response?.ok) { rereadBoard(company,pressed); toast(t('boardNudged'),{icon:'bolt'}); }
   else { const answer=await response?.json().catch(()=>null) as {error?:unknown}|null; toast(t(answer?.error==='boardGone'?'boardNudgeMissing':'boardNudgeFailed'),{icon:'x'}); }
  } finally { nudging.current.delete(pressed); }
 };
 // A Task opens over the board at its own address (#835), which reloads, survives sign-in and is a link to share; opening
 // and closing it only change the address, so the board stays as it was read. A history entry it adds carries no state of
 // its own: Next.js's router takes one with its own state for its own navigation and would not follow the address.
 const opened=asked.get('card'); const open=isTaskId(opened)?opened:null;
 const cardHref=(id:string)=>cardAddress(slug,id,board);
 const steps=useTaskSteps(open,boardAddress(slug,board),board); const showCard=(id:string)=>steps.show(cardHref(id));
 const openCard=(event:MouseEvent<HTMLAnchorElement>,id:string)=>{
  // Shift or Ctrl with a press chooses a Task of the board instead of opening it, as the Engine's own page does (#2160); an archived
  // Task's link keeps its own modified clicks.
  if(writer&&(event.shiftKey||event.ctrlKey||event.metaKey)&&drawn.some(card=>card.id===id)) { event.preventDefault(); if(event.shiftKey) range(id); else toggle(id); return; }
  if(!opensHere(event,event.currentTarget)) return; event.preventDefault(); showCard(id); };
 // Another board: a step of its own, with no Task open, as the one beside the board left is not on this one (#3821). A board that is gone
 // is stepped over: its address is not one to come back to. The page sent there by it (`keeps`) looks for the address's Task there.
 const goTo=(to:string,{gone=false,keeps=false}={})=>{ const address=keeps&&open?cardAddress(slug,open,to):boardAddress(slug,to); if(gone) history.replaceState(null,'',address); else history.pushState(null,'',address); };
 const closeCard=()=>{ const id=open;
  steps.back();
  if(id) requestAnimationFrame(()=>taskLink(id)?.focus()); };
 const columnName=(column:string)=>columnText(workflow,column);
 // What a column means, in its name's tooltip and under a press (#4908); Triage says whether the Orchestrator works on it by itself.
 const aboutColumn=(column:string)=>[columnAbout[column]?t(columnAbout[column]):'',column==='triage'&&read.board?.orchestrator?t(read.board.orchestrator.auto?'boardOrchestratorAuto':'boardOrchestratorAsked'):''].filter(Boolean).join(' ')||undefined;
 const labelOf=useCardLabel(columnName);
 const bulk=useBulk({company,cards:cards??[],columns:workflow?.columns??[],manual:workflow?.manual??{},columnName,onBoard:accept,refresh:()=>rereadBoard(company)});
 // Delete for good (#2161, app/board-delete.tsx): an Administrator or a Manager (`manager`) alone is given the Trash zone, the bulk bar's
 // Delete and the window's; the server refuses every other Role again. The Tasks deleted are let go of the choice, and the window of a Task
 // deleted closes.
 const deleting=useDelete({company,cards:cards??[],onBoard:accept,refresh:()=>rereadBoard(company)});
 // The answer comes back after a wait, and a link in the window may have opened another Task meanwhile: the window closes only when it
 // still shows a Task that was deleted, by the Task it shows now.
 const windowNow=useRef(open); useEffect(()=>{ windowNow.current=open; },[open]);
 const removed=(ids:string[])=>{ setSelected(now=>new Set([...now].filter(id=>!ids.includes(id)))); if(windowNow.current&&ids.includes(windowNow.current)) closeCard(); };
 // A Task carried onto the Trash zone takes every chosen Task with it when it is one of them, as a carried Task does into a column.
 const trashed=(id:string)=>deleting.ask(selected.size>1&&selected.has(id)?[...selected]:[id],removed);
 // Choosing (#2160): a Task's box or Ctrl with a press adds or takes off that Task, Shift with a press adds every Task between
 // the last one chosen and this one, in the order the columns draw them, and a column's box chooses or takes off the whole column.
 // With "Running by Agent" the Running column draws its Tasks by Agent, so a range runs in the order they are drawn.
 const order=()=>(workflow?.columns??[]).flatMap(column=>{ const list=inView.filter(card=>card.column===column.key);
  return (lanes&&column.key==='running'?laneViews(list).flatMap(lane=>lane.cards):list).map(card=>card.id); });
 const toggle=(id:string)=>{ setSelected(now=>{ const next=new Set(now); if(next.has(id)) next.delete(id); else next.add(id); return next; }); setAnchor(id); };
 const range=(id:string)=>{ const list=order(); const from=anchor?list.indexOf(anchor):-1; const to=list.indexOf(id);
  if(from<0||to<0) { setSelected(now=>new Set(now).add(id)); setAnchor(id); return; }
  const between=list.slice(Math.min(from,to),Math.max(from,to)+1);
  setSelected(now=>{ const next=new Set(now); for(const one of between) next.add(one); return next; }); setAnchor(id); };
 const toggleColumn=(column:string)=>{ const ids=drawn.filter(card=>card.column===column).map(card=>card.id); const all=ids.length>0&&ids.every(id=>selected.has(id));
  setSelected(now=>{ const next=new Set(now); for(const id of ids) { if(all) next.delete(id); else next.add(id); } return next; }); if(ids.length) setAnchor(ids[0]); };
 // What a bar act answers: the Tasks it left stay chosen, the rest are let go.
 const act=async(asked:Promise<{changed:string[],left:string[]}|null>)=>{ const done=await asked; if(done) letGo(done.changed); };
 const flipFor=(id:string)=>(event:MouseEvent<HTMLInputElement>)=>{ if(event.shiftKey) range(id); else toggle(id); };
 const clearChosen=()=>{ setSelected(new Set()); bulk.clearLeft(); deleting.clearLeft(); };
 useEscapeClears(selected.size>0&&!showArchived,clearChosen);
 // The bar goes with the choice (Clear, Escape, an act's end): a keyboard that stood on it is given the first Task chosen, where
 // that is drawn then.
 const [first]=selected; const firstChosen=useRef(''); useEffect(()=>{ if(first) firstChosen.current=first; },[first]);
 const barGone=()=>requestAnimationFrame(()=>{ if(document.activeElement===document.body) (document.querySelector<HTMLElement>(`#board-cols .kcard[data-card="${CSS.escape(firstChosen.current)}"] .kt-pick`)??document.querySelector<HTMLElement>('.bt-new'))?.focus(); });
 const chosenMoves=handMoves(workflow,inView.filter(card=>selected.has(card.id)).map(card=>card.column));
 // A move the board makes (#837): one the Engine's workflow does not allow says why at once; any other is the Engine's
 // to take, and the keyboard stays on the Task where it is drawn after.
 // `moving` holds each Task whose move is not answered yet, with where it goes and the last move asked of it meanwhile
 // (#4979): that one is made once the answer is in, or let go when the first was refused, which the board has said. Another
 // Task's move waits for none of them. `carried` is the Task last moved: a redraw in another column, which the live read
 // makes before the answer is in, takes the focus off it, and it is given back at once, for the next press.
 const moving=useRef(new Map<string,{to:string,next:Move|null}>()); const carried=useRef<string|null>(null);
 // Never taken from another Task the keyboard has gone on to.
 const focusTask=(id:string)=>{ const on=document.activeElement?.closest<HTMLElement>('#board-cols .kcard'); if(!on||on.dataset.card===id) taskLink(id)?.focus({preventScroll:true}); };
 useLayoutEffect(()=>{ if(carried.current&&document.activeElement===document.body) focusTask(carried.current); },[cards]);
 const whileUnanswered=async({ids,id,to}:Move,ask:()=>Promise<boolean>):Promise<boolean>=>{
  for(const one of ids) moving.current.set(one,{to,next:null});
  carried.current=id; let moved=false;
  try { moved=await ask(); return moved; }
  // Once the answer's board is drawn: the kept move starts from where the Task is now.
  finally { setTimeout(()=>{
   const kept=ids.flatMap(one=>moving.current.get(one)?.next??[]); for(const one of ids) moving.current.delete(one);
   if(carried.current===id) carried.current=[...moving.current.keys()].at(-1)??null;
   focusTask(id); if(moved) for(const next of kept) void makeMoveNow.current({...next,seen:undefined});
  }); }
 };
 // One chosen Task carried or moved takes every chosen Task with it (#2160), each by the rule a single Task gets: the ones the
 // workflow does not allow into the column stay where they are and are named, and when none may go the refusal is the single one.
 const together=async({ids,id,to,seen}:Move):Promise<boolean>=>{
  const chosen=ids.map(one=>cards?.find(found=>found.id===one)).filter((one):one is BoardCard=>!!one&&one.column!==to);
  const going=chosen.filter(one=>canDrop(workflow,one.column,to)); const refused=chosen.filter(one=>!canDrop(workflow,one.column,to)).map(one=>one.id);
  if(!going.length) { const first=cards?.find(found=>found.id===id); if(first&&first.column!==to) toast(t(refusalKey(workflow,first.column,to),columnName(to)),{icon:'x'}); return false; }
  const taken=going.map(one=>one.id);
  return whileUnanswered({ids:taken,id,to},async()=>{ const done=await bulk.move(taken,to,{refused,seen}); if(done) letGo(done.changed); return !!done&&done.changed.length>0; });
 };
 // After an act the Tasks it changed are let go; the ones it left stay chosen, and a Task chosen meanwhile stays too.
 const letGo=(changed:string[])=>setSelected(now=>{ const next=new Set(now); for(const id of changed) next.delete(id); return next; });
 const makeMove=async(asked:Move):Promise<boolean>=>{
  const {ids,id,to,seen}=asked; const card=cards?.find(found=>found.id===id); if(!card||!writer) return false;
  const unanswered=ids.map(one=>moving.current.get(one)).find(Boolean); if(unanswered) { unanswered.next=asked; return false; }
  if(ids.length>1) return together(asked);
  if(card.column===to) return false;
  if(!canDrop(workflow,card.column,to)) { toast(t(refusalKey(workflow,card.column,to),columnName(to)),{icon:'x'}); return false; }
  return whileUnanswered(asked,()=>moveCard({company,card:id,from:seen?.get(id)??card.column,to,t,columnName,workflow:read.board,onBoard:accept}));
 };
 const makeMoveNow=useRef(makeMove); useLayoutEffect(()=>{ makeMoveNow.current=makeMove; });
 const move=(id:string,to:string,seen?:Move['seen'])=>makeMove({ids:selected.size>1&&selected.has(id)?[...selected]:[id],id,to,seen});
 const keys=(card:BoardCard)=>(event:KeyboardEvent<HTMLAnchorElement>)=>{
  if(!event.shiftKey||!writer||(event.key!=='ArrowLeft'&&event.key!=='ArrowRight'&&event.key!=='ArrowUp'&&event.key!=='ArrowDown')) return;
  event.preventDefault();
  // A key held down asks for nothing while its Task's move is unanswered: only a press of its own is kept.
  const unanswered=moving.current.get(card.id); if(event.repeat&&unanswered) return;
  // A press steps on from where the Task is going, drawn there yet or not.
  const to=moveTarget(workflow,unanswered?.next?.to??unanswered?.to??card.column,event.key); if(to) void move(card.id,to);
 };
 // "Running by Agent" (the Engine's own page: lanes): the Running column's Tasks grouped by their Agent, the Agents in name order
 // and the Tasks with no Agent last; each Task keeps the Engine's order inside its lane.
 const laneViews=(list:BoardCard[])=>{
  const byAgent=new Map<string,{key:string,agent:BoardCard['agent'],cards:BoardCard[]}>();
  for(const card of list) { const key=card.agent?.id??''; const lane=byAgent.get(key)??{key:key||'none',agent:card.agent,cards:[]}; lane.cards.push(card); byAgent.set(key,lane); }
  return [...byAgent.values()].sort((a,b)=>!a.agent?1:!b.agent?-1:compareNames(a.agent.name,b.agent.name));
 };
 // A tile on the board (app/board-card.tsx) inside the board's own drag and keyboard moves (#837).
 const cardView=(card:BoardCard,isOverlay=false,inLane=false)=>{ const carriedAll=isOverlay&&selected.size>1&&selected.has(card.id); return <KanbanCard key={card.id} id={card.id} isOverlay={isOverlay} disabled={!writer} blocked={to=>!canDrop(workflow,card.column,to)} {...(isOverlay?{}:onTile)} role={isOverlay?undefined:'article'}
  className={`${made===card.id?'is-flash':''}${isOverlay&&carriedAll?' kcard--multi':''}`} data-card={isOverlay?undefined:card.id} data-mine={card.waits?.mine||undefined} data-stale={card.stale||undefined} aria-label={isOverlay?undefined:labelOf(card)}>
  {carriedAll?<span>{b(...counted('bulkGhost',selected.size,selected.size))}</span>:<BoardCardBody card={card} inLane={inLane} href={cardHref(card.id)} open={event=>openCard(event,card.id)} pick={writer&&!isOverlay?{chosen:selected.has(card.id),label:b('bulkPick',card.title),flip:flipFor(card.id)}:null}
   link={{draggable:false,'data-more-focus':'',tabIndex:isOverlay?-1:undefined,'aria-describedby':writer?'board-drag-hint':undefined,'aria-keyshortcuts':writer?'Shift+ArrowLeft Shift+ArrowRight':undefined,onKeyDown:isOverlay?undefined:keys(card)}}/>}
 </KanbanCard>; };
 // "T" opens New task over the board (#4908, lib/new-task-key).
 useEffect(()=>{ if(!writer||!hydrated) return; return onNewTask(()=>{ formFrom.current=opener.current; openForm(); }); },[writer,hydrated]);
 // New task while it is open (#836), drawn under the board and under the removal line alike, so a removal that a later read
 // takes back finds the form as it was left: its fields, and its create's request key, which a retry must carry (#3423).
 // Its key holds it as the same part in both, though it stands at another place among the board's parts.
 // An open page follows a changed Role (#4402): a form or a question the reader's Role no longer offers goes with it (#4468).
 // The Task just made is brought into view as its form closes: the Engine chose its column, which on a phone, one column
 // wide, is seldom the one in sight.
 const showMade=()=>{ const id=shownNext.current; shownNext.current=null; const column=cards?.find(card=>card.id===id)?.column;
  // In a collapsed column it is the column that comes into view.
  if(id) requestAnimationFrame(()=>intoView(document.querySelector(`.board-cols [data-card="${CSS.escape(id)}"]`)??document.querySelector(`.board-cols [data-column="${CSS.escape(column??'')}"]`))); };
 const newTask=writer&&making&&hydrated&&<NewCard key={`new-task-${making.opening??0}`} company={company} person={me} column={making.column} columnName={making.column&&madeIn.has(making.column)?columnName(making.column):''} line={lineSlugOfKey(filter.line)} lines={lines} removedFrom={read.state==='gone'?name:undefined}
   tasks={(cards??[]).map(card=>({id:card.id,title:card.title}))} onMade={(answer:MadeBoard)=>{ if(answer.cards) accept(answer); setMade(answer.made); shownNext.current=answer.made; }} onOpen={showCard}
   onClose={()=>{ setMaking(null); if(creating&&window.location.pathname.endsWith('/work/new')) window.history.replaceState(window.history.state,'',boardAddress(slug,board)); (formFrom.current??opener.current)?.focus({preventScroll:!!shownNext.current}); formFrom.current=null; showMade(); }}/>;
 // A person removed from the Company while the board is open (#3403): the read says they are no Member, and the board
 // says so, with the way to the Companies they still have, in place of the board it last read and its tools.
 if(read.state==='gone') return <div className="work-root"><div className="board-view">
  <h1 className="board-h1">{t('kanbanBoard')}</h1>
  <BoardNotMember name={name} className="work-error"/>
  {newTask}
 </div></div>;
 return <div className="work-root"><div className="board-view">
  {/* The board names itself once (#1780): the page's head does at every width (#3701), so this heading is not drawn
      (app/board.css). The board has one row of tools (design-reference-card: renderBoard). */}
  <h1 className="board-h1">{t('kanbanBoard')}</h1>
  {/* The board's tools sit in the Work page's head, beside its tabs (#3705; design-reference-layout: Work › Kanban's
      head): the board switcher and its docs after the tabs, then the filters, search, Show archived, Running by Agent,
      Refresh, Start ready tasks, the orchestration settings and New task at the end. On a phone the filters and toggles
      are one menu (BoardFilterMenu). The head holds their place (app/c/[slug]/[[...section]]/page.tsx `#work-head-tools`);
      the board draws them there once its script runs, as their buttons wait for it anyway. */}
  <HeadTools>
  <div className="board-tools">
   <span className="bt-lead">
    <BoardSwitcher company={company} manage={manager} plan={plan} onChanged={()=>rereadBoard(company)} onSwitch={goTo} listing={listing} listed={()=>history.replaceState(null,'',boardAddress(slug,boardChoice(company)))}/>
    <a className="ib board-docs" href={kanbanDocs} target="_blank" rel="noopener noreferrer" aria-label={t('boardDocs')} title={t('boardDocs')}><ShellIcon name="help"/></a>
   </span>
   {!writer&&<span className="board-tools__summary" role="note"><BoardIcon name="eye"/><span className="bt-summary__t">{t('boardReadOnly')}</span></span>}
   <span className="bt-desk bt-filters">{!showArchived&&<BoardFilters cards={cards??[]} lines={lines} filter={filter} onFilter={pickFilter} onClear={clearAll} cleared={cleared}/>}
    {showArchived&&!cleared&&<button type="button" className="ib" aria-label={t('boardClearFilters')} title={t('boardClearFilters')} onClick={clearAll}><ShellIcon name="x"/></button>}</span>
   {searching||query?<div className="bt-search is-open"><ShellIcon name="search"/><label className="sr-only" htmlFor="bf-q">{t(showArchived?'boardSearchArchived':'boardSearch')}</label>
    <input ref={searchField} type="search" id="bf-q" autoComplete="off" dir="auto" placeholder={t(showArchived?'boardSearchArchived':'boardSearch')} value={query} maxLength={200} onChange={event=>{ searchChanged.current=true; setQuery(event.target.value); }}
     onBlur={()=>{ if(!query) setSearching(false); }} onKeyDown={event=>{ if(event.key==='Escape'&&!query) { event.preventDefault(); setSearching(false); } }}/></div>
    :<button type="button" className="ib" aria-label={t(showArchived?'boardSearchArchived':'boardSearch')} title={t(showArchived?'boardSearchArchived':'boardSearch')} onClick={()=>setSearching(true)}><ShellIcon name="search"/></button>}
   <span className="vsep bt-desk" aria-hidden="true"/>
   <label className={`bt-check bt-desk${archivedOn?' is-on':''}`} title={t('showArchived')}><input type="checkbox" checked={archivedOn} onChange={toggleArchived}/><ShellIcon name="archive"/><span>{t('showArchived')}</span>{archivedOn&&archivedTotal!=null&&<span className="num">{archivedTotal}</span>}</label>
   {!showArchived&&<label className={`bt-check bt-desk${lanes?' is-on':''}`}><input type="checkbox" checked={lanes} onChange={()=>setLanes(!lanes)}/><ShellIcon name="team"/><span>{t('boardLanes')}</span></label>}
   <button type="button" className="ib bt-desk" aria-label={t('boardRefresh')} title={t('boardRefresh')} onClick={refresh}><ShellIcon name="regen"/></button>
   {writer&&<button type="button" className="ib bt-nudge bt-desk" onClick={()=>void nudge()}><ShellIcon name="bolt"/><span className="ib__l">{t('boardNudge')}</span></button>}
   {admin&&<button ref={orchOpener} type="button" className="ib bt-desk" aria-label={t('orchestration')} title={t('orchestration')} aria-haspopup="dialog" onClick={()=>setOrchestrating(true)}><ShellIcon name="gear"/></button>}
   <BoardFilterMenu button={filterMenu} cards={cards??[]} lines={lines} filter={filter} onFilter={pickFilter} archived={{on:archivedOn,count:archivedTotal,toggle:toggleArchived}} lanes={{on:lanes,toggle:()=>setLanes(!lanes)}}
    refresh={refresh} nudge={writer?()=>void nudge():undefined} orchestrate={admin?()=>setOrchestrating(true):undefined} onClear={clearAll} cleared={cleared}/>
   {writer&&<button ref={opener} type="button" className="btn btn--primary btn--sm bt-new" aria-haspopup="dialog" aria-label={t('newCard')} title={t('newCard')} aria-keyshortcuts="T" disabled={!hydrated} onClick={event=>{ formFrom.current=event.currentTarget; openForm(); }}><ShellIcon name="plus"/><span className="bt-new__t">{t('newCard')}</span></button>}
  </div>
  </HeadTools>
  <BoardTabs company={company} choice={board} choose={to=>{ if(to===board) return; chooseBoard(company,to); goTo(to); }}/>
  {writer&&!showArchived&&selected.size>0&&<BulkBar company={company} count={selected.size} moves={chosenMoves} columnName={columnName} busy={bulk.busy}
   working={(cards??[]).filter(card=>selected.has(card.id)&&card.column==='running').length}
   onMove={to=>void act(bulk.move([...selected],to))} onComplete={summary=>void act(bulk.move([...selected],'done',{summary}))}
   onArchive={()=>void archiving.archive([...selected],{done:()=>setSelected(new Set())})}
   onPriority={value=>void act(bulk.priority([...selected],value))} onAssign={(value,agent,reclaim)=>void act(bulk.assign([...selected],value,agent,reclaim))}
   onAll={()=>setSelected(new Set(inView.map(card=>card.id)))} onClear={clearChosen} onGone={barGone}
   onDelete={manager?()=>deleting.ask([...selected],removed):undefined} deleteLabel={dl('deleteAction')}/>}
  {bulk.left}
  {archiving.left}
  {deleting.left}
  {!showArchived&&read.state==='reading'&&!cards&&<p role="status" className="board-status">{t('boardReading')}</p>}
  {!showArchived&&read.state==='failed'&&(cards?<p role="status" className="board-status">{t('boardRefreshFailed')}</p>:<p role="alert" className="work-error"><span>{t('boardReadFailed')}</span> <TryAgain again={()=>rereadBoard(company)}/></p>)}
  {!showArchived&&cards&&!cards.length&&main&&<div className="board-bare" role="note"><span aria-hidden="true"><AgentFace agent={main.id} size={32}/></span><p>{admin?t('boardEmpty',main.name):writer?t('boardEmptyMember',main.name):t('boardEmptyReader')}</p>{writer&&<Link className="btn btn--secondary btn--sm" href={`/c/${slug}/chat`}><BoardIcon name="chat"/><span>{t('boardTalkTo',main.name)}</span></Link>}</div>}
  {!showArchived&&cards&&<WaitsStrip cards={cards} onOpen={showCard}/>}
  {!showArchived&&cards&&<AttentionStrip cards={cards} onOpen={showCard} dismissed={attentionHidden} onDismiss={()=>setAttentionHidden(true)}/>}
  {!showArchived&&writer&&<p className="sr-only" id="board-drag-hint">{t('boardDragHint')}</p>}
  {!showArchived&&<div className="board-pager"><BoardPager/></div>}
  {!showArchived&&<KanbanBoard label={t('workBoard')} busy={read.state==='reading'} board={`${company}:${board}`} drawn={!cards?'nothing':whole?'all':'first'} cards={drawn.map(card=>({id:card.id,title:card.title,column:card.column}))} columnName={columnName}
   renderOverlay={id=>{ const card=drawn.find(found=>found.id===id); return card?cardView(card,true):null; }} onMove={(id,to,_before,_at,seen)=>move(id,to,seen)} onTrash={manager?trashed:undefined} trash={{label:dl('deleteTrash'),hint:dl('deleteTrashHint'),drop:dl('deleteDropHint')}}
   carried={id=>selected.size>1&&selected.has(id)?selected:null} message={id=>drawn.filter(card=>selected.size>1&&selected.has(id)?selected.has(card.id):card.id===id).map(card=>taskCarried(company,card))}>
   {(workflow?.columns??[]).map(column=>{
    const list=drawn.filter(card=>card.column===column.key);
    return <KanbanColumn key={column.key} column={column.key} name={columnName(column.key)} count={cards?list.length:''} about={aboutColumn(column.key)} collapsed={collapsed.includes(column.key)} onCollapse={()=>flipColumn(column.key)}
     lead={writer&&list.length>0?<input type="checkbox" className="col__sel" checked={list.every(card=>selected.has(card.id))} aria-label={b('bulkColumnAll',columnName(column.key))} onChange={()=>toggleColumn(column.key)}/>:undefined}
     head={<>
      {column.key==='done'&&writer&&list.length>0&&<button type="button" className="ib ib--sm col__act" disabled={archiving.busy} aria-busy={archiving.busy||undefined} aria-label={t('boardArchiveDone',columnName(column.key))} title={t('boardArchiveAll')} onClick={()=>void archiving.archive(list.map(card=>card.id))}><ShellIcon name="archive"/></button>}
      {writer&&<button type="button" className="ib ib--sm col__act col__add" aria-haspopup="dialog" aria-label={t('ncNewIn',columnName(column.key))} title={t('ncNewIn',columnName(column.key))}
       disabled={!hydrated} onClick={event=>{ formFrom.current=event.currentTarget; openForm(column.key); }}><ShellIcon name="plus"/></button>}
     </>}>
     {lanes&&column.key==='running'?laneViews(list).map(lane=><div key={lane.key} className="lane" data-lane={lane.key}><h3 className="lane__head">{lane.agent?<AgentFace agent={lane.agent.id} size={16}/>:<span className="cw-noone" style={{'--av':'16px'} as CSSProperties} aria-hidden="true"/>}<span className="lane__name od-truncate" dir="auto">{lane.agent?.name??t('boardNoAgent')}</span><span className="lane__n num">{lane.cards.length}</span></h3>{lane.cards.map(card=>cardView(card,false,true))}</div>)
      :atFirst(list).map(card=>cardView(card))}{cards&&!list.length&&<div className="col-empty"><b>{t(filtered?'boardNoMatch':'boardEmptyColumn')}</b></div>}
    </KanbanColumn>;
   })}
  </KanbanBoard>}
  {archivedOn&&<ArchivedList key={`archived:${company}:${board}`} company={company} writer={writer} query={query} version={version} cardHref={cardHref} openCard={openCard} restore={ids=>void archiving.restore(ids)} total={setArchivedTotal}/>}
  {open&&<CardWindow key={`${company}:${board}`} company={company} cardBoard={cardOn} id={open} me={me} seen={cards?.find(card=>card.id===open)??null} writer={writer} board={cards??[]} lines={lines} columns={workflow?.columns} manual={workflow?.manual} cardHref={cardHref} fileHref={(card,file)=>`/c/${slug}/files/board/${encodeURIComponent(card)}/${encodeURIComponent(file)}?${boardQuery(company,cardOn)}`} showCard={showCard} onBoard={accept}
   archive={writer?(id,done)=>void archiving.archive([id],{done}):undefined} restore={writer?id=>archiving.restore([id]):undefined} remove={manager?(id,title,column)=>deleting.ask([id],removed,{id,title,column}):undefined} removeLabel={dl('deleteTask')} onClose={closeCard}/>}
  {writer&&archiving.confirm}
  {manager&&deleting.confirm}
  {/* A right-click on a Task (#2535, app/board-menu.tsx): the Task window's acts, or the bulk bar's on a chosen Task; a Viewer's stays the browser's. */}
  <TaskMenu company={company} writer={writer} cards={cards??[]} selected={selected} columnName={columnName} workflow={workflow} onBoard={accept} reread={()=>rereadBoard(company)}
   one={{open:showCard,select:id=>{ if(!selected.has(id)) toggle(id); },archive:id=>void archiving.archive([id]),remove:manager?id=>deleting.ask([id],removed):undefined}}
   bar={{busy:bulk.busy,move:to=>void act(bulk.move([...selected],to)),complete:async(ids,summary)=>{ const done=await bulk.move(ids,'done',{summary}); if(done) letGo(done.changed); return !!done; },
    archive:()=>void archiving.archive([...selected],{done:()=>setSelected(new Set())}),remove:manager?()=>deleting.ask([...selected],removed):undefined}}/>
 {admin&&orchestrating&&<BoardOrchestration company={company} onClose={()=>{ setOrchestrating(false); requestAnimationFrame(()=>orchOpener.current?.focus()); }}/>}
 {newTask}
 </div></div>;
}

// The Work page's head holds the board's tools (#3705): the board draws them into its place there, found once the page is
// in the browser; a head with no place (a page drawn without it) keeps them above the columns.
function HeadTools({children}:{children:ReactNode}) {
 const slot=useSyncExternalStore(noChange,()=>document.getElementById('work-head-tools'),()=>undefined);
 if(slot===undefined) return null;
 return slot?createPortal(<div className="board-view board-view--page board-view--head">{children}</div>,slot):<>{children}</>;
}
