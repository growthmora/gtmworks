'use client';
// A Conversation's thread and composer, a component per part in app/conversation/ (#1753): the turns (turns, reply-row,
// notes, card-lines, command-line), the composer, its record and its own strings; the placeholder while it loads is here.
import { useSyncExternalStore } from 'react';
import { useConversationText } from '@/app/conversation/text';
export { useConversationText } from '@/app/conversation/text';
export { ConversationTurns } from '@/app/conversation/turns';

const noChange=()=>()=>{};
// The transcript while the Conversation is still loading (#172; design-reference: skeletonHTML): the person's message,
// a reply with its face, and a reply with a card.
// `ask` is a script the server's HTML runs where the placeholder stands, as it is parsed, before the page's code: it marks
// the placeholder `data-held` when the browser holds what the page will draw at once, which keeps it out of sight however
// late that code arrives (#172, #1072). The page drawn in the browser has no such question: it is never rendered there.
export function ChatPlaceholder({ask}:{ask?:string}) {
 const {c}=useConversationText();
 const drawnHere=useSyncExternalStore(noChange,()=>true,()=>false);
 const line=(width:number)=><div className="sk sk-line" style={{width:`${width}%`}}/>;
 // The mark is the parser's, never React's: the hydrated element keeps it without a mismatch.
 return <div className="transcript sk-hold" aria-busy="true" suppressHydrationWarning>{ask&&!drawnHere&&<script dangerouslySetInnerHTML={{__html:ask}}/>}<span className="sr-only">{c('chatLoading')}</span><div className="transcript__col" aria-hidden="true">
  <div className="sk-msg" style={{alignSelf:'flex-end',width:'55%'}}>{line(100)}{line(70)}</div>
  <div className="sk-msg" style={{width:'80%'}}><div className="sk" style={{width:20,height:20,borderRadius:'50%'}}/>{line(90)}{line(95)}{line(60)}</div>
  <div className="sk-msg" style={{width:'90%'}}>{line(100)}{line(80)}<div className="sk" style={{height:180,borderRadius:'var(--gw-r-card)',width:'100%'}}/></div>
 </div></div>;
}
