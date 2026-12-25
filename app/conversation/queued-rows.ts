import { sameSentWords } from '@/lib/reference-text.mjs';
import type { ConversationMessage } from '@/lib/conversations';

// The messages the Engine holds in its queue, as the thread draws them (#5168): the session's read holds each at once,
// marked (`queued`, lib/queued-rows.mjs), and it is drawn last, as waiting, on every page of the Conversation, until its own
// Turn begins. A page that knows the send itself, its own or one the live read named, draws that one, which has its files.

/** Whether a message of the session holds the words sent, alone or among others: the Engine runs the messages that wait as
 * one, a blank line between them. */
export function holdsWords(kept:string,typed:string):boolean {
 if(sameSentWords(kept,typed)) return true;
 if(!typed.trim()) return false;
 const parts=kept.split('\n\n'); const length=typed.split('\n\n').length;
 return parts.some((_,at)=>at+length<=parts.length&&sameSentWords(parts.slice(at,at+length).join('\n\n'),typed));
}

/** The session's messages with those that wait apart while a Turn is open. With none open nothing waits: one a Stop left is
 * the person's message with no reply. */
export function queuedApart<Page extends {messages:ConversationMessage[]}>(page:Page|null,open:boolean):{page:Page|null,queued:ConversationMessage[]} {
 const queued=page&&open?page.messages.filter(message=>message.queued):[];
 return page&&queued.length?{page:{...page,messages:page.messages.filter(message=>!message.queued)},queued}:{page,queued};
}

/** What waits, each message once: a queued row whose every word a drawn send holds is those sends; any other is drawn, and
 * the sends whose words are in it are not. */
export function waitingOnce(queued:readonly ConversationMessage[],sends:readonly ConversationMessage[]):ConversationMessage[] {
 let drawn=[...sends];
 const rows=queued.flatMap(row=>{
  const whole=drawn.some((_,from)=>drawn.some((_last,to)=>to>=from&&sameSentWords(row.body,drawn.slice(from,to+1).map(send=>send.body).join('\n\n'))));
  if(whole) return [];
  drawn=drawn.filter(send=>!holdsWords(row.body,send.body));
  return [{...row,kind:'sending' as const,behind:true as const}];
 });
 return [...rows,...drawn].sort((one,two)=>one.created_at.localeCompare(two.created_at));
}
