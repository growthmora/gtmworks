'use client';
import { useState } from 'react';
import { useSidebarChats } from '@/app/sidebar-live';
import { sessionTitle } from '@/lib/conversation-title.mjs';

// The names of chats a part read itself (#5418): each as its sidebar row says it, so a rename made in another tab shows at
// the poll's next read. The part's own `title` stays for a chat the list does not hold, or a row whose session has no
// title yet (#2839). `agentOf`: the chat's Agent, whose name such a row says.
// A page drawn again lets the rows go until the poll answers (app/sidebar-live). Until then a name the list said stays
// over the read it was said over, so an older read never comes back, and a read that changed is newer and wins. The pair
// is taken as the rows arrive, never later: as a page is drawn again, its new read is beside the old rows for one render.
export function useChatNames<T extends {id:string,title:string}>(chats:T[],agentOf:(chat:T)=>string):T[] {
 const rows=useSidebarChats();
 const said=(chat:T)=>{ const row=rows?.find(each=>each.id===chat.id); return row?sessionTitle({title:row.title,agentName:agentOf(chat)}):null; };
 const [held,setHeld]=useState(()=>({rows,over:new Map<string,{read:string,said:string}>()}));
 if(rows) {
  const over=new Map(rows===held.rows?held.over:[]);
  for(const chat of chats) { const title=over.has(chat.id)?null:said(chat); if(title) over.set(chat.id,{read:chat.title,said:title}); }
  if(rows!==held.rows||over.size!==held.over.size) setHeld({rows,over});
 }
 return chats.map(chat=>{
  const over=held.over.get(chat.id);
  const title=rows?said(chat):over?.read===chat.title?over.said:null;
  return title?{...chat,title}:chat;
 });
}
/** useChatNames for one chat. */
export const useChatName=(id:string,agentName:string,read:string)=>useChatNames([{id,title:read}],()=>agentName)[0].title;
