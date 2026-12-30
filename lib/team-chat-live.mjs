import { followTurns, openTurn, teamChatKey, turnEvents } from './engine/handle.mjs';
import { turnLines } from './conversation-live.mjs';

// The open Turn of an Agent's Team chat as a Member's page reads it (#2081, ADR 0041): the lines of a private
// Conversation's Turn (lib/conversation-live.mjs), read from the watch this process holds while a Member is on the chat
// (lib/engine/turns/watch.mjs), one Turn after another for as long as the reader stays: a Turn that ended is followed by the
// wait for the next, so a page opened once draws every Member's Turns as they come. The Turn's end is told as a
// Conversation's is (`end`), and the page then reads the session, which holds the reply. A reader that comes in mid-Turn
// is told it from its start: the watch kept its events, and read those the Engine's stream held from before it attached.

/** The first Turn begun after the `since`-th event, waited for; null when the reader goes. It may be over by the time it is
 * told: a busy server takes every frame of a short Turn in one go. @param {string} key @param {number} since
 * @param {AbortSignal} signal @returns {Promise<string|null>} */
async function nextTurn(key,since,signal) {
 for await(const event of followTurns(key,since,signal)) if(event.kind==='turn') return event.turn;
 return null;
}
/** The number of the last event the chat has now. @param {string} key */
const lastEvent=key=>turnEvents(key,0).at(-1)?.n??0;

// `may`: the Permission choices the reader's Role may send (#2083), as a private Conversation's live read is given them.
// `administrator`: whether they are one, who alone allows a build (#5027).
// `following` (#4494): the reader draws an open Turn from the process it read before; one over by now is told ended first.
/** @param {string} agent @param {AbortSignal} signal @param {import('./engine.mjs').PermissionChoice[]} [may] @param {boolean} [following] @param {boolean} [administrator]
 * @returns {AsyncGenerator<Exclude<Awaited<ReturnType<ReturnType<typeof turnLines>['next']>>['value'],undefined>>} */
export async function* teamChatLines(agent,signal,may=[],following=false,administrator=false) {
 const key=teamChatKey(agent);
 // Where this reader has read to: a Turn begun after it is told, open or over, and none is told twice (#4607).
 let read=lastEvent(key);
 if(following&&!openTurn(key)) yield {end:'ended'};
 while(!signal.aborted) {
  // A chat let go and held again numbers its events from the start.
  read=Math.min(read,lastEvent(key));
  const begun=turnEvents(key,read).find(event=>event.kind==='turn')?.turn??openTurn(key)??await nextTurn(key,read,signal);
  if(!begun) continue;
  // Named, so a Turn over before it was read is told by its own end: the page then reads the session, which holds its reply.
  for await(const line of turnLines(key,signal,may,{mine:begun,administrator})) {
   // `none` says no Turn is open.
   if('end' in line&&line.end==='none') { read=lastEvent(key); break; }
   yield line;
   if('end' in line) { const over='run' in line?line.run:begun; read=turnEvents(key,0).findLast(event=>event.kind==='end'&&event.turn===over)?.n??lastEvent(key); break; }
  }
 }
}

// How long a reader's access is trusted while its stream stays open: a Member removed from the Company, or an Agent no longer
// shown to them, stops reading within about this long (#2691). The stream's beat (20 s) is what brings the check due on a
// quiet chat. A Turn that begins is checked at once, whatever the time since the last check.
const recheckEvery=30_000;

/**
 * `source`'s values for as long as the reader may read: `may` is asked again once `every` ms have passed since it was last
 * asked, and before the first line of each Turn after the first (a line that carries `end` closes a Turn). A refusal calls
 * `refused` first, so what the stream waits on is let go before it is closed, and ends the stream. A check that fails to
 * answer keeps the reader.
 * @template T
 * @param {AsyncIterable<T>} source @param {()=>Promise<boolean>} may @param {{every?:number,refused?:()=>void,now?:()=>number}} [options] `now` is the clock (a test's own)
 * @returns {AsyncGenerator<T>}
 */
export async function* whileAllowed(source,may,{every=recheckEvery,refused=()=>{},now=Date.now}={}) {
 let checked=now(); let fresh=false;
 for await(const value of source) {
  // A beat is no line of a Turn: the check a Turn's start is owed stays pending across it, and only the time brings one due.
  const beat=typeof value==='object'&&value!==null&&'beat' in value;
  if(fresh&&!beat||now()-checked>=every) {
   if(!await may().catch(()=>true)) { refused(); return; }
   checked=now();
  }
  if(!beat) fresh=typeof value==='object'&&value!==null&&'end' in value;
  yield value;
 }
}
