'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { besideKind, leastSide, nothingKept, shareWithin, type Side, type Who } from '@/lib/beside.mjs';
import { atRest } from '@/lib/composer-focus';
import { noChange } from '@/lib/hydrated';
import { sizesToldLate } from '@/lib/client-errors';
import { passAppKeys } from '@/lib/frame-keys';
import { useI18n } from '@/lib/i18n-client';
import { markHolder } from './holder-mark';
import { pageBeingOpened, setPageBeingOpened } from '@/lib/page-opening';
import { boardGoes } from '@/lib/plan-board-open';
import { inSideFrame, sideFrameName } from '@/lib/side-frame';
import { lendGuestBox, tellBeside, thingBox } from './beside-board';
import { carriedPage, linkBox, openBesideAsks, pageNames, type Carried, type PageName } from './beside-carry';
import { BesideGuest } from './beside-guest';
import { narrowNow } from './frame';
import { besideAtFirst, besideInUse, besideKept, besideNow, closeSide, guestBox, guestFrame, guestIs, guestLanded, guestMoved, guestReady, guestThings, keyInGuest, lendBeside, lookForUse, namedPage, onBeside, openAlone, openBeside, openPage, pressFromGuest, swapSides, tellGuestBeside, tellHost, putInUse, type BesideNow, type OpenedBeside } from './beside-store';
import { chatTabs, pressTabKey } from './chat-tabs-store';
import { openSearchBox } from './command-search';
import { useOwnTab } from './own-tab';
import { useSidebarRefresh } from './sidebar-live';
import { toast } from './toast';

// Two pages beside each other (#5172, ADR 0094; DESIGN.md "Two pages"): the page that is open, and a second one in a frame of its own, each
// under a head that names it. The page that is open is always the first thing in the box and never moves in it, so opening, swapping,
// closing and sharing the room draw neither page again: only the places they take change. What is open where is app/beside-store.ts.
export type BesidePlace={slug:string,company:string,person:string,lead?:string};
export const useBeside=():BesideNow=>useSyncExternalStore(onBeside,besideNow,besideAtFirst);
const useNames=()=>useSyncExternalStore(pageNames.subscribe,pageNames.get,()=>emptyNames); const emptyNames:Record<string,PageName>={};

/** Whether this page is the one in the frame, once it has hydrated. */
export const useAsGuest=()=>useSyncExternalStore(noChange,inSideFrame,()=>false);

/** A page's name: its tab's, or what its list is called. */
export function useNameOf() {
 const {t}=useI18n(); const names=useNames();
 return (page:string|null):PageName=>{
  const known=page?names[page]:undefined; if(known?.title) return known;
  if(!page||besideKind(page)==='chat') return {title:t('chats')};
  return page.startsWith('plan')?{title:t('planBoard'),icon:'calendar'}:page.startsWith('work/whiteboards')?{title:t('workWhiteboards'),icon:'branch'}:{title:t('kanbanBoard'),icon:'board'};
 };
}

/** The name of the page beside while it is the only one there is room for; null otherwise. */
export function useShownBeside():string|null {
 const {guest,used,room}=useBeside(); const nameFor=useNameOf();
 return guest&&!room&&used==='guest'?nameFor(guest.key??guest.page).title:null;
}

/** `view`: which of the two show, by the room there is (app/frame.tsx). */
export function Sides({place,view,children}:{place:BesidePlace,view:'both'|Who,children:ReactNode}) {
 const {slug,company,person,lead}=place; const {t}=useI18n(); const asGuest=useAsGuest();
 const beside=useBeside(), {guest,closing,side,used,leaving}=beside; const router=useRouter(); const refresh=useSidebarRefresh();
 const {own}=useOwnTab(slug,lead); const path=usePathname(), search=useSearchParams();
 const nameFor=useNameOf(); const box=useRef<HTMLDivElement>(null);
 const store=besideKept(person,company); const kept=useSyncExternalStore(store.subscribe,store.get,()=>nothingKept);
 const both=!!guest&&view==='both'&&!leaving; const guestShows=!!guest&&(both||leaving||view==='guest');
 // A page beside that never had the room to show is not loaded for nothing: it is when it first shows.
 const [drawn,setDrawn]=useState<number|null>(null); if(guest&&guestShows&&drawn!==guest.id) setDrawn(guest.id);

 // Only the open window has two sides: the page beside, and Lead's dock, are frames in it.
 useLayoutEffect(()=>{ if(!asGuest) tellHost(own); },[asGuest,own]);
 // The way any part of the window opens a page here, said to be on its way as a link's is (lib/link.tsx).
 const [going,startGoing]=useTransition(); const gone=useRef<string|null>(null);
 useEffect(()=>{ if(going||!gone.current) return; if(pageBeingOpened()===gone.current) setPageBeingOpened(null); gone.current=null; },[going]);
 useLayoutEffect(()=>{
  return lendBeside(address=>{
   const to=new URL(address,window.location.href); const at=`${to.pathname}${to.search}${to.hash}`;
   if(to.origin!==window.location.origin||!to.pathname.startsWith(`/c/${slug}/`)) { window.location.assign(to.href); return; }
   if(boardGoes(at)||to.href===window.location.href) return;
   if(to.pathname!==window.location.pathname) { setPageBeingOpened(to.pathname); gone.current=to.pathname; }
   startGoing(()=>router.push(at));
  },lead);
 },[router,slug,lead]);
 // The window's own page has landed where the page beside it was.
 useEffect(()=>{ if(leaving) guestLanded(); },[leaving,path,search,own]);

 const [said,setSaid]=useState<{as:'opened'|'here',key:string,side:Side}|null>(null);
 const sideOf=(who:Who):Side=>{ const now=besideNow(); return !now.guest||who==='guest'?now.side:now.side==='left'?'right':'left'; };
 const tellOf=(page:string,did:OpenedBeside)=>{
  if(did.as==='noRoom'||did.as==='notHere') {
   const address=`/c/${slug}/${page}`; openPage(address,router.push);
   toast(t(did.as==='noRoom'?'besideNoRoom':'besideNotHere'),{icon:'beside'}); return;
  }
  setSaid({as:did.as==='beside'?'opened':'here',key:page,side:sideOf('who' in did?did.who:'guest')});
 };
 const tell=useRef(tellOf); useEffect(()=>{ tell.current=tellOf; });
 useEffect(()=>{
  if(asGuest||window.top!==window.self) return;
  const open=(page:string)=>tell.current(page,openBeside(page)); openBesideAsks.add(open);
  // Any row and any tab says which page it is; Alt+Enter on it opens that beside, before the browser takes the key to save a link.
  const row=(event:Event)=>event.target instanceof Element?event.target.closest<HTMLElement>('[data-beside]'):null;
  const key=(event:KeyboardEvent)=>{
   if(event.key!=='Enter'||event.shiftKey||event.ctrlKey!==event.metaKey||event.altKey===event.metaKey||event.isComposing||narrowNow()) return;
   const page=row(event)?.dataset.beside; if(!page) return;
   event.preventDefault(); event.stopPropagation(); if(!event.repeat) open(page);
  };
  let source:EventTarget|null=null;
  const end=()=>{ source?.removeEventListener('dragend',end); source=null; carriedPage.set(null); };
  const start=(event:DragEvent)=>{
   const {beside:page,besideName:name=''}=row(event)?.dataset??{}; if(!page||!event.dataTransfer||narrowNow()&&!linkBox()) return;
   event.dataTransfer.effectAllowed='all'; event.dataTransfer.setData('application/x-gtmworks-beside',page);
   source=event.target; source?.addEventListener('dragend',end);
   // The browser lets go of a drag whose page changes as it starts, so what covers the pages comes right after.
   setTimeout(()=>{ if(source) carriedPage.set({page,name}); });
  };
  document.addEventListener('keydown',key,true); document.addEventListener('dragstart',start); document.addEventListener('dragend',end);
  return ()=>{ openBesideAsks.delete(open); document.removeEventListener('keydown',key,true); document.removeEventListener('dragstart',start); document.removeEventListener('dragend',end); };
 },[asGuest]);

 // What the page beside asks of this window (lib/side-frame.ts).
 useLayoutEffect(()=>{
  if(asGuest||window.top!==window.self) return;
  window.gtmworksBeside={ready:(from,page)=>{ guestReady(from,page); passAppKeys(from,['KeyJ','KeyK']); },moved:guestMoved,is:guestIs,press:pressFromGuest,search:openSearchBox,things:thingBox,refresh:()=>refresh?.(),
   used:from=>{ if(from===frame.current?.contentWindow) putInUse('guest'); },tabKey:pressTabKey,look:lookForUse,
   newChat:()=>{ const key=besideNow().guest?.key; return key?{becomes:(conversation,agent)=>chatTabs(person,company).became(key,{key:`conversations/${conversation}`,agent})}:null; }};
  window.addEventListener('blur',lookForUse);
  return ()=>{ delete window.gtmworksBeside; window.removeEventListener('blur',lookForUse); };
 },[asGuest,refresh,person,company]);
 // While the page beside is the one in use, a key pressed with the focus on no page (the strip, the side panel, nothing at all) is not
 // the open page's: a key of the window's own goes on, and one pressed on nothing goes to the page in use.
 useEffect(()=>{
  if(asGuest) return;
  const held=(event:KeyboardEvent)=>{
   if(!event.isTrusted||!besideInUse()) return;
   const at=event.target instanceof Element?event.target:null, nowhere=!at||at===document.body||at===document.documentElement;
   if(!nowhere&&(at.closest('.side--host')||at.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="menu"],[role="dialog"],[role="listbox"],dialog,.lead-dock'))) return;
   if(windowKey(event)||!nowhere&&!pageKey(event)) return;
   event.stopImmediatePropagation(); if(nowhere) keyInGuest(event);
  };
  window.addEventListener('keydown',held,true); return ()=>window.removeEventListener('keydown',held,true);
 },[asGuest]);
 const frame=useRef<HTMLIFrameElement>(null);
 // Each of the two knows the other while both are on screen (app/beside-board.ts).
 const guestTab=both?guest.key:null, hostTab=both?own:null;
 useEffect(()=>{ if(asGuest) return; tellBeside(guestTab); tellGuestBeside(hostTab); },[asGuest,guestTab,hostTab]);
 useEffect(()=>{ if(asGuest) return; lendGuestBox({box:guestThings,frame:()=>frame.current}); return ()=>lendGuestBox(null); },[asGuest]);
 // The open page's sizes change with the side that opens, and once more as it closes.
 const open=!!guest; useLayoutEffect(()=>{ if(!open) return; const off=sizesToldLate(); return ()=>{ setTimeout(off,1000); }; },[open]);

 const share=useShare(box,kept.share,both);
 const hostSide:Side=side==='left'?'right':'left'; const hostPage=own??[path.split('/').slice(3).join('/'),search.toString()].filter(Boolean).join('?'); const hostName=nameFor(hostPage), guestName=nameFor(guest?.key??guest?.page??null);
 const swap=()=>{ swapSides(); setSaid(null); };
 const head=(who:Who,name:PageName)=><SideHead name={name} used={used===who} swap={swap} alone={()=>openAlone(who)} close={()=>closeSide(who)}/>;
 const guests=guest&&drawn===guest.id?[...closing,guest]:closing;
 // A page that is out of sight holds its place and its words, and takes no key.
 const hidden=guestShows&&!both;
 return <div ref={box} className="sides" data-split={both?'':undefined} data-over={hidden?'guest':undefined} style={both?{'--gw-share':`${share.now*100}%`} as CSSProperties:undefined}>
  <div className="side side--host" role={both?'region':undefined} id={both?'side-host':undefined} data-at={both?hostSide:undefined} data-narrow={both?share.widthOf(hostSide):undefined} data-used={both&&used==='window'||undefined} aria-label={both?hostName.title:undefined} tabIndex={guest?-1:undefined}
   onPointerDownCapture={()=>putInUse('window')} onFocusCapture={()=>putInUse('window')}>
   {both&&head('window',hostName)}
   {children}
  </div>
  {both&&<SideEdge share={share} keep={(next,done)=>store.set({share:next},done)}/>}
  {guests.map(one=>{ const here=one===guest, two=here&&both; return <div key={one.id} className="side side--guest" role="region" id={two?'side-guest':undefined} hidden={!here||!guestShows} data-closing={!here||undefined} data-at={two?side:undefined} data-used={two&&used==='guest'||undefined} aria-label={here?guestName.title:undefined}>
   {two&&head('guest',guestName)}
   <GuestFrame id={one.id} src={one.src} now={`/c/${slug}/${one.page}`} name={here?guestName.title:''} frameRef={frame}/>
  </div>; })}
  {!asGuest&&<DropSides box={box} view={view} own={own} here={path.split('/').slice(3).join('/')} beside={beside} edge={share.now} drop={(page,at)=>tell.current(page,openBeside(page,at))}/>}
  {!asGuest&&<span className="sr-only" role="status">{said&&t(said.as==='opened'?'besideOpened':'besideHere',nameFor(said.key).title,t(said.side==='left'?'besideLeft':'besideRight'))}</span>}
  {asGuest&&<BesideGuest own={own}/>}
 </div>;
}

/** The keys that are the window's own from either page: the strip's, search's, Lead's dock's, a new chat's and a new Task's. */
const windowKey=(event:KeyboardEvent)=>(event.altKey||event.ctrlKey&&event.metaKey)&&['KeyT','KeyW','BracketLeft','BracketRight','Enter'].includes(event.code)
 ||(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&['KeyK','KeyJ'].includes(event.code)||['Tab','Escape'].includes(event.key)||['KeyN','KeyT'].includes(event.code)&&atRest(event);
/** The keys a page acts on wherever it is pressed: a letter or a sign (a chat's, #5263), Space, Delete, a step undone or done again, and the microphone's. */
const pageKey=(event:KeyboardEvent)=>['Delete','Backspace','/'].includes(event.key)||event.key.length===1&&event.key!==' '&&!event.ctrlKey&&!event.metaKey&&!event.altKey||event.code==='Space'&&!(event.target instanceof Element&&event.target.closest('a,button,[role="button"],[role="separator"]')&&!event.ctrlKey&&!event.metaKey)
 ||(event.ctrlKey||event.metaKey)&&['KeyZ','KeyY','KeyA','KeyC','KeyV','KeyX','KeyD'].includes(event.code);
// How the two share the room, in the box as wide as it is now.
function useShare(box:React.RefObject<HTMLDivElement|null>,kept:number|null,on:boolean) {
 const [width,setWidth]=useState(0);
 useLayoutEffect(()=>{
  const all=box.current; if(!on||!all) return;
  const read=()=>setWidth(all.clientWidth); read();
  const watch=new ResizeObserver(read); watch.observe(all); return ()=>watch.disconnect();
 },[box,on]);
 const now=shareWithin(kept,width);
 // How narrow a side is, for the rules a page has for a window's width (app/shell/beside.css).
 const widthOf=(side:Side)=>{ const own=width*(side==='left'?now:1-now); return own<768?'phone':own<1024?'small':undefined; };
 return {now,width,least:width?Math.min(0.5,leastSide/width):0,widthOf};
}
type Share=ReturnType<typeof useShare>;

function SideHead({name,used,swap,alone,close}:{name:PageName,used:boolean,swap:()=>void,alone:()=>void,close:()=>void}) {
 const {t}=useI18n();
 return <div className={`side-head${used?' is-used':''}`}>
  {name.icon?<ShellIcon name={name.icon}/>:<AgentFace agent={name.agent} size={16}/>}
  <bdi dir="auto" className="side-head__t" title={name.title}>{name.title}</bdi>
  <button type="button" className="chat-tabs__btn" aria-label={t('besideSwap')} title={t('besideSwap')} onClick={swap}><ShellIcon name="swap"/></button>
  <button type="button" className="chat-tabs__btn" aria-label={t('besideAlone',name.title)} title={t('besideAloneTitle')} onClick={alone}><ShellIcon name="page"/></button>
  <button type="button" className="chat-tabs__btn" aria-label={t('besideClose',name.title)} title={t('besideCloseTitle')} onClick={close}><ShellIcon name="x"/></button>
 </div>;
}

// The edge between the two, as a panel's (#5146, app/panel-edge.tsx): dragged, or moved by the arrow keys (Shift for a longer step, Home and
// End for the ends), and a double-click gives each the half. It says the left page's share.
function SideEdge({share,keep}:{share:Share,keep:(share:number|null,done:boolean)=>void}) {
 const {t}=useI18n(); const [dragging,setDragging]=useState(false); const drag=useRef<{x:number,from:number,to:number|null}|null>(null);
 const edge=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>dragging?markHolder(edge.current,'.app-layout','data-resizing'):undefined,[dragging]);
 const {now,width,least}=share; const percent=(part:number)=>Math.round(part*100);
 const to=(left:number)=>shareWithin(left,width);
 const start=(event:ReactPointerEvent<HTMLDivElement>)=>{ if(event.button) return; event.currentTarget.setPointerCapture(event.pointerId); drag.current={x:event.clientX,from:now,to:null}; };
 const move=(event:ReactPointerEvent)=>{
  const at=drag.current; if(!at||at.to===null&&Math.abs(event.clientX-at.x)<2) return;
  at.to=to(at.from+(event.clientX-at.x)/width); setDragging(true); keep(at.to,false);
 };
 const end=()=>{ const at=drag.current; drag.current=null; setDragging(false); if(at&&at.to!==null) keep(at.to,true); };
 const key=(event:ReactKeyboardEvent)=>{
  if(event.altKey||event.ctrlKey||event.metaKey) return;
  const step=(event.shiftKey?32:8)/width; const left=({ArrowLeft:now-step,ArrowRight:now+step,Home:0,End:1} as Record<string,number>)[event.key];
  if(left===undefined) return;
  event.preventDefault(); keep(to(left),true);
 };
 return <div ref={edge} className={`panel-edge side-edge${dragging?' is-dragging':''}`} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('besideEdge')} title={t('besideEdgeHint')} aria-controls="side-host side-guest"
  aria-valuemin={percent(least)} aria-valuemax={percent(1-least)} aria-valuenow={percent(now)} aria-valuetext={t('besideEdgeShare',percent(now))}
  onPointerDown={start} onPointerMove={move} onLostPointerCapture={end} onDoubleClick={()=>keep(null,true)} onKeyDown={key}/>;
}

// How long the page beside may take to be ready before it is said that it could not be loaded.
const readyWithin=30000;
/** The page beside. What it could not load, or a page of the browser's own in its place, is said here, with a way to try again. `now`: the
 * page it shows since it was opened at `src`, which is the one tried again. */
function GuestFrame({id,src,now,name,frameRef}:{id:number,src:string,now:string,name:string,frameRef:React.RefObject<HTMLIFrameElement|null>}) {
 const {t}=useI18n(); const [tried,setTried]=useState({times:0,src}); const [state,setState]=useState<'opening'|'ready'|'failed'>('opening');
 const take=useCallback((node:HTMLIFrameElement|null)=>{ if(node||besideNow().guest?.id===id) frameRef.current=node; guestFrame(id,node); },[id,frameRef]);
 useEffect(()=>{
  if(state!=='opening') return;
  // The page says it is wired once its first draw is in place (lib/wired.tsx).
  const wired=()=>{ try { return frameRef.current?.contentDocument?.documentElement.dataset.wired==='true'; } catch { return false; } };
  const look=setInterval(()=>{ if(wired()) setState('ready'); },100); const late=setTimeout(()=>setState('failed'),readyWithin);
  return ()=>{ clearInterval(look); clearTimeout(late); };
 },[state,tried,frameRef]);
 // Loaded with nothing of gtmworks in it: the server or the network did not give the page.
 const loaded=()=>{ let ours=false; try { ours=frameRef.current?.contentDocument?.documentElement.hasAttribute('data-wired')===true; } catch { /* another origin's: the browser's own page */ } if(!ours) guestFrame(id,frameRef.current); setState(was=>ours?was==='failed'?'opening':was:'failed'); };
 return <>
  {state==='failed'?<div className="side-failed" role="alert"><p className="side-failed__t">{t('besideFailed',name)}</p><p>{t('besideFailedLine')}</p><button type="button" className="sbtn" onClick={()=>{ setTried({times:tried.times+1,src:now}); setState('opening'); }}>{t('tryAgain')}</button></div>
   :state==='opening'&&<span className="sr-only" role="status">{t('besideOpening',name)}</span>}
  <iframe key={tried.times} ref={take} className="side-frame" name={sideFrameName} src={tried.src} title={name} hidden={state==='failed'} onLoad={loaded}/>
 </>;
}

// Over the pages while a row or a tab is carried: it takes the pointer from the frames, a board's canvas and a page an Agent made, which
// would keep it, marks the half the page would take and says what will happen there. Over a message box a chat is linked, as it always was.
type Over={at:Side|'all',words:string,none?:boolean}|{box:Who}|null;
function DropSides({box,view,own,here,beside,edge,drop}:{box:React.RefObject<HTMLDivElement|null>,view:'both'|Who,own:string|null,here:string,beside:BesideNow,edge:number,drop:(page:string,at?:Side)=>void}) {
 const {t}=useI18n(); const carried=useSyncExternalStore(carriedPage.subscribe,carriedPage.get,()=>null); const [over,setOver]=useState<Over>(null); const nameFor=useNameOf();
 if(!carried&&over) setOver(null);
 const {guest,side,room}=beside; const asked=carried&&namedPage(carried.page); const both=!!guest&&view==='both';
 const hostKey=own; const guestKey=guest&&(guest.key??guest.page);
 const boxOf=(who:Who)=>who==='window'?linkBox():guestBox();
 const chat=carried?.page.startsWith('conversations/')?{id:carried.page.slice('conversations/'.length),title:carried.name}:null;
 const heldBy=useRef<Who|null>(null);
 const hold=(who:Who|null)=>{ if(heldBy.current===who) return; if(heldBy.current) boxOf(heldBy.current)?.over(null); heldBy.current=who; if(who) boxOf(who)?.over(chat); };
 useEffect(()=>{ if(!carried&&heldBy.current) { boxOf(heldBy.current)?.over(null); heldBy.current=null; } });
 if(!carried) return null;
 const what=(event:ReactDragEvent):Over=>{
  const all=box.current!.getBoundingClientRect(), {clientX:x,clientY:y}=event;
  if(chat) for(const who of ['window','guest'] as const) {
   const at=boxOf(who); if(!at||at.conversation===chat.id||who==='guest'&&!(both||view==='guest')||who==='window'&&guest&&!both&&view==='guest') continue;
   const rect=at.at(); if(!rect) continue;
   const from=who==='guest'?box.current!.querySelector('.side-frame')?.getBoundingClientRect():null; const left=rect.left+(from?.left??0), top=rect.top+(from?.top??0);
   if(x>=left&&x<=left+rect.width&&y>=top&&y<=top+rect.height) return {box:who};
  }
  if(narrowNow()) return null;
  const at:Side=x-all.left<all.width*(both?edge:0.5)?'left':'right';
  if(!besideKind(here)) return {at:'all',words:t('besideDropAlone')};
  if(!guest) return asked===hostKey?{at:'all',words:t('besideDropStay'),none:true}:!room?{at:'all',words:t('besideDropNoRoom')}:{at,words:t(at==='left'?'besideDropLeft':'besideDropRight')};
  if(!both) return {at:'all',words:t('besideDropNoRoom')};
  const who:Who=at===side?'guest':'window', shown=asked===hostKey?'window':asked===guestKey?'guest':null;
  return shown===who?{at,words:t('besideDropStay'),none:true}:shown?{at,words:t('besideDropSwap')}:{at,words:t('besideDropFor',nameFor(who==='window'?hostKey:guestKey).title)};
 };
 const same=(one:Over,other:Over)=>JSON.stringify(one)===JSON.stringify(other);
 const move=(event:ReactDragEvent)=>{ event.preventDefault(); const next=what(event); hold(next&&'box' in next?next.box:null); event.dataTransfer.dropEffect=next&&'box' in next?'link':next?.none?'none':'move'; if(!same(next,over)) setOver(next); };
 const onDrop=(event:ReactDragEvent)=>{
  event.preventDefault(); event.stopPropagation(); const at=what(event), {page}=carried as Carried; hold(null); carriedPage.set(null); 
  if(!at) return;
  if('box' in at) { boxOf(at.box)?.add(chat!); return; }
  if(!at.none) drop(page,at.at==='all'?undefined:at.at);
 };
 const mark=over&&!('box' in over)?over:null;
 return <div className="side-drop" aria-hidden="true" onDragEnter={move} onDragOver={move} onDragLeave={()=>{ hold(null); setOver(null); }} onDrop={onDrop}>
  {mark&&<div className={`side-drop__at${mark.none?' is-none':''}`} data-at={mark.at} style={{'--gw-share':`${(both?edge:0.5)*100}%`} as CSSProperties}><span className="side-drop__t">{mark.words}</span></div>}
 </div>;
}
