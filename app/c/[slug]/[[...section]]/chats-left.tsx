'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import Link from '@/lib/link';
import type { ChatLeft } from '@/lib/chats-left';
import { counted, messages } from '@/lib/i18n.mjs';
import { readOrder } from '@/lib/read-order';
import { messageParam } from '@/lib/team-chat-sought';
import { workDate } from '@/lib/work-date.mjs';

// The chats that ended on a question nobody answered (#5560): one closed line under what waits, which opens in place. It is a net for a
// question an Agent wrote in plain words, so it is easy to pass over: no part of any count, and never in the waiting colour. It is read
// once the page is drawn and each time the reader comes back to it; a read that failed says so, and a list with none draws nothing.
export function ChatsLeft({company,slug,me}:{company:string,slug:string,me:string}) {
 const {t}=useI18n(); const [reads]=useState(readOrder);
 const [chats,setChats]=useState<ChatLeft[]|null>(null); const [unread,setUnread]=useState(false); const [open,setOpen]=useState(false);
 const [marking,setMarking]=useState<string|null>(null); const [error,setError]=useState<{chat:string,said:string}|null>(null);
 const list=useRef<HTMLUListElement>(null); const line=useRef<HTMLButtonElement>(null);
 const read=useCallback(()=>reads.ask(signal=>fetch(`/api/chats-left?company=${encodeURIComponent(company)}`,{cache:'no-store',signal}).then(async response=>response.ok?(await response.json() as {chats?:ChatLeft[]}).chats:null),
  got=>{ setChats(got); setUnread(false); },{failed:()=>setUnread(true)}),[reads,company]);
 useEffect(()=>{
  let leave=read(); const look=()=>{ if(document.visibilityState==='visible') { leave(); leave=read(); } };
  document.addEventListener('visibilitychange',look);
  return ()=>{ document.removeEventListener('visibilitychange',look); leave(); };
 },[read]);
 const notNeeded=async({chat,message}:ChatLeft,at:number)=>{
  if(marking) return; setMarking(chat); setError(null);
  let said='chatsLeftFailed';
  try {
   const response=await fetch('/api/chats-left',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,person:me,chat,message})});
   if(response.ok) said=''; else { const {error}=await response.json() as {error?:string}; if(error&&Object.hasOwn(messages,error)) said=error; }
  } catch { /* It says it was not saved. */ }
  setMarking(null);
  if(said) { setError({chat,said}); return; }
  // A read that was out from before the mark would bring the row back.
  const again=reads.fence(); setChats(was=>was&&was.filter(one=>one.chat!==chat)); if(again) read();
  // The keyboard goes to the row that takes its place, or, with none left, to the last of what waits or the line that says nothing does.
  requestAnimationFrame(()=>{ const rows=list.current?.querySelectorAll<HTMLElement>('button')??[]; (rows[Math.min(at,rows.length-1)]??[...document.querySelectorAll<HTMLElement>('.waiting-view :is(.waiting-list a, .board-bare)')].at(-1))?.focus(); });
 };
 if(unread) return <section className="chats-left"><p className="chats-left__line"><span className="od-fill" role="status">{t('chatsLeftUnread')}</span><button type="button" className="link-btn" onClick={()=>read()}>{t('tryAgain')}</button></p></section>;
 if(!chats?.length) return null;
 return <section className="chats-left">
  <button ref={line} type="button" className="chats-left__line" aria-expanded={open} aria-controls={open?'chats-left-list':undefined} onClick={()=>setOpen(!open)}>
   <span className="od-fill">{t(...counted('chatsLeft',chats.length) as [string,number])}</span><span aria-hidden="true">{t(open?'chatsLeftHide':'chatsLeftShow')}</span></button>
  {open&&<ul ref={list} id="chats-left-list" className="chats-left__list">{chats.map((one,at)=><li key={one.chat} className="chats-left__row">
   <p className="chats-left__top"><b className="od-fill" dir="auto">{one.agent.name}</b><time className="num" dateTime={one.at}>{workDate(one.at,{month:'short'})}</time></p>
   <Link className="chats-left__words" dir="auto" href={`/c/${slug}/conversations/${one.chat}?${messageParam}=${one.message}`}>{one.words}</Link>
   <button type="button" className="btn btn--secondary btn--sm" aria-label={t('chatsLeftNotNeededLabel',one.words)} aria-busy={marking===one.chat} disabled={marking!==null} onClick={()=>void notNeeded(one,at)}>{t('chatsLeftNotNeeded')}</button>
   {error?.chat===one.chat&&<p className="chats-left__error" role="alert">{t(error.said)}</p>}
  </li>)}</ul>}
 </section>;
}
