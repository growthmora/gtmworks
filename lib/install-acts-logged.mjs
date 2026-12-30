// The install proof's reading of the Activity log for what the main Agent's tools carried out
// (scripts/check-install-main-agent.mjs): each act has one row, naming the person who asked.
//
// Two readers write those rows, each act once (lib/agent-acts.mjs): the read of the act's own session, which the proof
// calls, and the worker's slow check every five minutes (lib/made-agents.mjs). The worker can come first, and then the
// proof's own read writes nothing (#5019), so the proof reads the log itself and never counts what its read wrote.
import assert from 'node:assert/strict';
import { agentRemovalTool, agentSettingTool, giveAppsTool } from './agent-acts.mjs';

/** The row each tool's act is written as, and the detail of it that holds the act's `setting`. */
const rowOf=/** @type {Record<string,{action:string,detail?:string}>} */({
 [agentSettingTool]:{action:'agent_setting_changed',detail:'setting'},
 [giveAppsTool]:{action:'app_connected',detail:'app'},
 [agentRemovalTool]:{action:'agent_removed'},
});

/** Fails, naming the act, unless each of `acts` has exactly one of `rows`, as its tool's act is written.
 * @param {{id:string,tool:string,setting:string,person:string}[]} acts as the plugin kept them
 * @param {{actor_id:string|null,action:string,details:any}[]} rows of the Activity log */
export function actsLoggedOnce(acts,rows) {
 assert.ok(acts.length,'there is no act to look for in the Activity log');
 for(const act of acts) {
  const written=rowOf[act.tool];
  assert.ok(written,`${act.tool} writes no row of its own`);
  const {action,detail}=written;
  assert.deepEqual(rows.filter(row=>row.details?.act===act.id).map(row=>[row.actor_id,row.action,detail?row.details[detail]:null]),
   [[act.person,action,detail?act.setting:null]],`${act.tool} ${act.setting} is in the Activity log once, with who asked`);
 }
}
