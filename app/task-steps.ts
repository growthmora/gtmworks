'use client';
import { useCallback, useEffect, useRef } from 'react';
import { linkOpenedHere } from '@/lib/opens-here';
import { onPageAsked } from '@/lib/page-asked';

// A Task opened over a page (#835), the Kanban board or Inbox, and the browser's history. Each Task opened from the page is
// one step of it, so Back closes it; closing goes back over every step the window took (a Task it waits for, opened from
// it), to the page as it was. A Task a link opened on load has no step to go back over: closing it puts the page's own
// address in its place. A history entry carries no state of its own: Next.js's router takes one with its own state for its
// own navigation and would not follow the address.
//
// The step back is on its way for a moment after the window is gone, and the page answers meanwhile (#5278). A step added
// then would be gone back over with the rest, so the Task pressed is opened once the page has none. So is a page a link asks for:
// the router drops one that is being opened as a step of the history lands (#5885), so the link's press itself waits,
// and what is asked for with no link (lib/page-asked.ts, #5918).
// How long the browser is given to say it came: long enough for a slow phone, as a press let go before then is lost with the page it asks for.
const arrives=2000;
const names=()=>new URLSearchParams(location.search).has('card');

/** `open` is the Task the address names, `base` the page's own address; `place` is what a step belongs to (the board). */
export function useTaskSteps(open:string|null,base:string,place='') {
 const steps=useRef(0); const pressed=useRef<(()=>void)|null>(null);
 // Set while a closing is on its way: the address it goes to, and what ends the wait if the browser never says it came.
 const going=useRef<{to:string,timer:number,deaf:()=>void}|null>(null);
 const show=useCallback((href:string)=>{
  const open=()=>{ history.pushState(null,'',href); steps.current+=1; };
  if(going.current) pressed.current=open; else open();
 },[]);
 // Listened for on the document: the leaving window hears a press first, on the browser's window, and closes for it (app/card-window.tsx).
 const hold=useCallback((event:MouseEvent)=>{
  const link=linkOpenedHere(event), on=event.target as Element; if(!link) return;
  event.preventDefault(); event.stopPropagation();
  // Pressed again as it was; a link that went with the window is opened by its address.
  pressed.current=()=>{ if(link.isConnected) (on.isConnected?on:link).dispatchEvent(new MouseEvent('click',event)); else location.assign(link.href); };
 },[]);
 // Ends the wait and answers the press it held.
 const endWait=useCallback(()=>{
  if(going.current) { clearTimeout(going.current.timer); going.current.deaf(); }
  document.removeEventListener('click',hold,true); going.current=null;
  const next=pressed.current; pressed.current=null; return next;
 },[hold]);
 const arrived=useCallback(()=>{ if(going.current) endWait()?.(); },[endWait]);
 useEffect(()=>{
  const moved=()=>{
   // Under the steps there may still be the Task a link opened on load.
   if(going.current) { if(names()) history.replaceState(null,'',going.current.to); return; }
   steps.current=names()?Math.max(0,steps.current-1):0;
  };
  window.addEventListener('popstate',moved);
  return ()=>{ window.removeEventListener('popstate',moved); endWait(); };
 },[endWait]);
 // With no Task open, or on another board, there is no step to go back over.
 useEffect(()=>{ if(open) return; steps.current=0; arrived(); },[open,arrived]);
 useEffect(()=>{ steps.current=0; },[place]);
 const back=()=>{
  if(going.current) { clearTimeout(going.current.timer); going.current.deaf(); }
  going.current={to:base,timer:window.setTimeout(arrived,arrives),deaf:onPageAsked(document,open=>{ pressed.current=open; return true; })};
  document.addEventListener('click',hold,true);
  if(steps.current>0) { history.go(-steps.current); steps.current=0; } else history.replaceState(null,'',base);
 };
 return {show,back};
}
