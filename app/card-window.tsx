'use client';
import { PersonFace } from './person-face';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { markHolder } from '@/app/holder-mark';
import { ShellIcon, type ShellIconName } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { leave } from '@/lib/motion';
import { holdFocus } from '@/lib/held-focus';
import { readOrder } from '@/lib/read-order';
import { useReads } from './settled';
import { columnText, type CardSymbol } from '@/lib/board-columns.mjs';
import type { CompanyCard } from '@/lib/company-card.mjs';
import { CardDescription, PlainWords } from './card-description';
import { CardCallout, CommentField, RunControl, useGoing } from './card-talk';
import { causeKey } from './run-cause';
import { EstimateSaid, useEstimate } from './card-estimate';
import { markdownChoice, useBoards, useKept } from './board-kept';
import { toast } from './toast';
import { writeClipboard } from '@/lib/clipboard';
import { fileSize } from '@/lib/agent-details.mjs';
import { PassedLine, ReviewCallout } from './card-review';
import { CardFileChips, CardFilesRow } from './card-files';
import { useLong } from './card-chip';
import { useCardChanges } from './board-live';
import { linkOpenedHere, opensHere } from '@/lib/opens-here';
import { onPageAsked } from '@/lib/page-asked';
import { isolate, ownDirection } from '@/lib/bidi';
import { DescriptionEdit, EffortEdit, LineMenu, ModelEdit, PriorityEdit, StatusMenu, TitleEdit, WaitsFor, letGo, nextMoment, savedNow, type Chosen } from './card-window-edit';
import { StatusActions } from './card-window-actions';
import { taskCarried, taskHanded, toMessage } from './board-menu';
import { useHandOver } from '@/lib/hand-over-ask';
import { EndRun, TaskNotifications, TaskWarnings } from './card-window-recovery';
import { ArchivedCallout, CardMore, type MoreItem } from './board-archive';
import { CardLineName } from './card-line';
import { boardChoice, boardQuery, useBoardChoice, type BoardColumn, type BoardLine } from './board-read';
import { withinLimit } from '@/lib/within-limit';
import { boardSlugOf } from '@/lib/board-slug.mjs';
import type { ChangeAnswer } from './card-move';
import en from '@/lib/messages/card-window.en.json';
import './log.css';
import './card-window.css';
import './card-window-peek.css';
import { counted } from '@/lib/i18n.mjs';
import { yearSaid } from '@/lib/work-date.mjs';
import { walkMenu } from '@/lib/menu-keys';
import { OVER, useTabName } from '@/app/tab-name';
import { PausedTask } from '@/app/pause-line';

// The Card window (spec #831, #835, #2158; design-reference-card: openCard, renderCardWin, cwHeadHTML, cwSideHTML,
// cwTabsHTML, cwRunsHTML, cwListHTML), drawn as the new layout's side peek (design-reference-layout:
// Work › Kanban's `.peek`, #3811): a non-modal window at the board's end, under the page head and the
// board's strips, the board still usable beside it; full height above the tab bar on a phone
// (app/card-window-peek.css). It draws at once from what the board already holds of the Card (its title, column, symbol and Agent), and the
// rest arrives in a read of its own from the Engine (ADR 0030): the description with its to-do items, the summary or
// result of a done Task above the tabs, the details (Assignee, priority, model, Business line (#1158), workspace, skills,
// goal mode, the Tasks it waits for and those waiting for it with each child's result, who made it), Hermes's acts, and
// the Comments, Activity, Runs and worker log tabs. The last good read stays while the window reads again, and when the
// Engine does not answer, which the window says in one line; it lives in this browser's memory only.
//
// A Member who may write comments under the tabs, answers a question or lets a Task stopped after two failures go on from
// the callout at the top, and stops or starts its Agent at the end of the Assignee row (#838, app/card-talk.tsx); a Viewer
// reads the Read only line there instead. For a Member who may write, the status, the title, the description with its
// to-do items, the Tasks it waits for (#837, app/card-window-edit.tsx) and its Business line (#1162)
// are controls; a Viewer reads the line. Closing lets it leave first;
// then the board's own address comes back and the keyboard is on the Card.

// `at`: the moment the read of the Card shown was asked (app/card-window-edit.tsx nextMoment(), 0 before any); a save refused as changed takes the
// Card's text only from a read asked after its refusal (#1743, app/card-window-edit.tsx).
type Read={card:CompanyCard|null,at:number,state:'reading'|'read'|'failed'|'missing',columns?:BoardColumn[],manual?:Record<string,string[]>};
export type BoardCardSeen={id:string,title:string,column:string,symbol:CardSymbol|null,agent:{id:string,name:string}|null};
// A write's answer that carries the board as it now reads (app/api/board/cards/route.ts, #836).
export type BoardAnswer={cards?:BoardCardSeen[],main?:{id:string,name:string}|null,lines?:BoardLine[],columns?:import('@/app/board-read').BoardColumn[],manual?:Record<string,string[]>,logged?:boolean};
type Choices={agents:{id:string,name:string}[]};
type Tab='comments'|'activity'|'runs'|'log';

type Kept={card:CompanyCard,at:number,columns?:BoardColumn[],manual?:Record<string,string[]>};
const kept=new Map<string,Kept>();
// A read that failed is asked again after a pause, longer each time; a good one again when the board's live stream says
// this Card changed on the Engine or the stream opened again (#840), when the window comes back to the page, and on the
// board's slow timer. A change reported while a read is on its way reads again once that read has answered, or is over at
// its limit (`withinLimit`, #5015).
const againAfter=[3000,10000,30000];
const slowRead=30000;
const keptRead=(key:string)=>kept.get(key)??{card:null,at:0};

// The Card's own board wins when a place that reads every board opened it (#3338); on the board page it is the choice.
function useCard(company:string,id:string,board:string):Read&{reread:()=>void} {
 const key=`${company}:${board}:${id}`;
 // Each read is kept with the Card it is of: another Card opened in the same window starts from its own last read.
 const [read,setRead]=useState<Read&{key:string}>(()=>({key,...keptRead(key),state:'reading'}));
 const again=useRef(()=>{});
 useCardChanges(company,board,id,()=>again.current());
 useEffect(()=>{
  let stopped=false; let timer:ReturnType<typeof setTimeout>|undefined; let tries=0; let asking=false; let stale=false;
  const reads=readOrder(); let leave=()=>{};
  const next=(after:number)=>{ clearTimeout(timer); timer=setTimeout(ask,after); };
  function ask() {
   if(stopped) return;
   if(asking) { stale=true; return; }
   asking=true; stale=false; const askedAt=nextMoment();
   leave=reads.ask(until=>withinLimit(until,signal=>fetch(`/api/board/card?company=${encodeURIComponent(company)}&card=${encodeURIComponent(id)}&${boardQuery(company,board)}`,{cache:'no-store',signal})
    .then(async response=>({status:response.status,body:await response.json().catch(()=>null) as {card?:CompanyCard,columns?:BoardColumn[],manual?:Record<string,string[]>}|null}))).catch(()=>({status:0,body:null})),
    ({status,body})=>{
     asking=false;
     if(status===200&&body?.card) { const keptCard={card:body.card,at:askedAt,...Array.isArray(body.columns)?{columns:body.columns}:{},...body.manual&&typeof body.manual==='object'?{manual:body.manual}:{}}; kept.set(key,keptCard); tries=0; setRead({key,...keptCard,state:'read'}); if(stale) ask(); else next(slowRead); return; }
     if(status===404) { kept.delete(key); setRead({key,card:null,at:askedAt,state:'missing'}); return; }
     setRead({key,...keptRead(key),state:'failed'});
     next(againAfter[Math.min(tries++,againAfter.length-1)]);
    });
  }
  const back=()=>{ if(document.visibilityState==='visible') ask(); };
  again.current=ask;
  ask();
  window.addEventListener('focus',ask); document.addEventListener('visibilitychange',back);
  return ()=>{ again.current=()=>{}; stopped=true; clearTimeout(timer); leave(); window.removeEventListener('focus',ask); document.removeEventListener('visibilitychange',back); };
 },[company,board,id,key]);
 const reread=()=>again.current();
 return read.key===key?{...read,reread}:{...keptRead(key),state:'reading',reread};
}

const symbols:{[kind in CardSymbol['kind']]:{icon?:ShellIconName,tone:'ok'|'wait'|'bad'|'mute'}}={
 working:{tone:'ok'},question:{icon:'ask',tone:'wait'},review:{icon:'needsReview',tone:'wait'},reviewFailed:{icon:'needsReview',tone:'wait'},failed:{icon:'alert',tone:'bad'},stopped:{icon:'stop',tone:'mute'},scheduled:{icon:'clock',tone:'mute'},waits:{icon:'hourglass',tone:'mute'},
 sentBack:{icon:'sendBack',tone:'mute'},passed:{icon:'passed',tone:'ok'},
};
const symbolKey={working:'symWorking',question:'symQuestion',review:'symReview',reviewFailed:'symReviewFailed',failed:'symFailed',stopped:'symStopped',scheduled:'symScheduled',sentBack:'symSentBack',passed:'symPassed'} as const;
const runKey={running:'runRunning',done:'runDone',question:'runQuestion',review:'runReview',sentBack:'runSentBack',passed:'runPassed',failed:'runFailed',stopped:'runStopped',moved:'runMoved',cut:'runCut',limited:'runLimited',ended:'runEnded'} as const;
const eventKey:Record<string,string>={created:'evCreated',claimed:'evClaimed',completed:'evCompleted',blocked:'evBlocked',madeWaiting:'evMadeWaiting',block_loop_detected:'evBlockLoop',unblocked:'evUnblocked',commented:'evCommented',
 review_requested:'evReviewRequested',passed:'evPassed',changes_requested:'evChangesRequested',review_reopened:'evReviewReopened',archived:'evArchived',restored:'evRestored',reclaimed:'evReclaimed',crashed:'evCrashed',
 timed_out:'evTimedOut',gave_up:'evGaveUp',rate_limited:'evRateLimited',promoted:'evPromoted',promoted_manual:'evPromoted',edited:'evEdited',reprioritized:'evReprioritized',linked:'evLinked',unlinked:'evUnlinked',
 attached:'evAttached',attachment_removed:'evAttachmentRemoved',scheduled:'evScheduled',decomposed:'evDecomposed',status:'evStatus'};
// The dispatcher's own steps (lib/engine/board.mjs dispatcherSteps, #4908), in words.
const stepKey:Record<string,string>={spawned:'stepSpawned',claim_rejected:'stepClaimRejected',skipped_nonspawnable:'stepNotAgent',respawn_guarded:'stepGuarded',reclaim_deferred:'stepDeferred',stale:'stepStale',reconciled:'stepReconciled'};
// Which text an edit changed (#2977); the Activity's meta line names who made it.
const editedKey={title:'evEditedTitle',description:'evEditedDescription',both:'evEditedBoth'} as const;
// The window's leave (card-window.css, gw-modal-out).
const leaveMs=190;

type WorkerLog={exists:boolean,content:string,size:number,truncated:boolean};
// A Task's worker log (spec #2118, #2158): the Engine's last bytes, read when its tab opens, with Refresh. While the Task
// runs (`live`, #4908) it reads itself again a moment after each answer, as long as its tab is open and the page seen. A Task that
// never spawned has none; a log whose read failed keeps the read it had and says so.
const logEvery=3000;
function CardLog({company,board=boardChoice(company),card,live,c}:{company:string;board?:string;card:string;live:boolean;c:(key:string,...values:unknown[])=>string}) {
 const [log,setLog]=useState<WorkerLog|null>(null); const [state,setState]=useState<'reading'|'read'|'failed'>('reading');
 const [reads,busy]=useReads(true);
 const read=useCallback(()=>reads.ask(until=>withinLimit(until,signal=>fetch(`/api/board/card/log?company=${encodeURIComponent(company)}&card=${encodeURIComponent(card)}&${boardQuery(company,board)}`,{cache:'no-store',signal})
  .then(async response=>response.ok?await response.json() as WorkerLog:null)),found=>{ setLog(found); setState('read'); },{failed:()=>setState('failed')}),[reads,company,board,card]);
 // Another Task's log, and Refresh, are a new question: an answer to the one before it is not drawn.
 useEffect(()=>{ const leave=read(); return ()=>{ leave(); reads.fence(); }; },[read,reads]);
 // One more read once the Run has ended, for the lines it wrote last.
 const [followed,setFollowed]=useState(live); if(live&&!followed) setFollowed(true);
 useEffect(()=>{
  if(!live&&!followed) return;
  const timer=setInterval(()=>{ if(!live) { clearInterval(timer); setFollowed(false); } if(document.visibilityState==='visible') read(); },logEvery);
  return ()=>clearInterval(timer);
 },[live,followed,read]);
 const refresh=()=>{ setState('reading'); read(); };
 return <div className="cw-log-wrap" aria-busy={busy}>
  <div className="cw-log__head">{log?.exists&&<span className="cw-said num">{c('cwLogSize',fileSize(log.size))}</span>}
   <button type="button" className="btn btn--secondary btn--sm" disabled={state==='reading'} onClick={refresh}>{c('cwLogRefresh')}</button>
  </div>
  {state==='failed'&&<p className="cw-said is-bad" role="alert">{c('cwLogFailed')}</p>}
  {state==='reading'&&!log&&<p className="cw-said" role="status">{c('cwLogReading')}</p>}
  {log&&!log.exists&&<p className="panel-empty">{c('cwNoLog')}</p>}
  {log?.exists&&<pre className="cw-log" dir="ltr">{log.content||c('cwLogEmpty')}</pre>}
  {log?.truncated&&<p className="cw-said">{c('cwLogTruncated')}</p>}
 </div>;
}

// A person's face where the reference draws one: their first letter.
// A person known here by the name the Engine keeps with what they did: their photo when one person the reader sees has
// that name, else its first letter (app/person-face.tsx, #3418).
const Letter=({name,size}:{name:string,size:number})=><PersonFace name={name} size={size}/>;
const NoOne=({size}:{size:number})=><span className="cw-noone" style={{'--av':`${size}px`} as CSSProperties} aria-hidden="true"/>;

// The Assignee of a Task, for a Member who may write (#836's route; ADR 0050 item 5; design-reference-card: cwSideHTML's
// assignee row, openCwPop 'asg', cwAssign): the row is a button that opens the menu of the Agents the reader sees, then
// nobody. Arrow keys move and wrap, Escape closes it back to the button without closing the Task. The choice shows at
// once and is given on the Engine (PATCH /api/board/cards); a refusal puts the Task's Assignee back and says why. A Task an
// Agent is working on (`running`, #4908) asks first: its work is stopped and it is given in one act, as the selection bar's
// "Stop running work first" does (/api/board/bulk).
function AssigneeMenu({company,board=boardChoice(company),card,running,agent,readAt,c,onAssigned,control}:{company:string,board?:string,card:string,running:boolean,agent:{id:string,name:string}|null,readAt:number,
 c:(key:string,...values:unknown[])=>string,onAssigned:(answer:BoardAnswer)=>void,control?:ReactNode}) {
 const {t}=useI18n(); const menuId=useId();
 const [open,setOpen]=useState(false); const [choices,setChoices]=useState<Choices|null>(null);
 const [chosen,setChosen]=useState<Chosen&{value:string}|null>(null); const [said,setSaid]=useState(''); const [asking,setAsking]=useState<string|null>(null);
 const button=useRef<HTMLButtonElement>(null); const menu=useRef<HTMLDivElement>(null); const yes=useRef<HTMLButtonElement>(null); const [reads]=useState(readOrder);
 useEffect(()=>{ if(asking!==null) yes.current?.focus(); },[asking]);
 const current=agent?`agent:${agent.id}`:'';
 // A choice shows at once, until the Card's own read says the same, or is one asked after the choice was saved (#4210).
 if(chosen&&(chosen.value===current||letGo(chosen,card,readAt))) setChosen(null);
 const value=chosen?.card===card?chosen.value:current;
 useEffect(()=>{
  if(!open||choices) return;
  return reads.ask(signal=>fetch(`/api/board/cards?company=${encodeURIComponent(company)}&${boardQuery(company,board)}`,{cache:'no-store',signal})
   .then(async response=>response.ok?await response.json() as Choices:null),setChoices);
 },[open,choices,company,board,reads]);
 useEffect(()=>{
  if(!open) return;
  (menu.current?.querySelector<HTMLElement>('[aria-checked="true"]')??menu.current?.querySelector<HTMLElement>('[role="menuitemradio"]'))?.focus();
  const outside=(event:PointerEvent)=>{ if(!menu.current?.contains(event.target as Node)&&!button.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open,choices]);
 const agentOf=(id:string)=>choices?.agents.find(one=>one.id===id)??(agent?.id===id?agent:undefined);
 const nameOf=(v:string)=>v.startsWith('agent:')?agentOf(v.slice(6))?.name??'':'';
 const faceOf=(v:string,size:number)=>v.startsWith('agent:')?<AgentFace agent={v.slice(6)} size={size}/>:<NoOne size={size}/>;
 const shown=nameOf(value)||c('cwNoOne');
 const question=asking?c('cwAssignAsk',nameOf(asking)):c('cwAssignAskNoOne');
 async function choose(next:string) {
  setOpen(false); button.current?.focus();
  if(next===value) return;
  if(running) { setSaid(''); setAsking(next); return; }
  await give(next,false);
 }
 async function give(next:string,stop:boolean) {
  setAsking(null); setChosen({card,value:next}); setSaid('');
  let answer:Response|null=null;
  try { answer=await fetch(`/api/board/${stop?'bulk':'cards'}?${boardQuery(company,board)}`,{method:stop?'POST':'PATCH',headers:{'Content-Type':'application/json'},
   body:JSON.stringify(stop?{company,cards:[card],act:{assignee:next||null,reclaimFirst:true}}:{company,card,assignee:next})}); } catch { answer=null; }
  const body=await answer?.json().catch(()=>null) as (BoardAnswer&{error?:string,left?:unknown[]})|null;
  if(answer?.ok&&body?.left?.length) { setChosen(null); setSaid(c('cwAssignFailed')); onAssigned(body); return; }
  // Taken now, before the read again the answer asks, not when React runs the update.
  if(answer?.ok) { setChosen(savedNow(one=>one.value===next)); if(body) onAssigned(body); return; }
  setChosen(null);
  setSaid(body?.error==='cardBusy'?c('cwAssignBusy'):body?.error==='cardAssigneeInvalid'?t('ncAssigneeGone'):c('cwAssignFailed'));
 }
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); return; }
  if(event.key==='Tab') { setOpen(false); return; }
  walkMenu(event,'[role="menuitemradio"]');
 };
 const item=(v:string,label:ReactNode,lead:ReactNode,checkable=true)=><button key={checkable?v||'none':'me'} type="button" className="menu__item" role="menuitemradio"
  aria-checked={checkable&&value===v} onClick={()=>void choose(v)}>{lead}<span className="menu__t">{label}</span>{checkable&&value===v&&<ShellIcon name="check"/>}</button>;
 return <>
  <div className="cwp cw-menu" data-label={c('cwAssignee')}>
   <button ref={button} type="button" className={`cwp__b${value?'':' is-empty'}`} id="cw-asg" aria-haspopup="menu" aria-expanded={open} aria-controls={open?menuId:undefined}
    aria-label={t('boardCardAssignee',shown)} title={c('cwAssignee')} onClick={()=>setOpen(!open)}>
    <span className="cwp__ic">{faceOf(value,20)}</span><bdi className="od-truncate">{shown}</bdi></button>
   {control}
   {open&&<div ref={menu} className="menu cw-pop" id={menuId} role="menu" aria-label={c('cwAssignee')} onKeyDown={keys}>
    {!!choices?.agents.length&&<div className="menu__label" role="presentation">{t('ncAgents')}</div>}
    {choices?.agents.map(one=>item(`agent:${one.id}`,<bdi>{one.name}</bdi>,<AgentFace agent={one.id} size={20}/>))}
    {choices&&<div className="menu__sep" role="separator"/>}
    {item('',c('cwNoOne'),<NoOne size={20}/>)}
   </div>}
  </div>
  {asking!==null&&running&&<div role="group" aria-label={question} className="cw-endrun__ask"><span className="cw-said">{isolate(question,false)}</span>
   <div className="cw-edit-row">
    <button type="button" className="btn btn--secondary btn--sm" onClick={()=>{ setAsking(null); button.current?.focus(); }}>{c('cwCancel')}</button>
    <button ref={yes} type="button" className="btn btn--primary btn--sm" onClick={()=>{ button.current?.focus(); void give(asking,true); }}>{c('cwAssignYes')}</button>
   </div></div>}
  {said&&<p className="cw-said is-bad" role="alert">{said}</p>}
 </>;
}

// A Task another waits for, as its chip opens it.
function LinkedTask({title,column,done,href,onOpen}:{title:string,column:string,done:boolean,href:string,onOpen:()=>void}) {
 const [measured,long]=useLong();
 return <a className="cw-chip__open" data-long={long} href={href} onClick={event=>{ if(!opensHere(event,event.currentTarget)) return; event.preventDefault(); onOpen(); }}
  aria-label={`${title} · ${column}`} title={column||undefined}>{done?<ShellIcon name="check"/>:<span className="dot" aria-hidden="true"/>}<bdi ref={measured} className="od-truncate" dir="auto">{title}</bdi></a>;
}

// Hermes's kinds of workspace, in the words New task offers them with; one it adds later is shown as it names it.
const workspaceWords:Record<string,string>={scratch:'cwWorkspaceScratch',worktree:'cwWorkspaceWorktree',dir:'cwWorkspaceDir'};
// `archive` and `restore` are the board's (#842, app/board-archive.tsx), for a Member who may write: the window stays on
// the Card, archived and read only, and reads it again once the archive or the restore is done. `remove` is the board's
// delete for good (#2161, app/board-delete.tsx), given to an Administrator or a Manager alone: it asks once, and the board
// closes this window when the Task is gone. `board` is the board's Cards, which a Card may wait for (#837). `cardBoard`
// is the board the Card lives on when the place that opened it reads every board (#3338): its reads and writes are that
// board's, never the one this browser chose; on the board page it is left out and the choice stands.
export function CardWindow({company,id,me,seen,writer,board=[],lines=[],columns=[],manual={},cardBoard,cardHref,fileHref,showCard,onBoard,archive,restore,remove,removeLabel,onClose}:{company:string,id:string,me:string,seen:BoardCardSeen|null,writer:boolean,
 board?:{id:string,title:string,column:string}[],lines?:BoardLine[],columns?:import('@/app/board-read').BoardColumn[],manual?:Record<string,string[]>,cardBoard?:string,cardHref:(id:string)=>string,fileHref:(card:string,file:string)=>string,showCard:(id:string)=>void,onBoard:(answer:BoardAnswer)=>void,
 archive?:(id:string,done:()=>void)=>void,restore?:(id:string)=>Promise<unknown>,remove?:(id:string,title:string,column?:string)=>void,removeLabel?:string,onClose:()=>void}) {
 const {t,locale}=useI18n();
 const text:Record<string,string>=en;
 const c=(key:string,...values:unknown[])=>(text[key]??key).replace(/\{(\d+)\}/g,(_,index)=>String(values[Number(index)]??''));
 const chosenBoard=useBoardChoice(company); const handOver=useHandOver();
 const cardOn=boardSlugOf(cardBoard)??chosenBoard;
 const read=useCard(company,id,cardOn); const card=read.card;
 const box=useRef<HTMLDialogElement>(null); const stopLeaving=useRef(()=>{});
 // The Task whose window is leaving: another one, opened meanwhile, is not (#5278).
 const [left,setLeft]=useState<string|null>(null); const leaving=left===id;
 // The window is a side peek over the board's end; "Open full" widens it over the whole page, and back (#3705).
 const [full,setFull]=useState(false);
 // A write from the window (#838): the board takes the answer's read, and the Card is read again; Stop's refusal is said
 // under the Assignee row.
 // An act of the Engine's that the Activity log could not keep a line of (#2159) is said here, not in the control that did it:
 // the control can leave the page with the act, as an ended Run's does.
 const [unlogged,setUnlogged]=useState('');
 const talked=(answer:BoardAnswer)=>{ if(answer.logged===false) setUnlogged(id); onBoard(answer); read.reread(); };
 const going=useGoing(card,read.at,me);
 const [runSaid,setRunSaid]=useState({id,text:''});
 // Another Card opened from this one (a Card it waits for) starts on its own Comments, with the keyboard on its title.
 const [shown,setShown]=useState<{id:string,tab:Tab}>({id,tab:'comments'}); const tab=shown.id===id?shown.tab:'comments';
 const setTab=(next:Tab)=>setShown({id,tab:next});
 // The dispatcher's own steps are drawn in the Activity only once asked for, and for this window alone (#4908).
 const [steps,setSteps]=useState(false);
 const estimate=useEstimate(company,{card:id}); const formatted=useKept(markdownChoice,company); const plainFirst=useBoards(company)?.defaults?.markdown===false;
 // What gives way to the window while it is open is told so (app/card-window-peek.css): a phone's head rows, and,
 // while it is a side peek, the board beside it.
 useLayoutEffect(()=>markHolder(box.current,'.app-layout','data-covered'),[]);
 useLayoutEffect(()=>full?undefined:markHolder(box.current,'.board-view','data-peek'),[full]);
 useLayoutEffect(()=>{
  // Non-modal (#3811): the board, the page head and the shell stay reachable beside it, as the prototype's peek is.
  if(!box.current?.open) box.current?.show();
  const frame=requestAnimationFrame(()=>document.getElementById('cw-title')?.focus({preventScroll:true}));
  // An answer, a pass and a move each take away the control that was pressed; Escape is the window's own key and needs the keyboard in it.
  const release=box.current?holdFocus(box.current,()=>document.getElementById('cw-title')):undefined;
  return ()=>{ cancelAnimationFrame(frame); release?.(); stopLeaving.current(); };
 },[]);
 useEffect(()=>{ document.getElementById('cw-title')?.focus({preventScroll:true}); return ()=>{ stopLeaving.current(); setLeft(null); }; },[id]);
 // The page beside the window answers while it leaves: a Task pressed there is on the address before it is drawn, and the
 // window stays for it. Else the page hears of the closing as it happens, never from the dialog's event a moment later.
 const close=()=>{ const dialog=box.current; if(!dialog?.open||leaving) return;
  let cancel=()=>{}; const stop=()=>{ cancel(); stopHearing(); delete dialog.dataset.leaving; window.removeEventListener('click',away,true); };
  const gone=()=>{ stop(); const asked=new URLSearchParams(location.search).get('card');
   setLeft(null); if(asked&&asked!==id) return; dialog.close(); onClose(); };
  // A link to anything but another Task here ends the leave at once: the step back that closing takes would drop a page already asked for (#5885).
  const away=(event:MouseEvent)=>{ const link=linkOpenedHere(event); if(link&&!(link.pathname===location.pathname&&new URLSearchParams(link.search).has('card'))) gone(); };
  // So does a page asked for with no link (#5918), N's too: the key finds no layer open from this moment (lib/composer-focus.ts).
  const stopHearing=onPageAsked(window,()=>{ gone(); return false; });
  window.addEventListener('click',away,true); stopLeaving.current=stop;
  cancel=leave(leaveMs,()=>{ dialog.dataset.leaving=''; setLeft(id); },gone); };
 // What the window draws before its own read: the board's Card; after it, the Engine's.
 const title=card?.title??seen?.title??'';
 // The browser tab names the open Task over the board (#5418), not one being closed or one that is not there to read.
 useTabName(leaving||read.state==='missing'?undefined:title,OVER);
 const column=card?card.column:seen?.column??null;
 const symbol=card?card.symbol:seen?.symbol??null;
 const agent=card?card.agent:seen?.agent??null;
 // A change saved from here (#837): the board takes its answer and the Card is read again.
 const editable=writer&&!!card&&!card.archived;
 // The Card this window offered the comment box on, and whether it offered the answer box of its question too (#4468). The page draws the window again as soon as the reader's Role
 // changes (#4402), so a box they may be writing in goes with no refusal: the window says their Role changed in its place,
 // where a Card first opened by a Viewer reads Read only.
 const [offered,setOffered]=useState({id:'',answer:false}); const asks=card?.symbol?.kind==='question';
 if(editable&&(offered.id!==id||offered.answer!==asks)) setOffered({id,answer:asks});
 const roleChanged=!writer&&offered.id===id;
 const saved=(answer:ChangeAnswer)=>{ onBoard(answer as BoardAnswer); read.reread(); };
 const shownColumns=columns.length?columns:read.columns??[]; const shownManual=columns.length?manual:read.manual??{};
 const workflow={columns:shownColumns,manual:shownManual,archived:'archived'};
 const columnName=column?columnText(workflow,column):'';
 const symbolName=(kind:CardSymbol)=>kind.kind==='waits'?t(...counted('symWaitsN',kind.count)):t(symbolKey[kind.kind]);
 const sym=(kind:CardSymbol)=>{ const look=symbols[kind.kind]; const name=symbolName(kind);
  return <span className={`sym sym--${look.tone}`} data-sym={kind.kind} role="img" aria-label={name} title={name}>{look.icon?<ShellIcon name={look.icon==='sendBack'?'sendBackLtr':look.icon}/>:<span className="sym__dot"/>}</span>; };
 const at=(epoch:number|null,more:Intl.DateTimeFormatOptions={hour:'numeric',minute:'2-digit'})=>epoch==null?'':new Date(epoch*1000).toLocaleString(locale,{day:'numeric',month:'short',...yearSaid(epoch*1000),...more});
 const day=(epoch:number|null)=>epoch==null?'':new Date(epoch*1000).toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long',...yearSaid(epoch*1000)});
 const time=(epoch:number|null)=>epoch==null?'':new Date(epoch*1000).toLocaleTimeString(locale,{hour:'numeric',minute:'2-digit'});
 // ---- the details ----
 const icon=(name:ShellIconName,label:string)=><span className="cwp__ic" title={label} aria-hidden="true"><ShellIcon name={name}/></span>;
 const row=(lead:ReactNode,label:string,value:ReactNode)=><div className="cwp" data-label={label}><span className="cwp__s"><span className="cwp__ic" title={label} aria-hidden="true">{lead}</span><span className="sr-only">{label}:</span>{value}</span></div>;
 const chipOpen=(other:CompanyCard['waitsFor'][number])=>other.id==null||other.title==null
  ?<span className="cw-chip__open is-hidden"><ShellIcon name="lock"/><span>{c('cwHiddenCard')}</span></span>
  :<LinkedTask title={other.title} column={other.column?columnText(workflow,other.column):''} done={other.done} href={cardHref(other.id)} onOpen={()=>showCard(other.id!)}/>;
 const chip=(other:CompanyCard['waitsFor'][number],index:number)=><li key={other.id??`hidden-${index}`} className="cw-chip">{chipOpen(other)}</li>;
 // The Cards this one may wait for (design-reference-card: popHTML 'waits'): the board's other Cards not done, not already
 // waited for and not waiting for it; the Engine refuses any longer loop itself.
 const waitChoices=card?board.filter(other=>other.id!==card.id&&other.column!=='done'&&!card.waitsFor.some(link=>link.id===other.id)&&!card.waitedBy.some(link=>link.id===other.id)):[];
 const childChoices=card?board.filter(other=>other.id!==card.id&&other.column!=='done'&&!card.waitsFor.some(link=>link.id===other.id)&&!card.waitedBy.some(link=>link.id===other.id)):[];
 const trouble=card?.fieldsRead?[card.blocks>0?c(...counted('cwBlocks',card.blocks) as [string,number]):'',card.failures>0?c(...counted('cwFailures',card.failures) as [string,number]):''].filter(Boolean).join(' · '):'';
 const side=<aside className="cw-side" aria-label={c('cwDetails')}><div className="cwp-list">
  {writer&&card&&!card.archived?<AssigneeMenu company={company} board={cardOn} card={card.id} running={card.column==='running'} agent={agent} readAt={read.at} c={c} onAssigned={talked}
   control={<RunControl company={company} board={cardOn} card={card} c={c} onDone={talked} onSaid={text=>setRunSaid({id,text})}/>}/>
   :row(agent?<AgentFace agent={agent.id} size={20}/>:<NoOne size={20}/>,c('cwAssignee'),<bdi className="od-truncate">{agent?.name||c('cwNoOne')}</bdi>)}
  {runSaid.id===id&&runSaid.text&&<p className="cw-said is-bad" role="alert">{runSaid.text}</p>}
  {unlogged===id&&<p className="cw-said is-bad" role="alert">{c('cwRecoverNotLogged')}</p>}
  {card&&!card.fieldsRead&&row(<ShellIcon name="alert"/>,c('cwDetails'),<span className="cw-said">{c('cwFieldsUnread')}</span>)}
  {card?.fieldsRead&&<PriorityEdit key={`priority:${card.id}`} company={company} board={cardOn} card={card.id} priority={card.priority} editable={editable} c={c} onSaved={saved}/>}
  {card?.fieldsRead&&<ModelEdit key={`model:${card.id}`} company={company} board={cardOn} card={card.id} model={card.modelOverride} provider={card.providerOverride} editable={editable} c={c} onSaved={saved}/>}
  {card?.fieldsRead&&<EffortEdit key={`effort:${card.id}`} company={company} board={cardOn} card={card.id} effort={card.effort} editable={editable} c={c} onSaved={saved}/>}
  {trouble&&row(<ShellIcon name="alert"/>,c('cwTried'),<span>{trouble}</span>)}
  {(estimate.asking||estimate.said)&&row(<ShellIcon name="chart"/>,t('estimateAsk'),estimate.asking?<span role="status">{t('estimateAsking')}</span>:<EstimateSaid estimate={estimate}/>)}
  {editable&&card?.line&&lines.length>0?<LineMenu company={company} board={cardOn} card={card.id} line={card.line} lines={lines} readAt={read.at} c={c} label={t('businessLine')} onSaved={saved}/>
   :card?.line&&row(<ShellIcon name="folder"/>,t('businessLine'),<CardLineName line={card.line} icon={false}/>)}
  {card?.fieldsRead&&card.workspaceKind&&row(<ShellIcon name="branch"/>,c('cwWorkspace'),<span className="od-truncate" dir="auto">{workspaceWords[card.workspaceKind]?c(workspaceWords[card.workspaceKind]):card.workspaceKind}{card.workspacePath?`: ${card.workspacePath}`:''}</span>)}
  {card?.fieldsRead&&card.skills.length>0&&row(<ShellIcon name="book"/>,c('cwSkills'),<span dir="auto">{card.skills.join(', ')}</span>)}
  {card?.fieldsRead&&card.goalMode&&row(<ShellIcon name="clock"/>,c('cwGoalMode'),<span>{card.goalMaxTurns?c(card.goalMaxTurns===1?'cwGoalTurnsOne':'cwGoalTurns',card.goalMaxTurns):c('cwGoalOn')}</span>)}
  {editable&&card&&<WaitsFor key={`waits:${card.id}`} company={company} board={cardOn} card={card.id} chips={card.waitsFor.map(other=>({id:other.id,title:other.title,node:chipOpen(other)}))} choices={waitChoices} c={c} onSaved={saved}/>}
  {!editable&&card&&card.waitsFor.length>0&&<div className="cwp cwp--chips" data-label={c('cwWaitsFor')}>{icon('hourglass',c('cwWaitsFor'))}<span className="sr-only">{c('cwWaitsFor')}:</span><ul className="cw-chips">{card.waitsFor.map(chip)}</ul></div>}
  {editable&&card?<WaitsFor key={`children:${card.id}`} kind="child" company={company} board={cardOn} card={card.id} chips={card.waitedBy.map(other=>({id:other.id,title:other.title,node:chipOpen(other)}))} choices={childChoices} c={c} onSaved={saved}/>
   :card&&card.waitedBy.length>0&&<div className="cwp cwp--chips" data-label={c('cwChildren')}>{icon('link',c('cwChildren'))}<span className="sr-only">{c('cwChildren')}:</span><ul className="cw-chips">{card.waitedBy.map(chip)}</ul></div>}
  {card&&<CardFilesRow company={company} board={cardOn} card={card.id} files={card.files} href={file=>fileHref(card.id,file.key)} writer={writer&&!card.archived} c={c}
   whoOf={file=>[file.by?'person' in file.by?file.by.person:file.by.agent?.name??c('cwAnAgent'):'',file.at!=null?at(file.at):''].filter(Boolean).join(' · ')} onAdded={read.reread} onRemoved={read.reread}/>}
  {card&&<div className="cwp cwp--made" data-label={c('cwMadeBy')}><span className="cwp__s">{card.madeBy&&<span className="cwp__ic" title={c('cwMadeBy')} aria-hidden="true">{'agent' in card.madeBy?<AgentFace agent={card.madeBy.agent.id} size={20}/>:<Letter name={card.madeBy.person.name} size={20}/>}</span>}
   <span className="od-truncate"><span className="sr-only">{c('cwMadeBy')}: </span>{card.madeBy?<><bdi>{'agent' in card.madeBy?card.madeBy.agent.name:card.madeBy.person.name}</bdi>{card.createdAt!=null&&' · '}</>:card.createdAt==null&&'—'}{card.createdAt!=null&&<span className="num">{at(card.createdAt,{})}</span>}</span></span>
   <span className="cwp__id num" title={c('cwTaskId')}><span className="sr-only">{c('cwTaskId')}: </span>{card.id}</span></div>}
 </div></aside>;
 // ---- Comments, Activity, Runs ----
 const tabs:[Tab,ShellIconName,string,number|null][]=[['comments','chat',c('cwComments'),card?card.comments.length+going.drawn.length:null],['activity','history',c('cwActivity'),card?card.activity.length:null],['runs','play',c('cwRuns'),card?card.runs.length:null],['log','terminal',c('cwLog'),null]];
 const order=tabs.map(([key])=>key);
 const pick=(next:Tab)=>{ setTab(next); requestAnimationFrame(()=>document.getElementById(`cw-tab-${next}`)?.focus()); };
 const tabKeys=(event:KeyboardEvent)=>{ const now=order.indexOf(tab); const step:Record<string,number>={ArrowRight:1,ArrowLeft:-1};
  if(event.key==='Home') { event.preventDefault(); pick(order[0]); } else if(event.key==='End') { event.preventDefault(); pick(order[order.length-1]); }
  else if(step[event.key]) { event.preventDefault(); pick(order[(now+step[event.key]+order.length)%order.length]); } };
 const empty=(key:string)=><div className="panel-card"><p className="panel-empty">{c(key)}</p></div>;
 // Grouped by day, oldest first: under a Card the log reads like a conversation (design-reference-card: logGroupsHTML).
 const byDay=<T extends {id:number,at:number|null}>(list:T[],draw:(item:T)=>ReactNode)=>{
  const days=new Map<string,T[]>();
  for(const item of list) { const name=day(item.at); days.set(name,[...days.get(name)??[],item]); }
  return <div className="lg-wrap">{[...days].map(([name,items])=><section key={name} className="lg-day" aria-label={name}><h3 className="lg-day__h">{name}</h3><ol className="lg-list">{items.map(draw)}</ol></section>)}</div>;
 };
 // A comment is Markdown, as an Agent on Hermes writes it (#1038): it is read as the description is, each block in its own
 // direction, and a to-do line in it is a mark nobody ticks there (no onTick).
 const comments=(list:CompanyCard['comments'])=>list.length?byDay(list,comment=>{
  const who='person' in comment.author?comment.author.person:comment.author.agent?.name??c('cwAnAgent');
  const face='person' in comment.author?<Letter name={comment.author.person} size={28}/>:comment.author.agent?<AgentFace agent={comment.author.agent.id} size={28}/>:<NoOne size={28}/>;
  return <li key={comment.id} className="lg-row lg-row--note" aria-busy={comment.id<0||undefined}>{face}<div className="lg-body"><p className="lg-line"><b className="lg-name"><bdi>{who}</bdi></b> <span className="lg-time num">{time(comment.at)}</span></p>
   {comment.body.trim()&&<div className="lg-note lg-note--md" dir={ownDirection(comment.body)}><CardDescription body={comment.body} c={c}/></div>}{card&&<CardFileChips files={card.files.filter(file=>file.comment===comment.id)} href={file=>fileHref(card.id,file.key)} c={c}/>}</div></li>;
 }):empty('cwNoComments');
 const drawn=(events:CompanyCard['activity'],own:CompanyCard['steps']):(CompanyCard['activity'][number]&{step?:true})[]=>!steps?events
  :[...events,...own.map(step=>({...step,agent:null,step:true as const}))].sort((a,b)=>(a.at??0)-(b.at??0)||a.id-b.id);
 const activity=(list:ReturnType<typeof drawn>)=>list.length?byDay(list,event=>{
  const actor=event.agent?.name??event.by??null;
  const phrase=event.step?c(stepKey[event.kind]??'evStatus'):event.kind==='assigned'?event.to?c('evAssigned',event.to.agent?.name??c('cwAnAgent')):c('evUnassigned')
   :event.kind==='edited'&&event.what?c(editedKey[event.what]):c(event.cut?'evCut':eventKey[event.kind]??'evStatus');
  return <li key={event.id} className="lg-row lg-row--quiet" data-event={event.kind}>{event.agent?<AgentFace agent={event.agent.id} size={20}/>:event.by?<Letter name={event.by} size={20}/>:<NoOne size={20}/>}
   <div className="lg-body"><p className="lg-line">{phrase}</p>{event.note&&<div className="lg-note lg-note--md" dir={ownDirection(event.note)}><CardDescription body={event.note} c={c}/></div>}<p className="lg-meta">{actor&&<><bdi>{actor}</bdi><span aria-hidden="true">·</span></>}<span className="lg-time num">{time(event.at)}</span></p></div></li>;
 }):empty('cwNoActivity');
 const runs=(list:CompanyCard['runs'])=>list.length?<ol className="cw-runs">{[...list].reverse().map(run=><li key={run.id} className="cw-run">{run.by?<Letter name={run.by.person} size={28}/>:run.agent?<AgentFace agent={run.agent.id} size={28}/>:<NoOne size={28}/>}<div className="od-field">
   <span className="cw-run__t"><span className="num">#{run.n}</span> · <bdi>{run.by?.person??run.agent?.name??c('cwAnAgent')}</bdi> · <span className={`cw-run__o${run.state==='failed'?' is-fail':run.state==='running'?' is-run':''}`}>{run.state==='running'&&<span className="dot dot--working" aria-hidden="true"/>}{c(runKey[run.state])}</span></span>
   {run.cause&&<span className="cw-run__why">{t(causeKey[run.cause])}{run.cause==='unknown'&&<button type="button" className="btn btn--secondary btn--sm" onClick={()=>pick('log')}>{c('cwOpenLog')}</button>}</span>}
   <span className="cw-run__d num">{at(run.startedAt)}{run.endedAt!=null&&<> → {at(run.endedAt)}</>}</span>{run.summary&&<div className="cw-run__n" dir={ownDirection(run.summary)}><CardDescription body={run.summary} c={c}/></div>}
   {editable&&card&&run.state==='running'&&run.endedAt==null&&<EndRun key={`end:${run.id}`} company={company} board={cardOn} card={card.id} run={run.id} c={c} onDone={talked}/>}</div></li>)}</ol>:empty('cwNoRuns');
 // A tab the Engine has not answered for yet says so; one it answered before keeps that read and says it is not fresh.
 const panel=!card?<p className="cw-said" role={read.state==='failed'?'alert':'status'}>{read.state==='failed'?c('cwReadFailed'):read.state==='missing'?'':c('cwReading')}</p>
  :tab==='comments'?comments([...card.comments,...going.drawn]):tab==='activity'?<>{card.steps.length>0&&<label className="cw-steps"><input type="checkbox" checked={steps} onChange={event=>setSteps(event.target.checked)}/><span>{c('cwSteps')}</span></label>}{activity(drawn(card.activity,card.steps))}</>:tab==='runs'?runs(card.runs):<CardLog key={card.id} company={company} board={cardOn} card={card.id} live={card.column==='running'} c={c}/>;
 // The window's own acts in its More menu (#4908): copies for everyone, an estimate for a Member who may write.
 const copy=(key:string,label:string,words:string):MoreItem=>({key,icon:'copy',label,run:()=>void writeClipboard(words).then(ok=>toast(c(ok?'cwCopied':'cwNotCopied'),ok?undefined:{icon:'x'}))});
 const formats=formatted??!plainFirst;
 const more:MoreItem[]=card?[copy('id',c('cwCopyId'),card.id),copy('title',c('cwCopyTitle'),card.title),...card.workspacePath?[copy('folder',c('cwCopyFolder'),card.workspacePath)]:[],
  ...editable?[{key:'estimate',icon:'chart' as const,label:t('estimateAsk'),run:()=>void estimate.ask()}]:[],
  ...plainFirst?[{key:'markdown',icon:'code' as const,label:c('cwFormatted'),checked:formats,run:()=>markdownChoice.write(company,!formats)}]:[],
  ...handOver?[{key:'hand',icon:'hand' as const,label:t('handOver'),run:()=>handOver(taskHanded(company,card,cardOn))}]:[],...toMessage(t,()=>[taskCarried(company,card,cardOn)])]:[];
 const comment=()=>{ setTab('comments'); requestAnimationFrame(()=>document.getElementById('ta-note')?.focus()); };
 return <PlainWords.Provider value={!formats}><dialog ref={box} className={`cw${full?' is-full':''}${leaving?' is-closing':''}`} aria-labelledby="cw-title" data-card={id}
  // A non-modal window has no cancel on Escape: it closes on its own Escape, unless a menu or field inside took it first.
  onKeyDown={event=>{ if(event.key==='Escape'&&!event.defaultPrevented&&!event.nativeEvent.isComposing) { event.preventDefault(); close(); } }}>
  <div className="cw__inner">
   <header className="cw-head"><div className="cw-head__row">
    {column&&editable&&card?<StatusMenu company={company} board={cardOn} card={card.id} column={column} lead={symbol&&sym(symbol)} columns={shownColumns} manual={shownManual} onBoard={saved}/>
     :column&&<span className="cw-status is-static">{symbol&&sym(symbol)}<span>{columnName}</span></span>}
    {card?.archived&&<span className="cw-status is-static"><ShellIcon name="archive"/><span>{t('cardArchived')}</span></span>}
    {!writer&&<span className="sym sym--mute" role="img" aria-label={c('cwReadOnly')} title={c('cwReadOnly')}><ShellIcon name="eye"/></span>}
    <span className="od-fill"/>
    <button type="button" className="cw-full" aria-pressed={full} onClick={()=>setFull(!full)}><ShellIcon name={full?'collapse':'expand'}/><span>{c(full?'cwSidePeek':'cwOpenFull')}</span></button>
    {card&&<CardMore archived={card.archived} more={more} archive={archive&&(()=>archive(card.id,read.reread))} restore={restore&&(()=>void restore(card.id).then(read.reread))} remove={remove&&(()=>remove(card.id,title,card.column??undefined))} removeLabel={removeLabel}/>}
    <button type="button" className="circle-btn" aria-label={c('cwClose')} title={c('cwCloseTip')} onClick={close}><ShellIcon name="x"/></button>
   </div></header>
   <div className="cw-body">
    <div className="cw-top">
     <TitleEdit key={`title:${id}`} company={company} board={cardOn} card={id} title={title} person={writer?me:''} readAt={read.at} editable={editable} c={c} onSaved={saved}/>
     {read.state==='missing'&&<p className="cw-said is-bad" role="alert">{c('cwMissing')}</p>}
     {card&&read.state==='failed'&&<p className="cw-said" role="status">{c('cwRefreshFailed')}</p>}
     {card?.archived&&<ArchivedCallout restore={restore&&(()=>void restore(card.id).then(read.reread))}/>}
     {card?.agent&&!card.archived&&card.column!=='done'&&<PausedTask agent={card.agent}/>}
     {card&&(card.symbol||card.held)&&<CardCallout key={`${card.id}:${writer}`} company={company} board={cardOn} card={card} writer={writer} roleChanged={roleChanged&&offered.answer} person={writer?me:''} c={c} sym={card.symbol&&!card.held?sym(card.symbol):null} at={epoch=>at(epoch,{weekday:'short',hour:'numeric',minute:'2-digit'})} onDone={talked} onLog={()=>pick('log')}/>}
     {card&&<ReviewCallout key={`review-${card.id}`} company={company} board={cardOn} card={card} writer={writer} person={writer?me:''} c={c} sym={kind=>sym({kind})} label={t(card.symbol?.kind==='reviewFailed'?'symReviewFailed':'symReview')} onDone={talked}/>}
    </div>
    {read.state!=='missing'&&side}
    <div className="cw-main">
     {editable&&card&&<StatusActions key={`actions:${card.id}`} company={company} board={cardOn} card={card} c={c} columnName={value=>columnText(workflow,value)} onDone={talked} onArchive={archive?()=>archive(card.id,read.reread):undefined}/>}
     {card&&<TaskWarnings key={`warnings:${card.id}`} company={company} board={cardOn} card={card} writer={editable} c={c} onDone={talked} onComment={comment}/>}
     {editable&&card&&<TaskNotifications key={`notify:${card.id}`} company={company} board={cardOn} card={card.id} c={c}/>}
     {editable&&card&&<DescriptionEdit key={`description:${card.id}`} company={company} board={cardOn} card={card.id} body={card.description} person={me} readAt={read.at} c={c} onSaved={saved}/>}
     {!editable&&card&&card.description.trim()&&<section className="cw-sec cw-desc-sec" aria-labelledby="cw-h-desc"><h3 className="sr-only" id="cw-h-desc">{c('cwDescription')}</h3><CardDescription body={card.description} c={c}/></section>}
     {card?.latest&&<section className="cw-sec" aria-labelledby="cw-h-latest"><h3 className="cw-h" id="cw-h-latest">{c('cwLatest')}</h3><div className="cw-sum" dir={ownDirection(card.latest)}><CardDescription body={card.latest} c={c}/></div></section>}
     {card?.fieldsRead&&card.column==='done'&&!card.result&&!card.summary&&<p className="cw-said">{c('cwNoResult')}</p>}
     {card&&card.column==='done'&&(card.result||card.summary||card.files.some(file=>file.from==='summary')||card.review?.state==='passed')&&<section className="cw-sec" aria-labelledby="cw-h-res"><h3 className="sr-only" id="cw-h-res">{c('cwResult')}</h3><div className="cw-result">
      {card.result?<div className="cw-sum" dir={ownDirection(card.result)}><CardDescription body={card.result} c={c}/></div>
       :card.summary&&<div className="cw-sum" dir={ownDirection(card.summary)}><CardDescription body={card.summary} c={c}/></div>}
      <CardFileChips files={card.files.filter(file=>file.from==='summary')} href={file=>fileHref(card.id,file.key)} c={c}/><PassedLine card={card} c={c} sym={sym({kind:'passed'})}/></div></section>}
     {card&&card.childResults.length>0&&<section className="cw-sec cw-child-results" aria-labelledby="cw-h-children">
      <div className="cw-h-row"><h3 className="cw-h" id="cw-h-children">{c('cwChildResults')}</h3><span className="cw-h__n">{c('cwChildResultsDone',card.childResults.filter(child=>child.status==='done').length,card.childResults.length)}</span></div>
      <ul className="cw-child-list">{card.childResults.map(child=><li key={child.id} className="cw-child">
       <div className="cw-child__head"><a className="od-truncate cw-child__open" dir="auto" href={cardHref(child.id)} onClick={event=>{ if(!opensHere(event,event.currentTarget)) return; event.preventDefault(); showCard(child.id); }}>{child.title||child.id}</a><span className="cw-child__status">{columnText(workflow,child.status)}</span></div>
       {child.result?<div className="cw-run__n" dir={ownDirection(child.result)}><CardDescription body={child.result} c={c}/></div>:<p className="cw-said">{c('cwChildNoResult')}</p>}
      </li>)}</ul></section>}
    </div>
    {read.state!=='missing'&&<section className="cw-feed" aria-label={c('cwFeed')}>
     <div className="segmented cw-tabs" role="tablist" aria-label={c('cwTabs')} onKeyDown={tabKeys}>
      {tabs.map(([key,name,label,count])=><button key={key} type="button" role="tab" id={`cw-tab-${key}`} className="cw-tab" aria-selected={tab===key} aria-controls="cw-list" tabIndex={tab===key?0:-1}
        aria-label={count==null?label:`${label} ${count}`} title={tab===key?undefined:label} onClick={()=>pick(key)}>
       <ShellIcon name={name}/>{tab===key&&<span>{label}</span>}{count!=null&&<span className="num cw-tabs__n">{count}</span>}</button>)}
     </div>
     <div className="cw-list" id="cw-list" role="tabpanel" aria-labelledby={`cw-tab-${tab}`} tabIndex={-1}>{panel}</div>
     <div className="cw-comp">{roleChanged?<p className="cw-said is-bad" role="alert">{c('cwRoleChanged')}</p>
      :!writer?<p className="ro-line"><ShellIcon name="eye"/><span>{c('cwReadOnly')}</span></p>
      :card&&!card.archived&&<CommentField key={card.id} company={company} board={cardOn} card={card} person={me} c={c} onGoing={going.send} onDone={answer=>{ going.answered(); talked(answer); }}/>}</div>
    </section>}
   </div>
  </div>
 </dialog></PlainWords.Provider>;
}
