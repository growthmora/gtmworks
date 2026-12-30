'use client';
// A chat opened at one of its messages (#5082): the address names it, as a result of the search box does, and the message is gone
// to as a cite's words are (./cites.tsx). Until it is found a line over the message box says it is looked for.
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n-client';
import { messageParam, soughtWords } from '@/lib/team-chat-sought';
import { toast } from '@/app/toast';
import { useGoTo } from './cites';

/** Drawn inside a chat's CitePlace. */
export function ArriveAtMessage() {
 const {t}=useI18n(); const go=useGoTo(); const asked=useSearchParams()?.get(messageParam)??null;
 const [state,setState]=useState<'finding'|'unread'|null>(null); const asks=useRef(0);
 const seek=async(id:string|null)=>{
  const mine=++asks.current;
  // The address names none, by Back: one still looked for is let go.
  if(id===null) return setState(null);
  setState('finding');
  const found=/^\d{1,16}$/.test(id)?await go?.(Number(id),{typed:soughtWords(Number(id)),wanted:()=>mine===asks.current}).catch(()=>'unread' as const):'gone';
  // Another message was asked for since: this one says nothing more. A cite pressed meanwhile (`left`) ends it as an arrival does.
  if(!found||mine!==asks.current) return;
  setState(found==='unread'?'unread':null);
  if(found==='gone') toast(t('teamChatReplyGone'),{icon:'alert',time:6000});
  // The address is the chat's own again, so the same result pressed later is another opening.
  const address=new URL(location.href);
  if(found!=='unread'&&address.searchParams.get(messageParam)===id) { address.searchParams.delete(messageParam); window.history.replaceState(window.history.state,'',address); }
 };
 const latest=useRef(seek); useEffect(()=>{ latest.current=seek; });
 useEffect(()=>{ void latest.current(asked); },[asked]);
 return state&&<p className="note arrive" role="status">{state==='finding'?t('teamChatReplyLooking'):<>{t('teamChatFindingUnread')} <button type="button" className="link-btn" onClick={()=>void seek(asked)}>{t('tryAgain')}</button></>}</p>;
}
