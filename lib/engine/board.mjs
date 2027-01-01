import { withCause, engineSocket, bodyLimit, engineRequest } from './transport.mjs';
import { manage, reachable, refusal } from './wire.mjs';
import { boundedBytes } from './files.mjs';
import { downloadTime } from './sessions.mjs';
import { oneAtATime } from '../one-at-a-time.mjs';
import { isTaskId } from '../task-id.mjs';
import { boardSlugOf } from '../board-slug.mjs';
import { blockLoopTriage, statusLeft } from '../kanban-lifecycle.mjs';

// The Engine's own Kanban boards (spec #831, #2154, #2162; ADR 0050): each Company's boards, the one a person chose read
// on its management listener under /api/plugins/kanban (docs/engine-probes/kanban-board.md). gtmworks keeps no copy of a
// board or a Task: each read is the Engine's answer, made into the few fields the screens draw.
//
// GET /board (plugins/kanban/dashboard/plugin_api.py get_board) answers every Task that is not archived, grouped by its
// status in the workflow's order, each column already in the Engine's own order. GET /workflow is the Engine's one
// definition of the columns (order, label, icon, drag target) and of the manual moves a person may ask for.

const profileName=/^[A-Za-z0-9_-]{1,64}$/;
const count=value=>Number.isSafeInteger(value)&&value>0?value:0;
const epoch=value=>Number.isFinite(value)?value:null;
const text=value=>typeof value==='string'?value:'';
const severities=['warning','error','critical'];
const seconds=value=>Number.isFinite(value)&&value>=0?value:null;

/** The Engine's badge summary of a Task's diagnostics (plugin_api.py _warnings_summary_from_diagnostics), or null.
 * @param {any} warnings @returns {EngineWarnings|null} */
function warningsOf(warnings) {
 if(!warnings||typeof warnings!=='object'||count(warnings.count)===0) return null;
 const severity=severities.includes(warnings.highest_severity)?warnings.highest_severity:'warning';
 const kinds=warnings.kinds&&typeof warnings.kinds==='object'?Object.keys(warnings.kinds).filter(kind=>kind.length<=80).slice(0,20):[];
 return {count:count(warnings.count),severity,kinds,latestAt:count(warnings.latest_at)};
}

// The board's query on an Engine route (#2162): the chosen board is sent on every Kanban call, `default` included.
// Its slug is read by lib/board-slug.mjs, the one rule the routes and the browser share.
const onBoard=(path,board)=>`${path}${path.includes('?')?'&':'?'}board=${encodeURIComponent(board||'default')}`;

// The Engine routes a Card whose Agent blocks for the same reason a second time in a row (an unblock between) to `triage`
// "for a human", with the event `block_loop_detected` (hermes_cli/kanban_db.py _route_block, BLOCK_RECURRENCE_LIMIT 2).
// The task keeps `block_kind` and `block_recurrences` until it is completed.
const blockRecurrenceLimit=2;
// `parents` counts the Cards a Card still waits for, those not done or archived (#906): the board's own count names every
// Card it was ever linked to, so a Card that may wait (`todo`) is read whole for it. `stopped` says a `scheduled` Card was
// parked by a person (parkedByPerson), read whole the same way. `blockLoop` says a `triage` Card is there because the
// Engine handed it to a person after its Agent asked again (#1883, inBlockLoop), read whole the same way: the board
// names only its count of blocks, which a person's later move to triage keeps.
// `reviewFailed` says a `blocked` Card is work handed in whose reviewing Agent failed until the Engine gave up (#5018,
// afterFailedReview), read whole the same way.
// `gaveUp` says a `blocked` Card is there because the Engine gave up on it, and not because its Agent asked (#5243, #5382,
// givenUp), read whole the same way; null when what it did last is not known.
// `held` says the model provider did not take a Card's last try and the Engine put it back, to try it again by itself every
// few minutes for as long as that lasts (#5382; kanban_db_dispatch.py, the `rate_limited` Run). The board says so by the
// error the Engine leaves on it, which is read as this mark alone.
// What the Engine's face of a Task adds (plugins/kanban/dashboard/dist/index.js TaskCard, #2156): its priority, the
// children done of all (`progress`, null with no child), the Tasks it is linked to (`linked`, parents and children), its
// warnings (`warnings`: how many, the worst severity, the kinds, the latest at), and its age as the Engine counts it
// (`age`, in seconds: since it was made, and since its current Run started).
// Its `result` (an Agent's hand-off on completion) and `latestSummary` (its latest Run's summary, the first 200 characters the
// board answers) are what the Engine's page searches beside its id, title and body (dist/index.js filterTask, #2941).
/** @typedef {{count:number,severity:'warning'|'error'|'critical',kinds:string[],latestAt:number}} EngineWarnings */
/** @typedef {{id:string,title:string,body:string,result:string,latestSummary:string,status:string,assignee:string|null,tenant:string|null,priority:number,skills:string[]|null,modelOverride:string|null,providerOverride:string|null,effort:string|null,workspaceKind:string,workspacePath:string|null,goalMode:boolean,goalMaxTurns:number|null,createdAt:number|null,completedAt:number|null,runAt:number|null,beatAt:number|null,blockKind:string|null,stoppedAt:number|null,failures:number,parents:number,linked:number,progress:{done:number,total:number}|null,warnings:EngineWarnings|null,age:{created:number|null,started:number|null},stopped:boolean,blockLoop:boolean,reviewFailed:boolean,gaveUp:boolean|null,held:boolean,comments:number}} EngineCard */
/** @typedef {{key:string,label:string,icon:string,dragTarget:boolean}} EngineWorkflowColumn */
/** @typedef {{columns:EngineWorkflowColumn[],manual:Record<string,string[]>,archived:string}} EngineWorkflow */

// The Engine's three workspace kinds (kanban_db.py VALID_WORKSPACE_KINDS): temporary, a git worktree, a folder.
const workspaceKinds=new Set(['scratch','worktree','dir']);
/** The skills a Task forces into its worker (kanban_db.py _normalize_task_skills): names, no comma, no empty one. @param {unknown} value */
const skillsOf=value=>Array.isArray(value)?value.filter(skill=>typeof skill==='string'&&skill.trim()&&!skill.includes(',')).map(skill=>skill.trim()).slice(0,64):null;

// The Engine answers a board whole, each Task with its whole description and result and nothing left out or cut, so the
// answer grows with the Company's work: 1,200 Tasks of ordinary words are 6 MiB, over what any other answer may hold
// (transport.mjs bodyLimit), and a board past it could not be read at all. This is as much as a Conversation's export takes.
const boardLimit=64*1024*1024;

// What may hold a blocked Task (hermes_cli/kanban_db.py: BLOCK_KINDS), as its worker named it; null when it named none.
const blockKinds=new Set(['needs_input','capability','transient','dependency']);
const putBack=/exited rate-limited \(quota wall\)/;
/** One task of the board's answer, or null for one that is not a Task gtmworks can draw. @param {any} task @returns {EngineCard|null} */
function cardOf(task) {
 if(!task||typeof task!=='object'||!isTaskId(task.id)||typeof task.status!=='string'||!task.status) return null;
 return {id:task.id,title:text(task.title),body:text(task.body),result:text(task.result),latestSummary:text(task.latest_summary),status:task.status,
  assignee:typeof task.assignee==='string'&&profileName.test(task.assignee)?task.assignee:null,
  tenant:typeof task.tenant==='string'&&task.tenant.trim()?task.tenant:null,
  priority:Number.isSafeInteger(task.priority)?task.priority:0,
  skills:skillsOf(task.skills),
  workspaceKind:typeof task.workspace_kind==='string'&&workspaceKinds.has(task.workspace_kind)?task.workspace_kind:'scratch',
  workspacePath:typeof task.workspace_path==='string'&&task.workspace_path.trim()?task.workspace_path:null,
  modelOverride:text(task.model_override).trim()||null,providerOverride:text(task.provider_override).trim()||null,effort:text(task.reasoning_effort).trim()||null,
  goalMode:task.goal_mode===true||task.goal_mode===1,
  goalMaxTurns:Number.isSafeInteger(task.goal_max_turns)&&task.goal_max_turns>0?task.goal_max_turns:null,
  createdAt:epoch(task.created_at),completedAt:epoch(task.completed_at),runAt:epoch(task.current_run_started_at),beatAt:epoch(task.last_heartbeat_at),blockKind:blockKinds.has(task.block_kind)?task.block_kind:null,stoppedAt:null,failures:count(task.consecutive_failures),
  parents:count(task.link_counts?.parents),linked:count(task.link_counts?.parents)+count(task.link_counts?.children),
  progress:count(task.progress?.total)?{done:Math.min(count(task.progress.done),count(task.progress.total)),total:count(task.progress.total)}:null,
  warnings:warningsOf(task.warnings),age:{created:seconds(task.age?.created_age_seconds),started:seconds(task.age?.started_age_seconds)},stopped:false,blockLoop:task.status==='triage'&&count(task.block_recurrences)>=blockRecurrenceLimit,reviewFailed:false,
  gaveUp:task.status==='blocked'&&count(task.consecutive_failures)>0?null:false,held:(task.status==='ready'||task.status==='review')&&putBack.test(text(task.last_failure_error)),comments:count(task.comment_count)};
}

/**
 * The Engine's workflow: its board columns in its order, each with its label, its icon and whether a board offers it as
 * a drag target, and the manual moves a person may ask for by status. `archived` is outside every workflow: a filter,
 * never a column.
 * @param {{address:string,key:string,managementAddress?:string}} connection the Engine's record
 * @param {{board?:string}} [where] the chosen board
 * @returns {Promise<{state:'found',workflow:EngineWorkflow}|{state:'refused'|'unreachable'|'failed',workflow:null}>}
 */
export async function readWorkflow(connection,{board='default'}={}) {
 if(!reachable(connection)) return {state:'unreachable',workflow:null};
 try {
  const {response,result}=await manage(connection,onBoard('/api/plugins/kanban/workflow',board));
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

/**
 * The Company's board: its Tasks in the Engine's order, or why it could not be read.
 * `week` reads the board and its archive in one Engine answer (`include_archived=true`), so live and archived membership
 * cannot capture opposite sides of an archive, and reads each stopped Card whole too, for when the Engine stopped it
 * (Numbers' agents' week, #3339). It is off for every read that does not show that week.
 * `includeArchived` reads the archive with the board for the Library (#3189), which lists a file of an archived Task as
 * well: the live Cards and the archived ones apart, and no stopped Card read whole.
 * @param {{address:string,key:string,managementAddress?:string}} connection the Engine's record: the board is the
 *  Engine's, not one profile's
 * @param {{board?:string,week?:boolean,includeArchived?:boolean}} [where] the chosen board
 * @returns {Promise<{state:'found',cards:EngineCard[],archived?:EngineCard[]}|{state:'refused'|'unreachable'|'failed',cards:null}>}
 */
export async function readBoard(connection,{board='default',week=false,includeArchived=false}={}) {
 if(!reachable(connection)) return {state:'unreachable',cards:null};
 try {
  const withArchive=week||includeArchived;
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/board${withArchive?'?include_archived=true':''}`,board),{limit:boardLimit});
  if(!response.ok) return {state:refusal(response),cards:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.columns)) return {state:'failed',cards:null};
  const all=[...new Map(result.columns.flatMap(column=>Array.isArray(column?.tasks)?column.tasks:[]).map(cardOf).filter(card=>card!==null).map(card=>[card.id,card])).values()];
  const cards=withArchive?all.filter(card=>card.status!=='archived'):all;
  // A Card the board's answer cannot say enough of is read whole: one parked (`scheduled`), one that may wait for
  // others (`todo` with a link), one in `triage` the Engine may have handed to a person, one blocked after failed
  // Runs, which may be a review's (reviewFailed) or its Agent's question (gaveUp), one held for the provider, and, for Numbers' week, one stopped (`blocked`) for when the Engine
  // stopped it. One that cannot be read is not shown stopped, waits for one Card, never more (the board's count names done parents too, and a `todo` Card the
  // Engine has not promoted waits for one at least), and keeps what its count of blocks says: a question.
  const unsaid=cards.filter(card=>card.status==='scheduled'||card.status==='todo'&&card.parents>0||card.blockLoop||card.held||card.status==='blocked'&&(week||card.failures>0));
  const wholes=await readTasks(connection,unsaid.map(card=>card.id),{board});
  unsaid.forEach(card=>{
   const whole=wholes.get(card.id);
   Object.assign(card,whole?.state==='found'?{parents:whole.card.parents,stopped:whole.card.stopped,blockLoop:whole.card.blockLoop,reviewFailed:whole.card.reviewFailed,gaveUp:whole.card.gaveUp,held:card.held&&whole.card.held,...week?{stoppedAt:whole.card.stoppedAt}:{}}:{parents:Math.min(card.parents,1)});
  });
  return {state:'found',cards,...withArchive?{archived:all.filter(card=>card.status==='archived')}:{}};
 } catch(error) { return withCause({state:'unreachable',cards:null},error); }
}

const statusOrArchived=value=>typeof value==='string'&&value?value:null;
// The events of a Card a person reads in its Activity, by the Engine's kinds (hermes_cli/kanban_db*.py _append_event):
// what was made, given, started, asked, asked again and handed to a person (#1883), sent for review, sent back,
// finished, stopped, failed, stopped by the provider's usage limit (#2794), archived, edited or linked. The dispatcher's
// own plumbing (a worker spawned or registered, a claim refused or deferred, a heartbeat gone stale, a workspace, the
// cooldown it waits out after a usage limit once a tick) is no step of the work and is left out.
const shownEvents=new Set(['created','assigned','claimed','completed','blocked','block_loop_detected','unblocked','commented','review_requested','changes_requested','review_reopened',
 'archived','reclaimed','crashed','timed_out','gave_up','rate_limited','promoted','promoted_manual','edited','reprioritized','linked','unlinked','attached','attachment_removed',
 'scheduled','decomposed','status']);
// The reason gtmworks's plugin ends a Task's Run with for a Pause (#5938, gtmworks-plugin/pause_ends.py CUT).
const pauseCut='gtmworks: paused';
// The dispatcher's own steps on a Card (kanban_db_dispatch.py, #4908): a worker started, a claim or a start it refused, a
// heartbeat gone stale and a lost claim put right. They are no act on the Card, so they stand apart from its events, each as
// its kind and its moment alone: their payloads name processes.
const dispatcherSteps=new Set(['spawned','claim_rejected','skipped_nonspawnable','respawn_guarded','reclaim_deferred','stale','reconciled']);
/** @typedef {{id:number,kind:string,at:number|null}} EngineStep */
const author=value=>typeof value==='string'&&value.trim()?value.trim().slice(0,200):'';

/** @typedef {{id:number,author:string,body:string,at:number|null}} EngineComment */
/** @typedef {{id:number,kind:string,at:number|null,run:number|null,assignee?:string|null,author?:string,fields?:string[]|null,made?:true,cut?:true,ofReview?:true,artifacts?:string[]}} EngineEvent */
/** @typedef {{id:number,profile:string|null,status:string,outcome:string|null,summary:string|null,error:string|null,cut?:true,startedAt:number|null,endedAt:number|null}} EngineRun */
/** @typedef {{id:string,title:string,status:string}} EngineLink */
/** @typedef {{id:number,name:string,type:string|null,size:number,by:string,at:number|null}} EngineAttachment */
/** @typedef {Omit<EngineCard,'comments'>&{body:string,summary:string|null,createdBy:string|null,comments:EngineComment[],events:EngineEvent[],steps:EngineStep[],runs:EngineRun[],waitsFor:EngineLink[],waitedBy:EngineLink[],attachments:EngineAttachment[]}} EngineCardDetail */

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
/** The latest event that moved the Card. @param {EngineEvent[]} events */
const lastMove=events=>events.filter(event=>!staysPut.has(event.kind)).sort((a,b)=>a.id-b.id).at(-1);

/**
 * Whether a `triage` Card is there because the Engine handed it to a person after its Agent asked again (#1883): the
 * latest event that moved it is `block_loop_detected`. A person's own move into triage after it makes it an idea.
 * @param {string} status @param {EngineEvent[]} events
 */
function inBlockLoop(status,events) {
 if(status!=='triage') return false;
 return lastMove(events)?.kind==='block_loop_detected';
}

/**
 * Whether a `blocked` Card is work handed in whose reviewing Agent failed until the Engine gave up (#5018): the latest event
 * that moved it is a `gave_up` that would go back to `review` (kanban_db_dispatch.py _record_task_failure, `retry_status`).
 * @param {string} status @param {EngineEvent[]} events
 */
function afterFailedReview(status,events) {
 return status==='blocked'&&lastMove(events)?.ofReview===true;
}

/**
 * Whether a `blocked` Card is there because the Engine gave up on it (#5243, #5382): the latest event that moved it is its
 * `gave_up`. False when its Agent blocked it, whatever failed before; null when neither is what moved it last.
 * @param {string} status @param {EngineEvent[]} events
 */
function givenUp(status,events) {
 if(status!=='blocked') return false;
 const last=lastMove(events)?.kind;
 return last==='gave_up'?true:last==='blocked'?false:null;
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
 * summary, its comments, its events a person reads, its Runs, and the Cards it waits for and that wait for it. Only the
 * fields the Card window draws are kept: no workspace, lock, worker, attachment path or event payload beyond the
 * assignee an assignment names, a comment's author, an edit's fields and who made it, and whether a Card was made already waiting. An archived Card is read too (its status `archived`).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id @param {{board?:string}} [where]
 * @returns {Promise<{state:'found',card:EngineCardDetail}|{state:'missing'|'invalid'|'refused'|'unreachable'|'failed',card:null}>}
 */
export async function readTask(connection,id,{board='default'}={}) {
 if(!isTaskId(id)) return {state:'invalid',card:null};
 if(!reachable(connection)) return {state:'unreachable',card:null};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board));
  if(response.status===404) return {state:'missing',card:null};
  if(!response.ok) return {state:refusal(response),card:null};
  return wholeOf(id,result);
 } catch(error) { return withCause({state:'unreachable',card:null},error); }
}

/** @typedef {Pick<EngineCardDetail,'parents'|'stopped'|'blockLoop'|'reviewFailed'|'gaveUp'|'held'|'stoppedAt'|'events'|'runs'>} CardPast */
// The most Cards one read of the plugin names, how many are asked for one by one at a time where it does not answer, and the
// most letters of what came of a Card it gives (gtmworks-plugin/cards.py WORDS).
const together=200, apart=8, mostWords=4001;
/**
 * What a board's answer cannot say of many of its Cards, each read as `readTask` reads it, in one read of gtmworks's plugin
 * (#4510, gtmworks-plugin/cards.py): what it waits for, who parked it, when it stopped, its events and its Runs. A Card the board does not hold is
 * `missing`. An Engine whose plugin does not answer it is asked for each, a few at a time, as before; one that is not
 * reached at all is not asked again.
 * `words`: how many letters of what came of a done Card are read with it, its result, or its latest summary where it has none (#5243).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string[]} ids @param {{board?:string,words?:number}} [where]
 * @returns {Promise<Map<string,{state:'found',card:CardPast}|{state:string,card:null}>>}
 */
export async function readTasks(connection,ids,{board='default',words=0}={}) {
 const asked=[...new Set(ids)].filter(isTaskId);
 /** @type {Map<string,{state:'found',card:CardPast}|{state:string,card:null}>} */ const read=new Map();
 for(let at=0;at<asked.length;at+=together) {
  const some=asked.slice(at,at+together);
  const answer=await manage(connection,onBoard(`/api/plugins/gtmworks/cards?${new URLSearchParams([...some.map(id=>['task',id]),...words?[['words',String(Math.min(words,mostWords))]]:[]])}`,board)).catch(()=>null);
  const told=answer?.response.ok?/** @type {any} */(answer.result)?.cards:null;
  if(!answer) for(const id of some) read.set(id,{state:'unreachable',card:null});
  else if(told&&typeof told==='object') for(const id of some) read.set(id,told[id]?wholeOf(id,told[id]):{state:'missing',card:null});
  else for(let one=0;one<some.length;one+=apart)
   await Promise.all(some.slice(one,one+apart).map(async id=>{ read.set(id,await readTask(connection,id,{board})); }));
 }
 return read;
}

/**
 * The Cards of a board an Agent's file may be on, archived ones too (#4814): gtmworks's plugin looks through what their Runs,
 * comments and attachments say (gtmworks-plugin/cards.py with_files), so a list of every Card's files reads those alone.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{board?:string}} [where]
 * @returns {Promise<{state:'found',cards:Set<string>}|{state:'older'|'refused'|'unreachable'}>}
 */
export async function readCardsWithFiles(connection,{board='default'}={}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,onBoard('/api/plugins/gtmworks/cards-with-files',board));
  if(!response.ok) return {state:refusal(response)};
  const told=/** @type {any} */(result)?.cards;
  return Array.isArray(told)?{state:'found',cards:new Set(told)}:{state:'unreachable'};
 } catch { return {state:'unreachable'}; }
}

/** One Card of the Engine's own answer about it (`readTask`). @param {string} id @param {any} result
 * @returns {{state:'found',card:EngineCardDetail}|{state:'failed',card:null}} */
function wholeOf(id,result) {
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
  // An edit (#2977): the fields it changed, by name only, and the person gtmworks's plugin names on it (`by`). The
  // Engine's own dashboard writes no payload (`fields` null); its edit_task, as an Agent's Run calls it, the names alone.
  ...event.kind==='edited'?{fields:Array.isArray(event.payload?.fields)?event.payload.fields.filter(field=>typeof field==='string').slice(0,8):null,
   ...author(event.payload?.by)?{author:author(event.payload.by)}:{}}:{},
  // A Card made already waiting (kanban_db.py create_task, initial_status="blocked", #1822): its `blocked` event's
  // reason is the Engine's word `initial_status`, not a question.
  ...event.kind==='blocked'&&event.payload?.reason==='initial_status'?{made:/** @type {const} */(true)}:{},
  // A Run a Pause of its Agent ended (#5938): the plugin's own reason (gtmworks-plugin/pause_ends.py CUT).
  ...event.kind==='reclaimed'&&event.payload?.reason===pauseCut?{cut:/** @type {const} */(true)}:{},
  // The Engine gave up on a reviewing Agent, not on the one that does the work.
  ...event.kind==='gave_up'&&event.payload?.retry_status==='review'?{ofReview:/** @type {const} */(true)}:{},
  // The files a worker handed in with kanban_complete(artifacts=[…]) (kanban_db.py _completed_event_payload, #2984) or
  // kanban_request_review(artifacts=[…]) (#5018): the
  // paths as the Engine kept them, read for the Card's files and never sent (lib/company-card.mjs).
  ...(event.kind==='completed'||event.kind==='review_requested')&&Array.isArray(event.payload?.artifacts)?{artifacts:event.payload.artifacts
   .filter(path=>typeof path==='string'&&path.trim()&&path.length<=1024).slice(0,32)}:{}}));
 // One the dispatcher repeats at every tick (a guarded start) is one step.
 const steps=listOf(result.events).filter(event=>dispatcherSteps.has(event.kind)).map(event=>({id:count(event.id),kind:event.kind,at:epoch(event.created_at)}))
  .filter((step,index,all)=>all[index-1]?.kind!==step.kind);
 const runs=listOf(result.runs).filter(run=>Number.isSafeInteger(run.id)).map(run=>({id:run.id,
  profile:typeof run.profile==='string'&&profileName.test(run.profile)?run.profile:null,status:text(run.status),
  outcome:typeof run.outcome==='string'?run.outcome:null,summary:typeof run.summary==='string'&&run.summary.trim()?run.summary:null,
  // The Engine's error, read for its cause only (a provider's limit and its reset, lib/card-limit-stop.mjs) and never sent:
  // it names a process and the provider's own console (#2984). The Engine caps it at 500 characters and the worker's output.
  error:typeof run.error==='string'&&run.error.trim()?run.error.slice(0,2000):null,...run.error===`manual_reclaim: ${pauseCut}`?{cut:/** @type {const} */(true)}:{},
  startedAt:epoch(run.started_at),endedAt:epoch(run.ended_at)}));
 // A Card's files (#843): each by its id, name, type, size, who added it and when; never the path the Engine keeps it at.
 const attachments=listOf(result.attachments).filter(row=>Number.isSafeInteger(row.id)&&row.id>0&&typeof row.filename==='string'&&row.filename)
  .map(row=>({id:row.id,name:row.filename.slice(0,255),type:typeof row.content_type==='string'&&row.content_type?row.content_type.slice(0,127).toLowerCase():null,
   size:Number.isSafeInteger(row.size)&&row.size>=0?row.size:0,by:author(row.uploaded_by),at:epoch(row.created_at)}));
 // When the Engine stopped this Card (#3339): its latest `gave_up`, `blocked` or `crashed` event, or its latest Run's
 // end. Its warnings' `latest_at` is no such time: the Engine recomputes that at every read, so a stop days ago reads
 // as today.
 const stops=[...events.filter(event=>event.kind==='gave_up'||event.kind==='blocked'||event.kind==='crashed').map(event=>event.at),
  ...runs.map(run=>run.endedAt)].filter(at=>typeof at==='number');
 const parents=linked(result.links?.parents);
 return {state:'found',card:{...card,stoppedAt:stops.length?Math.max(...stops):null,parents:parents.filter(other=>other.status!=='done'&&other.status!=='archived').length,
  stopped:card.status==='scheduled'&&parkedByPerson(events),blockLoop:inBlockLoop(card.status,events),reviewFailed:afterFailedReview(card.status,events),gaveUp:givenUp(card.status,events),
  held:(!('last_failure_error' in task)||card.held)&&(card.status==='ready'||card.status==='review')&&runs.at(-1)?.outcome==='rate_limited',body:text(task.body),summary:typeof task.latest_summary==='string'&&task.latest_summary.trim()?task.latest_summary:null,
  createdBy:typeof task.created_by==='string'&&profileName.test(task.created_by)?task.created_by:null,
  comments,events:withoutSameAgentAgain(events),steps,runs,attachments,waitsFor:parents,waitedBy:linked(result.links?.children)}};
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
 * @param {{board?:string,changed:(cards:string[])=>void,ended:()=>void}} listener
 * @returns {Promise<{close:()=>void}|null>}
 */
export async function followBoard(connection,{board='default',changed,ended}) {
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
  try { socket=engineSocket(connection,{path:'/api/plugins/kanban/events',search:{ticket,board}}); } catch { end(); return; }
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
 * Makes a Card on the Engine's default board, given to the profile `assignee` or to none, with every field Hermes's own
 * create form sends (kanban/dashboard/dist/index.js InlineCreate): a priority, skills, a workspace and its path, the
 * Cards it waits for, triage, and goal mode with its turn limit. The body is the form's own: a key left out when it is
 * the form's default (a scratch workspace, no skills, no parent, goal mode off). `key` makes a retried request one Card:
 * the Engine answers the Card it already made with that key (create_task's idempotency_key), as it holds it, not as this
 * request sent it; its fields come with it, so the caller can tell a retry that changed the Card (#1744).
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * `tenant` is the Card's Business line, a line's slug (#1161), or null for Whole Company.
 * @param {{title:string,body:string,assignee:string|null,key:string,tenant?:string|null,priority?:number,skills?:string[],workspaceKind?:string,workspacePath?:string|null,parents?:string[],triage?:boolean,goalMode?:boolean,goalMaxTurns?:number|null,model?:string|null,provider?:string|null,effort?:string|null,board?:string}} card
 * `model`, `provider` and `effort` run this Task alone on another model or thinking level than its Agent's. A temporary
 * workspace is sent as one: a board scoped to a Project gives a Task that names none a worktree of it (kanban_db.py
 * create_task). `unstarted` is whether the Engine warned that no dispatcher would start it (plugin_api.py create_task); its
 * own words, which are commands for whoever runs the server, stay here.
 * @returns {Promise<{state:'made',card:EngineCard&{body:string,createdBy:string|null},unstarted:boolean}|{state:'invalid'|'refused'|'unreachable'|'failed',card:null}>}
 */
export async function makeCard(connection,{title,body,assignee,key,tenant=null,priority=0,skills=[],workspaceKind='scratch',workspacePath=null,parents=[],triage=false,goalMode=false,goalMaxTurns=null,model=null,provider=null,effort=null,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable',card:null};
 try {
  const {response,result}=await manage(connection,onBoard('/api/plugins/kanban/tasks',board),{method:'POST',body:{title,body,...(assignee?{assignee}:{}),priority,triage,
   ...(tenant?{tenant}:{}),...(parents.length?{parents}:{}),...(skills.length?{skills}:{}),
   workspace_kind:workspaceKind,...(model?{model_override:model,...provider?{provider_override:provider}:{}}:{}),...(effort?{reasoning_effort:effort}:{}),...(workspacePath?{workspace_path:workspacePath}:{}),
   ...(goalMode?{goal_mode:true}:{}),...(goalMode&&goalMaxTurns?{goal_max_turns:goalMaxTurns}:{}),idempotency_key:key}});
  if(response.status===400||response.status===422) return {state:'invalid',card:null};
  if(!response.ok) return {state:refusal(response),card:null};
  const card=cardOf(result?.task);
  return card?{state:'made',card:{...card,body:text(result.task.body),createdBy:text(result.task.created_by)||null},unstarted:!!text(result.warning).trim()}:{state:'failed',card:null};
 } catch(error) { return withCause({state:'unreachable',card:null},error); }
}

/**
 * Gives the Card to the profile `assignee`, or to no Agent (null). A Card an Agent is working now does not change hands
 * (busy); one the Engine does not hold is missing.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,assignee:string|null,board?:string}} change
 * @returns {Promise<{state:'assigned'|'busy'|'missing'|'refused'|'unreachable'}>}
 */
export async function assignCard(connection,{id,assignee,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board),{method:'PATCH',body:{assignee:assignee??''},timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409) return {state:'busy'};
  return {state:response.ok?'assigned':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Changes a Card on the Engine (#837; PATCH /tasks/{id}, update_task): its title, its body, or its status, only the
 * fields named, so a change to one never writes another. The Engine refuses a status it does not take from where the Card
 * is (`running` at all, `done` or `ready` while a Card it waits for is open): `refused`, with the Engine's own line.
 * `done` takes a `summary`, the evidence the Engine asks of a Card completed from anything but review (complete_task),
 * and only from `ready`, `running`, `blocked` or `review`.
 * The Engine has no field for a Card's tenant here: a Card's Business line is given when it is made (makeCard)
 * and changed only through the gtmworks plugin's route (#1162).
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {{id:string,title?:string,body?:string,status?:string,summary?:string,board?:string}} change
 * @returns {Promise<{state:'edited',card:EngineCard|null}|{state:'refused',detail:string}|{state:'missing'|'invalid'|'unreachable'}>}
 */
export async function editCard(connection,{id,title,body,status,summary,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board),{method:'PATCH',timeout:15000,
   body:{...title!==undefined?{title}:{},...body!==undefined?{body}:{},...status!==undefined?{status}:{},...summary!==undefined?{summary}:{}}});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400&&status!==undefined) return {state:'refused',detail:text(result?.detail).slice(0,500)};
  if(response.status===400||response.status===422) return {state:'invalid'};
  if(!response.ok) return {state:'unreachable'};
  return {state:'edited',card:cardOf(result?.task)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Makes the Card `child` wait for the Card `parent` (POST /links, link_tasks): it stays out of the dispatcher's reach
 * until the parent is done. The Engine refuses a Card waiting for itself, a cycle, and a Card an Agent is working now.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{parent:string,child:string,board?:string}} link
 * @returns {Promise<{state:'linked'|'refused'|'missing'|'unreachable'}>}
 */
export async function linkCards(connection,{parent,child,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(parent)||!isTaskId(child)) return {state:'missing'};
 try {
  const {response}=await manage(connection,onBoard('/api/plugins/kanban/links',board),{method:'POST',body:{parent_id:parent,child_id:child},timeout:15000});
  if(response.status===400||response.status===422) return {state:'refused'};
  return {state:response.ok?'linked':'unreachable'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/** The Card `child` no longer waits for `parent` (DELETE /links, unlink_tasks); the Engine promotes it when nothing else
 * it waits for is open. @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {{parent:string,child:string,board?:string}} link @returns {Promise<{state:'unlinked'|'missing'|'unreachable'}>} */
export async function unlinkCards(connection,{parent,child,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(parent)||!isTaskId(child)) return {state:'missing'};
 try {
  const {response}=await manage(connection,onBoard(`/api/plugins/kanban/links?${new URLSearchParams({parent_id:parent,child_id:child})}`,board),{method:'DELETE',timeout:15000});
  return {state:response.ok?'unlinked':'unreachable'};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/** Asks the Engine's dispatcher for one tick now (POST /dispatch), so a Card given to an Agent starts at once. The tick is
 * the board named only (plugin_api.py dispatch: dispatch_once on `?board=`); a board the Engine does not have, or has
 * archived, is its 404 (`_resolve_board`), `missing`, and no tick runs anywhere (#3103).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{board?:string}} [where]
 * @returns {Promise<{state:'asked'|'missing'|'refused'|'unreachable'}>} */
export async function dispatchNow(connection,{board='default'}={}) {
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response}=await manage(connection,onBoard('/api/plugins/kanban/dispatch',board),{method:'POST'});
  return {state:response.ok?'asked':response.status===404?'missing':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * The id of every Task of one board, archived ones included: the slow drift check keeps that board's rows for each.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{board?:string}} [where]
 * @returns {Promise<{state:'found',ids:Set<string>}|{state:'refused'|'unreachable'|'failed',ids:null}>}
 */
export async function readTaskIds(connection,{board='default'}={}) {
 if(!reachable(connection)) return {state:'unreachable',ids:null};
 try {
  const {response,result}=await manage(connection,onBoard('/api/plugins/kanban/board?include_archived=true',board),{timeout:15000,limit:boardLimit});
  if(!response.ok) return {state:refusal(response),ids:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.columns)) return {state:'failed',ids:null};
  const ids=result.columns.flatMap(column=>Array.isArray(column?.tasks)?column.tasks:[]).map(task=>task?.id).filter(id=>typeof id==='string');
  return {state:'found',ids:new Set(ids)};
 } catch(error) { return withCause({state:'unreachable',ids:null},error); }
}

/** @typedef {{slug:string,name:string,description:string,icon:string,folder:string,project:{id:string,name:string}|null,total:number,archived:boolean,running?:number}} EngineBoard */
/** @typedef {{description?:string,icon?:string,folder?:string,project?:string}} BoardFields what a person sets on a board beside its name */

/** One board of the Engine's answers (plugin_api.py list_boards, _annotate_board_meta): its name, description, icon, default
 * work folder and Project, and how many Tasks an Agent works on now, when one does. Its database's path, colour and other
 * counts by status stay here. @param {any} board @returns {EngineBoard|null} */
function boardOf(board) {
 const slug=boardSlugOf(board?.slug);
 if(!slug) return null;
 const named=(/** @type {unknown} */ value)=>typeof value==='string'?value.trim():'';
 const project=named(board.project_id);
 return {slug,name:named(board.name)||slug,description:named(board.description),icon:named(board.icon),folder:named(board.default_workdir),
  project:project?{id:project,name:named(board.project_name)||project}:null,total:count(board.total),archived:board.archived===true,
  ...count(board.counts?.running)?{running:count(board.counts.running)}:{}};
}
/** The Engine's names for what a board write sets; only the fields named are sent. @param {BoardFields} fields */
const boardBody=({description,icon,folder,project})=>({...description!==undefined?{description}:{},...icon!==undefined?{icon}:{},
 ...folder!==undefined?{default_workdir:folder}:{},...project!==undefined?{project_id:project}:{}});
// A folder the Engine refuses (plugin_api.py _validate_workdir: no whole path, or none on its disk) is told apart by its words
// alone, as both are a 400 like any other wrong field.
const badFolder=(/** @type {any} */ result)=>/project directory must be/i.test(typeof result?.detail==='string'?result.detail:'');

/**
 * The Engine's boards, the default first, as its own GET /boards lists them (plugin_api.py list_boards): each by its
 * slug, its name, what a person set on it and how many Tasks it holds, live ones only. An archived board is not offered.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @returns {Promise<{state:'found',boards:EngineBoard[]}|{state:'refused'|'unreachable'|'failed',boards:null}>}
 */
export async function listBoards(connection,{includeArchived=false}={}) {
 if(!reachable(connection)) return {state:'unreachable',boards:null};
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/boards${includeArchived?'?include_archived=true':''}`);
  if(!response.ok) return {state:refusal(response),boards:null};
  if(!Array.isArray(result?.boards)) return {state:'failed',boards:null};
  const boards=result.boards.map(boardOf).filter((/** @type {EngineBoard|null} */ board)=>board!==null);
  return boards.length?{state:'found',boards}:{state:'failed',boards:null};
 } catch(error) { return withCause({state:'unreachable',boards:null},error); }
}

/**
 * The Tasks an Agent is working on now, on every board: the Engine's open Runs with a worker (GET /workers/active), asked
 * of each board whose own count names a running Task. Each is named by the profile that runs it, the reviewer's for a review.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @returns {Promise<{state:'found',running:{board:string,id:string,profile:string,startedAt:string}[]}|{state:'refused'|'unreachable'|'failed',running:null}>}
 */
export async function readRunningTasks(connection) {
 if(!reachable(connection)) return {state:'unreachable',running:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/boards');
  if(!response.ok) return {state:refusal(response),running:null};
  if(!Array.isArray(result?.boards)) return {state:'failed',running:null};
  /** @type {{board:string,id:string,profile:string,startedAt:string}[]} */ const running=[];
  for(const board of result.boards) {
   const slug=boardSlugOf(board?.slug);
   if(!slug||!count(board.counts?.running)) continue;
   const active=await manage(connection,onBoard('/api/plugins/kanban/workers/active',slug));
   if(!active.response.ok) return {state:refusal(active.response),running:null};
   for(const worker of Array.isArray(active.result?.workers)?active.result.workers:[]) {
    const id=worker?.task_id, profile=text(worker?.profile)||text(worker?.task_assignee), started=epoch(worker?.started_at);
    if(isTaskId(id)&&profile&&started!==null) running.push({board:slug,id,profile,startedAt:new Date(started*1000).toISOString()});
   }
  }
  return {state:'found',running};
 } catch(error) { return withCause({state:'unreachable',running:null},error); }
}

/**
 * Makes a board (POST /boards, plugin_api.py create_board_endpoint): the Engine's own slug, its name, and its description,
 * icon, default work folder and Project. The Engine is idempotent, answering the board it already holds under that slug.
 * A slug an archived board left keeps that board's fields where the request names none (kanban_db_boards.py create_board), so
 * every one is sent, and a folder or a Project the new board was not given is cleared after, as a POST cannot clear one.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{slug:string,name:string}&BoardFields} board
 * @returns {Promise<{state:'made',board:EngineBoard}|{state:'invalid'|'folderInvalid'|'refused'|'unreachable'|'failed',board:null}>}
 */
export async function makeBoard(connection,{slug,name,description='',icon='',folder='',project=''}) {
 const chosen=boardSlugOf(slug);
 if(!chosen||typeof name!=='string'||!name.trim()) return {state:'invalid',board:null};
 if(!reachable(connection)) return {state:'unreachable',board:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/boards',{method:'POST',body:{slug:chosen,name:name.trim(),description,icon,...folder?{default_workdir:folder}:{},...project?{project_id:project}:{}}});
  if(response.status===400||response.status===422) return {state:badFolder(result)?'folderInvalid':'invalid',board:null};
  if(!response.ok) return {state:refusal(response),board:null};
  const made=boardOf(result?.board);
  if(!made) return {state:'failed',board:null};
  const left={...!project&&made.project?{project:''}:{},...!folder&&!project&&made.folder?{folder:''}:{}};
  if(!Object.keys(left).length) return {state:'made',board:made};
  const cleared=await editBoard(connection,{slug:chosen,...left});
  return cleared.state==='edited'?{state:'made',board:cleared.board}:{state:'failed',board:null};
 } catch(error) { return withCause({state:'unreachable',board:null},error); }
}

/**
 * Changes a board (PATCH /boards/{slug}, plugin_api.py rename_board): only the fields named, an empty one cleared; its slug
 * never changes. A Project brings its folder with it unless a folder is named.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{slug:string,name?:string}&BoardFields} board
 * @returns {Promise<{state:'edited',board:EngineBoard}|{state:'invalid'|'folderInvalid'|'missing'|'refused'|'unreachable'|'failed',board:null}>}
 */
export async function editBoard(connection,{slug,name,...fields}) {
 const chosen=boardSlugOf(slug);
 if(!chosen||name!==undefined&&!name.trim()) return {state:'invalid',board:null};
 if(!reachable(connection)) return {state:'unreachable',board:null};
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/boards/${encodeURIComponent(chosen)}`,{method:'PATCH',body:{...name!==undefined?{name:name.trim()}:{},...boardBody(fields)}});
  if(response.status===404) return {state:'missing',board:null};
  if(response.status===400||response.status===422) return {state:badFolder(result)?'folderInvalid':'invalid',board:null};
  if(!response.ok) return {state:refusal(response),board:null};
  const board=boardOf(result?.board);
  return board?{state:'edited',board}:{state:'failed',board:null};
 } catch(error) { return withCause({state:'unreachable',board:null},error); }
}

/**
 * Archives a board (DELETE /boards/{slug} with no `delete`, plugin_api.py delete_board): it leaves every list with its Tasks,
 * and the Engine moves its folder aside on the server's disk (kanban_db_boards.py remove_board). No route brings it back. The
 * Engine refuses its `default` board.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{slug:string}} board
 * @returns {Promise<{state:'archived'|'invalid'|'missing'|'refused'|'unreachable'|'failed'}>}
 */
export async function archiveBoard(connection,{slug}) {
 const chosen=boardSlugOf(slug);
 if(!chosen||chosen==='default') return {state:'invalid'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/boards/${encodeURIComponent(chosen)}`,{method:'DELETE'});
  if(response.status===404) return {state:'missing'};
  // The pinned Engine's remove_board raises ValueError("board ... does not exist") and delete_board answers it 400, not 404.
  if(response.status===400&&/does not exist/i.test(typeof result?.detail==='string'?result.detail:'')) return {state:'missing'};
  if(response.status===400||response.status===422) return {state:'invalid'};
  return {state:response.ok?'archived':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/** @typedef {{line:string,lanes:boolean,archived:boolean,markdown:boolean}} BoardDefaults */
/**
 * What the Engine's own board page starts from (GET /config, plugin_api.py get_config: config.yaml's `dashboard.kanban`): the
 * tenant it filters by, whether Running is grouped by Agent, whether archived Tasks are shown and whether text is drawn as
 * Markdown. @param {{address:string,key:string,managementAddress?:string}} connection
 * @returns {Promise<{state:'found',defaults:BoardDefaults}|{state:'refused'|'unreachable'|'failed',defaults:null}>}
 */
export async function readBoardDefaults(connection) {
 if(!reachable(connection)) return {state:'unreachable',defaults:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/config');
  if(!response.ok) return {state:refusal(response),defaults:null};
  if(!result||typeof result!=='object') return {state:'failed',defaults:null};
  return {state:'found',defaults:{line:text(result.default_tenant).trim(),lanes:result.lane_by_profile!==false,archived:result.include_archived_by_default===true,markdown:result.render_markdown!==false}};
 } catch(error) { return withCause({state:'unreachable',defaults:null},error); }
}

/** The Engine's Projects a board can be scoped to (GET /projects, plugin_api.py list_kanban_projects), by id and name; the
 * folder each is at stays here. @param {{address:string,key:string,managementAddress?:string}} connection
 * @returns {Promise<{state:'found',projects:{id:string,name:string}[]}|{state:'refused'|'unreachable'|'failed',projects:null}>} */
export async function readBoardProjects(connection) {
 if(!reachable(connection)) return {state:'unreachable',projects:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/projects');
  if(!response.ok) return {state:refusal(response),projects:null};
  return {state:'found',projects:listOf(result?.projects).filter(project=>typeof project.id==='string'&&project.id).map(project=>({id:project.id,name:text(project.name).trim()||project.id}))};
 } catch(error) { return withCause({state:'unreachable',projects:null},error); }
}

// Board files cross the Engine's disk by path, never by bytes (plugin_api.py ExportBoardBody/ImportBoardBody): an export
// is written where gtmworks names it and read back through the Engine's managed files route, and an import is uploaded
// there and read by the Engine. Both folders are under the Engine's dashboard files root, /opt/data.
const boardFolder='/opt/data/kanban';

/**
 * Exports a board (POST /boards/{slug}/export, plugin_api.py export_board_endpoint), with its attachments, to a file the
 * Engine keeps at the path it answers; null for a board the Engine does not hold.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{slug:string,output:string}} board
 * @returns {Promise<{state:'exported',path:string,size:number}|{state:'invalid'|'missing'|'refused'|'unreachable'|'failed',path:null}>}
 */
export async function exportBoard(connection,{slug,output}) {
 const chosen=boardSlugOf(slug);
 if(!chosen||typeof output!=='string'||!output.startsWith(`${boardFolder}/`)) return {state:'invalid',path:null};
 if(!reachable(connection)) return {state:'unreachable',path:null};
 try {
  const {response,result}=await manage(connection,`/api/plugins/kanban/boards/${encodeURIComponent(chosen)}/export`,{method:'POST',body:{output,attachments:true,logs:false},timeout:downloadTime});
  if(response.status===404) return {state:'missing',path:null};
  if(response.status===400||response.status===422) return {state:'invalid',path:null};
  if(!response.ok) return {state:refusal(response),path:null};
  const kept=typeof result?.archive==='string'?result.archive:'';
  return kept.startsWith(`${boardFolder}/`)?{state:'exported',path:kept,size:count(result.size)}:{state:'failed',path:null};
 } catch(error) { return withCause({state:'unreachable',path:null},error); }
}

/** @typedef {{kind:'files'|'triage',count:number}|{kind:'other'}} ImportWarning */
/** @param {unknown} warnings @returns {ImportWarning[]} */
function importWarnings(warnings) {
 if(!Array.isArray(warnings)) return [];
 return warnings.filter(warning=>typeof warning==='string'&&warning.trim()).slice(0,20).map(warning=>{
  // One whose number cannot be read is not given one.
  const many=Number.parseInt(warning,10); const kind=/attachment/i.test(warning)?'files':/triage/i.test(warning)?'triage':null;
  return kind&&many>0?{kind,count:many}:{kind:'other'};
 });
}

/**
 * Imports a board archive (POST /boards/import, plugin_api.py import_board_endpoint) as a new board, its slug taken
 * from `slug` or the archive; a collision keeps the archive's board under a suffix. The Engine reads the archive at the
 * path the caller uploaded it to.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{archive:string,slug?:string|null}} board
 * `renamed` is the slug asked for and the one it landed under when they differ. `warnings` is what the Engine says it left out or
 * changed (kanban_transfer.py _relocate_imported_rows), as a kind and how many: its own words name the server's folders.
 * @returns {Promise<{state:'imported',board:{slug:string,name:string},renamed:{from:string,to:string}|null,warnings:ImportWarning[]}|{state:'invalid'|'missing'|'refused'|'unreachable'|'failed',board:null}>}
 */
export async function importBoard(connection,{archive,slug=null}) {
 if(typeof archive!=='string'||!archive.startsWith(`${boardFolder}/`)||slug!==null&&!boardSlugOf(slug)) return {state:'invalid',board:null};
 if(!reachable(connection)) return {state:'unreachable',board:null};
 try {
  const {response,result}=await manage(connection,'/api/plugins/kanban/boards/import',{method:'POST',body:{archive,...(slug?{slug}:{})},timeout:downloadTime});
  if(response.status===404) return {state:'missing',board:null};
  if(response.status===400||response.status===422) return {state:'invalid',board:null};
  if(!response.ok) return {state:refusal(response),board:null};
  const found=boardSlugOf(result?.board);
  if(!found) return {state:'failed',board:null};
  const asked=text(result.requested_board);
  return {state:'imported',board:{slug:found,name:text(result.name).trim()||found},renamed:result.renamed===true&&asked&&asked!==found?{from:asked,to:found}:null,warnings:importWarnings(result.warnings)};
 } catch(error) { return withCause({state:'unreachable',board:null},error); }
}

/**
 * Puts a person's board archive on the Engine's disk (POST /api/files/upload-stream, web_routers/files.py
 * upload_managed_file_stream), where importBoard reads it: a file gtmworks names, never one a browser sends.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{path:string,body:Uint8Array}} file
 * @returns {Promise<{state:'uploaded'|'invalid'|'refused'|'unreachable'|'failed'}>}
 */
export async function putBoardArchive(connection,{path,body}) {
 if(typeof path!=='string'||!path.startsWith(`${boardFolder}/`)||!body?.byteLength) return {state:'invalid'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const form=new FormData();
  form.append('file',new Blob([body],{type:'application/gzip'}),path.slice(path.lastIndexOf('/')+1));
  form.append('path',path);
  form.append('overwrite','false');
  const {response}=await manage(connection,'/api/files/upload-stream',{method:'POST',body:form,timeout:downloadTime});
  return {state:response.ok?'uploaded':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * A board archive the Engine wrote (GET /api/files/download?path=), streamed for the browser to save; the caller has
 * already found the path under the board folder.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} path
 * @returns {Promise<Response|null>}
 */
export async function readBoardArchive(connection,path) {
 if(typeof path!=='string'||!path.startsWith(`${boardFolder}/`)||!reachable(connection)) return null;
 try {
  const response=await engineRequest(connection,{listener:'management',path:`/api/files/download?path=${encodeURIComponent(path)}`,deadline:downloadTime,signal:AbortSignal.timeout(downloadTime),stream:true});
  return response.ok?response:null;
 } catch { return null; }
}

/** Removes a file gtmworks put on the Engine's disk or the Engine wrote for it, by the path it answered. */
export async function removeBoardArchive(connection,path) {
 if(typeof path!=='string'||!path.startsWith(`${boardFolder}/`)||!reachable(connection)) return;
 await manage(connection,'/api/files',{method:'DELETE',body:{path}}).catch(()=>{});
}

// Archiving and restoring a Card (#842; docs/engine-probes/kanban-board.md). A Card is archived with the Engine's own
// archived status (PATCH status `archived`, kanban_db.py archive_task): the Engine closes an open Run as `reclaimed` and
// stops its worker in the same step, and frees every Card that waited for it, since an archived parent no longer blocks
// (recompute_ready). The Engine keeps no copy of where the Card was: a restore reads it from the Card's own events and
// moves it back with the Engine's restores (archived to triage, todo or ready, kanban_workflow.py ARCHIVED), which
// re-gate the Cards that wait for it again. The Engine's delete is never called.

/**
 * The Cards of the chosen board that are archived, in the Engine's order.
 * @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {{board?:string}} [where] the chosen board
 * @returns {Promise<{state:'found',cards:EngineCard[]}|{state:'refused'|'unreachable'|'failed',cards:null}>}
 */
export async function readArchived(connection,{board='default'}={}) {
 if(!reachable(connection)) return {state:'unreachable',cards:null};
 try {
  const {response,result}=await manage(connection,onBoard('/api/plugins/kanban/board?include_archived=true',board),{timeout:15000,limit:boardLimit});
  if(!response.ok) return {state:refusal(response),cards:null};
  if(!result||typeof result!=='object'||!Array.isArray(result.columns)) return {state:'failed',cards:null};
  const tasks=result.columns.flatMap(column=>Array.isArray(column?.tasks)?column.tasks:[]).filter(task=>task?.status==='archived');
  const cards=tasks.map(task=>cardOf({...task,status:'todo'})).filter(card=>card!==null).map(card=>({...card,status:'archived'}));
  return {state:'found',cards:[...new Map(cards.map(card=>[card.id,card])).values()]};
 } catch(error) { return withCause({state:'unreachable',cards:null},error); }
}

/** One status write (PATCH /tasks/{id}); a move the Engine refuses leaves the Card as it was (unchanged).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id @param {object} body
 * @param {string} [board] @returns {Promise<{state:'moved'|'unchanged'|'missing'|'refused'|'unreachable'}>} */
async function move(connection,id,body,board='default') {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board),{method:'PATCH',body,timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400) return {state:'unchanged'};
  return {state:response.ok?'moved':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Archives the Card, stopping an open Run of it. A Card already archived, or one the Engine does not hold, is left.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,board?:string}} card
 * @returns {Promise<{state:'archived'|'unchanged'|'missing'|'refused'|'unreachable'}>}
 */
export async function archiveCard(connection,{id,board='default'}) {
 return oneCard(connection,id,board,async()=>{
  const moved=await move(connection,id,{status:'archived'},board);
  return moved.state==='moved'?{state:'archived'}:moved;
 });
}

// One archive or restore of a Card at a time, on that Engine: a restore is several writes, and a second restore or an
// archive of the same Card between them (a double click, two tabs) could leave it ready with its Agent, which starts it,
// or archived without its Agent. Each one reads the Card again once it holds the queue.
const cardWrites=oneAtATime();
/** @template T @param {{address:string}} connection @param {string} id @param {string} board @param {()=>Promise<T>} work @returns {Promise<T>} */
const oneCard=(connection,id,board,work)=>cardWrites(`${connection.address}\n${board}\n${id}`,work);
/**
 * Runs `work` while this process holds the queue of each Card named, so a bulk write (#2160) never lands between the steps of a
 * restore or an archive of one of them. The queues are taken in the Cards' own order, one after another, so two bulk writes
 * naming the same Cards never wait on each other.
 * @template T @param {{address:string}} connection @param {string[]} ids @param {string} board @param {()=>Promise<T>} work @returns {Promise<T>}
 */
export function whileCards(connection,ids,board,work) {
 const sorted=[...new Set(ids)].sort();
 /** @param {number} at @returns {Promise<T>} */
 const hold=at=>at<sorted.length?oneCard(connection,sorted[at],board,()=>hold(at+1)):work();
 return hold(0);
}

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
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id @param {string} board
 * @param {string|null} assignee @param {object[]} lands
 * @returns {Promise<{state:'moved'|'unchanged'|'missing'|'refused'|'unreachable'}>}
 */
async function restoreWithoutAgent(connection,id,board,assignee,lands) {
 const unassigned=assignee?{assignee:''}:{};
 let out=await move(connection,id,{...unassigned,status:'ready'},board);
 if(out.state==='unchanged') out=await move(connection,id,{...unassigned,status:'todo'},board);
 // Not moved: the Engine may have cleared the Agent before it refused the move, so it gets it back where nothing starts,
 // once the Card reads archived. An answer lost on the way may hide a move that was made: then it keeps no Agent.
 if(out.state!=='moved') { if(assignee&&await statusOf(connection,id,board)==='archived') await move(connection,id,{assignee},board); return out; }
 for(const land of lands) {
  out=await move(connection,id,land,board);
  if(out.state==='moved') return assignee?move(connection,id,{assignee},board):out;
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
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,resume?:boolean,board?:string}} card
 * @returns {Promise<{state:'restored',was:string|null}|{state:'unchanged'|'missing'|'refused'|'unreachable'}>}
 */
export async function restoreCard(connection,{id,resume=false,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 return oneCard(connection,id,board,()=>restoreHeld(connection,id,resume,board));
}

/** The Card's status as the Engine reads it now, or null when it does not answer it.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {string} id @param {string} board
 * @returns {Promise<string|null>} */
async function statusOf(connection,id,board='default') {
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board));
  return response.ok&&typeof result?.task?.status==='string'?result.task.status:null;
 } catch { return null; }
}

/** restoreCard, once it holds the Card's queue. @param {{address:string,key:string,managementAddress?:string}} connection
 * @param {string} id @param {boolean} resume @param {string} board
 * @returns {Promise<{state:'restored',was:string|null}|{state:'unchanged'|'missing'|'refused'|'unreachable'}>} */
async function restoreHeld(connection,id,resume,board='default') {
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board));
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
   moved=await restoreWithoutAgent(connection,id,board,assignee,[...target==='done'&&said?[{status:'done',summary:said}]:[],{status:'scheduled'}]);
  } else {
   moved=await move(connection,id,{status:target},board);
   if(moved.state==='unchanged'&&target==='ready') moved=await move(connection,id,{status:'todo'},board);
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
 * @param {{id:string,name:string,type:string,body:Uint8Array,by:string,board?:string}} file
 * @returns {Promise<{state:'attached',id:number}|{state:'missing'|'invalid'|'tooLarge'|'refused'|'unreachable'|'failed'}>}
 */
export async function attachCardFile(connection,{id,name,type,body,by,board='default'}) {
 if(!isTaskId(id)) return {state:'missing'};
 if(body.byteLength>cardFileLimit) return {state:'tooLarge'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const form=new FormData();
  form.append('file',new Blob([body],{type:type||'application/octet-stream'}),name);
  form.append('uploaded_by',by);
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/attachments`,board),{method:'POST',body:form,timeout:downloadTime});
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
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {number} id @param {string} [board]
 * @returns {Promise<{state:'found',type:string,body:Uint8Array}|{state:'missing'|'tooLarge'|'refused'|'unreachable'}>}
 */
export async function readCardFile(connection,id,board='default') {
 if(!Number.isSafeInteger(id)||id<1) return {state:'missing'};
 if(!reachable(connection)) return {state:'unreachable'};
 try {
  const response=await engineRequest(connection,{listener:'management',path:onBoard(`/api/plugins/kanban/attachments/${id}`,board),deadline:downloadTime,signal:AbortSignal.timeout(downloadTime),stream:true});
  if(!response.ok) { await response.body?.cancel().catch(()=>{}); return {state:response.status===404?'missing':refusal(response)}; }
  const body=await boundedBytes(response,cardFileLimit);
  if(!body) return {state:'tooLarge'};
  return {state:'found',type:(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()||'application/octet-stream',body};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

// Talking to the work on a Card (#838; docs/engine-probes/kanban-board.md): a comment under the person's name, which
// gtmworks writes as its author because the Engine records no identity of its own; the Engine's own stop for the Card's
// open Run (reclaim, which ends the worker and its Run and puts the Card back where that Run started it); and a move of
// the Card to another status, which the Engine checks against where the Card is now.

/**
 * Adds a comment to the Card under `author` (POST /tasks/{id}/comments). An empty comment is invalid.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,author:string,body:string,board?:string}} comment
 * @returns {Promise<{state:'commented'|'invalid'|'missing'|'refused'|'unreachable'}>}
 */
export async function commentTask(connection,{id,author,body,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/comments`,board),{method:'POST',body:{body,author}});
  if(response.status===404) return {state:'missing'};
  if(response.status===400||response.status===422) return {state:'invalid'};
  return {state:response.ok?'commented':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

/**
 * Stops the Card's open Run (POST /tasks/{id}/reclaim): the Engine ends the worker and the Run, and puts the Card back to
 * `ready` (`review` for a reviewer's Run). A Card with no open Run is idle (409).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,reason:string,board?:string}} stop
 * @returns {Promise<{state:'stopped'|'idle'|'missing'|'refused'|'unreachable'}>}
 */
export async function reclaimTask(connection,{id,reason,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}/reclaim`,board),{method:'POST',body:{reason},timeout:15000});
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
 * @param {{id:string,reason:string,assignee:string|null,board?:string}} hold
 * @returns {Promise<{state:'stopped'|'idle'|'missing'|'refused'|'unreachable'}>}
 */
export async function holdTask(connection,{id,reason,assignee,board='default'}) {
 for(let tries=0;tries<holdTries;tries++) {
  const stopped=await reclaimTask(connection,{id,reason,board});
  // No Run open after a refused park: the Card stays where it is, its Run stopped.
  if(stopped.state==='idle') return tries===0?stopped:{state:'stopped'};
  if(stopped.state!=='stopped') return stopped;
  const parked=await move(connection,id,{assignee:assignee??'',status:'scheduled'},board);
  if(parked.state==='moved') return {state:'stopped'};
  if(parked.state!=='unchanged') return parked;
 }
 return {state:'refused'};
}

/**
 * Moves the Card to `status` (PATCH /tasks/{id}): `ready` from `blocked` or `scheduled` lets it go on, `scheduled` parks it
 * where the dispatcher does not start it. A move the Card's state does not allow is a conflict (409). `status` is where the
 * Engine says the Card is after it, which may be another than the one asked: `ready` of a reviewer's Run ends that Run and
 * lands in `review`, still a 200 (#4852); null when the answer names none.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,status:'ready'|'scheduled',board?:string}} move
 * @returns {Promise<{state:'moved',status:string|null}|{state:'conflict'|'missing'|'refused'|'unreachable'}>}
 */
export async function moveTask(connection,{id,status,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response,result}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board),{method:'PATCH',body:{status},timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400) return {state:'conflict'};
  return response.ok?{state:'moved',status:statusOrArchived(result?.task?.status)}:{state:refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}

// A review a person passes (#839; docs/engine-probes/kanban-board.md): the Engine completes the Card with the summary
// sent, which keeps its Agent's summary and the line naming the person. A Card that cannot be completed from where it is
// now is a conflict (409).
/**
 * Completes the Card (PATCH /tasks/{id} with status `done` and its summary).
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{id:string,summary:string,board?:string}} done
 * @returns {Promise<{state:'completed'|'conflict'|'missing'|'refused'|'unreachable'}>}
 */
export async function completeTask(connection,{id,summary,board='default'}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(!isTaskId(id)) return {state:'missing'};
 try {
  const {response}=await manage(connection,onBoard(`/api/plugins/kanban/tasks/${encodeURIComponent(id)}`,board),{method:'PATCH',body:{status:'done',summary},timeout:15000});
  if(response.status===404) return {state:'missing'};
  if(response.status===409||response.status===400) return {state:'conflict'};
  return {state:response.ok?'completed':refusal(response)};
 } catch(error) { return withCause({state:'unreachable'},error); }
}
