import { readDiff, writtenWhole } from './file-changes.mjs';

// The cards a Turn leaves under its reply (#1488, spec #1460 B10, B13 and B61; design-reference-conversation/
// 5-reading-a-reply.html, "The sub-agent and 'files changed' cards"), read from the Engine's session rows as the probe
// recorded them (docs/engine-probes/conversation-socket.md, section 8). gtmworks keeps none of it: every read finds them
// again in the session.
// - A sub-agent: delegate_task's answer names its sub-agents (`subagent_ids`, with their `goals`) and the delegation they
//   belong to; the Engine stores their result as a row of its own (display_kind async_delegation_complete), which says
//   how many ended well and how long they took. Before that row the sub-agents still work. What each one did as it
//   worked is the socket's alone (lib/engine/turns.mjs), never stored.
// - The files a Turn changed: each write_file, patch or edit_file call that ended well, with the lines it added and removed
//   as the Engine's diff of it says (lib/file-changes.mjs), and new when its hunk starts from nothing (`@@ -0,0`). The
//   Engine makes no diff of a write_file in the work sandbox: that file is listed as written, with no counts (#5485).
// - A message the Engine archived when it compacted the session (`compacted`) that the read gives back with no words.

const fileTools=['write_file','patch','edit_file'];
const delegateTool='delegate_task';
/** A sub-agent's id as the Engine names it (sa-<n>-<hex>): what gtmworks takes as one. */
export const subagentId=/^[\w.:-]{1,120}$/;

/** @param {unknown} raw */
const parsed=raw=>{ if(typeof raw!=='string') return raw; try { return JSON.parse(raw); } catch { return null; } };
// A tool's answer is one JSON object, which may be followed by a paragraph of the Engine's to the Agent (a tool loop's warning,
// a folder's own instructions): JSON holds no empty line, so its answer ends at the first.
/** @param {any} row */
const answerOf=row=>{ const content=row?.content; const answer=parsed(typeof content==='string'?content.trimStart().split('\n\n')[0]:content); return answer&&typeof answer==='object'?answer:null; };

/** The Engine's row of a sub-agent's result: the Engine's words, never the person's. @param {any} message */
export const delegationRow=message=>message?.role==='user'&&message.display_kind==='async_delegation_complete';

/** @typedef {{id:string,goal:string,state:'working'|'done'|'failed'|'ended',seconds?:number,endedAt?:string,unread?:true}} SubagentCard */
/**
 * The sub-agents a Turn handed work to, from its delegate_task answers in `rows`, each as one card; `all`, every row the
 * read gave, holds the Engine's row of their result once they ended. Done when every one of the delegation ended well,
 * failed when none did, ended when the row does not say which. `whole`: `all` reaches the session's newest row, so a
 * delegation with no row of its result still works; on an older page its row may be past what was read, and it is
 * drawn as ended, how unknown (`unread`), unless the live relay says otherwise.
 * @param {any[]} rows @param {any[]} all @param {boolean} [whole] @returns {SubagentCard[]}
 */
export function subagentCards(rows,all,whole=true) {
 return rows.flatMap(row=>{
  if(row?.role!=='tool'||row.tool_name!==delegateTool) return [];
  const answer=answerOf(row);
  if(answer?.status!=='dispatched'||!Array.isArray(answer.subagent_ids)) return [];
  const delegation=typeof answer.delegation_id==='string'?answer.delegation_id:null;
  const result=delegation?all.find(each=>delegationRow(each)&&each.display_metadata?.delegation_id===delegation):null;
  const back=result?.display_metadata??null;
  // When the Engine stored the result: the time they ended, which the Outside assistant's wait counts from (#3400).
  const stored=Number(result?.timestamp);
  const endedAt=back&&Number.isFinite(stored)&&stored>0?new Date(stored*1000).toISOString():null;
  const goals=Array.isArray(answer.goals)?answer.goals:[];
  const seconds=Number(back?.duration_seconds);
  /** @type {SubagentCard['state']} */
  const state=!back?whole?'working':'ended':Number(back.failed_count)===0?'done':Number(back.completed_count)===0?'failed':'ended';
  return answer.subagent_ids.flatMap((/** @type {unknown} */ id,/** @type {number} */ index)=>typeof id==='string'&&subagentId.test(id)
   ?[{id,goal:typeof goals[index]==='string'?goals[index].toWellFormed():'',state,...(back&&Number.isFinite(seconds)&&seconds>=0?{seconds:Math.round(seconds)}:{}),...(endedAt?{endedAt}:{}),...(!back&&!whole?{unread:/** @type {const} */(true)}:{})}]:[]);
 });
}

/** @typedef {import('./file-changes.mjs').ToolChange} ToolChange */
/** The files one file tool's row changed, read from the diff the Engine kept of it; none when the tool failed. A write_file
 * with no diff is the file its answer names, else its call does (`unread`: the row alone does not say which file it is).
 * @param {any} row @param {any} [args] the call's arguments @returns {(ToolChange&{unread?:true})[]} */
export function diffFiles(row,args) {
 if(row?.role!=='tool'||!fileTools.includes(row.tool_name)) return [];
 const answer=answerOf(row);
 if(answer&&(answer.success===false||typeof answer.error==='string'&&answer.error)) return [];
 const whole=answer?.diff; const inline=row.display_metadata?.tool_result_metadata?.inline_diff;
 const files=typeof whole==='string'&&whole.trim()?readDiff(whole,false):typeof inline==='string'?readDiff(inline,true):[];
 if(files.length||row.tool_name!=='write_file'||!answer) return files;
 const named=typeof answer.resolved_path==='string'&&answer.resolved_path; const path=named||args?.path;
 return typeof path==='string'&&path?[{path,kind:'written',change:writtenWhole(args?.content),...(named?{}:{unread:/** @type {const} */(true)})}]:[];
}
/** The arguments of the call a tool's row answers. @param {any[]} rows @param {any} row */
const argsOf=(rows,row)=>{
 if(!row?.tool_call_id) return undefined;
 for(const message of rows) { const calls=parsed(message?.tool_calls); const call=Array.isArray(calls)?calls.find(each=>each?.id===row.tool_call_id):null; if(call) return parsed(call.function?.arguments); }
 return undefined;
};

/** What a file is after one more change of it. @param {ToolChange['kind']} before @param {ToolChange['kind']} now @returns {ToolChange['kind']} */
const kindAfter=(before,now)=>now==='deleted'?'deleted':before==='new'?'new':before==='written'||now==='written'?'written':'edited';

/** @typedef {{path:string,kind:ToolChange['kind'],added?:number,removed?:number,cut?:true,changes:import('./file-changes.mjs').FileChange[],row:any,n:number,unread?:true}} ChangedFile */
/**
 * The files a Turn changed, from its rows, in the order it first changed them: each once, with every change of it in order.
 * New when its first change made it, deleted when its last did, written when the Turn wrote it whole and what was there
 * before is not known. Its lines added and removed are summed, and absent when any of its changes has none to count or was
 * cut short by the Engine (`cut`): what is left of one is not its count.
 * Each names the row and place of its newest change (`row`, `n`).
 * @param {any[]} rows @returns {ChangedFile[]}
 */
export function changedFiles(rows) {
 /** @type {Map<string,ChangedFile>} */
 const files=new Map();
 for(const row of rows) diffFiles(row,row?.tool_name==='write_file'?argsOf(rows,row):undefined).forEach(({change,added,removed,...file},n)=>{
  const known=files.get(file.path);
  const cut=change.cut||known?.cut;
  const counted=!cut&&added!==undefined&&(!known||known.added!==undefined);
  files.set(file.path,{...file,kind:known?kindAfter(known.kind,file.kind):file.kind,...(counted?{added:(known?.added??0)+added,removed:(known?.removed??0)+(removed??0)}:{}),...(cut?{cut:true}:{}),changes:[...known?.changes??[],change],row,n});
 });
 return [...files.values()];
}

/** @param {unknown} content */
const wordsOf=content=>typeof content==='string'?content:Array.isArray(content)?content.map(part=>typeof part?.text==='string'?part.text:'').join(''):'';
/** A person's message or an Agent's reply the Engine archived when it compacted the session, read back with no words.
 * @param {any} message */
export const compactedMessage=message=>(message?.compacted===1||message?.compacted===true)
 &&(message.role==='user'||message.role==='assistant'&&!(Array.isArray(message.tool_calls)&&message.tool_calls.length))
 &&!wordsOf(message.content).trim();
