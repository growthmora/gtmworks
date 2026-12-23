'use client';
import { useEffect, useSyncExternalStore } from 'react';

// How many of the reader's Conversations are unread (#1479, B80, G67), as the sidebar's list counts them
// (app/recent-chats.tsx): the open one never counts. The page's title follows it.
let count=0;
const listeners=new Set<()=>void>();
export function publishUnread(next:number) { if(next===count) return; count=next; listeners.forEach(listener=>listener()); }
const subscribe=(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; };
const useUnreadCount=()=>useSyncExternalStore(subscribe,()=>count,()=>0);

// How many wait on the reader, and how many finished since they last read them (#4434), which the phone's menu button says
// while the list is closed: the number waiting, or a dot for what finished.
type StandingCount={waiting:number,finished:number};
const nothing:StandingCount={waiting:0,finished:0};
let standing=nothing;
export function publishStanding(waiting:number,finished:number) { if(waiting===standing.waiting&&finished===standing.finished) return; standing={waiting,finished}; listeners.forEach(listener=>listener()); }
export const useStandingCount=()=>useSyncExternalStore(subscribe,()=>standing,()=>nothing);

// The page's title carries the count first, "(3) gtmworks", while something is unread (G67). A page that sets its own
// title (Next writes it on each page move) gets the count again, and the count goes when nothing is unread.
const counted=/^\(\d+\) /;
export function UnreadTitle() {
 const unread=useUnreadCount();
 useEffect(()=>{
  const plain=()=>document.title.replace(counted,'');
  const put=()=>{ const wanted=unread?`(${unread}) ${plain()}`:plain(); if(document.title!==wanted) document.title=wanted; };
  put();
  const watch=new MutationObserver(put);
  watch.observe(document.head,{childList:true,subtree:true,characterData:true});
  return ()=>{ watch.disconnect(); document.title=plain(); };
 },[unread]);
 return null;
}
