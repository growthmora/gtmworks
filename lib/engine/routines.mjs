import { cleanPreview, isSilentReply, pageMissing, pagePath, sessionIdLike } from './sessions.mjs';
import { ownProfile } from './skills.mjs';
import { readSavedConfig } from './config.mjs';
import { afterScript, holdsStarts, readStarts, writeStarts } from './routine-after.mjs';
import { holdsLook, isRoutineLook, lookScript, readLooks, writeLook } from './routine-looks.mjs';
import { liveRows } from '../compaction-carrier.mjs';
import { modelCause } from '../run-cause.mjs';
import { readPath } from './read-paths.mjs';
import { manage, query, reachable, refusal, stepState, requestTime } from './wire.mjs';
import { isOlder } from './older-plugin.mjs';

// An Agent's Routines (#31) are the cron jobs of its own Engine profile (ADR 0016, decision of 2026-11-16): the Engine
// schedules and runs them, and gtmworks keeps no copy. Every call names the profile (v0.23.0 hermes_cli/web_routers/
// cron.py: list 735, create 750, update 781, pause 786, resume 791, trigger 796, delete 806, each with ?profile=). For a
// job's own routes the Engine takes the profile as a hint only and acts on whichever profile holds the id
// (_job_owner_profile), so a job is first found in this profile's own list, and an id that is not there is never sent:
// one Agent's Routine can never be changed through another's.
const routineId=/^[0-9a-f]{6,64}$/;
const textOf=value=>typeof value==='string'?value:'';
const timeOf=value=>typeof value==='string'&&!Number.isNaN(Date.parse(value))?new Date(value).toISOString():null;
// Where a job sends its result (#1029): the Engine's own `deliver` setting, a comma-separated list of targets, `local`
// when none (cron/scheduler_delivery.py _normalize_deliver_value). `bot-chat` alone names the job's own profile's Bot
// Chat (parse_bot_chat_deliver_token), which is the Agent's team chat; `bot-chat:<name>` is another profile's and is not.
/** @param {unknown} deliver @returns {string[]} */
const deliverTargets=deliver=>(Array.isArray(deliver)?deliver.map(String):typeof deliver==='string'?deliver.split(','):[]).map(part=>part.trim()).filter(Boolean);
const ownChatTarget=part=>part.toLowerCase()==='bot-chat';
// A Routine that runs only when something is new (#4204) holds the plugin's own file as its script; what it looks at is the
// plugin's to say (`looks`, routine-looks.mjs), and one whose looks were not read says only that it has the choice. Its last
// run is the last that woke its Agent: the Engine's own last run is each look, whatever it found, so after a look that found
// nothing it is told from the plugin's record, how it ended included, and with the looks unread no last run is told. A last
// run the Engine says did not go well was no look that found nothing: one stopped before the look was made (a sign-in that
// ended) is told as it is.
/** @param {any} job @param {Map<string,import('../engine.mjs').RoutineLook>|'older'|null} [looks] @returns {import('../engine.mjs').RoutineLook|null} */
const jobLook=(job,looks)=>optionalText(job.script)===lookScript(job.id)?looks==='older'?{state:'unread',older:true}:looks?.get(job.id)??{state:'unread'}:null;
// One that starts after other Agents' Routines (#5424) holds the plugin's file of that kind, and is told the same way: at a time the
// day's run had been made before, its fire woke nobody and is no run.
/** @param {any} job @param {Map<string,import('../engine.mjs').RoutineStarts>|'older'|null} [starts] @returns {import('../engine.mjs').RoutineStarts|null} */
const jobStarts=(job,starts)=>optionalText(job.script)===afterScript(job.id)?starts==='older'?{state:'unread',older:true}:starts?.get(job.id)??{state:'unread'}:null;
/** What of the two gates tells a last run: whether the last fire woke nobody, and the run its Agent was last woken for.
 * @param {import('../engine.mjs').RoutineLook|null} look @param {import('../engine.mjs').RoutineStarts|null} starts */
const gateOf=(look,starts)=>{ const held=look??starts; return held&&{found:held.state==='found',slept:held.state==='unread'||('slept' in held?held.slept:held.outcome==='nothing'),ranAt:held.state==='found'?held.ranAt:null,ranAs:held.state==='found'?held.ranAs:null}; };
const wentWell=status=>status==='ok'||status==='delivery_queued';
/** @param {any} job @param {ReturnType<typeof gateOf>} gate */
const slept=(job,gate)=>(job.last_status==null||wentWell(job.last_status))&&!!gate?.slept;
// How a job's last run went: `ok`, also while its result waits to be delivered; `unsent` for a run that finished and whose
// result could not be sent (`delivery_failed`, cron/jobs.py mark_job_run); `cancelled` for a run that was stopped on
// request, which failed at nothing (gtmworks-plugin/work_faults.py); `failed` for every other word of the Engine's
// (`error`, `blocked_config`). After a look that found nothing it is the run that look's Agent was last woken for.
/** @param {any} job @param {ReturnType<typeof gateOf>} gate @returns {'ok'|'unsent'|'failed'|'cancelled'|null} */
const lastStatusOf=(job,gate)=>{
 if(slept(job,gate)) return gate?.ranAs?gate.ranAs==='completed'?'ok':gate.ranAs==='cancelled'?'cancelled':endings[gate.ranAs]?'failed':null:null;
 return job.last_status==null?null:wentWell(job.last_status)?'ok':job.last_status==='delivery_failed'?'unsent':job.last_status==='cancelled'?'cancelled':'failed';
};
// Why the Engine paused it by itself, from its own reason (cron/scheduler_prompt.py _block_and_pause_job, cron/jobs.py
// _self_disable_half_paused, and cron/scheduler_authority.py pause_for_unknown, which holds a fire a restart left unproven):
// `empty` when it has nothing to run, else `engine`. The words are not sent. A pause a person or
// the Agent made is none, and so is one made already paused.
/** @param {any} job @returns {'empty'|'engine'|null} */
const stoppedOf=job=>{
 const why=job.state==='paused'&&typeof job.paused_reason==='string'?job.paused_reason:'';
 if(!/^(?:Auto-paused by scheduler:|auto-disabled:|Cron execution unverified;|unknown_execution:)/.test(why)) return null;
 return /\bnothing (?:to run|for the job to run)\b/.test(why)?'empty':'engine';
};
// How a run ended, by the Engine's own ledger (cron/executions.py): `unknown` is one a restart cut off.
/** @type {Record<string,'finished'|'failed'|'cancelled'|'missed'>} */
const endings={completed:'finished',failed:'failed',unknown:'failed',cancelled:'cancelled',missed:'missed'};
// Why its last run failed: what the model provider refused (#5382), or `unknown` for a run that ended in an error gtmworks knows no
// cause in, which the screen says as a Task's does (#4908). The Engine's error is read for that alone and never sent, as a
// Task's is not (#2984): it can name a folder on the server. What a script wrote as it failed is no provider's word.
// A run a restart cut off reads `interrupted`, which is no cause unknown: the row's "didn't finish" says all there is.
/** @param {any} job @param {ReturnType<typeof gateOf>} gate @returns {import('../run-cause.mjs').ModelCause|'unknown'|null} */
const lastCauseOf=(job,gate)=>{
 if(typeof job.last_error!=='string'||/^\s*Script |^interrupted$/.test(job.last_error)||lastStatusOf(job,gate)!=='failed') return null;
 return modelCause(job.last_error.slice(0,2000))??(job.last_status==='error'?'unknown':null);
};
/** @param {any} job @param {Map<string,import('../engine.mjs').RoutineLook>|'older'|null} [looks] @param {string|null} [zone] the profile's own time zone
 * @param {Map<string,import('../engine.mjs').RoutineStarts>|'older'|null} [starts] @returns {import('../engine.mjs').Routine} */
function routineOf(job,looks=null,zone=null,starts=null) {
 const look=jobLook(job,looks), startsAfter=jobStarts(job,starts), gate=gateOf(look,startsAfter);
 const schedule=job.schedule&&typeof job.schedule==='object'?job.schedule:{};
 const on=job.enabled!==false&&job.state!=='paused';
 const stopped=stoppedOf(job);
 // One made for a webhook (#5330), which alone starts it: Hermes holds it a hundred years on (gtmworks-plugin/routines.py ON_EVENT).
 const onEvent=schedule.kind==='once'&&/^212[56]-/.test(String(schedule.run_at??''));
 return {id:job.id,name:textOf(job.name),prompt:textOf(job.prompt),
  schedule:{kind:onEvent?'event':typeof schedule.kind==='string'?schedule.kind:'unknown',expr:typeof schedule.expr==='string'?schedule.expr:null,
   minutes:Number.isSafeInteger(schedule.minutes)?schedule.minutes:null,display:cleanPreview(job.schedule_display??schedule.display)},
  timezone:ownZone(job)??zone,on,
  state:['scheduled','paused','running','completed','error'].includes(job.state)?job.state:on?'scheduled':'paused',
  nextRunAt:on&&!onEvent?timeOf(job.next_run_at):null,lastRunAt:slept(job,gate)?gate?.ranAt??null:timeOf(job.last_run_at),toTeamChat:deliverTargets(job.deliver).some(ownChatTarget),
  lastStatus:lastStatusOf(job,gate),lastCause:lastCauseOf(job,gate),...(stopped?{stopped}:{}),
  ...ownChoices(job),options:optionsOf(job),look,startsAfter};
}
// How a Routine runs beyond its schedule (#3707, the Routines slice; docs/engine-probes/routines.md), as the job holds it:
// - `repeat`: how many runs it makes before it ends (`times`, null for until stopped) and how many it has made.
// - `graceMinutes`, `catchUp`: how late a missed cron run may still start, and whether missed runs are caught up; null is
//   the Engine's own default.
// - `effort`: the reasoning effort its run asks for, null for the model's own.
// - `toolsets`: the toolsets its run may use, null for all the Agent's, [] for none.
// - `alsoTo`: where its result goes besides the Agent's team chat (the switch, `toTeamChat`) and the task itself.
// - `failuresTo`: where a failed run's notice goes, null for wherever the result goes, `local` for nowhere.
// - `watchUrl`: a page it watches: the run wakes the Agent only when the page changed since the last look.
// - `after`: the Agent's other Routines whose last result it is handed before it runs.
// - `onEngineDisk`: it runs a script, or works in a folder, on the Engine's own disk, which gtmworks never sets (ADR 0018);
//   read only, so a Routine made in the Engine itself says so.
const efforts=['none','minimal','low','medium','high','xhigh','max','ultra'];
/** @param {any} job */
function optionsOf(job) {
 const repeat=job.repeat&&typeof job.repeat==='object'?job.repeat:{};
 const list=value=>Array.isArray(value)?[...new Set(value.filter(each=>typeof each==='string'&&each.trim()).map(each=>each.trim()))]:null;
 return {repeat:{times:Number.isSafeInteger(repeat.times)&&repeat.times>0?repeat.times:null,completed:Number.isSafeInteger(repeat.completed)&&repeat.completed>0?repeat.completed:0},
  graceMinutes:Number.isSafeInteger(job.grace_minutes)&&job.grace_minutes>=0?job.grace_minutes:null,catchUp:typeof job.catch_up==='boolean'?job.catch_up:null,
  effort:efforts.includes(job.reasoning_effort)?job.reasoning_effort:null,toolsets:list(job.enabled_toolsets),
  alsoTo:deliverTargets(job.deliver).filter(part=>!ownChatTarget(part)&&part.toLowerCase()!=='local'),
  failuresTo:optionalText(job.failure_deliver),watchUrl:optionalText(job.monitor_url),
  after:(list(job.context_from)??[]).filter(each=>routineId.test(each)),
  onEngineDisk:!!((optionalText(job.script)&&!jobLook(job)&&!jobStarts(job))||optionalText(job.monitor_script)||optionalText(job.workdir)||job.no_agent===true)};
}
// A Routine's own model and Skills (#1258, docs/engine-probes/routines.md): the job's `model` and `provider`, none when the
// job leaves its run on the profile's own model (a provider set alone is the job's own too, with no model name, so
// putting it back on the Agent's clears it), and its `skills` (the legacy `skill` when a job written before holds
// only that), none when its run loads no Skill beyond the Agent's own.
const optionalText=value=>typeof value==='string'&&value.trim()?value.trim():null;
/** @param {any} job */
function ownChoices(job) {
 const model=optionalText(job.model);
 const listed=Array.isArray(job.skills)?job.skills:optionalText(job.skill)?[job.skill]:[];
 const provider=optionalText(job.provider);
 return {model:model||provider?{provider,model:model??''}:null,skills:[...new Set(listed.filter(name=>typeof name==='string'&&name.trim()).map(name=>name.trim()))]};
}
const ownJob=(job,profile)=>job&&typeof job==='object'&&typeof job.id==='string'&&routineId.test(job.id)&&(job.profile===undefined||job.profile===profile);
const ownZone=job=>typeof job.timezone==='string'&&job.timezone?job.timezone:null;
// A job that names no zone, as one an Agent made in a chat, runs by its profile's own clock (cron/jobs.py compute_next_run,
// cron/jobs_time.py "inherit the profile"): the time zone set for the Agent, or the Engine's, UTC, with none set or read.
/** @param {any} connection @returns {Promise<string|null>} */
async function profileZone(connection) {
 const read=await readSavedConfig(connection).catch(()=>null);
 const zone=read?.state==='found'?/** @type {any} */(read.config)?.timezone:null;
 return typeof zone==='string'&&zoneName.test(zone.trim())?zone.trim():null;
}
/** The profile's Routines. `zones` false leaves out whose clock a job with no zone of its own runs by, for a read that tells no time.
 * @param {any} connection @param {{zones?:boolean}} [options] @returns {Promise<import('../engine.mjs').RoutineList>} */
export async function readRoutines(connection,{zones=true}={}) {
 const none=state=>({state,routines:null});
 if(!ownProfile.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const listed=await manage(connection,`/api/cron/jobs${query(connection.profile)}`);
  if(!listed.response.ok) return none(refusal(listed.response));
  if(!Array.isArray(listed.result)) return none('failed');
  // The list asked for one profile holds that profile's jobs alone; any other is dropped, never shown as this Agent's.
  // Every one is kept (the body is bounded by boundedJson), so a change can always find the Routine it names.
  const jobs=listed.result.filter(job=>ownJob(job,connection.profile));
  const [looks,zone,starts]=await Promise.all([jobs.some(job=>jobLook(job))?readLooks(connection):null,zones&&jobs.some(job=>!ownZone(job))?profileZone(connection):null,jobs.some(job=>jobStarts(job))?readStarts(connection):null]);
  return {state:'found',routines:jobs.map(job=>routineOf(job,looks,zone,starts))};
 } catch { return none('unreachable'); }
}
// A schedule gtmworks sends: a five-field cron expression of plain numbers (what Settings writes), checked before the
// Engine is asked, and an IANA zone the person's clock is in, which the Engine checks again.
const cronExpression=/^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$/;
const zoneName=/^[A-Za-z_+-]{1,40}(\/[A-Za-z0-9_+-]{1,40}){0,2}$/;
// An interval as the Engine writes one ("every 720m"), which a Routine moved with its Agent keeps (#182).
const intervalSchedule=/^every [1-9]\d{0,5}m$/;
// Whether a listed job's schedule is the one a create sent: its cron expression, or an interval of the same minutes.
/** @param {{expr:string|null,minutes:number|null}} listed @param {string} sent */
const sameSchedule=(listed,sent)=>listed.expr===sent||(isOnceSchedule(sent)&&listed.kind==='once')||(listed.expr===null&&intervalSchedule.test(sent)&&listed.minutes===Number(sent.slice(6,-1)));
// A one-time run (#3707): the moment it runs, in UTC to the second, which the Engine reads as a `once` schedule (cron/jobs.py
// parse_schedule) and refuses when it is past.
const onceSchedule=/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\dZ$/;
/** @param {unknown} schedule */
const isOnceSchedule=schedule=>typeof schedule==='string'&&onceSchedule.test(schedule)&&!Number.isNaN(Date.parse(schedule));
// The Engine never runs a one-time job whose moment passed two minutes ago or more while it was off: it takes the job away
// (cron/missed_runs.py retire_expired_oneshot), so what a person set for the night is neither done nor listed in the
// morning. A one-time run gtmworks sets is asked for with `catch_up`, so it runs as soon as the Engine is back, as every
// other Routine does; a person who chose that it skips what it missed keeps that.
/** @param {string} schedule @param {import('../engine.mjs').Routine} [own] the Routine it is a new schedule of */
const lateRather=(schedule,own)=>isOnceSchedule(schedule)?own&&own.options.catchUp!==null?{}:{catch_up:true}
 // A repeating one is back on the Engine's own rule, which runs it late already.
 :own?.schedule.kind==='once'&&own.options.catchUp?{catch_up:null}:{};
/** @param {unknown} schedule */
export const isRoutineSchedule=schedule=>typeof schedule==='string'&&(cronExpression.test(schedule)||isOnceSchedule(schedule));
/** @param {any} connection @param {string} id */
async function ownRoutine(connection,id) {
 if(!ownProfile.test(connection.profile)||typeof id!=='string'||!routineId.test(id)) return {state:'failed'};
 const listed=await readRoutines(connection,{zones:false});
 if(listed.state!=='found') return {state:listed.state};
 const routine=listed.routines.find(each=>each.id===id);
 return routine?{state:'found',routine}:{state:'missing'};
}
// Where a Routine's run history is read: the plugin's, which is the Engine's own rows with how each run ended (`ended_as`),
// and for one that runs only when something is new, or that starts after others, leaves out the fires that woke nobody (#4204, #5424; gtmworks-plugin/dashboard/
// plugin_api.py).
/** @param {any} connection @param {import('../engine.mjs').Routine} routine @param {number} limit */
/** @param {any} connection @param {any} routine @param {number} limit @param {number|null} [before] */
const runsPath=(connection,routine,limit,before=null)=>`/api/plugins/gtmworks/routine-runs/${routine.id}${query(connection.profile)}&limit=${limit}&looks=${routine.look!==null||routine.startsAfter!==null}${before===null?'':`&before=${before}`}`;
// A history the running plugin does not have yet is `older` (#4491); any other 404 is a job that is gone.
const refusalOf=response=>{ const state=refusal(response); return state==='older'||response.status!==404?state:'missing'; };
// How a run in that history stands. A run still going is one its scheduler holds: `is_active` alone is an activity window of
// five minutes, which a long tool call outlasts. The Engine's ledger says how an ended one ended; its rows alone say it of a
// stopped and a missed one, in their title. A run neither knows, as one the ledger forgot, is `finished`, never guessed as failed, but for
// the newest (`newest`): the job's last status is of that one once it is stamped, which the Engine does as a run ends.
const isGoing=run=>!endings[run?.ended_as]&&(run?.is_active===true||run?.scheduler_owned===true);
/** @param {any} run @param {{lastStatus:string|null,lastRunAt:string|null}} routine @param {boolean} newest @returns {'running'|'finished'|'failed'|'cancelled'|'missed'} */
const saidOf=run=>endings[run?.ended_as]??/** @type {'failed'|'cancelled'|'missed'|undefined} */(/^(FAILED|CANCELLED|MISSED) ·/.exec(typeof run?.title==='string'?run.title:'')?.[1].toLowerCase());
// The times the Engine was off for stand in that history as one row, its note of them and no run: they count as none.
const isRun=run=>isGoing(run)||saidOf(run)!=='missed'&&!refusedFire(run);
// So does a fire the Engine refused because another holds the job, as a second Run now during a run: a failed row and no run
// (cron/scheduler_provider.py). It is not listed either.
const refusedFire=run=>run?.title==='FAILED · Fire claim was not acquired';
function outcomeOf(run,routine,newest) {
 if(isGoing(run)) return 'running';
 const said=saidOf(run);
 if(said) return said;
 return newest&&routine.lastStatus==='failed'&&routine.lastRunAt!==null&&Date.parse(routine.lastRunAt)/1000>=Number(run?.started_at)?'failed':'finished';
}
/** @param {{response:Response,result:any}} answer @param {string} profile */
const routineAnswer=(answer,profile)=>{
 if(answer.response.ok&&ownJob(answer.result,profile)) return {state:'done',routine:routineOf(answer.result)};
 if(answer.response.status===404) return {state:'missing'};
 if(answer.response.status===400||answer.response.status===422) return {state:'refused'};
 if(answer.response.status===409) return {state:'busy'};
 return {state:stepState(answer)};
};
// `paused` makes it switched off from the start (CronJobCreate's `paused`), as a daily message moved to a new main Agent
// while it is off (#182). `toTeamChat` creates it already delivering into the Agent's team chat (#1824), in this one call.
/** @param {any} connection @param {{name:string,prompt:string,schedule:string,timezone?:string|null,paused?:boolean,toTeamChat?:boolean}} routine @returns {Promise<import('../engine.mjs').RoutineChange>} */
export async function createRoutine(connection,{name,prompt,schedule,timezone=null,paused=false,toTeamChat=false}) {
 if(!ownProfile.test(connection.profile)||typeof name!=='string'||typeof prompt!=='string'||!prompt.trim()||!(isRoutineSchedule(schedule)||intervalSchedule.test(schedule))||(timezone!==null&&!zoneName.test(timezone))||typeof toTeamChat!=='boolean') return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 const body={name:name.trim(),prompt:prompt.trim(),schedule,deliver:toTeamChat?'bot-chat':'local',...(timezone?{timezone}:{}),...(paused===true?{paused:true}:{}),...lateRather(schedule)};
 // The Engine takes no key for a create, so an answer that is lost (a timeout, a dropped connection, a gateway's 5xx)
 // leaves it unknown whether the job was made. The profile's list is read before and after: a job that was not there
 // before and is this one is the create's, answered as done, so the person is never offered a second create.
 const before=await readRoutines(connection,{zones:false});
 if(before.state!=='found') return {state:before.state};
 const known=new Set(before.routines.map(routine=>routine.id));
 let answer=null;
 try { answer=await manage(connection,`/api/cron/jobs${query(connection.profile)}`,{method:'POST',body}); } catch { answer=null; }
 if(answer&&answer.response.status<500) return routineAnswer(answer,connection.profile);
 const after=await readRoutines(connection,{zones:false});
 // A job that was not there before and is this one: its name, its text, its schedule and the delivery this call asked for.
 // An identical job with another destination is another create's, never taken as this one's answered.
 const made=after.state==='found'?after.routines.find(routine=>!known.has(routine.id)&&routine.name===body.name&&routine.prompt===body.prompt&&sameSchedule(routine.schedule,schedule)&&routine.toTeamChat===toTeamChat):null;
 return made?{state:'done',routine:made}:{state:'unreachable'};
}
/** @param {any} connection @param {string} id @param {string} path
 * @param {{method?:string,body?:any}|((own:import('../engine.mjs').Routine)=>{method:string,body:any})} [request] given the Routine as it is, when it depends on it */
async function onOwnRoutine(connection,id,path,request={method:'POST'}) {
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return {state:own.state};
 try { return routineAnswer(await manage(connection,`/api/cron/jobs/${id}${path}${query(connection.profile)}`,typeof request==='function'?request(own.routine):request),connection.profile); }
 catch { return {state:'unreachable'}; }
}
// Stops the run of a Routine that is going (POST /api/cron/jobs/<id>/cancel, cron/cancellation.py): the run ends at the
// Engine's next cancel check and its history reads `cancelled`; the schedule stays. `none` when no run was going.
/** @param {any} connection @param {{id:string}} routine @returns {Promise<{state:'stopped'|'none'|'failed'|'unreachable'}>} */
export async function cancelRoutineRun(connection,{id}) {
 if(!routineId.test(id)) return {state:'failed'};
 try {
  const {response,result}=await manage(connection,`/api/cron/jobs/${id}/cancel${query(connection.profile)}`,{method:'POST'});
  if(!response.ok||typeof result?.cancelled!=='boolean') return {state:'failed'};
  return {state:result.cancelled?'stopped':'none'};
 } catch { return {state:'unreachable'}; }
}
// A new schedule (and the zone it is read in) for one Routine; its prompt and name stay the Engine's.
/** @param {any} connection @param {{id:string,schedule:string,timezone?:string|null}} change @returns {Promise<import('../engine.mjs').RoutineChange>} */
export async function changeRoutine(connection,{id,schedule,timezone=null}) {
 if(!(isRoutineSchedule(schedule)||intervalSchedule.test(schedule))||(timezone!==null&&!zoneName.test(timezone))) return {state:'failed'};
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return {state:own.state};
 const zone=timezone?{timezone}:{}, late=lateRather(schedule,own.routine);
 const put=(/** @type {Record<string,unknown>} */ updates)=>onOwnRoutine(connection,id,'',{method:'PUT',body:{updates}});
 // The Engine refuses a new time for a finished job; a one-time one it starts again, by the plugin's route.
 if(!(own.routine.state==='completed'&&own.routine.schedule.kind==='once'&&isOnceSchedule(schedule))) return put({schedule,...zone,...late});
 try {
  const answer=await manage(connection,`/api/plugins/gtmworks/routine-again/${id}${query(connection.profile)}`,{method:'POST',body:{at:schedule}});
  if(isOlder(answer.response)) return {state:'older'};
  const again=routineAnswer(answer,connection.profile);
  if(again.state!=='done'||!Object.keys(late).length) return again;
  // What a late one-time run needs is added once it is live. The run is set whatever that answers.
  const kept=await put({...zone,...late});
  return kept.state==='done'?kept:again;
 } catch { return {state:'unreachable'}; }
}
// A Routine's text and name, its own model and its own Skills (#1258), each written to the job only when it is given, then
// read back from the Engine's answer: a field the answer does not hold as sent is `notKept`, with the job as the Engine
// holds it. The Engine checks none of the three (the probe in docs/engine-probes/routines.md), so the caller checks a
// model and Skills against what the Agent may use before this is asked. `model: null` puts the run back on the profile's
// own model, `skills: []` on the Agent's own Skills.
const skillName=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
/** @param {unknown} value */
export const isRoutineSkills=value=>Array.isArray(value)&&value.length<=50&&value.every(name=>typeof name==='string'&&skillName.test(name)&&!name.includes('..'))&&new Set(value).size===value.length;
/** @param {unknown} value */
const isModelChoice=value=>value===null||(value!==undefined&&typeof value==='object'&&typeof value.provider==='string'&&/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value.provider)&&typeof value.model==='string'&&/^[^\s]{1,200}$/.test(value.model));
/** @param {any} connection @param {{id:string,name?:string,prompt?:string,model?:{provider:string,model:string}|null,skills?:string[]}} change @returns {Promise<import('../engine.mjs').RoutineChange|{state:'notKept',routine:import('../engine.mjs').Routine}>} */
export async function editRoutine(connection,{id,name,prompt,model,skills}) {
 /** @type {Record<string,unknown>} */
 const updates={};
 if(name!==undefined) { if(typeof name!=='string'||name.length>200) return {state:'failed'}; updates.name=name.trim(); }
 // A blank text is the Engine's to refuse: a job that runs from its Skills alone may hold none (cron.py
 // _validate_dashboard_cron_effective_job), and one with no Skill is refused there (400, `refused`).
 if(prompt!==undefined) { if(typeof prompt!=='string'||prompt.length>4000) return {state:'failed'}; updates.prompt=prompt.trim(); }
 if(model!==undefined) { if(!isModelChoice(model)) return {state:'failed'}; updates.model=model?.model??null; updates.provider=model?.provider??null; }
 if(skills!==undefined) { if(!isRoutineSkills(skills)) return {state:'failed'}; updates.skills=skills; }
 if(!Object.keys(updates).length) return {state:'failed'};
 const answer=await onOwnRoutine(connection,id,'',{method:'PUT',body:{updates}});
 if(answer.state!=='done') return answer;
 const held=answer.routine;
 const kept=(updates.name===undefined||held.name===updates.name)&&(updates.prompt===undefined||held.prompt===updates.prompt)
  &&(model===undefined||(model===null?held.model===null:held.model?.model===model.model&&held.model.provider===model.provider))
  &&(skills===undefined||(held.skills.length===skills.length&&skills.every(skill=>held.skills.includes(skill))));
 return kept?answer:{state:'notKept',routine:held};
}
// How a Routine runs beyond its schedule (#3707; optionsOf above names each part), each written to the job only when it is
// given and read back: a part the answer does not hold as sent is `notKept`, with the job as the Engine holds it. The
// Engine checks each again (cron/jobs.py _UPDATE_FIELD_NORMALIZERS, validate_schedule_knobs): a grace on a schedule that
// is not cron, a level it does not know or a Routine to follow of another profile is its refusal (400, `refused`). The
// caller checks toolsets, targets and the Routines to follow against what the Agent has before this is asked. `alsoTo`
// keeps the team chat as the switch left it.
const toolsetName=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const targetToken=/^[a-z0-9][a-z0-9_-]{0,39}(:[A-Za-z0-9_.@+-]{1,200}){0,2}$/;
const uniqueOf=(value,test,most)=>Array.isArray(value)&&value.length<=most&&value.every(each=>typeof each==='string'&&test(each))&&new Set(value).size===value.length;
const isWebAddress=value=>{ if(typeof value!=='string'||value.length>2000) return false; try { const url=new URL(value); return url.protocol==='https:'||url.protocol==='http:'; } catch { return false; } };
const optionChecks={
 repeat:value=>value===null||(Number.isSafeInteger(value)&&value>=1&&value<=1000),
 graceMinutes:value=>value===null||(Number.isSafeInteger(value)&&value>=0&&value<=1440),
 catchUp:value=>value===null||typeof value==='boolean',
 effort:value=>value===null||efforts.includes(value),
 toolsets:value=>value===null||uniqueOf(value,each=>toolsetName.test(each),50),
 alsoTo:value=>uniqueOf(value,each=>targetToken.test(each)&&!ownChatTarget(each)&&each.toLowerCase()!=='local',10),
 failuresTo:value=>value===null||(typeof value==='string'&&targetToken.test(value)),
 watchUrl:value=>value===null||isWebAddress(value),
 after:value=>uniqueOf(value,each=>routineId.test(each),10),
};
/** @param {unknown} options */
export const isRoutineOptions=options=>!!options&&typeof options==='object'&&!Array.isArray(options)&&Object.keys(options).length>0
 &&Object.entries(options).every(([key,value])=>Object.hasOwn(optionChecks,key)&&optionChecks[/** @type {keyof typeof optionChecks} */(key)](value));
const sameList=(one,other)=>one===other||(Array.isArray(one)&&Array.isArray(other)&&one.length===other.length&&one.every(each=>other.includes(each)));
/** @param {import('../engine.mjs').RoutineOptions} held @param {Partial<import('../engine.mjs').RoutineOptions>} options */
export const holdsOptions=(held,options)=>Object.entries(options).every(([key,value])=>key==='repeat'?held.repeat.times===value
 :['toolsets','alsoTo','after'].includes(key)?sameList(held[key],value):held[key]===value);
/** @param {any} connection @param {{id:string,options:Partial<import('../engine.mjs').RoutineOptions>}} change @returns {Promise<import('../engine.mjs').RoutineChange|{state:'notKept',routine:import('../engine.mjs').Routine}>} */
export async function setRoutineOptions(connection,{id,options}) {
 if(!isRoutineOptions(options)) return {state:'failed'};
 if(options.after?.includes(id)) return {state:'failed'};
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return {state:own.state};
 /** @type {Record<string,unknown>} */
 const updates={};
 if('repeat' in options) updates.repeat=options.repeat??'forever';
 if('graceMinutes' in options) updates.grace_minutes=options.graceMinutes;
 if('catchUp' in options) updates.catch_up=options.catchUp;
 if('effort' in options) updates.reasoning_effort=options.effort;
 if('toolsets' in options) updates.enabled_toolsets=options.toolsets;
 if('alsoTo' in options) updates.deliver=[...(options.alsoTo??[]),...(own.routine.toTeamChat?['bot-chat']:[])].join(',')||'local';
 // An empty override is none: a failure then goes wherever the result goes.
 if('failuresTo' in options) updates.failure_deliver=options.failuresTo??'';
 if('watchUrl' in options) updates.monitor_url=options.watchUrl??'';
 if('after' in options) updates.context_from=options.after;
 let answer;
 try { answer=routineAnswer(await manage(connection,`/api/cron/jobs/${id}${query(connection.profile)}`,{method:'PUT',body:{updates}}),connection.profile); }
 catch { return {state:'unreachable'}; }
 if(answer.state!=='done') return answer;
 return holdsOptions(answer.routine.options,options)?answer:{state:'notKept',routine:answer.routine};
}
// "Only when something is new" (#4204), turned on with what to look at, changed, or turned off (`look: null`) by gtmworks's
// plugin in the gateway, which reads the App first: turning it on starts from what is there now. An answer that was lost is
// read back from the Routine, as a create's is.
/** @param {any} connection @param {{id:string,look:any}} change @returns {Promise<import('../engine.mjs').RoutineChange|{state:'noApp'|'ownScript'|'watchesPage'|'startsAfter'|'badValue'|'unread'}>} */
export async function setRoutineLook(connection,{id,look}) {
 if(!isRoutineLook(look)) return {state:'failed'};
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return {state:own.state};
 const wrote=await writeLook(connection,{id,look});
 if(wrote.state!=='done'&&wrote.state!=='lost') return {state:wrote.state};
 const after=await ownRoutine(connection,id);
 if(after.state!=='found') return {state:after.state};
 return holdsLook(after.routine.look??null,look)||(wrote.state==='done'&&!!look===!!after.routine.look)?{state:'done',routine:after.routine}:{state:'unreachable'};
}
// What it starts after (#5426), set, asked about (`check`) or taken off (`sources: null`) by gtmworks's plugin in the gateway. A lost
// answer is read back from the Routine, as a look's is.
/** @param {any} connection @param {Parameters<typeof writeStarts>[1]} change
 * @returns {Promise<import('../engine.mjs').RoutineChange|{state:'older'|'checked'}|{state:'ruled',why:string}>} */
export async function setRoutineStarts(connection,{id,sources,check=false}) {
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return {state:own.state};
 const wrote=await writeStarts(connection,{id,sources,check});
 if(wrote.state!=='done'&&wrote.state!=='lost') return wrote;
 if(check) return {state:wrote.state==='done'?'checked':'unreachable'};
 const after=await ownRoutine(connection,id);
 if(after.state!=='found') return {state:after.state};
 return holdsStarts(after.routine.startsAfter,sources)||(wrote.state==='done'&&!!sources===!!after.routine.startsAfter)?{state:'done',routine:after.routine}:{state:'unreachable'};
}
// Where a Routine's result may go besides the task and the Agent's team chat (#3707): the platforms connected to the Engine
// (GET /api/cron/delivery-targets?profile=), each `ready` when it has a home chat to send to. The Engine also lists `local`
// and every profile's Bot Chat, which are the task and the team chats, never offered here.
/** @param {any} connection @returns {Promise<{state:'found',targets:{id:string,name:string,ready:boolean}[]}|{state:'refused'|'unreachable'|'failed',targets:null}>} */
export async function readDeliveryTargets(connection) {
 const none=state=>({state,targets:null});
 if(!ownProfile.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/cron/delivery-targets${query(connection.profile)}`,{timeout:requestTime});
  if(!read.response.ok) return none(refusal(read.response));
  if(!Array.isArray(read.result?.targets)) return none('failed');
  const targets=read.result.targets.filter(target=>typeof target?.id==='string'&&targetToken.test(target.id)&&!target.id.toLowerCase().startsWith('bot-chat')&&target.id.toLowerCase()!=='local')
   .map(target=>({id:target.id,name:cleanPreview(target.name)||target.id,ready:target.home_target_set===true}));
  return {state:'found',targets};
 } catch { return none('unreachable'); }
}

// The Engine's blueprints (#3707): ready-made Routines, each a form of a few slots that fills its text and its schedule
// (GET /api/cron/blueprints?profile=, cron/blueprint_catalog.py blueprint_form_schema), the built-in ones and those the
// profile's plugins add. Kept nowhere; a blueprint's words are the Engine's own.
const slotTypes=['time','enum','text','weekdays'];
const slotName=/^[a-z][a-z0-9_]{0,39}$/;
const words=(value,most)=>typeof value==='string'?cleanPreview(value)?.slice(0,most)??'':'';
/** @param {any} blueprint */
function blueprintOf(blueprint) {
 if(!blueprint||typeof blueprint!=='object'||!isBlueprintKey(blueprint.key)||!Array.isArray(blueprint.fields)) return null;
 const fields=blueprint.fields.filter(field=>field&&typeof field.name==='string'&&slotName.test(field.name)&&slotTypes.includes(field.type)).map(field=>({
  name:field.name,type:field.type,label:words(field.label,120)||field.name,help:words(field.help,300),optional:field.optional===true,
  default:typeof field.default==='string'||typeof field.default==='number'?String(field.default).slice(0,500):'',
  options:Array.isArray(field.options)?field.options.filter(each=>typeof each==='string'||typeof each==='number').map(String).slice(0,40):[]}));
 if(fields.length!==blueprint.fields.length) return null;
 return {key:blueprint.key,title:words(blueprint.title,120)||blueprint.key,description:words(blueprint.description,500),category:words(blueprint.category,40),fields};
}
/** @param {any} connection @returns {Promise<{state:'found',blueprints:import('../engine.mjs').RoutineBlueprint[]}|{state:'refused'|'unreachable'|'failed',blueprints:null}>} */
export async function readBlueprints(connection) {
 const none=state=>({state,blueprints:null});
 if(!ownProfile.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const read=await manage(connection,`/api/cron/blueprints${query(connection.profile)}`,{timeout:requestTime});
  if(!read.response.ok) return none(refusal(read.response));
  if(!Array.isArray(read.result?.blueprints)) return none('failed');
  return {state:'found',blueprints:read.result.blueprints.map(blueprintOf).filter(Boolean)};
 } catch { return none('unreachable'); }
}
// A Routine made from a blueprint (POST /api/cron/blueprints/instantiate?profile= {blueprint, values}): the Engine fills the
// slots and makes the job, then the job is given the zone of the person's clock, so the time they chose is their wall time
// (the Engine reads a blueprint's time in its own zone otherwise). A slot the Engine refuses is `refused` with its own
// words (`reason`). An answer that is lost is looked for in the profile's list, as a create's is.
// A blueprint's key, as the Engine's catalog names one.
export const isBlueprintKey=key=>typeof key==='string'&&/^[a-z0-9][a-z0-9_:-]{0,79}$/.test(key);
/** @param {any} connection @param {{blueprint:string,values:Record<string,string>,timezone?:string|null}} use @returns {Promise<import('../engine.mjs').RoutineChange&{zoneUnset?:true}|{state:'refused',reason?:string}>} */
export async function instantiateBlueprint(connection,{blueprint,values,timezone=null}) {
 if(!ownProfile.test(connection.profile)||!isBlueprintKey(blueprint)||!values||typeof values!=='object'||Array.isArray(values)
  ||Object.keys(values).length>20||!Object.entries(values).every(([name,value])=>slotName.test(name)&&typeof value==='string'&&value.length<=2000)||(timezone!==null&&!zoneName.test(timezone))) return {state:'failed'};
 if(!reachable(connection)) return {state:'unreachable'};
 const before=await readRoutines(connection,{zones:false});
 if(before.state!=='found') return {state:before.state};
 const known=new Set(before.routines.map(routine=>routine.id));
 let answer=null;
 try { answer=await manage(connection,`/api/cron/blueprints/instantiate${query(connection.profile)}`,{method:'POST',body:{blueprint,values}}); } catch { answer=null; }
 let made;
 if(answer&&answer.response.status<500) {
  if(answer.response.status===422||answer.response.status===400) { const reason=words(answer.result?.detail,300); return reason?{state:'refused',reason}:{state:'refused'}; }
  made=routineAnswer(answer,connection.profile);
 } else {
  const after=await readRoutines(connection,{zones:false});
  const found=after.state==='found'?after.routines.filter(routine=>!known.has(routine.id)):[];
  made=found.length===1?{state:'done',routine:found[0]}:{state:'unreachable'};
 }
 if(made.state!=='done'||!timezone||made.routine.schedule.kind!=='cron') return made;
 const zoned=await onOwnRoutine(connection,made.routine.id,'',{method:'PUT',body:{updates:{timezone}}});
 // A zone the Engine did not take leaves the Routine on the Engine's clock: it is made, and the person is told.
 return zoned.state==='done'&&zoned.routine.timezone===timezone?zoned:{...(zoned.state==='done'?zoned:made),zoneUnset:true};
}
/** @param {any} connection @param {{id:string}} routine */
export const pauseRoutine=(connection,{id})=>onOwnRoutine(connection,id,'/pause');
/** @param {any} connection @param {{id:string}} routine */
export const resumeRoutine=(connection,{id})=>onOwnRoutine(connection,id,'/resume');
// Run now: the Engine claims the job and runs it once, outside its schedule; one already running answers busy (409).
// The pinned release answers the trigger only when the run has ended (v0.23.0 web_routers/cron.py _trigger_cron_job_sync,
// in a worker thread that goes on whether or not anyone waits), and a run of an Agent with tools is rarely that short
// (#1356). So the job's newest run is read before the press and then while the answer is awaited: a run the Engine lists
// that was not there before is this press's, and the press is answered done at once, with the Routine as it was; the
// request is let go and the run goes on, followed from its run history. An answer lost or not come in `watch` is read
// the same way, so a run that started is never answered as failed and the person is never offered a second, paid one.
// A tick of its schedule that starts a run in the same second is taken for this one: a run is going either way.
/** @param {any} connection @param {{id:string}} routine @param {{watch?:number,every?:number}} [timing] @returns {Promise<import('../engine.mjs').RoutineChange>} */
export async function triggerRoutine(connection,{id},{watch=20000,every=1000}={}) {
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return {state:own.state};
 const at=`/api/cron/jobs/${id}`; const profile=query(connection.profile);
 const newest=async()=>{
  const read=await manage(connection,`${at}/runs${profile}&limit=1`,{timeout:requestTime});
  if(!read.response.ok) return {state:refusal(read.response)};
  // A history that cannot be read is no baseline: an older run read later would pass for this press's.
  const runs=read.result?.runs;
  if(!Array.isArray(runs)||(runs.length>0&&typeof runs[0]?.id!=='string')) return {state:'unreachable'};
  return {state:'found',run:runs.length?runs[0].id:null};
 };
 let before;
 try { before=await newest(); } catch { return {state:'unreachable'}; }
 if(before.state!=='found') return {state:before.state};
 const started=async()=>{ try { const now=await newest(); return now.state==='found'&&now.run!==null&&now.run!==before.run; } catch { return false; } };
 const letGo=new AbortController();
 const fired=manage(connection,`${at}/trigger${profile}`,{method:'POST',timeout:watch+5000,signal:letGo.signal}).then(answer=>({answer}),()=>({answer:null}));
 const ends=Date.now()+watch;
 while(Date.now()<ends) {
  const settled=await Promise.race([fired,new Promise(resolve=>setTimeout(resolve,every,null))]);
  if(settled) {
   if(settled.answer&&settled.answer.response.status<500) return routineAnswer(settled.answer,connection.profile);
   break;
  }
  if(await started()) { letGo.abort(); return {state:'done',routine:own.routine}; }
 }
 letGo.abort();
 return await started()?{state:'done',routine:own.routine}:{state:'unreachable'};
}
// The switch "send the result to the team chat" (#1029) is the job's own delivery setting, read back from the job: on
// adds `bot-chat` to the targets the job has (in place of `local`), off takes it away and leaves `local` when nothing is
// left, so a target someone set in the Engine itself is kept either way (v0.23.0 PUT /api/cron/jobs/<id>
// {updates:{deliver}}, web_routers/cron.py _normalize_dashboard_cron_updates). The Engine delivers into a Bot Chat only
// once the profile has one, so the caller makes the team chat before turning this on.
/** @param {any} connection @param {{id:string,toTeamChat:boolean}} change @returns {Promise<import('../engine.mjs').RoutineChange>} */
export async function deliverRoutine(connection,{id,toTeamChat}) {
 if(typeof toTeamChat!=='boolean') return {state:'failed'};
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return {state:own.state};
 try {
  const held=await manage(connection,`/api/cron/jobs/${id}${query(connection.profile)}`);
  if(!held.response.ok||!ownJob(held.result,connection.profile)) return routineAnswer(held,connection.profile);
  const others=deliverTargets(held.result.deliver).filter(part=>!ownChatTarget(part)&&part.toLowerCase()!=='local');
  const deliver=(toTeamChat?[...others,'bot-chat']:others).join(',')||'local';
  return routineAnswer(await manage(connection,`/api/cron/jobs/${id}${query(connection.profile)}`,{method:'PUT',body:{updates:{deliver}}}),connection.profile);
 } catch { return {state:'unreachable'}; }
}
/** @param {any} connection @param {{id:string}} routine @returns {Promise<{state:'deleted'|'missing'|'refused'|'unreachable'|'failed'|'busy'}>} */
export async function deleteRoutine(connection,{id}) {
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return {state:own.state};
 try {
  const removed=await manage(connection,`/api/cron/jobs/${id}${query(connection.profile)}`,{method:'DELETE'});
  if(removed.response.ok&&removed.result?.ok===true) return {state:'deleted'};
  return removed.response.status===404?{state:'missing'}:{state:stepState(removed)};
 } catch { return {state:'unreachable'}; }
}

// The newest messages of a run's session, whose last words are what the run answered. They are read as a Conversation's are
// (#3534), and not on the Engine's own route: that one goes on into the session of a sub-agent the run made, so a Routine
// whose Agent asked one for help was shown with the helper's words as its result.
/** @param {any} connection @param {string} session */
const lastPage=(connection,session)=>pagePath(connection,session,0,20,{compacted:false});

// What a Routine's newest runs answered (#182): its run history (GET /api/cron/jobs/<id>/runs?profile=&limit=, newest
// first, each agent run a cron session) and each session's newest messages (lastPage), whose last assistant text is
// that run's reply. A run with no session (a script-only fire) or no text has no reply. The job is first found in the
// Agent's own list, as every other call on one Routine.
/** @param {any} connection @param {{id:string,limit?:number}} routine @returns {Promise<{state:'found',runs:{at:string|null,reply:string|null}[]}|{state:'missing'|'refused'|'unreachable'|'failed',runs:null}>} */
export async function readRoutineReplies(connection,{id,limit=3}) {
 const none=state=>({state,runs:null});
 const own=await ownRoutine(connection,id);
 if(own.state!=='found') return none(own.state);
 const count=Number.isInteger(limit)?Math.min(Math.max(limit,1),10):3;
 try {
  const listed=await manage(connection,runsPath(connection,own.routine,count),{timeout:requestTime});
  if(!listed.response.ok) return none(refusalOf(listed.response));
  const rows=Array.isArray(listed.result?.runs)?listed.result.runs.slice(0,count).filter(run=>!refusedFire(run)):[];
  const runs=await Promise.all(rows.map(async run=>{
   const started=Number(run?.started_at);
   const at=Number.isFinite(started)?new Date(started*1000).toISOString():null;
   const session=typeof run?.id==='string'?run.id:'';
   if(!sessionIdLike.test(session)||session.includes('..')||session.startsWith('cron_output:')) return {at,reply:null};
   const read=await manage(connection,lastPage(connection,session),{timeout:requestTime}).catch(()=>null);
   if(!read?.response.ok||!Array.isArray(read.result?.messages)) return {at,reply:null};
   const last=liveRows(read.result.messages).findLast(wroteText);
   return {at,reply:last?last.content:null};
  }));
  return {state:'found',runs};
 } catch { return none('unreachable'); }
}

// A profile's Routines, each with its own history since a time, in the plugin's one answer (#4510, gtmworks-plugin/
// routine_week.py). `missing`: the plugin of an earlier release has no such read, so the caller asks for each history.
/** @param {any} connection @param {number} since epoch seconds */
async function readHistories(connection,since) {
 const none=state=>({state,read:null});
 if(!Number.isFinite(since)||!ownProfile.test(connection.profile)) return none('failed');
 if(!reachable(connection)) return none('unreachable');
 try {
  const {response,result}=await manage(connection,readPath.routineWeek(connection.profile,since),{timeout:requestTime});
  if(response.status===404) return none('missing');
  if(!response.ok) return none(refusal(response));
  if(!Array.isArray(result?.jobs)||!result.histories||typeof result.histories!=='object') return none('failed');
  return {state:'found',read:result.jobs.filter(job=>ownJob(job,connection.profile)).map(job=>({routine:routineOf(job),history:result.histories[job.id]}))};
 } catch { return none('unreachable'); }
}
// How far back a running Routine is looked for: past the longest a run counts (lib/running-routines.mjs longestRun).
const runningWithin=6*3600;
// The Routines of a profile the Engine runs now (#699), each with its run's start: the newest run still going (`isGoing`)
// of each of the profile's own jobs. It need not be the newest row: a Run now refused while a run is live books a newer
// failed one (cron/executions.py cancellable_execution). A job whose runs could not be read is left out, so it is read again on
// the next pass; a list that could not be read answers its state.
/** @param {any} connection @returns {Promise<{state:'found',running:{id:string,startedAt:string}[]}|{state:'refused'|'unreachable'|'failed',running:null}>} */
export async function readRunningRoutines(connection) {
 const goingOf=(routine,run)=>{
  const started=typeof run?.started_at==='number'&&Number.isFinite(run.started_at)&&run.started_at>0?new Date(run.started_at*1000).toISOString():null;
  return run?.source==='cron'&&isGoing(run)&&started?[{id:routine.id,startedAt:started}]:[];
 };
 const at=await readHistories(connection,runningSince());
 if(at.state==='found') return {state:'found',running:at.read.flatMap(({routine,history})=>(history?.runs??[]).flatMap(run=>goingOf(routine,run)).slice(0,1))};
 if(at.state!=='missing') return {state:at.state,running:null};
 const listed=await readRoutines(connection,{zones:false});
 if(listed.state!=='found') return {state:listed.state,running:null};
 const running=await Promise.all(listed.routines.map(async routine=>{
  try {
   const read=await manage(connection,runsPath(connection,routine,1),{timeout:requestTime});
   return goingOf(routine,read.response.ok&&Array.isArray(read.result?.runs)?read.result.runs[0]:null);
  } catch { return []; }
 }));
 return {state:'found',running:running.flat()};
}
/** Since when `readRunningRoutines` asks, so a caller can ask many profiles' in one call first (lib/routine-runs.mjs). */
export const runningSince=()=>Math.floor(Date.now()/1000)-runningWithin;
// What a profile's Routines did since a time (#3402), for "What the agents did this week": each Routine that ran since
// `since` (epoch seconds), with the start of each of those runs (`running` while the Engine lists it active), read from
// each job's own run history (newest first, at most `weekRuns`). A Routine run makes no Task and no log row, so the
// Engine's history is its only record; nothing of it is kept here.
// - `capped`: the history held `weekRuns` runs all inside the window, so there may be more than were read and the count
//   is a lower bound (#3449 review).
// - `failed`: its newest run ended failed (`outcomeOf`).
// - `unread`: how many jobs' histories could not be read; they are left out, and the caller says the week may show less,
//   never that they did not run.
// From a plugin of an earlier release (`readHistories`) the histories are read one by one, `weekReadsAtOnce` at a time, each
// sent only when its turn comes, so its deadline starts then and a profile of many Routines never queues them all on the
// Engine at once.
const weekRuns=100, weekReadsAtOnce=2;
/** @param {any} connection @param {{since:number}} window @returns {Promise<{state:'found',routines:{id:string,name:string,runs:{at:number,running:boolean}[],failed:boolean,capped:boolean}[],unread:number,older?:boolean}|{state:'refused'|'unreachable'|'failed',routines:null}>} */
export async function readRoutineWeek(connection,{since}) {
 const {state,read:histories}=await readHistories(connection,since);
 if(state==='missing') return weekOneByOne(connection,since);
 if(state!=='found') return {state,routines:null};
 const read=histories.map(({routine,history})=>weekOf(routine,history,since));
 return {state:'found',routines:read.flatMap(one=>one??[]),unread:read.filter(one=>one===null).length};
}
/** One Routine's week from its history, newest first and `listed` long: none for one that did not run, null for one unread.
 * @param {import('../engine.mjs').Routine} routine @param {any} history @param {number} since */
function weekOf(routine,history,since) {
 if(!Array.isArray(history?.runs)) return null;
 const ran=history.runs.filter(isRun);
 const runs=ran.flatMap(run=>{ const at=Number(run?.started_at); return Number.isFinite(at)&&at>=since?[{at,outcome:outcomeOf(run,routine,run===ran[0])}]:[]; })
  .sort((a,b)=>b.at-a.at);
 if(!runs.length) return [];
 return [{id:routine.id,name:routine.name,runs:runs.map(({at,outcome})=>({at,running:outcome==='running'})),failed:runs[0].outcome==='failed',capped:history.listed>=weekRuns&&runs.length===ran.length}];
}
/** @param {any} connection @param {number} since @returns {ReturnType<typeof readRoutineWeek>} */
async function weekOneByOne(connection,since) {
 const listed=await readRoutines(connection,{zones:false});
 if(listed.state!=='found') return {state:listed.state,routines:null};
 /** @type {Map<string,ReturnType<typeof weekOf>>} */ const read=new Map(); let older=false;
 const waiting=[...listed.routines];
 await Promise.all(Array.from({length:Math.min(weekReadsAtOnce,waiting.length)},async()=>{
  for(let routine=waiting.shift();routine;routine=waiting.shift()) {
   const answer=await manage(connection,runsPath(connection,routine,weekRuns),{timeout:requestTime}).catch(()=>null);
   if(answer&&refusal(answer.response)==='older') { older=true; read.set(routine.id,[]); continue; }
   const runs=answer?.response.ok?answer.result?.runs:null;
   read.set(routine.id,weekOf(routine,{runs,listed:runs?.length},since));
  }
 }));
 const each=listed.routines.map(routine=>read.get(routine.id)??null);
 return {state:'found',routines:each.flatMap(one=>one??[]),unread:each.filter(one=>one===null).length,...(older?{older:true}:{})};
}
// A message the Agent wrote text in. The line the Engine closes a failed or cut turn with (`failed_turn`) is its own, never
// the Agent's words.
/** @param {any} message */
const wroteText=message=>message?.role==='assistant'&&message.display_kind!=='failed_turn'&&typeof message.content==='string'&&!!message.content.trim();
// The last text the Agent wrote in one session, cleaned of control characters (a run's reply, #183, #1029): `missing`
// for a session the Engine does not have.
/** @param {any} connection @param {string} session @returns {Promise<{state:'found',text:string}|{state:'missing'|'refused'|'unreachable'}>} */
async function lastReplyText(connection,session) {
 const {response,result}=await manage(connection,lastPage(connection,session),{timeout:requestTime});
 if(pageMissing(response,result)) return {state:'missing'};
 if(!response.ok) return {state:refusal(response)};
 if(!Array.isArray(result?.messages)) return {state:'unreachable'};
 const last=liveRows(result.messages).findLast(wroteText);
 return {state:'found',text:last?last.content.toWellFormed().replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/g,' ').trim():''};
}
// A Routine's last result (#1029), read from the Engine each time a person asks for it and never kept: the newest run in
// the job's history, and the last text its Agent wrote in that run's session. `session` is that run's session, which
// opens it step by step (#1825). `none` is a Routine that has not run yet; a run that is still going is `running`; a reply
// the Engine sends nothing for is `silent` ([SILENT], isSilentReply); a run that wrote no text is `empty`, or `failed`,
// and one whose session the Engine no longer keeps is read from its record of the fire (answersKept), `gone` where that
// holds no answer, or `failed`
// when it failed.
// The run's id is its session's when it is a session the Engine holds: a script-only fire's is not one, and opens nothing.
/** @param {unknown} id @returns {string|null} */
const runSession=id=>typeof id==='string'&&sessionIdLike.test(id)&&!id.includes('..')&&!id.startsWith('cron_output:')?id:null;
// Whether every run of a Routine wakes its Agent: a script or a watched page of its own may leave it asleep. Where each
// does, a run with no session is one whose session the Engine no longer keeps: what is left of it is the Engine's record of
// the fire, which holds its prompt and none of the Agent's words as such.
/** @param {import('../engine.mjs').Routine} routine */
const wakesEachRun=routine=>!routine.options.onEngineDisk&&!routine.options.watchUrl;
// The Agent's answers in the documents the Engine saved of a job's fires (cron/scheduler_prompt.py: "**Response Characters:**
// n", "## Response", the answer), each read by the Engine's own file route from the job's home: the runs route answers a
// document's head alone. null where there is no document, or none with an answer framed so.
const responseFrame=/^\*\*Response Characters:\*\* (\d+)\n## Response\n\n/gm;
/** @param {any} connection @param {string} job */
function answersKept(connection,job) {
 /** @type {Promise<unknown>|null} */ let home=null;
 return async (/** @type {any} */ run)=>{
  const stem=/^cron_output:[0-9a-f]+:(\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d)$/.exec(run?.id)?.[1];
  if(!stem) return null;
  home??=manage(connection,`/api/cron/jobs/${job}${query(connection.profile)}`).then(read=>read.result?.hermes_home,()=>null);
  const folder=await home;
  if(typeof folder!=='string') return null;
  const read=await manage(connection,`/api/files/read?path=${encodeURIComponent(`${folder}/cron/output/${job}/${stem}.md`)}`,{limit:2_000_000}).catch(()=>null);
  const url=read?.response.ok?read.result?.data_url:null;
  if(typeof url!=='string') return null;
  const document=Buffer.from(url.slice(url.indexOf(',')+1),'base64').toString();
  // The frame whose length is the rest of the document is the writer's own: an answer may quote one.
  for(const frame of document.matchAll(responseFrame)) {
   const rest=document.slice(frame.index+frame[0].length);
   if([...rest].length!==Number(frame[1])+1) continue;
   const answer=rest.trim();
   return answer==='(No response generated)'?'':answer.toWellFormed().replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]+/g,' ');
  }
  return null;
 };
}
/** @param {any} connection @param {{id:string}} routine @returns {Promise<import('../engine.mjs').RoutineLastResult>} */
export async function readLastResult(connection,{id}) {
 if(!ownProfile.test(connection.profile)||typeof id!=='string'||!routineId.test(id)) return {state:'failed'};
 const listed=await readRoutines(connection,{zones:false});
 if(listed.state!=='found') return {state:listed.state};
 const routine=listed.routines.find(each=>each.id===id);
 if(!routine) return {state:'missing'};
 try {
  // A few, as the newest rows may be notes of times that were missed.
  const runs=await manage(connection,runsPath(connection,routine,5),{timeout:requestTime});
  if(!runs.response.ok) return {state:refusalOf(runs.response)};
  const run=Array.isArray(runs.result?.runs)?runs.result.runs.find(isRun):null;
  if(!run) return {state:'found',result:null};
  const started=Number(run.started_at);
  const at=Number.isFinite(started)&&started>0?new Date(started*1000).toISOString():routine.lastRunAt;
  const session=runSession(run.id);
  const ended=outcomeOf(run,routine,true);
  if(ended==='running') return {state:'found',result:{at,session,outcome:'running',text:null}};
  const nothing=(outcome,open=session)=>({state:'found',result:{at,session:open,outcome,text:null}});
  const wrote=ended==='failed'?'failed':'empty';
  // A finished one with no session left to read is not one that wrote nothing: its answer is read from the Engine's record
  // of the fire, and where that holds none it says so.
  const lost=ended==='finished'&&wakesEachRun(routine);
  let text=null, open=session;
  if(session) {
   const read=await lastReplyText(connection,session);
   if(read.state==='missing') open=null;
   else if(read.state!=='found') return {state:read.state};
   else text=read.text;
  } else if(lost) text=await answersKept(connection,id)(run);
  else return nothing(wrote);
  if(text===null) return nothing(lost?'gone':wrote,open);
  if(!text) return nothing(wrote,open);
  if(isSilentReply(text)) return nothing('silent',open);
  // What a run that failed wrote before it did is no result, and says so beside it.
  return {state:'found',result:{at,session:open,outcome:ended==='failed'?'failed':'text',text:text.slice(0,20000)}};
 } catch { return {state:'unreachable'}; }
}

// A Routine's run history (#3996), newest first: each run the Engine lists with when it started, how many seconds it
// took, how it ended and what it answered. It is read from the job's own run history (GET /api/cron/jobs/<id>/runs,
// newest first) and each run's session for its last reply, and kept nowhere. How each ended is `outcomeOf`'s. A run with
// no session (a script-only fire) has its preview as its result. With `before`, the runs that started before it, in Unix
// seconds; `next` is the `before` that reads on from here, null once the last the Engine holds is read.
/** @param {any} connection @param {{id:string,limit?:number,before?:number|null}} routine @returns {Promise<import('../engine.mjs').RoutineRunsRead>} */
export async function readRoutineRuns(connection,{id,before=null,limit=before===null?10:20}) {
 const none=state=>({state,runs:null,next:null});
 if(before!==null&&!(Number.isFinite(before)&&before>0)) return none('failed');
 if(!ownProfile.test(connection.profile)||typeof id!=='string'||!routineId.test(id)) return none('failed');
 const listed=await readRoutines(connection,{zones:false});
 if(listed.state!=='found') return none(listed.state);
 const routine=listed.routines.find(each=>each.id===id);
 if(!routine) return none('missing');
 const count=Number.isInteger(limit)?Math.min(Math.max(limit,1),20):10;
 try {
  const read=await manage(connection,runsPath(connection,routine,count,before),{timeout:requestTime});
  if(!read.response.ok) return none(refusalOf(read.response));
  if(!Array.isArray(read.result?.runs)) return none('unreachable');
  // A plugin from before `before` answers the newest runs whatever is asked, and says nothing of whether more are kept.
  const says=typeof read.result.more==='boolean';
  if(before!==null&&!says) return none('older');
  const held=read.result.runs.slice(0,count), rows=held.filter(run=>!refusedFire(run)), end=Number(held.at(-1)?.started_at);
  const newest=before===null?rows.findIndex(isRun):-1;
  const kept=answersKept(connection,id);
  const runs=await Promise.all(rows.map(async (run,place)=>{
   const started=Number(run?.started_at); const at=Number.isFinite(started)&&started>0?new Date(started*1000).toISOString():null;
   const ended=Number(run?.ended_at);
   const outcome=outcomeOf(run,routine,place===newest);
   const session=runSession(run?.id);
   let result=null, gone=false;
   if(session) {
    const said=await lastReplyText(connection,session).catch(()=>null);
    if(said?.state==='found'&&said.text&&!isSilentReply(said.text)) result=said.text.slice(0,2000);
   } else if(!wakesEachRun(routine)) result=typeof run?.preview==='string'&&run.preview.trim()?(cleanPreview(run.preview)||'').slice(0,2000)||null:null;
   else if(outcome==='finished') {
    const answer=await kept(run);
    gone=answer===null;
    if(answer&&!isSilentReply(answer)) result=answer.slice(0,2000);
   }
   const duration=Number.isFinite(started)&&Number.isFinite(ended)&&ended>=started?Math.round(ended-started):null;
   return {at,duration,outcome,result,session,...(gone?{gone:/** @type {true} */(true)}:{})};
  }));
  return {state:'found',runs,next:(says?read.result.more:held.length===count)&&end>0?end:null};
 } catch { return none('unreachable'); }
}

// One run of one of the profile's Routines (#1825), by the session it ran as and the job it names: the session must be
// one of that job's own runs, so no other profile's session, and no session that is no run of it, is read as this
// Agent's. A job's history that cannot be read is its own refusal, never "no such run". `at` is when it started;
// `running` while it is still going; `failed` when it ended failed (`outcomeOf`), and `cause` why, for the newest alone: the job
// keeps the reason of its last run only.
/** @param {any} connection @param {{session:string,routine:string}} run @returns {Promise<{state:'found',routine:import('../engine.mjs').Routine,run:{at:string|null,running:boolean,failed:boolean,cause:import('../run-cause.mjs').ModelCause|null}}|{state:'missing'|'refused'|'unreachable'|'failed'}>} */
export async function readRoutineRun(connection,{session,routine}) {
 if(!ownProfile.test(connection.profile)||runSession(session)!==session||typeof routine!=='string'||!routineId.test(routine)) return {state:'failed'};
 const listed=await readRoutines(connection);
 if(listed.state!=='found') return {state:listed.state};
 const job=listed.routines.find(each=>each.id===routine);
 if(!job) return {state:'missing'};
 try {
  const read=await manage(connection,runsPath(connection,job,100),{timeout:requestTime});
  if(!read.response.ok) return {state:refusalOf(read.response)};
  const runs=Array.isArray(read.result?.runs)?read.result.runs:[];
  const at=runs.findIndex(run=>typeof run?.id==='string'&&run.id===session);
  if(at<0) return {state:'missing'};
  const run=runs[at]; const newest=at===runs.findIndex(isRun); const outcome=outcomeOf(run,job,newest);
  const started=Number(run.started_at);
  return {state:'found',routine:job,run:{at:Number.isFinite(started)&&started>0?new Date(started*1000).toISOString():job.lastRunAt,running:outcome==='running',failed:outcome==='failed',cause:newest&&outcome==='failed'?job.lastCause:null}};
 } catch { return {state:'unreachable'}; }
}
