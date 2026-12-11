import { sameSentWords } from '@/lib/reference-text.mjs';
import type { ConversationMessage } from '@/lib/conversations';

// The live read's lines of messages sent (#1589) that are not this page's own (#2338). While the Engine works, it names a
// message it queued on the live read the moment it takes it, which can be before the answer to this page's own request
// for that message comes: the line and the page's message, still `posting`, are one message. Each send on its way stands
// for one line with its words, so that line is not drawn as another page's; a line with the same words from another page
// is drawn once this page's send is answered and names its own Turn.
export function notOwnSends<Send extends {text:string}>(sends:readonly Send[],messages:readonly ConversationMessage[]):Send[] {
 const onItsWay=messages.flatMap(message=>message.kind==='sending'&&message.posting?[message.body]:[]);
 return sends.filter(send=>{
  const at=onItsWay.findIndex(body=>sameSentWords(send.text,body));
  if(at<0) return true;
  onItsWay.splice(at,1); return false;
 });
}
