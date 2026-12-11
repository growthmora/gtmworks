import { companyEngine, seenAgents } from './engine/handle.mjs';

// Losing the Owner Role takes the power to make Agents, and to start an App's sign-in, with it (#886, spec #865; #1133).
// gtmworks marks an active Owner's Conversation as an Owner's for the plugin of whichever Agent it is with, before each
// Run (lib/conversation-start.mjs); when a person stops being an Owner of a Company (their Role changed, or they were
// removed), every mark of theirs on every Agent profile of that Company is taken off here, so their next call of the tool,
// in the same Conversation too, is refused. A mark the Engine could not take off now ends by itself after its short life
// (lib/engine/gtmworks-plugin/marks.py), and no new one is set, since the next Run is no longer an Owner's.

/** The Agent profiles of the Company that can hold a mark, each once, as `db`'s reader may see them. A person who is about
 * to stop being a Member reads them first, since the Agents are not theirs to read once the removal is saved.
 * @param {any} db @param {string} company @returns {Promise<string[]|null>} */
export async function markProfiles(db,company) {
 const rows=await seenAgents(db,company);
 if(!rows) return null;
 return [...new Set(rows.flatMap(row=>typeof row.profile==='string'&&row.profile?[row.profile]:[]))];
}

/** The person's marks taken off every profile of the Company that can hold one, each once: an Agent's own, and the main
 * Agent's, which the Agents still sharing it name too. Read as `db`'s reader may see them (the Owner who made the change),
 * or taken from `profiles` when the caller read them before it lost the right to.
 * @param {any} db @param {{company:string,person:string,profiles?:string[]|null}} who
 * @returns {Promise<{state:'forgotten',removed:number}|{state:'missing'|'refused'|'failed'|'unreachable'|'invalid'|'noEngine'}>} */
export async function forgetOwnerMarks(db,{company,person,profiles:known}) {
 const profiles=known??await markProfiles(db,company);
 if(!profiles) return {state:'failed'};
 if(!profiles.length) return {state:'missing'};
 const target=await companyEngine(company);
 if(!target) return {state:'noEngine'};
 const answers=await Promise.all(profiles.map(async profile=>{
  const on=target.on(profile);
  return on?on.plugin.forgetOwner({person}):{state:'noEngine'};
 }));
 const removed=answers.reduce((sum,answer)=>sum+(answer.state==='forgotten'?Number(/** @type {{removed?:unknown}} */(answer).removed)||0:0),0);
 const failed=answers.find(answer=>answer.state!=='forgotten');
 return failed?{state:/** @type {'missing'|'refused'|'failed'|'unreachable'|'invalid'|'noEngine'} */(failed.state)}:{state:'forgotten',removed};
}
