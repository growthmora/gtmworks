'use client';
import { useCallback, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

// The phone's Back closes the shell's open overlay and stays on the page (#3984, ADR 0075). Opening one adds a history
// entry of the same address, marked as the overlay's; Back off that entry closes it. Closed by its own control, Escape
// or its scrim, the overlay takes its entry back (history.back()), so the next Back leaves the page as before. Closed for a
// new page (`leaving`: a link pressed in the drawer, "N", the dock's Open as a full chat), the entry stays under that page,
// marked, and Back skips it when it lands there. Next.js keeps its own state on the entry: the mark is added beside it.
const mark='gwOverlay';
const marked=()=>!!(history.state as Record<string,unknown>|null)?.[mark];

// `open`: an overlay is open; `narrow`: the screen is a phone's, where an overlay covers the page and takes an entry.
// A window widened past a phone's keeps the entry it took, and its Back still closes the overlay: only a close gives an
// entry back, never a resize (a back() then would undo the person's next page). `close` closes the overlay (stable across
// renders). The answer, `leave`, is called as it closes for a new page.
export function useOverlayBack(open:boolean,narrow:boolean,close:()=>void) {
 const pushed=useRef(false); const leaving=useRef(false); const pathname=usePathname();
 useEffect(()=>{
  if(open) {
   // Screen notes stay open as the person goes on to another page (#4399): that page's entry is new and takes a mark too.
   if(narrow&&(!pushed.current||!marked())) { history.pushState({...(history.state as object|null),[mark]:true},''); pushed.current=true; }
   return;
  }
  if(!pushed.current) return;
  pushed.current=false;
  const away=leaving.current; leaving.current=false;
  if(!away&&marked()) history.back();
 },[open,narrow,pathname]);
 useEffect(()=>{
  const back=()=>{
   if(pushed.current&&!marked()) { pushed.current=false; close(); return; }
   // An overlay's entry left under a page the person went on to: Back passes over it.
   if(!pushed.current&&marked()) history.back();
  };
  window.addEventListener('popstate',back);
  return ()=>window.removeEventListener('popstate',back);
 },[close]);
 return useCallback(()=>{ leaving.current=pushed.current; },[]);
}
