import { agentGate } from './agent-gate.mjs';
import { secretLike } from './secret-text.mjs';
import { isUuid } from './uuid.mjs';

// An Agent renamed from its page in Settings (#1569). The name to show is Hermes's: its profile's display_name, written by
// gtmworks's plugin with Hermes's own set_profile_display_name (lib/engine/plugin.mjs renameAgentProfile), the profile id
// that gtmworks maps the Agent by never changed. gtmworks keeps the same name in hermes_agents.name, which the `@` handle,
// the sidebar and the Activity log read, so the database changes it in the same request (rename_agent), with one row of
// the Company log naming the person, the old name and the new one. Past messages and old log rows are not rewritten.
//
// `db` is the signed-in person's own session. Every check is made before the Engine is written: the name as the plugin's
// make tool checks it (trimmed, 1 to 64 characters, nothing like a secret), a Manager and up who sees the Agent on its own
// profile (check_agent_setting, as About), and no other Agent of the Company with that name (check_agent_name). The
// plugin refuses a name another profile of the Engine shows too. A database that fails after the Engine was written gets
// the Engine's old name back, so the two never part.

const nameLimit=64;

/** The name as it is kept, or why it is refused.
 * @param {unknown} name @returns {{state:'ok',name:string}|{state:'empty'|'tooLong'|'secret'}} */
export function cleanAgentName(name) {
 const kept=typeof name==='string'?name.trim():'';
 if(!kept) return {state:'empty'};
 if(kept.length>nameLimit) return {state:'tooLong'};
 if(secretLike(kept)) return {state:'secret'};
 return {state:'ok',name:kept};
}

/** @param {any} db @param {{company:string,agent:unknown,name:unknown}} request
 * @returns {Promise<{state:'written',name:string}|{state:'invalid'|'empty'|'tooLong'|'secret'|'taken'|'notOwn'|'notAllowed'|'noEngine'|'refused'|'unreachable'|'failed',name:null}>} */
export async function changeAgentName(db,{company,agent,name}) {
 if(!isUuid(company)||!isUuid(agent)||typeof name!=='string') return {state:'invalid',name:null};
 const clean=cleanAgentName(name);
 if(clean.state!=='ok') return {state:clean.state,name:null};
 const gate=await agentGate(db,{company,agent,check:'check_agent_setting'});
 if(gate.state!=='allowed') return {state:gate.state,name:null};
 const checked=await db.rpc('check_agent_name',{c:company,agent,new_name:clean.name});
 if(checked.error) return {state:refusal(checked.error.message),name:null};
 const target=gate.target;
 const renamed=await target.engine.plugin.renameAgent({profile:target.profile,name:clean.name});
 if(renamed.state!=='renamed') return {state:renamed.state==='missing'?'failed':renamed.state,name:null};
 const kept=await db.rpc('rename_agent',{c:company,agent,new_name:clean.name});
 if(kept.error||typeof kept.data!=='string') {
  // The Engine holds a name the database refused: it gets its old one back. A profile that showed none keeps the new one,
  // which no reader of gtmworks's own names sees.
  if(renamed.old&&renamed.old!==clean.name) await target.engine.plugin.renameAgent({profile:target.profile,name:renamed.old}).catch(()=>null);
  return {state:kept.error?refusal(kept.error.message):'failed',name:null};
 }
 return {state:'written',name:kept.data};
}

/** @param {string} message */
const refusal=message=>message==='agentSettingNotAllowed'?'notAllowed':message==='agentNameTaken'?'taken':message==='agentNameInvalid'?'invalid':'failed';
