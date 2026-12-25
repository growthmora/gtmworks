import { asHolder, phase } from '../../holding.mjs';
import { chatOf, held } from '../../open-turns.mjs';

// The person told that their message's Turn ended, or waits for them (#5081): once each, on the browsers they turned on
// (lib/agent-answer-push.mjs), whether or not a page reads the Conversation. Only a Turn a person's message started here is
// told: one the Engine began itself (a goal's next, a background process's end) has no asker.
// Where each concern of the Conversation lives: docs/conversation-code.md.
//
// One process tells, the one that holds (lib/holding.mjs), and an asker goes with the Turn to one that takes over
// (handover.mjs), so a Turn that changes hands is told once. What a process hears while it only follows is the holder's to
// tell; what it hears between the two is told by the one that then holds. shortcut: who asked is in this process's memory
// alone, so a Turn that ran while gtmworks started again is told to nobody, and so is the one end a holder heard and lost as
// it stopped. That is the side to fail on: the chat says it all the same, and a second notification could not be taken back.

/** @typedef {{person:string,told:string[]}} Asker whose message a Turn answers, and the requests of it they were told of */
/** Tells it. A test hears it in the push's place. */
export const teller={tell:async(/** @type {Parameters<typeof import('../../agent-answer-push.mjs').pushAgentAnswer>[0]} */ what)=>(await import('../../agent-answer-push.mjs')).pushAgentAnswer(what)};
/** The Turn `turn`, begun or still waiting, answers this person's message. @param {any} chat @param {string} turn @param {string|undefined} person */
export const asksFor=(chat,turn,person)=>{ if(person) chat.askers.set(turn,/** @type {Asker} */({person,told:[]})); };
/** @param {any} chat @param {string} turn @returns {string|undefined} */
export const askerOf=(chat,turn)=>chat.askers.get(turn)?.person;
/** The message `from` was to answer is `to`'s to answer now, whose end is the one told. @param {any} chat @param {string} from @param {string} to */
export function passAsker(chat,from,to) { asksFor(chat,to,askerOf(chat,from)); chat.askers.delete(from); }

// The Engine restarted in the middle of a Turn and runs it again on its own (resume.mjs): the one it begins next answers the
// same message, so its end is the one told, not the cut one's.
const again='runs again';
/** @param {any} chat */
export const runsAgain=chat=>passAsker(chat,chat.turn,again);

const ends=/** @type {Record<string,'answered'|'failed'|undefined>} */({done:'answered',failed:'failed'});
/** Hears each event of a Conversation as it is added (events.mjs). @param {any} chat @param {any} event */
export function told(chat,event) {
 // A person's message sent first takes its place.
 if(event.kind==='turn'&&chat.askers.has(event.turn)) chat.askers.delete(again);
 else if(event.kind==='turn') passAsker(chat,again,event.turn);
 const asker=/** @type {Asker|undefined} */(chat.askers.get(event.turn));
 if(!asker) return;
 /** @type {'answered'|'waits'|'failed'|undefined} */
 let what; let request='';
 if(event.kind==='end') {
  chat.askers.delete(event.turn);
  // Words the Engine would not take are the person's still, and the page that sent them says so.
  if(event.cause!=='refused') what=ends[event.outcome];
 } else if(event.kind==='asking'&&(event.ask.kind==='question'||event.ask.kind==='permission')&&!asker.told.includes(event.ask.id)) {
  what='waits'; request=event.ask.id; asker.told.push(request);
 }
 const now=phase();
 if(!what||now==='follower'||now==='taking'||now==='page') return;
 const say=what;
 asHolder(()=>{
  // Put off while who holds was settled: a Conversation taken anew since tells its own, and a request answered since waits no more.
  if(chatOf(chat.conversation)!==chat||request&&!chat.requests.has(request)) return;
  const of=held.of.get(chat.conversation); if(!of) return;
  void teller.tell({company:of.company,agent:of.agent,person:asker.person,conversation:chat.conversation,what:say})
   .catch((/** @type {any} */ failure)=>console.error('An answer was not told to its person:',failure?.message||'unknown error'));
 });
}
