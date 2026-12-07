import { randomUUID } from 'node:crypto';
import { chatOf, nextWrite } from './chats.mjs';
import { ended, endOf } from './events.mjs';
import { stageImage } from './references.mjs';
import { attach, attaching } from './resume.mjs';
import { answerLost, oneSubmit, withoutImages } from './send.mjs';
import { call, callTime, NotSent, ready, Refused } from './socket.mjs';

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
 * milliseconds); when its retry is scheduled, the retry's name and when it is sent (`retry`). A retry cancelled ends
 * stopped with the same cause. A Turn the Engine's restart cut says that (`cause` restarted), with no reset. A steer's
 * Turn the Engine refused after it was carried on says that (`cause` refused, #1847): it never began.
 * @typedef {{cause?:'rateLimit'|'restarted'|'refused',resetsAt?:number,retry?:{turn:string,at:number}}} TurnLimit */

// The longest wait a retry is scheduled for: a timer's own limit, as Desktop's (a monthly window's reset is too far).
const retryMost=2**31-1;
// The Engine's codes of a provider's rate limit (agent/error_classifier.py), as Desktop's retry at the reset reads them.
const rateLimits=new Set(['rate_limit','upstream_rate_limit']);

// A Turn the Engine ended on an error. One a provider's rate limit ended, with a reset still ahead and the person's row
// known (the end's persisted_turn names it, else its send did), has its retry scheduled then; its end says both, and names
// that row, which the send's answer may not have told yet when the Turn ends at once.
export function failed(chat,payload) {
 const surface=payload.error_surface&&typeof payload.error_surface==='object'?payload.error_surface:{};
 if(!rateLimits.has(surface.code)) { ended(chat,'failed'); return; }
 const resets=Number(surface.resets_at);
 const resetsAt=Number.isFinite(resets)&&resets>0?Math.round(resets*1000):undefined;
 const named=Number(payload.persisted_turn?.user_row_id);
 const row=Number.isSafeInteger(named)&&named>0?named:chat.rows.get(chat.turn);
 const wait=resetsAt===undefined?0:resetsAt-Date.now();
 // A message queued behind it runs next: the retry would no longer answer the last message. A retry a rate limit ended
 // again is not retried once more: the person sends it again, or not.
 const again=chat.retries.delete(chat.turn);
 if(row===undefined||wait<=0||wait>retryMost||chat.waiting.length||again) { ended(chat,'failed',{cause:'rateLimit',...(resetsAt!==undefined?{resetsAt}:{})},row); return; }
 // The images the failed try went with go with the retry too: the Engine handed them to that submit only.
 const retry={turn:`t-${randomUUID()}`,at:/** @type {number} */(resetsAt),row,images:chat.images.get(chat.turn)??[],timer:/** @type {any} */(null),held:false,holds:0};
 schedule(chat,retry);
 // One a Regenerate still holds is let go: the Engine took that Regenerate's Turn, which this end is (#1931).
 cancelRetry(chat);
 chat.retry=retry;
 ended(chat,'failed',{cause:'rateLimit',resetsAt,retry:{turn:retry.turn,at:retry.at}},row);
}
// The retry's timer set for its reset, at once when that has passed. Fired on the chat that holds the Conversation then:
// one opened again on another link carries the retry (openOnce). @param {any} chat @param {any} retry
function schedule(chat,retry) {
 retry.timer=setTimeout(()=>{ const now=chatOf(chat.conversation); if(now) void fire(now,retry); },Math.max(0,retry.at-Date.now()));
 retry.timer.unref?.();
}
// Images a retry staged again and did not send, let go so the next send does not take them. @param {any} chat @param {string[]} paths
async function letGoOf(chat,paths) { for(const path of paths) await call(chat.link,'image.detach',{session_id:chat.live,path}).catch(()=>{}); }
// A scheduled retry let go before it was sent: by Stop, or by a message sent meanwhile. Its name ends stopped.
export function cancelRetry(chat) {
 const retry=chat.retry; if(!retry) return false;
 clearTimeout(retry.timer); chat.retry=null;
 endOf(chat,retry.turn,'stopped',{cause:'rateLimit',resetsAt:retry.at},retry.row);
 return true;
}
/** A Regenerate's hold on the scheduled retry (#1931): while it reads the session and sends its cut, the retry stays the
 * Conversation's and its timer is paused, so it neither fires nor ends. `take` holds the retry scheduled now (one a Turn
 * the Regenerate stopped left too); `end` ends the held retry stopped, as Cancel does, once the Engine has taken the
 * Regenerate's submit; `release` schedules it again at its reset, or at once when that has passed, when the Regenerate
 * started no Turn. A retry let go meanwhile (Stop, a message sent) is neither ended again nor scheduled again.
 * @param {any} chat */
export function holdRetry(chat) {
 /** @type {Set<any>} */
 const held=new Set();
 const take=()=>{ const retry=chat.retry; if(!retry||retry.held) return; clearTimeout(retry.timer); retry.timer=null; retry.held=true; retry.holds++; held.add(retry); };
 /** @param {(retry:any)=>void} then */
 const settle=then=>{ for(const retry of held) { retry.held=false; if(chat.retry===retry) then(retry); } held.clear(); };
 take();
 return {take,end:()=>settle(()=>cancelRetry(chat)),release:()=>settle(retry=>schedule(chat,retry))};
}
/** The Conversation's scheduled retry let go before a message stages an image (#1501): the image goes with the session's
 * next prompt.submit, which a retry fired meanwhile would be. True when one was let go. @param {{conversation:string}} held */
export const letRetryGo=({conversation})=>{ const chat=chatOf(conversation); return chat?cancelRetry(chat):false; };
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
  const history=await call(chat.link,'session.history',{session_id:chat.live});
  if(!current()) return;
  const messages=Array.isArray(history?.messages)?history.messages:[];
  const at=messages.findIndex(message=>message?.role==='user'&&Number(message.row_id)===row);
  // The cut takes every row after the person's: a message the session gained since (a Run on it, another client) is not
  // the retry's to take, and the person sends theirs again, or not.
  if(at<0||typeof messages[at].text!=='string'||messages.slice(at+1).some(message=>message?.role==='user')) { give(); return; }
  // The row ends in the `@image:` lines the Engine wrote for the images it carried (probe line 18.18): those are staged
  // again below and written again by the Engine, so the words go without them.
  const words=withoutImages(messages[at].text,retry.images);
  const first=!messages.slice(0,at).some(message=>message?.role==='user');
  // The images the failed try carried are staged again by their path on the Engine (image.attach), and the retry
  // submitted, while no other submit of the Conversation goes: a send meanwhile lets the retry go and waits for it to let
  // its images go (letRetryGo, oneSubmit), so it never takes them.
  const answer=await oneSubmit(chat,async()=>{
   /** @type {string[]} */
   const restaged=[];
   for(const path of retry.images) {
    if(!current()) break;
    const staged=await stageImage(chat.link,chat.live,'image.attach',{path},callTime,path).catch(()=>null);
    if(staged?.attached!==true) { await letGoOf(chat,restaged); give(); return null; }
    restaged.push(path);
   }
   if(!current()) { await letGoOf(chat,restaged); return null; }
   // Sent in the same tick as it stops being the scheduled retry: a send after it reaches the Engine after the cut.
   // Its words kept by name as a queued send's are: its Turn's start reads the new row by them, its answer lost or not.
   chat.retry=null; chat.waiting.push(turn); chat.sent.set(turn,nextWrite()); chat.retries.add(turn); chat.queuedText.set(turn,{text:words,images:restaged.length>0});
   if(restaged.length) chat.images.set(turn,restaged);
   try { return {sent:await call(chat.link,'prompt.submit',{session_id:chat.live,text:words,truncate_before_row_id:row,confirm_truncate:true,...(first?{confirm_empty_truncate:true}:{})})}; }
   catch(error) {
    // Refused or never sent: nothing runs, and the images it staged again are let go so the next message goes without
    // them. Sent and its answer lost: the Engine may run it, as a send's.
    if(error instanceof NotSent||error instanceof Refused) { await letGoOf(chat,restaged); give(); } else answerLost(chat,turn,{cause:'rateLimit',resetsAt:retry.at});
    return null;
   }
  });
  if(!answer) return;
  const again=Number(answer.sent?.user_row_id);
  if(Number.isSafeInteger(again)&&again>0&&(chat.waiting.includes(turn)||chat.turn===turn)) chat.rows.set(turn,again);
 } catch { give(); }
}
/** The retry of the Conversation's last Turn, scheduled at its rate limit's reset and not sent yet: its name and when it
 * is sent (epoch milliseconds); null when none waits. @param {string} conversation @returns {{turn:string,at:number}|null} */
export const scheduledRetry=conversation=>{ const retry=chatOf(conversation)?.retry; return retry?{turn:retry.turn,at:retry.at}:null; };
