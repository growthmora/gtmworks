'use client';
import { useCallback, useSyncExternalStore } from 'react';

// The queue above the box (#1500; spec #1460 A98-A107; design-reference-conversation: 3-steer-queue-shelf, "Queue"): the
// messages a person sends while a Turn runs, each waiting its own Turn in the order sent. The pinned Engine's socket
// queues a message too (prompt.submit `queued`), but there two text messages merge into one Turn, Stop throws the queue
// away, and no method lists, edits, removes or reorders one (tui_gateway/session_auto_continue.py). So, as Hermes Desktop
// keeps its queue on this same socket (apps/desktop/src/store/composer-queue.ts, a renderer's `localStorage`), the
// person's own browser keeps it, beside their unsent draft (lib/unsent-draft.ts), and hands each message to the Engine as
// its own Turn once the one before it has ended. Nothing of it reaches a table, a column or gtmworks's server (ADR 0033).
//  - One entry in local storage for the whole browser, so a second tab and a reload read the same queue. It names the
//    person it is for: another person signing in on the same browser finds none of it.
//  - `paused`: Stop was pressed while messages waited; none starts on its own until Resume or Send next.
//  - `next`: the message Send next put first in line, marked "Next" until it is sent.
//  - `key`: the send key the message goes with once handed to the Engine; an edited message gets a new one.
// Every read and write is tried and let go: with storage blocked the queue lives in this tab's memory only.
export type Queued={id:string,key:string,text:string,at:string};
export type Queue={entries:Queued[],paused:boolean,next?:string};
type Entry={person:string,queues:Record<string,Queue>};

const entryKey='gtmworks:queued';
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
 return {entries,paused:kept.paused===true&&entries.length>0,...(typeof kept.next==='string'&&entries.some(each=>each.id===kept.next)?{next:kept.next}:{})};
}
export function readQueue(person:string,conversation:string):Queue { return queueIn(readEntry(),person,conversation); }
// The live queue, read again just before it is changed: another tab may have written since this one last drew it.
// Another person's entry is let go before this person's first write.
export function changeQueue(person:string,conversation:string,change:(queue:Queue)=>Queue):Queue {
 const entry=readEntry();
 const own:Entry=entry?.person===person?entry:{person,queues:{}};
 const next=change(queueIn(own,person,conversation));
 const queues={...own.queues};
 if(next.entries.length) queues[conversation]={entries:next.entries,paused:next.paused,...(next.next?{next:next.next}:{})}; else delete queues[conversation];
 writeEntry({person,queues});
 return next;
}
function subscribe(listener:()=>void) {
 listeners.add(listener);
 const stored=(event:StorageEvent)=>{ if(event.key===entryKey||event.key===null) listener(); };
 window.addEventListener('storage',stored);
 return ()=>{ listeners.delete(listener); window.removeEventListener('storage',stored); };
}
// The acts on one Conversation's queue.
export const queueActs={
 add:(queue:Queue,text:string,id=crypto.randomUUID()):Queue=>({...queue,entries:[...queue.entries,{id,key:id,text,at:new Date().toISOString()}]}),
 remove:(queue:Queue,id:string):Queue=>({...queue,entries:queue.entries.filter(each=>each.id!==id),...(queue.next===id?{next:undefined}:{})}),
 // A message deleted and brought back by Undo takes its place again, and is Next again if it was.
 restore:(queue:Queue,entry:Queued,at:number,next=false):Queue=>queue.entries.some(each=>each.id===entry.id)?queue:{...queue,entries:[...queue.entries.slice(0,at),entry,...queue.entries.slice(at)],...(next?{next:entry.id}:{})},
 // Saved words go under a new send key: the Engine never took these words, and a key it may have seen stands for the old.
 edit:(queue:Queue,id:string,text:string):Queue=>({...queue,entries:queue.entries.map(each=>each.id===id?{...each,text,key:crypto.randomUUID()}:each)}),
 first:(queue:Queue,id:string):Queue=>{ const entry=queue.entries.find(each=>each.id===id); return entry?{...queue,entries:[entry,...queue.entries.filter(each=>each!==entry)],next:id}:queue; },
 pause:(queue:Queue):Queue=>({...queue,paused:queue.entries.length>0}),
 resume:(queue:Queue):Queue=>({...queue,paused:false}),
};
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
