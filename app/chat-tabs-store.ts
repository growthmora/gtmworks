'use client';
import { tabsCookie } from '@/lib/panel-cookies';
import { sideHost, type NewChat } from '@/lib/side-frame';
import { becomeTab, joinTabs, loseTabs, noTabs, openTab, readTabs, sameTabs, type ChatTab, type ChatTabs } from '@/lib/chat-tabs.mjs';
import { newId } from '@/lib/new-id';
import { pollHeader } from '@/lib/person-use.mjs';
import type { InstallTabs } from '@/lib/open-tabs';

// A person's tabs, of chats and of boards (#5171), in one Company (#5035, lib/chat-tabs.mjs), kept in this browser under that person's and that Company's
// own key, so another person signed in here finds none of them; what is kept is addresses, never a chat's title or words, nor a board's name. The
// windows of one browser share the list: each change is made over what is stored at that moment, and the others hear of it, so none
// wipes another's. A chat on screen here whose tab another window closed keeps it here until the person leaves it.
//
// The install keeps the list too (#5795, app/api/open-tabs), so the person's next device has it. This browser's copy is drawn at once.
// A change goes to the install by itself, over the list the two last agreed on, and what another device did comes with the side
// panel's poll (app/sidebar-live.tsx) or as the answer to such a write; the two are joined (joinTabs). With no connection the
// changes stay here and are sent when it is back. What may be opened again stays this browser's own.

/** `here`: the tab of the page on screen, once a chat just started has its address too; null on a page that is no chat. */
/** `waiting`: chats and boards opened whose tab waits until this page is told they are the person's to open. `read`: whether this browser's list was read. */
export type ShownTabs=ChatTabs&{here:string|null,waiting:ChatTab[],read:boolean};
type Store={
 get:()=>ShownTabs,subscribe:(listener:()=>void)=>()=>void,change:(make:(state:ChatTabs)=>ChatTabs)=>void,
 /** The page on screen, whose tab waits if it has none. `settle` opens the tabs that waited, or lets them go. */
 show:(tab:ChatTab|null)=>void,settle:(open:ChatTab[],drop:string[])=>void,
 /** Chats that are not theirs to open any more. One on screen waits for a tab again, should it come back (an Undo). */
 lose:(keys:string[])=>void,
 becomes:(key:string,into:ChatTab,left:boolean)=>void,
 /** The page beside the one on screen (#5172): its tab waits as that one's does. `became`: the new chat on it is a Conversation. */
 beside:(key:string)=>void,became:(key:string,into:ChatTab)=>void,
 /** The revision of the install's list this browser last agreed on, null before the first; and a newer list than that one. */
 revision:()=>string|null,take:(news:TabsNews)=>void,
};
/** The install's list, as an answer to one who had `was`. */
export type TabsNews=InstallTabs&{was:string|null};
/** `sent`: the writes made since, one of which the install may have taken though its answer was lost. */
type Agreed=Omit<InstallTabs,'past'>&{sent:{revision:string,tabs:string[]}[]};
const nothingAgreed:Agreed={revision:null,tabs:[],sent:[]};
// How soon a change that did not reach the install is sent again.
const againAfter=5000;

export const nothingShown:ShownTabs={...noTabs,here:null,waiting:[],read:false};
const stores=new Map<string,Store>();
let onScreen:Store|null=null;

function made(person:string,company:string,name:string):Store {
 const agreedName=`${name}.agreed`; let agreed=nothingAgreed;
 let kept:ChatTabs=noTabs; let shown=nothingShown; let here:string|null=null;
 // The tab on screen that another window closed, and its place; and the new chat on screen that is a Conversation already.
 let held:{tab:ChatTab,at:number}|null=null; let became:{from:string,to:string}|null=null;
 // What waits is kept for this window too (#5765): a page left by a full load before it was told of its board or chat has its tab
 // once the next page is told, rather than none.
 const waitingName=`${name}.waiting`;
 let waiting:ChatTab[]=[]; try { waiting=readTabs({tabs:JSON.parse(sessionStorage.getItem(waitingName)??'[]')}).tabs; } catch { /* nothing kept */ }
 const wait=(next:ChatTab[])=>{ waiting=next; try { if(next.length) sessionStorage.setItem(waitingName,JSON.stringify(next)); else sessionStorage.removeItem(waitingName); } catch { /* this page's alone */ } };
 const listeners=new Set<()=>void>();
 // Storage is the browser's to refuse, a read or a write: this visit's list stands then, and what is stored, older, is not read over it.
 let refused=false;
 const read=()=>{ if(!refused) try { const raw=localStorage.getItem(name), last=localStorage.getItem(agreedName); kept=raw?readTabs(JSON.parse(raw)):noTabs; agreed=last?JSON.parse(last) as Agreed:nothingAgreed; } catch { /* as above */ }
  // Opened again by the other window: it is the list's own once more.
  if(held&&kept.tabs.some(tab=>tab.key===held!.tab.key)) held=null; };
 const store=()=>{ try { localStorage.setItem(name,JSON.stringify(kept)); localStorage.setItem(agreedName,JSON.stringify(agreed)); refused=false; } catch { refused=true; } };
 // The tab on screen, closed since `was` by another window or device, stays until the person leaves it.
 const hold=(was:ChatTab[])=>{ const place=was.findIndex(tab=>tab.key===at()); if(place>=0&&!kept.tabs.some(tab=>tab.key===was[place].key)) held={tab:was[place],at:place}; };
 const holds=(state:ChatTabs)=>held&&!state.tabs.some(tab=>tab.key===held!.tab.key)?{...state,tabs:state.tabs.toSpliced(held.at,0,held.tab)}:state;
 const at=()=>became&&became.from===here?became.to:here;
 const draw=()=>{ shown={...holds(kept),here:at(),waiting,read:true}; };
 const tell=()=>{ draw(); listeners.forEach(listener=>listener()); };
 // ---- the install's list ----
 // `acted`: the person moved, closed or reopened a tab since the last write. Every other write is the page's own (its first, one sent
 // again, a chat gone) and says it is no use of the app: one that keeps failing in a tab left open would hold off an automatic update.
 let sending=false; let acted=false; let timer:ReturnType<typeof setTimeout>|undefined;
 const later=()=>{ clearTimeout(timer); if(listeners.size) timer=setTimeout(()=>void send(),againAfter); };
 const keys=()=>kept.tabs.map(tab=>tab.key);
 const unsent=()=>agreed.revision===null||!sameTabs(keys(),agreed.tabs);
 const join=({was,revision,tabs,past}:TabsNews)=>{
  if(!listeners.size) return;
  const before=kept.tabs; read();
  // Asked before this browser agreed on a newer list, or nothing new.
  if(agreed.revision!==was||revision===was||!Array.isArray(tabs)) return;
  // A write of this browser's own that the install took is what both had last, though another device has written since; none kept
  // any more is a first time again.
  const base=revision===null?[]:agreed.sent.find(one=>one.revision===revision||past.includes(one.revision))?.tabs??agreed.tabs;
  kept=joinTabs(base,kept,tabs); agreed={revision,tabs,sent:[]};
  if(held&&kept.tabs.some(tab=>tab.key===held!.tab.key)) held=null;
  store(); hold(before); tell();
 };
 const send=async()=>{
  if(sending||!listeners.size) return;
  clearTimeout(timer); read(); if(!unsent()) return;
  if(!navigator.onLine) { later(); return; }
  sending=true; const was=agreed.revision, tabs=keys(); let failed=false; const own=!acted; acted=false;
  // The same list sent again has the revision it had, so a write whose answer was lost is known for this browser's own.
  let write=agreed.sent.find(one=>sameTabs(one.tabs,tabs));
  if(!write) { write={revision:newId(),tabs}; agreed={...agreed,sent:[...agreed.sent,write].slice(-20)}; store(); }
  try {
   const answer=await fetch('/api/open-tabs',{method:'POST',headers:{'content-type':'application/json',...own&&{[pollHeader]:'1'}},body:JSON.stringify({company,person,was,...write}),cache:'no-store',keepalive:true,signal:AbortSignal.timeout(20000)});
   if(answer.ok) join({was,...await answer.json() as InstallTabs});
   // Refused, for one signed out or no Member any more: the next change or page asks again.
   else if(answer.status<500) { sending=false; return; }
   else failed=true;
  } catch { failed=true; }
  sending=false;
  if(!unsent()) return;
  if(failed||agreed.revision===was) later(); else void send();
 };
 const put=(make:(state:ChatTabs)=>ChatTabs,person=false)=>{
  read(); const was=holds(kept); const next=make(was); if(next===was) return;
  if(held&&!next.tabs.some(tab=>tab.key===held!.tab.key)) held=null;
  kept=held?{...next,tabs:next.tabs.filter(tab=>tab.key!==held!.tab.key)}:next;
  acted||=person; store(); tell(); void send();
 };
 const self:Store={get:()=>shown,revision:()=>{ read(); return agreed.revision; },
  take(news) { join(news); if(unsent()) void send(); },
  subscribe(listener) {
   if(!listeners.size) { window.addEventListener('storage',heard); read(); draw(); }
   listeners.add(listener);
   // Once the page stands: a phone's first draw has the strip for a moment, and a phone keeps no tab.
   if(listeners.size===1) timer=setTimeout(()=>void send());
   return ()=>{ listeners.delete(listener); if(!listeners.size) { window.removeEventListener('storage',heard); clearTimeout(timer); } };
  },
  change(make) { put(make,true); },
  show(tab) {
   onScreen=tab?self:onScreen===self?null:onScreen;
   if((tab?.key??null)===here) return;
   // The strip is just drawn and not listening yet: what other windows did since it last was is read first.
   if(!listeners.size) read();
   const from=at(); here=tab?.key??null; held=null; became=null;
   if(tab&&!kept.tabs.some(one=>one.key===tab.key)) wait([...waiting.filter(one=>one.key!==tab.key),{...tab,...(from?{from}:{})}]);
   tell();
  },
  settle(open,drop) {
   if(!open.length&&!drop.length) return;
   wait(waiting.filter(one=>!drop.includes(one.key)&&!open.some(tab=>tab.key===one.key)));
   put(state=>open.reduce(openTab,state)); tell();
  },
  lose(keys) {
   const open=holds(kept).tabs.find(tab=>tab.key===at()&&keys.includes(tab.key));
   if(open) wait([...waiting,open]);
   put(state=>loseTabs(state,keys)); tell();
  },
  beside(key) { if(kept.tabs.some(one=>one.key===key)||waiting.some(one=>one.key===key)) return; wait([...waiting,{key,...(at()?{from:at()!}:{})}]); tell(); },
  became(key,into) { put(state=>becomeTab(state,key,into)); tell(); },
  becomes(key,into,left) { if(!left) became={from:key,to:into.key}; put(state=>becomeTab(state,key,into,left&&here===key)); tell(); },
 };
 const heard=(event:StorageEvent)=>{
  if(event.key!==name) return;
  const was=kept.tabs; read(); hold(was); tell();
  // The window that made the change sends it; should it be gone before it could, this one does.
  if(unsent()) later();
 };
 return self;
}

export function chatTabs(person:string,company:string):Store {
 const name=`gtmworks.chat-tabs.${person}.${company}`;
 const store=stores.get(name)??made(person,company,name); stores.set(name,store); return store;
}

/**
 * The new chat on screen as its first message is sent, where the strip is drawn: `becomes` gives its tab to the Conversation the
 * message started. `left`: the person has gone to another tab since, and is left there.
 */
export function newChatTab():NewChat|null {
 const host=sideHost(); if(host) return host.newChat();
 const store=onScreen, key=store?.get().here;
 return store&&key?{becomes:(conversation,agent,left)=>store.becomes(key,{key:`conversations/${conversation}`,agent},left)}:null;
}

// The strip's keys, pressed with the focus inside the Plan board's frame too (#5171), whose page hears its own keys alone: the frame
// (plan-frame.tsx) hands each one on to the strip on screen, before the page inside takes it, and so does the page beside (app/beside-guest.tsx).
let press:((event:KeyboardEvent)=>void)|null=null;
export const pressTabKey=(event:KeyboardEvent)=>{ if(press) press(event); else sideHost()?.tabKey(event); };
/** The strip on screen takes the keys, until what it answers is called. */
export function takeTabKeys(strip:(event:KeyboardEvent)=>void) { press=strip; document.addEventListener('keydown',strip,true); return ()=>{ if(press===strip) press=null; document.removeEventListener('keydown',strip,true); }; }

/** Keeps whether any tab is drawn for the server's next first frame (lib/panel-cookies.ts). */
export const keepTabsDrawn=(slug:string,person:string|null)=>{ document.cookie=`${tabsCookie}=${person??''}; path=/c/${slug}; max-age=${person?31536000:0}; samesite=lax`; };
