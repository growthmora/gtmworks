import { randomUUID } from 'node:crypto';
import { chatOf, nextWrite } from './chats.mjs';
import { findMessage, keepRow } from './message-rows.mjs';
import { checkServedModel } from './model.mjs';
import { clearStrayImages } from './references.mjs';
import { holdRetry } from './retry.mjs';
import { answerLost, oneSubmit, tookImages } from './send.mjs';
import { stopTurn } from './stop.mjs';
import { call, NotSent, Refused } from './socket.mjs';
import { asksFor } from './told.mjs';

// Regenerate and edit (#1504): the Conversation run again from one of the person's messages, Hermes Desktop's way.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// The pinned Engine's way (docs/engine-probes/conversation-socket.md, part 11, lines 19.x), as Desktop's chat sends it
// (apps/desktop use-prompt-actions/rewind.ts, runRewindSubmit): one prompt.submit that cuts the session before the
// person's row (`truncate_before_row_id`, with `confirm_truncate`) and sends the words as a new Turn. Regenerate sends
// the last message's own words; an edit sends the new words for an earlier one, and what came after it is gone from the
// session and from what the model is asked next. The Engine refuses a cut while a Turn runs (4009, "session busy"), a
// stopped one until its end comes too (19.8–19.10), and never queues one; so, as Desktop does, the running Turn is
// stopped first, and the cut is sent once the Engine has ended it, so the person's change is never dropped. The rows
// the cut drops the Engine only marks not active, and nothing on its socket makes one the session's again (19.3): there
// is no earlier version to go back to here (written on #1460 for Omar).

// How long a stopped Turn has to end before the cut gives up: past the Engine's own interrupt, which ended in under 5 s.
const quietWithin=30000;
// The Engine's codes: a session busy with a Turn, and a row no longer in the session.
const busy=4009; const gone=4018;

/** Until the chat's next event, or `until`. @param {any} chat @param {number} until */
const nextChange=(chat,until)=>new Promise(resolve=>{
 const done=()=>{ chat.listeners.delete(done); clearTimeout(timer); resolve(undefined); };
 const timer=setTimeout(done,Math.max(0,Math.min(until-Date.now(),1000))); timer.unref?.();
 chat.listeners.add(done);
});
// No Turn runs and none waits to begin: the running one stopped and ended. False when it did not by `until`, or a stop
// could not reach the Engine.
/** @param {any} chat @param {number} until */
async function quiet(chat,until) {
 for(;;) {
  if(!chat.turn&&!chat.waiting.length) return true;
  if(Date.now()>until) return false;
  if(chat.turn&&chat.stopping?.turn!==chat.turn&&await stopTurn({conversation:chat.conversation})==='unreachable') return false;
  await nextChange(chat,until);
 }
}

/**
 * The Conversation run again from the person's message on the Engine's row `row`: its session cut before that row and
 * `text` sent as the next Turn, named before it is sent as a send's is (`turn`), on the session `openTurns` opened. A
 * Turn running is stopped first. A retry waiting for a rate limit's reset is held while this reads and sends (#1931): it
 * is let go once the Engine has taken the cut, as this answers the Conversation now, and scheduled again when no Turn
 * started.
 * The images staged on the session for it go with it, as a send's. `missing` is a row the session no longer holds (an
 * earlier cut took it, or another tab's), checked before anything is stopped and again after; `busy` a Turn that did not
 * end in time after its stop. `latest` (Regenerate) runs again the person's last message only: a message of theirs the
 * session holds after it (sent from another tab since the page drew it) is never cut for it, and the row is `missing`.
 * `modelGone` (#2103): no switched-on provider serves the session's or the Agent's model, so nothing is cut or sent.
 * `offer` (#2103, #4996): reads what the Company's switched-on Providers offer, and whether one is switched off.
 * `onRow` is told the message's new row once it is learned, and then its uid, as a send's is (#4482).
 * `person`: whose message it is now, as a send's (#5081).
 * @param {{conversation:string,row:number,text:string,person?:string,latest?:boolean,key?:string,offer?:import('./model.mjs').Offer,onRow?:(row:number,uid?:string)=>unknown}} rerun
 * `stray`: the session may hold an image staged for no message, which could not be let go (#1761).
 * @returns {Promise<{state:'started',turn:string,row?:number}|{state:'notOpen'|'missing'|'busy'|'unreachable'|'stray'}|{state:'modelGone',cause:'noModel'|'model'}>}
 */
export async function rerunTurn({conversation,row,text,person,latest=false,offer,key,onRow}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 const retry=holdRetry(chat);
 /** @type {Awaited<ReturnType<typeof cutAndSend>>|undefined} */
 let done;
 try { done=await oneSubmit(chat,()=>cutAndSend(chat,row,text,latest,retry.take,offer,key,onRow,person)); return done; }
 finally { if(done?.state==='started') retry.end(); else retry.release(); }
}
/** The person's message on the Engine's row `row` in the session as it is now: where it is, and what a cut before it
 * drops. `row` in the answer is the one that holds the message now, which the cut names: the Engine may have written it on
 * another since the page drew it, before the Turn was stopped or while it was (#4477). @param {any} chat @param {number} row @param {boolean} latest */
async function target(chat,row,latest) {
 /** @type {any} */
 let history;
 try { history=await call(chat.link,'session.history',{session_id:chat.live}); } catch { return {state:/** @type {const} */('unreachable')}; }
 const messages=Array.isArray(history?.messages)?history.messages:[];
 const {at,row:now}=await findMessage(chat,messages,row);
 const deep=at>=0&&messages.slice(at+1).some(message=>message?.role==='user');
 if(at<0||latest&&deep) return {state:/** @type {const} */('missing')};
 // A cut that leaves no message of the person's, and one that drops later messages of theirs, each ask their own consent
 // (19.4–19.6, 15.5): the person gave it by pressing Regenerate or Rerun on that message.
 return {state:/** @type {const} */('found'),row:now,first:!messages.slice(0,at).some(message=>message?.role==='user'),deep};
}
/** `take` holds a retry scheduled since the Regenerate began too (holdRetry's take).
 * @param {any} chat @param {number} row @param {string} text @param {boolean} latest @param {()=>void} take
 * @param {import('./model.mjs').Offer} [offer]
 * @param {string} [key] @param {(row:number,uid?:string)=>unknown} [onRow] @param {string} [person]
 * @returns {Promise<{state:'started',turn:string,row?:number}|{state:'missing'|'busy'|'unreachable'|'stray'}>} */
async function cutAndSend(chat,row,text,latest,take,offer,key,onRow,person) {
 const until=Date.now()+quietWithin;
 // A row already gone (another tab ran it again, and its Turn may be running now) stops nothing.
 const before=await target(chat,row,latest);
 if(before.state!=='found') return {state:before.state};
 if(!await quiet(chat,until)) return {state:chat.attached&&chat.link.socket?'busy':'unreachable'};
 // A Turn that hit a rate limit while it was stopped left a retry at its reset: held too, as this answers the Conversation
 // instead once its cut is taken.
 take();
 const found=await target(chat,row,latest);
 if(found.state!=='found') return {state:found.state};
 // A session a provider no longer serves is moved to the Agent's model once the row is still there to cut (#2103); when
 // not even that is served, nothing is cut or sent. A rejected row or a busy Turn moved no model.
 const served=await checkServedModel(chat,{offer});
 if(served.state==='gone') return {state:'modelGone',cause:served.cause};
 // The images staged for it are its own alone (#1761): a stray one is let go first, or nothing is cut or sent.
 if(!await clearStrayImages(chat,chat.staged)) return {state:'stray'};
 let {first,deep,row:cut}=found;
 const turn=`t-${randomUUID()}`;
 tookImages(chat,turn);
 const images=chat.images.has(turn);
 for(;;) {
  // Named before it is sent: the Turn's first event may come before the answer. Its words are kept as a queued send's
  // are, so its start reads the new row by them whether or not the answer comes.
  chat.waiting.push(turn); chat.sent.set(turn,nextWrite()); chat.queuedText.set(turn,{text,images});
  // The send's key rides on the Turn's events as a send's does (#2755); the Engine is never told it.
  if(key) chat.keys.set(turn,key);
  if(onRow) chat.rowHooks.set(turn,onRow);
  asksFor(chat,turn,person);
  try {
   const answer=await call(chat.link,'prompt.submit',{session_id:chat.live,text,truncate_before_row_id:cut,confirm_truncate:true,
    ...(first?{confirm_empty_truncate:true}:{}),...(deep?{confirm_deep_truncate:true}:{})});
   const written=Number(answer?.user_row_id);
   if(!Number.isSafeInteger(written)||written<=0) return {state:'started',turn};
   keepRow(chat,turn,written);
   return {state:'started',turn,row:written};
  } catch(error) {
   if(!(error instanceof NotSent||error instanceof Refused)) { answerLost(chat,turn); return {state:'started',turn}; }
   chat.waiting=chat.waiting.filter(each=>each!==turn); chat.sent.delete(turn); chat.queuedText.delete(turn); chat.keys.delete(turn); chat.rowHooks.delete(turn); chat.askers.delete(turn);
   // A Turn that began between the quiet and the cut (a Turn the Engine began itself, a sub-agent's answer) is stopped
   // and the cut sent again once it ended.
   // The session is read again before the cut is sent again: a message written meanwhile (another tab's, another client
   // of the Engine's) changes what the cut drops, and Regenerate never drops one.
   if(error instanceof Refused&&error.code===busy&&Date.now()<until) {
    // A row gone since the cut was refused (another tab ran it again) stops nothing: nothing will be sent, so the Turn
    // that refused the cut is not ended. Only a row still there is worth stopping it for.
    const still=await target(chat,row,latest);
    if(still.state!=='found') { chat.images.delete(turn); return {state:still.state}; }
    if(await quiet(chat,until)) {
     take();
     const again=await target(chat,row,latest);
     if(again.state==='found') { first=again.first; deep=again.deep; cut=again.row; continue; }
     chat.images.delete(turn);
     return {state:again.state};
    }
   }
   chat.images.delete(turn);
   return {state:error instanceof Refused&&error.code===gone?'missing':error instanceof Refused&&error.code===busy?'busy':'unreachable'};
  }
 }
}
