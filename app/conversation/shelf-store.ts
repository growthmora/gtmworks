'use client';
import { useCallback, useSyncExternalStore } from 'react';

// What the person's browser keeps of the shelf above the box (#1508; spec #1460 A133, A138): whether they hid it, and the
// ended processes they dismissed in each Conversation. Both are the person's own reading and never reach gtmworks's
// server (ADR 0033): Hermes Desktop keeps a dismissed row in its window's memory too (store/composer-status.ts), since the
// Engine keeps an ended process a while and nothing on its socket forgets one. One entry in local storage names the
// person it is for: another person signing in on the same browser finds the shelf shown and nothing dismissed.
// Every read and write is tried and let go: with storage blocked it lives in this tab's memory only.
type Entry={person:string,hidden:boolean,dismissed:Record<string,string[]>};
const entryKey='gtmworks:shelf';
// Conversations whose dismissals are kept, the newest last; each keeps its newest dismissals only.
const keptChats=50; const keptPerChat=100;
const listeners=new Set<()=>void>();
let memory:Entry|null=null; let stored=true;

function readEntry():Entry|null {
 if(!stored) return memory;
 try {
  const raw=localStorage.getItem(entryKey);
  if(raw===null) return memory;
  const parsed=JSON.parse(raw) as Entry;
  return parsed&&typeof parsed.person==='string'&&parsed.dismissed&&typeof parsed.dismissed==='object'?parsed:null;
 } catch { return memory; }
}
function writeEntry(entry:Entry) {
 memory=entry;
 try { localStorage.setItem(entryKey,JSON.stringify(entry)); stored=true; } catch { stored=false; }
 for(const listener of listeners) listener();
}
const own=(person:string):Entry=>{ const entry=readEntry(); return entry?.person===person?entry:{person,hidden:false,dismissed:{}}; };

// Another tab's change is read as it lands.
function subscribe(listener:()=>void) {
 listeners.add(listener);
 const storage=(event:StorageEvent)=>{ if(event.key===entryKey) listener(); };
 window.addEventListener('storage',storage);
 return ()=>{ listeners.delete(listener); window.removeEventListener('storage',storage); };
}

/** The shelf as this person's browser keeps it for one Conversation: hidden or not, and the processes dismissed there. */
export function useShelfKept(person:string|null,conversation:string) {
 const snapshot=useSyncExternalStore(subscribe,()=>person?JSON.stringify([own(person).hidden,own(person).dismissed[conversation]??[]]):'[false,[]]',()=>'[false,[]]');
 const [hidden,dismissed]=JSON.parse(snapshot) as [boolean,string[]];
 const hide=useCallback((on:boolean)=>{ if(person) writeEntry({...own(person),hidden:on}); },[person]);
 const dismiss=useCallback((process:string)=>{
  if(!person) return;
  const entry=own(person);
  const {[conversation]:before=[],...rest}=entry.dismissed;
  const kept=Object.entries(rest).slice(-(keptChats-1));
  writeEntry({...entry,dismissed:{...Object.fromEntries(kept),[conversation]:[...before.filter(id=>id!==process),process].slice(-keptPerChat)}});
 },[person,conversation]);
 return {hidden,dismissed:new Set(dismissed),hide,dismiss};
}
