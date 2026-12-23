'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Period } from '@/lib/numbers.mjs';

/** One of Numbers' own routes' answer, or null when it gave none. */
export const ask=async<T,>(url:string,init?:RequestInit):Promise<T|null>=>{
 try { const answer=await fetch(url,{cache:'no-store',...init}); const body=await answer.json(); return answer.ok&&typeof body?.state==='string'?body as T:null; } catch { return null; }
};
export type AppRead<T>={read:T|{state:'unread'}|null,reading:boolean,again:(fresh:boolean)=>void};

/** One App's figures (#4198, #4199), read by the browser from the Company's Engine once the page is drawn (ADR 0030); null
 * until the first answer. Each App is read apart, so one that fails or is slow holds back none of the other's. `again(true)`
 * asks the App for a fresh reading, `again(false)` only for what was not read. `more` is the rest of the address. With
 * `after`, nothing is asked while it is null, and it is asked again each time it changes. */
export function useAppRead<T extends {state:string}>(path:string,company:string,period:Period,more='',after?:string|null):AppRead<T> {
 const [read,setRead]=useState<T|{state:'unread'}|null>(null); const [reading,setReading]=useState(true); const latest=useRef(0);
 const load=useCallback((fresh:boolean)=>{
  const own=++latest.current;
  return ask<T>(`${path}?company=${encodeURIComponent(company)}&period=${period}${more}${fresh?'&fresh=1':''}`)
   .then(answer=>{ if(own===latest.current) { setRead(answer??{state:'unread'}); setReading(false); } });
 },[path,company,period,more]);
 useEffect(()=>{ if(after===null) return; void load(false); const kept=latest; return ()=>{ kept.current++; }; },[load,after]);
 const again=useCallback((fresh:boolean)=>{ setReading(true); void load(fresh); },[load]);
 return {read,reading,again};
}
