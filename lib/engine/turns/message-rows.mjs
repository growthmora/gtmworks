import { sentText } from '../../sent-ask.mjs';
import { readRowsBack, readRowsNow } from '../sessions.mjs';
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
 if(!chat.link||!chat.stored) return null;
 const read=await readRowsNow({...chat.link.connection,profile:chat.profile},chat.stored,rows);
 return read.state==='found'?read.rows:null;
}

/** The Engine's row of a Turn's message, kept until the Turn ends, with its uid once the plugin tells it. A Turn that ended
 * before its row was known has its end named by it, so a read of it by name tells which message it leaves with no reply
 * (#1511, #1589). @param {any} chat @param {string} turn @param {number} row */
export function keepRow(chat,turn,row) {
 if(chat.waiting.includes(turn)||chat.turn===turn) chat.rows.set(turn,row);
 else { const end=endedAs(chat,turn); if(end&&end.row===undefined) end.row=row; }
 // A retry's name kept its message's uid until the Engine wrote the words as a new message.
 chat.uids.delete(turn);
 tellRow(chat,turn,row);
 void learnUid(chat,turn,row);
}
/** The one that keeps who wrote a Turn's message (`onRow`, kept for the Turn in `rowHooks`) told its row, and then its uid
 * with it once that is known (#4482), which is the last it is told.
 * @param {any} chat @param {string} turn @param {number} row @param {string} [uid] */
function tellRow(chat,turn,row,uid) {
 const hook=chat.rowHooks.get(turn);
 if(typeof hook!=='function') return;
 if(uid) chat.rowHooks.delete(turn);
 // A write that fails leaves the message going.
 Promise.resolve().then(()=>hook(row,uid)).catch(()=>{});
}
/** @param {any} chat @param {string} turn */
const endedAs=(chat,turn)=>chat.events.findLast((/** @type {any} */ event)=>event.kind==='end'&&event.turn===turn);
// The waits between the tries at a uid the plugin did not answer for: a message left without one is drawn twice once its row moves.
const tries=[500,2000,5000];
/** @param {any} chat @param {string} turn @param {number} row */
async function learnUid(chat,turn,row) {
 let read=await rowsNow(chat,[row]);
 for(const wait of tries) {
  if(read) break;
  await new Promise(resolve=>{ setTimeout(resolve,wait).unref?.(); });
  // A Turn that ended meanwhile, or a chat opened again on another link, is asked for on the record held now.
  const held=chatOf(chat.conversation); if(!held) return;
  read=await rowsNow(held,[row]);
 }
 const uid=read?.get(row)?.uid;
 // A session opened again on another link meanwhile carries its Turns over to a new record (chats.mjs newChat).
 const now=chatOf(chat.conversation)??chat;
 if(!uid) { now.rowHooks.delete(turn); return; }
 tellRow(now,turn,row,uid);
 // A rate limit can end the Turn before this answer: the retry it scheduled, or offers, is of the same message.
 if(now.retry?.row===row) { now.retry.uid=uid; now.uids.set(now.retry.turn,uid); }
 if(now.limited?.row===row) now.limited.uid=uid;
 if(now.rows.get(turn)!==row) { const end=endedAs(now,turn); if(end?.row===row) end.uid=uid; return; }
 now.uids.set(turn,uid);
 // A reader told of the message already is told it has a uid now, the message itself being told once.
 if(now.events.some((/** @type {any} */ event)=>event.kind==='sent'&&event.turn===turn)) add(now,{turn,kind:'uid'});
}

// A row the Engine writes as the person's to tell the Agent something: its socket never lists one (`_is_display_hidden_marker`,
// tui_gateway/session_history.py).
const notice=/^\s*\[System:/;
/** The messages written as the person's in the Conversation's session as it is now, oldest first, each with its row and what they
 * sent (`text`): read from the newest page back until `enough(messages)`, or the session's start (#5444). Null when the
 * session cannot be read. @param {any} chat @param {(messages:any[])=>boolean} enough @param {number} [most] how many pages at most
 * @returns {Promise<any[]|null>} */
export async function personMessages(chat,enough,most) {
 if(!chat.link||!chat.stored) return null;
 const own=(/** @type {any[]} */ rows)=>rows.flatMap(row=>{
  if(row?.role!=='user'||row.display_kind==='hidden') return [];
  // `display_content` is what the person typed where the Engine withheld the prompt and stored a line of its own.
  const words=typeof row.display_content==='string'?row.display_content:row.content;
  return typeof words==='string'&&notice.test(words)?[]:[{...row,row_id:row.id,text:typeof words==='string'?sentText(row,words):undefined}];
 });
 const read=await readRowsBack({...chat.link.connection,profile:chat.profile},chat.stored,rows=>enough(own(rows)),most);
 return read.state==='found'?own(read.rows):null;
}
/** The person's message a row was told for, in the session as it is now: the row that holds it (itself, or the one the Engine
 * wrote it on since), what they sent, whether it is their first there, and whether a message of theirs stands after it (`deep`).
 * With `latest`, one that is not their newest is missing.
 * @param {any} chat @param {number} row @param {boolean} latest
 * @returns {Promise<{state:'found',row:number,text:string|undefined,first:boolean,deep:boolean}|{state:'missing'|'unreachable'}>} */
export async function findMessage(chat,row,latest) {
 const told=(await rowsNow(chat,[row]))?.get(row);
 if(told&&told.row===null) return {state:'missing'};
 // Known by its uid too: the Engine may write it on another row again before the pages are read.
 const same=(/** @type {any} */ message)=>message.row_id===(told?.row??row)||!!told&&message.message_uid===told.uid;
 const at=(/** @type {any[]} */ messages)=>messages.findIndex(same);
 // Whether one stands before it is known once one is read there.
 const read=()=>personMessages(chat,messages=>latest&&messages.length>0&&!same(messages.at(-1))||at(messages)>0);
 let messages=await read();
 // The Engine holds the row, and a compaction between two pages can move it past the read: read once more.
 if(messages&&!latest&&told&&at(messages)<0) messages=await read();
 if(!messages) return {state:'unreachable'};
 const place=at(messages); const deep=place>=0&&place<messages.length-1;
 if(place<0||latest&&deep) return {state:'missing'};
 return {state:'found',row:messages[place].row_id,text:messages[place].text,first:place===0,deep};
}
