import 'server-only';
import type { ConversationMessage } from './conversations';
import { madeAgents } from './conversation-messages';
import { namedMessages, type PageMessage, type SeenRow } from './conversation-steps';
import { companyEngine } from './engine/handle.mjs';
import type { supabase } from './supabase';

// What the calls of a Team chat's Turns made (#4651): the Routine, the Task, the Agent, and an App that waits for a
// sign-in, drawn under the reply as a private Conversation draws them. More than one person reads this chat, so each read
// names them for its own reader: an Agent they are not shown has no card and names no Task, only an Administrator is offered a
// sign-in, and a Viewer has no way to a Routine in Settings, which they cannot open. A profile never leaves the server. Nothing is
// read for a page whose Turns made none of these.
type Database=Awaited<ReturnType<typeof supabase>>;
/** `seen`: the Agents the reader is shown. `writer`: whether they may write here, which a Viewer may not.
 * @param {Database} db */
export async function namedMade(db:Database,{company,messages,seen,writer}:{company:string,messages:PageMessage[],seen:SeenRow[],writer:boolean}):Promise<ConversationMessage[]> {
 const steps=messages.flatMap(message=>message.steps?.list??[]);
 const some=(kind:'card'|'made'|'signIns')=>steps.some(step=>step[kind]);
 const [engine,agents,owner]=await Promise.all([
  some('card')?companyEngine(company,{reader:db}).catch(()=>null):null,
  // Nobody is named as the one it is new for: the card says when it was made to everyone who reads the chat.
  some('made')?madeAgents(db,company,[...new Set(steps.flatMap(step=>step.made?[step.made.profile]:[]))],null):undefined,
  some('signIns')?db.rpc('is_company_owner',{c:company}).then(({data})=>data===true,()=>false):false,
 ]);
 // The Company's profiles tell a Task given to an Agent the reader is not shown from one given to none; unread, it is left out.
 const unnamed=some('card')&&!engine?new Set(seen.map(row=>row.profile)):null;
 const mine=messages.map(message=>message.steps?{...message,steps:{...message.steps,list:message.steps.list.map(({signIns,card,routine,...step})=>({...step,
  ...(signIns&&owner?{signIns}:{}),
  ...(card&&!(unnamed&&!unnamed.has(card.profile))?{card}:{}),
  ...(routine&&(writer||routine.profile===undefined)?{routine}:{})}))}}:message);
 return namedMessages(mine,seen,engine?.profiles??[],agents);
}
