'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ShellIcon } from '@/components/shell-icon';
import { writeClipboard } from '@/lib/clipboard';
import { replyHtml } from '@/lib/reply-html.mjs';

// The row under a message (#1477; design-reference-conversation/6-acting-on-a-message.html, agentActs and userActs):
// Copy, and "Copy full response" under a reply written in several parts. One row for a private Conversation and the
// Team chat, where a Viewer copies too. Copy takes the words as the Agent or the person wrote them, the Markdown source
// and not the drawn text, without the sender line or the time; "Copy full response" takes every part of the Turn's
// reply in order, the Steps' labels left out. A reply's words go with what they are drawn as (lib/reply-html), for an email or a
// document to take (#5307). The button itself says it copied, for two seconds, or "Not copied" when
// the browser refuses, and never claims success; `say` tells the Conversation's one polite line the same, for a screen
// reader.
// A reply whose last part is a file alone has no words to Copy: its row keeps "Copy full response".
// The row is a toolbar: the arrow keys, Home and End move along it. `c` is the Conversation's own catalogue
// (useConversationText). What else the row holds comes after Copy (`children`: Read aloud, #1482, in a person's own
// Conversation), and a reply being read keeps its row in full (`reading`).
type Text=(key:string,...values:unknown[])=>string;
type Copied={which:'one'|'all',ok:boolean}|null;
const copiedFor=2000;

export function MessageActions({text,parts,label,c,say,user=false,latest=false,open=false,reading=false,children}:{text:string,parts?:string[],label:string,c:Text,say:(words:string)=>void,user?:boolean,latest?:boolean,open?:boolean,reading?:boolean,children?:ReactNode}) {
 const [copied,setCopied]=useState<Copied>(null);
 const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 const many=!user&&!!parts?.length;
 const copy=async(which:'one'|'all')=>{
  const words=which==='all'&&parts?parts.join('\n\n'):text;
  const ok=await writeClipboard(words,user?'':replyHtml(words));
  setCopied({which,ok});
  say(!ok?c('messageNotCopiedSay'):which==='all'?c('messageFullCopiedSay'):c('messageCopiedSay'));
  clearTimeout(timer.current); timer.current=setTimeout(()=>setCopied(null),copiedFor);
 };
 const move=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(!/^(ArrowRight|ArrowLeft|ArrowDown|ArrowUp|Home|End)$/.test(event.key)) return;
  const items=[...event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button:not([disabled]), :scope > .mact-more > button')];
  const at=items.indexOf(event.target as HTMLButtonElement);
  if(at<0) return;
  event.preventDefault();
  const rtl=getComputedStyle(event.currentTarget).direction==='rtl';
  const forward=event.key==='ArrowDown'||event.key===(rtl?'ArrowLeft':'ArrowRight');
  items[event.key==='Home'?0:event.key==='End'?items.length-1:(at+(forward?1:-1)+items.length)%items.length].focus();
 };
 const one=copied?.which==='one'?copied:null; const all=copied?.which==='all'?copied:null;
 const name=many?c('messageCopyLast'):c('messageCopy');
 const oneSays=one?(one.ok?c('messageCopied'):c('messageNotCopied')):'';
 // On a phone the row shows under the latest reply, under the one being read and under a message its person tapped;
 // elsewhere it stays in the page for the keyboard, out of sight until it holds focus (design: .msg-acts.is-shut).
 const shut=!(latest||open||reading);
 return <div className={`msg-acts${user?' msg-acts--user':''}${latest?' is-latest':''}${reading?' is-reading':''}${shut?' is-shut':''}`} role="toolbar" aria-label={label} onKeyDown={move}>
  {!!text.trim()&&<button type="button" className={`mact${one?.ok?' is-done':one?' is-fail':''}`} aria-label={oneSays||name} title={name} data-copy="one" onClick={()=>void copy('one')}>
   <ShellIcon name={one?.ok?'check':one?'x':'copy'}/>{oneSays&&<span className="mact__t">{oneSays}</span>}
  </button>}
  {many&&<button type="button" className={`mact mact--label${all?.ok?' is-done':all?' is-fail':''}`} title={c('messageCopyFullTitle')} data-copy="all" onClick={()=>void copy('all')}>
   {all&&<ShellIcon name={all.ok?'check':'x'}/>}<span className="mact__t">{all?(all.ok?c('messageFullCopied'):c('messageNotCopied')):c('messageCopyFull')}</span>
  </button>}
  {children}
 </div>;
}
