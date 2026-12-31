'use client';
import { useEffect, useState, type MouseEvent } from 'react';
import Link from '@/lib/link';
import { AgentFace } from '@/components/agent-face';
import { ShellIcon } from '@/components/shell-icon';
import { useI18n } from '@/lib/i18n-client';
import { isAsked, type ConversationMessage } from '@/lib/conversations';
import { MessageActions } from '@/app/message-actions';
import { ReactButton } from '@/app/message-reactions';
import { ReplyMore } from '@/app/conversation-branch';
import type { MoreMenuItem } from '@/app/more-menu';
import { ReadAloudButton, ReadingTag, useReadingReply } from '@/app/read-aloud';
import type { Reaction } from '@/lib/message-reactions.mjs';
import { useConversationText } from '@/app/conversation/text';
import { RegenerateButton } from '@/app/conversation/rerun';
import { useChatName } from '@/app/chat-name';

// A reply that can be read aloud (#1482): an Agent's reply in its Engine session, with words. A stopped or cut-off turn,
// the main Agent's opening (no message of the session) and a question's card are not.
// The reply's face is awake while it is read aloud (design-reference-conversation/NOTES.md, "While it reads").
export function ReplyFace({reply,agent,name,size=20}:{reply:number,agent:string,name:string,size?:number}) {
 const reading=useReadingReply(reply);
 return <span aria-hidden="true"><AgentFace agent={agent} name={name} size={size} state={reading?'working':undefined}/></span>;
}
// On a phone only the newest reply shows its row, as a phone has no hover: a tap on another message opens its row, and a
// second tap or Esc closes it (design-reference-conversation/NOTES.md, Phone). A tap on a link, a button or a Step's
// summary inside the turn, or one that ends a text selection, is its own. A message is named by its drawn key.
const phone='(max-width: 767px)';
export function useOpenRow() {
 const [open,setOpen]=useState<string|null>(null);
 useEffect(()=>{
  if(open===null) return;
  const close=(event:KeyboardEvent)=>{ if(event.key==='Escape') setOpen(null); };
  document.addEventListener('keydown',close); return ()=>document.removeEventListener('keydown',close);
 },[open]);
 return {open,tap:(event:MouseEvent<HTMLElement>,key:string)=>{
  if(!window.matchMedia(phone).matches||(event.target as Element).closest('a,button,summary')||window.getSelection()?.toString()) return;
  setOpen(was=>was===key?null:key);
 }};
}
// The sender line says "Reading aloud" while this reply is read (design-reference-conversation/4-voice.html: .read-tag).
export function SenderReading({reply}:{reply:number}) {
 return useReadingReply(reply)?<ReadingTag/>:null;
}
/** Reply, under a message of a Team chat (#5083): the box answers that message. */
export function AnswerButton({run}:{run:()=>void}) {
 const {t}=useI18n();
 return <button type="button" className="mact" aria-label={t('teamChatReply')} title={t('teamChatReply')} data-answer onClick={run}><ShellIcon name="reply"/></button>;
}
// The row under a reply (#1477, #1482, #1492; design-reference-conversation: .msg-acts): Copy, then Read aloud where it works
// (a person's own Conversation, a reply with words to speak). It shows in full on the newest reply and while it reads.
// React after them where the reply can take one (#1492), and ⋯ (#1491) holds Branch into a new Conversation, where the
// reply can be branched from, and Hand to an Agent (#5150). Regenerate (#1504) comes after Copy, under the latest reply only (design: agentActs).
// Reply after Copy, in a Team chat (#5083).
export function ReplyActions({message,readable,answer,react,more,regenerate,...row}:{message:ConversationMessage,readable:boolean,answer?:()=>void,react?:{mine:Reaction|null,label:string,choose:(reaction:Reaction|null)=>void},more?:{label:string,items:MoreMenuItem[]},regenerate?:()=>void,c:(key:string,...values:unknown[])=>string,say:(words:string)=>void,latest:boolean,open:boolean,label:string}) {
 const reading=useReadingReply(message.id);
 return <MessageActions text={message.body} parts={message.parts} reading={reading} {...row}>{answer&&<AnswerButton run={answer}/>}{regenerate&&<RegenerateButton c={row.c} run={regenerate}/>}{readable&&<ReadAloudButton reply={message.id} at={message.created_at}/>}
  {react&&<ReactButton mine={react.mine} label={react.label} c={row.c} choose={react.choose}/>}
  {!!more?.items.length&&<ReplyMore label={more.label} items={more.items}/>}</MessageActions>;
}
// A reply a Conversation can be branched from (#1491): an Agent's own answer in it, with words, neither stopped nor cut off
// nor a question; the Engine carries the messages up to it.
export const branchable=(message:ConversationMessage)=>message.author==='agent'&&!message.kind&&!message.stopped&&!message.cut&&(!!message.body.trim()||!!message.parts?.length)&&!isAsked(message);
/** A reply that can be handed to an Agent (#5150): what an Agent said, or a Routine of its, with words. */
export const handable=(message:ConversationMessage)=>message.author==='agent'&&(!message.kind||message.kind==='routine')&&(!!message.body.trim()||!!message.parts?.length)&&!isAsked(message);
// The line after the reply a branch goes on from (#1491; design: the branch note), with the way back to the original.
export function BranchedFrom({slug,from,agent,at}:{slug:string,from:{conversation:string,title:string},agent:string,at:string}) {
 const {c}=useConversationText(); const nameOf=useChatName();
 const [before,after]=c('conversationBranchedFrom','\u0000',agent,at).split('\u0000');
 return <li className="turn turn--note" data-kind="branched"><p className="turn-note"><ShellIcon name="branch"/><span>{before}<b><bdi dir="auto">{nameOf(from.conversation,agent,from.title)}</bdi></b>{after}</span>
  <Link className="link-btn" href={`/c/${slug}/conversations/${from.conversation}`}>{c('conversationOpenOriginal')}</Link></p></li>;
}
