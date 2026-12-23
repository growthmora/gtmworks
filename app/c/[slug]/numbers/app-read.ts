'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBack } from '@/app/use-back';
import type { Period } from '@/lib/numbers.mjs';
import { browserZone } from '@/lib/time-zone.mjs';

/** One of Numbers' own routes' answer, or null when it gave none. */
export const ask=async<T,>(url:string,init?:RequestInit):Promise<T|null>=>{
 try { const answer=await fetch(url,{cache:'no-store',...init}); const body=await answer.json(); return answer.ok&&typeof body?.state==='string'?body as T:null; } catch { return null; }
};
export type AppRead<T>={read:T|{state:'unread'}|null,reading:boolean,again:(fresh:boolean)=>void};

/** One App's figures (#4198, #4199), read by the browser from the Company's Engine once the page is drawn (ADR 0030); null
 * until the first answer. Each App is read apart, so one that fails or is slow holds back none of the other's. `again(true)`
 * asks the App for a fresh reading, `again(false)` only for what was not read. The browser's time zone goes with every ask
 * (`tz`): its days are the Company's while its main Agent has none set (app_read.py `now`). `more` is the rest of the address. With
 * `after`, nothing is asked while it is null, and it is asked again each time it changes; without, it is asked again when the
 * page is come back to after as long as the Engine keeps a reading (app_read.py KEPT_FOR), and none then leaves
 * what is shown, which says when it was read. */
const keptFor=15*60000;
export function useAppRead<T extends {state:string}>(path:string,company:string,period:Period,more='',after?:string|null):AppRead<T> {
 const [read,setRead]=useState<T|{state:'unread'}|null>(null); const [reading,setReading]=useState(true); const latest=useRef(0);
 const load=useCallback((fresh:boolean,behind=false)=>{
  const own=++latest.current;
  return ask<T>(`${path}?company=${encodeURIComponent(company)}&period=${period}${more}${fresh?'&fresh=1':''}&tz=${encodeURIComponent(browserZone()??'')}`)
   .then(answer=>{ if(own===latest.current) { if(answer&&(!behind||answer.state!=='unread')) setRead(answer); else if(!behind) setRead({state:'unread'}); setReading(false); } });
 },[path,company,period,more]);
 useEffect(()=>{ if(after===null) return; void load(false); const kept=latest; return ()=>{ kept.current++; }; },[load,after]);
 useBack(()=>{ if(after===undefined) void load(false,true); },keptFor);
 const again=useCallback((fresh:boolean)=>{ setReading(true); void load(fresh); },[load]);
 return {read,reading,again};
}
