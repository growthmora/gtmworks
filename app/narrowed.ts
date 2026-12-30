'use client';
import { useState } from 'react';
import { keepNarrowed, narrowedBy } from '@/addons/plan-board/public/board-place.mjs';
import { useHydrated } from '@/lib/hydrated';
import { newId } from '@/lib/new-id';
import { readerNow } from './settings-part-read';

// What a person narrowed a list by, its search words and filters, is there again when they come back to it (#5420), as a
// browser brings back the words of a page's form. A board opens as it was narrowed in this browser tab however it is come to,
// as it does at its place (app/board-place.ts). The list of a page is brought back by Back, Forward and a reload, and is whole
// when a link opens it: it is the list of its entry in the browser's history, whose id stands in the entry's own state. It
// is kept for the person who wrote it, in the tab's own session storage, and nothing is sent.
const mark='gwList';
const entryId=():string|null=>{ const id=(window.history.state as Record<string,unknown>|null)?.[mark]; return typeof id==='string'?id:null; };
/** The state of an address a page writes in place of, or over, its list's own: the list stays the same one. */
export const sameList=()=>{ const id=entryId(); return id?{[mark]:id}:null; };
function entryIdMade() {
 const id=entryId()??newId();
 if(entryId()!==id) window.history.replaceState({...(window.history.state as object|null),[mark]:id},'');
 return id;
}

/** The list of the page shown, by its `name` there: what it was narrowed by, `null` when nothing is kept. */
export const pageNarrowed=(name:string):unknown=>{ const id=typeof window==='undefined'?null:entryId(); return id?narrowedBy(`${readerNow()}:${id}:${name}`):null; };
export const keepPageNarrowed=(name:string,by:unknown)=>{ if(by!=null||entryId()) keepNarrowed(`${readerNow()}:${entryIdMade()}:${name}`,by); };

const boardList=(company:string,board:string)=>`${readerNow()}:kanban:${company}:${board}`;
type How<T>={
 /** What the list shows before it is narrowed. */
 whole:T,
 /** What is kept, as the list can use it: storage is the browser's to change. */
 read:(kept:object)=>T,
 /** The Kanban board the list is; without it, the list is the page's own. */
 board?:{company:string,slug:string}};

/** What a list is narrowed by, as `useState` holds it, and there again as above. */
export function useNarrowed<T extends object>(name:string,{whole,read,board}:How<T>):[T,(next:T)=>void] {
 const place=board?`${board.company}:${board.slug}`:name;
 const before=():T|null=>{
  if(typeof window==='undefined') return null;
  const kept=board?narrowedBy(boardList(board.company,board.slug)):pageNarrowed(name);
  return kept&&typeof kept==='object'?read(kept):null;
 };
 // The page's first draw agrees with the server's, which knows of none.
 const hydrated=useHydrated();
 const [held,setHeld]=useState<{place:string,by:T|null}>(()=>({place,by:before()}));
 let now=held; if(held.place!==place) { now={place,by:before()}; setHeld(now); }
 const narrow=(next:T)=>{
  setHeld({place,by:next});
  const by=JSON.stringify(next)===JSON.stringify(whole)?null:next;
  if(board) keepNarrowed(boardList(board.company,board.slug),by); else keepPageNarrowed(name,by);
 };
 return [hydrated&&now.by?now.by:whole,narrow];
}
