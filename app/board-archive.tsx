'use client';
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { ArchiveConfirm } from '@/app/archive-confirm';
import { LeftLine } from '@/app/board-left';
import { inParts } from '@/lib/in-parts.mjs';
import { bulkLimit } from '@/lib/task-id.mjs';
import { toast } from '@/app/toast';
import type { ArchiveStop } from '@/lib/archive-stops';
import type { BoardAnswer, BoardCardSeen } from '@/app/card-window';
import type { CardLine } from '@/lib/business-lines-skill.mjs';
import { useLineWords } from '@/app/card-line';
import { boardChoice, boardQuery, useBoardChoice } from '@/app/board-read';
import './board-archive.css';
import { counted } from '@/lib/i18n.mjs';
import { readOrder } from '@/lib/read-order';
import { yearSaid } from '@/lib/work-date.mjs';
import { TryAgain } from './try-again';

// Archiving and restoring Cards on the Engine's board (spec #831, #842; design-reference-card: cwArchive, cwUndo,
// cwRestore, cwConfirm, the board's archive icon, .arch-list). One Card from its window's More menu, several from select
// mode, or everything shown in Done. A Card an Agent works on, or one waiting on a person's answer, asks once in the one
// confirmation, from what the board last read; the server checks again and answers what would stop when the board had
// it wrong. The board is drawn from the answer, a toast says how many were archived with Undo, which puts them back as
// they were, and a Card left as it was is named. The archived list, in place of the columns, reads the Engine fifty
// Cards at a time, newest made first, and its search asks the server.

type Answer=BoardAnswer&{archived?:string[],restored?:string[],left?:string[],unlogged?:string[],stops?:ArchiveStop[],error?:string};
type Sent={status:number,answer:Answer|null};
async function send(company:string,board:string,method:'POST'|'PATCH',body:object):Promise<Sent> {
 try {
  const response=await fetch(`/api/board/archive?board=${encodeURIComponent(board)}`,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,answer:await response.json().catch(()=>null) as Answer|null};
 } catch { return {status:0,answer:null}; }
}

/** Asks for all the Cards, `bulkLimit` at a time (lib/in-parts.mjs). */
const sendAll=async(company:string,board:string,method:'POST'|'PATCH',cards:string[],body:object)=>{
 const {taken,refused,unanswered}=await inParts(cards,bulkLimit,part=>send(company,board,method,{company,cards:part,...body}),({status,answer}:Sent)=>status===200&&!!answer);
 return {answers:taken.flatMap(({answer})=>answer?[answer]:[]),refused,unanswered};
};

/** What archiving the Cards would stop, as the board last read them: an Agent at work, or a question waiting on a person. */
function stopsOf(cards:BoardCardSeen[]):ArchiveStop[] {
 return cards.flatMap(card=>{ const kind=card.symbol?.kind==='working'?'run':card.symbol?.kind==='question'?'question':null;
  return kind?[{about:card.id,kind,title:card.title,agent:card.agent?.name??null,agent_id:card.agent?.id??null}]:[]; });
}

/**
 * The board's archive and restore: `archive` and `restore` send them, `confirm` is the one confirmation while it is
 * open, `left` the line naming the Cards left as they were. `onBoard` takes the board an answer carries, `onChange` is
 * told after any change, so the archived list reads again.
 */
export function useArchive({company,cards,onBoard,onChange}:{company:string,cards:BoardCardSeen[],onBoard:(answer:BoardAnswer)=>void,onChange:()=>void}) {
 const {t}=useI18n();
 const [confirming,setConfirming]=useState<{ids:string[],stops:ArchiveStop[],done?:()=>void,board?:string}|null>(null);
 const [left,setLeft]=useState<{restore:boolean,titles:string[]}|null>(null);
 const [notLogged,setNotLogged]=useState<{titles:string[]}|null>(null); const [noAnswer,setNoAnswer]=useState<string[]>([]);
 // The Tasks an act is on its way for: many take a while, and a second press meanwhile asks for none of them again, which would
 // name them all as changed by someone else.
 const [busy,setBusy]=useState(false); const going=useRef(new Set<string>());
 const once=async<T,>(asked:string[],act:(ids:string[])=>Promise<T>,none:T):Promise<T>=>{
  const ids=asked.filter(id=>!going.current.has(id)); if(!ids.length) return none;
  for(const id of ids) going.current.add(id); setBusy(true);
  try { return await act(ids); } finally { for(const id of ids) going.current.delete(id); setBusy(going.current.size>0); }
 };
 // Every title the board has shown, so a Card that left it meanwhile is still named.
 const titles=useRef(new Map<string,string>());
 useEffect(()=>{ for(const card of cards) titles.current.set(card.id,card.title); },[cards]);
 const named=(ids:string[],restore:boolean)=>setLeft(ids.length?{restore,titles:ids.map(id=>titles.current.get(id)??'')}:null);
 const settle=()=>{ setLeft(null); setNotLogged(null); setNoAnswer([]); };
 const unlogged=(ids:string[])=>setNotLogged(ids.length?{titles:ids.map(id=>titles.current.get(id)??'')}:null);
 const restore=(asked:string[],{undo=false,board=boardChoice(company)}:{undo?:boolean,board?:string}={})=>once(asked,async ids=>{
  settle();
  const {answers,unanswered}=await sendAll(company,board,'PATCH',ids,{undo}); const last=answers.at(-1);
  if(!last) { toast(t('cardRestoreRefused'),{icon:'x'}); return []; }
  onBoard(last); onChange();
  const done=answers.flatMap(answer=>answer.restored??[]);
  named(answers.flatMap(answer=>answer.left??[]),true);
  unlogged(answers.flatMap(answer=>answer.unlogged??[]));
  setNoAnswer(unanswered.map(id=>titles.current.get(id)??''));
  if(done.length) toast(done.length>1?t('cardsRestoredToast',done.length):t('cardRestoredToast'),{icon:'restore'});
  return done;
 },[] as string[]);
 /** Archives the Cards, asking once first when something stops; `done` runs once they are archived. */
 const archive=(asked:string[],{stop=false,done,board=boardChoice(company)}:{stop?:boolean,done?:()=>void,board?:string}={})=>once(asked,async ids=>{
  settle();
  if(!stop) {
   const stops=stopsOf(ids.flatMap(id=>cards.filter(card=>card.id===id)));
   if(stops.length) { setConfirming({ids,stops,done,board}); return; }
  }
  const {answers,refused,unanswered}=await sendAll(company,board,'POST',ids,{stop}); const last=answers.at(-1);
  // One of them began work since the board was read: it and the ones after it are asked about; the ones before are archived.
  const stops=refused?.status===409?refused.answer?.stops??[]:[];
  if(stops.length) setConfirming({ids:unanswered,stops,done,board});
  if(!last) { if(!stops.length) toast(t('cardArchiveFailedRetry'),{icon:'x'}); return; }
  onBoard(last); onChange();
  const archived=answers.flatMap(answer=>answer.archived??[]);
  named(answers.flatMap(answer=>answer.left??[]),false);
  unlogged(answers.flatMap(answer=>answer.unlogged??[]));
  if(!stops.length) setNoAnswer(unanswered.map(id=>titles.current.get(id)??''));
  if(archived.length) {
   done?.();
   toast(archived.length>1?t('cardsArchivedToast',archived.length):t('cardArchivedToast'),{icon:'archive',action:{label:t('cardUndo'),undoes:true,run:()=>void restore(archived,{undo:true,board})}});
  }
 },undefined);
 const namedLine=(key:string,list:string[])=><LeftLine className="work-error bsel-left" sentence={t(key,'\u0000')} titles={list}/>;
 const leftLine=left&&namedLine(`board${left.restore?'Restore':'Archive'}Left${left.titles.length>1?'Many':'One'}`,left.titles);
 const notLoggedLine=notLogged&&namedLine('boardArchiveNotLogged',notLogged.titles);
 const confirm=confirming&&<ArchiveConfirm stops={confirming.stops} heading={t(...counted('archiveConfirm',confirming.ids.length))}
  heads={{run:t('boardStopsRun'),question:t('boardStopsQuestion'),permission:t('boardStopsPermission'),hand:t('boardStopsHand'),approval:t('boardStopsApproval')}}
  confirm={()=>{ const {ids,done,board}=confirming; setConfirming(null); void archive(ids,{stop:true,done,board}); }} cancel={()=>setConfirming(null)}/>;
 return {archive,restore,confirm,busy,left:<>{notLoggedLine}{leftLine}{noAnswer.length>0&&namedLine('boardNoAnswer',noAnswer)}</>,clearLeft:settle};
}

/**
 * The Card window's More menu (design-reference-card: #cw-more, popHTML 'more'), for a Member who may write: "Archive
 * the card", or "Restore the card" once it is archived, and for an Administrator or a Manager "Delete the task" (#2161). Enter or a press opens it with the keyboard on its item, Escape
 * closes it back to its button without closing the Card, and the keyboard is back on the button after a choice. `more`
 * are the window's own acts between them (#4908), its copies among them, which a Viewer has too: `archive` and `restore` are
 * left out for one.
 */
export type MoreItem={key:string,icon:import('@/components/shell-icon').ShellIconName,label:string,run:()=>void,checked?:boolean};
export function CardMore({archived,more=[],archive,restore,remove,removeLabel}:{archived:boolean,more?:MoreItem[],archive?:()=>void,restore?:()=>void,remove?:()=>void,removeLabel?:string}) {
 const {t}=useI18n(); const menuId=useId();
 const [open,setOpen]=useState(false);
 const button=useRef<HTMLButtonElement>(null); const menu=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open) return;
  menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
  const outside=(event:PointerEvent)=>{ if(!menu.current?.contains(event.target as Node)&&!button.current?.contains(event.target as Node)) setOpen(false); };
  document.addEventListener('pointerdown',outside);
  return ()=>document.removeEventListener('pointerdown',outside);
 },[open]);
 const choose=(run:()=>void)=>{ setOpen(false); button.current?.focus(); run(); };
 const keys=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); }
  else if(event.key==='Tab') setOpen(false);
  else if(event.key==='ArrowDown'||event.key==='ArrowUp') {
   // The menu's items are walked with the arrow keys, round the ends (Archive, and Delete for an Administrator or a Manager).
   event.preventDefault();
   const items=[...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]')??[])]; if(!items.length) return;
   const at=items.indexOf(document.activeElement as HTMLElement);
   items[(at+(event.key==='ArrowDown'?1:items.length-1))%items.length].focus();
  }
 };
 return <div className="cw-menu cw-more">
  <button ref={button} type="button" className="circle-btn" aria-haspopup="menu" aria-expanded={open} aria-controls={open?menuId:undefined} aria-label={t('cardMore')} title={t('cardMore')}
   onClick={()=>setOpen(!open)}><ShellIcon name="dots"/></button>
  {open&&<div ref={menu} className="menu cw-pop" id={menuId} role="menu" aria-label={t('cardMore')} onKeyDown={keys}>
   {archived?restore&&<button type="button" className="menu__item" role="menuitem" onClick={()=>choose(restore)}><ShellIcon name="restore"/><span className="menu__t">{t('cardRestore')}</span></button>
    :archive&&<button type="button" className="menu__item" role="menuitem" onClick={()=>choose(archive)}><ShellIcon name="archive"/><span className="menu__t">{t('cardArchive')}</span></button>}
   {more.length>0&&(archive||restore)&&<div className="menu__sep" role="separator"/>}
   {more.map(item=><button key={item.key} type="button" className="menu__item" role={item.checked===undefined?'menuitem':'menuitemcheckbox'} aria-checked={item.checked} onClick={()=>choose(item.run)}><ShellIcon name={item.icon}/><span className="menu__t">{item.label}</span>{item.checked&&<ShellIcon name="check"/>}</button>)}
   {more.length>0&&remove&&!archived&&<div className="menu__sep" role="separator"/>}
   {/* Deleting for good (#2161): an Administrator's or a Manager's, and of a Task that is not archived; its own confirmation asks first. */}
   {remove&&!archived&&<button type="button" className="menu__item" role="menuitem" onClick={()=>choose(remove)}><ShellIcon name="trash"/><span className="menu__t">{removeLabel}</span></button>}
  </div>}
 </div>;
}

/** An archived Card's callout above its details (design-reference-card: cwCalloutHTML's archived branch): it is read
 * only until it is restored, with Restore for a Member who may write. */
export function ArchivedCallout({restore}:{restore?:()=>void}) {
 const {t}=useI18n();
 return <section className="cw-call cw-call--arch" aria-label={t('cardArchived')}><div className="cw-call__head cw-call__head--c">
  <span className="cw-call__ic" aria-hidden="true"><ShellIcon name="archive"/></span><p className="cw-call__q">{t('cardArchivedReadOnly')}</p>
  {restore&&<button type="button" className="btn btn--primary btn--sm cw-call__end" onClick={restore}><ShellIcon name="restore"/><span>{t('cardRestoreShort')}</span></button>}
 </div></section>;
}

type Archived={id:string,title:string,agent:{id:string,name:string}|null,line:CardLine|null,createdAt:number|null};
type Page={cards:Archived[],total:number,next:number|null};
const firstArchived=50;

/**
 * The archived Cards in place of the columns: fifty at a time, "Show more" for the next fifty, the search asking the
 * server for every archived title. Each row opens the Card over the board; a Member who may write restores it. `version`
 * reads the list again, as far as it was read; `total` tells the board how many there are.
 * Every read is of the list from its start, so a Task archived or restored meanwhile makes "Show more" skip none and draw
 * none twice, and a restore far down the list leaves the reader there. Each read takes its number when it is asked for (the store ADR's point 5,
 * lib/read-order.ts): an answer older than one drawn is dropped, so a "Show more" asked before the list is read again
 * never puts the older list back over the newer one (#2984). A failed read draws nothing.
 */
export function ArchivedList({company,writer,query,version,cardHref,openCard,restore,total}:{company:string,writer:boolean,query:string,version:number,
 cardHref:(id:string)=>string,openCard:(event:MouseEvent<HTMLAnchorElement>,id:string)=>void,restore:(ids:string[])=>void,total:(count:number)=>void}) {
 const {t,locale}=useI18n(); const lineWords=useLineWords(); const board=useBoardChoice(company);
 const [page,setPage]=useState<(Page&{query:string})|null>(null); const [state,setState]=useState<'reading'|'read'|'failed'>('reading');
 const said=useRef(total); useEffect(()=>{ said.current=total; });
 const [order]=useState(readOrder);
 // How many are drawn or asked for, and of which search: another search begins again at fifty.
 const reach=useRef({list:'',count:firstArchived});
 // A press of "Try again" leaves the line it stands on until the answer, so it keeps the keyboard.
 function read(count:number,again=false) {
  if(!again) setState('reading');
  return order.ask(signal=>fetch(`/api/board/archive?company=${encodeURIComponent(company)}&count=${count}&q=${encodeURIComponent(query)}&${boardQuery(company)}`,{cache:'no-store',signal})
   .then(async response=>response.ok?await response.json() as Page:null),
   found=>{ reach.current.count=count; setPage({...found,query}); said.current(found.total); setState('read'); },{failed:()=>setState('failed')});
 }
 useEffect(()=>{
  // A read again fences every read asked before it: a "Show more" still out would answer onto the list before, and the
  // list waits for the read again (its `reading`), so no "Show more" is asked from that list either (#2984).
  order.fence();
  const list=`${company}|${board}|${query}`; if(reach.current.list!==list) reach.current={list,count:firstArchived};
  let leave=()=>{};
  const timer=setTimeout(()=>{ leave=read(reach.current.count); },query?250:0);
  return ()=>{ leave(); clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is this render's; the list reads again on these
 },[company,board,query,version]);
 const more=()=>{ if(page?.next) read(page.next); };
 const made=(epoch:number|null)=>epoch==null?'':new Date(epoch*1000).toLocaleDateString(locale,{day:'numeric',month:'short',...yearSaid(epoch*1000)});
 const face=(card:Archived):ReactNode=>card.agent?<span aria-hidden="true"><AgentFace agent={card.agent.id} size={24}/></span>
  :<span className="arch-none" aria-hidden="true"/>;
 const cards=page?.cards??[];
 return <div className="arch">
  {cards.length?<div className="panel-card arch-list"><p className="arch-head" aria-hidden="true">{t('boardArchivedMade')}</p><ul aria-label={t('boardArchivedCards')}>{cards.map(card=><li key={card.id} className="arch-row">
   <a className="arch-open" href={cardHref(card.id)} onClick={event=>openCard(event,card.id)}>{face(card)}
    <span className="od-field"><span className="arch-t authored-title" dir="auto">{card.title}</span>
     <span className="arch-d">{[card.agent?.name||t('boardCardNoOne'),card.line&&card.line.kind!=='whole'?lineWords(card.line):null].filter(Boolean).map((part,n)=><Fragment key={n}>{n>0&&' · '}<bdi>{part}</bdi></Fragment>)}</span></span>
    <span className="arch-made num"><span className="sr-only">{t('boardArchivedMade')} </span>{made(card.createdAt)}</span></a>
   {writer&&<button type="button" className="ib" aria-label={t('boardRestoreCard',card.title)} title={t('cardRestoreShort')} onClick={()=>restore([card.id])}><ShellIcon name="restore"/></button>}
  </li>)}</ul></div>
  :state==='failed'?<p className="col-empty arch-empty" role="alert"><b>{t('boardArchivedFailed')}</b> <TryAgain again={()=>read(reach.current.count,true)}/></p>
  :page?<div className="col-empty arch-empty"><b>{t(page.query?'boardArchivedNoMatch':'boardArchivedEmpty')}</b></div>:<p role="status" className="board-status">{t('boardReading')}</p>}
  {cards.length>0&&state==='failed'&&<p className="board-status" role="alert"><span>{t('boardArchivedFailed')}</span> <TryAgain again={()=>read(reach.current.count,true)}/></p>}
  {page?.next!=null&&<button type="button" className="btn btn--secondary btn--sm arch-more" aria-busy={state==='reading'||undefined} disabled={state==='reading'} onClick={more}>{t('boardArchivedMore')}</button>}
 </div>;
}
