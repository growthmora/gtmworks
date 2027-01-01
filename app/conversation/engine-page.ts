'use client';
import { readOrder } from '@/lib/read-order';
import { createContext, use, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { read as readRoute } from '@/lib/together.mjs';
import { onReach } from '@/lib/install-reach';
import { useHydrated } from '@/lib/hydrated';
import type { ConversationRecord } from '@/lib/conversation-frame';
import { sentHere } from '@/lib/sending';
import { useSentIntoNewChat } from '@/lib/arrivals';
import { createConversationStore, type ConversationStore, type EngineRead, type Keep, type Refreshed } from '@/app/conversation/conversation-store';
import type { Page } from '@/app/conversation/store-rows';

export type { EngineRead, Refreshed } from '@/app/conversation/conversation-store';

// A Conversation whose messages are the Engine's (#875): the page draws its frame, Agent and composer from the database
// and this reads the last 50 messages from the Agent's session on a request of its own (ADR 0030). Scroll to the top
// reads the 50 before. The last good read stays in this browser while a new read runs, and reads that go on failing after
// one say they could not refresh (the store says when). A Conversation with no Engine session yet holds no message; a first read
// that fails says it could not be read, with Try again, and is asked again until one lands (#1921, #5826).
// This file asks the Engine and keeps what the browser remembers; which answer wins, and how a page joins the rows drawn,
// is the Conversation store's (conversation-store.ts, ADR 0063): every read takes its number from the store when it is asked
// for and hands its answer back with it.
const engineReads=new Map<string,Page>();
// Set by FirstPreview (first-preview.tsx) around a transcript it put in place of the server's HTML once hydrated: that
// transcript mounts after hydration, yet it is the page's own load, not a chat reached inside the page.
export const OpenedWithPage=createContext(false);
export const engineKey=(company:string,conversation:string)=>`gw-conversation:${company}:${conversation}`;
function rememberedPage(storage:string):Page|null {
 const held=engineReads.get(storage);
 if(held) return held;
 try {
  const raw=sessionStorage.getItem(storage); if(!raw) return null;
  const page=JSON.parse(raw) as Page;
  return Array.isArray(page?.messages)&&Number.isSafeInteger(page.nextOffset)?page:null;
 } catch { return null; }
}
// The same question asked by the server's placeholder as the browser parses it (#1072): is there a read this page draws
// at once? Then the placeholder is marked held and stays out of sight until it does.
export const heldAsk=(storage:string)=>`(function(s){try{var p=JSON.parse(sessionStorage.getItem(${JSON.stringify(storage).replaceAll('<','\\u003c')})||'null');`
 +`if(p&&Array.isArray(p.messages)&&Number.isSafeInteger(p.nextOffset))s.parentElement.setAttribute('data-held','')}catch(e){}})(document.currentScript)`;
function rememberPage(storage:string,page:Page) {
 // The last reads of the conversations this tab opened, ten of them: enough to go back to one, never a growing copy.
 if(engineReads.size>=10) { const oldest=engineReads.keys().next().value; if(oldest) { engineReads.delete(oldest); try { sessionStorage.removeItem(oldest); } catch { /* Nothing kept. */ } } }
 engineReads.set(storage,page);
 try { sessionStorage.setItem(storage,JSON.stringify(page)); } catch { /* The last read stays in memory. */ }
}
// A cut asks a read of its own, and until that read lands what this browser kept is the page before the cut, which a
// reload would draw again (#1914): the remembered page goes as the cut is asked, not once a read lands.
function forgetPage(storage:string) {
 engineReads.delete(storage);
 try { sessionStorage.removeItem(storage); } catch { /* Nothing kept. */ }
}
// What the store tells this browser to keep of a Conversation's newest page.
const pageKeep=(storage:string):Keep=>({remember:page=>rememberPage(storage,page),forget:()=>forgetPage(storage)});
// The store of a Conversation page, made once for the page's life (app/conversation/view.tsx), so the title, the head's menu
// and the transcript read the one view.
export const newConversationStore=(company:string,conversation:string)=>createConversationStore(null,pageKeep(engineKey(company,conversation)));

const read=async(company:string,conversation:string,offset:number):Promise<EngineRead>=>{
 try {
  const response=await fetch(`/api/conversations?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}&intent=read&offset=${offset}&limit=50`,{cache:'no-store'});
  if(!response.ok) { await response.arrayBuffer().catch(()=>{}); return {state:response.status===404?'notSeen':response.status===401||response.status===403?'refused':'unread'}; }
  return await response.json() as EngineRead;
 } catch { return {state:'unread'}; }
};

// What the server's read draws at once: a page of messages (an empty one included), or an empty Conversation. Any other
// answer (not read, refused, gone) draws nothing of its own: the browser's read answers it as it did before.
const servedPage=(read:EngineRead|null):Page|null=>read?.state==='found'?{messages:read.messages,nextOffset:read.nextOffset,hasMore:read.hasMore}
 :read?.state==='none'?{messages:[],nextOffset:0,hasMore:false}:null;

/** How a newest read is asked for; `numbered` is told its number (`readNewest`). */
type Asked={cut?:boolean,pressed?:boolean,numbered?:(order:number)=>void};

// The messages' own read, kept beside the frame: `page` is what is drawn, `mode` whether it was read (`unread`: a first
// read failed), `failed` a read that failed after a good one, and `more` the 50 before the oldest drawn.
// `shared`: the page's own Conversation store; a part drawn alone (a component test) holds its own.
// `served` (#3028): the newest page the server read as it drew the page (`firstMessagesOf`), so the first messages come with
// the page rather than after the browser's code runs and asks; the browser's own read still follows and lands over it.
export function useEnginePage(company:string,conversation:string,besides?:()=>void,shared?:ConversationStore,served?:Promise<EngineRead>) {
 const storage=engineKey(company,conversation);
 // A chat this page just started with its first message (#1072) holds nothing but that message, which the page draws as
 // it sends: its transcript starts as read and empty, never as the placeholder, and its first read lands in it. A
 // message with images is handed too, its words and their names drawn until the Engine's own row is read (#1101).
 const sentInto=useSentIntoNewChat(conversation);
 // A chat reached inside the page (not the server's HTML being hydrated) draws the read this browser kept in its first
 // frame, rather than after it: the placeholder never stands while the answer is already here.
 const hydrated=useHydrated(); const withPage=useContext(OpenedWithPage); const inPage=hydrated&&!withPage;
 // The server's page is waited for (the transcript's boundary shows its placeholder meanwhile) only where nothing is drawn
 // sooner: a chat just started here, or reached inside the page with a read this browser kept, draws that at once.
 // Only the page the transcript opened with: the page drawn again (a refresh) hands no newer one, and is never waited for.
 // Decided once, as the transcript mounts (#3793): the send it then takes from the new chat, or a cut that forgets the kept
 // read, must not make a later render wait for a server read still out and put the placeholder over what is drawn.
 const [drawnFirst]=useState(()=>sentInto&&sentHere(conversation)?{messages:[],nextOffset:0,hasMore:false}:inPage?rememberedPage(storage):null);
 const [opened]=useState(()=>drawnFirst?undefined:served);
 const servedFirst=servedPage(opened?use(opened):null);
 const [store]=useState(()=>{
  const keep=pageKeep(storage);
  const held=shared??createConversationStore(null,keep);
  if(drawnFirst) held.seed(drawnFirst);
  else if(servedFirst) { held.seed(servedFirst); keep.remember(servedFirst); }
  return held;
 });
 const view=useSyncExternalStore(store.subscribe,store.view,store.view);
 // The newest reads still out, counted for the transcript's `aria-busy` (#2752): the page is settled once none is out, no older
 // page is being read and the first read has been asked. `newestReads` below counts the same for the cut's waiters, in a ref.
 const [asking,setAsking]=useState(0); const [began,setBegan]=useState(false);
 // A newest read has answered with the session, so the newest message drawn is the chat's own, not only what this browser kept (#5395).
 const [answered,setAnswered]=useState(false);
 const [usage,setUsage]=useState<ConversationRecord['usage']>(null); const [usageReads]=useState(readOrder);
 const lastAsk=useRef(0);
 // A discarded answer can still be newer than the page drawn (the Engine may answer the two in either order), so one that
 // names a message the page lacks asks again until a read lands, and the live view waits for that read.
 const askAgain=useRef(false);
 const askAgainTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined); const askAgainDone=useRef(false);
 const refreshRef=useRef<(how?:Asked)=>Promise<Refreshed>>(async()=>'again');
 // An older page asked while a cut is owed (#1930) waits for the next newest read of the cut's generation to land, then
 // reads from the page that read drew; these are its waiters. `newestReads` counts the newest reads still out.
 const landings=useRef<((outcome:Refreshed)=>void)[]>([]); const newestReads=useRef(0);
 useEffect(()=>()=>{ askAgainDone.current=true; if(askAgainTimer.current) clearTimeout(askAgainTimer.current); },[]);
 // The token use is the session detail's, on a request of its own, so a slow detail never holds the messages (ADR 0030).
 const readUsage=()=>{
  // The last usage read stays when one fails, and an older one never takes a newer one's place.
  usageReads.ask(async()=>{
   const response=await readRoute(`/api/conversations?company=${encodeURIComponent(company)}&conversation=${encodeURIComponent(conversation)}&intent=usage`);
   if(!response.ok) { await response.arrayBuffer().catch(()=>{}); return null; }
   return (await response.json() as {usage?:ConversationRecord['usage']}).usage;
  },setUsage);
 };
 // Answers how the Engine's read went: `read`, so a Run's end lets go of its live words only once the session holds them;
 // `again` for a read that may answer later (the Engine slow or not reached, or a cut asked since, #1906); `stop` for one that never will (signed out,
 // no longer allowed, the Conversation or its session gone).
 // `cut` (#1509; the hook's `cut()`): the session lost rows to /undo, so the read that lands next for it is its whole history now.
 // `pressed` (#5826): the person asked for it, so a failure is said at once.
 // `stale`: a cut was asked after this read began, so its answer was dropped and a read asked since draws the page.
 const readNewest=async({cut,pressed,numbered}:Asked):Promise<Refreshed|'stale'>=>{
  const order=cut?store.cut():store.read(); numbered?.(order);
  const held=rememberedPage(storage);
  if(held) store.seed(held);
  readUsage(); besides?.();
  const landed=store.newest(order,await read(company,conversation,0),pressed);
  if(landed.reconcile&&!askAgain.current) {
   askAgain.current=true;
   const again=async(wait:number):Promise<void>=>{
    if(askAgainDone.current) return;
    if(await refreshRef.current()!=='again'||askAgainDone.current) { askAgain.current=false; return; }
    askAgainTimer.current=setTimeout(()=>void again(Math.min(wait*2,15000)),wait);
   };
   askAgainTimer.current=setTimeout(()=>void again(1000),0);
  }
  return landed.outcome;
 };
 const refresh=async(how:Asked={}):Promise<Refreshed>=>{
  newestReads.current+=1; setBegan(true); setAsking(count=>count+1);
  let outcome:Refreshed|'stale';
  try { outcome=await readNewest(how); } finally { newestReads.current-=1; setAsking(count=>count-1); }
  if(outcome==='stale') return 'again';
  if(outcome==='read') setAnswered(true);
  // A read that failed while another is still out (a tab's refresh beside the cut's own read) leaves the older page
  // waiting for that one; the last one out answers it either way.
  if(outcome==='again'&&store.owed()&&newestReads.current>0) return outcome;
  const waiting=landings.current; landings.current=[];
  for(const land of waiting) land(outcome);
  return outcome;
 };
 useEffect(()=>{ refreshRef.current=refresh; });
 // The read a Turn's end waits on before its live turn goes (#2857): its own, or the first read asked after it that lands
 // with the session (the store's `onDrawn`, `drawnSince`), whichever comes first, so a slow answer to its own read never keeps the live
 // turn beside the reply a later read already drew.
 const endRead=()=>new Promise<Refreshed>(resolve=>{
  let order=0; let done=false;
  const finish=(outcome:Refreshed)=>{ if(done) return; done=true; unsubscribe(); resolve(outcome); };
  const unsubscribe=store.onDrawn(()=>{ if(order&&store.drawnSince(order)) finish('read'); });
  void refresh({numbered:asked=>{ order=asked; }}).then(finish,()=>finish('again'));
 });
 // Asks for the newest page, and again while it may answer later (the Engine slow, or an older page being read as a person came back,
 // #2208), until a read lands (#5826): a missed read is said nowhere at first, so it is never left at that. One such chain runs at a
 // time: a later one takes the earlier one's place. Answers how its first read went. A Turn's end asks for itself (`endRead`).
 const chain=useRef<{at:number,left?:boolean,timer?:ReturnType<typeof setTimeout>}>({at:0});
 const readUntilLanded=async(how?:Asked)=>{
  const held=chain.current, mine=++held.at; clearTimeout(held.timer); held.timer=undefined;
  const on=(outcome:Refreshed,wait:number)=>{ if(outcome==='again'&&mine===held.at&&!held.left) held.timer=setTimeout(()=>{ held.timer=undefined; void refreshRef.current().then(next=>on(next,Math.min(wait*2,15000))); },wait); };
  const first=await refreshRef.current(how); on(first,1000);
  return first;
 };
 // The last good read this browser kept shows at once, then a read asks the Engine again (and a tab that comes back asks once more).
 useEffect(()=>{
  // Another Conversation owes no cut, and a read asked for the one before is not drawn here.
  store.leave();
  lastAsk.current=Date.now();
  const asked=chain.current; asked.left=false;
  void readUntilLanded();
  // A tab that comes back asks once, whichever of the two events arrives first (they fire together).
  const shown=()=>{
   if(document.visibilityState!=='visible') return;
   const now=Date.now(); if(now-lastAsk.current<1000) return;
   lastAsk.current=now; void readUntilLanded();
  };
  window.addEventListener('focus',shown);
  // A read that waits to be asked again is asked as soon as the install answers (lib/install-reach.ts).
  const off=onReach(()=>{ if(asked.timer===undefined) return; lastAsk.current=Date.now(); void readUntilLanded(); });
  document.addEventListener('visibilitychange',shown);
  // A read this mount left out is dropped when it goes (#1914): a later mount's cut may have forgotten the kept page,
  // and a read asked before it must not write it back.
  return ()=>{ asked.at++; asked.left=true; clearTimeout(asked.timer); store.leave(); off(); window.removeEventListener('focus',shown); document.removeEventListener('visibilitychange',shown); };
 },[company,conversation,store]);
 const more=async()=>{
  if(!store.olderBegin()) return false;
  try {
   // While a cut is owed (#1930), what is drawn and its cursor are from before it: an older page read from that cursor
   // would count rows the cut took and skip the ones before the cut's page. The read waits for the cut's own read to
   // land and reads from its page's cursor. A cut whose read already failed is read again by the scroll itself, so it
   // never waits on nothing; a read that fails again ends this scroll, and the next one asks again.
   while(store.owed()) {
    const landed=new Promise<Refreshed>(land=>landings.current.push(land));
    if(!newestReads.current) void refresh();
    if(await landed!=='read') return false;
   }
   // A page can hold only tool calls, tool results or hidden messages: read on until a page has something to draw, or
   // the history ends, so the messages before it are never lost. Twenty pages at a time; a later scroll goes on.
   for(let step=0;step<20;step++) {
    const offset=store.cursor();
    if(offset===null) return false;
    const landed=store.olderLanded(store.read(),await read(company,conversation,offset));
    if(landed==='drew') return true;
    if(landed!=='more') return false;
   }
   return false;
  } finally { store.olderEnd(); }
 };
 return {page:view.page,busy:!began||asking>0||view.older,answered,mode:view.mode,unreadAgain:view.unreadAgain,needsNewer:view.needsNewer,failed:view.failed,older:view.older,moreFailed:view.moreFailed,more,usage,refresh:()=>readUntilLanded(),tryAgain:()=>readUntilLanded({pressed:true}),endRead,cut:()=>readUntilLanded({cut:true}),hasMore:view.hasMore};
}

// A Team chat whose first read failed (#4157) is read again on its own, a second after, then less often, up to every ten seconds,
// until a read lands or one answers it never will (`stop`: signed out, no longer allowed, gone).
export function useReadAgain(refresh:()=>Promise<Refreshed>,on:boolean) {
 const refreshRef=useRef(refresh);
 useEffect(()=>{ refreshRef.current=refresh; });
 useEffect(()=>{
  if(!on) return;
  let done=false; let timer:ReturnType<typeof setTimeout>|undefined;
  const after=(wait:number)=>{ timer=setTimeout(()=>{ void refreshRef.current().then(outcome=>{ if(!done&&outcome==='again') after(Math.min(wait*2,10000)); }); },wait); };
  after(1000);
  return ()=>{ done=true; clearTimeout(timer); };
 },[on]);
}
// A message the Engine queued behind a Turn this page does not follow (#2882): the gateway's own, as a Kanban wake is, which
// this socket is not told of. The session is read once as that begins, so the Engine's notice that started the Turn is drawn
// over it and the Agent working under that notice has its cause on the screen.
export function useReadOnce(refresh:()=>Promise<Refreshed>,on:boolean) {
 const refreshRef=useRef(refresh);
 useEffect(()=>{ refreshRef.current=refresh; });
 useEffect(()=>{ if(on) void refreshRef.current(); },[on]);
}
