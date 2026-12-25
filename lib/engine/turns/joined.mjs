import { add, endOf } from './events.mjs';
import { keepRow } from './message-rows.mjs';
import { askerOf } from './told.mjs';

// The messages the Engine ran as one Turn (#5168): it takes every message that waits when a Turn ends, and writes them as one
// row, a blank line between them (docs/engine-probes/conversation-socket.md 24.9). Each was sent under a Turn's name of its
// own here, and the first of them names the one that began: the others are answered by it, and end with it.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {import('./send.mjs').SentWords} SentWords */

/** The Turn that began holds these messages too, when the row it began with says so. Answers whether it does.
 * @param {any} chat @param {string} turn the Turn that began @param {SentWords} sent its own message
 * @param {any[]} own the person's rows as the session's history holds them now, those that wait left out @param {(row:string,sent:SentWords)=>boolean} sentAs */
export function joinedWith(chat,turn,sent,own,sentAs) {
 const row=own.at(-1); const id=Number(row?.row_id);
 if(typeof row?.text!=='string'||!Number.isSafeInteger(id)||id<=0) return false;
 let text=sent.text; let images=sent.images; const others=/** @type {string[]} */([]);
 for(const next of chat.waiting) {
  const words=/** @type {SentWords|undefined} */(chat.queuedText.get(next));
  if(!words) return false;
  text=`${text}\n\n${words.text}`; images||=words.images; others.push(next);
  if(!sentAs(row.text,{text,images})) continue;
  keepRow(chat,turn,id);
  for(const each of others) {
   // Its person is told of the answer once, by the Turn that gives it.
   if(askerOf(chat,each)===askerOf(chat,turn)) chat.askers.delete(each);
   // Who wrote the row is the first message's to say.
   chat.rowHooks.delete(each); keepRow(chat,each,id);
   chat.waiting=chat.waiting.filter((/** @type {string} */ waits)=>waits!==each); chat.sent.delete(each); chat.queuedText.delete(each);
   // The Turn may have ended before its row was read: its messages then end as it did.
   const end=chat.turn===turn?null:chat.events.findLast((/** @type {any} */ event)=>event.kind==='end'&&event.turn===turn);
   if(end) endOf(chat,each,end.outcome); else { (chat.joined??=new Map()).set(each,turn); add(chat,{turn:each,kind:'joined'}); }
  }
  return true;
 }
 return false;
}
/** The messages a Turn held beside its own end as it does, before it. @param {any} chat @param {string} turn @param {'done'|'stopped'|'failed'} outcome */
export function joinedEnd(chat,turn,outcome) {
 for(const [each,into] of [...chat.joined??[]]) if(into===turn) { chat.joined.delete(each); endOf(chat,each,outcome); }
}
