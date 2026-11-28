import { agentEngine } from './engine/handle.mjs';

// Losing the Owner Role takes the power to make Agents with it (#886, spec #865). gtmworks marks an active Owner's
// Conversation with the main Agent as an Owner's for the main Agent's plugin before each Run (lib/conversation-start.mjs);
// when a person stops being an Owner of a Company (their Role changed, or they were removed), every mark of theirs on
// that Company's main Agent is taken off here, so their next call of the tool, in the same Conversation too, is refused.
// A mark the Engine could not take off now ends by itself after its short life (lib/engine/gtmworks-plugin/marks.py),
// and no new one is set, since the next Run is no longer an Owner's.

/** The person's marks taken off the Company's main Agent, read as `db`'s reader may see it (the Owner who made the change).
 * @param {any} db @param {{company:string,person:string}} who
 * @returns {Promise<{state:'forgotten',removed:number}|{state:'missing'|'refused'|'failed'|'unreachable'|'invalid'|'noEngine'}>} */
export async function forgetOwnerMarks(db,{company,person}) {
 const {data:main,error}=await db.from('hermes_agents').select('id').eq('company_id',company).eq('is_default',true).maybeSingle();
 if(error) return {state:'failed'};
 if(!main) return {state:'missing'};
 const target=await agentEngine(db,{company,agent:main.id});
 if(target.state!=='found') return {state:/** @type {'missing'|'failed'|'invalid'|'noEngine'} */(target.state)};
 return target.engine.plugin.forgetOwner({person});
}
