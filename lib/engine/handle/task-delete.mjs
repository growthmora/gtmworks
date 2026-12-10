import { engineOf } from '../../company-engine.mjs';
import { withCause } from '../transport.mjs';
import { manage, reachable, refusal } from '../wire.mjs';
import { isTaskId } from '../../task-id.mjs';
import { boardSlugOf } from '../../board-slug.mjs';
import { whileCards } from '../board.mjs';

// The Engine's own delete of a Task (#2161; DELETE /api/plugins/kanban/tasks/{id}, plugin_api.py delete_task and
// kanban_db.py delete_task, Hermes v0.23.0): the Task and every row that names it (its comments, events, files, links
// and Runs) go in one transaction, and the Engine promotes what waited for it. It answers `{deleted: true, task_id}`, or
// 404 `task <id> not found` for a Task it does not hold. There is no way back and the Engine has no bulk delete: its own
// page asks once for each Task. It lives apart from lib/engine/board.mjs, as the Task window's routes do
// (task-window.mjs), so a pull request that only changes it touches no module the shared browser fake imports.
//
// The call names the board the Task is on (#2162): a Task's id is the Engine's within its board. It is held with the
// Task's own queue (lib/engine/board.mjs whileCards), so a delete never lands between the steps of a restore. No answer
// names a profile, the Engine's address or its key.

/**
 * Deletes one Task for good.
 * @param {string} company @param {string} id @param {string} [board]
 * @returns {Promise<{state:'deleted'|'missing'|'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function deleteTask(company,id,board='default') {
 if(!isTaskId(id)) return {state:'invalid'};
 const slug=boardSlugOf(board);
 if(slug===null) return {state:'invalid'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await whileCards(connection,[id],slug,()=>manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}?board=${encodeURIComponent(slug)}`,{method:'DELETE',timeout:15000}));
  if(response.status===404) return {state:'missing'};
  if(!response.ok) return {state:refusal(response)};
  return {state:result&&typeof result==='object'&&result.deleted===true?'deleted':'failed'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}
