import { manage, reachable, refusal } from './wire.mjs';

// The Engine's Kanban orchestration (spec #2118, #2163): the knobs in config.yaml that decide which profile routes a
// Task, which profile takes one with no Agent, whether new triage Tasks are broken up, and whether a Task's children are
// promoted when it finishes; the roster of profiles with the descriptions the orchestrator reads; and the Engine's own
// describer. They are routes of the Kanban plugin on the management listener (plugins/kanban/dashboard/plugin_api.py,
// docs/engine-probes/kanban-board.md): GET/PUT /orchestration, GET /profiles, PATCH /profiles/{name} and
// POST /profiles/{name}/describe-auto. Nothing of them is kept in gtmworks, and no answer here leaves the handle.
//
// A profile name is the Engine's own (its root profile is `default`). The profile names are read and written here and
// turned into Agents by the caller, which is the one place that knows gtmworks's people (lib/company-orchestration.mjs).

const profileName=/^[A-Za-z0-9_-]{1,64}$/;
const text=value=>typeof value==='string'?value:'';
const profile=(value,fallback='')=>typeof value==='string'&&(value===''||profileName.test(value))?value:fallback;

/** @typedef {{orchestrator:string,defaultAssignee:string,autoDecompose:boolean,autoPromoteChildren:boolean,resolvedOrchestrator:string,resolvedDefaultAssignee:string,activeProfile:string}} EngineOrchestration */
/** @typedef {{name:string,description:string,descriptionAuto:boolean,isDefault:boolean}} EngineRosterProfile */

/** The settings the Engine answers with, read once, or why they could not be read. @param {{address:string,key:string,managementAddress?:string}} connection */
export async function readOrchestration(connection) {
 if(!reachable(connection)) return {state:'unreachable',settings:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/orchestration');
  if(!response.ok) return {state:refusal(response),settings:null};
  const settings=orchestrationOf(result);
  return settings?{state:'found',settings}:{state:'failed',settings:null};
 } catch { return {state:'unreachable',settings:null}; }
}

/** The Engine's own read of one settings answer, or null for one that cannot be drawn. @param {any} result @returns {EngineOrchestration|null} */
function orchestrationOf(result) {
 if(!result||typeof result!=='object') return null;
 return {orchestrator:profile(result.orchestrator_profile),defaultAssignee:profile(result.default_assignee),
  autoDecompose:result.auto_decompose!==false,autoPromoteChildren:result.auto_promote_children!==false,
  resolvedOrchestrator:profile(result.resolved_orchestrator_profile),resolvedDefaultAssignee:profile(result.resolved_default_assignee),
  activeProfile:profile(result.active_profile)};
}

/**
 * One settings change, sent with only the fields it names, as the Engine writes only what it is sent. `change` holds
 * Engine names: `orchestrator_profile`, `default_assignee` ('' clears), `auto_decompose`, `auto_promote_children`.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {Record<string,string|boolean>} change
 * @returns {Promise<{state:'saved',settings:EngineOrchestration}|{state:'invalid'|'refused'|'unreachable'|'failed',settings:null}>}
 */
export async function writeOrchestration(connection,change) {
 if(!reachable(connection)) return {state:'unreachable',settings:null};
 const body={};
 for(const [key,value] of Object.entries(change??{})) {
  if(key==='orchestrator_profile'||key==='default_assignee') { if(typeof value!=='string'||value&&!profileName.test(value)) return {state:'invalid',settings:null}; body[key]=value; }
  else if(key==='auto_decompose'||key==='auto_promote_children') { if(typeof value!=='boolean') return {state:'invalid',settings:null}; body[key]=value; }
  else return {state:'invalid',settings:null};
 }
 if(!Object.keys(body).length) return {state:'invalid',settings:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/orchestration',{method:'PUT',body,timeout:15000});
  if(response.status===400||response.status===422) return {state:'invalid',settings:null};
  if(!response.ok) return {state:refusal(response),settings:null};
  const settings=orchestrationOf(result);
  return settings?{state:'saved',settings}:{state:'failed',settings:null};
 } catch { return {state:'unreachable',settings:null}; }
}

/** The profiles the Engine holds with their descriptions, or why they could not be read. @param {{address:string,key:string,managementAddress?:string}} connection */
export async function readRoster(connection) {
 if(!reachable(connection)) return {state:'unreachable',profiles:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/profiles');
  if(!response.ok) return {state:refusal(response),profiles:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.profiles)) return {state:'failed',profiles:null};
  /** @type {EngineRosterProfile[]} */
  const profiles=result.profiles.flatMap(entry=>typeof entry?.name==='string'&&profileName.test(entry.name)
   ?[{name:entry.name,description:text(entry.description),descriptionAuto:entry.description_auto!==false,isDefault:entry.is_default===true}]:[]);
  return {state:'found',profiles};
 } catch { return {state:'unreachable',profiles:null}; }
}

/**
 * A profile's description written as a person wrote it. The Engine strips it, keeps it with `description_auto` false and
 * answers what it kept (PATCH /profiles/{name}); an empty string clears it.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{name:string,description:string}} change
 * @returns {Promise<{state:'written',description:string}|{state:'missing'|'invalid'|'refused'|'unreachable'|'failed',description:null}>}
 */
export async function writeDescription(connection,{name,description}) {
 if(!profileName.test(name)||typeof description!=='string') return {state:'invalid',description:null};
 if(!reachable(connection)) return {state:'unreachable',description:null};
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/profiles/${encodeURIComponent(name)}`,{method:'PATCH',body:{description},timeout:15000});
  if(response.status===404) return {state:'missing',description:null};
  if(response.status===400||response.status===422) return {state:'invalid',description:null};
  if(!response.ok) return {state:refusal(response),description:null};
  if(result?.ok!==true||typeof result.description!=='string') return {state:'failed',description:null};
  return {state:'written',description:result.description};
 } catch { return {state:'unreachable',description:null}; }
}

/**
 * The Engine's own describer for a profile (POST /profiles/{name}/describe-auto): the Engine writes the description with
 * `description_auto` true and answers `ok` with the reason it did not, as no HTTP error. `overwrite` lets it replace a
 * description a person wrote; the call is a model call, so it is given the Engine's own time.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{name:string,overwrite:boolean}} change
 * @returns {Promise<{state:'described',description:string}|{state:'notDescribed',reason:string}|{state:'missing'|'invalid'|'refused'|'unreachable'|'failed'}>}
 */
export async function describeAutomatically(connection,{name,overwrite}) {
 if(!profileName.test(name)||typeof overwrite!=='boolean') return {state:'invalid'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/profiles/${encodeURIComponent(name)}/describe-auto`,{method:'POST',body:{overwrite},timeout:90000});
  if(response.status===404) return {state:'missing'};
  if(response.status===400||response.status===422) return {state:'invalid'};
  if(!response.ok) return {state:refusal(response)};
  if(result?.ok===true&&typeof result.description==='string'&&result.description.trim()) return {state:'described',description:result.description};
  if(result?.ok===false) return {state:'notDescribed',reason:text(result.reason)};
  return {state:'failed'};
 } catch { return {state:'unreachable'}; }
}
