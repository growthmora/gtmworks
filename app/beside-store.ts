'use client';
import { besideKind, nothingKept, pageAt, pairIn, pairMark, readBeside, sideFor, type BesideKept, type Side, type Who } from '@/lib/beside.mjs';
import { isTab, tabKey } from '@/lib/chat-tabs.mjs';
import { askComposerFocus, composerAsked, takeComposerAsked, writtenIn, type ComposerAsked } from '@/lib/composer-focus';
import { readStore } from '@/lib/hydrated';
import { sideHost, type SideGuest } from '@/lib/side-frame';

// The page beside the one that is open (#5172, ADR 0094), as the open window holds it: one store, for everything that opens a page asks
// where it goes. The open window's page is the *host*, which is never drawn again for a side's sake, and the other the `guest`, a page of
// its own in a frame (app/beside.tsx). The browser's history is this window's alone: each entry of it carries the page beside it as it
// was, in `history.state`, so Back and Forward undo the last change of either page, a reload brings both back, and an address copied
// opens the one page it names. In a window that is itself a frame there is never a guest.

/** `src`: the address the frame was opened at; `id`: its opening. `page` and `key`: what it shows since, and its tab. */
type Guest={id:number,src:string,page:string,key:string|null,agent:string|null};
export type BesideNow={
 guest:Guest|null,side:Side,used:Who,
 /** Guests closed while something they sent to be kept was on its way: out of sight until it is answered. */
 closing:Guest[],
 /** The guest is on its way to being the window's own page: it covers both sides until that page has landed. */
 leaving:boolean,
 /** Whether the window has the room for two (lib/beside.mjs roomFor), told by the frame. */
 room:boolean,
 /** The host's own tab. */
 host:string|null,
};
const alone:BesideNow={guest:null,closing:[],side:'right',used:'window',leaving:false,room:false,host:null};
const store=readStore(alone);
export const besideNow=store.get, onBeside=store.subscribe, besideAtFirst=()=>alone;
const set=(next:Partial<BesideNow>)=>store.set({...store.get(),...next});

// What the open window lends: its router, the main Agent (whose new chat has two addresses), and the frame's window with the page in it.
let push:(address:string)=>void=address=>window.location.assign(address);
let lead:string|undefined;
let guestWindow:Window|null=null, guestPage:SideGuest|null=null;
let asked:ComposerAsked|null=null;
let opened=0;
// The guest's own address as it last said it, which it says again, the same, while a page asked of it is on its way.
let said:string|null=null;
/** The way this window's router opens an address. Answers how to give it back. */
export function lendBeside(way:(address:string)=>void,mainAgent?:string) { const was=push; push=way; lead=mainAgent; return ()=>{ if(push===way) push=was; }; }

const slugNow=()=>window.location.pathname.match(/^\/c\/([^/]+)/)?.[1]??'';
const pageOf=(address:string)=>pageAt(slugNow(),address,window.location.href);
const addressOf=(page:string)=>`/c/${slugNow()}/${page}`;
/** The page this window's address names, null for one that stands alone. */
const hostPage=()=>{ const page=pageOf(window.location.href); return besideKind(page)?page:null; };
/** A page's tab, or its path where it has none (a list). */
const keyOf=(page:string)=>{ const at=new URL(addressOf(page),window.location.origin); return tabKey(at.pathname,at.searchParams,lead)??page.split(/[?#]/)[0]; };
/** What each side shows now. The Plan board says what a card's address does not: the board it is on. */
const hostKey=()=>{ const page=hostPage(); return page===null?null:store.get().host??keyOf(page); };
const guestKey=()=>{ const guest=store.get().guest; return guest&&(guest.key??keyOf(guest.page)); };

// ---- the browser's history ----
// Told once what React has drawn of the entry it is writing: a store may not change while React is putting a page in place.
let landing=false;
// What the page left says to the next one (`crossing`, below).
const crossedKey='gtmworks.beside.crossed';
function landed() {
 landing=false;
 const {guest,leaving}=store.get(); if(!guest) return;
 const page=hostPage();
 // A page that stands alone took the window, or the window's own page went where the guest is: one page is drawn once.
 if(!page||!leaving&&keyOf(page)===guestKey()) drop();
}
function withPair(state:unknown,url?:string|URL|null) {
 if(pending&&url) {
  const {host,page:other,side:at}=pending, to=pageOf(String(url)); const comes=to===null?null:keyOf(to);
  // Another page asked for meanwhile: the pair is not opened after all.
  const from=pageOf(window.location.href); if(comes!==host&&comes!==(from===null?null:keyOf(from))) pending=null;
  if(comes===host) { pending=null; queueMicrotask(()=>{ mount(other); set({side:at,used:'window'}); write('replace'); }); }
 }
 const {guest,side,leaving}=store.get();
 if(guest&&!landing) { landing=true; queueMicrotask(landed); }
 const rest={...state as object|null} as Record<string,unknown>; delete rest[pairMark];
 if(guest&&!leaving&&besideKind(pageOf(url?String(url):window.location.href))) rest[pairMark]={page:guest.page,side};
 return state||rest[pairMark]?rest:state;
}
/** Writes the entry on screen again, or one more after it, with the page beside as it is now. */
const write=(how:'push'|'replace')=>{
 const state={...window.history.state as object|null} as Record<string,unknown>; delete state.gwOverlay;
 window.history[how==='push'?'pushState':'replaceState'](state,'',window.location.href);
};
function back(event:PopStateEvent) {
 const kept=hostPage()===null?null:pairIn(event.state), {guest}=store.get();
 pending=null; set({leaving:false});
 if(!kept) { if(guest) drop(); return; }
 if(!guest) { mount(kept.page); set({side:kept.side}); return; }
 const changed=kept.page!==guest.page; set({side:kept.side,used:changed?'guest':'window'});
 if(changed) go(kept.page);
}
if(typeof window!=='undefined'&&window.top===window.self) {
 const {pushState,replaceState}=window.history;
 window.history.pushState=function(state,title,url) { pushState.call(this,withPair(state,url),title,url); };
 window.history.replaceState=function(state,title,url) { replaceState.call(this,withPair(state,url),title,url); };
 window.addEventListener('popstate',back);
 // A reload: the entry still says what stood beside it.
 const kept=hostPage()===null?null:pairIn(window.history.state)??crossed();
 window.addEventListener('pagehide',crossing);
 if(kept) { store.set({...alone,side:kept.side}); mount(kept.page); }
}

// ---- between the two doors ----
// While a chat's page is the server's and a board's the Device app's (ADR 0115, lib/device-screens.mjs), the window goes from one to the
// other by loading the page anew, in an entry of the history that says nothing of a pair. The page left says what stood beside it to the
// next one, which takes it only where that page sent the window on: an address typed, or a link from elsewhere, opens alone, as ever.
function crossing() {
 const {guest,side,leaving}=store.get(); const pair=pending?{to:pending.host,page:pending.page,side:pending.side}:guest&&!leaving?{page:guest.page,side}:null;
 try { if(pair) sessionStorage.setItem(crossedKey,JSON.stringify({...pair,from:window.location.href.split('#')[0]})); else sessionStorage.removeItem(crossedKey); } catch { /* storage off: it opens alone */ }
}
function crossed() {
 try {
  const said=JSON.parse(sessionStorage.getItem(crossedKey)??'null') as {to?:string,page:string,side:Side,from:string}|null; sessionStorage.removeItem(crossedKey);
  const pair=said&&said.from===document.referrer?pairIn({[pairMark]:said}):null, here=keyOf(hostPage()!);
  return pair&&(!said!.to||said!.to===here)&&here!==keyOf(pair.page)?pair:null;
 } catch { return null; }
}

// ---- the guest ----
/** The guest is let go of, and its frame stays until what it is saving is saved. */
function letGo() {
 const {guest,closing}=store.get(); const page=guestPage; said=null; guestWindow=null; guestPage=null; if(!guest||!page) return;
 if(page.leave(()=>set({closing:store.get().closing.filter(one=>one.id!==guest.id)}))) set({closing:[...closing,guest]});
}
function mount(page:string) { letGo(); set({guest:{id:++opened,src:addressOf(page),page,key:null,agent:null}}); }
function drop() { letGo(); asked=null; set({guest:null,used:'window',leaving:false}); }
/** Has the guest show `page`, with no step of the browser's history: that is `write`'s. */
function go(page:string) {
 const {guest}=store.get(); if(!guest) return;
 const given=takeComposerAsked();
 set({guest:{...guest,page,key:null}});
 if(guestPage) guestPage.go(addressOf(page),given); else { mount(page); asked=given; }
}
/** The frame of the guest, as it is put in the page, as it is taken out, and as it lost the page it had. */
export const guestFrame=(id:number,frame:HTMLIFrameElement|null)=>{ if(store.get().guest?.id!==id) return; guestWindow=frame?.contentWindow??null; guestPage=null; };
const isGuest=(from:Window)=>from===guestWindow;
export function guestReady(from:Window,page:SideGuest) {
 if(!isGuest(from)) return;
 guestPage=page; page.beside(hostTab); const given=asked; asked=null;
 if(given) page.go(addressOf(store.get().guest!.page),given);
}
export function guestIs(from:Window,key:string|null,agent:string|null) {
 const {guest}=store.get(); if(!guest||!isGuest(from)||guest.key===key&&guest.agent===agent) return;
 set({guest:{...guest,key,agent}});
}
export function guestMoved(from:Window,address:string,how:'push'|'replace') {
 const {guest}=store.get(); if(!guest||!isGuest(from)) return;
 const page=pageOf(address);
 if(page===said) return;
 said=page;
 // Where it was asked to go; a Plan board says so after a step of its own, whose entry of the history still says the page before.
 if(page===guest.page) { if(pairIn(window.history.state)?.page!==page) write('replace'); return; }
 // A page that stands alone takes the whole window.
 if(!besideKind(page)) { push(address); return; }
 if(keyOf(page!)===hostKey()) { drop(); write('push'); focusSide('window'); return; }
 set({guest:{...guest,page:page!,key:null}}); write(how);
}
/** What the page beside says of its message box, and what the side panel's poll tells it. */
export const guestBox=()=>guestPage?.box()??null;
export const guestThings=()=>guestPage?.things()??null;
/** Tells the page beside which page the window itself shows, while both are on screen (#5173). */
export const tellGuestBeside=(tab:string|null)=>{ hostTab=tab; guestPage?.beside(tab); };
let hostTab:string|null=null;
export const tellGuest:SideGuest['told']=answer=>guestPage?.told(answer);

// ---- the sides ----
export const putInUse=(who:Who)=>{ const {guest,used}=store.get(); if(guest&&used!==who) set({used:who}); };
/** Whether the keys pressed in this window are its page's: not while the page beside is the one in use. */
export const besideInUse=()=>{ const {guest,used}=store.get(); return !!guest&&used==='guest'; };
/** This window's page is used: said by a page inside it whose frame keeps the pointer and the keyboard (plan-frame.tsx). */
export const sideUsed=()=>{ const host=sideHost(); if(host) host.used(window); else putInUse('window'); };
/** The keyboard went into a frame, which tells this window nothing: the side that frame is in is the one in use. */
export const lookForUse=()=>{ setTimeout(()=>{ const at=document.activeElement; if(at instanceof HTMLIFrameElement) { if(at.closest('.side--host')) putInUse('window'); else if(at.contentWindow===guestWindow) putInUse('guest'); } }); };
/** Presses a key in the guest that was pressed on nothing in this window. */
export function keyInGuest(event:KeyboardEvent) {
 focusSide('guest');
 let at=guestWindow as (Window&typeof globalThis)|null;
 try { const inner=at?.document.activeElement; if(inner?.tagName==='IFRAME') at=(inner as HTMLIFrameElement).contentWindow as typeof at; if(!at?.document) return; } catch { return; }
 const {code,key,ctrlKey,metaKey,altKey,shiftKey}=event;
 let taken=!(at.document.activeElement??at.document.body).dispatchEvent(new at.KeyboardEvent('keydown',{code,key,ctrlKey,metaKey,altKey,shiftKey,bubbles:true,cancelable:true}));
 // A key handed on writes nothing by itself, so its letter is put in the field that has the cursor there, or has just taken it (#5263).
 if(!taken&&key.length===1&&!ctrlKey&&!metaKey&&!altKey&&at.document.activeElement?.matches(writtenIn)) taken=at.document.execCommand('insertText',false,key);
 if(taken) event.preventDefault();
}
/** Gives a side the keyboard. */
function focusSide(who:Who) {
 putInUse(who);
 if(who==='guest') guestPage?.back(); else document.querySelector<HTMLElement>('.side--host')?.focus({preventScroll:true});
}
/** The two change places; each page stays as it is. */
export function swapSides() { const {side,guest}=store.get(); if(!guest) return; set({side:side==='left'?'right':'left'}); write('replace'); }
/** One side open alone. The guest becomes the window's own page, and is seen until that has landed. */
export function openAlone(who:Who) {
 const {guest}=store.get(); if(!guest) return;
 if(who==='window') { drop(); write('push'); return; }
 set({leaving:true,used:'guest'}); push(addressOf(guest.page));
}
export const closeSide=(who:Who)=>openAlone(who==='window'?'guest':'window');
/** The window's own page landed where the guest is. */
export function guestLanded() { const {leaving,guest}=store.get(); const page=hostPage(); if(leaving&&guest&&page&&keyOf(page)===keyOf(guest.page)) drop(); }
export const tellRoom=(room:boolean)=>{ if(store.get().room!==room) set({room}); };
export const tellHost=(host:string|null)=>{ if(store.get().host!==host) set({host}); };

/** The Kanban's own address opens the board looked at last: the one on screen, where there is one. */
export const namedPage=(page:string)=>page==='work/kanban'?[hostKey(),guestKey()].find(key=>key?.startsWith('work/kanban?board='))??page:page;
/** What became of a page asked for beside: it stands in a side now, was on screen already, or opens alone, for want of room or because
 * the page that is open stands beside nothing. */
export type OpenedBeside={as:'beside'|'here',who:Who}|{as:'noRoom'|'notHere'};
/** Opens a page beside the one that is open, at a side or, with none said, beside the one in use. The caller opens it itself where the answer says it is not beside. */
export function openBeside(asks:string,at?:Side):OpenedBeside {
 const page=namedPage(asks);
 const {guest,side,used,room}=store.get(), here=hostKey(), key=keyOf(page);
 if(here===null||!besideKind(page)) return {as:'notHere'};
 if(!guest) {
  if(key===here) return {as:'here',who:'window'};
  if(!room) return {as:'noRoom'};
  asked=takeComposerAsked(); mount(page); set({side:at??'right',used:'guest'}); write('push');
  return {as:'beside',who:'guest'};
 }
 const who:Who=at?at===side?'guest':'window':used==='guest'?'window':'guest';
 const shown:Who|null=key===here?'window':key===guestKey()?'guest':null;
 if(shown) { if(at&&shown!==who) swapSides(); focusSide(shown); return {as:'here',who:shown}; }
 if(!room) return {as:'noRoom'};
 put(who,page);
 return {as:'beside',who};
}
function put(who:Who,page:string) {
 putInUse(who); if(who==='window') { push(addressOf(page)); return; }
 const same=store.get().guest?.page===page; go(page); if(!same) write('push');
}

/**
 * A page asked for, from anywhere: whether the side it belongs in took it, so nothing is left for the caller to open. Two pages open,
 * a page on screen is gone to, and any other opens in the side of its kind, or in the one used last (lib/beside.mjs sideFor).
 */
export function takenBeside(address:string):boolean {
 const host=sideHost(); if(host) { const given=takeComposerAsked(); const took=host.press(new URL(address,window.location.href).href,given); if(!took&&given) askComposerFocus(...given); return took; }
 const {guest}=store.get(); if(!guest) return false;
 const asks=pageOf(address), page=asks&&namedPage(asks), here=hostKey(); if(!besideKind(page)||here===null) return false;
 const key=keyOf(page!), who=sideFor({host:here,guest:guestKey()!,used:store.get().used,page:key,same:(one,other)=>one===other});
 // The page itself, where nothing in it is asked for, is only gone to.
 if(key===(who==='window'?here:guestKey())&&page===key&&!composerAsked()) { focusSide(who); return true; }
 if(who==='window') { putInUse('window'); return false; }
 put('guest',page!); return true;
}
// A pair whose left page is on its way to being the window's own: the other goes beside it as that one's entry is written.
let pending:{host:string,page:string,side:Side}|null=null;
/** The two pages on screen as a pair, by their tabs; null while they are not two tabs. */
export function pairNow():{left:string,right:string}|null {
 const {guest,side}=store.get(), host=hostKey(), beside=guestKey(); if(!guest||!host||!beside||!isTab(host)||!isTab(beside)) return null;
 return side==='left'?{left:beside,right:host}:{left:host,right:beside};
}
/** Opens both pages of a pair, each in its side, and draws neither again that is on screen already. In a window with no room for two only the left one opens: false. */
export function openPair({left,right}:{left:string,right:string}):boolean {
 const {guest,room}=store.get(); if(!room) { openPage(addressOf(left)); return false; }
 const host=hostKey(), beside=guestKey(); const other=(key:string)=>key===left?right:left, at=(key:string):Side=>key===left?'left':'right';
 const mine=host===left||host===right?host:null, theirs=beside===left||beside===right?beside:null;
 if(mine) {
  const page=other(mine); set({side:at(page),used:'window'});
  if(theirs===page) { write('replace'); return true; }
  if(guest) go(page); else mount(page);
  write('push'); return true;
 }
 if(theirs) { set({side:at(theirs),used:'window'}); push(addressOf(other(theirs))); return true; }
 pending={host:left,page:right,side:'right'}; push(addressOf(left)); return true;
}
/** Opens an address where the rule says, from a control that is no link of gtmworks's own. */
export const openPage=(address:string,go=push)=>{ if(!takenBeside(address)) go(address); };
/** A page asked for in the guest: whether the window took it. What waits for a message box goes with it. */
export function pressFromGuest(address:string,given:ComposerAsked|null):boolean {
 const {guest}=store.get(); if(!guest) return false;
 const page=pageOf(address);
 if(besideKind(page)) {
  const here=hostKey(); if(here===null) return false;
  if(sideFor({host:here,guest:guestKey()!,used:'guest',page:keyOf(page!),same:(one,other)=>one===other})==='guest') return false;
  focusSide('window');
 }
 if(given) askComposerFocus(...given);
 push(address); return true;
}

// ---- what this browser keeps: the share and the pairs, for one person in one Company, as addresses alone ----
const keptStores=new Map<string,ReturnType<typeof keptStore>>();
function keptStore(name:string) {
 const kept=readStore<BesideKept>(nothingKept); let read=false;
 const again=()=>{ read=true; try { const raw=localStorage.getItem(name); kept.set(raw?readBeside(JSON.parse(raw)):nothingKept); } catch { /* storage off: this visit's stands */ } };
 const heard=(event:StorageEvent)=>{ if(event.key===name) again(); };
 return {get:()=>{ if(!read&&typeof window!=='undefined') again(); return kept.get(); },
  subscribe:(listener:()=>void)=>{ const off=kept.subscribe(listener); window.addEventListener('storage',heard); return ()=>{ off(); window.removeEventListener('storage',heard); }; },
  /** A share under the pointer is only drawn; it is kept as it is let go. */
  set:(next:Partial<BesideKept>,keep=true)=>{ if(keep) { const now=kept.get(); again(); kept.set({...kept.get(),share:now.share,...next}); try { localStorage.setItem(name,JSON.stringify(kept.get())); } catch { /* as above */ } } else kept.set({...kept.get(),...next}); }};
}
export function besideKept(person:string,company:string) { const name=`gtmworks.beside.${person}.${company}`; const found=keptStores.get(name)??keptStore(name); keptStores.set(name,found); return found; }
