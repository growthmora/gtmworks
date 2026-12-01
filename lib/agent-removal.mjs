import { companyEngine } from './engine/handle.mjs';

// Removing an Agent removes it for good (#1099, spec #1089). Hermes keeps an Agent's memory, Skills, Routines, keys and
// sessions in its profile's one folder, and deleting the profile removes it (docs/engine-probes/profile-delete.md). The
// order is the Engine first: the database names the profile, with its own refusals (an Owner only, never the main Agent),
// before the Engine is asked anything; the Engine deletes it; and only once it answers that the profile is gone, or that
// it has none, the database removes the Agent's row and its Conversations in one call. Any other answer changes nothing
// and is told to the person. A removal the database then fails leaves a row whose profile is gone; asked again, the
// Engine answers it has none and the removal finishes.

const refusals={hermesMainAgent:409,hermesAgentNotFound:404,hermesNotAllowed:403};
/** @param {{message?:string,code?:string}} error */
function refused(error) {
 const key=Object.hasOwn(refusals,error.message??'')?/** @type {keyof typeof refusals} */(error.message):null;
 return {state:/** @type {const} */('failed'),error:key??'hermesAgentFailed',status:key?refusals[key]:400};
}

/**
 * @param {any} db the Owner's own session @param {{company:string,agent:string}} target
 * @returns {Promise<{state:'removed'}|{state:'failed',error:string,status:number}>}
 */
export async function removeAgentForGood(db,{company,agent}) {
 const asked=await db.rpc('agent_to_remove',{c:company,a:agent});
 if(asked.error) return refused(asked.error);
 // An Agent that keeps no profile of its own has nothing of its own in the Engine: nothing is deleted in its name.
 if(typeof asked.data==='string'&&asked.data) {
  const engine=await companyEngine(company);
  const deleted=engine?await engine.agents.remove(asked.data):{state:'unreachable'};
  if(deleted.state==='refused') return {state:'failed',error:'agentRemoveEngineRefused',status:502};
  if(deleted.state!=='removed'&&deleted.state!=='missing') return {state:'failed',error:'agentRemoveEngineDown',status:503};
 }
 const removed=await db.rpc('remove_agent_for_good',{c:company,a:agent});
 return removed.error?refused(removed.error):{state:'removed'};
}
