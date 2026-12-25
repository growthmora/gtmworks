'use client';
// Answering one message of a Team chat (#5083): the message the box answers, its tile there, and the line over a sent message that
// names the one it answers and goes to it. How it travels in a message is lib/team-chat-marks.mjs; the way to a message is the
// cites' own (./cites.tsx).
import { useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { ShellIcon } from '@/components/shell-icon';
import { firstLine, marksOf, withMarks, type Answered, type Mentioned } from '@/lib/team-chat-marks.mjs';
import { useGoTo } from './cites';

/** The message a Team chat's box answers, one at a time, and the box's words with it, and with the Members they mention
 * (#5084, ./mentions.tsx). A box that answers none (`on` false) carries its words as they are. */
export function useAnswer(on:boolean) {
 const [to,setTo]=useState<Answered|null>(null);
 const of=(message:string)=>on?marksOf(message):{words:message,to:null,mentions:[]};
 return {to,set:setTo,clear:()=>setTo(null),
  /** The words and cites of a message the box sent or kept. */
  words:(message:string)=>of(message).words,
  /** The message as it is sent and kept. */
  carry:(message:string,mentions:readonly Mentioned[])=>on?withMarks(message,{to,mentions,told:[]}):message,
  /** The Members a message the box sent or kept mentions. */
  mentions:(message:string)=>of(message).mentions,
  /** Takes a sent or kept message's own answer into the box and gives the rest. */
  take(message:string) { const held=of(message); setTo(held.to); return held.words; },
  /** Such a message with its words changed. */
  change(message:string,change:(words:string)=>string) { const held=of(message); return on?withMarks(change(held.words),{to:held.to,mentions:held.mentions,told:[]}):change(message); }};
}
const useWho=({own,name}:Answered,agent:string)=>{ const {t}=useI18n(); return own?agent:name||t('teamChatMember'); };

export function AnswerTile({to,agent,onRemove}:{to:Answered,agent:string,onRemove:()=>void}) {
 const {t}=useI18n(); const who=useWho(to,agent);
 return <div className="att att--ref att--answer" role="listitem" data-answers={to.id}>
  <div className="att__open"><span className="att__mark"><ShellIcon name="reply"/></span>
   <span className="sr-only">{t('teamChatReplyingTo')} </span><span className="att__txt"><bdi className="att__n" dir="auto">{who}</bdi><span className="att__m"><bdi dir="auto">{firstLine(to.quote)}</bdi></span></span></div>
  <button type="button" className="att__x" aria-label={t('teamChatReplyRemoveNamed',who)} title={t('teamChatReplyRemove')} onClick={onRemove}><ShellIcon name="x"/></button>
 </div>;
}

const wentWords={gone:'teamChatReplyGone',unread:'citeUnread'} as const;
/** Over a sent message: who wrote the one it answers, and that one's first line. Pressed, it goes there. */
export function AnswerCard({to,agent}:{to:Answered,agent:string}) {
 const {t}=useI18n(); const go=useGoTo(); const who=useWho(to,agent);
 const [busy,setBusy]=useState(false); const [went,setWent]=useState<keyof typeof wentWords|null>(null);
 const press=async()=>{
  if(busy||!go) return;
  setBusy(true); setWent(null);
  const answer=await go(to.id).catch(()=>'unread' as const);
  setBusy(false); setWent(answer==='gone'||answer==='unread'?answer:null);
 };
 return <div className="answers"><button type="button" className="cite answers__b" title={t('teamChatReplyGo')} aria-busy={busy||undefined} data-answers={to.id} onClick={()=>void press()}>
   <ShellIcon name="reply"/><span className="sr-only">{t('teamChatReplyingTo')} </span><bdi className="answers__n" dir="auto">{who}</bdi><bdi className="answers__w" dir="auto">{firstLine(to.quote)}</bdi><span className="sr-only">. {t('teamChatReplyGo')}</span></button>
  <p className="cite__m" role="status">{busy?t('teamChatReplyLooking'):went&&t(wentWords[went])}</p></div>;
}
