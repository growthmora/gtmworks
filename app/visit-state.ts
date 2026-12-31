'use client';
import { useCallback, useState, type SetStateAction } from 'react';

// State that outlives a part's remount for as long as the page does. A save in Settings draws the section again from the
// server (app/settings-redraw.ts), which keeps its parts in place (tests/drawn-without-reload.ts, #3160); a part mounted
// anew where a section is reached again, or an answer draws the tree above it anew, would lose what the person had open (a
// row, a dialog), so it is held here by `key` and the part drawn next shows it as they left it (as app/agent-grid.tsx
// keeps what the grid held).
const kept=new Map<string,unknown>();
export function useVisitState<T>(key:string,first:T):[T,(next:SetStateAction<T>)=>void] {
 // The first value is kept too: a part that only compares (the accounts last seen) never sets one before a remount.
 const [value,setValue]=useState<T>(()=>{ if(!kept.has(key)) kept.set(key,first); return kept.get(key) as T; });
 const set=useCallback((next:SetStateAction<T>)=>setValue(was=>{
  const now=typeof next==='function'?(next as (was:T)=>T)(was):next;
  kept.set(key,now);
  return now;
 }),[key]);
 return [value,set];
}
// The same memory for what nothing is drawn from as it changes: where a reader left a chat (app/conversation/left-at.ts).
export const heldFor=<T,>(key:string)=>kept.get(key) as T|undefined;
export function holdFor<T>(key:string,value:T|undefined) { if(value===undefined) kept.delete(key); else kept.set(key,value); }
/** All that is held under keys that begin with `mark`. */
export const heldUnder=(mark:string)=>[...kept].filter(([key])=>key.startsWith(mark));
// Tests draw one page after another in one window.
export function forgetVisitState() { kept.clear(); }
