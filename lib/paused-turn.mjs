// A Conversation paused behind a turn the Engine lost in a restart (#1407, docs/engine-probes/lost-turn.md). The turn that
// was running when the Engine restarted will never finish, and the Engine keeps every message sent after it waiting behind
// it until someone discards it (Hermes Desktop: "Turn lost during restart" · "Discard"). gtmworks keeps nothing of it: the
// lost turn is read from the Engine each time, as the Run's own record (`paused`), or, for a Run that waits behind one the
// row no longer holds, as the Run of the newest message the session holds (the lost turn's, since nothing behind it has
// started), read in its turn.

/** @typedef {{runs:{read(run:string):Promise<import('./engine.mjs').RunState>},sessions:{find(session:string,matches:(message:any)=>boolean):Promise<{state:string,message?:any}>}}} PausedEngine */

// The Run a person's message in the session was sent by (`display_metadata.submission_id`, conversation-read.md).
/** @param {any} message @returns {string|null} */
const submissionOf=message=>{
 const meta=message?.display_metadata;
 const id=meta&&typeof meta==='object'?meta.submission_id:undefined;
 return message?.role==='user'&&typeof id==='string'&&/^[\w.:-]{1,200}$/.test(id)?id:null;
};

/** The lost turn that holds `run` back, as `{run}` (that turn's own Run), or null when nothing lost holds it: `read` is
 * `run`'s record as just read, and `session` the Conversation's session.
 * @param {PausedEngine} engine @param {{run:string,read:import('./engine.mjs').RunState,session:string|null}} followed
 * @returns {Promise<{run:string}|null>} */
export async function pausedTurn(engine,{run,read,session}) {
 if(read.state==='paused') return read.discardId?{run}:null;
 if(read.state!=='running'||!read.queued||!session) return null;
 try {
  const found=await engine.sessions.find(session,message=>submissionOf(message)!==null);
  const head=found.state==='found'?submissionOf(found.message):null;
  if(!head||head===run) return null;
  const held=await engine.runs.read(head);
  return held.state==='paused'&&held.discardId?{run:head}:null;
 } catch { return null; }
}
