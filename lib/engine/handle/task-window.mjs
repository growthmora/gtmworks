import { engineOf } from '../../company-engine.mjs';
import { withCause } from '../transport.mjs';
import { manage, reachable, refusal } from '../wire.mjs';
import { isTaskId } from '../../task-id.mjs';
import { boardSlugOf } from '../../board-slug.mjs';

// The Engine routes the Task window calls that the board's own read does not carry (#2158): the Engine's model options,
// a Task's worker log, its priority, model override, workspace, skills, goal mode, result and child results, and the
// removal of a person's file. They live here, apart from lib/engine/board.mjs, so a pull request that only opens a
// Task's window touches no module the shared browser fake imports (the `specs` job repeats every spec importing a
// changed helper); the routes and answers are the pinned Engine's own, plugin_api.py in v0.23.0.
const resultText=value=>typeof value==='string'&&value.trim()?value:null;
const shortText=(value,limit)=>typeof value==='string'&&value.trim()?value.trim().slice(0,limit):null;
const listOf=list=>Array.isArray(list)?list.filter(item=>item&&typeof item==='object'):[];
// Every call but the model options names the board the Task is on (#2162): a Task's id is the Engine's within its board.
export const onBoard=(path,board)=>`${path}${path.includes('?')?'&':'?'}board=${encodeURIComponent(boardSlugOf(board)??'default')}`;
const statusOrArchived=value=>typeof value==='string'&&value?value:null;

/** @typedef {{kind:string,severity:'warning'|'error'|'critical',title:string,detail:string,reclaim:boolean,reassign:boolean,reclaimFirst:boolean}} TaskDiagnostic */
/** @typedef {{priority:number,workspaceKind:string|null,workspacePath:string|null,skills:string[],goalMode:boolean,goalMaxTurns:number|null,modelOverride:string|null,providerOverride:string|null,result:string|null,childResults:{id:string,title:string,status:string,result:string|null}[],diagnostics:TaskDiagnostic[]}} TaskWindowFields */
/** @typedef {{address:string,key:string,managementAddress?:string}} Connection */

// A Task's warning flags (task.diagnostics, #2159): Hermes's own distress signals, each with the recovery acts it offers.
// Only the two a person may take from the window are kept, reclaim and reassign (an unblock is the window's Unblock, a
// comment its comment field); the title and detail are the Engine's own words.
const severities=new Set(['warning','error','critical']);
function diagnosticsOf(list) {
 return listOf(list).slice(0,20).flatMap(row=>{
  const kind=shortText(row.kind,100); if(!kind) return [];
  const acts=listOf(row.actions);
  const reassign=acts.find(act=>act.kind==='reassign');
  return [{kind,severity:severities.has(row.severity)?row.severity:'warning',title:shortText(row.title,200)??kind,detail:shortText(row.detail,1000)??'',
   reclaim:acts.some(act=>act.kind==='reclaim'),reassign:!!reassign,reclaimFirst:reassign?.payload?.reclaim_first===true}];
 });
}

/**
 * One Task's window fields (GET /tasks/{id}): the Engine's own priority, model override, workspace, skills, goal mode and
 * result, each child's result and its warning flags, none of which the board read keeps.
 * @param {string} company @param {string} [board] @returns {Promise<{state:'found',fields:TaskWindowFields}|{state:'missing'|'invalid'|'noEngine'|'refused'|'unreachable'|'failed',fields:null}>}
 */
export async function readTaskWindow(company,id,board='default') {
 if(!isTaskId(id)) return {state:'invalid',fields:null};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine',fields:null};
 if(!reachable(connection)) return {state:'unreachable',fields:null};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board));
  if(response.status===404) return {state:'missing',fields:null};
  if(!response.ok) return {state:refusal(response),fields:null};
  const task=result?.task;
  if(!task||typeof task!=='object') return {state:'failed',fields:null};
  const skills=Array.isArray(task.skills)?task.skills.filter(skill=>typeof skill==='string'&&skill.trim()).slice(0,50).map(skill=>skill.slice(0,100)):[];
  const childResults=listOf(result.child_results).filter(row=>isTaskId(row.id)).map(row=>({id:row.id,title:typeof row.title==='string'?row.title:'',
   status:statusOrArchived(row.status)??'todo',result:resultText(row.result)??resultText(row.latest_summary)}));
  return {state:'found',fields:{
   priority:Number.isSafeInteger(task.priority)?task.priority:0,
   workspaceKind:typeof task.workspace_kind==='string'&&task.workspace_kind?task.workspace_kind.slice(0,40):null,
   workspacePath:typeof task.workspace_path==='string'&&task.workspace_path?task.workspace_path.slice(0,500):null,
   skills,goalMode:task.goal_mode===true,goalMaxTurns:Number.isSafeInteger(task.goal_max_turns)&&task.goal_max_turns>0?task.goal_max_turns:null,
   modelOverride:shortText(task.model_override,200),providerOverride:shortText(task.provider_override,100),
   result:resultText(task.result),childResults,diagnostics:diagnosticsOf(task.diagnostics)}};
 } catch(error) { return withCause({state:'unreachable',fields:null},error); }
}

/**
 * The Engine's own model options (GET /model-options): the providers and models a Task may be given.
 * @param {string} company @returns {Promise<{state:'found',providers:{slug:string,label:string,models:string[]}[]}|{state:'noEngine'|'refused'|'unreachable'|'failed',providers:null}>}
 */
export async function readModelOptions(company) {
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine',providers:null};
 if(!reachable(connection)) return {state:'unreachable',providers:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/model-options',{timeout:15000});
  if(!response.ok) return {state:refusal(response),providers:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.providers)) return {state:'failed',providers:null};
  const providers=listOf(result.providers).flatMap(provider=>{
   const slug=shortText(provider.slug,100); const models=Array.isArray(provider.models)?provider.models.filter(model=>typeof model==='string'&&model.trim()).slice(0,200).map(model=>model.slice(0,200)):[];
   return slug&&models.length?[{slug,label:shortText(provider.label,200)??slug,models}]:[];
  });
  return {state:'found',providers};
 } catch(error) { return withCause({state:'unreachable',providers:null},error); }
}

/**
 * A Task's worker log (GET /tasks/{id}/log): the last bytes its Agent's worker wrote. The path the Engine keeps it at is
 * never returned.
 * @param {string} company @param {string} id @param {{tail?:number,board?:string}} [asked]
 * @returns {Promise<{state:'found',exists:boolean,content:string,size:number,truncated:boolean}|{state:'missing'|'noEngine'|'refused'|'unreachable'|'failed'}>}
 */
export async function readTaskLog(company,id,{tail=100000,board='default'}={}) {
 if(!isTaskId(id)) return {state:'missing'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/log?tail=${tail}`,board),{timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(!response.ok) return {state:refusal(response)};
  if(!result||typeof result!=='object') return {state:'failed'};
  const content=typeof result.content==='string'?result.content:'';
  return {state:'found',exists:result.exists===true,content:content.slice(0,tail),
   size:Number.isSafeInteger(result.size_bytes)&&result.size_bytes>=0?result.size_bytes:0,truncated:result.truncated===true};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * One of a Card's files removed (DELETE /attachments/{id}).
 * @param {string} company @param {number} id @param {string} [board] @returns {Promise<{state:'removed'|'missing'|'noEngine'|'refused'|'unreachable'}>}
 */
export async function removeTaskFile(company,id,board='default') {
 if(!Number.isSafeInteger(id)||id<1) return {state:'missing'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response}=await manage(connection,onBoard(`/api/plugins/kanban/attachments/${id}`,board),{method:'DELETE',timeout:15000});
  if(response.status===404) return {state:'missing'};
  return {state:response.ok?'removed':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * The Task window's Engine writes (PATCH /tasks/{id}): a priority, a model override and its clearing, or a completion's
 * summary and result. Only the fields named are sent; the Engine's refusal is returned with its line.
 * @param {string} company
 * @param {{id:string,priority?:number,model?:string,provider?:string|null,clearModel?:boolean,status?:string,summary?:string,result?:string,board?:string}} change
 * @returns {Promise<{state:'edited'}|{state:'refused',detail:string}|{state:'missing'|'invalid'|'noEngine'|'unreachable'}>}
 */
export async function editTaskFields(company,{id,priority,model,provider,clearModel,status,summary,result,board='default'}) {
 if(!isTaskId(id)) return {state:'missing'};
 const connection=await engineOf(company);
 if(!connection) return {state:'noEngine'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result:answer}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board),{method:'PATCH',timeout:15000,
   body:{...status!==undefined?{status}:{},...summary!==undefined?{summary}:{},...result!==undefined?{result}:{},...priority!==undefined?{priority}:{},
    ...clearModel?{clear_model_override:true}:model!==undefined?{model_override:model,...provider?{provider_override:provider}:{}}:{}}});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400&&(status!==undefined||priority!==undefined||model!==undefined||clearModel))
   return {state:'refused',detail:typeof answer?.detail==='string'?answer.detail.slice(0,500):''};
  if(response.status===400||response.status===422) return {state:'invalid'};
  if(!response.ok) return {state:'unreachable'};
  return {state:'edited'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}
