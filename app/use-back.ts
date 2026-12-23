'use client';
import { useEffect, useRef } from 'react';

/** Calls `back` when a person comes back to a page left open, at the soonest `after` milliseconds since the page was drawn or
 * since it was last called. */
export function useBack(back:()=>void,after:number) {
 const latest=useRef(back); useEffect(()=>{ latest.current=back; });
 useEffect(()=>{
  let last=Date.now();
  const look=()=>{ if(document.visibilityState==='visible'&&Date.now()-last>=after) { last=Date.now(); latest.current(); } };
  window.addEventListener('focus',look); document.addEventListener('visibilitychange',look);
  return ()=>{ window.removeEventListener('focus',look); document.removeEventListener('visibilitychange',look); };
 },[after]);
}
