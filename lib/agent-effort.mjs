import { agentGate } from './agent-gate.mjs';
import { withCompanySettings, writeSetting } from './engine-settings.mjs';
import { logSettingChange } from './agent-setting-log.mjs';
import { effortLevels } from './engine-effort.mjs';
import { isUuid } from './uuid.mjs';

// An Agent's thinking level (#179): the key `agent.reasoning_effort` of the Agent's own Engine profile, written through
// #125's writeSetting (one key, read back) and never through a route of its own. The Engine's own source decides the
// choices (hermes_constants.py 1073: `none` plus `minimal`…`ultra`) and an absent value reads as medium. Only the Owner
// changes it: check_agent_owner_setting checks the save before the Engine is written, and logSettingChange writes one
// Company log row with the old and new level once the Engine holds it. An Agent still on the Company's shared `co-`
// profile would change the main Agent too, so it is refused unless that profile is its own (agentTarget `own`, as #29
// decided for models).

const refused=state=>({state,effort:null});

// One save of the thinking level from the Agent's page. States: written (with the level the Engine holds), invalid (a
// value that is not one of the Engine's eight), notOwn (an Agent sharing another Agent's profile, or one not seen),
// notAllowed (below Owner), noEngine, or the Engine's refused / unreachable / failed / mismatch. It runs after the
// Company's setting writes before it have ended, as they do (#436), so an overlapping save never reads a level another
// is still changing (#1545).
/** @param {any} db @param {{company:string,agent:unknown,effort:unknown}} request */
export const changeAgentEffort=(db,request)=>withCompanySettings(request?.company,()=>changeEffort(db,request));
/** @param {any} db @param {{company:string,agent:unknown,effort:unknown}} request */
async function changeEffort(db,{company,agent,effort}) {
 if(!isUuid(company)||!isUuid(agent)) return refused('invalid');
 if(typeof effort!=='string'||!effortLevels.includes(effort)) return refused('invalid');
 const gate=await agentGate(db,{company,agent,check:'check_agent_owner_setting'});
 if(gate.state!=='allowed') return refused(gate.state);
 const written=await writeSetting(gate.target.engine,{setting:'agent.reasoning_effort',value:effort});
 if(written.state==='invalid'||written.state==='owned'||written.state==='unknown'||written.state==='installOnly'||written.state==='profileOnly') return refused('invalid');
 if(written.state!=='saved'&&written.state!=='unchanged') return refused(written.state);
 // One row, with both levels: the Engine holds the new one and the reader keeps what it changed from. A save tried again
 // after a lost row completes it, and one that changed nothing writes none (#1545).
 const logged=await logSettingChange(db,{company,agent,setting:'agent.reasoning_effort',old:written.old,new:written.new,changed:written.state==='saved'});
 if(!logged) return refused('failed');
 return {state:'written',effort};
}
