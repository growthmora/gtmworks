import { engineOf } from '../../company-engine.mjs';
import { withCause } from '../transport.mjs';
import { manage, reachable, refusal } from '../wire.mjs';
import { isTaskId } from '../../task-id.mjs';
import { onBoard } from './task-window.mjs';

// The Engine routes the Task window's recovery, triage and notification controls call (#2159): Specify and Decompose
// (POST /tasks/{id}/specify and /decompose), reassign (POST /tasks/{id}/reassign), terminate a Run (POST
// /runs/{id}/terminate) and the home-channel toggles (GET /home-channels, POST and DELETE
// /tasks/{id}/home-subscribe/{platform}). Reclaim is the board module's own (lib/engine/board.mjs reclaimTask). The routes
// and their answers are the pinned Engine's own, plugins/kanban/dashboard/plugin_api.py in v0.23.0, and live here, apart
// from lib/engine/board.mjs, as the Task window's other routes do (lib/engine/handle/task-window.mjs).
//
// Specify and Decompose call the Engine's auxiliary model and can take tens of seconds; a model that does not answer well
// is not an HTTP error but `ok: false` with a reason, which is returned as `declined` for the window to say.
const long=120000;
const platformName=/^[a-z][a-z0-9_-]{0,39}$/;
const trimmed=value=>typeof value==='string'&&value.trim()?value.trim().slice(0,500):null;
const reasonOf=value=>trimmed(value)??'';

/**
 * Specify (POST /tasks/{id}/specify) or Decompose (POST /tasks/{id}/decompose) a Task in Triage, with `author` the
 * person's name, which the Engine writes on the audit comment it leaves.
 * @param {string} company @param {{id:string,act:'specify'|'decompose',author:string,board?:string}} asked
 * @returns {Promise<{state:'done',title:string|null,children:string[]}|{state:'declined',reason:string}|{state:'missing'|'invalid'|'noEngine'|'refused'|'unreachable'}>}
 */
export async function triageTask(company,{id,act,author,board='default'}) {
 if(!isTaskId(id)) return {state:'invalid'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/${act}`,board),{method:'POST',timeout:long,body:{author}});
  if(response.status===404) return {state:'missing'};
  if(!response.ok) return {state:refusal(response)};
  if(!result||typeof result!=='object') return {state:'unreachable'};
  if(result.ok!==true) return {state:'declined',reason:reasonOf(result.reason)};
  const children=Array.isArray(result.child_ids)?result.child_ids.filter(isTaskId).slice(0,50):[];
  return {state:'done',title:trimmed(result.new_title),children:result.fanout===true?children:[]};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * How much work a Task may be, guessed by the Engine's auxiliary model (POST /tasks/{id}/estimate, or POST /estimate for a
 * title and description that are no Task yet, plugin_api.py _run_estimate): the tokens, the size and one line of why. A
 * model that gave none is `declined`; the Engine's own reason names its error's class, so it stays here.
 * @param {string} company @param {{id:string,board?:string}|{title:string,body:string,board?:string}} asked
 * @returns {Promise<{state:'estimated',tokens:number|null,size:'S'|'M'|'L'|null,why:string|null}|{state:'declined'|'missing'|'invalid'|'noEngine'|'refused'|'unreachable'}>}
 */
export async function estimateTask(company,asked) {
 const known='id' in asked;
 if(known&&!isTaskId(asked.id)) return {state:'invalid'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/${known?`tasks/${encodeURIComponent(asked.id)}/`:''}estimate`,asked.board??'default'),
   {method:'POST',timeout:long,body:known?{}:{title:asked.title,body:asked.body}});
  if(response.status===404) return {state:'missing'};
  if(!response.ok) return {state:refusal(response)};
  if(result?.ok!==true) return {state:'declined'};
  const tokens=Number.isSafeInteger(result.est_tokens)&&result.est_tokens>0?result.est_tokens:null;
  const size=['S','M','L'].includes(result.complexity)?result.complexity:null;
  return tokens||size?{state:'estimated',tokens,size,why:trimmed(result.rationale)}:{state:'declined'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * A Task given to another profile (POST /tasks/{id}/reassign), reclaiming its open Run first when `reclaimFirst`. A Task
 * still running with no reclaim, or one the Engine does not know, is refused (409).
 * @param {string} company @param {{id:string,profile:string,reclaimFirst:boolean,reason:string,board?:string}} change
 * @returns {Promise<{state:'reassigned'}|{state:'refused',detail:string}|{state:'missing'|'invalid'|'noEngine'|'unreachable'}>}
 */
export async function reassignTask(company,{id,profile,reclaimFirst,reason,board='default'}) {
 if(!isTaskId(id)||!/^[A-Za-z0-9_-]{1,64}$/.test(profile)) return {state:'invalid'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/reassign`,board),{method:'POST',timeout:15000,
   body:{profile,reclaim_first:reclaimFirst,reason}});
  if(response.status===404) return {state:'missing'};
  if(response.status===409) return {state:'refused',detail:reasonOf(result?.detail)};
  if(response.status===400||response.status===422) return {state:'invalid'};
  return response.ok?{state:'reassigned'}:{state:'unreachable'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * A Run ended with its worker (POST /runs/{id}/terminate): the Engine's own SIGTERM then SIGKILL and its bookkeeping, as
 * a reclaim. A Run that already ended, or whose Task can no longer be reclaimed, is `ended` (409).
 * @param {string} company @param {{run:number,reason:string,board?:string}} stop
 * @returns {Promise<{state:'terminated'|'ended'|'missing'|'invalid'|'noEngine'|'unreachable'}>}
 */
export async function terminateRun(company,{run,reason,board='default'}) {
 if(!Number.isSafeInteger(run)||run<1) return {state:'invalid'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response}=await manage(connection,onBoard(`/api/plugins/kanban/runs/${run}/terminate`,board),{method:'POST',timeout:15000,body:{reason}});
  if(response.status===404) return {state:'missing'};
  if(response.status===409) return {state:'ended'};
  return response.ok?{state:'terminated'}:{state:'unreachable'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * The messaging platforms the Engine has connected (those with a home channel), with whether the Task is subscribed to
 * each (GET /home-channels?task_id=). A home channel's chat id is never returned: only its platform and its name.
 * @param {string} company @param {string} id @param {string} [board]
 * @returns {Promise<{state:'found',channels:{platform:string,name:string,subscribed:boolean}[]}|{state:'invalid'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function readHomeChannels(company,id,board='default') {
 if(!isTaskId(id)) return {state:'invalid'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/home-channels?task_id=${encodeURIComponent(id)}`,board),{timeout:15000});
  if(!response.ok) return {state:response.status===404?'unreachable':refusal(response)};
  if(!result||typeof result!=='object'||!Array.isArray(result.home_channels)) return {state:'failed'};
  const channels=result.home_channels.filter(row=>row&&typeof row==='object'&&typeof row.platform==='string'&&platformName.test(row.platform))
   .slice(0,50).map(row=>({platform:row.platform,name:trimmed(row.name)??row.platform,subscribed:row.subscribed===true}));
  return {state:'found',channels};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * A Task subscribed to a platform's home channel, or unsubscribed from it (POST or DELETE
 * /tasks/{id}/home-subscribe/{platform}). A platform with no home channel is `noHome` (404).
 * @param {string} company @param {{id:string,platform:string,on:boolean,board?:string}} toggle
 * @returns {Promise<{state:'set'|'noHome'|'missing'|'invalid'|'noEngine'|'unreachable'}>}
 */
export async function setHomeSubscription(company,{id,platform,on,board='default'}) {
 if(!isTaskId(id)||!platformName.test(platform)) return {state:'invalid'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/home-subscribe/${encodeURIComponent(platform)}`,board),{method:on?'POST':'DELETE',timeout:15000});
  if(response.status===404) return {state:/home channel/i.test(reasonOf(result?.detail))?'noHome':'missing'};
  return response.ok?{state:'set'}:{state:'unreachable'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}
