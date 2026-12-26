'use client';
import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from 'react';
import { drawPlaces, isPlaced, movePlaces, placesOf, type ConversationGroup, type GroupPlace } from '@/lib/sidebar.mjs';

/**
 * The groups with their rows where the reader last saw them (#4434): while the pointer, the keyboard or an open row menu is
 * on the list its rows keep their places, so a Conversation that answers never moves the row about to be pressed; each row
 * still says how it stands now. They settle when the reader leaves. What the reader did themselves (`moves`: a pin, a snooze)
 * and a Conversation they just started (`current`) take their place at once, that one also when they left it before the list
 * was told of it (#5302), and a change to the view (`arrangement`) draws the list anew. `onList` goes on the
 * list's element. A finger is not a pointer that rests.
 */
export function usePlaces<T extends {id:string,created?:string}>(fresh:ConversationGroup<T>[],arrangement:string,{moves,menuOpen,current}:{moves:Moves,menuOpen:boolean,current?:string}) {
 const [pointer,setPointer]=useState(false); const [keys,setKeys]=useState(false); const list=useRef<HTMLDivElement>(null);
 const [held,setHeld]=useState<{arrangement:string,places:GroupPlace[],moves:number}|null>(null);
 // The Conversations opened here that the list does not hold yet: one just started takes its place once it does.
 const [unlisted,setUnlisted]=useState<string[]>([]);
 // A row that held the focus and left the page says nothing on its way out.
 useEffect(()=>{
  if(!keys) return;
  const timer=window.setTimeout(()=>{ if(!list.current?.contains(document.activeElement)) setKeys(false); });
  return ()=>window.clearTimeout(timer);
 });
 const onList={ref:list,
  onPointerEnter:(event:PointerEvent)=>{ if(event.pointerType!=='touch') setPointer(true); },onPointerLeave:()=>setPointer(false),
  onFocus:(event:FocusEvent<HTMLElement>)=>{ if(event.target.matches(':focus-visible')) setKeys(true); },
  onBlur:(event:FocusEvent<HTMLElement>)=>{ if(!event.currentTarget.contains(event.relatedTarget)) setKeys(false); }};
 const now=placesOf(fresh);
 const opened=current&&!unlisted.includes(current)?[...unlisted,current]:unlisted;
 const waiting=opened.filter(id=>!isPlaced(now,id));
 if(waiting.length!==unlisted.length||waiting.some((id,at)=>id!==unlisted[at])) setUnlisted(waiting);
 let groups=fresh;
 if(!pointer&&!keys&&!menuOpen) { if(held) setHeld(null); }
 else if(!held||held.arrangement!==arrangement) setHeld({arrangement,places:now,moves:moves.count});
 else {
  // Just started: made after every one the list held. An older one that comes back to the list waits as any other row.
  const chats=fresh.flatMap(group=>[...group.items,...(group.groups??[]).flatMap(inner=>inner.items)]);
  const newest=chats.reduce((last,chat)=>isPlaced(held.places,chat.id)&&(chat.created??'')>last?chat.created!:last,'');
  const started=(id:string)=>id===current||(chats.find(chat=>chat.id===id)?.created??'')>newest;
  const ids=[...(held.moves!==moves.count?moves.ids:[]),...opened.filter(id=>isPlaced(now,id)&&!isPlaced(held.places,id)&&started(id))];
  const places=ids.length?movePlaces(held.places,fresh,ids):held.places;
  if(ids.length||held.moves!==moves.count) setHeld({arrangement,places,moves:moves.count});
  groups=drawPlaces(places,fresh);
 }
 return {groups,onList};
}
/** What the reader last did to their own rows, and how many times they have done so. */
export type Moves={count:number,ids:string[]};
