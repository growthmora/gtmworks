import { agentGate, agentTarget } from './agent-gate.mjs';
import { engineSettings, readAgentSettings, withCompanySettings } from './engine-settings.mjs';
import { logSettingChange } from './agent-setting-log.mjs';
import { isUuid } from './uuid.mjs';

// What an Agent's Memory tab shows past its notes (#3707, docs/engine-probes/memory-learning.md): how its memory works
// (five keys of its own profile) and its long-term memory provider. Both are the Engine's alone; gtmworks keeps nothing
// of them. Any Member who sees the Agent reads them. An Administrator changes each key through the one write path for an
// Engine setting (POST /api/agent-settings) and the provider here, with one row of the Company log for each.
export const memoryKeys=Object.freeze({on:'memory.memory_enabled',peopleOn:'memory.user_profile_enabled',
 limit:'memory.memory_char_limit',peopleLimit:'memory.user_char_limit',nudge:'memory.nudge_interval'});
const memoryList=engineSettings.filter(entry=>Object.values(memoryKeys).includes(entry.key));
const providerName=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** @param {any[]|null} settings @param {string} key */
const valueOf=(settings,key)=>settings?.find(setting=>setting.key===key)?.value??null;
/** @param {any[]|null} settings */
function memoryOf(settings) {
 if(!settings) return null;
 const flag=key=>{ const value=valueOf(settings,key); return typeof value==='boolean'?value:null; };
 const count=key=>{ const value=valueOf(settings,key); return typeof value==='number'&&Number.isFinite(value)?value:null; };
 return {on:flag(memoryKeys.on),peopleOn:flag(memoryKeys.peopleOn),limit:count(memoryKeys.limit),peopleLimit:count(memoryKeys.peopleLimit),nudge:count(memoryKeys.nudge)};
}

// The tab's one read: the five keys and the provider status, each null when the Engine could not answer it. `own` says
// whether the Agent runs on its own profile, which every write needs (a write to a shared one would change another
// Agent too). States: found, invalid, missing (not seen), noEngine.
/** @param {any} db @param {{company:unknown,agent:unknown}} request @returns {Promise<import('./agent-memory-settings.d.mts').AgentMemorySettings>} */
export async function readAgentMemorySettings(db,{company,agent}) {
 if(!isUuid(company)||!isUuid(agent)) return {state:'invalid'};
 const target=await agentTarget(db,company,agent);
 if(target.state==='noEngine') return {state:'noEngine'};
 if(target.state!=='found') return {state:'missing'};
 const [read,status]=await Promise.all([readAgentSettings(db,{company,agent,list:memoryList}),target.engine.memory.status()]);
 return {state:'found',own:target.own,settings:memoryOf(read.agents?.[0]?.settings??null),
  provider:status.state==='found'?{active:status.active,providers:status.providers}:null};
}

// One provider's fields, for the Administrator who sets it up: what the Engine holds of each, a secret only as set or not.
/** @param {any} db @param {{company:unknown,agent:unknown,provider:unknown}} request */
export async function readAgentMemoryProvider(db,{company,agent,provider}) {
 if(!isUuid(company)||!isUuid(agent)||typeof provider!=='string'||!providerName.test(provider)) return {state:'invalid'};
 const target=await agentTarget(db,company,agent);
 if(target.state==='noEngine') return {state:'noEngine'};
 if(target.state!=='found') return {state:'missing'};
 return target.engine.memory.fields(provider);
}

// A field value the provider's form sends: text, a number or yes/no, never an object; a secret is never among them.
const fieldValue=value=>typeof value==='string'?value.length<=2000:typeof value==='number'?Number.isFinite(value):typeof value==='boolean';
/** @param {unknown} values */
export function validProviderValues(values) {
 if(values===undefined) return true;
 if(!values||typeof values!=='object'||Array.isArray(values)) return false;
 const entries=Object.entries(values);
 return entries.length<=20&&entries.every(([key,value])=>/^[a-z][a-z0-9_]{0,63}$/.test(key)&&fieldValue(value));
}

// The Administrator's change of the long-term memory: a provider used ('' the built-in notes alone), with its fields
// saved first when they are sent. The Engine decides whether the provider is ready and refuses one that is not with its
// own words (`refused`); fields it took before refusing stay saved, as the Engine keeps them. A secret is never a field
// sent here: the gate refuses any field the provider names a secret, so its key is set in Settings › Tools' keys alone.
// One Company log row names the provider before and after when the one in use changed. States: chosen (with the
// provider in use), invalid, notOwn, notAllowed (not an active Owner), noEngine, or the Engine's refused / unreachable /
// failed.
/** @param {any} db @param {{company:unknown,agent:unknown,provider:unknown,values?:unknown}} request */
export const changeAgentMemoryProvider=(db,request)=>withCompanySettings(request?.company,()=>changeProvider(db,request));
/** @param {any} db @param {{company:unknown,agent:unknown,provider:unknown,values?:unknown}} request */
async function changeProvider(db,{company,agent,provider,values}) {
 if(!isUuid(company)||!isUuid(agent)||typeof provider!=='string'||(provider!==''&&!providerName.test(provider))||!validProviderValues(values)||(provider===''&&values!==undefined)) return {state:'invalid'};
 const gate=await agentGate(db,{company,agent,check:'check_agent_owner_setting'});
 if(gate.state!=='allowed') return {state:gate.state};
 const memory=gate.target.engine.memory;
 const before=await memory.status();
 if(before.state!=='found') return {state:before.state};
 const sent=/** @type {Record<string,string|number|boolean>|undefined} */(values);
 if(sent&&Object.keys(sent).length) {
  const fields=await memory.fields(provider);
  if(fields.state!=='found') return {state:fields.state==='missing'?'invalid':fields.state};
  const kinds=new Map(fields.fields.map(field=>[field.key,field.kind]));
  if(Object.keys(sent).some(key=>!kinds.has(key)||kinds.get(key)==='secret')) return {state:'invalid'};
 }
 const changed=sent&&Object.keys(sent).length?await memory.save(provider,sent):await memory.choose(provider);
 if(changed.state!=='chosen') return {state:changed.state};
 // A save that kept the provider in use writes no row, but completes one a failed save left owed (#1545).
 const logged=await logSettingChange(db,{company,agent,setting:'memory.provider',old:before.active,new:changed.active,changed:changed.active!==before.active});
 if(!logged) return {state:'failed'};
 return {state:'chosen',active:changed.active};
}
