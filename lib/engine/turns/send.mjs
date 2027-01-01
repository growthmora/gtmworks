import { randomUUID } from 'node:crypto';
import { imagesAfter } from '../../attachments.mjs';
import { queuedRow } from '../../queued-rows.mjs';
import { referencesIn } from '../../reference-text.mjs';
import { withoutAttachedContext } from '../../team-chat-words.mjs';
import { chatOf, nextWrite } from './chats.mjs';
import { add, endOf } from './events.mjs';
import { checkServedModel, takeMoved } from './model.mjs';
import { letDroppedGo, noteRepeat, sentWords, watchQueued } from './dropped.mjs';
import { joinedWith } from './joined.mjs';
import { keepRow, personMessages } from './message-rows.mjs';
import { clearStrayImages } from './references.mjs';
import { holdRetry } from './retry.mjs';
import { call, NotSent, ready, Refused } from './socket.mjs';
import { asksFor } from './told.mjs';

// Sending and queueing (#1753): a person's message as the Conversation's next Turn, named before it is sent, and the
// Engine's row of it.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// Read in the pinned Engine's code, not run by the probe: prompt.submit's `queued: true` (contracts/prompt_voice.py,
// session_auto_continue.py _handle_busy_submit) is the Desktop's own queue drain. Without it a message sent while a Turn
// runs is taken by the Engine's busy mode, whose default redirects the running Turn; with it the message waits in the
// Engine's own queue and runs after (ADR 0046 item 4: the queue is the Engine's). session.create's `idempotency_key`
// (contracts/sessions.py) answers a create asked again with the session it made the first time.
// shortcut: a Turn is named by the send that started it in the order the Engine begins them (`waiting`); a Turn the
// Engine begins that no send of this process asked for takes the next send's name.

// How long a message whose answer was lost waits for its Turn to begin before its name is let go: past the tries above.
// A test shortens it.
export const lostAnswer={wait:90000};
// The Conversation's submits one at a time (#1501): a retry stages its images again and submits under it, and a send
// waits for it, so a send never takes the images a retry let go of. A gate the goal holds from before is removed first
// (goal-gates.mjs, #5553): the Engine would run it at the Turn's end. @param {any} chat @param {()=>Promise<any>} run
export function oneSubmit(chat,run) { const ungated=async()=>{ if(chat.gating) await chat.gating; return run(); }; const next=(chat.submitting??Promise.resolve()).then(ungated,ungated); chat.submitting=next.catch(()=>{}); return next; }
// The images staged on the Engine for the next submit, named as the given send's Turn (#1501), so a rate limit's retry
// stages them again. Only a send takes them: a Skill's or /plan's message is sent with sendTurn too, and a Turn that begins
// on its own (a queued one) never takes images staged for a later message. @param {any} chat @param {string} turn
export function tookImages(chat,turn) { if(chat.staged.length) { chat.images.set(turn,chat.staged); chat.staged=[]; } }
// The files staged before a message the Engine took (or may have) are that message's: the same file staged again later is
// written again, as that later message's own copy. @param {any} chat
function sentFiles(chat) { chat.unsentFiles.clear(); }
// A send whose answer was lost (the socket dropped, or no answer in time): the Engine may have taken it, and a message
// sent again would run twice, as the socket's submit carries no key. It is taken as started; its name waits for the
// Turn's start, which the socket plays back once it opens again, and is let go if no Turn begins by then. While a Turn
// runs, the Engine's queue may still hold it: it is let go only once no Turn has run for that long.
// Let go, it ends failed with its own cause (`lost`, #1940), apart from a Turn that failed on the Engine: the page then
// reads the session, and offers to send the words again when the session holds no row of them.
export function answerLost(chat,turn,end={}) {
 // Kept with the Conversation, so a process that takes it over waits for it too (#4494, handover.mjs).
 chat.lost.set(turn,end);
 const forget=()=>{
  if(!chat.waiting.includes(turn)) { chat.lost.delete(turn); return; }
  if(chat.turn) { setTimeout(forget,lostAnswer.wait).unref?.(); return; }
  endLost(chat,turn,end);
 };
 setTimeout(forget,lostAnswer.wait).unref?.();
}
/** A send whose Turn will never begin, its name let go and ended `lost`. @param {any} chat @param {string} turn @param {object} [end] */
export function endLost(chat,turn,end={}) {
 chat.lost.delete(turn); chat.waiting=chat.waiting.filter((/** @type {string} */ each)=>each!==turn); chat.rowHooks?.delete(turn);
 endOf(chat,turn,'failed',{cause:'lost',...end});
}
// The Turns named by sends the Engine has not begun, ended: it will never begin them, so a page following one stops
// waiting and reads the session.
// The Engine's row of a queued message, read from the session as its Turn begins: the newest of the person's messages with its
// words. A stop of that Turn waits for the read (`rowRead`, stop.mjs), so the stopped Turn's end names the row (#1739); one that
// ends on its own first may go without it.
// A row is the message sent when it holds its words exactly, or, for a message that carried images, those words and then
// only the lines the Engine writes for them (probe part 18; imagesAfter, lib/attachments.mjs, #5653). What the Engine read of its
// references, which it writes between the two as the Turn begins (#4633), is left out (#5190).
/** A row's words without the lines after them that name the given staged images. @param {string} row @param {string[]} images */
export function withoutImages(row,images) { const given=(/** @type {string} */ path)=>images.includes(path); return imagesAfter(row,{turns:given,runs:given})?.words??row; }
/** @param {string} row @param {SentWords} sent */
export const sentAs=(row,{text,images})=>{
 if(row===text) return true;
 if(!row.startsWith(`${text}\n`)) return false;
 const after=row.slice(text.length); const rest=(images?imagesAfter(after,{turns:()=>true})?.words:undefined)??after;
 return withoutAttachedContext(`${text}${rest}`,referencesIn(text).map(reference=>reference.raw))===text;
};
// One whose answer was lost (`lost`) may never have been written, and an older message may hold the same words: it is only the
// newest of the person's messages, and only while no other Turn is known by that row (#4542).
/** @typedef {{text:string,images:boolean,lost?:boolean}} SentWords */
// How many pages of 50 rows are read back for it: a message is among the session's newest rows as its Turn begins.
const rowPages=10;
/** Whether the session was read. @param {any} chat @param {string} turn @param {SentWords} sent @returns {Promise<boolean>} */
async function readRow(chat,turn,sent) {
 let known=false;
 /** Whether the messages read so far say which is the Turn's, or that none is. @param {any[]} messages */
 const named=messages=>{
  const own=messages.filter(message=>!queuedRow(message));
  if(!own.length) return false;
  if(!sent.lost&&joinedWith(chat,turn,sent,own,sentAs)) return true;
  const found=(sent.lost?own.slice(-1):own).findLast(message=>typeof message.text==='string'&&sentAs(message.text,sent));
  const row=Number(found?.row_id);
  if(!Number.isSafeInteger(row)||row<=0||sent.lost&&anotherTurns(chat,turn,row)) return !!sent.lost;
  keepRow(chat,turn,row); known=true;
  return true;
 };
 const read=await personMessages(chat,named,rowPages);
 if(read&&sent.lost&&!known) chat.rowHooks.delete(turn);
 return !!read;
}
/** @param {any} chat @param {string} turn @param {number} row */
const anotherTurns=(chat,turn,row)=>[...chat.rows].some(([each,held])=>each!==turn&&held===row)||chat.events.some(event=>event.kind==='end'&&event.turn!==turn&&event.row===row);
/** @param {any} chat @param {string} turn @param {SentWords} sent */
export function rowOf(chat,turn,sent) {
 const reading={turn,read:/** @type {Promise<unknown>} */(sent.lost?lostRow(chat,turn,sent):readRow(chat,turn,sent))};
 chat.rowRead=reading;
 void reading.read.finally(()=>{ if(chat.rowRead===reading) chat.rowRead=null; });
}
// The waits between the tries at the row of a message whose answer was lost: about the minute a dropped socket is opened
// again for (socket.mjs), as the drop that lost the answer may lose the read too.
const lostRowTries=[0,500,2000,5000,15000,30000];
/** @param {any} chat @param {string} turn @param {SentWords} sent */
async function lostRow(chat,turn,sent) {
 for(const wait of lostRowTries) {
  if(wait) await new Promise(resolve=>{ setTimeout(resolve,wait).unref?.(); });
  const held=chatOf(chat.conversation); if(!held) return;
  // A socket waiting to be opened again is left to its own wait.
  if(!held.link.timer&&await ready(held.link)&&await readRow(held,turn,sent)) return;
 }
 chatOf(chat.conversation)?.rowHooks.delete(turn);
}
// With `before`, only the sends written to the socket before that point (`written`) are let go: one written after the
// Engine's stop reaches it after the stop, which did not clear it, and it runs. `cause` may be a function of the Turn's name.
export const letGo=(chat,outcome,before=Infinity,cause=undefined)=>{
 const gone=chat.waiting.filter(turn=>(chat.sent.get(turn)??0)<before);
 chat.waiting=chat.waiting.filter(turn=>!gone.includes(turn));
 for(const turn of gone) {
  const why=typeof cause==='function'?cause(turn):cause;
  chat.rowHooks?.delete(turn); endOf(chat,turn,outcome,why?{cause:why}:{});
 }
};
/**
 * A person's message as the Conversation's next Turn, on the session `openTurns` opened. While a Turn runs, the Engine
 * queues it and runs it after (`queued`). `turn` names the Turn it starts, as the events name it. The images staged on
 * the session for it (attachReference) go with it, a queued one included: the Engine claims them at the send.
 * The Engine's row of the message is answered (`row`) when it wrote one at once.
 * `idle` (#1500): a message from the queue above the box goes only while no Turn of the Conversation runs, waits to
 * begin or waits for a rate limit's reset (`busy`), so the Engine never queues it and never merges two into one Turn.
 * `rerun` (#5897): the words are a message's the session already holds (Try again), so while a Turn runs or waits to begin, which
 * answers it, nothing is sent and that Turn is named (`running`).
 * `stray` (#1761): the session may hold an image staged for no message, which could not be let go: nothing is sent.
 * `words` (#1589): what the person typed, where `text` carries the references staged for it or the Engine's own question
 * for images alone, so another page draws their message as they sent it. `via` (#2135): the Outside assistant it was sent
 * through, kept beside the words for the live line, so an open page draws the mark without waiting for the session's read.
 * `modelGone` (#2103): no switched-on provider serves the session's or the Agent's model, so nothing is sent.
 * `offer` (#2103, #4996): reads what the Company's switched-on Providers offer, and whether one is switched off, from the
 * server's provider-models read. The switch is asked for every session on its Agent's model, what they offer only for the others
 * and where that switch is off (#5014).
 * `own` (#4510): the Agent's profile, as the send read it beside opening the session.
 * `key` (#2755): the send's own key, made by the page: kept beside the Turn it starts, put on every event of that Turn, and let
 * go with its end. It is never sent to the Engine.
 * `onRow(row,uid)` (#3903, #4482), for who wrote the message: called with the Engine's row of it if that is learned after this
 * answer (a queued send whose Turn begins, or one whose answer was lost; a row this answer names is the caller's to take), and
 * again with the message's own uid once the plugin tells it.
 * `person` (#5081): whose message it is, told when it is answered (told.mjs).
 * `carries` (#5173): the board and the Tasks and nodes the text carries, for the live line as `via` is.
 * @param {{conversation:string,text:string,words?:string,person?:string,idle?:boolean,rerun?:boolean,offer?:import('./model.mjs').Offer,own?:import('../models.mjs').OwnProfile,via?:string,key?:string,onRow?:(row:number,uid?:string)=>unknown,carries?:import('../../carried-boards.mjs').BoardCarried[]}} sent
 * `moved` (#5604): the session was moved to its Agent's model for this message, and from which.
 * @returns {Promise<{state:'started'|'queued',turn:string,row?:number,moved?:import('./model.mjs').Moved}|{state:'running',turn:string}|{state:'notOpen'|'unreachable'|'busy'|'stray'}|{state:'modelGone',cause:'noModel'|'model'}>}
 */
export async function sendTurn({conversation,text,words,person,idle=false,rerun=false,offer,own,via,key,onRow,carries}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 const dropped=letDroppedGo(chat); if(dropped) await dropped;
 if(idle&&turnBusy(chat)) return {state:'busy'};
 // A retry waiting for its reset is held while the check reads: it must not fire and send while this message may replace
 // it. Refused, for no served model or by the Engine, it is released at its reset; taken, it is let go, and this message
 // runs now, once a retry staging its images again has let them go.
 const retry=holdRetry(chat);
 // A limit held for the person's press is not armed while the message is admitted (#2520, #2669): it may replace that
 // limit. The hold lasts through the check, the clearing of stray images and the submit, until the message waits as the
 // Conversation's next Turn (which itself refuses a press) or was refused, and is let go on every return and failure.
 chat.checking=(chat.checking??0)+1;
 let held=true; const admitted=()=>{ if(held) { held=false; chat.checking-=1; } };
 try {
  let served;
  try { served=await checkServedModel(chat,{offer,own}); }
  catch(error) { retry.release(); throw error; }
  if(served.state==='gone') { retry.release(); return {state:'modelGone',cause:served.cause}; }
  // The retry this message replaces ends only once the Engine took the message (#4197): one refused, or never sent, leaves the
  // person's earlier message to be retried at its reset, as they were told it would be.
  let sent;
  try { sent=await oneSubmit(chat,()=>idle&&turnBusy(chat)?{state:'busy'}:rerun&&turnRuns(chat)?{state:'running',turn:chat.turn??chat.waiting[0]}:submitTurn(chat,text,words,via,key,admitted,onRow,person,carries)); }
  catch(error) { retry.release(); throw error; }
  if(sent.state!=='started'&&sent.state!=='queued') { retry.release(); return sent; }
  retry.end();
  return {...sent,...takeMoved(chat)};
 } finally { admitted(); }
}
// A person's message as the Conversation's other pages read it at once (#1589): one line held in memory, as the reply's
// words are, until the Engine's own row of it is read. Nothing of it is stored, and it names no sender: only the
// Conversation's own person reads its Turns. `files` names the images staged with it, read before the send since a Turn
// that ends at once lets them go. `at` (#5220): when it was handed over, so a page opened later says when it was sent. `via` (#2135) is the Outside assistant it came through, drawn as the message's mark.
/** @param {any} chat @param {string} turn @param {{text:string,at:number,words?:string,files?:string[],via?:string,carries?:import('../../carried-boards.mjs').BoardCarried[]}} sent */
export function toldSent(chat,turn,{text,at,words,files=[],via,carries=[]}) {
 add(chat,{turn,kind:'sent',at,text:words??text,...(via?{via}:{}),...(files.length?{files}:{}),...(carries.length?{carries}:{})});
}
/** Whether a Turn of the Conversation runs or waits to begin. @param {any} chat */
export const turnRuns=chat=>!!chat.turn||chat.waiting.length>0;
/** The same, or one waits for its rate limit's reset. @param {any} chat */
export const turnBusy=chat=>turnRuns(chat)||!!chat.retry;
/** @param {any} chat @param {string} text @param {string} [words] @param {string} [via] @param {string} [key]
 * @param {()=>void} [admitted] lets the hold on a press go once the message waits as the next Turn
 * @param {(row:number,uid?:string)=>unknown} [onRow] told the row when it is learned after the answer, and then its uid @param {string} [person] @param {import('../../carried-boards.mjs').BoardCarried[]} [carries] */
async function submitTurn(chat,text,words,via,key,admitted,onRow,person,carries) {
 if(!chat.attached||!chat.link.socket) return {state:'notOpen'};
 // The images staged for it are its own alone (#1761): a stray one is let go first, or nothing goes. The socket is looked
 // at again after that wait.
 if(!await clearStrayImages(chat,chat.staged)) return {state:'stray'};
 if(!chat.attached||!chat.link.socket) return {state:'notOpen'};
 const turn=`t-${randomUUID()}`; const at=Date.now();
 // Named before it is sent: the Turn's first event may come before the answer. The images staged go with it.
 chat.waiting.push(turn); chat.sent.set(turn,nextWrite()); tookImages(chat,turn);
 // Waiting as the next Turn, it refuses a press itself; a Turn that ends before the submit's answer may offer one at once.
 admitted?.();
 if(key) chat.keys.set(turn,key);
 asksFor(chat,turn,person);
 const images=chat.images.has(turn);
 const files=(chat.images.get(turn)??[]).map(path=>String(path).split('/').at(-1)).filter(Boolean);
 sentWords(chat,turn,{text,images});
 try {
  chat.unanswered=turn;
  const answer=await call(chat.link,'prompt.submit',{session_id:chat.live,text,queued:true}).finally(()=>{ chat.unanswered=null; });
  sentFiles(chat);
  toldSent(chat,turn,{text,at,words,files,via,carries});
  const row=Number(answer?.user_row_id);
  if(!Number.isSafeInteger(row)||row<=0) {
   if(typeof onRow==='function') chat.rowHooks.set(turn,onRow);
   if(answer?.status==='queued'&&chat.waiting.includes(turn)) chat.queuedText.set(turn,{text,images});
   // Forwarded to the gateway's queue behind a Turn of its own this socket is not told of (a Kanban wake, #2882,
   // tui_gateway/owner_forward.py): it waits until its own Turn begins, and no read draws it running before then.
   if(answer?.forwarded===true&&chat.waiting.includes(turn)) (chat.forwarded??=new Set()).add(turn);
   if(answer?.status==='queued') { noteRepeat(chat,turn); void watchQueued(chat,turn); }
   return {state:answer?.status==='queued'?'queued':'started',turn};
  }
  keepRow(chat,turn,row);
  // Set only once keepRow has told the row's readers: the caller records the row this answer names, and the hook the uid.
  if(typeof onRow==='function') chat.rowHooks.set(turn,onRow);
  return {state:answer?.status==='queued'?'queued':'started',turn,row};
 } catch(error) {
  // Never sent, or refused by the Engine: nothing was started, and the same message may be sent again.
  if(error instanceof NotSent||error instanceof Refused) { chat.waiting=chat.waiting.filter(each=>each!==turn); chat.sent.delete(turn); chat.queuedText.delete(turn); chat.keys.delete(turn); chat.askers.delete(turn); return {state:'unreachable'}; }
  sentFiles(chat);
  toldSent(chat,turn,{text,at,words,files,via,carries});
  // Its row is read by its words as its Turn begins, as a queued message's is (#4542), or now where the Turn began before the
  // answer was lost. One let go meanwhile (a stop) never began, and has no row to tell.
  const waits=chat.waiting.includes(turn); const lost={text,images,lost:true};
  if(waits||chat.events.some(event=>event.kind==='turn'&&event.turn===turn)) {
   if(typeof onRow==='function') chat.rowHooks.set(turn,onRow);
   if(waits) chat.queuedText.set(turn,lost); else rowOf(chat,turn,lost);
  }
  answerLost(chat,turn);
  return {state:'started',turn};
 }
}
