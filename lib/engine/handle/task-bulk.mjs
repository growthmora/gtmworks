import { engineOf } from '../../company-engine.mjs';
import { withCause } from '../transport.mjs';
import { manage, reachable, refusal } from '../wire.mjs';
import { isTaskId } from '../../task-id.mjs';
import { boardSlugOf } from '../../board-slug.mjs';
import { whileCards } from '../board.mjs';

// The Engine's own bulk act (#2160; POST /api/plugins/kanban/tasks/bulk, plugin_api.py bulk_update): one patch applied to
// every Task named, each Task on its own, so one Task's refusal never stops the others. The Engine answers one result
// for each id, `{id, ok, error?}`, and gtmworks writes no loop of its own over them: a status, an archive, a priority or a
// new Agent for the whole selection is one call. It lives apart from lib/engine/board.mjs, as the Task window's routes do
// (task-window.mjs), so a pull request that only changes it touches no module the shared browser fake imports.
//
// The Engine's refusal text is kept short and handed to the caller, which turns it into the board's own words; it names a
// Task and a status, never a profile, the Engine's address or its key.

/** @typedef {{id:string,ok:boolean,error:string|null}} BulkResult */

/**
 * Applies one act to every Task in `ids`: a status (with the completion `summary` and `result` the Engine keeps when it is
 * `done`), an archive, a priority, or an Agent (`assignee`, a profile, or null to unassign; `reclaimFirst` stops a running
 * Task's Run before it changes hands).
 * The call names the board the Tasks are on (#2162): a Task's id is the Engine's within its board.
 * @param {string} company
 * @param {{ids:string[],status?:string,archive?:boolean,priority?:number,assignee?:string|null,reclaimFirst?:boolean,summary?:string,result?:string}} act
 * @param {string} [board]
 * @returns {Promise<{state:'done',results:BulkResult[]}|{state:'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function bulkTasks(company,{ids,status,archive,priority,assignee,reclaimFirst,summary,result},board='default') {
 if(!ids.length||!ids.every(isTaskId)) return {state:'invalid'};
 const slug=boardSlugOf(board);
 if(slug===null) return {state:'invalid'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  // Held with each Task's own queue (lib/engine/board.mjs): a restore of one of them is several writes, and an archive between
  // them would leave it archived without its Agent.
  const {response,result:answer}=await whileCards(connection,ids,slug,()=>manage(connection,`/api/plugins/kanban/tasks/bulk?board=${encodeURIComponent(slug)}`,{method:'POST',timeout:30000,
   body:{ids,...archive?{archive:true}:{},...status!==undefined?{status}:{},...priority!==undefined?{priority}:{},
    ...assignee!==undefined?{assignee:assignee??''}:{},...reclaimFirst?{reclaim_first:true}:{},
    ...summary!==undefined?{summary}:{},...result!==undefined?{result}:{}}}));
  if(response.status===400||response.status===422) return {state:'invalid'};
  if(!response.ok) return {state:refusal(response)};
  if(!answer||typeof answer!=='object'||!Array.isArray(answer.results)) return {state:'failed'};
  /** @type {BulkResult[]} */
  const results=answer.results.flatMap(/** @param {any} row */ row=>row&&typeof row==='object'&&isTaskId(row.id)
   ?[{id:row.id,ok:row.ok===true,error:row.ok===true?null:typeof row.error==='string'?row.error.slice(0,500):''}]:[]);
  return {state:'done',results};
 } catch(error) { return withCause({state:'unreachable'},error); }
}
