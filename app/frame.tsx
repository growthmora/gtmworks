'use client';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { ShellBell } from './shell-bell';
import { composerWordsWaiting, offerComposerFocusAgain, onComposerFocus, takeComposerFocus } from '@/lib/composer-focus';
import { opensPage, pageShown } from '@/lib/page-fade';
import { reflow } from '@/lib/motion';
import { chatSections, placeOf, useShellPlace } from './shell-place';
import { usePageBeingOpened } from '@/lib/page-opening';
import { opensHere } from '@/lib/opens-here';
import { sections } from '@/lib/navigation';
import { panelCookies, panelParts, type PanelWidths } from '@/lib/panel-cookies';
import { DetailsHold } from './details-panel';
import { PanelEdge, useKeptWidths, WidthsHold } from './panel-edge';
import { useStandingCount } from './unread-count';
import { openSearchBox } from './command-search';
import { useOverlayBack } from './overlay-back';
import { roomFor } from '@/lib/beside.mjs';
import { Sides, useAsGuest, useBeside, useShownBeside, type BesidePlace } from './beside';
import { tellRoom } from './beside-store';
import { ChatLines, SkeletonLine } from './conversation/placeholder-lines';

const narrowQuery='(max-width: 767px)';
const subscribe=(notify:()=>void)=>{const media=window.matchMedia(narrowQuery);media.addEventListener('change',notify);return ()=>media.removeEventListener('change',notify);};
/** Whether the window is a phone's width; the server snapshot is a computer's. */
export const narrowNow=()=>window.matchMedia(narrowQuery).matches;
export function useNarrow() { return useSyncExternalStore(subscribe,narrowNow,()=>false); }

// The reference's frame: the sidebar beside the page, and below 768px a drawer that slides in over a scrim.
// One sidebar is rendered for both, so its links and menus exist once. The frame is drawn once by the Company's layout
// (#789) and stays while its pages change under it; each page draws its own top bar and content (PageFrame) inside it.
// `covered`: on a phone an overlay hides the page (the drawer or Lead's dock); `overlay` says which.
type Drawer={open:boolean,setOpen:(open:boolean)=>void,covered:boolean,overlay:Overlay,menu:RefObject<HTMLButtonElement|null>,opening:string|null};
const DrawerContext=createContext<Drawer>({open:false,setOpen:()=>{},covered:false,overlay:'none',menu:{current:null},opening:null});
// The phone shell's one overlay layer (#3984, ADR 0075): the drawer and Lead's dock are one state, so opening one closes
// the other and two never stack. A new overlay of the shell joins this type in the pull request that adds it.
export type Overlay='none'|'drawer'|'dock'|'notes'|'sheet';
// A press whose page has not landed this long after it draws that page's loading frame (#771): a page that was prepared
// (lib/link) lands sooner and is drawn with no frame before it; anything slower shows its frame within the time a
// person reads as at once.
const frameAfter=100;
// What closes the phone drawer from inside it without a new page: a row of the list dragged or linked into the open
// Conversation's box (#1505), which the drawer covered.
const drawerClosers=new Set<()=>void>();
export const closeDrawer=()=>{ for(const close of drawerClosers) close(); };

// What is drawn at one size only (#3701): the updates item, read by itself once a minute, sits at the rail's foot on a computer
// and at the drawer's on a phone, and is mounted once, where it shows, so it reads and opens its window once.
export function OnlyAt({narrow,children}:{narrow:boolean,children:ReactNode}) {
 const now=useSyncExternalStore(subscribe,()=>window.matchMedia(narrowQuery).matches,()=>false);
 return now===narrow?children:null;
}
/** What is the window's and not a page's (#5172): a page drawn beside another has none of it, and neither reads nor hears anything for it. */
export function WindowOnly({children}:{children:ReactNode}) { return useAsGuest()?null:children; }
// The room for two pages (#5172, lib/beside.mjs roomFor), as one word, so a window dragged wider draws nothing again until it changes.
// `rail` and `strip`: what stands at the page's two sides (--gw-rail-w, --gw-strip-w); the side panel's own width follows the window's (app/shell/frame.css).
const railWidth=64, stripWidth=48, wideWindow=1280;
const onResize=(notify:()=>void)=>{ window.addEventListener('resize',notify); return ()=>window.removeEventListener('resize',notify); };
function useRoom(panel:boolean,kept:number|null,strip:boolean) {
 const {least,own}=panelParts.side;
 const read=()=>{ const width=window.innerWidth; const {fits,strip:stays,panel:to}=roomFor({window:width,rail:railWidth,strip:strip?stripWidth:0,panel:panel?kept??(width<wideWindow?least:own):0,panelLeast:least}); return `${fits?1:0} ${stays?1:0} ${to}`; };
 const [fits,stays,to]=useSyncExternalStore(onResize,read,()=>'0 1 0').split(' ').map(Number);
 return {fits:!!fits,strip:!!stays,panel:to};
}

// The side panel and Lead's dock (#3701, design-reference-layout): whether the context panel shows beside the page, and
// the press that folds it, kept for the person on this device (a cookie, read by the Shell so the first paint is theirs); the Work
// page folds it apart from the rest, closed until they open it, as the design does. The dock opens beside any page (⌘J).
// `covers`: the open dock covers the page (a phone), as a modal dialog. `setDock(false,true)` closes it for a page the
// person is leaving to, so no Back step is spent on it (app/overlay-back).
// `sheet`: the row of the drawer's list whose sheet shows (#4435, app/conversation-sheet), by the id its ⋯ gave; `setSheet(null)`
// closes it back to the drawer, and it is null where no shell is around the list.
type ShellFrame={panel:boolean,foldable:boolean,togglePanel:()=>void,dock:boolean,covers:boolean,setDock:(open:boolean,leaving?:boolean)=>void,sheet:string|null,setSheet:((row:string|null)=>void)|null};
const ShellFrameContext=createContext<ShellFrame>({panel:true,foldable:true,togglePanel:()=>{},dock:false,covers:false,setDock:()=>{},sheet:null,setSheet:null});
export const useShellFrame=()=>useContext(ShellFrameContext);
// `widths`: how wide the person dragged each panel (#4436, #5146), null for its own width.
// `details`: whether an Agent's details stand open beside its chat (app/details-panel.tsx).
export type PanelKept={rest:boolean,work:boolean,widths?:Partial<PanelWidths>,details?:boolean};
const keepPanel=(name:string,value:number)=>{ document.cookie=`${name}=${value}; path=/; max-age=31536000; samesite=lax`; };
const isWork=(section:string)=>section==='plan'||section.startsWith('work/');

/**
 * `sidebar`: the context panel's content, and on a phone the drawer's. `rail` and `tabbar` hold the places beside it and
 * on a phone below; `top` the top bar; `drawerTop` and `drawerFoot` what the drawer adds on a phone, the rail's places and
 * the person; `tabs` the strip of open chats and boards above every page (#5035, #5171); `standing` what every page says while it is so,
 * the Agents' Pause (#5938); `dock` Lead's dock, drawn while it is open. `kept`: the panel as the person last left it. `beside`: whose two pages these are
 * (#5172, app/beside.tsx); a page drawn beside another has the page alone, with none of the frame around it.
 */
export function Frame({sidebar,chat,rail,top,tabbar,tabs,standing,agentStrip,dock,drawerTop,drawerFoot,beside,kept={rest:true,work:false},children}:{sidebar:ReactNode,beside?:BesidePlace,chat?:boolean,rail?:ReactNode,top?:ReactNode,tabbar?:ReactNode,tabs?:ReactNode,standing?:ReactNode,agentStrip?:ReactNode,dock?:ReactNode,drawerTop?:ReactNode,drawerFoot?:ReactNode,kept?:PanelKept,children:ReactNode}) {
 const {t}=useI18n();
 // A chat page (a chat, a Conversation) lays the frame out for its thread; the place says which page is shown.
 const place=useShellPlace(); const isChat=chat??place.chat;
 const [overlay,setOverlay]=useState<Overlay>('none');
 const open=overlay==='drawer', dockOpen=overlay==='dock';
 // A row's sheet gives way to the drawer it was opened from; every other overlay to the page.
 const closeOverlay=useCallback((depth:number)=>setOverlay(was=>depth&&was==='sheet'?'drawer':'none'),[]);
 const [sheetOf,setSheetOf]=useState<string|null>(null); const sheet=overlay==='sheet'?sheetOf:null;
 const setSheet=useCallback((row:string|null)=>{ if(row) setSheetOf(row); setOverlay(was=>row?'sheet':was==='sheet'?'drawer':was); },[]);
 const narrow=useSyncExternalStore(subscribe,()=>window.matchMedia(narrowQuery).matches,()=>false);
 // Screen notes join the phone shell's one overlay owner (#4104, ADR 0075): opening them closes the drawer or the dock,
 // and opening either of those closes them. On a computer they are not an overlay that covers anything, so the dock leaves
 // them open.
 const wasNotes=useRef(false);
 useEffect(()=>{
  const notes=(event:Event)=>{
   if(!(event instanceof CustomEvent)||typeof event.detail?.open!=='boolean') return;
   setOverlay(was=>{
    if(event.detail.open) return narrow?'notes':was;
    return was==='notes'?'none':was;
   });
  };
  window.addEventListener('gw:screen-notes-overlay',notes);
  return ()=>window.removeEventListener('gw:screen-notes-overlay',notes);
 },[narrow]);
 useEffect(()=>{
  if(overlay==='notes') { wasNotes.current=true; return; }
  if(narrow&&wasNotes.current) window.dispatchEvent(new Event('gw:screen-notes-hidden'));
  wasNotes.current=false;
 },[overlay,narrow]);
 // The page is hidden behind an overlay, so it is inert and does not scroll. Screen notes hide nothing: the page is what
 // the person points at, and the browser finds no inert part under a finger (#4399).
 const covered=narrow&&overlay!=='none'&&overlay!=='notes';
 const asGuest=useAsGuest();
 const leave=useOverlayBack(overlay==='none'?0:overlay==='sheet'?2:1,narrow&&!asGuest,closeOverlay);
 // One way in for each overlay: `layer` opens it (closing the other) or closes it if it is the one open; `away` closes it for
 // a new page, and is kept only when that overlay is the one closing ("N" under the dock leaves the dock and its Back as
 // they are).
 const current=useRef<Overlay>('none');
 useEffect(()=>{ current.current=overlay; },[overlay]);
 const layer=useCallback((name:Exclude<Overlay,'none'>,next:boolean,away:boolean)=>{
  if(!next&&away&&current.current===name) leave();
  setOverlay(was=>next?name:was===name?'none':was);
 },[leave]);
 const setOpen=useCallback((next:boolean,away=false)=>layer('drawer',next,away),[layer]);
 const setDockOpen=useCallback((next:boolean,away=false)=>layer('dock',next,away),[layer]);
 const menu=useRef<HTMLButtonElement>(null);
 const pathname=usePathname();
 // A new page closes the drawer, whatever opened it (a link, Back, a redirect).
 const [shown,setShown]=useState(pathname);
 if(shown!==pathname) { setShown(pathname); setOverlay(was=>was==='drawer'||was==='sheet'?'none':was); }
 const drawer=useRef<HTMLElement>(null); const shell=useRef<HTMLDivElement>(null);
 // A press on a link in the drawer closes it too, wherever the link leads (#1456): a link to the page shown, or one that
 // changes only the search ("New agent" from Chats, /chat?new=agent), keeps the pathname, and the drawer would stay over
 // the page that answered the press. A press that opens the link elsewhere (a new tab or window, a download) leaves it
 // open. The press is not asked whether it was prevented: lib/link hands it to Next's Link, which prevents every press it
 // opens in place before it reaches here.
 const closeOnLinkPress=(event:MouseEvent<HTMLElement>)=>{
  const link=(event.target as Element).closest('a[href]');
  if(!(link instanceof HTMLAnchorElement)||!opensHere(event,link)) return;
  setOpen(false,true);
 };
 // "N" (app/new-chat-key) closes the drawer, as a new page does.
 useEffect(()=>onComposerFocus(()=>setOpen(false,true)),[setOpen]);
 useEffect(()=>{ const close=()=>setOpen(false); drawerClosers.add(close); return ()=>{ drawerClosers.delete(close); }; },[setOpen]);
 // On a narrow screen the open drawer covers the page: the page behind it (all but the menu button) is inert, so
 // neither the keyboard nor assistive technology reaches it.
 const wasOpen=useRef(false); const before=useRef<Overlay>('none');
 // While the drawer covers the page it holds the keyboard: focus moves into it, Tab and Shift+Tab wrap inside it,
 // Escape closes it, and closing it in any way gives focus back to the menu button. While it covers the page it is
 // announced as a modal dialog; beside the page it stays a labelled landmark.
 useEffect(()=>{
  // Closing gives focus back to the menu button, unless a new chat's composer waits for it or has already taken it.
  if(!open) {
   // To a row's sheet the focus goes with it, and the sheet gives it back to its row.
   if(wasOpen.current&&current.current!=='sheet') { const composer=shell.current?.querySelector<HTMLTextAreaElement>('.app-content .composer__input');
    // Words asked for the composer (the search box's "Ask …") are its to take, with the focus.
    if(composer&&composerWordsWaiting()) offerComposerFocusAgain();
    else if(composer&&takeComposerFocus(location.pathname+location.search)!==null) composer.focus();
    else if(!document.activeElement||document.activeElement===document.body||drawer.current?.contains(document.activeElement)) menu.current?.focus(); }
   wasOpen.current=false; return;
  }
  wasOpen.current=true;
  const targets=()=>Array.from(drawer.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')||[]).filter(node=>node.getClientRects().length>0);
  if(before.current!=='sheet') targets()[0]?.focus();
  const keys=(event:KeyboardEvent)=>{
   // An open modal dialog (the apps sheet opened from the drawer, or any other) holds the keyboard: its Escape closes it alone.
   if(document.querySelector('dialog:modal')) return;
   // An Escape a part of the drawer took for itself (a menu, a name being changed) closed that part alone.
   if(event.key==='Escape') { if(!event.defaultPrevented) setOpen(false); return; }
   // Tab wraps only while the drawer covers the page; beside a wide page the sidebar lets the keyboard walk on.
   if(event.key!=='Tab'||!window.matchMedia(narrowQuery).matches) return;
   const list=targets(); if(!list.length) return;
   const first=list[0],last=list[list.length-1],inside=drawer.current?.contains(document.activeElement);
   if(event.shiftKey&&(document.activeElement===first||!inside)) { event.preventDefault(); last.focus(); }
   else if(!event.shiftKey&&(document.activeElement===last||!inside)) { event.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown',keys);
  return ()=>document.removeEventListener('keydown',keys);
 },[open,setOpen]);
 useEffect(()=>{ before.current=overlay; },[overlay]);
 // The page a person pressed a link to, in this Company, while it is on its way (lib/page-opening): after frameAfter its
 // loading frame takes the page's place in the page's own frame (PageFrame), and the page left stays mounted, out of sight,
 // lands. A link to the page shown (a Card's sheet, a filter) draws none.
 const pressed=usePageBeingOpened();
 const company=pathname.match(/^\/c\/[^/]+\//)?.[0];
 const target=pressed&&pressed!==pathname&&!!company&&pressed.startsWith(company)?pressed:null;
 const [late,setLate]=useState<string|null>(null);
 // A press that landed or gave up takes its frame with it, so a later press of the same page waits its own time again.
 useEffect(()=>{ if(!target) return; const timer=setTimeout(()=>setLate(target),frameAfter); return ()=>{ clearTimeout(timer); setLate(null); }; },[target]);
 // The pressed page's address below the Company's, once its frame is due.
 const opening=target&&late===target?target.slice(company!.length):null;
 const value=useMemo(()=>({open,setOpen,covered,overlay,menu,opening}),[open,setOpen,covered,overlay,opening]);
 const [panels,setPanels]=useState(kept);
 const {store:widths,style}=useKeptWidths(kept.widths);
 const work=isWork(place.section);
 // The Agents place and Settings have no context panel (#3707, #3812; design-reference-layout: app/agents.js and
 // app/r5-pages.js, noPanel): each page holds its own list (the Agents, the Settings sections), so there is nothing to
 // fold, and the top bar offers no fold. Nor has the Plan board's Home, whose own navigation is its left column (#3798;
 // design-reference-layout: app/home.js, noPanel).
 const bare=place.section==='agents'||place.section==='settings'||/^\/c\/[^/]+\/plan\/?$/.test(pathname);
 const panel=bare?false:work?panels.work:panels.rest;
 const frame=useMemo<ShellFrame>(()=>({panel,foldable:!bare,dock:dockOpen,covers:dockOpen&&narrow,setDock:setDockOpen,sheet,setSheet,
  togglePanel:()=>setPanels(was=>{ const next=work?{...was,work:!was.work}:{...was,rest:!was.rest}; keepPanel(panelCookies[work?'work':'rest'],(work?next.work:next.rest)?1:0); return next; })}),[panel,bare,dockOpen,narrow,setDockOpen,sheet,setSheet,work]);
 // ⌘J (Ctrl J) opens and closes the dock from any page, by the key's place, as ⌘K's search does.
 useEffect(()=>{
  if(!dock||asGuest) return;
  const key=(event:KeyboardEvent)=>{ if(event.code!=='KeyJ'||!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.isComposing) return; if(document.querySelector('dialog:modal')) return; event.preventDefault(); setDockOpen(current.current!=='dock'); };
  document.addEventListener('keydown',key);
  return ()=>document.removeEventListener('keydown',key);
 },[dock,setDockOpen,asGuest]);
 const two=useBeside(); const sideWidth=useSyncExternalStore(widths.subscribe,widths.get,widths.get).side; const room=useRoom(panel,sideWidth,!!agentStrip);
 const fits=room.fits&&!narrow; useLayoutEffect(()=>{ if(!asGuest) tellRoom(fits); },[fits,asGuest]);
 const both=!!two.guest&&fits; const view=both?'both':two.guest?two.used:'window';
 return <ShellFrameContext value={frame}><DetailsHold open={kept.details!==false}><WidthsHold store={widths}><div className={`gw app-layout bg-background${isChat?' is-chat':''}${rail?' has-rail':''}`} data-panel={panel&&!asGuest?'1':'0'} data-dock={dock&&dockOpen?'1':'0'} data-overlay={covered?overlay:undefined} data-beside={both?'both':undefined} style={both?{...style,'--gw-panel-for-two':`${room.panel}px`} as CSSProperties:style}>
  {!asGuest&&<>
  {rail}
  {top}
  <aside ref={drawer} id="sidebar" className={`sidebar${open?' is-open':''}`} aria-label={t('mainMenu')} role={open&&narrow?'dialog':undefined} aria-modal={open&&narrow||undefined} onClick={closeOnLinkPress}>{drawerTop}{sidebar}{drawerFoot}{rail&&<PanelEdge part="side" controls="sidebar"/>}</aside>
  <div className="scrim" hidden={!open} onClick={()=>setOpen(false)}/></>}
  <div ref={shell} className="shell">{!asGuest&&<>{tabs}{standing&&<div className="contents" inert={covered}>{standing}</div>}</>}<DrawerContext value={value}>{beside?<Sides place={beside} view={view}>{children}</Sides>:children}</DrawerContext></div>
  {!asGuest&&<>{(!both||room.strip)&&agentStrip}
  {dock&&dockOpen&&dock}
  {tabbar&&<div className="contents" inert={covered}>{tabbar}</div>}</>}
 </div></WidthsHold></DetailsHold></ShellFrameContext>;
}

// What stands on a page that the frame's own parts are styled by (#5407): said on those parts, where the stylesheets read
// it, and never by looking into the page with `:has()`, which restyles the frame at every letter typed in it. `chat`: a chat
// with a head of its own, until another page is opened over it. `board`: the Plan board, under its own head. `card`: a
// phone's two head rows are covered by a Plan card. `tools`: the Work page's board tools are in the head. `agents`: the
// Agents' place, its list or one Agent. `scrolls`: the page scrolls itself.
export type PageHolds={chat?:boolean,board?:boolean,card?:boolean,tools?:boolean,agents?:'list'|'one',scrolls?:boolean};
type Changing=Pick<PageHolds,'chat'|'board'|'card'>;
const HoldsContext=createContext<(holds:Changing)=>void>(()=>{});
/** What a part of the page says as it changes; until one speaks, what the server drew (`PageFrame`'s `holds`) stands. */
export function usePageHolds({chat,board,card}:Changing) {
 const say=useContext(HoldsContext);
 useLayoutEffect(()=>{ say({chat,board,card}); return ()=>say({}); },[say,chat,board,card]);
}

// A page inside the frame: its top bar (the menu button that opens the drawer, and the page's title or its trail) and
// its content. While a press's page is on its way (Frame) the same top bar and content area show that page's loading
// frame: the top bar names it when its title is known before its data (a chat's, a section's), the content area is
// busy, draws that page's placeholder and says the page is opening, and the page's own content stays mounted out of sight (app/shell.css), so the
// frame adds no second top bar and no page is drawn again. The page that lands fades in as any new page does.
// `actions`: the page's own controls at the top bar's end (the Skills page's Add a skill, #2039). `back`: a phone's head
// row Back button (Settings, #3950), hidden on a computer. `holds`: what the server knows the page holds. `shown`: the
// title as the heads draw it where it has a name in it (namedTitle, lib/bidi.tsx); the heading's name stays `title`, as its
// drawn parts would be read with spaces between them.
export function PageFrame({title,shown,breadcrumb,actions,back,holds={},children}:{title:string,shown?:ReactNode,breadcrumb?:ReactNode,actions?:ReactNode,back?:ReactNode,holds?:PageHolds,children:ReactNode}) {
 const {t}=useI18n();
 const {open,setOpen,covered,overlay,menu,opening}=useContext(DrawerContext);
 // The closed drawer's button says how many Conversations wait on the reader (#4434), else a dot for what finished since
 // they last looked (#1479); its name says the same.
 const {waiting,finished}=useStandingCount();
 const pathname=usePathname();
 // Where only the page beside shows (#5172), a phone's bar names that one.
 const over=useShownBeside();
 const content=useRef<HTMLDivElement>(null);
 // A new page fades in, as the reference's setView replays its view's fadeIn (app/shell.css .app-content.view-enter).
 // A page of another route fades as its frame mounts; within one route (another Agent's chat, the board's tabs) the
 // class is taken off and put back before the new page paints. A redraw of the same page (a poll, a save, the details
 // panel, a search change), a frame mounting again on the page it showed and a new chat going on as its Conversation
 // leave it alone (lib/page-fade).
 const [enters]=useState(()=>opensPage(pathname));
 const faded=useRef<string|null>(null);
 useLayoutEffect(()=>{
  const first=faded.current===null;
  if(faded.current===pathname) return;
  faded.current=pathname;
  if(!pageShown(pathname)||first) return;
  const region=content.current; if(!region) return;
  region.classList.remove('view-enter'); reflow(region); region.classList.add('view-enter');
 },[pathname]);
 const loading=opening===null?null:loadingTitle(opening,t);
 const [said,say]=useState<Changing>({});
 // A phone's two head rows give way to a card, and the page's own head row to a chat's head or the Plan board's.
 const carded=(said.card??holds.card)||undefined;
 const gone=(said.board??holds.board)||((said.chat??holds.chat)&&loading===null)||undefined;
 // A head that only repeats the page's title: on a phone the top bar above it already says it (design-reference-layout r6-dup).
 const plain=loading!==null||(!breadcrumb&&!actions&&!back);
 return <>
  {/* A phone's top bar (design-reference-layout: mtop()): the menu, the place, search and Lead, over the page's own head. */}
  {/* Under Lead's dock the whole bar is behind it; under the drawer its menu button stays the drawer's own control. */}
  <header className="m-top" inert={covered&&overlay==='dock'} data-covered={carded}>
   <button ref={menu} type="button" className="mobile-menu circle-btn" aria-label={waiting?t('openMenuWaiting',waiting):finished?t('openMenuFinished',finished):t('openMenu')} aria-controls="sidebar" aria-expanded={open} onClick={()=>setOpen(true)}><ShellIcon name="menu"/>{waiting?<span className="mobile-menu__count" aria-hidden="true">{waiting}</span>:!!finished&&<span className="mobile-menu__dot" aria-hidden="true"/>}</button>
   <div className="contents" inert={covered}><span className="m-title" aria-hidden="true">{over??loading??shown??title}</span><PhoneTop/></div>
  </header>
  <header className={`topbar frame-head${plain?' frame-head--plain':''}${back?' frame-head--back':''} shrink-0 flex items-center gap-2`} data-covered={carded} data-gone={gone} data-tools={(holds.tools&&loading===null)||undefined} data-agents={holds.agents}>
   <div className="contents" inert={covered}>{back&&loading===null&&<div className="frame-head__back">{back}</div>}{loading!==null?<div className="heading m-0 min-w-0"><h1 className="page-title">{loading}</h1></div>
    :breadcrumb??<div className="heading heading--page m-0 min-w-0"><h1 className="page-title" aria-label={shown?title:undefined}>{shown??title}</h1></div>}
    {actions&&loading===null&&<div className="topbar__actions ms-auto flex items-center gap-2">{actions}</div>}</div>
  </header>
  <div ref={content} className={`app-content${enters?' view-enter':''} flex-1 min-h-0 overflow-auto`} inert={covered} aria-busy={loading!==null||undefined} data-page-opening={loading!==null||undefined} data-own-scroll={holds.scrolls||undefined}>
   {opening!==null&&<LoadingPage path={opening}/>}<HoldsContext value={say}>{children}</HoldsContext>
  </div>
 </>;
}

// What a page on its way shows in the content area (#4909): a chat's placeholder for a chat, plain lines for any other page,
// so it never reads as an empty page. It is due only after `frameAfter`, so it is drawn at once.
function LoadingPage({path}:{path:string}) {
 const {t}=useI18n();
 const said=<span className="sr-only" role="status">{t('openingPage')}</span>;
 const {section}=placeOf(path.split('/'));
 if(chatSections.has(section)||section==='team') return <main className="convo-page h-full page-loading">{said}<div className="chat"><div className="transcript"><ChatLines/></div></div></main>;
 return <main className="content page-loading">{said}<div className="page-loading__sk" aria-hidden="true">
  {[0,1,2].map(part=><div key={part} className="sk-msg"><SkeletonLine width={30}/><div className="sk" style={{height:96,borderRadius:'var(--gw-r-card)'}}/></div>)}
 </div></main>;
}

// A phone's top bar ends with search, Lead and, while the Company has the Plan board on, the reader is an
// Administrator (#4438) or was mentioned in a Team chat (#5084), its bell (#4131; the desktop
// top bar holds the same one), so a phone and an installed Plan board still reach the person's notifications.
function PhoneTop() {
 const {t}=useI18n(); const {setDock,dock}=useShellFrame(); const shown=useContext(PhoneTopContext); const narrow=useNarrow();
 if(!shown) return null;
 return <div className="m-top-end">
  <button type="button" className="circle-btn" aria-label={t('search')} aria-haspopup="dialog" onClick={openSearchBox}><ShellIcon name="search"/></button>
  {shown.lead&&<button type="button" className="circle-btn m-lead" aria-label={t(shown.viewer?'dockOpenRead':'dockOpen',shown.lead)} aria-pressed={dock} onClick={()=>setDock(!dock)}>{shown.face}</button>}
  {narrow&&shown.slug&&(shown.bell||shown.alertsOf||shown.mentionsOf)&&<div className="top-bell"><ShellBell slug={shown.slug} plan={shown.bell} alertsOf={shown.alertsOf} mentionsOf={shown.mentionsOf}/></div>}
 </div>;
}
// `lead`: the main Agent's name, none while the Company has no Agent (then the head holds search alone); `bell`: the Plan
// board's path while the Company has it on; `alertsOf`: the Company's id for an Administrator, and `mentionsOf`: for every Member, as the top bar's.
export const PhoneTopContext=createContext<{lead?:string,viewer:boolean,face:ReactNode,slug?:string,bell?:string,alertsOf?:string,mentionsOf?:string}|null>(null);

// The title of the page at `path` (below the Company's address) as its loading frame names it, or '' when only its data
// says it (a Conversation's is "Chats", as its page's own top bar).
function loadingTitle(path:string,t:(key:string)=>string) {
 const place=placeOf(path.split('/'));
 const known=chatSections.has(place.section)?'chats':place.section==='all-conversations'?'allConversations':place.section==='log'?'activityLog':place.section==='numbers'?'numbers':place.section==='agents'?'teamAgents':sections[place.section];
 return known?t(known):'';
}
