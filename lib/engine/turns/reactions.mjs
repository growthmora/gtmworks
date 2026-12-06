import { chatOf } from './chats.mjs';
import { call, Refused } from './socket.mjs';

// Reactions (#1492, #1753): a person's reaction on one of the Conversation's messages, the Engine's own.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/**
 * The person's reaction on one of the Conversation's messages, named by the Engine's row of it, with the Engine's own
 * reaction (Tapback: one per author, which replaces the one before; null takes it off), on the session `openTurns`
 * opened (#1492, docs/engine-probes/message-reactions.md). The Engine keeps it on that row; nothing is kept here. It
 * starts no Turn. `missing` is a row that is not the session's. The reactions on the row after it are answered as the
 * Engine gave them.
 * @param {{conversation:string,row:number,emoji:string|null}} react
 * @returns {Promise<{state:'reacted',reactions:{emoji:string,author:string}[]}|{state:'notOpen'|'missing'|'unreachable'}>}
 */
export async function reactTurn({conversation,row,emoji}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 try {
  const answer=await call(chat.link,'message.react',{session_id:chat.live,row_id:row,emoji,author:'user'});
  const reactions=Array.isArray(answer?.reactions)?answer.reactions.filter((/** @type {any} */ each)=>typeof each?.emoji==='string'&&typeof each?.author==='string').map((/** @type {any} */ {emoji,author})=>({emoji,author})):[];
  return {state:'reacted',reactions};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===4040?'missing':'unreachable'};
 }
}
