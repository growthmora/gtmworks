'use client';
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { AgentFace } from '@/components/agent-face';
import { ArchiveConfirm } from '@/app/archive-confirm';
import { toast } from '@/app/toast';
import type { ArchiveStop } from '@/lib/archive-stops';
import type { BoardAnswer, BoardCardSeen } from '@/app/card-window';
import type { CardLine } from '@/lib/business-lines-skill.mjs';
import { useLineWords } from '@/app/card-line';
import { boardChoice, boardQuery, useBoardChoice } from '@/app/board-read';
import './board-archive.css';
import { counted } from '@/lib/i18n.mjs';
import { readOrder } from '@/lib/read-order';

// Archiving and restoring Cards on the Engine's board (spec #831, #842; design-reference-card: cwArchive, cwUndo,
// cwRestore, cwConfirm, the board's archive icon, .arch-list). One Card from its window's More menu, several from select
// mode, or everything shown in Done. A Card an Agent works on, or one waiting on a person's answer, asks once in the one
// confirmation, from what the board last read; the server checks again and answers what would stop when the board had
// it wrong. The board is drawn from the answer, a toast says how many were archived with Undo, which puts them back as
// they were, and a Card left as it was is named. The archived list, in place of the columns, reads the Engine fifty
// Cards at a time, newest made first, and its search asks the server.

type Answer=BoardAnswer&{archived?:string[],restored?:string[],left?:string[],unlogged?:string[],stops?:ArchiveStop[],error?:string};
async function send(company:string,board:string,method:'POST'|'PATCH',body:object):Promise<{status:number,answer:Answer|null}> {
 try {
  const response=await fetch(`/api/board/archive?board=${encodeURIComponent(board)}`,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {status:response.status,answer:await response.json().catch(()=>null) as Answer|null};
 } catch { return {status:0,answer:null}; }
}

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
 const [notLogged,setNotLogged]=useState<{titles:string[]}|null>(null);
 // Every title the board has shown, so a Card that left it meanwhile is still named.
 const titles=useRef(new Map<string,string>());
 useEffect(()=>{ for(const card of cards) titles.current.set(card.id,card.title); },[cards]);
 const named=(ids:string[],restore:boolean)=>setLeft(ids.length?{restore,titles:ids.map(id=>titles.current.get(id)??'')}:null);
 const unlogged=(ids:string[])=>setNotLogged(ids.length?{titles:ids.map(id=>titles.current.get(id)??'')}:null);
 async function restore(ids:string[],{undo=false,board=boardChoice(company)}:{undo?:boolean,board?:string}={}) {
  setLeft(null); setNotLogged(null);
  const {status,answer}=await send(company,board,'PATCH',{company,cards:ids,undo});
  if(status!==200||!answer) { toast(t('cardRestoreRefused'),{icon:'x'}); return []; }
  onBoard(answer); onChange();
  const done=answer.restored??[];
  named(answer.left??[],true);
  unlogged(answer.unlogged??[]);
  if(done.length) toast(done.length>1?t('cardsRestoredToast',done.length):t('cardRestoredToast'),{icon:'restore'});
  return done;
 }
 /** Archives the Cards, asking once first when something stops; `done` runs once they are archived. */
 async function archive(ids:string[],{stop=false,done,board=boardChoice(company)}:{stop?:boolean,done?:()=>void,board?:string}={}) {
  setLeft(null); setNotLogged(null);
  if(!stop) {
   const stops=stopsOf(ids.flatMap(id=>cards.filter(card=>card.id===id)));
   if(stops.length) { setConfirming({ids,stops,done,board}); return; }
  }
  const {status,answer}=await send(company,board,'POST',{company,cards:ids,stop});
  if(status===409&&answer?.stops?.length) { setConfirming({ids,stops:answer.stops,done,board}); return; }
  if(status!==200||!answer) { toast(t('cardArchiveFailedRetry'),{icon:'x'}); return; }
  onBoard(answer); onChange();
  const archived=answer.archived??[];
  named(answer.left??[],false);
  unlogged(answer.unlogged??[]);
  if(archived.length) {
   done?.();
   toast(archived.length>1?t('cardsArchivedToast',archived.length):t('cardArchivedToast'),{icon:'archive',action:{label:t('cardUndo'),run:()=>void restore(archived,{undo:true,board})}});
  }
 }
 const quoted=(title:string)=><>“<bdi>{title}</bdi>”</>;
 const namedLine=(key:string,list:string[])=>{ const [before,after]=t(key,'\u0000').split('\u0000');
  return <p role="alert" className="work-error bsel-left">{before}{list.map((title,n)=><Fragment key={n}>{n>0&&t('boardNamesJoin')}{quoted(title)}</Fragment>)}{after}</p>; };
 const leftLine=left&&namedLine(`board${left.restore?'Restore':'Archive'}Left${left.titles.length>1?'Many':'One'}`,left.titles);
 const notLoggedLine=notLogged&&namedLine('boardArchiveNotLogged',notLogged.titles);
 const confirm=confirming&&<ArchiveConfirm stops={confirming.stops} heading={t(...counted('archiveConfirm',confirming.ids.length))}
  heads={{run:t('boardStopsRun'),question:t('boardStopsQuestion'),permission:t('boardStopsPermission'),hand:t('boardStopsHand'),approval:t('boardStopsApproval')}}
  confirm={()=>{ const {ids,done,board}=confirming; setConfirming(null); void archive(ids,{stop:true,done,board}); }} cancel={()=>setConfirming(null)}/>;
 return {archive,restore,confirm,left:<>{notLoggedLine}{leftLine}</>,clearLeft:()=>{ setLeft(null); setNotLogged(null); }};
}

/**
 * The Card window's More menu (design-reference-card: #cw-more, popHTML 'more'), for a Member who may write: "Archive
 * the card", or "Restore the card" once it is archived, and for an Administrator or a Manager "Delete the task" (#2161). Enter or a press opens it with the keyboard on its item, Escape
 * closes it back to its button without closing the Card, and the keyboard is back on the button after a choice.
 */
export function CardMore({archived,archive,restore,remove,removeLabel}:{archived:boolean,archive:()=>void,restore:()=>void,remove?:()=>void,removeLabel?:string}) {
 const {t}=useI18n(); const menuId=useId();
 const [open,setOpen]=useState(false);
 const button=useRef<HTMLButtonElement>(null); const menu=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!open) return;
  menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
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
   const items=[...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')??[])]; if(!items.length) return;
   const at=items.indexOf(document.activeElement as HTMLElement);
   items[(at+(event.key==='ArrowDown'?1:items.length-1))%items.length].focus();
  }
 };
 return <div className="cw-menu cw-more">
  <button ref={button} type="button" className="circle-btn" aria-haspopup="menu" aria-expanded={open} aria-controls={open?menuId:undefined} aria-label={t('cardMore')} title={t('cardMore')}
   onClick={()=>setOpen(!open)}><ShellIcon name="dots"/></button>
  {open&&<div ref={menu} className="menu cw-pop" id={menuId} role="menu" aria-label={t('cardMore')} onKeyDown={keys}>
   {archived?<button type="button" className="menu__item" role="menuitem" onClick={()=>choose(restore)}><ShellIcon name="restore"/><span className="menu__t">{t('cardRestore')}</span></button>
    :<button type="button" className="menu__item" role="menuitem" onClick={()=>choose(archive)}><ShellIcon name="archive"/><span className="menu__t">{t('cardArchive')}</span></button>}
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

/**
 * The archived Cards in place of the columns: fifty at a time, "Show more" for the next fifty, the search asking the
 * server for every archived title. Each row opens the Card over the board; a Member who may write restores it. `version`
 * reads the list again from its start; `total` tells the board how many there are.
 * Each read, from the start or the next fifty, takes its number when it is asked for (the store ADR's point 5,
 * lib/read-order.ts): an answer older than one drawn is dropped, so a "Show more" asked before the list is read again
 * never puts the older list back over the newer one (#2984). A failed read draws nothing.
 */
export function ArchivedList({company,writer,query,version,cardHref,openCard,restore,total}:{company:string,writer:boolean,query:string,version:number,
 cardHref:(id:string)=>string,openCard:(event:MouseEvent<HTMLAnchorElement>,id:string)=>void,restore:(ids:string[])=>void,total:(count:number)=>void}) {
 const {t,locale}=useI18n(); const lineWords=useLineWords(); const board=useBoardChoice(company);
 const [page,setPage]=useState<(Page&{query:string})|null>(null); const [state,setState]=useState<'reading'|'read'|'failed'>('reading');
 const said=useRef(total); useEffect(()=>{ said.current=total; });
 const [order]=useState(readOrder);
 async function read(from:number,keep:Archived[]) {
  setState('reading');
  const answer=await fetch(`/api/board/archive?company=${encodeURIComponent(company)}&from=${from}&q=${encodeURIComponent(query)}&${boardQuery(company)}`,{cache:'no-store'})
   .then(async response=>response.ok?await response.json() as Page:null,()=>null);
  return answer?{...answer,cards:[...keep,...answer.cards]}:null;
 }
 useEffect(()=>{
  let live=true;
  // A read again fences every read asked before it: a "Show more" still out would answer onto the list before, and the
  // list waits for the read again (its `reading`), so no "Show more" is asked from that list either (#2984).
  order.fence();
  const timer=setTimeout(()=>{ const asked=order.next(); void read(0,[]).then(found=>{
   if(!live||order.older(asked)) return;
   if(found&&order.draw(asked)) { setPage({...found,query}); said.current(found.total); setState('read'); } else setState('failed'); }); },query?250:0);
  return ()=>{ live=false; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is this render's; the list reads again on these
 },[company,board,query,version]);
 const more=async()=>{
  if(!page?.next) return;
  const asked=order.next(); const found=await read(page.next,page.cards);
  if(order.older(asked)) return;
  if(found&&order.draw(asked)) { setPage({...found,query}); setState('read'); } else setState('failed');
 };
 const made=(epoch:number|null)=>epoch==null?'':new Date(epoch*1000).toLocaleDateString(locale,{day:'numeric',month:'short'});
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
  :state==='failed'?<p className="col-empty arch-empty" role="alert"><b>{t('boardArchivedFailed')}</b></p>
  :page?<div className="col-empty arch-empty"><b>{t(page.query?'boardArchivedNoMatch':'boardArchivedEmpty')}</b></div>:<p role="status" className="board-status">{t('boardReading')}</p>}
  {cards.length>0&&state==='failed'&&<p className="board-status" role="alert">{t('boardArchivedFailed')}</p>}
  {page?.next!=null&&<button type="button" className="btn btn--secondary btn--sm arch-more" aria-busy={state==='reading'||undefined} disabled={state==='reading'} onClick={()=>void more()}>{t('boardArchivedMore')}</button>}
 </div>;
}
