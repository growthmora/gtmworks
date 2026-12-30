'use client';
import { startTransition, Suspense, use, useEffect, useState, type ReactNode } from 'react';
import { useHydrated } from './hydrated';

/**
 * A part of a page that a press opens, a dialog mostly, whose code is fetched the first time it is drawn. It is on
 * screen as soon as its code is here; until then `meanwhile` is, or nothing.
 * `part` takes it out of its file.
 *
 * Not React's `lazy` in a Suspense boundary: React, once it has drawn a boundary's fallback, an empty one too, holds what
 * replaces it until 300 ms have passed, so the New task dialog came 360 ms after the press though its code took 20 ms.
 * What the server may draw in the page is drawn by `lazy` there and while the browser takes the page over (app/settings-lazy.tsx).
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

/**
 * A part of a page that the server finishes after the rest of it: `part` is the promise of it, `meanwhile` what stands in
 * its place. On a page the server sends whole it is a Suspense boundary, as React streams one. On a page the browser opens
 * it is drawn as it arrives, for the reason above: the figures of Numbers were here 70 ms before their placeholder and
 * drawn 250 ms after it (#5230). A part asked for again (the page drawn anew) stays until the next is here.
 */
export function Arriving({part,meanwhile}:{part:Promise<ReactNode>,meanwhile:ReactNode}) {
 const hydrated=useHydrated();
 const [opened]=useState(hydrated);
 return opened?<Opened part={part} meanwhile={meanwhile}/>:<Suspense fallback={meanwhile}><Streamed part={part}/></Suspense>;
}
const Streamed=({part}:{part:Promise<ReactNode>})=>use(part);
function Opened({part,meanwhile}:{part:Promise<ReactNode>,meanwhile:ReactNode}) {
 const [here,setHere]=useState<{drawn?:ReactNode,failed?:unknown}|null>(null);
 useEffect(()=>{
  let gone=false;
  // In a transition: what the part still waits for itself, its own code, never empties the page around it.
  const come=(next:{drawn?:ReactNode,failed?:unknown})=>{ if(!gone) startTransition(()=>setHere(next)); };
  part.then(drawn=>come({drawn}),failed=>come({failed}));
  return ()=>{ gone=true; };
 },[part]);
 if(here?.failed) throw here.failed;
 return here?here.drawn:meanwhile;
}
