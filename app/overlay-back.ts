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
 // `held`: the entries taken; `wanted`: the depth open now. `going`: the depth a Back of our own is on its way to: closing
 // further meanwhile moves only it, and the landing goes on from there; opening again waits for the landing to take its entry.
 const held=useRef(0); const wanted=useRef(0); const going=useRef<number|null>(null); const leaving=useRef(false); const pathname=usePathname();
 const take=useCallback(()=>{
  const push=(at:number)=>history.pushState({...(history.state as object|null),[mark]:at},'');
  for(let at=held.current+1;at<=wanted.current;at++) push(at);
  // Screen notes stay open as the person goes on to another page (#4399): that page's entry is new and takes a mark too.
  if(depthNow()<wanted.current) push(wanted.current);
  held.current=wanted.current;
 },[]);
 useEffect(()=>{
  if(depth>=held.current) {
   if(!depth||!narrow) return;
   wanted.current=depth;
   if(going.current===null) take();
   return;
  }
  const given=held.current-depth; held.current=depth; wanted.current=depth;
  const away=leaving.current; leaving.current=false;
  if(away||!depthNow()) return;
  const onWay=going.current!==null; going.current=depth;
  if(!onWay) history.go(-given);
 },[depth,narrow,pathname,take]);
 useEffect(()=>{
  const back=()=>{
   const at=depthNow();
   if(going.current!==null) {
    if(at>going.current) { history.back(); return; }
    going.current=null;
    if(wanted.current>held.current) take();
    return;
   }
   if(at<held.current) { held.current=at; wanted.current=at; close(at); return; }
   // An overlay's entry left under a page the person went on to: Back passes over it.
   if(at>held.current) history.back();
  };
  window.addEventListener('popstate',back);
  return ()=>window.removeEventListener('popstate',back);
 },[close,take]);
 return useCallback(()=>{ leaving.current=held.current>0; },[]);
}
