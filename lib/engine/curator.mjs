import { ownProfile } from './skills.mjs';
import { manage, query, reachable, refusal, stepState } from './wire.mjs';

// The Engine's upkeep of an Agent's Skills (#3707, docs/engine-probes/memory-learning.md M3): agent/curator.py marks a
// Skill the Agent made and nobody used stale, archives it later (recoverable), and runs on its own once per interval
// after the Agent has been idle a while. Each profile keeps its own state (skills/.curator_state), so every call names
// the Agent's own profile; the Engine refuses a run that names none while it serves several. gtmworks keeps nothing of it.
const count=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
// GET /api/curator (hermes_cli/web_routers/status.py 698-715).
/** @param {any} connection @returns {Promise<import('../engine.mjs').CuratorState>} */
export async function readCurator(connection) {
 if(!ownProfile.test(connection.profile)) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const read=await manage(connection,`/api/curator${query(connection.profile)}`);
  if(!read.response.ok) return {state:refusal(read.response)};
  const found=read.result;
  if(typeof found?.enabled!=='boolean'||typeof found.paused!=='boolean') return {state:'failed'};
  return {state:'found',enabled:found.enabled,paused:found.paused,intervalHours:count(found.interval_hours),
   lastRunAt:typeof found.last_run_at==='string'?found.last_run_at:null,minIdleHours:count(found.min_idle_hours),
   staleAfterDays:count(found.stale_after_days),archiveAfterDays:count(found.archive_after_days)};
 } catch { return {state:'unreachable'}; }
}
// PUT /api/curator/paused (status.py 718-724). The Engine takes any value as yes or no ("yes" pauses: M3), so only a
// boolean is ever sent.
/** @param {any} connection @param {boolean} paused @returns {Promise<import('../engine.mjs').CuratorChange>} */
export async function pauseCurator(connection,paused) {
 if(!ownProfile.test(connection.profile)||typeof paused!=='boolean') return {state:'failed',unsent:true};
 if(!reachable(connection)) return {state:'unreachable',unsent:true};
 try {
  const changed=await manage(connection,`/api/curator/paused${query(connection.profile)}`,{method:'PUT',body:{paused}});
  if(changed.response.ok&&changed.result?.paused===paused) return {state:paused?'paused':'resumed'};
  return {state:stepState(changed)};
 } catch { return {state:'unreachable'}; }
}
// POST /api/curator/run (status.py 737-743): it starts `hermes -p <profile> curator run` in the background and answers
// at once; what it archived shows in the Skills and the learning graph once it ends.
/** @param {any} connection @returns {Promise<import('../engine.mjs').CuratorChange>} */
export async function runCurator(connection) {
 if(!ownProfile.test(connection.profile)) return {state:'failed',unsent:true};
 if(!reachable(connection)) return {state:'unreachable',unsent:true};
 try {
  const started=await manage(connection,`/api/curator/run${query(connection.profile)}`,{method:'POST'});
  if(started.response.ok&&started.result?.ok===true) return {state:'started'};
  return {state:stepState(started)};
 } catch { return {state:'unreachable'}; }
}
