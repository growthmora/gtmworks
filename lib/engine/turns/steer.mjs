import { randomUUID } from 'node:crypto';
import { chatOf, nextChange } from './chats.mjs';
import { add, starting } from './events.mjs';
import { watchQueued } from './dropped.mjs';
import { answerLost, toldSent } from './send.mjs';
import { call, NotSent, Refused } from './socket.mjs';
import { asksFor } from './told.mjs';

// Steer (#1499): a person's words sent into the Conversation's running Turn with the Engine's own steer (session.steer,
// docs/engine-probes/conversation-socket.md section 2), so the Agent reads them after its current Step and goes on in the
// new direction without being stopped. Where each concern of the Conversation lives: docs/conversation-code.md.
//
// The Engine says nothing on the socket when a steer lands: it writes the words as a row of the person's own after the
// tool's answer (`display_kind: steer`, line 2.3) and the Turn goes on answering them. So the holder tells where a steer
// is from the Turn's own events, as one of the Conversation's events (`steer`):
// - `waiting` once the Engine took it;
// - `landed` at the next Step that ends in the same Turn: the Engine puts a steer after the next tool's answer. It puts one
//   taken after a tool's end there too, before it asks the model again, which only gtmworks's plugin says
//   (gtmworks-plugin/steers.py);
// - `next` when the Turn ends with no Step left for it to follow: the Engine then keeps it as one more message, behind
//   those already queued, and runs them all as one Turn (v1.1.0 tui_gateway/prompt_turn.py `_run_post_turn_followups`):
//   alone it is a Turn named by the steer's id, behind a queued message it is part of that message's (joined.mjs);
// - `merged` for each steer but the first of several left so: the Engine holds them as one message, a line each
//   (agent/interrupt_control.py), so they are one Turn, told under the first with all their words, and one row after a Step;
// - `dropped` when the Turn is stopped or cut first: the Engine's stop clears what was steered with it.

/** @typedef {{id:string,text:string,words:string,turn:string,files?:string[],carries?:import('../../carried-boards.mjs').BoardCarried[],person?:string,uncertain?:boolean,taken?:boolean,untold?:boolean}} HeldSteer */

/**
 * The person's words sent into the Conversation's running Turn, named `turn`: only that Turn, while it runs, takes them.
 * `words` (#2136): what the person said, where `text` is what the Engine is sent, which an Outside assistant's mark heads;
 * the readers' lines draw the words, and the Engine's own row of the steer is read back with the mark taken off.
 * `key` (#4235): the page's name for this steer. One already taken under it, or on its way, is answered with that steer, also
 * after its Turn ended, so asking again after a lost answer never gives the Agent the words twice.
 * `files` (#5168): the names of the files and images it carries, which `text` names already (lib/conversation-references.mjs
 * prepareSteer), for the page to draw with the words.
 * `carries` (#5173): the board and the Tasks and nodes it carries, told the same way.
 * `person` (#5081): whose words they are, told of the Turn they become when no Step is left for them to follow.
 * @param {{conversation:string,turn:string,text:string,words?:string,files?:string[],carries?:import('../../carried-boards.mjs').BoardCarried[],person?:string,key?:string}} steer
 * @returns {Promise<{state:'steered',steer:string}|{state:'notRunning'|'unreachable'}>}
 */
export async function steerTurn({key,...steer}) {
 const chat=chatOf(steer.conversation);
 if(!key||!chat) return await steerOnce(steer);
 const before=chat.steered.get(key); if(before) return await before;
 const going=steerOnce(steer); chat.steered.set(key,going);
 if(chat.steered.size>steersKept) chat.steered.delete(chat.steered.keys().next().value);
 // Not taken, the key is free: the person's next press steers.
 const answer=await going; if(answer.state!=='steered') chat.steered.delete(key);
 return answer;
}
const steersKept=20;
/** Whether a steer went under this key, so its answer can be read though its Turn ended. @param {string} conversation @param {string|undefined} key */
export const steeredBefore=(conversation,key)=>!!key&&!!chatOf(conversation)?.steered.has(key);

// How long a steer waits for the Turn it names to begin, its Agent still starting (#4455): the person is offered Steer from
// the moment their message is sent, and was told the reply had already ended.
const beginsWithin=30000;

/** @param {{conversation:string,turn:string,text:string,words?:string,files?:string[],carries?:import('../../carried-boards.mjs').BoardCarried[],person?:string}} steer @returns {Promise<{state:'steered',steer:string}|{state:'notRunning'|'unreachable'}>} */
async function steerOnce({conversation,turn,text,words=text,files=[],carries=[],person}) {
 const chat=chatOf(conversation);
 for(const until=Date.now()+beginsWithin;chat&&starting(chat)===turn;await nextChange(chat,until))
  if(!chat.attached||!chat.link.socket||Date.now()>=until) return {state:'unreachable'};
 if(!chat?.turn||chat.turn!==turn) return {state:'notRunning'};
 if(!chat.attached||!chat.link.socket) return {state:'unreachable'};
 /** @type {HeldSteer} */
 const held={id:`s-${randomUUID()}`,text,words,turn,...(files.length?{files}:{}),...(carries.length?{carries}:{}),...(person?{person}:{})};
 // Held before it is sent: the Step it lands after may end before the Engine's answer comes.
 chat.steering.push(held);
 // Not taken: the steer leaves the holder. One its Turn's end already carried to the next Turn is taken back there too, and
 // that Turn ends failed, as a queued send the Engine never began does (`answerLost`): no Turn stays named that the Engine
 // never begins, and every reader that follows it gets its end (#1837, #1847). The words stay in the person's box, as the
 // refusal is the steer's answer.
 const forget=()=>{
  chat.steering=chat.steering.filter(/** @param {HeldSteer} each */each=>each!==held);
  if(!chat.waiting.includes(held.id)) return;
  chat.waiting=chat.waiting.filter(/** @param {string} each */each=>each!==held.id); chat.queuedText.delete(held.id);
  add(chat,{turn:held.id,kind:'end',outcome:'failed',cause:'refused'});
 };
 try {
  const answer=await call(chat.link,'session.steer',{session_id:chat.live,text});
  // The Engine runs no Turn now: the Turn named ended while the steer was on its way.
  if(answer?.status!=='queued') { forget(); return {state:'notRunning'}; }
  held.taken=true; tellSent(chat,held);
  // Taken while the Engine folds the earlier messages into a summary (#5168): it answers the same, and keeps the words as a
  // message that waits, behind any other, never for the Turn's next Step (tui_gateway/methods_session_interrupt.py `_queue_correction`).
  if(chat.compacting&&chat.steering.includes(held)) {
   chat.steering=chat.steering.filter(/** @param {HeldSteer} each */each=>each!==held);
   carriedOn(chat,held); chat.waiting.push(held.id); void watchQueued(chat,held.id);
   return {state:'steered',steer:held.id};
  }
 } catch(error) {
  // Never sent, or refused by the Engine: nothing was steered.
  if(error instanceof NotSent||error instanceof Refused) { forget(); return {state:'unreachable'}; }
  // An answer lost on the way leaves it held, as the Engine may have taken it: the Turn's own events then say where it
  // went. Carried to the next Turn, its name waits for that Turn as a queued send's does, and is let go if none begins
  // (#1837): never sent again, as the Engine may hold it.
  held.uncertain=true; tellSent(chat,held);
  if(chat.waiting.includes(held.id)) answerLost(chat,held.id);
 }
 if(chat.steering.includes(held)) add(chat,{turn,kind:'steer',steer:told(held,'waiting')});
 return {state:'steered',steer:held.id};
}

/** The Engine puts every steer it holds into the running Turn, at a Step's end or as its plugin says, so each one it took
 * lands there, and the oldest, whose answer may still be on its way. @param {any} chat */
export function steerLands(chat) {
 const landed=chat.steering.filter(/** @param {HeldSteer} each */each=>each.turn===chat.turn).filter((/** @type {HeldSteer} */ each,/** @type {number} */ at)=>!at||each.taken);
 if(!landed.length) return;
 chat.steering=chat.steering.filter(/** @param {HeldSteer} each */each=>!landed.includes(each));
 for(const held of landed) add(chat,{turn:held.turn,kind:'steer',steer:told(held,'landed')});
}

/** The running Turn ends: a steer still waiting is carried on by the Engine (`carried`), behind the messages queued
 * meanwhile, or let go with a Turn that was stopped or cut. @param {any} chat @param {boolean} carried */
export function steersAtEnd(chat,carried) {
 const left=chat.steering.filter(/** @param {HeldSteer} each */each=>each.turn===chat.turn);
 if(!left.length) return;
 chat.steering=chat.steering.filter(/** @param {HeldSteer} each */each=>each.turn!==chat.turn);
 const next=carried?asOne(chat,left):left;
 if(carried) chat.waiting.push(...next.map(/** @param {HeldSteer} each */each=>each.id));
 for(const held of next) {
  if(carried) carriedOn(chat,held); else add(chat,{turn:held.turn,kind:'steer',steer:told(held,'dropped')});
  // One whose answer was lost may never have reached the Engine: its name is let go if its Turn does not begin (#1837).
  if(carried&&held.uncertain) answerLost(chat,held.id);
 }
}
/** The steers the Engine took and holds at a Turn's end are one message to it, a line each: the first becomes it, with all
 * their words and what they carry, and the others leave the Turn. @param {any} chat @param {HeldSteer[]} left */
function asOne(chat,left) {
 const [first,...more]=left.filter(each=>each.taken);
 if(!more.length) return left;
 for(const held of more) add(chat,{turn:held.turn,kind:'steer',steer:told(held,'merged')});
 const all=[first,...more];
 const files=all.flatMap(each=>each.files??[]); const carries=all.flatMap(each=>each.carries??[]);
 Object.assign(first,{text:all.map(each=>each.text).join('\n'),words:all.map(each=>each.words).join('\n'),...(files.length?{files}:{}),...(carries.length?{carries}:{})});
 return left.filter(each=>!more.includes(each));
}
/** What the readers are told of a steer. @param {HeldSteer} held @param {import('./events.mjs').TurnSteer['state']} state */
const told=(held,state)=>({id:held.id,text:held.words,state,...(held.files?{files:held.files}:{}),...(held.carries?{carries:held.carries}:{})});
/** The steer is a message of the next Turn, whose row is read from the session's history as it begins, as a queued
 * message's is, and told as one is, so the copy a page drew gives way to that row, also when it begins with another.
 * @param {any} chat @param {HeldSteer} held */
function carriedOn(chat,held) {
 chat.queuedText.set(held.id,{text:held.text,images:false}); asksFor(chat,held.id,held.person);
 add(chat,{turn:held.turn,kind:'steer',steer:told(held,'next')});
 held.untold=true; tellSent(chat,held);
}
/** A steer carried on is told as a sent message once the Engine took it, or its answer was lost: one still waiting for its
 * answer at its Turn's end may be refused, and is then no message (#5646). One let go meanwhile never began, and is not told.
 * @param {any} chat @param {HeldSteer} held */
function tellSent(chat,held) {
 if(!held.untold||!held.taken&&!held.uncertain) return;
 held.untold=false;
 // One that ran with a message before it ended with that message's row; one let go ended with neither a start nor a row.
 const own=chat.events.filter((/** @type {any} */ event)=>event.turn===held.id);
 if(own.some((/** @type {any} */ event)=>event.kind==='end'&&event.row===undefined)&&!own.some((/** @type {any} */ event)=>event.kind==='turn')) return;
 toldSent(chat,held.id,{at:Date.now(),text:held.words,files:held.files,carries:held.carries});
 // It began with the message before it already (joined.mjs): told again, now that the readers hold its message.
 if(chat.joined?.has(held.id)) add(chat,{turn:held.id,kind:'joined'});
}
