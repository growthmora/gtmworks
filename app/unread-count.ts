'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { useTabCompany, useTopTabName } from '@/app/tab-name';

// How many of the reader's Conversations are unread (#1479, B80, G67), as the sidebar's list counts them
// (app/recent-chats.tsx ChatCounts): the open one never counts. The browser tab's title follows it.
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

// The browser tab's title, written here alone (#5418): the name of the page or of what is open on it (app/tab-name.tsx),
// then gtmworks, with the count first, "(3) Inbox · gtmworks", while something is unread (G67). For a person in more than
// one Company the Company's name stands before gtmworks (#5463), isolated, so one written in Arabic never changes places
// with a page's Arabic name. Next writes the document's title on each page move, so what it writes is written over again.
export function TabTitle() {
 const unread=useUnreadCount(), name=useTopTabName(), company=useTabCompany();
 useEffect(()=>{
  const wanted=`${unread?`(${unread}) `:''}${name?`${name} · `:''}${company?`\u2068${company}\u2069 · `:''}gtmworks`;
  const put=()=>{ if(document.title!==wanted) document.title=wanted; };
  put();
  const watch=new MutationObserver(put);
  watch.observe(document.head,{childList:true,subtree:true,characterData:true});
  return ()=>watch.disconnect();
 },[unread,name,company]);
 return null;
}
