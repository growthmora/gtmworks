'use client';
import { useSyncExternalStore } from 'react';

// What the ready-made gallery asked Lead for, by role (#2878): the Conversation and send key of each role's ask and how it
// ended, kept in this browser beyond the gallery, so closing it, reopening it or reloading the page never makes a second
// ask of the same role. The ask itself is the Engine's (a message in Lead's session); this is only the press's memory,
// a per-viewer convenience: what a browser that never pressed does not know, it does not show. The marks are the signed-in
// person's in their Company (`scope`, #2946): another Owner in the same browser has none of them, as the Conversations
// they name are not theirs.
//   sending: on its way from this page now.
//   asked: the server answered that it took it.
//   maybe: it went, and no answer could be read (lost on the way, unreadable, or the page was reloaded first).
//   refused: the server answered that nothing was sent; the same key is sent again.
type ReadyAskState='sending'|'asked'|'maybe'|'refused';
// `row` and `failedAt`: an ask asked again (#3193), the Engine's row of the person's ask that the press runs again in its
// Conversation (Regenerate), so a second press of a lost answer runs that row again with the same key, and the end of the
// failed Turn it answered, in the Engine's own time, so the press counts over that failure and no later one whatever this
// browser's clock says.
export type ReadyAsk={conversation:string,sendKey:string,state:ReadyAskState,at:number,row?:number,failedAt?:number};
export type ReadyAsks=Partial<Record<string,ReadyAsk>>;

// A mark is kept a day: long enough for every way back to the gallery the same visit has, short enough that a role
// removed and wanted again is not stuck on its old Conversation.
const readyAskLife=24*60*60*1000;
const storeKey=(scope:string)=>`gw-ready-asks:${scope}`;
// The sends on their way from this page: a stored "sending" with none here was cut by a reload, so it may have gone.
const live=new Set<string>();
const listeners=new Set<()=>void>();
let version=0;
const cache=new Map<string,{raw:string|null,version:number,until:number,asks:ReadyAsks}>();
// The page is told when its earliest mark ends (#2946), as a reload would drop it.
const expiries=new Map<string,ReturnType<typeof setTimeout>>();
const empty:ReadyAsks={};

// Memory stands in when the browser keeps nothing (blocked storage). The marks it would not take (full, #2946) are kept
// by role and read over what it holds, so the gallery still asks once while the page is open, and what another tab wrote
// meanwhile is kept too when a write is taken again (#2976).
const memory=new Map<string,string>();
const unsaved=new Map<string,ReadyAsks>();
function stored(scope:string):string|null {
 try { return localStorage.getItem(storeKey(scope)); } catch { return memory.get(scope)??null; }
}
function parsed(text:string|null):ReadyAsks {
 try { return JSON.parse(text??'{}') as ReadyAsks; } catch { return {}; }
}
function raw(scope:string):string|null {
 const kept=stored(scope); const mine=unsaved.get(scope);
 return mine?JSON.stringify({...parsed(kept),...mine}):kept;
}
function changed() { version++; listeners.forEach(listener=>listener()); }

export function readyAsks(scope:string):ReadyAsks {
 const now=raw(scope);
 const known=cache.get(scope);
 if(known&&known.raw===now&&known.version===version&&Date.now()<known.until) return known.asks;
 const asks:ReadyAsks={};
 let until=Infinity;
 try {
  for(const [role,ask] of Object.entries(JSON.parse(now??'{}') as ReadyAsks)) {
   if(!ask||typeof ask.conversation!=='string'||typeof ask.sendKey!=='string'||typeof ask.at!=='number'||Date.now()-ask.at>readyAskLife) continue;
   asks[role]={...ask,state:ask.state==='sending'&&!live.has(liveKey(scope,role))?'maybe':ask.state};
   until=Math.min(until,ask.at+readyAskLife);
  }
 } catch { /* A mark that cannot be read is no mark. */ }
 const settled=Object.keys(asks).length?asks:empty;
 cache.set(scope,{raw:now,version,until,asks:settled});
 clearTimeout(expiries.get(scope)); expiries.delete(scope);
 if(until<Infinity) expiries.set(scope,setTimeout(()=>{ expiries.delete(scope); changed(); },Math.max(0,until-Date.now())+1));
 return settled;
}

const liveKey=(scope:string,role:string)=>`${scope}\n${role}`;
export const askSending=(asks:ReadyAsks)=>Object.values(asks).some(ask=>ask?.state==='sending');

export function setReadyAsk(scope:string,role:string,ask:ReadyAsk) {
 if(ask.state==='sending') live.add(liveKey(scope,role)); else live.delete(liveKey(scope,role));
 // The other roles' marks are written back as stored, never as read here: another tab's send on its way stays "sending".
 const next=JSON.stringify({...parsed(raw(scope)),[role]:ask});
 memory.set(scope,next);
 try { localStorage.setItem(storeKey(scope),next); unsaved.delete(scope); } catch { unsaved.set(scope,{...unsaved.get(scope),[role]:ask}); }
 changed();
}

/** The role's mark let go (#3193): an ask asked again whose row the session no longer ends on is the Engine's to say. */
export function forgetReadyAsk(scope:string,role:string) {
 live.delete(liveKey(scope,role));
 const rest=parsed(raw(scope)); delete rest[role];
 const next=JSON.stringify(rest);
 memory.set(scope,next);
 const mine=unsaved.get(scope); if(mine) delete mine[role];
 try { localStorage.setItem(storeKey(scope),next); unsaved.delete(scope); } catch { /* Memory holds it. */ }
 changed();
}

function subscribe(listener:()=>void) {
 listeners.add(listener);
 // Another tab's ask shows here too.
 const stored=()=>{ version++; listener(); };
 window.addEventListener('storage',stored);
 return ()=>{ listeners.delete(listener); window.removeEventListener('storage',stored); };
}

export function useReadyAsks(scope:string):ReadyAsks {
 return useSyncExternalStore(subscribe,()=>readyAsks(scope),()=>empty);
}
