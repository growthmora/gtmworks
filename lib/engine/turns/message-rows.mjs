import { readRowsNow } from '../sessions.mjs';
import { chatOf } from './chats.mjs';
import { add } from './events.mjs';

// The person's message of a Turn on the Engine (#4477): the row the Engine named it by, and its own uid.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// The Engine's socket names a message by its row alone, and that row is the message's only until the Engine writes the
// session's rows again, which it does in the middle of a Turn: the old row is left, not active, and the message goes on
// under a new number with the same `message_uid`. So the holder asks gtmworks's plugin for the uid once it is told a row, and
// a reader knows the message by it whatever row it is on. A message whose uid is not known is known by its row, as before.

/** @param {any} chat @param {number[]} rows */
async function rowsNow(chat,rows) {
 const read=await readRowsNow({...chat.link.connection,profile:chat.profile},chat.stored,rows);
 return read.state==='found'?read.rows:null;
}

/** The Engine's row of a Turn's message, kept until the Turn ends, with its uid once the plugin tells it. A Turn that ended
 * before its row was known has its end named by it, so a read of it by name tells which message it leaves with no reply
 * (#1511, #1589). @param {any} chat @param {string} turn @param {number} row */
export function keepRow(chat,turn,row) {
 if(chat.waiting.includes(turn)||chat.turn===turn) chat.rows.set(turn,row);
 else { const end=endedAs(chat,turn); if(end&&end.row===undefined) end.row=row; }
 void learnUid(chat,turn,row);
}
/** @param {any} chat @param {string} turn */
const endedAs=(chat,turn)=>chat.events.findLast((/** @type {any} */ event)=>event.kind==='end'&&event.turn===turn);
/** @param {any} chat @param {string} turn @param {number} row */
async function learnUid(chat,turn,row) {
 const uid=(await rowsNow(chat,[row]))?.get(row)?.uid;
 if(!uid) return;
 // A session opened again on another link meanwhile carries its Turns over to a new record (chats.mjs newChat).
 const now=chatOf(chat.conversation)??chat;
 if(now.rows.get(turn)!==row) { const end=endedAs(now,turn); if(end?.row===row) end.uid=uid; return; }
 now.uids.set(turn,uid);
 // A reader told of the message already is told again, now with its uid: the page keeps one copy for each Turn.
 const sent=now.events.findLast((/** @type {any} */ event)=>event.kind==='sent'&&event.turn===turn);
 if(sent) add(now,{turn,kind:'sent',text:sent.text,...(sent.via?{via:sent.via}:{}),...(sent.files?{files:sent.files}:{})});
}

/** The row that holds now the message a row was told for: itself, or the one the Engine wrote it on since. A message a cut
 * took, or one the plugin could not answer for, keeps the row it was told by. @param {any} chat @param {number} row
 * @returns {Promise<number>} */
export const rowNow=async(chat,row)=>(await rowsNow(chat,[row]))?.get(row)?.row??row;
