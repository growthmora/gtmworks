'use client';
import { useCallback, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

// The phone's Back closes the shell's open overlay and stays on the page (#3984, ADR 0075). Opening one adds a history
// entry of the same address, marked as the overlay's; Back off that entry closes it. Closed by its own control, Escape
// or its scrim, the overlay takes its entry back (history.back()), so the next Back leaves the page as before. Closed for a
// new page (`leaving`: a link pressed in the drawer, "N", the dock's Open as a full chat), the entry stays under that page,
// marked, and Back skips it when it lands there. Next.js keeps its own state on the entry: the mark is added beside it.
const mark='gwOverlay';
// How deep the page's own entry is: 0 for the page's, 1 for an overlay's, 2 for a sheet over the drawer it goes back to.
const depthNow=()=>Number((history.state as Record<string,unknown>|null)?.[mark])||0;

// `depth`: how many overlays Back closes one after the other, 0 with none open: a row's sheet (#4435) is 2, since its Back
// brings the drawer back. `narrow`: the screen is a phone's, where an overlay covers the page and takes an entry.
// A window widened past a phone's keeps the entry it took, and its Back still closes the overlay: only a close gives an
// entry back, never a resize (a back() then would undo the person's next page). `close` closes down to a depth (stable
// across renders). The answer, `leave`, is called as it closes for a new page.
export function useOverlayBack(depth:number,narrow:boolean,close:(depth:number)=>void) {
 // `held`: the entries taken. `going`: the depth a Back of our own is on its way to; closing further meanwhile moves only it,
 // and the landing goes on from there.
 const held=useRef(0); const going=useRef<number|null>(null); const leaving=useRef(false); const pathname=usePathname();
 useEffect(()=>{
  if(depth>=held.current) {
   if(!depth||!narrow) return;
   const take=(at:number)=>{ history.pushState({...(history.state as object|null),[mark]:at},''); going.current=null; };
   for(let at=held.current+1;at<=depth;at++) take(at);
   // Screen notes stay open as the person goes on to another page (#4399): that page's entry is new and takes a mark too.
   if(depthNow()<depth) take(depth);
   held.current=depth;
   return;
  }
  const given=held.current-depth; held.current=depth;
  const away=leaving.current; leaving.current=false;
  if(away||!depthNow()) return;
  const onWay=going.current!==null; going.current=depth;
  if(!onWay) history.go(-given);
 },[depth,narrow,pathname]);
 useEffect(()=>{
  const back=()=>{
   const at=depthNow();
   if(going.current!==null) { if(at<=going.current) going.current=null; else history.back(); return; }
   if(at<held.current) { held.current=at; close(at); return; }
   // An overlay's entry left under a page the person went on to: Back passes over it.
   if(at>held.current) history.back();
  };
  window.addEventListener('popstate',back);
  return ()=>window.removeEventListener('popstate',back);
 },[close]);
 return useCallback(()=>{ leaving.current=held.current>0; },[]);
}
