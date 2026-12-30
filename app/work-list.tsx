'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import { openOnBoard } from '@/lib/plan-board-open';
import { lastBoardPatience, planAddress, recentBoardsPath } from '@/lib/plan-board-last.mjs';
import { readOrder } from '@/lib/read-order';
import { whiteboardsOpened } from '@/lib/whiteboards/opened';
import { withinLimit } from '@/lib/within-limit';
import { askOpenBeside, carriedPage } from './beside-carry';
import { useMac } from './command-search';
import { useNarrow } from './frame';
import { menuItems, menuKeys } from './more-menu';
import { workPlaces } from './work-tabs';

// The list beside Work in the rail (#5147): the pointer resting on Work opens it, with Work's own places first and under them the
// boards the person opened last, Plan boards and whiteboards together. It is a short cut and never in the way: a press on Work
// goes where it always does, passing over opens nothing, and it takes the focus only from the keyboard, by the right arrow.

type Who={slug:string,company:string,person:string,plan:boolean};
type Board={id:string,kind:'plan'|'whiteboard',name:string,at:number,href:string};
const boardsShown=5;
const kinds={plan:{icon:'calendar',word:'workListPlanBoard'},whiteboard:{icon:'branch',word:'workListWhiteboard'}} as const;
// How long the pointer rests before the list opens, as before a Conversation's card (app/conversation-card.tsx), and how long
// it may be on neither Work nor the list on its way from one to the other. The boards are asked for once it has stopped on Work
// (`stopFor`), so that a person who only comes to press Work has nothing asked beside the board their press asks for.
const stopFor=120, restFor=400, crossFor=250;
const clockSlack=5000;
type Read={boards?:unknown,clock:number}|null;
/** What an address answers, or null when it cannot be read in time: the places need nothing of it. `clock`: how far the
 * server's clock is ahead of this browser's, which a board opened here is put in order with the Plan's boards by; nothing when they agree to
 * within `clockSlack`, for an answer tells its hour in whole seconds and has been on its way. An answer for another person,
 * who signed in in another tab while this one still shows the first, is none. */
const read=(address:string,person:string,asked:AbortSignal):Promise<Read>=>withinLimit(asked,async signal=>{
 const answer=await fetch(address,{cache:'no-store',signal}); if(!answer.ok) return null;
 const clock=Date.parse(answer.headers.get('date')??'')-Date.now();
 const told=await answer.json() as {boards?:unknown,person?:string}; if(told.person!==person) return null;
 return {boards:told.boards,clock:Math.abs(clock)>clockSlack?clock:0};
},lastBoardPatience).catch(()=>null);
const listed=<T,>(answer:Read)=>Array.isArray(answer?.boards)?answer.boards as T[]:[];

/** The boards the person opened last, the latest first: only those the Plan board and the whiteboards say are theirs to see now. */
async function boardsOpened({slug,company,person,plan}:Who,untitled:string,signal:AbortSignal):Promise<Board[]> {
 const mine=new Map(whiteboardsOpened(person,company).map(one=>[one.id,one.at]));
 const [plans,whiteboards]=await Promise.all([plan?read(`/c/${slug}/plan/addon${recentBoardsPath}?limit=${boardsShown}`,person,signal):null,mine.size?read(`/api/whiteboards?company=${company}`,person,signal):null]);
 return [
  ...listed<{id:string,name:string,viewedAt:string}>(plans).map(({id,name,viewedAt}):Board=>({id,kind:'plan',name,at:Date.parse(viewedAt),href:planAddress(slug,id)})),
  ...listed<{id:string,title:string|null,topic:string|null,archived:boolean}>(whiteboards).filter(one=>!one.archived&&mine.has(one.id))
   .map(({id,title,topic}):Board=>({id,kind:'whiteboard',name:title??topic??untitled,at:mine.get(id)!+(whiteboards?.clock??0),href:`/c/${slug}/work/whiteboards/${id}`})),
 ].sort((one,other)=>other.at-one.at).slice(0,boardsShown);
}

/** What Work's link says of the list. */
export type WorkDoors={'aria-haspopup':'menu','aria-expanded':boolean,'aria-controls'?:string};

/** Work's link, drawn by `children`, with its list. `going`: how many Tasks go on now, in words, or nothing. */
export function WorkList({children,going,...who}:Who&{going?:string,children:(doors:WorkDoors)=>ReactNode}) {
 const {t}=useI18n(); const id=useId(); const {slug,plan}=who; const narrow=useNarrow(), mac=useMac();
 const [open,setOpen]=useState(false); const [boards,setBoards]=useState<Board[]>([]);
 const box=useRef<HTMLDivElement>(null); const pop=useRef<HTMLDivElement>(null);
 const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined); const [reads]=useState(()=>readOrder()); const asking=useRef<(()=>void)|null>(null); const here=useRef(false);
 const link=()=>box.current?.querySelector<HTMLElement>('a')??null;
 const onWork=(event:{target:EventTarget})=>event.target instanceof Node&&!!link()?.contains(event.target);
 // Nothing is set while it is closed: that is every plain press on Work, and its render would come before the page's.
 const close=()=>{ clearTimeout(timer.current); if(open) setOpen(false); };
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 // Asked as the person comes to Work, once, so the names are there by the time the list opens.
 const ask=()=>{
  if(asking.current) return;
  if(boards.length) setBoards([]);
  asking.current=reads.ask(signal=>boardsOpened(who,t('workListUntitled'),signal),found=>{ asking.current=null; if(found.length) setBoards(found); });
 };
 const pressed=()=>{ asking.current?.(); asking.current=null; close(); };
 // A move and not the browser's word that the pointer entered, which it also gives of a page that opens under a pointer at
 // rest. Once it has come, only leaving lets it come again, so the list does not open anew after a press.
 const come=(event:PointerEvent)=>{
  if(here.current||event.pointerType==='touch'||event.buttons) return;
  here.current=true; clearTimeout(timer.current); if(open) return;
  timer.current=setTimeout(()=>{ ask(); timer.current=setTimeout(()=>setOpen(true),restFor-stopFor); },stopFor);
 };
 const leave=(event:PointerEvent)=>{
  if(event.pointerType==='touch') return;
  here.current=false; clearTimeout(timer.current);
  // A person who went into it by the keyboard keeps it, wherever the pointer lies, and so does one who carries a board out of it (#5172).
  if(open) timer.current=setTimeout(()=>{ if(!pop.current?.contains(document.activeElement)&&!carriedPage.get()) setOpen(false); },crossFor);
 };
 const key=(event:KeyboardEvent<HTMLElement>)=>{
  if(open&&event.key==='ArrowLeft') { event.preventDefault(); close(); link()?.focus(); return; }
  if(!onWork(event)||event.key!=='ArrowRight'||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey) return;
  event.preventDefault(); clearTimeout(timer.current); if(!open) ask();
  flushSync(()=>setOpen(true)); if(pop.current) menuItems(pop.current)[0]?.focus();
 };
 // Level with Work, held inside the window as it opens; from then on it only grows downwards, so nothing in it moves as the
 // boards arrive.
 useLayoutEffect(()=>{
  const list=pop.current, at=link(); if(!open||!list||!at) return;
  const top=Math.max(8,Math.min(at.getBoundingClientRect().top,window.innerHeight-list.offsetHeight-8));
  list.style.top=`${Math.round(top)}px`; list.style.maxHeight=`${Math.round(window.innerHeight-top-8)}px`;
 },[open]);
 useEffect(()=>{
  if(!open) return;
  const off=new AbortController(); const {signal}=off; const shut=()=>{ clearTimeout(timer.current); setOpen(false); };
  const inside=(event:Event)=>event.target instanceof Node&&!!pop.current?.contains(event.target);
  // Prevented, so the key closes the list alone and not Lead's dock too (app/lead-dock.tsx).
  document.addEventListener('keydown',event=>{ if(event.key==='Escape'&&!inside(event)) { event.preventDefault(); shut(); } },{signal,capture:true});
  document.addEventListener('pointerdown',event=>{ if(!inside(event)) shut(); },{signal});
  // The person's own scrolling, not a chat's that follows its Agent's words.
  document.addEventListener('wheel',event=>{ if(!inside(event)) shut(); },{signal,passive:true});
  window.addEventListener('scroll',event=>{ if(event.target instanceof Node&&event.target.contains(box.current)) shut(); },{signal,capture:true});
  window.addEventListener('resize',shut,{signal});
  return ()=>off.abort();
 },[open]);
 // A press by the keyboard gives the focus back to Work, as the rail's other menus give it to their button.
 const chosen=(event:{detail:number})=>{ if(!event.detail) link()?.focus(); close(); };
 // Each board says which page it is, to be dragged beside the one open, and has the pointer's press for it at its end, which
 // the keyboard has as Alt+Enter on the board itself (#5172); a phone has neither.
 const pageOf=(href:string)=>href.slice(`/c/${slug}/`.length);
 const carried=(page:string,name:string)=>narrow?{}:{'data-beside':page,'data-beside-name':name,'aria-keyshortcuts':mac?'Meta+Control+Enter':'Alt+Enter',onDragEnd:close};
 const row=(key:string,link:ReactNode,page:string)=><div key={key} className="work-list__row" role="none">{link}{!narrow&&<button type="button" className="menu__item work-list__beside" tabIndex={-1} aria-hidden="true" title={t('besideOpen')} onClick={event=>{ chosen(event); askOpenBeside(page); }}><ShellIcon name="beside"/></button>}</div>;
 return <div ref={box} className="rail-menu" onPointerMove={come} onPointerLeave={leave} onKeyDown={key}
  // A press on Work is its link's: the list only gets out of its way.
  onPointerDown={event=>{ if(onWork(event)) pressed(); }} onClick={event=>{ if(onWork(event)) pressed(); }}>
  {children({'aria-haspopup':'menu','aria-expanded':open,'aria-controls':open?id:undefined})}
  {open&&<div ref={pop} className="menu more-menu__pop rail-pop work-list" id={id} role="menu" aria-label={t('work')} onKeyDown={event=>menuKeys(event,{shut:close,back:()=>{ close(); link()?.focus(); }})}>
   {workPlaces(slug,plan).map(({key,label,icon,link:to})=>{ const place=<Link key={key} className="menu__item" role="menuitem" {...to} {...key==='kanban'?carried('work/kanban',t(label)):{}} title={key==='kanban'?going:undefined} onClick={chosen}><ShellIcon name={icon}/><span className="menu__t">{t(label)}</span></Link>;
    return key==='kanban'?row(key,place,'work/kanban'):place; })}
   {boards.length>0&&<div role="group" aria-label={t('workListBoards')}><div className="menu__sep" role="separator"/>
    {boards.map(({id:board,kind,name,href})=>row(board,<Link className="menu__item" role="menuitem" href={href} title={name} onClick={chosen} {...carried(pageOf(href),name)}
     // A Plan board already on screen goes to the board itself (lib/plan-board-open).
     {...kind==='plan'?{open:async()=>openOnBoard(href)?null:href}:{}}><ShellIcon name={kinds[kind].icon}/><span className="menu__t work-list__n">{name}</span><span className="sr-only">{t(kinds[kind].word)}</span></Link>,pageOf(href)))}
   </div>}
  </div>}
 </div>;
}
