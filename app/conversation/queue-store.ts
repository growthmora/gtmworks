'use client';
import type { BoardCarried } from '@/lib/carried-boards.mjs';
import { useCallback, useSyncExternalStore } from 'react';
import { entryKey, queuedElsewhere } from './queued-elsewhere';

// The queue above the box (#1500; spec #1460 A98-A107; design-reference-conversation: 3-steer-queue-shelf, "Queue"): the
// messages a person sends while a Turn runs, each waiting its own Turn in the order sent. The pinned Engine's socket
// queues a message too (prompt.submit `queued`), but there two text messages merge into one Turn, Stop throws the queue
// away, and no method lists, edits, removes or reorders one (tui_gateway/session_auto_continue.py). So, as Hermes Desktop
// keeps its queue on this same socket (apps/desktop/src/store/composer-queue.ts, a renderer's `localStorage`), the
// person's own browser keeps it, beside their unsent draft (lib/unsent-draft.ts), and hands each message to the Engine as
// its own Turn once the one before it has ended. Nothing of it reaches a table, a column or gtmworks's server (ADR 0033).
//  - One entry in local storage for the whole browser, so a second tab and a reload read the same queue. It names the
//    person it is for: another person signing in on the same browser finds none of it.
//  - `paused`: Stop was pressed while messages waited; none of them starts on its own until Resume or Send next.
//  - `fresh`: written, or sent next, after that Stop. The Stop held back what waited then, not what its person says since:
//    a fresh message goes in its turn, the others stay paused, and the next Stop holds it back with them.
//  - `next`: the message Send next put first in line, marked "Next" until it is sent.
//  - `key`: the send key the message goes with once handed to the Engine, the one the box chose for it (#3696: a message
//    sent again after its answer was lost keeps its first key, so its hand-off replays the Turn it may have started); an
//    edited message gets a new one.
//  - `handing`: the message is on its way to the Engine. It stays kept, out of the panel, until the Engine took it, so a
//    reload meanwhile sends it again under the same key, which the server answers with the Turn it already started.
//  - `unsure`: its hand-off got no answer (a network that cut it off): the Engine may have taken it. It stays first, and
//    is asked again under its own key, which the server answers with the Turn it started (lib/conversation-start.mjs).
//  - `doubt`: the server does not know the key (the first asking never arrived, or is still on its way, or the server
//    restarted or let the key go after ten minutes): the message may be the Engine's or may not, and the same words in
//    the Engine's session may be another device's. It is neither sent nor dropped, but kept, marked "Maybe sent", for its person to send again or
//    delete, and the messages after it go on. It takes a new send key, so sent again it is a new message to the server;
//    edited or sent next, it is theirs again.
// Every read and write is tried and let go: with storage blocked the queue lives in this tab's memory only.
//  - `carries` (#5173): the board the box showed as seen when the message was sent, whichever is beside the chat as it goes; the
//    server reads it again then, and one it may no longer name is let go of (`uncarried`), the queue paused with why.
//  - `pressed` (#4565): the page whose button the person pressed, whose words these are. Edited, the words are their own.
//  - `cut` (#5796): sent while the page was cut off from the install, in the Company named. It goes once the install answers again,
//    whether its chat is open by then or not (queue-away.tsx).
export type Queued={id:string,key:string,text:string,at:string,pressed?:string,carries?:readonly BoardCarried[],cut?:string,handing?:true,unsure?:true,doubt?:true,fresh?:true};
// Where a deleted message stood, by the messages either side of it, so Undo puts it back among those still waiting.
export type Place={after:string|null,before:string|null};
// A message with files or links that waits in the Engine's queue, not this one (ADR 0049 item 3), kept by the browser that
// sent it until it is known to have run (./waiting-kept.ts): its words, the names of its files (not their bytes), its
// links and linked Conversations. `run`: the Turn it waits to be. `before`: the drawn ids of the person's messages the chat
// held as it was sent, and of those since taken as another kept message's, none of which can be it.
export type Waiting={key:string,run:string,text:string,at:string,before:number[],files:string[],links:string[],chats:string[],pressed?:string,carries?:readonly BoardCarried[]};
export type Queue={entries:Queued[],paused:boolean,next?:string,waiting?:Waiting[]};
type Entry={person:string,queues:Record<string,Queue>};

// The message the queue hands on next: the first one not kept in doubt, and in a paused queue the first written since.
export const nextUp=(queue:Queue)=>queue.entries.find(each=>!each.doubt&&(!queue.paused||each.fresh));
const empty:Queue={entries:[],paused:false};
const listeners=new Set<()=>void>();
// This tab's own copy, read in place of local storage only while storage refuses a write or a read.
let memory:Entry|null=null; let stored=true;

const isQueued=(value:unknown):value is Queued=>!!value&&typeof value==='object'&&['id','key','text','at'].every(field=>typeof (value as Record<string,unknown>)[field]==='string');
function readEntry():Entry|null {
 if(!stored) return memory;
 try {
  const raw=localStorage.getItem(entryKey);
  if(raw===null) return null;
  const parsed=JSON.parse(raw) as Entry;
  return parsed&&typeof parsed.person==='string'&&parsed.queues&&typeof parsed.queues==='object'?parsed:null;
 } catch { return memory; }
}
function writeEntry(entry:Entry) {
 memory=entry;
 try { localStorage.setItem(entryKey,JSON.stringify(entry)); stored=true; } catch { stored=false; }
 listeners.forEach(listener=>listener());
}
function queueIn(entry:Entry|null,person:string,conversation:string):Queue {
 if(!entry||entry.person!==person) return empty;
 const kept=entry.queues[conversation];
 if(!kept||!Array.isArray(kept.entries)) return empty;
 const entries=kept.entries.filter(isQueued);
 const waiting=Array.isArray(kept.waiting)?kept.waiting.filter(each=>typeof each?.key==='string'&&typeof each.text==='string'&&Array.isArray(each.files)&&Array.isArray(each.before)):[];
 return {entries,paused:kept.paused===true&&entries.some(each=>!each.fresh),...(typeof kept.next==='string'&&entries.some(each=>each.id===kept.next)?{next:kept.next}:{}),...(waiting.length?{waiting}:{})};
}
export function readQueue(person:string,conversation:string):Queue { return queueIn(readEntry(),person,conversation); }
// The live queue, read again just before it is changed: another tab may have written since this one last drew it.
// Another person's entry is let go before this person's first write.
export function changeQueue(person:string,conversation:string,change:(queue:Queue)=>Queue):Queue {
 const entry=readEntry();
 const own:Entry=entry?.person===person?entry:{person,queues:{}};
 const next=change(queueIn(own,person,conversation));
 const queues={...own.queues};
 if(next.entries.length||next.waiting?.length) queues[conversation]={entries:next.entries,paused:next.paused,...(next.next?{next:next.next}:{}),...(next.waiting?.length?{waiting:next.waiting}:{})}; else delete queues[conversation];
 writeEntry({person,queues});
 return next;
}
/** Whether the queue this browser keeps is this person's still: another who signed in since has begun their own. */
export const ownsQueue=(person:string)=>readEntry()?.person===person;
function subscribe(listener:()=>void) {
 listeners.add(listener);
 const off=queuedElsewhere(listener);
 return ()=>{ listeners.delete(listener); off(); };
}
// What a message keeps whatever becomes of its words or its key.
const alongOf=(entry:Queued)=>({...(entry.cut?{cut:entry.cut}:{}),...(entry.carries?{carries:entry.carries}:{}),...(entry.fresh?{fresh:entry.fresh}:{})});
const unfresh=(queue:Queue):Queue=>({...queue,entries:queue.entries.map(each=>{ if(!each.fresh) return each; const {fresh:_,...rest}=each; void _; return rest; })});
// The acts on one Conversation's queue.
export const queueActs={
 // `key`: the send key the box chose for the message (#3696), so one sent again after its answer was lost (it may have
 // started its Turn) is handed over under its first key, which the server answers with that Turn; else the id.
 add:(queue:Queue,text:string,id=crypto.randomUUID(),key=id,pressed?:string,carries:readonly BoardCarried[]=[],cut?:string):Queue=>({...queue,entries:[...queue.entries,{id,key,text,at:new Date().toISOString(),...(cut?{cut}:{}),...(pressed?{pressed}:{}),...(carries.length?{carries}:{}),...(queue.paused?{fresh:true as const}:{})}]}),
 remove:(queue:Queue,id:string):Queue=>({...queue,entries:queue.entries.filter(each=>each.id!==id),...(queue.next===id?{next:undefined}:{})}),
 // A message deleted and brought back by Undo takes its place again among the messages still waiting: after the one before
 // it, or else before the one after it, or else first, as those before it have gone. It is Next again if it was, and a
 // queue that was paused is paused again.
 restore:(queue:Queue,entry:Queued,place:Place,{next=false,paused=false}:{next?:boolean,paused?:boolean}={}):Queue=>{
  if(queue.entries.some(each=>each.id===entry.id)) return queue;
  const after=place.after?queue.entries.findIndex(each=>each.id===place.after):-1;
  const before=place.before?queue.entries.findIndex(each=>each.id===place.before):-1;
  const at=after>=0?after+1:before>=0?before:0;
  return {...queue,entries:[...queue.entries.slice(0,at),entry,...queue.entries.slice(at)],paused:queue.paused||paused,...(next?{next:entry.id}:{})};
 },
 placeOf:(queue:Queue,id:string):Place=>{ const at=queue.entries.findIndex(each=>each.id===id); return {after:queue.entries[at-1]?.id??null,before:queue.entries[at+1]?.id??null}; },
 handing:(queue:Queue,id:string,on:boolean,{unsure=false}:{unsure?:boolean}={}):Queue=>({...queue,entries:queue.entries.map(each=>{
  if(each.id!==id) return each;
  const kept={id:each.id,key:each.key,text:each.text,at:each.at,...(each.pressed?{pressed:each.pressed}:{}),...alongOf(each)};
  return on?{...kept,handing:true as const}:{...kept,...(unsure?{unsure:true as const}:{})};
 })}),
 // Saved words go under a new send key: the Engine never took these words, and a key it may have seen stands for the old.
 edit:(queue:Queue,id:string,text:string):Queue=>({...queue,entries:queue.entries.map(each=>each.id===id?{id:each.id,key:crypto.randomUUID(),text,at:each.at,...alongOf(each)}:each)}),
 // What of it is left waits for its chat to be opened, which says what there is to say.
 uncut:(queue:Queue):Queue=>({...queue,entries:queue.entries.map(each=>{ const {cut:_,...rest}=each; void _; return rest; })}),
 uncarried:(queue:Queue,id:string):Queue=>({...queue,entries:queue.entries.map(each=>{ if(each.id!==id) return each; const {carries:_,...rest}=each; void _; return {...rest,key:crypto.randomUUID()}; })}),
 doubt:(queue:Queue,id:string):Queue=>({...queue,entries:queue.entries.map(each=>each.id===id?{id:each.id,key:crypto.randomUUID(),text:each.text,at:each.at,...(each.pressed?{pressed:each.pressed}:{}),...alongOf(each),doubt:true as const}:each)}),
 first:(queue:Queue,id:string):Queue=>{ const entry=queue.entries.find(each=>each.id===id); if(!entry) return queue; const {doubt:_,...sure}=entry; void _; return {...queue,entries:[{...sure,...(queue.paused?{fresh:true as const}:{})},...queue.entries.filter(each=>each!==entry)],next:id}; },
 // Stop also lets go of what waits in the Engine's queue.
 pause:(queue:Queue):Queue=>({...unfresh(queue),paused:queue.entries.length>0,waiting:undefined}),
 keep:(queue:Queue,waiting:Waiting):Queue=>({...queue,waiting:[...(queue.waiting??[]),waiting]}),
 // Those the chat was read to have run: they go, and the rows that were them cannot be one of the others.
 ran:(queue:Queue,keys:readonly string[],rows:readonly number[]):Queue=>({...queue,waiting:queue.waiting?.filter(each=>!keys.includes(each.key)).map(each=>({...each,before:[...new Set([...each.before,...rows])]}))}),
 // By its send key, or by the Turn it waits to be.
 unkeep:(queue:Queue,name:string):Queue=>({...queue,waiting:queue.waiting?.filter(each=>each.key!==name&&each.run!==name)}),
 resume:(queue:Queue):Queue=>({...unfresh(queue),paused:false}),
};
/** The Conversations in which this person's messages wait that were sent while the page was cut off. */
export const cutIn=(person:string):string[]=>{ const entry=readEntry(); return entry?.person===person?Object.keys(entry.queues).filter(conversation=>queueIn(entry,person,conversation).entries.some(each=>each.cut)):[]; };
// The queue as drawn, kept the same between reads that found the same words, as useSyncExternalStore asks.
const drawnQueues=new Map<string,{raw:string,queue:Queue}>();
export function useQueue(person:string|null,conversation:string):[Queue,(change:(queue:Queue)=>Queue)=>Queue] {
 const read=useCallback(()=>{
  if(!person) return empty;
  const queue=readQueue(person,conversation); const raw=JSON.stringify(queue); const place=`${person}:${conversation}`;
  const held=drawnQueues.get(place);
  if(held?.raw===raw) return held.queue;
  drawnQueues.set(place,{raw,queue});
  return queue;
 },[person,conversation]);
 const queue=useSyncExternalStore(subscribe,read,()=>empty);
 const change=useCallback((act:(queue:Queue)=>Queue)=>person?changeQueue(person,conversation,act):empty,[person,conversation]);
 return [queue,change];
}
// One tab at a time hands this Conversation's next message to the Engine: two tabs that both saw the Turn end take turns,
// and each reads the queue again inside its turn. A browser with no Web Locks hands it from each tab that saw the end.
export async function oneHand<T>(conversation:string,hand:()=>Promise<T>):Promise<T|null> {
 const locks=typeof navigator!=='undefined'?navigator.locks:undefined;
 if(!locks) return hand();
 return locks.request(`gtmworks:queued:${conversation}`,{ifAvailable:true},async lock=>lock?hand():null);
}
const openChat=(conversation:string)=>`gtmworks:queue-open:${conversation}`;
/** While a page has this Conversation open its composer hands the queue on, and no other part does. Answers how to end it. */
export function holdsQueue(conversation:string):()=>void {
 if(typeof navigator==='undefined'||!navigator.locks) return ()=>{};
 const over=new AbortController(); let goes=()=>{}; const left=new Promise<void>(resolve=>{ goes=resolve; });
 void navigator.locks.request(openChat(conversation),{mode:'shared',signal:over.signal},()=>left).catch(()=>undefined);
 return ()=>{ goes(); over.abort(); };
}
/** Hands on the queue of a Conversation no page has open; null when one has, or this browser cannot tell. */
export async function whileClosed<T>(conversation:string,hand:()=>Promise<T>):Promise<T|null> {
 if(typeof navigator==='undefined'||!navigator.locks) return null;
 return navigator.locks.request(openChat(conversation),{ifAvailable:true},async lock=>lock?oneHand(conversation,hand):null);
}
