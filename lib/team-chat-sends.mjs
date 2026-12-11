// A Team chat send with files, tried again under its send key (#2084). The Engine replays a Run only for the same key and the
// same words, and the words open with the `@file:` line the Engine answered for each staged file, which a second staging would
// number anew. So a send tried again names the lines its first try staged, and a try made while the first is still staging
// waits for that staging. What was staged is kept in this process alone, for the most recent sends: a try that lost it (a
// restart, or more sends since than are kept) stages again, and when the Engine then refuses the key for other words, the key
// already names this message's Run, so the try is told `sentBefore` and starts nothing. The copy it staged stays in the
// Agent's attachments folder: the pinned Engine has no way to take a file back.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{name:string,type:string,body:Uint8Array}} SentFile */
/** @typedef {{state:'attached',refs:string[]}|{state:'refused'|'unreachable'}} Staged */

/** What a send's files were (names, types and sizes): a try with other files is another message. @param {SentFile[]} files */
const filesOf=files=>JSON.stringify(files.map(file=>[file.name,file.type,file.body.byteLength]));

/**
 * One sender per process. Each send gives its key (the Agent and the send key), its files, how to stage them and how to start
 * the Run with their lines; it answers the Run, `sentBefore`, `filesRefused` or `failed`.
 * @param {{most?:number}} [keep]
 */
export function teamChatSender({most=200}={}) {
 /** @type {Map<string,{files:string,staging:Promise<Staged>}>} */
 const kept=new Map();
 /**
  * @param {{key:string,files:SentFile[],attach:(files:SentFile[])=>Promise<Staged>,start:(refs:string[])=>Promise<unknown>}} send
  * @returns {Promise<{state:'started',run:string}|{state:'sentBefore'|'filesRefused'|'failed'}>}
  */
 return async function send({key,files,attach,start}) {
  let entry=files.length?kept.get(key):undefined;
  // `lost`: nothing is kept for this key, so an earlier try may have staged what this one no longer knows.
  const lost=files.length>0&&!entry;
  const fresh=files.length>0&&entry?.files!==filesOf(files);
  if(fresh) {
   const made={files:filesOf(files),staging:attach(files)};
   entry=made;
   kept.delete(key); kept.set(key,made);
   if(kept.size>most) kept.delete(/** @type {string} */(kept.keys().next().value));
   // A staging the Engine did not finish is not kept: the next try stages again.
   made.staging.then(staged=>{ if(staged.state!=='attached'&&kept.get(key)===made) kept.delete(key); },()=>{ if(kept.get(key)===made) kept.delete(key); });
  }
  /** @type {Staged} */
  let staged;
  try { staged=entry?await entry.staging:{state:'attached',refs:[]}; } catch { return {state:'failed'}; }
  if(staged.state!=='attached') return {state:staged.state==='refused'?'filesRefused':'failed'};
  const run=await start(staged.refs);
  if(typeof run==='string') return {state:'started',run};
  return lost&&/** @type {any} */(run)?.state==='keyConflict'?{state:'sentBefore'}:{state:'failed'};
 };
}
