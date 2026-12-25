'use client';
import { useEffect, useState, type ReactNode } from 'react';

/**
 * A part of a page that a press opens, a dialog mostly, whose code is fetched the first time it is drawn (#5210). It is on
 * screen as soon as its code is here; until then `meanwhile` is, or nothing.
 * `part` takes it out of its file.
 *
 * Not React's `lazy` in a Suspense boundary: React, once it has drawn a boundary's fallback, an empty one too, holds what
 * replaces it until 300 ms have passed, so the New task dialog came 360 ms after the press though its code took 20 ms.
 * `lazy` stays for what the server draws in the page (app/settings-lazy.tsx).
 */
export function later<File,Props extends object>(load:()=>Promise<File>,part:(file:File)=>(props:Props)=>ReactNode) {
 type Now={part?:(props:Props)=>ReactNode,failed?:unknown}; let here:Now={}, coming:Promise<Now>|null=null;
 return function Later({meanwhile=null,...props}:Props&{meanwhile?:ReactNode}) {
  const [now,setNow]=useState<Now>(here);
  useEffect(()=>{
   let gone=false;
   // Code that did not come is asked for again by the next press.
   coming??=load().then(file=>here={part:part(file)},failed=>{ coming=null; return {failed}; });
   void coming.then(next=>{ if(!gone) setNow(next); });
   return ()=>{ gone=true; };
  },[]);
  // The page's own error boundary says it, as it does for `lazy`.
  if(now.failed) throw now.failed;
  const Part=now.part;
  return Part?<Part {...props as unknown as Props}/>:meanwhile;
 };
}
