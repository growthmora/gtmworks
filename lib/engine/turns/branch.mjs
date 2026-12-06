import { createHash } from 'node:crypto';
import { sessionIdLike } from '../sessions.mjs';
import { chatOf } from './chats.mjs';
import { call, Refused } from './socket.mjs';

// Branch (#1491, #1753): a new session that goes on from one point of the Conversation's.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/**
 * A new session that goes on from one point of the Conversation's session (#1491, Hermes Desktop's "branch"): the
 * Engine copies the first `count` rows a person reads of the session `openTurns` opened (a person's message or an
 * Agent's with words, counted from its start) into a new stored session of the same profile, whose stored id is
 * answered, and leaves this one as it was (docs/engine-probes/conversation-socket.md, section 11). `branch` is the id
 * the person's page chose for it: the same Conversation, person and branch asked again answer the same session, so a press
 * whose answer was lost never makes two. The Engine's key is made of all three, so the same id asked of another
 * Conversation, or by another person, is a branch of its own, whatever the Engine keys its branches by. `name` is its
 * title. `empty` is a session with nothing to copy.
 * @param {{conversation:string,person:string,branch:string,count:number,name?:string}} branch
 * @returns {Promise<{state:'branched',session:string,count:number}|{state:'notOpen'|'empty'|'unreachable'}>}
 */
export async function branchTurns({conversation,person,branch,count,name}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 if(!Number.isSafeInteger(count)||count<1) return {state:'empty'};
 const key=`gtmworks-branch:${createHash('sha256').update(`${conversation}:${person}:${branch}`).digest('hex')}`;
 try {
  const answer=await call(chat.link,'session.branch',{session_id:chat.live,count,...(name?{name}:{}),idempotency_key:key});
  const stored=String(answer?.stored_session_id??'');
  if(!sessionIdLike.test(stored)) return {state:'unreachable'};
  return {state:'branched',session:stored,count:Number(answer?.message_count)||count};
 } catch(error) { return {state:error instanceof Refused&&error.code===4008?'empty':'unreachable'}; }
}
