import { logActionFailure } from '../../diagnostics.mjs';
import { queuedRow } from '../../queued-rows.mjs';
import { findSessionMessage } from '../sessions.mjs';

// The message a Team chat's Turn answers, by the Engine's row of it, as a Stop reads it to bind its mark to that Turn alone
// (#3225, team-stop.mjs stopTeamChatTurn). Where each concern of the Conversation lives: docs/conversation-code.md.

/** How long the Stop itself waits for the row (ms), read before it is sent: a test shortens it. */
export const askedRowWait={ms:2000};
/** How long before each next read of a row that could not be read (ms), once more each time: a test shortens it. */
export const askedRowAgain={ms:200};
/** How long the Stop's mark waits for one that took longer (ms, #4595), past the time any other read is given. */
const askedRowLate=30000;

/** How long a Stop waits for the running Turn's frames after the attach (ms). */
const replayWait={ms:3000};
/** The generation of the Turn the watch says runs, once the watch follows that Turn. The attach says a Turn runs before its
 * earlier frames come, so a Stop asked as the watch attaches, as for a chat no page was on, waits for them.
 * @param {any} watch @returns {Promise<number>} */
export async function followedTurn(watch) {
 for(const ends=Date.now()+replayWait.ms;!watch.chat.turn&&Number.isSafeInteger(watch.running)&&!watch.gone&&Date.now()<ends;) await new Promise(resolve=>setTimeout(resolve,20));
 return watch.running;
}

/** `promise`'s value, or `none` once `ms` have passed. @template T,N @param {Promise<T>} promise @param {number} ms @param {N} none
 * @returns {Promise<T|N>} */
export function within(promise,ms,none) {
 /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
 const waited=new Promise(resolve=>{ timer=setTimeout(()=>resolve(none),ms); timer.unref?.(); });
 return Promise.race([promise,waited]).finally(()=>clearTimeout(timer));
}

/** The Engine's row of the newest person's message in the watch's session, read while its Turn runs: the message
 * that Turn answered, since the Engine writes a message as its Turn begins. `after`: the row; neither when it cannot be read. `late`: the
 * read took longer than `askedRowWait`, and this is what it lands with, or null. A late row may have been read after that Turn
 * ended, so it counts only while the same connection has heard no later Turn begin. A later message stored a moment before
 * its Turn's start is heard has no closing row yet, so a mark asked by it then changes nothing; asked again later, it could
 * have one, so `still` tells whether a late row still counts before each next ask (#5280).
 * @param {any} watch @param {string} session @returns {Promise<{after?:number,late?:Promise<number|null>,still?:()=>boolean}>} */
export async function askedRow(watch,session) {
 const {chat,socket}=watch; const begun=chat.turnsBegun;
 const still=()=>!watch.gone&&watch.socket===socket&&chat.turnsBegun===begun;
 const read=()=>findSessionMessage(watch.connection,session,message=>message?.role==='user'&&!queuedRow(message),undefined,askedRowLate);
 // A read that failed is made again, three in all, as the mark's ask is (plugin.mjs markStop): this row is asked for nowhere
 // else, and with none the mark names nothing, so one lost read left the Turn unnamed for good (#5280). None is made once a later Turn began.
 const reading=(async()=>{
  let found=await read();
  for(let again=1;again<3&&found.state==='unreachable'&&still();again++) {
   await new Promise(resolve=>setTimeout(resolve,askedRowAgain.ms*again));
   if(still()) found=await read();
  }
  const id='message' in found?found.message?.id:null;
  if(Number.isSafeInteger(id)&&id>0) return /** @type {number} */(id);
  // With no row the stop's mark names nothing, so the page names nobody: only this says why (#5280).
  logActionFailure('conversation',new Error(`a Stop's message row not read: ${found.state}`));
  return null;
 })().catch(()=>null);
 const after=await within(reading,askedRowWait.ms,undefined);
 if(after!==undefined) return after===null?{}:{after};
 return {still,late:within(reading,askedRowLate,undefined).then(row=>{
  if(row===undefined) logActionFailure('conversation',new Error(`a Stop's message row not read: no answer in ${askedRowLate} ms`));
  return row!==undefined&&still()?row:null;
 })};
}
