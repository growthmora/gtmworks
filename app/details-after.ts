'use client';
import { use, useEffect, useState, type RefObject } from 'react';
import { useHydrated } from '@/lib/hydrated';

// A chat's own messages come before what stands beside them (#4510). The Agent's details panel reads a dozen parts of its
// own (its Screen, Routines, permissions, usage, Conversations, tools), each a call to the Engine, and a browser opens six
// connections at once: read together, the chat's messages waited behind the panel's. So a tab of the panel is hydrated, and
// its parts begin to read, only after the chat's own, and only while the panel is open: one closed, or kept over the chat on
// a phone, reads nothing until it is opened. "After" is once the messages are drawn and their own read is asked, or that
// read has ended with none; on a page opened fresh the tab stands meanwhile as the server drew it. A person who reaches for
// the panel is never made to wait: a pointer, a focus or a press of a tab opens the gate at once, and so does a chat still
// unread after `longest`.
export type ChatRead={done:()=>void,when:Promise<void>};
export const newChatRead=():ChatRead=>{ let done=()=>{}; const when=new Promise<void>(resolve=>{ done=resolve; }); return {done,when}; };
const longest=3000;
/** The chat says its messages are drawn, or that there are none to draw: called where their read is asked, so it goes first. */
export function useChatRead(chat:ChatRead|undefined,drawn:boolean) { useEffect(()=>{ if(drawn) chat?.done(); },[chat,drawn]); }

export type Gate={open:()=>void,opened:Promise<void>|null};
/** `shown`: the panel is on the screen. `box`: the element the tab is drawn in. `chat`: the chat beside it; an Agent's empty
 chat has none, with nothing to read. `drawn` says whether the tab is on the page at all: a closed panel that was never opened
 holds none, so nothing in it stands as still loading. */
export function useGateAfterChat(shown:boolean,box:RefObject<HTMLElement|null>,chat?:ChatRead):{gate:Gate,drawn:boolean} {
 const hydrated=useHydrated();
 // Reached inside the app with no messages to come first, an open panel is drawn in the same frame as its chat.
 const [atOnce]=useState(hydrated&&shown&&!chat); const [passed,setPassed]=useState(atOnce);
 const [gate]=useState<Gate>(()=>{ const {done,when}=newChatRead(); return {open:()=>{ done(); setPassed(true); },opened:atOnce?null:when}; });
 // Before the page has hydrated it does not know a phone's panel is closed.
 const waits=shown&&hydrated&&!passed;
 useEffect(()=>{
  if(!waits) return;
  if(!chat) { gate.open(); return; }
  let live=true; const open=()=>{ if(live) gate.open(); };
  void chat.when.then(open); const timer=setTimeout(open,longest);
  return ()=>{ live=false; clearTimeout(timer); };
 },[waits,chat,gate]);
 // Heard on the window, before React: it stops an event on a part not hydrated yet and keeps it for when it is.
 useEffect(()=>{
  if(!waits) return;
  const heard=['pointerover','pointerdown','focusin'] as const;
  const reached=(event:Event)=>{ if(box.current?.contains(event.target as Node)) gate.open(); };
  heard.forEach(kind=>window.addEventListener(kind,reached,true));
  return ()=>heard.forEach(kind=>window.removeEventListener(kind,reached,true));
 },[waits,box,gate]);
 return {gate,drawn:shown||passed};
}
// Inside the tab's boundary: in the browser it leaves the tab as the server drew it until the gate is open.
export function AfterChat({gate}:{gate:Gate}) { if(typeof window!=='undefined'&&gate.opened) use(gate.opened); return null; }
