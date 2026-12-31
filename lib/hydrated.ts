'use client';
import { createContext, createElement, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';

// Whether the page has hydrated (#2992, was #2935): false on the server and while React hydrates what the server drew,
// so the browser's first draw matches the server's HTML; true once hydrated, and from the first draw for a part first
// drawn in the browser (a client navigation). A form drawn on the server stays read-only or disabled until then, since a
// press or a keystroke before its handlers arrive is lost or sent by the browser itself.
//
// The subscribe of a store whose value never changes once read: one that only the browser knows (the reader's time zone,
// whether it is a Mac) uses it with its own snapshots, the server's snapshot drawn until hydrated.
export const noChange=()=>()=>{};
const inBrowser=()=>true, onServer=()=>false;
export const useHydrated=()=>useSyncExternalStore(noChange,inBrowser,onServer);

// The server's clock as it drew the page. What a page says relative to now ("Today", "1 min", a year left unsaid) is read
// from it on the server and while the browser hydrates, so the two draws agree with midnight between them (React #418), and
// from the browser's own clock from then on. The root layout gives it, and it never changes for a page once given.
const DrawnAt=createContext<number|null>(null);
export function ServerNow({at,children}:{at:number,children?:ReactNode}) {
 const [first]=useState(at);
 return createElement(DrawnAt.Provider,{value:first},children);
}
export const useServerNow=()=>useContext(DrawnAt);
// The time to draw by: the server's until hydrated, then the one at which the browser first drew this part.
export function useDrawnNow():number {
 const server=useServerNow(); const hydrated=useHydrated(); const [own]=useState(()=>Date.now());
 return hydrated||server===null?own:server;
}

// A store for a read that lands after the page is drawn (#3966, #2564, #3535): a provider above a page hands down the
// store, whose get/set/subscribe never change, and each reader subscribes to it with `useSyncExternalStore`. A context
// value that changed with the read would reach every Suspense boundary under the provider whose content is still
// streaming in or waiting for React's reveal, and draw it again in the browser beside the server's copy.
export function readStore<T>(initial:T) {
 let current=initial; const listeners=new Set<()=>void>();
 return {get:()=>current,
  set:(next:T)=>{ if(Object.is(next,current)) return; current=next; listeners.forEach(listener=>listener()); },
  subscribe:(listener:()=>void)=>{ listeners.add(listener); return ()=>{ listeners.delete(listener); }; }};
}
