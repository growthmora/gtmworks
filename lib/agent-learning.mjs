import { agentGate, agentTarget } from './agent-gate.mjs';
import { withCompanySettings } from './engine-settings.mjs';
import { logSettingChange } from './agent-setting-log.mjs';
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

export const curatorActions=Object.freeze(['pause','resume','run']);
// An Administrator pauses, resumes or runs the curator of the Agent's own profile, with one Company log row: the pause as
// `curator.paused` before and after (none when it was already so), a run as `curator.run`. States: paused, resumed,
// started, invalid, notOwn, notAllowed, noEngine, or the Engine's refused / unreachable / failed.
/** @param {any} db @param {{company:unknown,agent:unknown,action:unknown}} request */
export const changeAgentCurator=(db,request)=>withCompanySettings(request?.company,()=>changeCurator(db,request));
/** @param {any} db @param {{company:unknown,agent:unknown,action:unknown}} request */
async function changeCurator(db,{company,agent,action}) {
 if(!isUuid(company)||!isUuid(agent)||typeof action!=='string'||!curatorActions.includes(action)) return {state:'invalid'};
 const gate=await agentGate(db,{company,agent,check:'check_agent_owner_setting'});
 if(gate.state!=='allowed') return {state:gate.state};
 const curator=gate.target.engine.curator;
 if(action==='run') {
  const started=await curator.run();
  if(started.state!=='started') return {state:started.state};
  return await logSettingChange(db,{company,agent,setting:'curator.run',old:null,new:true,changed:true})?{state:'started'}:{state:'failed'};
 }
 const before=await curator.read();
 if(before.state!=='found') return {state:before.state};
 const paused=action==='pause';
 const changed=await curator.pause(paused);
 if(changed.state!=='paused'&&changed.state!=='resumed') return {state:changed.state};
 const logged=await logSettingChange(db,{company,agent,setting:'curator.paused',old:before.paused,new:paused,changed:before.paused!==paused});
 return logged?{state:changed.state}:{state:'failed'};
}
