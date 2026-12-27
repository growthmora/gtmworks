'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { pressTabKey } from '@/app/chat-tabs-store';
import { openSearchBox } from '@/app/command-search';
import { ShellBell } from '@/app/shell-bell';
import { writesAre } from '@/app/session-lost';
import { passAppKeys } from '@/lib/frame-keys';
import { keyboardIsFree } from '@/lib/side-frame';
import { openPage, sideUsed } from '@/app/beside-store';
import { goToWork, planOpenEvent, planReplaceEvent, setPlanBoardShown } from '@/lib/plan-board-open';
import { useI18n } from '@/lib/i18n-client';
import { OVER, PAGE, useTabName } from '@/app/tab-name';
import { usePageHolds } from '@/app/frame';
import { isUuid } from '@/lib/uuid.mjs';
import '@/app/shell.css';
import './plan-frame.css';

// The Plan board Add-on's page inside gtmworks's frame (#1366). The address follows the Add-on's own pages: each page it
// loads is written into the address bar as the frame's address (/c/<slug>/plan/<page>), replacing the entry the browser
// already made for the page inside, so back and forward walk the Add-on's pages once each and reload and a shared link
// open the same one; a page that changes its address in place (an open Plan card, #1372) fires `planboard:address` on its
// window, and the address bar follows it the same way. A comment's address is `?comment=<id>` here, which sign-in comes
// back to, and `#comment-<id>` on the page inside (#5006); a fragment in the frame's address (a comment's link from
// before that) is passed to the page inside once it has loaded.
// Keyboard focus goes into the page once it has loaded, unless the person had put it elsewhere in gtmworks's frame, so a
// key pressed reaches the Add-on; Tab reaches it from the frame as any control. A choice saved in
// Settings › Your account while the page is open (`planboard:settings`, #3462) is passed on to the page inside, which
// takes it at once (the Add-on's app.js); one saved while that page is still loading, before its script listens, is kept
// and passed on once it has loaded. The person's Reduce motion and Show suggested actions (#3704, kept on their own row) are
// passed the same way at every load, as `reduceMotion` and `suggestions`, so a page opened after they chose them takes them
// too (the Add-on's public/reduce-motion.js sets `<html data-reduce-motion>` and `<html data-suggestions="off">`).
// The frame is same-origin with no sandbox: an official Add-on is trusted in the browser as gtmworks's own code (ADR 0045 item 6, #1402).
// The frame's name, which tells the Add-on's page it is inside gtmworks's Work page, with the rail around it (#3701). A
// frame `alone` (a Guest's, or a public board's read signed out) has no rail around it, and no name.
const planFrameName='gw-plan';
/** Whether the page inside draws the Work page's head row itself, its tabs first (#3702 a board's, #3704 every page of a person's). */
const drawsHead=(at:Window)=>Boolean(at.document.getElementById('work-tabs'));
/** Whether an address of the Add-on's, below its own, is a card's (/c/<card>, #1372): the frame's guess until its page has loaded. */
const cardAt=(path:string)=>/^\/c\//.test(path);
/** The comment a page of the frame's address names, a card's `?comment=<id>` (#5006), or null. */
function commentAt(page:string) {
 const [path,search='']=page.split('?');
 const comment=new URLSearchParams(search).get('comment');
 return cardAt(path)&&isUuid(comment)?comment:null;
}
/** The page inside for a page of the frame's address: a card's `?comment=<id>` is the `#comment-<id>` it opens the card at (#5006). */
function insideOf(page:string) {
 const comment=commentAt(page);
 if(!comment) return page;
 const [path,search='']=page.split('?');
 const query=new URLSearchParams(search);
 query.delete('comment');
 return `${path}${query.size?`?${query}`:''}#comment-${comment}`;
}
/** The query and fragment of the frame's address for the page inside's: insideOf, the other way. */
function outsideOf(search:string,hash:string) {
 const comment=hash.replace(/^#comment-/i,'');
 return isUuid(comment)?`${search?`${search}&`:'?'}comment=${comment}`:`${search}${hash}`;
}
/** Whether the page inside draws an open card: a card gone since its link was made draws none at its address, and a card closed
 * by the board itself (deleted elsewhere) leaves the address as it was. A Table cell's editor is no card. */
const showsCard=(at:Window)=>Boolean(at.document.querySelector('.card-backdrop:not([hidden]) > .card-back:not(.cell-host)'));
/** The open card's name as the page inside draws it, a field for one who may change it (#5418); empty with no card open. */
function cardNameIn(at:Window) {
 const title=at.document.querySelector('.card-backdrop:not([hidden]) > .card-window:not(.cell-host) #card-title');
 return (title&&('value' in title?String(title.value):title.textContent)?.trim())||'';
}
// What the page inside had changed and not saved yet as it was left (#4226, the Add-on's leaving.js): its writes that
// waited their turn, sent here in their order once the one on its way is answered. The person goes on using gtmworks
// meanwhile; closing the tab before they are saved asks first. Offline they wait for the connection, as they did there (#5231).
let saving=0;
const stay=(event:BeforeUnloadEvent)=>event.preventDefault();
async function saveRest(event:Event) {
 const {after,writes}=(event as CustomEvent<{after:Promise<Response>|null,writes:{url:string,init:RequestInit}[]}>).detail;
 if(!saving++) window.addEventListener('beforeunload',stay);
 try {
  await after?.catch(()=>{});
  for(const {url,init} of writes) { if(navigator.onLine===false) await new Promise(back=>addEventListener('online',back,{once:true}));
   const answer=await fetch(url,init).catch(()=>null); await answer?.body?.cancel().catch(()=>{}); }
 } finally { if(!--saving) window.removeEventListener('beforeunload',stay); }
}
export function PlanBoardFrame({title,frame,addon,page,alone=false,choices,soloBell,signedOut=false}:{title:string,frame:string,addon:string,page:string,alone?:boolean,choices?:{reduceMotion:boolean,suggestions:boolean},soloBell?:{slug:string,plan:string,person:string},signedOut?:boolean}) {
 const inside=useRef<HTMLIFrameElement>(null);
 // Come back to from another page of gtmworks (Back, #5171), the router draws the page it opened last, `page`, at the address the frame has
 // followed the page inside to since: the address is where the person was, its filter included, and the page inside starts there.
 const path=usePathname(), search=useSearchParams();
 const startOf=()=>{ const [at,asked='']=page.split('?'), now=path.startsWith(`${frame}/`)||path===frame?path.slice(frame.length):null;
  return {page,from:now===null||now===at&&String(search)===String(new URLSearchParams(asked))?page:`${now}${search.size?`?${search}`:''}`}; };
 const [start,setStart]=useState(startOf); if(start.page!==page) setStart(startOf());
 const first=start.from;
 // A Guest's page has no Shell to say whom it was drawn for (app/sidebar-live.tsx), and the board's writes go through this page.
 const guest=soloBell?.person;
 useLayoutEffect(()=>guest?writesAre(guest):undefined,[guest]);
 // Whether the page inside draws the Work page's one head row, with the Work page's tabs in it (#3702, #3704): every page
 // of a person's does, so on a computer gtmworks's own head row is not drawn above it (app/shell/frame.css). Until it has
 // loaded the frame takes that it will.
 const [board,setBoard]=useState(()=>!alone);
 // Whether the page inside shows an open card (its address /c/<card>, #1372): on a phone the card covers the screen from its
 // top edge to the tab bar, as the approved layout's does (#3810), so gtmworks's own head row is not drawn above it
 // (plan-frame.css).
 const [card,setCard]=useState(()=>!alone&&cardAt(first));
 // The browser tab names the page inside and the card open on it (#5418), by what that page calls itself. A Guest's page
 // and a public board's have no page of gtmworks's around them to say "Plan board" before it loads.
 const [pageName,setPageName]=useState(''); const [cardName,setCardName]=useState('');
 useTabName(alone?title:undefined,PAGE); useTabName(pageName); useTabName(cardName,OVER);
 // The same is told to gtmworks's head rows, which give way to them.
 usePageHolds({board:!alone&&board,card});
 // A public board's card read signed out at a comment's address (#5010): a visitor reads no comments (#1644), so a line over
 // the card offers sign-in, which comes back to the same address, for as long as the page inside is at it.
 const {t}=useI18n();
 const [pageShown,setPageShown]=useState(first);
 const offersSignIn=signedOut&&commentAt(pageShown)!==null;
 const cardWatch=useRef<MutationObserver|null>(null);
 useEffect(()=>()=>cardWatch.current?.disconnect(),[]);
 useEffect(()=>()=>setPlanBoardShown(undefined),[]);
 const unheard=useRef<Record<string,unknown>|null>(null);
 const choicesNow=useRef(choices);
 useEffect(()=>{ choicesNow.current=choices; },[choices]);
 const loaded=useCallback(()=>{
  const at=inside.current?.contentWindow;
  if(!at) return;
  let shown:Location;
  try { shown=at.location; } catch { return; }
  if(shown.origin!==window.location.origin) return;
  if(shown.pathname!==addon&&!shown.pathname.startsWith(`${addon}/`)) {
   // A page of gtmworks's own, opened from the Add-on: it is opened in its place, not inside the frame.
   window.location.assign(shown.href);
   return;
  }
  // A link to a place on a page, a Plan card's comment (#1376) as it was linked to before #5006, reaches the page inside:
  // its address is the frame's, and only the page inside knows the place. The fragment is given to it before the address bar follows the page.
  if(window.location.hash&&!shown.hash) at.location.replace(`${shown.pathname}${shown.search}${window.location.hash}`);
  // The choices saved in Settings while it loaded, which its script was not there to take.
  const kept=unheard.current;
  unheard.current=null;
  // The person's own choices first (what was saved while the page loaded is newer, and goes over them).
  const mine=choicesNow.current;
  if(kept||mine) at.dispatchEvent(new (at as Window&typeof globalThis).CustomEvent('planboard:settings',{detail:{...mine,...kept}}));
  const readNames=()=>{ setPageName(at.document.title); setCardName(cardNameIn(at)); };
  const follow=()=>{
   let now:Location;
   try { now=at.location; } catch { return; }
   const inner=now.pathname.slice(addon.length);
   setBoard(!alone&&drawsHead(at));
   setCard(!alone&&showsCard(at));
   readNames();
   // The board on screen, with a card open or not: gtmworks's strip of tabs marks it (#5171).
   if(!alone) setPlanBoardShown(at.document.getElementById('board')?.dataset.board??null);
   const outside=`${inner.replace(/^\/$/,'')}${outsideOf(now.search,now.hash)}`, address=`${frame}${outside}`;
   setPageShown(outside);
   if(address!==`${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state,'',address);
  };
  follow();
  // The card drawn or put away by the page inside, at its address or not, is followed as it happens, and so is a name that
  // changes there: the whole document, for its title is in its head. A title written into the open card's field changes no
  // element, so it is read once the field is left.
  cardWatch.current?.disconnect();
  cardWatch.current=new (at as Window&typeof globalThis).MutationObserver(()=>{ if(!alone) setCard(showsCard(at)); readNames(); });
  cardWatch.current.observe(at.document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden']});
  at.document.addEventListener('change',readNames,true);
  // ⌘J opens Lead's dock over the board too (#5205); ⌘K the board passes on itself (planboard:search), since its editor has its own.
  if(!alone) passAppKeys(at,['KeyJ']);
  // A page that changes its own address without loading again (an open Plan card, #1372) says so, and the frame follows.
  at.addEventListener('planboard:address',follow);
  // The strip's keys, pressed in the page inside, before it takes them (#5171).
  if(!alone) at.addEventListener('keydown',pressTabKey,true);
  // With two pages open (#5172) this side is the one in use. A link out of the board, the Kanban tab first among them, is one of
  // gtmworks's own: it opens in the side it belongs in, and the app around the board stays as it is instead of loading again.
  // What the board has not saved is handed over as it goes (its leaving.js).
  if(!alone) {
   at.addEventListener('pointerdown',sideUsed,true); at.addEventListener('focusin',sideUsed,true);
   at.addEventListener('click',event=>{
    const link=(event.target as Element).closest?.<HTMLAnchorElement>('a[target="_top"]');
    if(!link||event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return;
    event.preventDefault(); event.stopPropagation();
    const company=frame.replace(/\/plan$/,''); if(link.href===`${window.location.origin}${company}/work`) void goToWork(company.slice('/c/'.length),openPage); else openPage(link.href);
   },true);
  }
  const focused=document.activeElement;
  if((!focused||focused===document.body||focused===inside.current)&&keyboardIsFree()) at.focus();
 },[frame,addon,alone]);
 useEffect(()=>{
  const pass=(event:Event)=>{
   const detail=(event as CustomEvent).detail as Record<string,unknown>;
   const at=inside.current?.contentWindow as (Window&typeof globalThis)|null|undefined;
   let ready=false;
   try {
    ready=at?.document.readyState==='complete'&&at.location.href!=='about:blank';
    at?.dispatchEvent(new at.CustomEvent('planboard:settings',{detail}));
   } catch { /* not readable */ }
   // A page still loading may not listen yet: what was saved is kept for its load, the latest of each choice.
   if(!ready) unheard.current={...unheard.current,...detail};
  };
  window.addEventListener('planboard:settings',pass);
  // The page inside asks for gtmworks's search box (#3702): ⌘K, or `/` on a board, whose own top bar is not drawn here.
  window.addEventListener('planboard:search',openSearchBox);
  // Kept once this frame is gone: the page inside hands over what it has not saved as it goes, which may be after.
  window.addEventListener('planboard:left',saveRest);
  // A mark in gtmworks's bell (or Inbox) updates the board's card-front counts too (#4131).
  const notes=(()=>{ try { inside.current?.contentWindow?.dispatchEvent(new Event('inbox:read')); } catch { /* not ready */ } });
  window.addEventListener('inbox:read',notes);
  return ()=>{ window.removeEventListener('planboard:settings',pass); window.removeEventListener('planboard:search',openSearchBox); window.removeEventListener('inbox:read',notes); };
 },[]);
 // Work, the Plan tab (#4547), a notification or a search result (#5009) pressed while the Plan board is on screen: the
 // router's page is this frame whatever the page inside, so the page inside goes there itself, one entry in the browser's
 // history as a link of its own makes. The board or card already shown stays as it is, its filter too, and goes only to the
 // comment asked for. A page in its place that says it is not theirs to read is asked for again: they may be on the board by now (#5189).
 useEffect(()=>{
  const open=(event:Event)=>{
   const address=(event as CustomEvent<string>).detail, at=inside.current?.contentWindow;
   // An Agent's Run on a card stands under the board's address and is gtmworks's own page (plan/runs), which the router opens (#5284).
   if(!at||!(address===frame||address.startsWith(`${frame}/`))||address.startsWith(`${frame}/runs/`)) return;
   try {
    const to=new URL(`${addon}${insideOf(address.slice(frame.length))||'/'}`,window.location.origin);
    const shown=at.location.pathname.replace(/\/$/,'')===to.pathname.replace(/\/$/,'')&&!at.document.querySelector('main.closed');
    if(shown&&!to.search) to.search=at.location.search;
    if(!shown||to.hash||to.search!==at.location.search) at.location[event.type===planReplaceEvent?'replace':'assign'](to.href);
    // Its tab is marked from the press.
    const board=/^\/b\/([^/?#]+)/.exec(address.slice(frame.length))?.[1]; if(board||address===frame) setPlanBoardShown(board??null);
    event.preventDefault();
   } catch { /* not readable: the router opens it */ }
  };
  window.addEventListener(planOpenEvent,open); window.addEventListener(planReplaceEvent,open);
  return ()=>{ window.removeEventListener(planOpenEvent,open); window.removeEventListener(planReplaceEvent,open); };
 },[frame,addon]);
 // A page that finished loading before this frame was hydrated fired its load unheard: it is read once now.
 useEffect(()=>{
  try { if(inside.current?.contentDocument?.readyState==='complete'&&inside.current.contentWindow?.location.href!=='about:blank') loaded(); } catch { /* not readable */ }
 },[loaded]);
 return <main className={`plan-board-frame h-full min-h-0${soloBell||offersSignIn?' has-head':''}`} data-on={!alone&&board?'board':undefined} data-card={card?'open':undefined}>
  {soloBell&&<header className="gw m-top solo-bell"><span className="m-title">{title}</span><div className="m-top-end"><div className="top-bell"><ShellBell slug={soloBell.slug} plan={soloBell.plan} preferences="here"/></div></div></header>}
  {offersSignIn&&<p className="gw comment-sign-in"><a href={`/sign-in?next=${encodeURIComponent(`${frame}${pageShown}`)}`}>{t('planCommentSignIn')}</a></p>}
  <iframe ref={inside} name={alone?undefined:planFrameName} title={title} src={`${addon}${insideOf(first)}`} onLoad={loaded} className="block h-full w-full border-0"/>
 </main>;
}
