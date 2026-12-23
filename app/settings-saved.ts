'use client';
import { useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { toast } from './toast';

// A setting the person saved, shown at once and held on the page (#661). The click marks the choice and the row says
// "Saving" while the Engine writes and reads it back; nothing waits for the server first. The page is not read again:
// the confirmed value is held here, under its key, as the newest truth until a read of the page made after the save
// arrives (a section the router kept from before the save still shows the saved value). A save that fails or does not
// match goes back to the value held before it and says why.

type Held={value:unknown,at:number};
// Every hold makes a new map, so the map is its own snapshot: a control that reads many keys at once (useSavedEach) takes
// the map from the store and draws from it, and the React Compiler (#2751) sees a new one as a new input.
const none:ReadonlyMap<string,Held>=new Map();
let held=none;
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };

/** Forgets every held save, as a test that draws the components again from their server reads starts fresh. */
export function forgetSaved() {
 held=none; listeners.forEach(listener=>listener());
}

/** Holds a confirmed value, `at` being the server's time the save finished (the route's `savedAt`). */
export function holdSaved(key:string,value:unknown,at:number) {
 const was=held.get(key);
 if(was&&was.at>at) return;
 held=new Map(held).set(key,{value,at});
 listeners.forEach(listener=>listener());
}

// The server's value, unless a save confirmed after the page was read (`readAt`) holds another.
const shownOf=<T,>(entry:Held|undefined,server:T,readAt:number):T=>entry&&entry.at>readAt?entry.value as T:server;
/** The value the page shows: the server's, unless a save confirmed after that page was read (`readAt`) holds another. */
export function useSaved<T>(key:string,server:T,readAt:number):T {
 return shownOf(useSyncExternalStore(subscribe,()=>held.get(key),()=>undefined),server,readAt);
}

/** useSaved for a list read together: each entry's server value, unless a save confirmed after `readAt` holds another. */
export function useSavedEach<T>(entries:{key:string,server:T}[],readAt:number):T[] {
 const holds=useSyncExternalStore(subscribe,()=>held,()=>none);
 return entries.map(({key,server})=>shownOf(holds.get(key),server,readAt));
}

export type Answer={ok:boolean,error:string,data:Record<string,unknown>|null};
export async function send(path:string,body:object):Promise<Answer> {
 try {
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const answer=await response.json().catch(()=>null);
  return {ok:response.ok,error:response.ok?'':String((answer as {error?:unknown}|null)?.error||''),data:answer&&typeof answer==='object'?answer as Record<string,unknown>:null};
 } catch { return {ok:false,error:'',data:null}; }
}
/** When the server finished a save, from its answer. */
export const savedAt=(answer:Answer)=>{ const at=Number(answer.data?.savedAt); return Number.isFinite(at)?at:Date.now(); };

/** A save's line on the page: the words for what it did. A save whose Company log row is missing is said by `useSave`,
 * with a retry, so its success line never covers that warning (#1545). */
export function savedToast(t:(key:string,...values:string[])=>string,answer:Answer,text:string) {
 if(answer.data?.logged===false) return;
 toast(text);
}

/**
 * One saved value: `value` is what the control shows (the choice being saved while `saving`), `error` the route's code
 * of the last save that failed. A second choice made while one is saving is marked at once and sent once the first has
 * answered, so the Engine ends on the last choice; only the newest one's answer clears the "Saving" state or shows an
 * error, and the answer says whether it is that newest one (`newest`). A save the Engine kept whose Company log row the
 * database did not take says so whatever its turn — an older one was overtaken but its row is still missing — and the
 * newest one offers the same value again, which completes the row without changing it (#1545).
 */
export function useSave<T>(key:string,server:T,readAt:number) {
 const {t}=useI18n();
 const confirmed=useSaved(key,server,readAt);
 const [pending,setPending]=useState<{value:T}|null>(null);
 const [error,setError]=useState('');
 const latest=useRef(0);
 const before=useRef<Promise<unknown>>(Promise.resolve());
 const save=async(value:T,request:()=>Promise<Answer>,confirmedOf:(answer:Answer)=>T=()=>value):Promise<Answer&{newest:boolean}>=>{
  const turn=++latest.current;
  setPending({value}); setError('');
  const sent=before.current.then(request);
  before.current=sent.catch(()=>null);
  const answer=await sent;
  if(answer.ok) holdSaved(key,confirmedOf(answer),savedAt(answer));
  const newest=turn===latest.current;
  if(answer.ok&&answer.data?.logged===false) {
   // The same value again changes nothing in the Engine and completes the row; its success is said once it is in, and a
   // retry whose row still failed leaves its own warning up.
   const retry=newest?{label:t('tryAgain'),run:()=>{ void save(value,request,confirmedOf).then(again=>{ if(again.ok&&again.data?.logged!==false) toast(t('changeSaved')); }); }}:undefined;
   toast(t('settingNotLogged'),{icon:'shield',...(retry?{action:retry}:{})});
  }
  if(newest) {
   setPending(null);
   if(!answer.ok) setError(answer.error||'settingFailed');
  }
  return {...answer,newest};
 };
 return {value:pending?pending.value:confirmed,saving:pending!==null,error,save};
}
