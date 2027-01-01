import { holds } from '../../holding.mjs';
import { beginsTurn, queuedRow } from '../../queued-rows.mjs';
import { sameMessage } from '../../conversation-same-message.mjs';
import { chatOf } from './chats.mjs';
import { personMessages } from './message-rows.mjs';
import { runningSessions } from './resume.mjs';
import { endLost, lostAnswer, sentAs } from './send.mjs';

// A message the Engine answered `queued` and never queued (#5897): words alone that are the running Turn's own message it drops
// (docs/engine-probes/conversation-socket.md, 24), with the same answer as for one that waits and no row written. Its name
// would be the Conversation's open Turn with no end, and the next Turn would take it.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The names watched for each Conversation this process holds. @type {WeakMap<object,Set<string>>} */
const watched=new WeakMap();
/** The words each message this process sent was sent with, while it waits or its Turn runs, and the Turn whose words a queued one repeats.
 * @type {WeakMap<object,{words:Map<string,{text:string,images:boolean}>,repeats:Map<string,string>}>} */
const sentBy=new WeakMap();
// How long a Turn that began or ended on the Engine may take to be heard here, past a read of the session.
const heardWithin=1000;
const rest=(/** @type {number} */ ms)=>new Promise(resolve=>{ setTimeout(resolve,ms).unref?.(); });
// A process that takes the Conversation over watches it there (handover.mjs); one forwarded behind the gateway's own Turn (#2882)
// waits on, as this socket is not told of that Turn.
const waits=(/** @type {any} */ chat,/** @type {string} */ turn)=>chatOf(chat.conversation)===chat&&chat.waiting.includes(turn)&&!chat.forwarded?.has(turn)&&!chat.lost.has(turn);
/** The names watched that still wait. @param {any} chat */
const left=chat=>[...watched.get(chat)??[]].filter(turn=>waits(chat,turn));
/** Whether the Engine says now that it runs nothing on the session, asked anew: an answer kept may be from before the last Turn's end.
 * @param {any} chat */
async function idleNow(chat) {
 if(!holds()||!chat.attached) return false;
 chat.link.active=null;
 const running=await runningSessions(chat.link.connection);
 return !!running&&!running.has(chat.stored)&&!chat.turn;
}

/** Whether the session says that the Engine dropped the message: the Turn that runs answers a message of the same words, and none that waits
 * holds them. Anything less sure is left to the limit below. @param {any} chat @param {string} turn @param {string} running */
async function droppedFor(chat,turn,running) {
 const words=chat.queuedText.get(turn);
 if(!words||words.images) return false;
 // Read only where the two may be the same: the words each was sent with are told apart first.
 const sentWith=(/** @type {string} */ name)=>chat.events.findLast((/** @type {any} */ event)=>event.kind==='sent'&&event.turn===name)?.text;
 const before=sentWith(running); if(before!==undefined&&before!==sentWith(turn)) return false;
 const messages=await personMessages(chat,found=>found.some(beginsTurn));
 const own=messages?.findLast(beginsTurn);
 if(typeof own?.text!=='string'||!sentAs(own.text,words)) return false;
 if(messages?.some(message=>queuedRow(message)&&typeof message.text==='string'&&`\n\n${message.text}\n\n`.includes(`\n\n${words.text}\n\n`))) return false;
 // A row not known to be the running Turn's may be this message's own, begun a moment ago: its start would be heard by then.
 if(!sameMessage({row:own.row_id,uid:own.message_uid},{row:chat.rows.get(running),uid:chat.uids.get(running)})) await rest(heardWithin);
 return chat.turn===running;
}

/** A message the Engine answered `queued` is watched until it begins, so it never waits for ever: it ends `lost`, as one whose answer was
 * lost does (send.mjs), once the session says the Engine dropped it, or once no Turn has run for as long as that one waits and the
 * Engine runs none. @param {any} chat @param {string} turn */
export async function watchQueued(chat,turn) {
 const names=watched.get(chat)??new Set(); watched.set(chat,names.add(turn));
 let asked=null;
 while(waits(chat,turn)) {
  const running=chat.turn;
  // Asked once of each Turn that runs while it waits: the one it was sent behind may not have begun here yet.
  if(running&&running!==asked) {
   asked=running;
   if(await droppedFor(chat,turn,running).catch(()=>false)&&waits(chat,turn)) endLost(chat,turn);
   continue;
  }
  const quiet=()=>!chat.turn&&Date.now()-(chat.lastAt??0)>=lostAnswer.wait;
  // All of them at once: the end of one counts as the chat's last activity, and the others would wait the limit out again.
  if(quiet()&&await idleNow(chat)&&quiet()) for(const each of left(chat)) endLost(chat,each);
  else await rest(Math.min(heardWithin,lostAnswer.wait));
 }
 names.delete(turn);
}

/** The words a message goes to the Engine with, held until its Turn is over. @param {any} chat @param {string} turn @param {{text:string,images:boolean}} sent */
export function sentWords(chat,turn,sent) {
 const held=sentBy.get(chat)??{words:new Map(),repeats:new Map()}; sentBy.set(chat,held);
 for(const map of [held.words,held.repeats]) for(const each of map.keys()) if(each!==chat.turn&&!chat.waiting.includes(each)) map.delete(each);
 held.words.set(turn,sent);
}
/** As the Engine answers `queued`: whether the message repeats the Turn that runs, begun here or about to. @param {any} chat @param {string} turn */
export function noteRepeat(chat,turn) {
 const held=sentBy.get(chat); const first=chat.waiting[0];
 const running=chat.turn??(first!==turn&&!chat.queuedText.has(first)?first:null);
 const own=held?.words.get(turn), its=running&&held?.words.get(running);
 if(held&&own&&its&&!own.images&&!its.images&&own.text===its.text) held.repeats.set(turn,running);
}
/** As the Engine begins a Turn: the repeats of the Turn before it that come first are ended, so the Turn takes its own message's name
 * though the session was not read yet. Messages run as one Turn (joined.mjs) have other words than each, so they say nothing.
 * @param {any} chat */
export function skipRepeats(chat) {
 const repeats=sentBy.get(chat)?.repeats; if(!repeats?.size||chat.events.some((/** @type {any} */ event)=>event.kind==='joined')) return;
 for(let first=chat.waiting[0];first&&waits(chat,first)&&repeats.has(first)&&!chat.waiting.includes(repeats.get(first));first=chat.waiting[0]) endLost(chat,first);
}

/** Before another message is sent with no Turn running: the watched ones the Engine holds no more are ended first, or the new one's Turn
 * would take their name. A queue that is there begins as the Turn before it ends. Null, with nothing to wait for, when none is: the
 * send then holds a limit in its own first moment (send.mjs, #2669). @param {any} chat @returns {Promise<void>|null} */
export function letDroppedGo(chat) {
 if(chat.turn||!left(chat).length) return null;
 return (async()=>{
  await rest(Math.max(0,heardWithin-(Date.now()-(chat.lastAt??0))));
  if(await idleNow(chat)) for(const turn of left(chat)) endLost(chat,turn);
 })();
}
