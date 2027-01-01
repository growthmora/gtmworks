'use client';
import { useEffect } from 'react';
import { cutOffSince, onReach } from '@/lib/install-reach';

// Whether any message sent while cut off may wait (queue-store.ts, `cut`), by the stored words alone: most pages have none, and bring no more.
const mayWait=()=>{ try { return !!localStorage.getItem('gtmworks:queued')?.includes('"cut":'); } catch { return false; } };

/** Stands in every page of a Company, and hands on what this person sent while cut off once the install answers (queue-away-hand.ts, #5796). */
export function QueueAway({person}:{person:string}) {
 useEffect(()=>{
  let over=false, end:(()=>void)|undefined;
  const start=()=>{
   if(end||cutOffSince()!==null||!mayWait()) return;
   end=()=>{}; void import('./queue-away-hand').then(({handsOn})=>{ if(!over) end=handsOn(person); },()=>{ end=undefined; });
  };
  const off=onReach(start); start();
  return ()=>{ over=true; off(); end?.(); };
 },[person]);
 return null;
}
