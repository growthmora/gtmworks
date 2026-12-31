import { useEffect, useRef } from 'react';
import { sameSentWords } from '@/lib/reference-text.mjs';
import type { ConversationMessage } from '@/lib/conversations';

// The messages the Engine holds in its queue, as the thread draws them (#5168): the session's read holds each at once,
// marked (`queued`, lib/queued-rows.mjs), and it is drawn last, as waiting, on every page of the Conversation, until its own
// Turn begins. A page that knows the send itself, its own or one the live read named, draws that one, which has its files.

/** Whether a message of the session holds the words sent, alone or among others: the Engine runs the messages that wait as
 * one, a blank line between them. */
export const holdsWords=(kept:string,typed:string):boolean=>timesHeld(kept,typed)>0;

/** How many times it does: the same words sent twice that waited together are both in it. */
export function timesHeld(kept:string,typed:string):number {
 if(sameSentWords(kept,typed)) return 1;
 if(!typed.trim()) return 0;
 const parts=kept.split('\n\n'); const length=typed.split('\n\n').length;
 let times=0;
 for(let at=0;at+length<=parts.length;at++) if(sameSentWords(parts.slice(at,at+length).join('\n\n'),typed)) { times++; at+=length-1; }
 return times;
}

/** The session's messages with those that wait apart while a Turn is open. With none open nothing waits: one a Stop left is
 * the person's message with no reply. */
export function queuedApart<Page extends {messages:ConversationMessage[]}>(page:Page|null,open:boolean):{page:Page|null,queued:ConversationMessage[]} {
 const queued=page&&open?page.messages.filter(message=>message.queued):[];
 return page&&queued.length?{page:{...page,messages:page.messages.filter(message=>!message.queued)},queued}:{page,queued};
}

/** What waits, each message once: a queued row whose every word some drawn sends hold is those sends, unless it names files
 * they do not know (another page's send is told by its words alone); any other is drawn, and the sends the Engine queued whose
 * words are in it are not. */
export function waitingOnce(queued:readonly ConversationMessage[],sends:readonly ConversationMessage[]):ConversationMessage[] {
 let drawn=[...sends];
 const rows=queued.flatMap(row=>{
  const held=drawn.flatMap((_,from)=>drawn.flatMap((_last,to)=>{ const span=drawn.slice(from,to+1); return span.length&&sameSentWords(row.body,span.map(send=>send.body).join('\n\n'))?[span]:[]; }))[0];
  if(held&&(!row.files?.length||held.some(send=>send.files?.length))) { drawn=drawn.map(send=>held.includes(send)?{...send,behind:true as const}:send); return []; }
  drawn=drawn.filter(send=>!send.behind||!holdsWords(row.body,send.body));
  return [{...row,kind:'sending' as const,behind:true as const}];
 });
 return [...rows,...drawn].sort((one,two)=>one.created_at.localeCompare(two.created_at));
}

/** Reads the session again as the open Turn changes while something `waits`: the Engine then writes it as that Turn's own. */
export function useQueuedRead(read:()=>unknown,waits:boolean,openTurn:string|undefined) {
 const now=useRef({read,waits}); useEffect(()=>{ now.current={read,waits}; });
 useEffect(()=>{ if(now.current.waits) void now.current.read(); },[openTurn]);
}
