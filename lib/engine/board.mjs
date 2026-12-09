import { withCause, engineSocket, bodyLimit, engineRequest } from './transport.mjs';
import { manage, reachable, refusal } from './wire.mjs';
import { boundedBytes } from './files.mjs';
import { downloadTime } from './sessions.mjs';
import { oneAtATime } from '../one-at-a-time.mjs';
import { isTaskId } from '../task-id.mjs';
import { blockLoopTriage, statusLeft } from '../kanban-lifecycle.mjs';

// The Engine's own Kanban board (spec #831, #2154; ADR 0050): one board for each Company, the Engine's default board,
// read on its management listener under /api/plugins/kanban (docs/engine-probes/kanban-board.md). gtmworks keeps no copy
// of a Task: each read is the Engine's answer, made into the few fields the screens draw.
//
// GET /board (plugins/kanban/dashboard/plugin_api.py get_board) answers every Task that is not archived, grouped by its
// status in the workflow's order, each column already in the Engine's own order. GET /workflow is the Engine's one
// definition of the columns (order, label, icon, drag target) and of the manual moves a person may ask for.

const profileName=/^[A-Za-z0-9_-]{1,64}$/;
const count=value=>Number.isSafeInteger(value)&&value>0?value:0;
const epoch=value=>Number.isFinite(value)?value:null;
const text=value=>typeof value==='string'?value:'';
const resultText=value=>typeof value==='string'&&value.trim()?value:null;
const shortText=(value,limit)=>typeof value==='string'&&value.trim()?value.trim().slice(0,limit):null;

// The Engine routes a Card whose Agent blocks for the same reason a second time in a row (an unblock between) to `triage`
// "for a human", with the event `block_loop_detected` (hermes_cli/kanban_db.py _route_block, BLOCK_RECURRENCE_LIMIT 2).
// The task keeps `block_kind` and `block_recurrences` until it is completed.
const blockRecurrenceLimit=2;
// `parents` counts the Cards a Card still waits for, those not done or archived (#906): the board's own count names every
// Card it was ever linked to, so a Card that may wait (`todo`) is read whole for it. `stopped` says a `scheduled` Card was
// parked by a person (parkedByPerson), read whole the same way. `blockLoop` says a `triage` Card is there because the
// Engine handed it to a person after its Agent asked again (#1883, inBlockLoop), read whole the same way: the board
// names only its count of blocks, which a person's later move to triage keeps.
/** @typedef {{id:string,title:string,status:string,assignee:string|null,tenant:string|null,createdAt:number|null,completedAt:number|null,failures:number,parents:number,stopped:boolean,blockLoop:boolean,comments:number}} EngineCard */
/** @typedef {{key:string,label:string,icon:string,dragTarget:boolean}} EngineWorkflowColumn */
/** @typedef {{columns:EngineWorkflowColumn[],manual:Record<string,string[]>,archived:string}} EngineWorkflow */

/** One task of the board's answer, or null for one that is not a Task gtmworks can draw. @param {any} task @returns {EngineCard|null} */
function cardOf(task) {
 if(!task||typeof task!=='object'||!isTaskId(task.id)||typeof task.status!=='string'||!task.status) return null;
 return {id:task.id,title:text(task.title),status:task.status,
  assignee:typeof task.assignee==='string'&&profileName.test(task.assignee)?task.assignee:null,
  tenant:typeof task.tenant==='string'&&task.tenant.trim()?task.tenant:null,
  createdAt:epoch(task.created_at),completedAt:epoch(task.completed_at),failures:count(task.consecutive_failures),
  parents:count(task.link_counts?.parents),stopped:false,blockLoop:task.status==='triage'&&count(task.block_recurrences)>=blockRecurrenceLimit,comments:count(task.comment_count)};
}

/**
 * The Engine's workflow: its board columns in its order, each with its label, its icon and whether a board offers it as
 * a drag target, and the manual moves a person may ask for by status. `archived` is outside every workflow: a filter,
 * never a column.
 * @param {{address:string,key:string,managementAddress?:string}} connection the Engine's record
 * @returns {Promise<{state:'found',workflow:EngineWorkflow}|{state:'refused'|'unreachable'|'failed',workflow:null}>}
 */
export async function readWorkflow(connection) {
 if(!reachable(connection)) return {state:'unreachable',workflow:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/workflow');
  if(!response.ok) return {state:refusal(response),workflow:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.columns)) return {state:'failed',workflow:null};
  /** @type {EngineWorkflowColumn[]} */
  const columns=result.columns.flatMap(column=>typeof column?.key==='string'&&column.key&&typeof column.label==='string'
   ?[{key:column.key,label:column.label,icon:typeof column.icon==='string'?column.icon:'',dragTarget:column.drag_target!==false}]:[]);
  if(!columns.length) return {state:'failed',workflow:null};
  /** @type {Record<string,string[]>} */
  const manual={};
  for(const [from,tos] of Object.entries(result.manual&&typeof result.manual==='object'?result.manual:{}))
   if(Array.isArray(tos)) manual[from]=tos.filter(to=>typeof to==='string');
  return {state:'found',workflow:{columns,manual,archived:typeof result.archived==='string'&&result.archived?result.archived:'archived'}};
 } catch(error) { return withCause({state:'unreachable',workflow:null},error); }
}

/** @typedef {{slug:string,label:string,models:string[]}} EngineModelProvider */

/**
 * The Engine's own model options (GET /model-options, plugin_api.py model_options): the providers and the models each
 * offers for a Task's override, so the window never shows a pair the Engine would refuse. An Engine that cannot answer
 * them says so, and the window lets a model be typed instead.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @returns {Promise<{state:'found',providers:EngineModelProvider[]}|{state:'refused'|'unreachable'|'failed',providers:null}>}
 */
export async function readModelOptions(connection) {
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
 * The Company's board: its Tasks in the Engine's order, or why it could not be read.
 * @param {{address:string,key:string,managementAddress?:string}} connection the Engine's record: the board is the
 *  Engine's, not one profile's
 * @returns {Promise<{state:'found',cards:EngineCard[]}|{state:'refused'|'unreachable'|'failed',cards:null}>}
 */
export async function readBoard(connection) {
 if(!reachable(connection)) return {state:'unreachable',cards:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/board');
  if(!response.ok) return {state:refusal(response),cards:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.columns)) return {state:'failed',cards:null};
  const cards=[...new Map(result.columns.flatMap(column=>Array.isArray(column?.tasks)?column.tasks:[]).map(cardOf).filter(card=>card!==null).map(card=>[card.id,card])).values()];
  // A Card the board's answer cannot say enough of is read whole: one parked (`scheduled`), one that may wait for
  // others (`todo` with a link), and one in `triage` the Engine may have handed to a person. One that cannot be read is
  // not shown stopped, waits for one Card, never more (the board's count names done parents too, and a `todo` Card the
  // Engine has not promoted waits for one at least), and keeps what its count of blocks says: a question.
  await Promise.all(cards.filter(card=>card.status==='scheduled'||card.status==='todo'&&card.parents>0||card.blockLoop).map(async card=>{
   const whole=await readTask(connection,card.id).catch(()=>null);
   Object.assign(card,whole?.state==='found'?{parents:whole.card.parents,stopped:whole.card.stopped,blockLoop:whole.card.blockLoop}:{parents:Math.min(card.parents,1)});
  }));
  return {state:'found',cards};
 } catch(error) { return withCause({state:'unreachable',cards:null},error); }
}

const statusOrArchived=value=>typeof value==='string'&&value?value:null;
// The events of a Card a person reads in its Activity, by the Engine's kinds (hermes_cli/kanban_db*.py _append_event):
// what was made, given, started, asked, asked again and handed to a person (#1883), sent for review, sent back,
// finished, stopped, failed, archived, edited or linked. The dispatcher's own plumbing (a worker spawned or registered,
// a claim refused or deferred, a heartbeat gone stale, a workspace) is no step of the work and is left out.
const shownEvents=new Set(['created','assigned','claimed','completed','blocked','block_loop_detected','unblocked','commented','review_requested','changes_requested','review_reopened',
 'archived','reclaimed','crashed','timed_out','gave_up','promoted','promoted_manual','edited','reprioritized','linked','unlinked','attached','attachment_removed',
 'scheduled','decomposed','status']);
const author=value=>typeof value==='string'&&value.trim()?value.trim().slice(0,200):'';

/** @typedef {{id:number,author:string,body:string,at:number|null}} EngineComment */
/** @typedef {{id:number,kind:string,at:number|null,run:number|null,assignee?:string|null,author?:string,made?:true}} EngineEvent */
/** @typedef {{id:number,profile:string|null,status:string,outcome:string|null,summary:string|null,startedAt:number|null,endedAt:number|null}} EngineRun */
/** @typedef {{id:string,title:string,status:string}} EngineLink */
/** @typedef {{id:string,title:string,status:string,result:string|null}} EngineChildResult */
/** @typedef {{id:number,name:string,type:string|null,size:number,by:string,at:number|null}} EngineAttachment */
/** @typedef {Omit<EngineCard,'comments'>&{body:string,summary:string|null,result:string|null,createdBy:string|null,priority:number,workspaceKind:string|null,workspacePath:string|null,skills:string[],goalMode:boolean,goalMaxTurns:number|null,modelOverride:string|null,providerOverride:string|null,comments:EngineComment[],events:EngineEvent[],runs:EngineRun[],waitsFor:EngineLink[],waitedBy:EngineLink[],childResults:EngineChildResult[],attachments:EngineAttachment[]}} EngineCardDetail */

/**
 * Whether a `scheduled` Card was parked by a person (#906): its latest `scheduled` event ends no Run. gtmworks parks a
 * Card only once no Run is open (a person's Stop after the Engine's reclaim, a restore from the archive), while an Agent's
 * own kanban_schedule ends the Run it is in, which the event names (kanban_db.py schedule_task). No such event says no one.
 * @param {EngineEvent[]} events
 */
function parkedByPerson(events) {
 const latest=events.filter(event=>event.kind==='scheduled').sort((a,b)=>a.id-b.id).at(-1);
 return !!latest&&latest.run===null;
}

// What happens to a Card while it stays where it is: a note, a file, an edit, a new Agent or a link. Every other event a
// person reads moves it.
const staysPut=new Set(['commented','attached','attachment_removed','edited','reprioritized','assigned','linked','unlinked']);
/**
 * Whether a `triage` Card is there because the Engine handed it to a person after its Agent asked again (#1883): the
 * latest event that moved it is `block_loop_detected`. A person's own move into triage after it makes it an idea.
 * @param {string} status @param {EngineEvent[]} events
 */
function inBlockLoop(status,events) {
 if(status!=='triage') return false;
 return events.filter(event=>!staysPut.has(event.kind)).sort((a,b)=>a.id-b.id).at(-1)?.kind==='block_loop_detected';
}

/**
 * A person's Stop names the Agent the Card already has as it parks it (holdTask, #1178): no change of hands, so an
 * `assigned` to the Agent the Card had is left out.
 * @param {EngineEvent[]} events in the Engine's order
 */
function withoutSameAgentAgain(events) {
 /** @type {string|null} */ let had=null;
 return events.filter(event=>{
  if(event.kind!=='assigned'&&event.kind!=='created') return true;
  const same=event.kind==='assigned'&&!!event.assignee&&event.assignee===had;
  had=event.assignee??null;
  return !same;
 });
}

/** @param {any} list @returns {any[]} */
const listOf=list=>Array.isArray(list)?list.filter(item=>item&&typeof item==='object'):[];

/**
 * One Card whole (GET /tasks/{id}, plugins/kanban/dashboard/plugin_api.py get_task): the task with its full latest
 * summary, its result, its priority, model override, workspace, skills and goal mode, its comments, its events a person
 * reads, its Runs, and the Cards it waits for and that wait for it with each child's result. Only the fields the Task
 * window draws are kept: no lock, worker, attachment path or event payload beyond the assignee an assignment names, a
 * comment's author and whether a Card was made already waiting. An archived Card is read too (its status `archived`).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id
 * @returns {Promise<{state:'found',card:EngineCardDetail}|{state:'missing'|'invalid'|'refused'|'unreachable'|'failed',card:null}>}
 */
export async function readTask(connection,id) {
 if(!isTaskId(id)) return {state:'invalid',card:null};
 if(!reachable(connection)) return {state:'unreachable',card:null};
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`);
  if(response.status===404) return {state:'missing',card:null};
  if(!response.ok) return {state:refusal(response),card:null};
  const task=result?.task;
  const card=task?.status==='archived'?cardOf({...task,status:'todo'}):cardOf(task);
  if(!card||card.id!==id) return {state:'failed',card:null};
  if(task.status==='archived') card.status='archived';
  const links=listOf(result.link_tasks).filter(other=>isTaskId(other.id))
   .map(other=>({id:other.id,title:text(other.title),status:statusOrArchived(other.status)??'todo'}));
  const linked=(/** @type {unknown} */ ids)=>Array.isArray(ids)?ids.filter(isTaskId).map(other=>links.find(found=>found.id===other)??{id:other,title:'',status:'todo'}):[];
  const comments=listOf(result.comments).map(comment=>({id:count(comment.id),author:author(comment.author),body:text(comment.body),at:epoch(comment.created_at)}));
  const events=listOf(result.events).filter(event=>shownEvents.has(event.kind)).map(event=>({id:count(event.id),kind:event.kind,at:epoch(event.created_at),
   run:Number.isSafeInteger(event.run_id)?event.run_id:null,
   // Whom the Card was given to: when it was made (`created`) and on each change (`assigned`).
   ...event.kind==='assigned'||event.kind==='created'?{assignee:typeof event.payload?.assignee==='string'&&profileName.test(event.payload.assignee)?event.payload.assignee:null}:{},
   ...event.kind==='commented'?{author:author(event.payload?.author)}:{},
   // A Card made already waiting (kanban_db.py create_task, initial_status="blocked", #1822): its `blocked` event's
   // reason is the Engine's word `initial_status`, not a question.
   ...event.kind==='blocked'&&event.payload?.reason==='initial_status'?{made:/** @type {const} */(true)}:{}}));
  const runs=listOf(result.runs).filter(run=>Number.isSafeInteger(run.id)).map(run=>({id:run.id,
   profile:typeof run.profile==='string'&&profileName.test(run.profile)?run.profile:null,status:text(run.status),
   outcome:typeof run.outcome==='string'?run.outcome:null,summary:typeof run.summary==='string'&&run.summary.trim()?run.summary:null,
   startedAt:epoch(run.started_at),endedAt:epoch(run.ended_at)}));
  // A Card's files (#843): each by its id, name, type, size, who added it and when; never the path the Engine keeps it at.
  const attachments=listOf(result.attachments).filter(row=>Number.isSafeInteger(row.id)&&row.id>0&&typeof row.filename==='string'&&row.filename)
   .map(row=>({id:row.id,name:row.filename.slice(0,255),type:typeof row.content_type==='string'&&row.content_type?row.content_type.slice(0,127).toLowerCase():null,
    size:Number.isSafeInteger(row.size)&&row.size>=0?row.size:0,by:author(row.uploaded_by),at:epoch(row.created_at)}));
  const parents=linked(result.links?.parents);
  // A child's result is what it finished with: the Agent's word in `result`, else the latest Run's summary.
  const childResults=listOf(result.child_results).filter(row=>isTaskId(row.id)).map(row=>({id:row.id,title:text(row.title),
   status:statusOrArchived(row.status)??'todo',result:resultText(row.result)??resultText(row.latest_summary)}));
  const skills=Array.isArray(task.skills)?task.skills.filter(skill=>typeof skill==='string'&&skill.trim()).slice(0,50).map(skill=>skill.slice(0,100)):[];
  return {state:'found',card:{...card,parents:parents.filter(other=>other.status!=='done'&&other.status!=='archived').length,
   stopped:card.status==='scheduled'&&parkedByPerson(events),blockLoop:inBlockLoop(card.status,events),body:text(task.body),summary:resultText(task.latest_summary),
   result:resultText(task.result),createdBy:typeof task.created_by==='string'&&profileName.test(task.created_by)?task.created_by:null,
   priority:Number.isSafeInteger(task.priority)?task.priority:0,
   workspaceKind:typeof task.workspace_kind==='string'&&task.workspace_kind?task.workspace_kind.slice(0,40):null,
   workspacePath:typeof task.workspace_path==='string'&&task.workspace_path?task.workspace_path.slice(0,500):null,
   skills,goalMode:task.goal_mode===true,goalMaxTurns:Number.isSafeInteger(task.goal_max_turns)&&task.goal_max_turns>0?task.goal_max_turns:null,
   modelOverride:shortText(task.model_override,200),providerOverride:shortText(task.provider_override,100),
   comments,events:withoutSameAgentAgain(events),runs,attachments,waitsFor:parents,waitedBy:linked(result.links?.children),childResults}};
 } catch(error) { return withCause({state:'unreachable',card:null},error); }
}

/**
 * The Card's worker log (GET /tasks/{id}/log, plugin_api.py get_task_log): the last `tail` bytes the Agent's worker wrote,
 * or none yet. The path the Engine keeps it at is not returned: no answer names where the Engine holds a file.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id @param {{tail?:number}} [asked]
 * @returns {Promise<{state:'found',exists:boolean,content:string,size:number,truncated:boolean}|{state:'missing'|'refused'|'unreachable'|'failed'}>}
 */
export async function readTaskLog(connection,id,{tail=100000}={}) {
 if(!isTaskId(id)) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/log?tail=${tail}`,{timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(!response.ok) return {state:refusal(response)};
  if(!result||typeof result!=='object') return {state:'failed'};
  return {state:'found',exists:result.exists===true,content:text(result.content).slice(0,tail),
   size:Number.isSafeInteger(result.size_bytes)&&result.size_bytes>=0?result.size_bytes:0,truncated:result.truncated===true};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

// The board's event stream (#840; plugin_api.py stream_events): a WebSocket on the management listener at
// /api/plugins/kanban/events, opened with a one-use ticket of 30 seconds (POST /api/auth/ws-ticket, minted with the
// Engine's key), so the key is never in the socket's address. With no `since` it starts at the board's tail, and every
// 300 ms sends the board's new task_events rows, at most 200, as {events, cursor}. Each event names its task; what
// leaves this file is only the ids of the Cards that changed, never a payload, the ticket or the address.
const followOpen=5000;
/**
 * Follows the board: `changed` is called with the ids of the Cards each frame of the stream names, and `ended` once,
 * when the stream ends after it opened. Answers the open stream (close it with `close`), or null when it does not open.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {{changed:(cards:string[])=>void,ended:()=>void}} listener
 * @returns {Promise<{close:()=>void}|null>}
 */
export async function followBoard(connection,{changed,ended}) {
 if(!reachable(connection)) return null;
 let ticket;
 try {
  const {response,result}=await manage(connection,'/api/auth/ws-ticket',{method:'POST',timeout:followOpen});
  ticket=response.ok&&typeof result?.ticket==='string'&&result.ticket?result.ticket:null;
 } catch { ticket=null; }
 if(!ticket) return null;
 return new Promise(resolve=>{
  let socket; let open=false; let over=false;
  const end=()=>{ if(over) return; over=true; clearTimeout(timer); try { socket?.close(); } catch { /* closed */ } if(open) ended(); else resolve(null); };
  const timer=setTimeout(end,followOpen);
  try { socket=engineSocket(connection,{path:'/api/plugins/kanban/events',search:{ticket}}); } catch { end(); return; }
  socket.addEventListener('open',()=>{ if(over) return; open=true; clearTimeout(timer); resolve({close:()=>{ if(over) return; over=true; try { socket.close(); } catch { /* closed */ } }}); },{once:true});
  socket.addEventListener('error',end);
  socket.addEventListener('close',end);
  socket.addEventListener('message',event=>{
   if(over||typeof event.data!=='string'||event.data.length>bodyLimit) return;
   let frame; try { frame=JSON.parse(event.data); } catch { return; }
   const cards=Array.isArray(frame?.events)?[...new Set(frame.events.map(row=>row?.task_id).filter(isTaskId))]:[];
   if(cards.length) changed(cards);
  });
 });
}

// A Card made, its Agent changed, and the dispatcher asked for a tick (#836; docs/engine-probes/kanban-board.md). A Card
// with an Agent is `ready`, and the dispatcher's own tick comes only every minute, so after a write that makes a Card
// startable gtmworks asks for one tick now. The Engine's delete is never called: a Card is archived, not deleted.

/**
 * Makes a Card on the Engine's default board, given to the profile `assignee` or to none. `key` makes a retried request
 * one Card: the Engine answers the Card it already made with that key (create_task's idempotency_key), as it holds it,
 * not as this request sent it; its `body` comes with it, so the caller can tell a retry that changed the Card (#1744).
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * `tenant` is the Card's Business line, a line's slug (#1161), or null for Whole Company.
 * @param {{title:string,body:string,assignee:string|null,key:string,tenant?:string|null}} card
 * @returns {Promise<{state:'made',card:EngineCard&{body:string}}|{state:'invalid'|'refused'|'unreachable'|'failed',card:null}>}
 */
export async function makeCard(connection,{title,body,assignee,key,tenant=null}) {
 if(!reachable(connection)) return {state:'unreachable',card:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/tasks',{method:'POST',body:{title,body,...(assignee?{assignee}:{}),...(tenant?{tenant}:{}),idempotency_key:key}});
  if(response.status===400||response.status===422) return {state:'invalid',card:null};
  if(!response.ok) return {state:refusal(response),card:null};
  const card=cardOf(result?.task);
  return card?{state:'made',card:{...card,body:text(result.task.body)}}:{state:'failed',card:null};
 } catch(error) { return withCause({state:'unreachable',card:null},error); }
}

/**
 * Gives the Card to the profile `assignee`, or to no Agent (null). A Card an Agent is working now does not change hands
 * (busy); one the Engine does not hold is missing.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,assignee:string|null}} change
 * @returns {Promise<{state:'assigned'|'busy'|'missing'|'refused'|'unreachable'}>}
 */
export async function assignCard(connection,{id,assignee}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,{method:'PATCH',body:{assignee:assignee??''},timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409) return {state:'busy'};
  return {state:response.ok?'assigned':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Changes a Card on the Engine (#837; PATCH /tasks/{id}, update_task): its title, its body, its status, its priority, its
 * model override or its result, only the fields named, so a change to one never writes another. The Engine refuses a
 * status it does not take from where the Card is (`running` at all, `done` or `ready` while a Card it waits for is open):
 * `refused`, with the Engine's own line. `done` takes a `summary`, the evidence the Engine asks of a Card completed from
 * anything but review (complete_task), and only from `ready`, `running`, `blocked` or `review`; `result` is kept with it.
 * A model override is the Engine's pair, or cleared with `clearModel`; the Engine validates it and refuses an archived
 * Card. The Engine has no field for a Card's tenant here: a Card's Business line is given when it is made (makeCard)
 * and changed only through the gtmworks plugin's route (#1162).
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {{id:string,title?:string,body?:string,status?:string,summary?:string,result?:string,priority?:number,model?:string,provider?:string|null,clearModel?:boolean}} change
 * @returns {Promise<{state:'edited',card:EngineCard|null}|{state:'refused',detail:string}|{state:'missing'|'invalid'|'unreachable'}>}
 */
export async function editCard(connection,{id,title,body,status,summary,result,priority,model,provider,clearModel}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response,result:answer}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,{method:'PATCH',timeout:15000,
   body:{...title!==undefined?{title}:{},...body!==undefined?{body}:{},...status!==undefined?{status}:{},...summary!==undefined?{summary}:{},
    ...result!==undefined?{result}:{},...priority!==undefined?{priority}:{},
    ...clearModel?{clear_model_override:true}:model!==undefined?{model_override:model,...provider?{provider_override:provider}:{}}:{}}});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400&&(status!==undefined||priority!==undefined||model!==undefined||clearModel))
   return {state:'refused',detail:text(answer?.detail).slice(0,500)};
  if(response.status===400||response.status===422) return {state:'invalid'};
  if(!response.ok) return {state:'unreachable'};
  return {state:'edited',card:cardOf(answer?.task)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Makes the Card `child` wait for the Card `parent` (POST /links, link_tasks): it stays out of the dispatcher's reach
 * until the parent is done. The Engine refuses a Card waiting for itself, a cycle, and a Card an Agent is working now.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{parent:string,child:string}} link
 * @returns {Promise<{state:'linked'|'refused'|'missing'|'unreachable'}>}
 */
export async function linkCards(connection,{parent,child}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(parent)||!isTaskId(child)) return {state:'missing'};
 try {
  const {response}=await manage(connection,'/api/plugins/kanban/links',{method:'POST',body:{parent_id:parent,child_id:child},timeout:15000});
  if(response.status===400||response.status===422) return {state:'refused'};
  return {state:response.ok?'linked':'unreachable'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/** The Card `child` no longer waits for `parent` (DELETE /links, unlink_tasks); the Engine promotes it when nothing else
 * it waits for is open. @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {{parent:string,child:string}} link @returns {Promise<{state:'unlinked'|'missing'|'unreachable'}>} */
export async function unlinkCards(connection,{parent,child}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(parent)||!isTaskId(child)) return {state:'missing'};
 try {
  const {response}=await manage(connection,`/api/plugins/kanban/links?${new URLSearchParams({parent_id:parent,child_id:child})}`,{method:'DELETE',timeout:15000});
  return {state:response.ok?'unlinked':'unreachable'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/** Asks the Engine's dispatcher for one tick now (POST /dispatch), so a Card given to an Agent starts at once.
 * @param {{address:string,key:string,managementAddress?:string}} connection @returns {Promise<{state:'asked'|'refused'|'unreachable'}>} */
export async function dispatchNow(connection) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response}=await manage(connection,'/api/plugins/kanban/dispatch',{method:'POST'});
  return {state:response.ok?'asked':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * The id of every task on the Engine's default board, archived ones included: the slow drift check keeps a row for each.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @returns {Promise<{state:'found',ids:Set<string>}|{state:'refused'|'unreachable'|'failed',ids:null}>}
 */
export async function readTaskIds(connection) {
 if(!reachable(connection)) return {state:'unreachable',ids:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/board?include_archived=true',{timeout:15000});
  if(!response.ok) return {state:refusal(response),ids:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.columns)) return {state:'failed',ids:null};
  const ids=result.columns.flatMap(column=>Array.isArray(column?.tasks)?column.tasks:[]).map(task=>task?.id).filter(id=>typeof id==='string');
  return {state:'found',ids:new Set(ids)};
 } catch(error) { return withCause({state:'unreachable',ids:null},error); }
}

// Archiving and restoring a Card (#842; docs/engine-probes/kanban-board.md). A Card is archived with the Engine's own
// archived status (PATCH status `archived`, kanban_db.py archive_task): the Engine closes an open Run as `reclaimed` and
// stops its worker in the same step, and frees every Card that waited for it, since an archived parent no longer blocks
// (recompute_ready). The Engine keeps no copy of where the Card was: a restore reads it from the Card's own events and
// moves it back with the Engine's restores (archived to triage, todo or ready, kanban_workflow.py ARCHIVED), which
// re-gate the Cards that wait for it again. The Engine's delete is never called.

/**
 * The Cards of the Engine's default board that are archived, in the Engine's order.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @returns {Promise<{state:'found',cards:EngineCard[]}|{state:'refused'|'unreachable'|'failed',cards:null}>}
 */
export async function readArchived(connection) {
 if(!reachable(connection)) return {state:'unreachable',cards:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/board?include_archived=true',{timeout:15000});
  if(!response.ok) return {state:refusal(response),cards:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.columns)) return {state:'failed',cards:null};
  const tasks=result.columns.flatMap(column=>Array.isArray(column?.tasks)?column.tasks:[]).filter(task=>task?.status==='archived');
  const cards=tasks.map(task=>cardOf({...task,status:'todo'})).filter(card=>card!==null).map(card=>({...card,status:'archived'}));
  return {state:'found',cards:[...new Map(cards.map(card=>[card.id,card])).values()]};
 } catch(error) { return withCause({state:'unreachable',cards:null},error); }
}

/** One status write (PATCH /tasks/{id}); a move the Engine refuses leaves the Card as it was (unchanged).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id @param {object} body
 * @returns {Promise<{state:'moved'|'unchanged'|'missing'|'refused'|'unreachable'}>} */
async function move(connection,id,body) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,{method:'PATCH',body,timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400) return {state:'unchanged'};
  return {state:response.ok?'moved':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Archives the Card, stopping an open Run of it. A Card already archived, or one the Engine does not hold, is left.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string}} card
 * @returns {Promise<{state:'archived'|'unchanged'|'missing'|'refused'|'unreachable'}>}
 */
export async function archiveCard(connection,{id}) {
 return oneCard(connection,id,async()=>{
  const moved=await move(connection,id,{status:'archived'});
  return moved.state==='moved'?{state:'archived'}:moved;
 });
}

// One archive or restore of a Card at a time, on that Engine: a restore is several writes, and a second restore or an
// archive of the same Card between them (a double click, two tabs) could leave it ready with its Agent, which starts it,
// or archived without its Agent. Each one reads the Card again once it holds the queue.
const cardWrites=oneAtATime();
/** @template T @param {{address:string}} connection @param {string} id @param {()=>Promise<T>} work @returns {Promise<T>} */
const oneCard=(connection,id,work)=>cardWrites(`${connection.address}\n${id}`,work);

// The status a Card had when it was archived, from its own events in the Engine's order (kanban_db.py _append_event):
// the status each lifecycle event leaves a Card in (lib/kanban-lifecycle.mjs), up to its last `archived`. A block loop's
// `triage` keeps its marker, so a restore can tell the question it was from an idea (#1971).
/** @param {unknown} events @returns {string|null} */
function statusBeforeArchive(events) {
 const list=listOf(events).filter(event=>Number.isSafeInteger(event.id)).sort((a,b)=>a.id-b.id);
 const last=list.map(event=>event.kind).lastIndexOf('archived');
 if(last<0) return null;
 /** @type {string|null} */
 let status=null;
 for(const event of list.slice(0,last)) {
  const named=typeof event.payload?.status==='string'&&event.payload.status?event.payload.status:null;
  if(event.kind==='created'||event.kind==='status') status=named??status;
  else status=statusLeft(event,status);
 }
 return status;
}

// The Engine has no move from the archive to `blocked`, `review` or `scheduled`, and none of its own moves there starts
// nothing (docs/engine-probes/kanban-board.md, section 10): from `ready` a person's block counts as the Agent's block
// again and lands in triage, a review asked again loses the Agent it returns to, and any Card `ready` with an Agent is
// started by the dispatcher's next tick. A Card that must start nothing therefore leaves the archive with no Agent,
// which the dispatcher never claims, lands where it goes (`scheduled`, stopped, where the dispatcher does not start it,
// #838; or `done` again), and only then gets its Agent back.

/**
 * Where an archived Card goes back, from the status it had when it was archived: `stopped` for one that was stopped,
 * waited on a person's answer, review or a block loop, or was being worked (unless `resume`, the Undo of the archive that
 * stopped it, which gives the work back); `done` for a done one; else the status itself, `ready` when none is known.
 * @param {string|null} was @param {boolean} resume @returns {'triage'|'todo'|'ready'|'done'|'stopped'}
 */
function restoreTarget(was,resume) {
 if(was===blockLoopTriage||was==='blocked'||was==='review'||was==='scheduled'||was==='running'&&!resume) return 'stopped';
 return was==='triage'||was==='todo'||was==='done'?was:'ready';
}

/**
 * Moves an archived Card out of the archive with no Agent (`ready`, or `todo` while a Card it waits for is open), then
 * to the first of `lands` the Engine takes, then gives it back its Agent `assignee`. The Card is never ready with an
 * Agent on the way. If no landing is taken it stays where it left the archive, with no Agent, so nothing starts it,
 * and the Engine's answer is returned; it is never archived again, which would write a false status into its history.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id
 * @param {string|null} assignee @param {object[]} lands
 * @returns {Promise<{state:'moved'|'unchanged'|'missing'|'refused'|'unreachable'}>}
 */
async function restoreWithoutAgent(connection,id,assignee,lands) {
 const unassigned=assignee?{assignee:''}:{};
 let out=await move(connection,id,{...unassigned,status:'ready'});
 if(out.state==='unchanged') out=await move(connection,id,{...unassigned,status:'todo'});
 // Not moved: the Engine may have cleared the Agent before it refused the move, so it gets it back where nothing starts,
 // once the Card reads archived. An answer lost on the way may hide a move that was made: then it keeps no Agent.
 if(out.state!=='moved') { if(assignee&&await statusOf(connection,id)==='archived') await move(connection,id,{assignee}); return out; }
 for(const land of lands) {
  out=await move(connection,id,land);
  if(out.state==='moved') return assignee?move(connection,id,{assignee}):out;
 }
 return out;
}

/**
 * Brings an archived Card back where it was: an Idea to triage, a Card waiting for another to todo, a planned Card to
 * ready, and a done Card to done with its own summary (the Engine completes it again from ready, as it has no move from
 * the archive to done; stopped when it has none). A Card that was stopped, waited on a person's answer, review or a block
 * loop, or was being worked comes back stopped with its Agent, so nothing starts from it, and a person's Continue lets it
 * go on, waiting first for a Card it waits for that is open; with `resume` (the Undo of the archive that stopped it) a
 * Card that was being worked goes back to ready, for the caller to ask the dispatcher for a tick. A Card back to ready
 * whose parents are no longer done waits for them again (todo). Answers the status it had when it was archived. A Card
 * that is not archived, or one the Engine does not hold, is left.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,resume?:boolean}} card
 * @returns {Promise<{state:'restored',was:string|null}|{state:'unchanged'|'missing'|'refused'|'unreachable'}>}
 */
export async function restoreCard(connection,{id,resume=false}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 return oneCard(connection,id,()=>restoreHeld(connection,id,resume));
}

/** The Card's status as the Engine reads it now, or null when it does not answer it.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id @returns {Promise<string|null>} */
async function statusOf(connection,id) {
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`);
  return response.ok&&typeof result?.task?.status==='string'?result.task.status:null;
 } catch { return null; }
}

/** restoreCard, once it holds the Card's queue. @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {string} id @param {boolean} resume
 * @returns {Promise<{state:'restored',was:string|null}|{state:'unchanged'|'missing'|'refused'|'unreachable'}>} */
async function restoreHeld(connection,id,resume) {
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`);
  if(response.status===404) return {state:'missing'};
  if(!response.ok) return {state:refusal(response)};
  const task=result?.task;
  if(task?.status!=='archived') return {state:'unchanged'};
  const was=statusBeforeArchive(result.events);
  const target=restoreTarget(was,resume);
  const said=[task.latest_summary,task.result].find(value=>typeof value==='string'&&value.trim());
  const assignee=typeof task.assignee==='string'&&task.assignee?task.assignee:null;
  let moved;
  if(target==='stopped'||target==='done') {
   moved=await restoreWithoutAgent(connection,id,assignee,[...target==='done'&&said?[{status:'done',summary:said}]:[],{status:'scheduled'}]);
  } else {
   moved=await move(connection,id,{status:target});
   if(moved.state==='unchanged'&&target==='ready') moved=await move(connection,id,{status:'todo'});
  }
  return moved.state==='moved'?{state:'restored',was:was===blockLoopTriage?'triage':was}:moved;
 } catch(error) { return withCause({state:'unreachable'},error); }
}

// A Card's files (#843; plugin_api.py upload_task_attachment, download_attachment). The Engine keeps a person's file
// under its Kanban attachments folder, which the install mounts read-only into the Company's work sandbox at the same
// path (scripts/engine-template.yml), so the Agent working the Card opens it where the Engine's prompt names it. One cap
// for every file of a Card, the Engine's own (hermes_cli/kanban_db.py KANBAN_ATTACHMENT_MAX_BYTES).
export const cardFileLimit=25*1024*1024;

/**
 * Adds a person's file to a Card, under `by`, the person's name. A file past the cap is refused before it is sent.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {{id:string,name:string,type:string,body:Uint8Array,by:string}} file
 * @returns {Promise<{state:'attached',id:number}|{state:'missing'|'invalid'|'tooLarge'|'refused'|'unreachable'|'failed'}>}
 */
export async function attachCardFile(connection,{id,name,type,body,by}) {
 if(!isTaskId(id)) return {state:'missing'};
 if(body.byteLength>cardFileLimit) return {state:'tooLarge'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const form=new FormData();
  form.append('file',new Blob([body],{type:type||'application/octet-stream'}),name);
  form.append('uploaded_by',by);
  const {response,result}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/attachments`,{method:'POST',body:form,timeout:downloadTime});
  if(response.status===404) return {state:'missing'};
  if(response.status===413) return {state:'tooLarge'};
  if(response.status===400||response.status===422) return {state:'invalid'};
  if(!response.ok) return {state:refusal(response)};
  return Number.isSafeInteger(result?.attachment?.id)?{state:'attached',id:result.attachment.id}:{state:'failed'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * One file of a Card, by its id, read to its end up to the cap; the caller has already found the id among that Card's
 * own files.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {number} id
 * @returns {Promise<{state:'found',type:string,body:Uint8Array}|{state:'missing'|'tooLarge'|'refused'|'unreachable'}>}
 */
export async function readCardFile(connection,id) {
 if(!Number.isSafeInteger(id)||id<1) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const response=await engineRequest(connection,{listener:'management',path:`/api/plugins/kanban/attachments/${id}`,deadline:downloadTime,signal:AbortSignal.timeout(downloadTime),stream:true});
  if(!response.ok) { await response.body?.cancel().catch(()=>{}); return {state:response.status===404?'missing':refusal(response)}; }
  const body=await boundedBytes(response,cardFileLimit);
  if(!body) return {state:'tooLarge'};
  return {state:'found',type:(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()||'application/octet-stream',body};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Removes one of a Card's files (DELETE /attachments/{id}); the caller has already found the id among that Card's own
 * files. The Engine keeps a copy nowhere else.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {number} id
 * @returns {Promise<{state:'removed'|'missing'|'refused'|'unreachable'}>}
 */
export async function removeCardFile(connection,id) {
 if(!Number.isSafeInteger(id)||id<1) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response}=await manage(connection,`/api/plugins/kanban/attachments/${id}`,{method:'DELETE',timeout:15000});
  if(response.status===404) return {state:'missing'};
  return {state:response.ok?'removed':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

// Talking to the work on a Card (#838; docs/engine-probes/kanban-board.md): a comment under the person's name, which
// gtmworks writes as its author because the Engine records no identity of its own; the Engine's own stop for the Card's
// open Run (reclaim, which ends the worker and its Run and puts the Card back where that Run started it); and a move of
// the Card to another status, which the Engine checks against where the Card is now.

/**
 * Adds a comment to the Card under `author` (POST /tasks/{id}/comments). An empty comment is invalid.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,author:string,body:string}} comment
 * @returns {Promise<{state:'commented'|'invalid'|'missing'|'refused'|'unreachable'}>}
 */
export async function commentTask(connection,{id,author,body}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/comments`,{method:'POST',body:{body,author}});
  if(response.status===404) return {state:'missing'};
  if(response.status===400||response.status===422) return {state:'invalid'};
  return {state:response.ok?'commented':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Stops the Card's open Run (POST /tasks/{id}/reclaim): the Engine ends the worker and the Run, and puts the Card back to
 * `ready` (`review` for a reviewer's Run). A Card with no open Run is idle (409).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,reason:string}} stop
 * @returns {Promise<{state:'stopped'|'idle'|'missing'|'refused'|'unreachable'}>}
 */
export async function reclaimTask(connection,{id,reason}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/reclaim`,{method:'POST',body:{reason},timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409) return {state:'idle'};
  return {state:response.ok?'stopped':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

// A person's Stop that holds the Card (#838, #1178; docs/engine-probes/kanban-board.md §12). The Engine has no one move
// that ends a Run with its worker and parks the Card: its reclaim puts the Card back to `ready`, and a park of a Card the
// dispatcher claimed again meanwhile ends that new Run without stopping its worker (schedule_task), which nothing can
// reach after. So the park names the Card's own Agent in the same PATCH: the Engine refuses to assign a Card running
// under a claim, and leaves it as it was, so a refused park is followed by the reclaim again. That reclaim stops a Run
// claimed meanwhile, and the park is asked again; it finds none where the park was refused for where the Card is (a
// reviewer's Run goes back to review), and the Card stays there. Naming the Agent the Card has is no handoff to the
// Engine, so its guards for that Agent hold, and its count of failures is kept.
const holdTries=3;

/**
 * Stops the Card's open Run and holds the Card `scheduled` with its Agent `assignee`, where the dispatcher never starts
 * it. A Card with no open Run is idle; one the dispatcher keeps claiming again is refused.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {{id:string,reason:string,assignee:string|null}} hold
 * @returns {Promise<{state:'stopped'|'idle'|'missing'|'refused'|'unreachable'}>}
 */
export async function holdTask(connection,{id,reason,assignee}) {
 for(let tries=0;tries<holdTries;tries++) {
  const stopped=await reclaimTask(connection,{id,reason});
  // No Run open after a refused park: the Card stays where it is, its Run stopped.
  if(stopped.state==='idle') return tries===0?stopped:{state:'stopped'};
  if(stopped.state!=='stopped') return stopped;
  const parked=await move(connection,id,{assignee:assignee??'',status:'scheduled'});
  if(parked.state==='moved') return {state:'stopped'};
  if(parked.state!=='unchanged') return parked;
 }
 return {state:'refused'};
}

/**
 * Moves the Card to `status` (PATCH /tasks/{id}): `ready` from `blocked` or `scheduled` lets it go on, `scheduled` parks it
 * where the dispatcher does not start it. A move the Card's state does not allow is a conflict (409).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,status:'ready'|'scheduled'}} move
 * @returns {Promise<{state:'moved'|'conflict'|'missing'|'refused'|'unreachable'}>}
 */
export async function moveTask(connection,{id,status}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,{method:'PATCH',body:{status},timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400) return {state:'conflict'};
  return {state:response.ok?'moved':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

// A review a person passes (#839; docs/engine-probes/kanban-board.md): the Engine completes the Card with the summary
// sent, which keeps its Agent's summary and the line naming the person. A Card that cannot be completed from where it is
// now is a conflict (409).
/**
 * Completes the Card (PATCH /tasks/{id} with status `done` and its summary).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,summary:string}} done
 * @returns {Promise<{state:'completed'|'conflict'|'missing'|'refused'|'unreachable'}>}
 */
export async function completeTask(connection,{id,summary}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,{method:'PATCH',body:{status:'done',summary},timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400) return {state:'conflict'};
  return {state:response.ok?'completed':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}
