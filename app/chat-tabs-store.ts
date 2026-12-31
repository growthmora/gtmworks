'use client';
import { tabsCookie } from '@/lib/panel-cookies';
import { sideHost, type NewChat } from '@/lib/side-frame';
import { becomeTab, loseTabs, noTabs, openTab, readTabs, type ChatTab, type ChatTabs } from '@/lib/chat-tabs.mjs';

// A person's tabs, of chats and of boards (#5171), in one Company (#5035, lib/chat-tabs.mjs), kept in this browser under that person's and that Company's
// own key, so another person signed in here finds none of them; what is kept is addresses, never a chat's title or words, nor a board's name. The
// windows of one browser share the list: each change is made over what is stored at that moment, and the others hear of it, so none
// wipes another's. A chat on screen here whose tab another window closed keeps it here until the person leaves it.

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
};

export const nothingShown:ShownTabs={...noTabs,here:null,waiting:[],read:false};
const stores=new Map<string,Store>();
let onScreen:Store|null=null;

function made(name:string):Store {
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
 const read=()=>{ if(!refused) try { const raw=localStorage.getItem(name); kept=raw?readTabs(JSON.parse(raw)):noTabs; } catch { /* as above */ }
  // Opened again by the other window: it is the list's own once more.
  if(held&&kept.tabs.some(tab=>tab.key===held!.tab.key)) held=null; };
 const holds=(state:ChatTabs)=>held&&!state.tabs.some(tab=>tab.key===held!.tab.key)?{...state,tabs:state.tabs.toSpliced(held.at,0,held.tab)}:state;
 const at=()=>became&&became.from===here?became.to:here;
 const draw=()=>{ shown={...holds(kept),here:at(),waiting,read:true}; };
 const tell=()=>{ draw(); listeners.forEach(listener=>listener()); };
 const self:Store={get:()=>shown,
  subscribe(listener) {
   if(!listeners.size) { window.addEventListener('storage',heard); read(); draw(); }
   listeners.add(listener);
   return ()=>{ listeners.delete(listener); if(!listeners.size) window.removeEventListener('storage',heard); };
  },
  change(make) {
   read(); const was=holds(kept); const next=make(was); if(next===was) return;
   if(held&&!next.tabs.some(tab=>tab.key===held!.tab.key)) held=null;
   kept=held?{...next,tabs:next.tabs.filter(tab=>tab.key!==held!.tab.key)}:next;
   try { localStorage.setItem(name,JSON.stringify(kept)); refused=false; } catch { refused=true; }
   tell();
  },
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
   self.change(state=>open.reduce(openTab,state)); tell();
  },
  lose(keys) {
   const open=holds(kept).tabs.find(tab=>tab.key===at()&&keys.includes(tab.key));
   if(open) wait([...waiting,open]);
   self.change(state=>loseTabs(state,keys)); tell();
  },
  beside(key) { if(kept.tabs.some(one=>one.key===key)||waiting.some(one=>one.key===key)) return; wait([...waiting,{key,...(at()?{from:at()!}:{})}]); tell(); },
  became(key,into) { self.change(state=>becomeTab(state,key,into)); tell(); },
  becomes(key,into,left) { if(!left) became={from:key,to:into.key}; self.change(state=>becomeTab(state,key,into,left&&here===key)); tell(); },
 };
 const heard=(event:StorageEvent)=>{
  if(event.key!==name) return;
  const was=kept.tabs; read();
  const place=was.findIndex(tab=>tab.key===at());
  if(place>=0&&!kept.tabs.some(tab=>tab.key===was[place].key)) held={tab:was[place],at:place};
  tell();
 };
 return self;
}

export function chatTabs(person:string,company:string):Store {
 const name=`gtmworks.chat-tabs.${person}.${company}`;
 const store=stores.get(name)??made(name); stores.set(name,store); return store;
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
