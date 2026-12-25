'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { readOrder } from '@/lib/read-order';
import { read as readRoute } from '@/lib/together.mjs';
import { useI18n } from '@/lib/i18n-client';
import { named } from '@/lib/bidi';
import { ShellIcon } from '@/components/shell-icon';
import { messageParam } from '@/lib/team-chat-sought';
import { PersonFace } from './person-face';
import { noteWhen as when } from './plan-notes';

// The bell's lines for a person mentioned in an Agent's Team chat (#5084, app/shell-bell.tsx), with or without the Plan board: who
// mentioned them and in which chat, and a press opens it at that message. The rows are gtmworks's (public.team_chat_mentions), read and
// marked through app/api/team-chat-mentions, which answers only the signed-in person's.
export type TeamChatMention={agent:string,agentName:string,message:number,by:string,name:string,at:string,read:boolean};
type Mentions={unread:number,mentions:TeamChatMention[]};
const route='/api/team-chat-mentions';
// Said in the page by a Team chat that read its newest messages, with its Agent: the mentions it shows are read by then.
const seenEvent='gtmworks:team-chat-seen';
export const tellTeamChatSeen=(agent:string)=>{ window.dispatchEvent(new CustomEvent(seenEvent,{detail:agent})); };

/** The person's own mentions in the Company named, read when asked; null before the first answer, and for a reader who is no Member
 * (no `company`), for whom nothing is asked. */
export function useTeamChatMentions(company:string|undefined) {
 const [held,setHeld]=useState<Mentions|null>(null);
 // An answer asked before a later one never takes its place: a slow read does not undo a mark (lib/read-order.ts).
 const [reads]=useState(readOrder);
 // A read that failed leaves what is shown.
 const read=useCallback(()=>{
  if(company) reads.ask(async signal=>{ const response=await readRoute(`${route}?company=${company}`,{signal}); return response.ok?await response.json() as Mentions:null; },setHeld);
 },[reads,company]);
 useEffect(()=>()=>{ reads.fence(); },[reads,company]);
 const latest=useRef(held); useEffect(()=>{ latest.current=held; },[held]);
 useEffect(()=>{
  const seen=(event:Event)=>{ if(latest.current?.mentions.some(one=>!one.read&&one.agent===(event as CustomEvent<string>).detail)) read(); };
  window.addEventListener(seenEvent,seen);
  return ()=>window.removeEventListener(seenEvent,seen);
 },[read]);
 /** One mention, or every one (null), marked read or unread. */
 const mark=async(one:TeamChatMention|null,to:boolean)=>{
  const drawn=await reads.change(async()=>{
   const response=await fetch(route,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,read:to,agent:one?.agent,message:one?.message??null})});
   if(!response.ok) throw new Error('mentions');
   return await response.json() as Mentions;
  },setHeld);
  if(!drawn) read();
 };
 return {unread:held?.unread??0,mentions:held?.mentions??[],read,mark};
}

export function BellMention({slug,mention,onMark,onOpen}:{slug:string,mention:TeamChatMention,onMark:(read:boolean)=>void,onOpen:()=>void}) {
 const {t}=useI18n(); const mark=t(mention.read?'bellMarkUnread':'bellMarkRead');
 return <li className={`bell-note${mention.read?'':' is-unread'}`} data-mention={mention.message}>
  <PersonFace className="bell-note__face" person={mention.by} name={mention.name}/>
  <Link className="bell-note__t" href={`/c/${slug}/team/${mention.agent}?${messageParam}=${mention.message}`} onClick={()=>{ onOpen(); if(!mention.read) onMark(true); }}>
   <span className="bell-note__said">{named(t,'bellTeamChatMention',mention.name,mention.agentName)}</span>
   <time className="bell-note__at" dateTime={mention.at}>{when(mention.at,t)}</time>
  </Link>
  <button type="button" className="bell-icon-btn" aria-label={mark} title={mark} onClick={()=>onMark(!mention.read)}><ShellIcon name={mention.read?'unread':'check'}/></button>
 </li>;
}
