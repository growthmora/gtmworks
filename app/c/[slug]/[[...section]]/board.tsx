'use client';
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { BoardIcon } from '@/components/board-icon';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { BoardPager, KanbanBoard, KanbanCard, KanbanColumn } from '@/components/paperclip/KanbanBoard';
import { isTaskId } from '@/lib/task-id.mjs';
import { opensHere } from '@/lib/opens-here';
import { canDrop, columnText, moveTarget, refusalKey } from '@/lib/board-columns.mjs';
import { CardWindow } from '@/app/card-window';
import { boardQuery, rereadBoard, useBoard, useBoardChoice, type BoardCard, type BoardLine } from '@/app/board-read';
import BoardSwitcher from '@/app/board-switcher';
import { BoardCardBody, useCardLabel } from '@/app/board-card';
import { ArchivedList, useArchive } from '@/app/board-archive';
import { BoardFilterMenu, BoardFilters, everything, matchesSearch, shown, type BoardFilter } from '@/app/board-filters';
import { AttentionStrip } from '@/app/board-attention';
import { lineChoices, lineSlugOfKey } from '@/lib/board-lines.mjs';
import { moveCard } from '@/app/card-move';
import { toast } from '@/app/toast';
import '@/app/board.css';
import type { MadeBoard } from './new-card';

// New card (#836), loaded only when it is opened, so the board's first load stays small.
const NewCard=lazy(()=>import('./new-card'));
// The board's orchestration settings (spec #2118, #2163), loaded only when an Administrator opens them.
const BoardOrchestration=lazy(()=>import('@/app/board-orchestration'));

// The Kanban board (spec #2118, #2154; ADR 0050): the Company's Engine's own Kanban board in gtmworks's look. Its columns,
// their order, their labels and the moves a person may ask for are the Engine's own workflow, read by the browser with
// the Tasks after the page has drawn (ADR 0030); gtmworks writes no column, no order and no move rule. The last good
// read stays (app/board-read.ts): it is shown while the board reads again and kept when the Engine does not answer,
// which the board says in one line. The board follows the Engine live (#840).
//
// The hand marks the Tasks that wait on the reader (#841, app/board-card.tsx); "Waiting on you" is its own page
// (/approvals), never a column here.
//
// Archive (#842, app/board-archive.tsx): a Member who may write selects several Tasks (select mode) or everything shown
// in Done and archives them, with Undo; "Show archived" shows the archived Tasks in place of the columns, with their
// search, and Restore. Without it they are on no column.
//
// The Engine's own page, above and on the columns (#2156): the attention strip of the Tasks the Engine flags, search by id,
// title or description, the Agent and Business line filters, "Lanes by profile" (the Running column grouped by Agent),
// Clear filters, Refresh and, for a Member who may write, "Nudge dispatcher" (one dispatcher tick now). A Task's face and
// its amber or red border come from the Engine's own read (app/board-card.tsx).
//
// A Member who may write moves a Task (#837; design-reference-card: boardMove, dragEnd, the Shift and arrow keys): carried
// with the mouse or a finger, or Shift with Left or Right, into a column the Engine's workflow offers as a drop target
// (its manual move allow-list, and drag_target not false), told with Undo where the Engine takes the Task back. A column
// it does not offer (Running or Review, where the work goes by itself; Scheduled, a person's park from the Task window)
// shows refused and says why, and a Task dropped there stays where it was. The board filters by Assignee
// and by Business line (app/board-filters.tsx, #1158); a Task made while a line is chosen is made in it, and select mode
// and "Archive everything in Done" take the Tasks the filters show. A line value no longer offered (a name that is not a
// line, whose last Task left) filters nothing.

export type { BoardCard } from '@/app/board-read';
type Agent={id:string,name:string};

export default function Board({company,slug,writer,reviewer=false,admin=false,me='',creating=false}:{company:string,slug:string,writer:boolean,reviewer?:boolean,admin?:boolean,me?:string,creating?:boolean}) {
 const {t,language}=useI18n();
 const read=useBoard(company); const board=useBoardChoice(company);
 const [chosen,setFilter]=useState<BoardFilter>(everything);
 // New card is open (#836): at /work/new it opens with the page, and closing it leaves the board at its own address.
 // It is drawn by the page's script only, never in the server's answer (#1251): the server's copy was a closed dialog that
 // could still be typed in before the page was ready, and what was typed there was lost when the script drew it again.
 // Its button is held until then too, as the board's filters are (#62): a press before the script has it does nothing.
 // The column whose "+" opened New task (null when the top button did), and the element the keyboard goes back to.
 const [making,setMaking]=useState<{column?:string}|null>(creating&&writer?{}:null); const formFrom=useRef<HTMLElement|null>(null);
 const hydrated=useSyncExternalStore(()=>()=>{},()=>true,()=>false); const opener=useRef<HTMLButtonElement>(null); const [made,setMade]=useState<string|null>(null);
 const cards=read.board?.cards??null; const main=read.board?.main??null; const lines=read.board?.lines??[];
 // The Engine's workflow, as its own read carries it: the columns, their order, their labels and the manual moves.
 const workflow=read.board?.columns?{columns:read.board.columns,manual:read.board.manual??{},archived:'archived'}:null;
 const lineValues=lineChoices(lines,cards??[]);
 const filter:BoardFilter=lineValues.some(choice=>choice.key===chosen.line)?chosen:{...chosen,line:'all'};
 // The search words are the board's own while the live columns show, and the archived list's own while it shows: one box.
 const [query,setQuery]=useState('');
 const [lanes,setLanes]=useState(true);
 const filtered=filter.who!=='all'||filter.line!=='all'||!!query.trim();
 const drawn=(cards??[]).filter(card=>shown(card,filter)&&matchesSearch(card,query));
 const accept=(answer:{cards?:unknown,main?:Agent|null,lines?:unknown,columns?:unknown,manual?:unknown})=>{ if(Array.isArray(answer.cards)) read.accept({cards:answer.cards as BoardCard[],main:answer.main??null,
  ...Array.isArray(answer.lines)?{lines:answer.lines as BoardLine[]}:{},...Array.isArray(answer.columns)?{columns:answer.columns as import('@/app/board-read').BoardColumn[]}:{},
  ...answer.manual&&typeof answer.manual==='object'?{manual:answer.manual as Record<string,string[]>}:{}}); };
 // Archive (#842): select mode's chosen Cards, the archived list in place of the columns with its search, and how many
 // Cards are archived once the list has said. `version` reads the list again after a change.
 const [selected,setSelected]=useState<Set<string>|null>(null); const [focusTo,setFocusTo]=useState<'toggle'|'all'|'act'|null>(null);
 const selectToggle=useRef<HTMLButtonElement>(null); const filterMenu=useRef<HTMLButtonElement>(null); const selectAll=useRef<HTMLButtonElement>(null); const selectAct=useRef<HTMLButtonElement>(null);
 const [showArchived,setShowArchived]=useState(false); const [searching,setSearching]=useState(false);
 const [archivedTotal,setArchivedTotal]=useState<number|null>(null); const [version,setVersion]=useState(0); const searchField=useRef<HTMLInputElement>(null);
 // A selection belongs to the board it was made on (#2162): another board starts with nothing selected and its own rows.
 // eslint-disable-next-line react-hooks/set-state-in-effect -- the chosen board is an external store, so its change resets the page's own tools
 useEffect(()=>{ setSelected(null); setShowArchived(false); setQuery(''); setSearching(false); setVersion(0); },[board]);
 // The board's orchestration settings, opened only by an Administrator (#2163). The server refuses every other Role.
 const [orchestrating,setOrchestrating]=useState(false); const orchOpener=useRef<HTMLButtonElement>(null);
 const archiving=useArchive({company,cards:cards??[],onBoard:accept,onChange:()=>setVersion(now=>now+1)});
 // On a phone "Select several cards" lives in the Filter menu (#1780), so ending select mode goes back to that menu's button.
 useEffect(()=>{ const to=focusTo==='toggle'?selectToggle:focusTo==='all'?selectAll:focusTo==='act'?selectAct:null;
  const there=to?.current; if(there&&!there.getClientRects().length&&focusTo==='toggle') filterMenu.current?.focus(); else there?.focus(); },[focusTo,selected]);
 useEffect(()=>{ if(searching) searchField.current?.focus(); },[searching]);
 const startSelecting=()=>{ archiving.clearLeft(); setSelected(new Set()); setFocusTo('all'); };
 const endSelecting=()=>{ setSelected(null); setFocusTo('toggle'); };
 const flip=(id:string)=>setSelected(now=>{ if(!now) return now; const next=new Set(now); if(next.has(id)) next.delete(id); else next.add(id); return next; });
 const archiveChosen=()=>{ if(!selected?.size) return; void archiving.archive([...selected],{done:()=>setSelected(null)}); };
 const toggleArchived=()=>{ setShowArchived(!showArchived); setSearching(!!query.trim()); setSelected(null); archiving.clearLeft(); };
 // Clear filters, as the Engine's own page does it: the search words, the Agent, the Business line and the archived list.
 const cleared=filter.who==='all'&&filter.line==='all'&&!query&&!showArchived;
 const clearAll=()=>{ setFilter(everything); setQuery(''); setSearching(false); if(showArchived) { setShowArchived(false); setSelected(null); archiving.clearLeft(); } };
 // Nudge dispatcher: one dispatcher tick on the Engine now (POST /api/board/dispatch); the board reads again with the answer.
 const [attentionHidden,setAttentionHidden]=useState(false);
 // Refresh reads what is shown again: the board, or the archived list.
 const refresh=()=>{ if(showArchived) setVersion(now=>now+1); else rereadBoard(company); };
 const nudging=useRef(false);
 const nudge=async()=>{
  if(nudging.current) return; nudging.current=true;
  try {
   const response=await fetch('/api/board/dispatch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company})}).catch(()=>null);
   if(response?.ok) { rereadBoard(company); toast(t('boardNudged'),{icon:'bolt'}); } else toast(t('boardNudgeFailed'),{icon:'x'});
  } finally { nudging.current=false; }
 };
 const base=`/c/${slug}/work`; const boardPath=`${base}/kanban`;
 // A Task opens over the board at its own address (#835), which reloads, survives sign-in and is a link to share; opening
 // and closing it only change the address, so the board stays as it was read. A history entry it adds carries no state of
 // its own: Next.js's router takes one with its own state for its own navigation and would not follow the address.
 const opened=useSearchParams().get('card'); const open=isTaskId(opened)?opened:null;
 const cardHref=(id:string)=>`${boardPath}?card=${encodeURIComponent(id)}`;
 // Each Task opened from here is one step of the browser's history, so Back closes it; closing goes back over every step
 // the window took (a Task it waits for, opened from it), to the board as it was. A Task a link opened on load has no
 // step to go back over: closing it puts the board's own address in its place.
 const steps=useRef(0);
 useEffect(()=>{ const moved=()=>{ steps.current=new URLSearchParams(location.search).has('card')?Math.max(0,steps.current-1):0; };
  window.addEventListener('popstate',moved); return ()=>window.removeEventListener('popstate',moved); },[]);
 const showCard=(id:string)=>{ history.pushState(null,'',cardHref(id)); steps.current+=1; };
 const openCard=(event:MouseEvent<HTMLAnchorElement>,id:string)=>{ if(!opensHere(event,event.currentTarget)) return; event.preventDefault(); showCard(id); };
 const closeCard=()=>{ const id=open;
  if(steps.current>0) { history.go(-steps.current); steps.current=0; } else history.replaceState(null,'',boardPath);
  if(id) requestAnimationFrame(()=>document.querySelector<HTMLElement>(`#board-cols .kcard[data-card="${CSS.escape(id)}"] a`)?.focus()); };
 const columnName=(column:string)=>columnText(workflow,column,t,language==='ar');
 const labelOf=useCardLabel(columnName);
 // A move the board makes (#837): one the Engine's workflow does not allow says why at once; any other is the Engine's
 // to take, and the keyboard stays on the Task where it is drawn after.
 const moving=useRef(false);
 const move=async(id:string,to:string):Promise<boolean>=>{
  const card=cards?.find(found=>found.id===id); if(!card||!writer||selected||moving.current||card.column===to) return false;
  if(!canDrop(workflow,card.column,to)) { toast(t(refusalKey(workflow,card.column,to),columnName(to)),{icon:'x'}); return false; }
  moving.current=true;
  try { return await moveCard({company,card:id,from:card.column,to,t,columnName,workflow:read.board,onBoard:accept}); }
  finally { moving.current=false; requestAnimationFrame(()=>document.querySelector<HTMLElement>(`#board-cols .kcard[data-card="${CSS.escape(id)}"] a`)?.focus({preventScroll:true})); }
 };
 const keys=(card:BoardCard)=>(event:KeyboardEvent<HTMLAnchorElement>)=>{
  if(!event.shiftKey||!writer||(event.key!=='ArrowLeft'&&event.key!=='ArrowRight'&&event.key!=='ArrowUp'&&event.key!=='ArrowDown')) return;
  event.preventDefault();
  const to=moveTarget(workflow,card.column,event.key,language==='ar'); if(to) void move(card.id,to);
 };
 // "Lanes by profile" (the Engine's own page: lanes): the Running column's Tasks grouped by their Agent, the Agents in name order
 // and the Tasks with no Agent last; each Task keeps the Engine's order inside its lane.
 const laneViews=(list:BoardCard[])=>{
  const byAgent=new Map<string,{key:string,agent:BoardCard['agent'],cards:BoardCard[]}>();
  for(const card of list) { const key=card.agent?.id??''; const lane=byAgent.get(key)??{key:key||'none',agent:card.agent,cards:[]}; lane.cards.push(card); byAgent.set(key,lane); }
  return [...byAgent.values()].sort((a,b)=>!a.agent?1:!b.agent?-1:a.agent.name.localeCompare(b.agent.name));
 };
 // A tile on the board (app/board-card.tsx) inside the board's own drag and keyboard moves (#837).
 const cardView=(card:BoardCard,isOverlay=false)=><KanbanCard key={card.id} id={card.id} column={card.column} isOverlay={isOverlay} disabled={!writer||!!selected} blocked={to=>!canDrop(workflow,card.column,to)} role={isOverlay?undefined:'article'}
  className={`${made===card.id?'is-flash':''}${selected?' is-sel':''}`} data-card={isOverlay?undefined:card.id} data-mine={card.waits?.mine||undefined} data-stale={card.stale||undefined} aria-label={isOverlay?undefined:labelOf(card)}>
  <BoardCardBody card={card} href={cardHref(card.id)} open={event=>openCard(event,card.id)} selecting={selected?{chosen:selected.has(card.id),flip:()=>flip(card.id)}:null}
   link={{draggable:false,tabIndex:isOverlay?-1:undefined,'aria-describedby':writer?'board-drag-hint':undefined,'aria-keyshortcuts':writer?'Shift+ArrowLeft Shift+ArrowRight':undefined,onKeyDown:isOverlay?undefined:keys(card)}}/>
 </KanbanCard>;
 return <div className="work-root"><div className="board-view">
  {/* The board names itself once (#1780): on a phone the top bar's heading does, and wider, where the top bar is not
      drawn, this one does, to a screen reader only. The board has one row of tools (design-reference-card:
      renderBoard). */}
  <h1 className="board-h1">{t('kanbanBoard')}</h1>
  <div className="board-tools">
   <span className="bt-desk">{!showArchived&&<BoardFilters cards={cards??[]} lines={lines} filter={filter} onFilter={setFilter} onClear={clearAll} cleared={cleared}/>}
    {showArchived&&!cleared&&<button type="button" className="ib" aria-label={t('boardClearFilters')} title={t('boardClearFilters')} onClick={clearAll}><ShellIcon name="x"/></button>}</span>
   <BoardSwitcher company={company} manage={reviewer} onChanged={()=>rereadBoard(company)}/>
   {!selected&&<BoardFilterMenu button={filterMenu} cards={cards??[]} lines={lines} filter={filter} onFilter={setFilter} archived={{on:showArchived,count:archivedTotal,toggle:toggleArchived}} lanes={{on:lanes,toggle:()=>setLanes(!lanes)}}
    refresh={refresh} nudge={writer?()=>void nudge():undefined} select={writer?startSelecting:undefined} onClear={clearAll} cleared={cleared}/>}
   {!writer&&<span className="board-tools__summary" role="note"><BoardIcon name="eye"/>{t('boardReadOnly')}</span>}
   {searching||query?<div className="bt-search is-open"><ShellIcon name="search"/><label className="sr-only" htmlFor="bf-q">{t(showArchived?'boardSearchArchived':'boardSearch')}</label>
    <input ref={searchField} type="search" id="bf-q" autoComplete="off" dir="auto" placeholder={t(showArchived?'boardSearchArchived':'boardSearchHint')} value={query} maxLength={200} onChange={event=>setQuery(event.target.value)}
     onBlur={()=>{ if(!query) setSearching(false); }} onKeyDown={event=>{ if(event.key==='Escape'&&!query) { event.preventDefault(); setSearching(false); } }}/></div>
    :<button type="button" className="ib" aria-label={t(showArchived?'boardSearchArchived':'boardSearch')} title={t(showArchived?'boardSearchArchived':'boardSearchHint')} onClick={()=>setSearching(true)}><ShellIcon name="search"/></button>}
   <label className="bt-check bt-desk" title={t('showArchived')}><input type="checkbox" checked={showArchived} onChange={toggleArchived}/><span>{t('showArchived')}</span>{showArchived&&archivedTotal!=null&&<span className="num">{archivedTotal}</span>}</label>
   {!showArchived&&<label className="bt-check bt-desk" title={t('boardLanesHint')}><input type="checkbox" checked={lanes} onChange={()=>setLanes(!lanes)}/><span>{t('boardLanes')}</span></label>}
   <button type="button" className="ib bt-desk" aria-label={t('boardRefresh')} title={t('boardRefreshHint')} onClick={refresh}><ShellIcon name="regen"/></button>
   {writer&&<button type="button" className="btn btn--secondary btn--sm bt-nudge bt-desk" title={t('boardNudgeHint')} onClick={()=>void nudge()}><ShellIcon name="bolt"/><span>{t('boardNudge')}</span></button>}
   {admin&&<button ref={orchOpener} type="button" className="ib" aria-label={t('orchestration')} title={t('orchestration')} aria-haspopup="dialog" onClick={()=>setOrchestrating(true)}><ShellIcon name="gear"/></button>}
   {writer&&!showArchived&&!selected&&<button ref={selectToggle} type="button" className="ib bt-desk" aria-label={t('boardSelectCards')} title={t('boardSelectCards')} onClick={startSelecting}><ShellIcon name="multiSel"/></button>}
   <BoardPager/>
   {writer&&<button ref={opener} type="button" className="btn btn--primary btn--sm bt-new" aria-haspopup="dialog" aria-label={t('newCard')} title={t('newCard')} disabled={!hydrated} onClick={event=>{ formFrom.current=event.currentTarget; setMaking({}); }}><ShellIcon name="plus"/><span className="bt-new__t">{t('newCard')}</span></button>}
  </div>
  {selected&&<div className="bsel" role="region" aria-label={t('boardSelecting')}>
   <span className="bsel__n" aria-live="polite">{t('boardSelectedCount','\u0000').split('\u0000')[0]}<b className="num">{selected.size}</b>{t('boardSelectedCount','\u0000').split('\u0000')[1]}</span>
   <button ref={selectAll} type="button" className="link-btn" onClick={()=>{ setSelected(new Set(drawn.map(card=>card.id))); setFocusTo('act'); }}>{t('boardSelectAllShown')}</button>
   <span className="od-fill"/>
   <button type="button" className="btn btn--secondary btn--sm" onClick={endSelecting}>{t('cancel')}</button>
   <button ref={selectAct} type="button" className="btn btn--primary btn--sm" disabled={!selected.size} onClick={archiveChosen}><ShellIcon name="archive"/><span>{t('boardArchiveSelected')}</span></button>
  </div>}
  {archiving.left}
  {!showArchived&&read.state==='reading'&&!cards&&<p role="status" className="board-status">{t('boardReading')}</p>}
  {!showArchived&&read.state==='failed'&&(cards?<p role="status" className="board-status">{t('boardRefreshFailed')}</p>:<p role="alert" className="work-error">{t('boardReadFailed')}</p>)}
  {showArchived&&<ArchivedList key={`${company}:${board}`} company={company} writer={writer} query={query} version={version} cardHref={cardHref} openCard={openCard} restore={ids=>void archiving.restore(ids)} total={setArchivedTotal}/>}
  {!showArchived&&cards&&!cards.length&&main&&<div className="board-bare" role="note"><span aria-hidden="true"><AgentFace agent={main.id} size={32}/></span><p>{t('boardEmpty',main.name)}</p>{writer&&<Link className="btn btn--secondary btn--sm" href={`/c/${slug}/chat`}><BoardIcon name="chat"/><span>{t('boardTalkTo',main.name)}</span></Link>}</div>}
  {!showArchived&&cards&&<AttentionStrip cards={cards} onOpen={showCard} dismissed={attentionHidden} onDismiss={()=>setAttentionHidden(true)}/>}
  {!showArchived&&writer&&<p className="sr-only" id="board-drag-hint">{t('cardDragHint')}</p>}
  {!showArchived&&<KanbanBoard label={t('workBoard')} busy={read.state==='reading'} cards={drawn.map(card=>({id:card.id,title:card.title,column:card.column}))} columnName={columnName}
   renderOverlay={id=>{ const card=drawn.find(found=>found.id===id); return card?cardView(card,true):null; }} onMove={(id,to)=>move(id,to)}>
   {(workflow?.columns??[]).map(column=>{
    const list=drawn.filter(card=>card.column===column.key);
    return <KanbanColumn key={column.key} column={column.key} name={columnName(column.key)} count={cards?list.length:''}
     head={<>
      {column.key==='done'&&writer&&!selected&&list.length>0&&<button type="button" className="ib ib--sm col__act" aria-label={t('boardArchiveDone',columnName(column.key))} title={t('boardArchiveAll')} onClick={()=>void archiving.archive(list.map(card=>card.id))}><ShellIcon name="archive"/></button>}
      {writer&&!selected&&<button type="button" className="ib ib--sm col__act col__add" aria-haspopup="dialog" aria-label={t('ncNewIn',columnName(column.key))} title={t('ncNewIn',columnName(column.key))}
       disabled={!hydrated} onClick={event=>{ formFrom.current=event.currentTarget; setMaking({column:column.key}); }}><ShellIcon name="plus"/></button>}
     </>}>
     {lanes&&column.key==='running'?laneViews(list).map(lane=><div key={lane.key} className="lane" data-lane={lane.key}><h3 className="lane__head">{lane.agent?<AgentFace agent={lane.agent.id} size={16}/>:<span className="cw-noone" style={{'--av':'16px'} as CSSProperties} aria-hidden="true"/>}<span className="lane__name od-truncate" dir="auto">{lane.agent?.name??t('boardNoAgent')}</span><span className="lane__n num">{lane.cards.length}</span></h3>{lane.cards.map(card=>cardView(card))}</div>)
      :list.map(card=>cardView(card))}{cards&&!list.length&&<div className="col-empty"><b>{t(filtered?'boardNoMatch':'boardEmptyColumn')}</b></div>}
    </KanbanColumn>;
   })}
  </KanbanBoard>}
  {open&&<CardWindow key={`${company}:${board}`} company={company} id={open} me={me} seen={cards?.find(card=>card.id===open)??null} writer={writer} reviewer={reviewer} board={cards??[]} lines={lines} columns={workflow?.columns} manual={workflow?.manual} cardHref={cardHref} fileHref={(card,file)=>`/c/${slug}/files/board/${encodeURIComponent(card)}/${encodeURIComponent(file)}?${boardQuery(company)}`} showCard={showCard} onBoard={accept}
   archive={writer?(id,done)=>void archiving.archive([id],{done}):undefined} restore={writer?id=>archiving.restore([id]):undefined} onClose={closeCard}/>}
  {archiving.confirm}
 {orchestrating&&<Suspense fallback={null}><BoardOrchestration company={company} onClose={()=>{ setOrchestrating(false); requestAnimationFrame(()=>orchOpener.current?.focus()); }}/></Suspense>}
 {making&&hydrated&&<Suspense fallback={null}><NewCard company={company} column={making.column} columnName={making.column?columnName(making.column):''} line={lineSlugOfKey(filter.line)} lines={lines}
  tasks={(cards??[]).map(card=>({id:card.id,title:card.title}))} onMade={(answer:MadeBoard)=>{ if(answer.cards) accept(answer); setMade(answer.made); }} onOpen={showCard}
  onClose={()=>{ setMaking(null); if(creating&&window.location.pathname.endsWith('/work/new')) window.history.replaceState(window.history.state,'',boardPath); (formFrom.current??opener.current)?.focus(); formFrom.current=null; }}/></Suspense>}
 </div></div>;
}
