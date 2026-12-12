'use client';
import { useSyncExternalStore } from 'react';

// What the ready-made gallery asked Lead for, by role (#2878): the Conversation and send key of each role's ask and how it
// ended, kept in this browser beyond the gallery, so closing it, reopening it or reloading the page never makes a second
// ask of the same role. The ask itself is the Engine's (a message in Lead's session); this is only the press's memory,
// a per-viewer convenience: what a browser that never pressed does not know, it does not show.
//   sending: on its way from this page now.
//   asked: the server answered that it took it.
//   maybe: it went, and no answer came (lost on the way, or the page that sent it was reloaded first).
//   refused: the server answered that nothing was sent; the same key is sent again.
type ReadyAskState='sending'|'asked'|'maybe'|'refused';
export type ReadyAsk={conversation:string,sendKey:string,state:ReadyAskState,at:number};
export type ReadyAsks=Partial<Record<string,ReadyAsk>>;

// A mark is kept a day: long enough for every way back to the gallery the same visit has, short enough that a role
// removed and wanted again is not stuck on its old Conversation.
const readyAskLife=24*60*60*1000;
const storeKey=(company:string)=>`gw-ready-asks:${company}`;
// The sends on their way from this page: a stored "sending" with none here was cut by a reload, so it may have gone.
const live=new Set<string>();
const listeners=new Set<()=>void>();
let version=0;
const cache=new Map<string,{raw:string|null,version:number,asks:ReadyAsks}>();
const empty:ReadyAsks={};

// Memory stands in when the browser keeps nothing (blocked storage): the gallery still asks once while the page is open.
const memory=new Map<string,string>();
function raw(company:string):string|null {
 try { return localStorage.getItem(storeKey(company)); } catch { return memory.get(company)??null; }
}

export function readyAsks(company:string):ReadyAsks {
 const now=raw(company);
 const known=cache.get(company);
 if(known&&known.raw===now&&known.version===version) return known.asks;
 const asks:ReadyAsks={};
 try {
  for(const [role,ask] of Object.entries(JSON.parse(now??'{}') as ReadyAsks)) {
   if(!ask||typeof ask.conversation!=='string'||typeof ask.sendKey!=='string'||typeof ask.at!=='number'||Date.now()-ask.at>readyAskLife) continue;
   asks[role]={...ask,state:ask.state==='sending'&&!live.has(liveKey(company,role))?'maybe':ask.state};
  }
 } catch { /* A mark that cannot be read is no mark. */ }
 const settled=Object.keys(asks).length?asks:empty;
 cache.set(company,{raw:now,version,asks:settled});
 return settled;
}

const liveKey=(company:string,role:string)=>`${company}:${role}`;
export const askSending=(asks:ReadyAsks)=>Object.values(asks).some(ask=>ask?.state==='sending');

export function setReadyAsk(company:string,role:string,ask:ReadyAsk) {
 if(ask.state==='sending') live.add(liveKey(company,role)); else live.delete(liveKey(company,role));
 // The other roles' marks are written back as stored, never as read here: another tab's send on its way stays "sending".
 let kept:ReadyAsks={};
 try { kept=JSON.parse(raw(company)??'{}') as ReadyAsks; } catch { /* A mark that cannot be read is no mark. */ }
 const next=JSON.stringify({...kept,[role]:ask});
 memory.set(company,next);
 try { localStorage.setItem(storeKey(company),next); } catch { /* Kept in memory alone. */ }
 version++;
 listeners.forEach(listener=>listener());
}

function subscribe(listener:()=>void) {
 listeners.add(listener);
 // Another tab's ask shows here too.
 const changed=()=>{ version++; listener(); };
 window.addEventListener('storage',changed);
 return ()=>{ listeners.delete(listener); window.removeEventListener('storage',changed); };
}

export function useReadyAsks(company:string):ReadyAsks {
 return useSyncExternalStore(subscribe,()=>readyAsks(company),()=>empty);
}
