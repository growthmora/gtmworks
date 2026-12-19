import { agentGate, agentTarget } from './agent-gate.mjs';
import { withCompanySettings } from './engine-settings.mjs';
import { holdAgentChange, madeAndLogged } from './agent-change-log.mjs';
import { isUuid } from './uuid.mjs';

// What an Agent's Learning tab shows past its Skills (#3707, docs/engine-probes/memory-learning.md M3 and M4): what it
// learned and when (its learning graph in time order) and the curator that tidies its Skills. Both are the Engine's
// alone; gtmworks keeps nothing of them. Any Member who sees the Agent reads them.
// States: found, invalid, missing (not seen), noEngine; each part null when the Engine could not answer it.
/** @param {any} db @param {{company:unknown,agent:unknown}} request @returns {Promise<import('./agent-learning.d.mts').AgentLearning>} */
export async function readAgentLearning(db,{company,agent}) {
 if(!isUuid(company)||!isUuid(agent)) return {state:'invalid'};
 const target=await agentTarget(db,company,agent);
 if(target.state==='noEngine') return {state:'noEngine'};
 if(target.state!=='found') return {state:'missing'};
 // A shared profile's journey and curator are another Agent's too, so they are not drawn as this one's.
 if(!target.own) return {state:'found',own:false,journey:null,curator:null};
 const [journey,curator]=await Promise.all([target.engine.skills.journey(),target.engine.curator.read()]);
 return {state:'found',own:true,journey:journey.state==='found'?journey.steps:null,
  curator:curator.state==='found'?{enabled:curator.enabled,paused:curator.paused,intervalHours:curator.intervalHours,lastRunAt:curator.lastRunAt,
   staleAfterDays:curator.staleAfterDays,archiveAfterDays:curator.archiveAfterDays}:null};
}

// Each act of the curator, the state the Engine answers when it holds it, and its held change (#3736).
const curatorActs=Object.freeze({pause:{done:'paused',act:'curator_paused'},resume:{done:'resumed',act:'curator_resumed'},run:{done:'started',act:'curator_run'}});
// A Manager or an Administrator pauses, resumes or runs the curator of the Agent's own profile, as /curator in a chat
// allows them (#3736): the database checks and holds the change (hold_agent_change, check_agent_setting) and it is one
// Company log row once the Engine holds it (lib/agent-change-log.mjs), curator_paused, curator_resumed or curator_run. A
// pause of a curator already paused, or a resume of one already running, asks and logs nothing. States: paused, resumed,
// started (with logPending when its row is not written yet), invalid, notOwn, notAllowed, noEngine, or the Engine's
// refused / unreachable / failed.
/** @param {any} db @param {{company:unknown,agent:unknown,action:unknown}} request */
export const changeAgentCurator=(db,request)=>withCompanySettings(request?.company,()=>changeCurator(db,request));
/** @param {any} db @param {{company:unknown,agent:unknown,action:unknown}} request */
async function changeCurator(db,{company,agent,action}) {
 if(!isUuid(company)||!isUuid(agent)||typeof action!=='string'||!Object.hasOwn(curatorActs,action)) return {state:'invalid'};
 const {done,act}=curatorActs[/** @type {keyof typeof curatorActs} */(action)];
 const gate=await agentGate(db,{company,agent});
 if(gate.state!=='allowed') return {state:gate.state};
 const curator=gate.target.engine.curator;
 if(action!=='run') {
  const before=await curator.read();
  if(before.state!=='found') return {state:before.state};
  const wantPaused=action==='pause';
  if(before.paused===wantPaused) return {state:done};
 }
 const {held,refusal}=await holdAgentChange(db,{company,agent,act});
 if(!held) return {state:refusal==='agentSettingNotAllowed'?'notAllowed':'failed'};
 return await madeAndLogged(db,held,done,()=>action==='run'?curator.run():curator.pause(action==='pause'));
}
