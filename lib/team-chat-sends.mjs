import { createHash } from 'node:crypto';

// A Team chat send with files, tried again under its send key (#2084, #2842). The Engine replays a Run only for the same key
// and the same words, and the words open with the `@file:` line the Engine answered for each staged file, which a second
// staging would number anew. So a send tried again by the same Member with the same files (names, types and bytes) names the
// lines its first try staged, and a try made while the first is still staging waits for that staging. What was staged is kept
// in this process alone, for the most recent sends.
// A try that lost it (a restart, or more sends since than are kept) stages again. If the Engine then refuses the key for other
// words, nothing here can prove that the Run the key names carries this message, so the send is told `unresolved`: the page
// takes its copy back and says the message may be in the chat already, where the Engine's own transcript shows it if it is.
// Every later try of the same files under that key is told the same. The file such a try staged stays, numbered, in the
// Agent's attachments folder on the Engine: the pinned Engine has no way to take a file back. Its copy in the work folder
// is not made twice (lib/engine/turns/team-files.mjs, #3269).
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{name:string,type:string,body:Uint8Array}} SentFile */
/** @typedef {{refs:string[],paths:string[]}} Lines the `@file:` line of each staged file and the path the Agent's tools open its copy at */
/** @typedef {({state:'attached'}&Lines)|{state:'refused'|'unreachable'}} Staged */

/** What a send's files are: each one's name, type and a digest of its bytes. A try with other files is another message.
 * @param {SentFile[]} files */
const filesOf=files=>JSON.stringify(files.map(file=>[file.name,file.type,createHash('sha256').update(file.body).digest('hex')]));

/** A start the Engine may have taken, its answer lost (#4214, lib/engine/runs.mjs startUnknown): the message may be in the chat,
 * and a try again under its key is answered with the Run it started. @param {unknown} run */
const unknown=run=>/** @type {any} */(run)?.state==='unknown';
/**
 * One sender per process. Each send gives its key (the Agent, the Member and the send key), its files, how to stage them and
 * how to start the Run with their lines and paths; it answers the Run, `unresolved`, `filesRefused` or `failed`.
 * @param {{most?:number}} [keep]
 */
export function teamChatSender({most=200}={}) {
 /** @type {Map<string,{files:string,lost:boolean,unresolved?:boolean,staging:Promise<Staged>}>} */
 const kept=new Map();
 /**
  * @param {{key:string,files:SentFile[],attach:(files:SentFile[])=>Promise<Staged>,start:(lines:Lines)=>Promise<unknown>}} send
  * @returns {Promise<{state:'started',run:string}|{state:'unresolved'|'filesRefused'|'failed'}>}
  */
 return async function send({key,files,attach,start}) {
  if(!files.length) {
   const run=await start({refs:[],paths:[]});
   return typeof run==='string'?{state:'started',run}:{state:unknown(run)?'unresolved':'failed'};
  }
  const what=filesOf(files);
  let entry=kept.get(key);
  if(entry?.files!==what) {
   // `lost`: nothing was kept for this key, so an earlier try may have staged what this one no longer knows. Other files
   // under a kept key are another message, never a lost one.
   const made={files:what,lost:!entry,staging:attach(files)};
   entry=made;
   kept.delete(key); kept.set(key,made);
   if(kept.size>most) kept.delete(/** @type {string} */(kept.keys().next().value));
   // A staging the Engine did not finish is not kept: the next try stages again.
   const drop=()=>{ if(kept.get(key)===made) kept.delete(key); };
   made.staging.then(staged=>{ if(staged.state!=='attached') drop(); },drop);
  }
  /** @type {Staged} */
  let staged;
  try { staged=await entry.staging; } catch { return {state:'failed'}; }
  if(staged.state!=='attached') return {state:staged.state==='refused'?'filesRefused':'failed'};
  // Once a lost try saw the Engine refuse the key, every matching try is told the same without asking again: a later ask
  // can be refused for room before the Engine looks at the key (lib/engine/runs.mjs).
  if(entry.unresolved) return {state:'unresolved'};
  const run=await start({refs:staged.refs,paths:staged.paths});
  if(typeof run==='string') return {state:'started',run};
  if(unknown(run)) return {state:'unresolved'};
  if(!entry.lost||/** @type {any} */(run)?.state!=='keyConflict') return {state:'failed'};
  entry.unresolved=true;
  return {state:'unresolved'};
 };
}
