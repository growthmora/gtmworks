import { followTurns, openTurn, teamChatKey, turnEvents } from './engine/handle.mjs';
import { turnLines } from './conversation-live.mjs';

// The open Turn of an Agent's Team chat as a Member's page reads it (#2081, ADR 0041): the lines of a private
// Conversation's Turn (lib/conversation-live.mjs), read from the watch this process holds while a Member is on the chat
// (lib/engine/turns/watch.mjs), one Turn after another for as long as the reader stays: a Turn that ended is followed by the
// wait for the next, so a page opened once draws every Member's Turns as they come. The Turn's end is told as a
// Conversation's is (`end`), and the page then reads the session, which holds the reply. A reader that comes in mid-Turn
// is told it from its start: the watch kept its events, and read those the Engine's stream held from before it attached.

/** Resolves once a Turn of the chat is open, or the reader goes. @param {string} key @param {AbortSignal} signal */
async function nextTurn(key,signal) {
 // Looked at in one step with the place the wait starts from, so a Turn begun between the two is never waited for.
 const since=turnEvents(key,0).at(-1)?.n??0;
 if(openTurn(key)) return;
 for await(const event of followTurns(key,since,signal)) if(event.kind==='turn') return;
}

// `may`: the Permission choices the reader's Role may send (#2083), as a private Conversation's live read is given them.
// `following` (#4494): the reader draws an open Turn from the process it read before; one over by now is told ended first.
/** @param {string} agent @param {AbortSignal} signal @param {import('./engine.mjs').PermissionChoice[]} [may] @param {boolean} [following]
 * @returns {AsyncGenerator<Exclude<Awaited<ReturnType<ReturnType<typeof turnLines>['next']>>['value'],undefined>>} */
export async function* teamChatLines(agent,signal,may=[],following=false) {
 const key=teamChatKey(agent);
 if(following&&!openTurn(key)) yield {end:'ended'};
 while(!signal.aborted) {
  if(!openTurn(key)) { await nextTurn(key,signal); continue; }
  for await(const line of turnLines(key,signal,may)) {
   // The lines of a Turn that was over before it was read are no Turn's: `none` says no Turn is open.
   if('end' in line&&line.end==='none') break;
   yield line;
   if('end' in line) break;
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
