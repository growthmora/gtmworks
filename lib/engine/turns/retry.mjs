import { randomUUID } from 'node:crypto';
import { chatOf, nextWrite } from './chats.mjs';
import { ended, endOf } from './events.mjs';
import { findMessage, keepRow } from './message-rows.mjs';
import { checkServedModel } from './model.mjs';
import { clearStrayImages, letImageGo, stageImage } from './references.mjs';
import { attach, attaching } from './resume.mjs';
import { answerLost, oneSubmit, withoutImages } from './send.mjs';
import { goalView } from './shelf.mjs';
import { call, callTime, NotSent, ready, Refused } from './socket.mjs';
import { askerOf, asksFor, passAsker } from './told.mjs';
import { modelFailure } from '../../model-failure.mjs';
import { standingTurn } from '../../standing-turn.mjs';
import { begins, phase } from '../../holding.mjs';
import { held } from '../../open-turns.mjs';
import { moveConversationWriter, writerMaySend } from '../../conversation-writers.mjs';

// The rate limit's retry (#1493, #1753): a Turn a provider's rate limit ended, sent again at the reset the Engine named.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// A Turn a provider's rate limit ended, whose reset the Engine named (error_surface.resets_at on its message.complete,
// section 15 of the probe), is retried at that reset (#1493), as Hermes Desktop's chat retries it (apps/desktop
// assistant-message.tsx ScheduledRetryAction): the same call as its Retry, a prompt.submit that cuts the session before the
// person's message and sends its words again, so the Conversation holds them once. Desktop holds that timer in its window;
// here this process holds it, so the retry goes on with the person's page closed, as the Turn would have. Until it is
// sent, the retry is the Conversation's open Turn, named before it begins as a send is: Stop cancels it with nothing sent,
// and a message the person sends meanwhile lets it go, as Desktop's stops firing once its message is no longer the last.
// shortcut: a retry waiting when this process stops is not scheduled again by the next one: the Engine runs no Turn for
// it, so the resume at start (#1486) finds none, and the Conversation shows the limit with Try again.

/** A Turn that ended on a provider's rate limit says so (`cause`) with the reset the Engine named (`resetsAt`, epoch
 * milliseconds); when its retry is scheduled, the retry's name and when it is sent (`retry`); when the reset is a day or
 * more away, no retry is scheduled and the Turn says it may be (`armable`, #2520). A retry cancelled ends
 * stopped with the same cause. A Turn the Engine's restart cut says that (`cause` restarted), with no reset. A steer's
 * Turn the Engine refused after it was carried on says that (`cause` refused, #1847): it never began. A Turn whose model
 * call no retry can fix names that cause as a Run's end does (#422, #457, #642; lib/model-failure.mjs), with the
 * usage's reset when every account ran out (`resetsAt`), since every Conversation runs on the socket (#1511).
 * @typedef {{cause?:'rateLimit'|'restarted'|'refused'|'noModel'|'credit'|'key'|'model'|'access',resetsAt?:number,retry?:{turn:string,at:number},armable?:true}} TurnLimit */

// The longest wait a retry is scheduled for: a timer's own limit, as Desktop's (a monthly window's reset is too far).
const retryMost=2**31-1;
// A reset this far away is not waited for unasked (#2520): a retry armed on its own would spend the allowance the moment it
// comes back, days after the person stopped looking. Its Turn says it may be armed, and the person's press arms it.
const farReset=24*60*60*1000;
// How long after the reset a retry is sent (#1953).
const resetMargin=1000;
/** Whether the message's writer may still send, asked at the reset (#4324): the wait can outlast their Role, their place in
 * the Company or their sight of the Agent. And the record of who that is, moved to the row the message is sent again on
 * (#4482). A test answers both in the database's place. */
export const retryWriter={maySend:writerMaySend,moved:moveConversationWriter};
/** Whether the Company switched an account of a Provider off, and what those switched on offer an Agent, asked at the reset
 * too (#4988): one switched off while the retry waited is not paid for it, whichever process sends it. Null when unread. The
 * modules are imported as they are asked, since they import the Turns themselves. A test answers both in the database's place. */
export const retryOffer={
 off:async(/** @type {string} */ company,/** @type {string} */ provider)=>{
  const {providerSwitchOff,serverAccessReader}=await import('../../provider-models.mjs');
  const reader=await serverAccessReader(company);
  return reader?providerSwitchOff(reader,company,provider):null;
 },
 offered:async(/** @type {{company:string,profile:string}} */ at)=>(await import('../../conversation-start.mjs')).offeredAtReset(at)};
/** Told the row, and then the uid, of a message sent again: who wrote it goes with it from the message it was (#4482). Its
 * `from` goes with the Turn to a process that takes it over before that is known (handover.mjs).
 * @param {string} conversation @param {{row:number,uid?:string}} from */
export const movedWriter=(conversation,from)=>Object.assign((/** @type {number} */ row,/** @type {string|undefined} */ uid)=>retryWriter.moved({conversation,from,to:{row,uid}}),{from});
// The Engine's codes of a provider's rate limit (agent/error_classifier.py), as Desktop's retry at the reset reads them.
export const rateLimits=new Set(['rate_limit','upstream_rate_limit']);

// A Turn the Engine ended on an error. One a provider's rate limit ended, with a reset still ahead and the person's row
// known (the end's persisted_turn names it, else its send did), has its retry scheduled then; its end says both, and names
// that row, which the send's answer may not have told yet when the Turn ends at once. Any other error names the cause a
// retry cannot fix when the Engine's words say one (no provider, credit, key, model, usage ran out), as a Run's end does.
export function failed(chat,payload) {
 const surface=payload.error_surface&&typeof payload.error_surface==='object'?payload.error_surface:{};
 if(!rateLimits.has(surface.code)) {
  // The Engine's error code is read too: a Codex account that cannot use the model ends one on model_entitlement (#2103).
  const why=modelFailure([payload.text,payload.error,surface.code].filter(text=>typeof text==='string').join('\n'));
  // A relative reset counts from when the Engine said it: one replayed after a reconnect was said earlier, at a time not
  // kept, so its reset is not told rather than told late.
  ended(chat,'failed',why?{cause:why.cause,...(why.resetsIn&&!chat.replaying?{resetsAt:Date.now()+why.resetsIn*1000}:{})}:undefined);
  return;
 }
 const resets=Number(surface.resets_at);
 const resetsAt=Number.isFinite(resets)&&resets>0?Math.round(resets*1000):undefined;
 const named=Number(payload.persisted_turn?.user_row_id);
 const row=Number.isSafeInteger(named)&&named>0?named:chat.rows.get(chat.turn);
 const wait=resetsAt===undefined?0:resetsAt-Date.now();
 // A message queued behind it runs next: the retry would no longer answer the last message. A retry a rate limit ended
 // again is not retried once more: the person sends it again, or not.
 const again=chat.retries.delete(chat.turn);
 // A Team chat's Turn is a Member's message the watch only follows: no retry is sent from it, and none is held for a press.
 // A Turn the Engine began itself is no person's message to send again. Only a goal's next step is, while the goal is
 // active: a loop runs again by itself, and the Engine refuses a cut at the row of a background process's end.
 const unasked=chat.goal?.state!=='active'&&chat.events.some(event=>event.kind==='turn'&&event.turn===chat.turn&&event.self);
 if(row===undefined||wait<=0||wait>retryMost||chat.waiting.length||again||unasked||chat.team) { ended(chat,'failed',{cause:'rateLimit',...(resetsAt!==undefined?{resetsAt}:{})},row); return; }
 // A reset a day or more away is held for the person's press (`armRetry`), not scheduled: what the retry needs is kept.
 if(wait>=farReset) {
  chat.limited={at:/** @type {number} */(resetsAt),row,uid:chat.uids.get(chat.turn),images:chat.images.get(chat.turn)??[],asker:askerOf(chat,chat.turn)};
  // One a Regenerate still holds is let go first, as a near limit's is, so its end never replaces this one (#2520).
  cancelRetry(chat);
  ended(chat,'failed',{cause:'rateLimit',resetsAt,armable:true},row);
  return;
 }
 // The images the failed try went with go with the retry too: the Engine handed them to that submit only.
 const retry=newRetry(/** @type {number} */(resetsAt),row,chat.images.get(chat.turn)??[],chat.uids.get(chat.turn));
 schedule(chat,retry);
 // One a Regenerate still holds is let go: the Engine took that Regenerate's Turn, which this end is (#1931).
 cancelRetry(chat);
 chat.retry=retry;
 // The message is still to be answered: its person is told of the retry's end, not of this one (#5081).
 passAsker(chat,chat.turn,retry.turn);
 ended(chat,'failed',{cause:'rateLimit',resetsAt,retry:{turn:retry.turn,at:retry.at}},row);
}
// A retry not yet scheduled: its name, when it is sent, the person's row and its uid (#4477), and the images the failed try carried.
/** @param {number} at @param {number} row @param {string[]} images @param {string} [uid] */
export const newRetry=(at,row,images,uid)=>({turn:`t-${randomUUID()}`,at,row,uid,images,timer:/** @type {any} */(null),held:false,holds:0});
// The retry's timer set for its reset (a second after it, #1953), at once when that has passed. Fired on the chat that
// holds the Conversation then: one opened again on another link carries the retry (openOnce). @param {any} chat @param {any} retry
export function schedule(chat,retry) {
 // Its end, cancelled or not sent, names the message by its uid too.
 if(retry.uid) chat.uids.set(retry.turn,retry.uid);
 // Sent a second after the reset, which the Engine names to the second, so a provider whose clock is a little behind this
 // host's does not refuse it again (#1953). A timer counts on the process's monotonic clock and can fire before the wall
 // clock, which the reset is read on, reaches its target: it waits out what is left first.
 const arm=ms=>{ retry.timer=setTimeout(atReset,Math.min(ms,retryMost)); retry.timer.unref?.(); };
 const atReset=()=>{
  const left=retry.at+resetMargin-Date.now();
  if(left>0) { arm(left); return; }
  // Only the process that holds sends it (#4494): one asked to give leaves it to the one that takes, or sends it once it
  // holds again (handover.mjs).
  if(phase()!=='holder') { retry.timer=null; return; }
  const now=chatOf(chat.conversation); if(!now) return;
  const sent=begins(); void fire(now,retry).finally(sent);
 };
 arm(Math.max(0,retry.at+resetMargin-Date.now()));
}
// Images a retry staged again and did not send, let go so the next send does not take them; one the Engine could not let
// go leaves the session uncertain (#1761). @param {any} chat @param {string[]} paths
async function letGoOf(chat,paths) { for(const path of paths) await letImageGo(chat,path); }
// A scheduled retry let go before it was sent: by Stop, or by a message sent meanwhile. Its name ends stopped.
export function cancelRetry(chat) {
 const retry=chat.retry; if(!retry) return false;
 clearTimeout(retry.timer); chat.retry=null;
 endOf(chat,retry.turn,'stopped',{cause:'rateLimit',resetsAt:retry.at},retry.row);
 return true;
}
/** The Conversation's scheduled retry let go, with nothing sent, once the Conversation is deleted (#4197): its timer holds words
 * of a session the Engine no longer has. @param {string} conversation */
export const cancelScheduledRetry=conversation=>{ const chat=chatOf(conversation); if(chat) { chat.limited=null; cancelRetry(chat); } };
/** A Regenerate's or a new message's hold on the scheduled retry (#1931, #4197): while it reads the session and sends its cut, the retry stays the
 * Conversation's and its timer is paused, so it neither fires nor ends. `take` holds the retry scheduled now (one a Turn
 * the Regenerate stopped left too); `end` ends the held retry stopped, as Cancel does, once the Engine has taken the
 * Regenerate's submit; `release` schedules it again at its reset, or at once when that has passed, when the Regenerate
 * started no Turn. A retry let go meanwhile (Stop, a message sent) is neither ended again nor scheduled again.
 * @param {any} chat */
export function holdRetry(chat) {
 /** @type {Set<any>} */
 const held=new Set();
 const take=()=>{ const retry=chat.retry; if(!retry||retry.held) return; clearTimeout(retry.timer); retry.timer=null; retry.held=true; retry.holds++; held.add(retry); };
 /** The Conversation may have been opened again on another link since the hold (`openOnce` carries the retry), so what
  * settles is the retry on the chat that holds the Conversation now, never a newer one it replaced.
  * @param {(owner:any,retry:any)=>void} then */
 const settle=then=>{
  const owner=chatOf(chat.conversation);
  for(const retry of held) { retry.held=false; if(owner?.retry===retry) then(owner,retry); }
  held.clear();
 };
 take();
 return {take,end:()=>settle(owner=>cancelRetry(owner)),release:()=>settle((owner,retry)=>schedule(owner,retry))};
}
/** The Conversation's scheduled retry let go before a message stages an image (#1501): the image goes with the session's
 * next prompt.submit, which a retry fired meanwhile would be. Answered once a submit already under way has ended, so a
 * retry's clearing of stray images (#1761) never lets go of the image this message stages next. True when one was let go.
 * @param {{conversation:string}} held @returns {Promise<boolean>} */
export async function letRetryGo({conversation}) {
 const chat=chatOf(conversation); if(!chat) return false;
 const cancelled=cancelRetry(chat);
 await chat.submitting;
 return cancelled;
}
// The retry sent at the reset: the person's words read back from the session by their row, the session cut before that
// row (with the consent to cut to nothing when it is the session's first message) and the words sent again as a Turn
// named by the retry. It stays the Conversation's scheduled retry until the cut is sent, so a Cancel or a new send while
// it reads the session lets it go and nothing is cut. A session that no longer holds the row, an Engine that refuses, or
// one not reached ends it failed.
async function fire(chat,retry) {
 const {turn,row}=retry;
 // A retry a Regenerate holds (holdRetry) goes no further, nor does a fire begun before a hold: the retry is scheduled
 // again if the Regenerate starts no Turn, and that fire goes on from a read made after it.
 const holds=retry.holds;
 const current=()=>chat.retry===retry&&!retry.held&&retry.holds===holds;
 const give=()=>{
  // A fire begun before a hold leaves the retry to the fire after it, which may have sent it under the same name.
  if(retry.holds!==holds) return;
  chat.rowHooks.delete(turn);
  if(current()) chat.retry=null;
  else if(chat.waiting.includes(turn)) chat.waiting=chat.waiting.filter(each=>each!==turn);
  else return;
  // The person's row is still the session's: nothing was cut, and the page offers it again by that row.
  endOf(chat,turn,'failed',{cause:'rateLimit',resetsAt:retry.at},row);
 };
 try {
  if(!current()) return;
  if(!chat.attached||!chat.link.socket) {
   if(!await ready(chat.link)) { give(); return; }
   while(chat.attaching) await chat.attaching.catch(()=>{});
   if(!current()) return;
   if(!chat.attached) await attaching(chat,attach(chat.link,chat));
  }
  if(!current()) return;
  // Its writer may not send any more (#4324): it ends as Stop ends it, with nothing sent. One whose answer cannot be read
  // sends nothing either, and the Conversation keeps its limit with Try again.
  const allowed=await retryWriter.maySend({conversation:chat.conversation,row,...(retry.uid?{uid:retry.uid}:{})});
  if(!current()) return;
  if(allowed===false) { cancelRetry(chat); return; }
  if(allowed!==true) { give(); return; }
  // The session's model may have stopped being served while the retry waited (#2103): it is moved to the Agent's model,
  // or the retry ends with the cause instead of sending a Turn the provider can only refuse. The move is not written once
  // the retry stopped being the Conversation's (`current`), as the read and the catalog takes time. When its
  // Provider's switch cannot be read, nothing is sent, and the Conversation keeps its limit with Try again (#4988).
  const company=held.of.get(chat.conversation)?.company??'';
  const served=await checkServedModel(chat,{still:current,reset:true,offer:{off:provider=>retryOffer.off(company,provider),offered:()=>retryOffer.offered({company,profile:chat.profile})}});
  if(!current()) return;
  if(served.state==='unread') { give(); return; }
  if(served.state==='gone') {
   chat.retry=null;
   endOf(chat,turn,'failed',{cause:served.cause},row);
   return;
  }
  // The row that holds the message now: the Engine may have written the session's rows again since the Turn ended (#4477).
  const found=await findMessage(chat,row,true);
  if(!current()) return;
  // The cut takes every row after the person's: a message the session gained since (a Run on it, another client) is not
  // the retry's to take, and the person sends theirs again, or not.
  if(found.state!=='found'||typeof found.text!=='string') { give(); return; }
  // A goal's next step goes again only if the goal is still active, and a loop's run not at all: a goal paused or cleared,
  // or a loop stopped, while the retry waited asks nothing more of the Agent.
  const began=standingTurn({role:'user',content:found.text});
  if(began) {
   const control=began.kind==='goal'?(await call(chat.link,'session.control.read',{session_id:chat.live}))?.control:null;
   if(!current()) return;
   if(goalView(control?.goal)?.state!=='active') { cancelRetry(chat); return; }
  }
  // The row ends in the `@image:` lines the Engine wrote for the images it carried (probe line 18.18): those are staged
  // again below and written again by the Engine, so the words go without them. So do they without the Engine's line of the Agent's Screen (#5400).
  const words=withoutImages(found.text,retry.images);
  const {row:cut,first}=found;
  // The images the failed try carried are staged again by their path on the Engine (image.attach), and the retry
  // submitted, while no other submit of the Conversation goes: a send meanwhile lets the retry go and waits for it to let
  // its images go (letRetryGo, oneSubmit), so it never takes them.
  const answer=await oneSubmit(chat,async()=>{
   /** @type {string[]} */
   const restaged=[];
   for(const path of retry.images) {
    if(!current()) break;
    const staged=await stageImage(chat,'image.attach',{path},callTime,path).catch(()=>null);
    if(staged?.attached!==true) { await letGoOf(chat,restaged); give(); return null; }
    restaged.push(path);
   }
   if(!current()) { await letGoOf(chat,restaged); return null; }
   // A session that may hold a stray image is cleared of it first, or the retry does not go (#1761); a send that let the
   // retry go meanwhile is looked for again after that wait.
   if(!await clearStrayImages(chat,restaged)) { await letGoOf(chat,restaged); give(); return null; }
   if(!current()) { await letGoOf(chat,restaged); return null; }
   // Sent in the same tick as it stops being the scheduled retry: a send after it reaches the Engine after the cut.
   // Its words kept by name as a queued send's are: its Turn's start reads the new row by them, its answer lost or not.
   chat.retry=null; chat.waiting.push(turn); chat.sent.set(turn,nextWrite()); chat.retries.add(turn); chat.queuedText.set(turn,{text:words,images:restaged.length>0});
   if(restaged.length) chat.images.set(turn,restaged);
   // Who wrote it goes with it to its new row, whether its answer names that row or its Turn's start does (#4482).
   const from={row,uid:retry.uid};
   chat.rowHooks.set(turn,movedWriter(chat.conversation,from));
   try { return {sent:await call(chat.link,'prompt.submit',{session_id:chat.live,text:words,truncate_before_row_id:cut,confirm_truncate:true,...(first?{confirm_empty_truncate:true}:{})})}; }
   catch(error) {
    // Refused or never sent: nothing runs, and the images it staged again are let go so the next message goes without
    // them. Sent and its answer lost: the Engine may run it, as a send's.
    if(error instanceof NotSent||error instanceof Refused) { await letGoOf(chat,restaged); give(); } else answerLost(chat,turn,{cause:'rateLimit',resetsAt:retry.at});
    return null;
   }
  });
  if(!answer) return;
  const again=Number(answer.sent?.user_row_id);
  if(Number.isSafeInteger(again)&&again>0) keepRow(chat,turn,again);
 } catch { give(); }
}
/** The retry of the Conversation's last Turn, scheduled at its rate limit's reset and not sent yet: its name and when it
 * is sent (epoch milliseconds); null when none waits. @param {string} conversation @returns {{turn:string,at:number}|null} */
export const scheduledRetry=conversation=>{ const retry=chatOf(conversation)?.retry; return retry?{turn:retry.turn,at:retry.at}:null; };

/** A rate limit's retry the person arms (#2520): the Conversation's last Turn ended on a limit whose reset is a day or more
 * away, and nothing was scheduled. Pressing Retry schedules it for the reset, as a near limit's is, and the Turn it
 * becomes is the Conversation's open one until it begins. Null when none is held, or the Conversation has moved on (a Turn
 * open, a message waiting or being checked, a retry already scheduled, or `reset` not the held limit's). @param {string} conversation @param {number} [reset] @returns {{turn:string,at:number}|null} */
export function armRetry(conversation,reset=undefined) {
 const chat=chatOf(conversation); const limited=chat?.limited;
 // The reset the person saw is the one armed: a limit a newer Turn ended on is another offer (`reset`, epoch milliseconds).
 if(!chat||!limited||chat.turn||chat.waiting.length||chat.checking||chat.retry||reset!==undefined&&reset!==limited.at) return null;
 const retry=newRetry(limited.at,limited.row,limited.images,limited.uid);
 chat.limited=null;
 schedule(chat,retry);
 chat.retry=retry;
 asksFor(chat,retry.turn,limited.asker);
 return {turn:retry.turn,at:retry.at};
}
/** The reset of the limit a Conversation's last Turn ended on, when its retry waits for the person to arm it (#2520); null
 * when none does. Read again after a reload, which the Turn's own end no longer tells. @param {string} conversation @returns {number|null} */
export const armableRetry=conversation=>{ const chat=chatOf(conversation); return chat&&!chat.turn&&!chat.waiting.length&&!chat.retry?chat.limited?.at??null:null; };
