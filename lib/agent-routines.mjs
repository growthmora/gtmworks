import { randomUUID } from 'node:crypto';
import { agentEngine, companyEngine, holdsLook, holdsOptions, inReadScope, isBlueprintKey, isRoutineLook, isRoutineOptions, isRoutineSchedule, isRoutineSkills, isSilentReply, seenAgents, stepsBetween } from './engine/handle.mjs';
import { runMessages, runSteps } from './plan-board-run.mjs';
import { routineAskedText } from './skill-invocation.mjs';
import { callGate } from './call-gate.mjs';
import { profilesOf, routinePaths, routineWeekPaths } from './engine-read-plans.mjs';
import { lookSources } from './look-sources.mjs';
import { offeredModels, readModelAccess } from './provider-models.mjs';
import { replyMediaKind } from './file-preview.mjs';
import { fileTagName, replyFileTags } from './media-tags.mjs';
import { inAttachments, ownReplyFile, readReplyFile } from './reply-files.mjs';
import { knownZone } from './time-zone.mjs';
import { isUuid } from './uuid.mjs';

// The Recurring tasks section (#31). A Routine is one cron job of one Agent's own Engine profile (ADR 0016, decision of
// 2026-11-16): the Engine schedules and runs it, and gtmworks keeps no copy, so every read and change goes through the
// engine contract with that Agent's profile. `db` is the signed-in person's own session: company_app_agents lists the
// Agents they see, so an Agent hidden from them has no Routines here, and the database says who may change one
// (check_routine_change: an active Owner or Manager) and logs each change (log_routine_change). The profile never leaves
// this module.
// Each action of a Routine on the profile's handle.
const calls={create:'create',change:'change',pause:'pause',resume:'resume',run:'trigger',delete:'remove',deliver:'deliver',edit:'edit',model:'edit',skills:'edit',options:'options',look:'look',blueprint:'fromBlueprint'};
const ownProfile=/^(co|ag)-[0-9a-f]{32}$/;
// An Agent's profile is its own (company_app_agents `own`): its own `ag-` profile, or the main Agent keeping the Company's.
export const ownedBy=row=>row.own===true&&ownProfile.test(row.profile);

/** @param {any} db @param {string} company */
async function shownAgents(db,company) {
 return seenAgents(db,company);
}

// What a Routine starts after (#5424), as the reader may know it: each source by its Agent's name in the Company, and one of an
// Agent hidden from them as another Agent's Routine with nothing of it told. The sources' profiles stay here.
/** @param {{name:string,profile:string}[]} agents the Agents the reader sees @param {import('./engine.mjs').Routine} routine @returns {import('./engine.mjs').Routine} */
const asShown=(agents,routine)=>routine.startsAfter?.state!=='found'?routine:{...routine,startsAfter:{...routine.startsAfter,sources:routine.startsAfter.sources.map(one=>{
 const seen=agents.find(row=>row.profile===one.profile);
 return seen?{agent:seen.name,name:one.name,state:one.state,at:one.at,goodAt:one.goodAt}:{agent:null,name:null,state:one.removed?'gone':null,at:null,goodAt:null};
})}};

// Every Agent the reader sees, main Agent first, each with its Routines as its own profile holds them, or the reason
// they could not be read (an Agent whose profile is not its own yet has none to read). States: found, invalid, failed,
// noEngine. The profiles are read a few at a time (#899, lib/call-gate.mjs).
/** @param {any} db @param {{company:string}} request */
export async function readCompanyRoutines(db,{company}) {
 if(!isUuid(company)) return {state:'invalid',agents:null};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed',agents:null};
 const engine=await companyEngine(company);
 if(!engine) return {state:'noEngine',agents:null};
 // Every Agent's Routines in one call to the Engine (#2478). A route of it that stalls is the plugin's 504 within the call's own
 // deadline (profile_reads.py SECONDS, read-batch.mjs `deadline`), and only that Agent's Routines are then read again, as an
 // ordinary call (wire.mjs requestTime), so the part's wait is the two together, never more than the call's deadline and that (#2521).
 await engine.prefetch(routinePaths(profilesOf(agents.filter(ownedBy).map(row=>row.profile))));
 const gate=callGate();
 const rows=await Promise.all(agents.map(async row=>{
  const base={agent:row.agent,name:row.name,connection:row.connection,main:row.main===true};
  if(!ownedBy(row)) return {...base,state:'failed',routines:null};
  const listed=await gate(engine.on(row.profile))?.routines.read()??{state:'failed',routines:null};
  return {...base,state:listed.state,routines:listed.routines&&listed.routines.map((/** @type {import('./engine.mjs').Routine} */ routine)=>asShown(agents,routine))};
 }));
 return {state:'found',agents:rows};
}

// What the Routines of every Agent the reader sees did since a time (#3402), for "What the agents did this week" on
// Numbers: each Agent on its own profile, with the Routines that ran since `since` (epoch seconds) and their runs, read
// from the Engine's run history and kept nowhere. An Agent hidden from the reader is not listed (company_app_agents), and
// one whose profile is not its own is left out. An Agent whose Routines, or one of whose Routines' histories, could not
// be read makes the answer `partial`, so the week says it may show less, never that it did nothing it did (#3449
// review). States: found, invalid, failed, noEngine.
/** @param {any} db @param {{company:string,since:number}} request */
export async function readCompanyRoutineWeek(db,{company,since}) {
 if(!isUuid(company)||!Number.isFinite(since)) return {state:'invalid',agents:null};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed',agents:null};
 const engine=await companyEngine(company);
 if(!engine) return {state:'noEngine',agents:null};
 const owned=agents.filter(ownedBy);
 // One call to the Engine for them all (#4510).
 return inReadScope(async()=>{
  await engine.prefetch(routineWeekPaths(owned.map(row=>row.profile),since));
  const gate=callGate();
  const rows=await Promise.all(owned.map(async row=>{
   const read=await gate(engine.on(row.profile))?.routines.week({since})??{state:'failed',routines:null};
   if(read.state!=='found') return {partial:true,older:false,lines:[]};
   return {partial:read.unread>0,older:read.older===true,lines:read.routines.length?[{agent:{id:row.agent,name:row.name},routines:read.routines}]:[]};
  }));
  return {state:'found',agents:rows.flatMap(row=>row.lines),partial:rows.some(row=>row.partial),older:rows.some(row=>row.older)};
 });
}

// One Agent's Routines for its details (#205), as the reader: an Agent they do not see, or one whose profile is not its
// own yet, is missing; otherwise its own profile's list, or why it could not be read. States as readCompanyRoutines,
// plus missing.
/** @param {any} db @param {{company:string,agent:unknown}} request */
export async function readAgentRoutines(db,{company,agent}) {
 if(!isUuid(company)||!isUuid(agent)) return {state:'invalid',routines:null};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed',routines:null};
 const target=agents.find(row=>row.agent===agent);
 if(!target||!ownedBy(target)) return {state:'missing',routines:null};
 const at=(await companyEngine(company))?.on(target.profile);
 if(!at) return {state:'noEngine',routines:null};
 const read=await at.routines.read();
 return read.state==='found'?{...read,routines:read.routines.map((/** @type {import('./engine.mjs').Routine} */ routine)=>asShown(agents,routine))}:read;
}

// One Routine's last result for its row (#1029), as the reader: any Member shown the Agent reads it, from the Engine,
// when they ask for it; nothing of it is kept. States as readAgentRoutines, the Routine itself missing included.
/** @param {any} db @param {{company:string,agent:unknown,routine:unknown}} request */
export async function readRoutineLastResult(db,{company,agent,routine}) {
 if(!isUuid(company)||!isUuid(agent)||typeof routine!=='string'||!/^[0-9a-f]{6,64}$/.test(routine)) return {state:'invalid'};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed'};
 const target=agents.find(row=>row.agent===agent);
 if(!target||!ownedBy(target)) return {state:'missing'};
 const at=(await companyEngine(company))?.on(target.profile);
 if(!at) return {state:'noEngine'};
 return at.routines.lastResult({id:routine});
}

// A Routine's earlier runs (#3996), as the reader: the Agent must be one they see (company_app_agents), the Routine one
// its own profile holds, read from the Engine's run history and kept nowhere. States as readAgentRoutines, the Routine
// itself missing included. `before` reads on: the runs that started before it (lib/engine/routines.mjs readRoutineRuns).
/** @param {any} db @param {{company:string,agent:unknown,routine:unknown,before?:number|null}} request */
export async function readRoutineRuns(db,{company,agent,routine,before=null}) {
 if(!isUuid(company)||!isUuid(agent)||typeof routine!=='string'||!/^[0-9a-f]{6,64}$/.test(routine)) return {state:'invalid',runs:null,next:null};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed',runs:null,next:null};
 const target=agents.find(row=>row.agent===agent);
 if(!target||!ownedBy(target)) return {state:'missing',runs:null,next:null};
 const at=(await companyEngine(company))?.on(target.profile);
 if(!at) return {state:'noEngine',runs:null,next:null};
 return at.routines.runs({id:routine,before});
}

// One run of one of an Agent's Routines (#1825), read when a person opens it: the run's session is held to the job it
// names, so a session that is no run of that job, or one of another Agent's, is missing. The prompt, each step and the
// words it ended with are the Engine's, read now and kept nowhere; the Conversation's own line and card draw them. A read
// that did not reach the run's first message is unread, never a run with no steps, and a prompt the run's own session
// does not hold is left unstated rather than filled from the Routine as it is now.
// States as readAgentRoutines, the run not found included.
/** @param {any} db @param {{company:string,agent:unknown,session:unknown,routine:unknown}} request */
export async function readRoutineRun(db,request) {
 const read=await runWords(db,request);
 if(read.state!=='found') return {state:read.state};
 const {profile,run}=read; const {body,paths}=replyFileTags(run.text??'',[profile]);
 // The files the run's words hand over, as a chat's reply does (ADR 0028): each by its place, never its path.
 const refused=(/** @type {string} */path)=>inAttachments(profile)(path)||!ownReplyFile(path,profile);
 const files=paths.flatMap((path,id)=>{
  if(refused(path)) return [];
  const name=fileTagName(path), kind=replyMediaKind(name);
  return [{id,key:String(id),name,...(kind==='image'?{image:/** @type {const} */(true)}:kind==='video'||kind==='audio'?{media:kind}:{})}];
 });
 const missed=paths.filter(refused).map(fileTagName);
 return {state:'found',run:{...run,text:run.text===null?null:body,...(files.length?{files}:{}),...(missed.length?{missed}:{})}};
}

/** One file a run's words hand over, by its place in them, read where it lies for whoever may open the run. `look`: whether it is
 * there and its size alone. @param {any} db @param {{company:string,agent:unknown,session:unknown,routine:unknown,file:string,look?:boolean}} request
 * @returns {ReturnType<typeof readReplyFile>} */
export async function readRoutineRunFile(db,{file,look,...request}) {
 if(!/^\d{1,2}$/.test(file)) return {state:'missing'};
 const read=await runWords(db,request);
 if(read.state!=='found') return {state:read.state==='missing'||read.state==='invalid'?'missing':'notNow'};
 const path=replyFileTags(read.run.text??'',[read.profile]).paths[Number(file)];
 if(!path||inAttachments(read.profile)(path)) return {state:'missing'};
 return readReplyFile(read.engine,path,request.company,{look});
}

/** The run as the Engine keeps it, its words whole. @param {any} db @param {{company:string,agent:unknown,session:unknown,routine:unknown}} request */
async function runWords(db,{company,agent,session,routine}) {
 if(!isUuid(company)||!isUuid(agent)||typeof session!=='string'||!/^[\w.:-]{1,200}$/.test(session)||session.includes('..')
  ||typeof routine!=='string'||!/^[0-9a-f]{6,64}$/.test(routine)) return {state:'invalid'};
 const target=await agentEngine(db,{company,agent});
 if(target.state!=='found') return {state:target.state==='profileMissing'?'missing':target.state};
 // An Agent still on the Company's shared profile has no Routines of its own, as Settings reads it (#1029).
 if(!ownedBy(target.agent)) return {state:'missing'};
 const found=await target.engine.routines.run({session,routine});
 if(found.state!=='found') return {state:found.state};
 const messages=await runMessages(target.engine,session);
 if(!messages) return {state:'unreachable'};
 const texts=runSteps(messages);
 const steps=messages.length?stepsBetween(messages,0,messages.length-1):null;
 const asked=texts.find(step=>step.kind==='asked')?.text; const prompt=asked===undefined?null:routineAskedText(asked);
 const said=texts.findLast(step=>step.kind==='said')?.text??null;
 // One that failed may have written something first: it is shown, and never as the run's result.
 const outcome=found.run.running?'running':found.run.failed?'failed':!said?'empty':isSilentReply(said)?'silent':'text';
 return {state:'found',engine:target.engine,profile:target.engine.profile,run:{agent:target.agent.agent,agentName:target.agent.name,routine:found.routine.id,routineName:found.routine.name||found.routine.prompt,routineTimezone:found.routine.timezone,outcome,...(found.run.cause?{cause:found.run.cause}:{}),prompt,
  // Only what the card draws: a Step's card, routine and sign-in line are a Conversation's, not a run page's.
  steps:{list:(steps?.list??[]).flatMap(({tool,preview,state,label,error})=>[{tool,preview,state,...(label?{label}:{}),...(error?{error}:{})}]),seconds:steps?.seconds??null},
  text:outcome==='text'||outcome==='failed'&&said&&!isSilentReply(said)?said:null}};
}

// What a Routine may be given (#1258), for the person who may change it: the models the Company's Providers offer this
// Agent's profile (the same list as the Agent's own model, lib/provider-models.mjs), the model it runs on when it is
// given none, and the Skills this Agent has. Read from the Engine when asked, kept nowhere. The route is a Manager's
// (lib/route-permissions.mjs); a reader not shown the Agent finds it missing. States: found, invalid, missing, failed,
// noEngine, or the Engine's refused / unreachable.
/** @param {any} db @param {{company:string,agent:unknown,access?:typeof readModelAccess}} request */
export async function readRoutineChoices(db,{company,agent,access=readModelAccess}) {
 if(!isUuid(company)||!isUuid(agent)) return {state:'invalid'};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed'};
 const target=agents.find(row=>row.agent===agent);
 if(!target||!ownedBy(target)) return {state:'missing'};
 const engine=await companyEngine(company);
 const at=engine?.on(target.profile);
 if(!engine||!at) return {state:'noEngine'};
 const [models,skills,offered,config,toolsets,targets,listed]=await Promise.all([at.models.read(),at.skills.read(),access(db,{company,engine}).catch(()=>null),at.config.read().catch(()=>null),
  at.toolsets.read().catch(()=>null),at.routines.targets().catch(()=>null),at.routines.read().catch(()=>null)]);
 if(models.state!=='found') return {state:models.state};
 if(skills.state!=='found') return {state:skills.state};
 // A Routine given no model runs on the profile's `cron.model` when it has one, before the Agent's own model
 // (cron/scheduler.py _load_cron_job_config, docs/engine-probes/routines.md), so that is the model the choice names.
 const cron=config?.state==='found'&&config.config?.cron&&typeof config.config.cron==='object'?config.config.cron:null;
 const cronModel=typeof cron?.model==='string'&&cron.model.trim()?cron.model.trim():null;
 const cronProvider=typeof cron?.model_provider==='string'&&cron.model_provider.trim()?cron.model_provider.trim():null;
 const inherited=cronModel?{provider:cronProvider??models.current?.provider??'',model:cronModel}:models.current;
 return {state:'found',agentModel:inherited,
  models:offeredModels(models.models,offered).map(({provider,providerName,model})=>({provider,providerName,model})),
  skills:skills.skills.filter(skill=>skill.enabled).map(({name,description})=>({name,description})),
  // How a Routine runs (#3707): the toolsets the Agent has on, the channels connected to the Engine, and the Agent's
  // Routines another may follow. One that cannot be read is null, and the form says so; the rest still opens.
  toolsets:toolsets?.state==='found'?toolsets.toolsets.filter(toolset=>toolset.enabled).map(({name,label})=>({name,label})):null,
  targets:targets?.state==='found'?targets.targets:null,
  routines:listed?.state==='found'?listed.routines.map(routine=>({id:routine.id,name:routine.name||routine.prompt.slice(0,80)})):null};
}

// What a Routine may look at before it runs (#4204), for the person who may change it: an App's kinds of record, or the
// fields of one kind a filter may use, read from the App through the Agent's own sign-in when they open the choice, kept
// nowhere. States as readRoutineChoices, with `noApp` (the Agent does not have it) and `unread` (it did not answer).
/** @param {any} db @param {{company:string,agent:unknown,source:unknown,kind?:unknown}} request */
export async function readRoutineLooks(db,{company,agent,source,kind=null}) {
 if(!isUuid(company)||!isUuid(agent)||!lookSources.some(({id})=>id===source)||(kind!==null&&!isRoutineLook({source,kind,filter:null}))) return {state:'invalid'};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed'};
 const target=agents.find(row=>row.agent===agent);
 if(!target||!ownedBy(target)) return {state:'missing'};
 const at=(await companyEngine(company))?.on(target.profile);
 if(!at) return {state:'noEngine'};
 return kind===null?at.routines.lookKinds({source:String(source)}):at.routines.lookFields({source:String(source),kind:String(kind)});
}

// The Engine's blueprints an Agent's Routine may be made from (#3707), for the person who may add one: read from the
// Agent's own profile when they open the form, kept nowhere. States as readRoutineChoices.
/** @param {any} db @param {{company:string,agent:unknown}} request */
export async function readRoutineBlueprints(db,{company,agent}) {
 if(!isUuid(company)||!isUuid(agent)) return {state:'invalid'};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed'};
 const target=agents.find(row=>row.agent===agent);
 if(!target||!ownedBy(target)) return {state:'missing'};
 const at=(await companyEngine(company))?.on(target.profile);
 if(!at) return {state:'noEngine'};
 const read=await at.routines.blueprints();
 return read.state==='found'?{state:'found',blueprints:read.blueprints}:{state:read.state};
}

// Whether a Routine as the Engine holds it carries a change of #1258's.
/** @param {import('./engine.mjs').Routine} held @param {{name?:string,prompt?:string,model?:{provider:string,model:string}|null,skills?:string[]}} change */
const holds=(held,change)=>(change.name===undefined||held.name===change.name)&&(change.prompt===undefined||held.prompt===change.prompt)
 &&(change.model===undefined||(change.model===null?held.model===null:held.model?.model===change.model.model&&held.model.provider===change.model.provider))
 &&(change.skills===undefined||sameSkills(change.skills,held.skills));
// Two lists of Skills are the same whatever their order: the order a run loads them in is not a choice gtmworks offers.
/** @param {string[]} one @param {string[]} other */
const sameSkills=(one,other)=>one.length===other.length&&one.every(skill=>other.includes(skill));
export const checkState=error=>error.message==='routineNotAllowed'?'notAllowed':error.message==='routineInvalid'?'invalid':'failed';
const logAttempts=3;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const acts={create:'routine_created',change:'routine_changed',pause:'routine_paused',resume:'routine_resumed',run:'routine_run',delete:'routine_deleted',
 edit:'routine_text_changed',model:'routine_model_changed',skills:'routine_skills_changed',options:'routine_options_changed',look:'routine_options_changed',blueprint:'routine_blueprint_used'};
// The three changes of #1258 log what changed beside the Routine (log_routine_edit): the parts of the text, the model, or
// the Skills; none for the Agent's own.
const edits=new Set(['edit','model','skills','options','look']);
// The parts of how a Routine runs (#3707), in the order its log row names the ones a change made (log_routine_edit).
const optionParts={repeat:'repeat',graceMinutes:'grace',catchUp:'catch_up',effort:'effort',toolsets:'toolsets',alsoTo:'also_to',failuresTo:'failures_to',watchUrl:'watch',after:'after'};
const modelPair=/^([a-z0-9][a-z0-9._-]{0,63})\/([^\s/][^\s]{0,199})$/;
// The switch "send the result to the team chat" (#1029) is logged as the way it was turned.
const deliverActs={on:'routine_team_chat_on',off:'routine_team_chat_off'};
// A Routine's time zone as it is saved (#779): null when none is named (the Engine reads UTC), the zone when this server
// knows it, and false for one it does not, which is refused, so no saved Routine names a zone its times cannot be worked
// out in.
/** @param {unknown} timezone @returns {string|null|false} */
export function routineZone(timezone) {
 if(timezone===undefined||timezone===null||timezone==='') return null;
 return knownZone(timezone)??false;
}

// One change to one Routine of one Agent, as the reader: the Agent must be one they see, the database checks their Role
// before the Engine is asked, and the change the Engine holds is logged once. States: done, missing (an Agent or a
// Routine the reader does not see), invalid, notAllowed, noEngine, busy (it is running already), or the Engine's
// refused / unreachable / failed. A refusal changes nothing and logs nothing.
// `deliver` turns the Routine's "send the result to the team chat" on or off (`toTeamChat`, #1029): the Engine's own
// delivery setting on the job, which gtmworks does not keep. The Engine delivers only into a Bot Chat the profile has, so
// turning it on first makes the Agent's team chat if it is missing (`openTeamChat`, the team chat's own module, which
// answers `found` once the chat is there); a chat that cannot be made changes nothing.
// `create` may ask for that delivery too (#1824): the chat is made first and the job is created already holding
// `bot-chat`, in the same create call, and the log keeps the add and the delivery on. A chat that cannot be made leaves
// the Routine made with `local`, and its answer says so by the Routine's own switch being off.
// `edit` changes its text and name (`prompt`, `name`), `model` gives it a model of the Agent's choices ("provider/model")
// or puts it back on the Agent's (null), and `skills` gives it Skills of the Agent's or puts it back on the Agent's own
// ([]) (#1258). An edit of the text may say what it was written over (`was`): when the Routine holds another by now, another
// person's, nothing is written and the answer holds it (textChanged). The Engine checks neither a model nor a Skill (docs/engine-probes/routines.md), so one the Agent cannot
// use is refused here before anything is written (modelNotOffered, skillUnknown); a change the Engine answers without is
// notKept, logged as nothing. A change to what the Routine already holds writes and logs nothing.
/** @param {any} db @param {{company:string,agent:unknown,action:unknown,routine?:unknown,name?:unknown,prompt?:unknown,was?:unknown,schedule?:unknown,timezone?:unknown,toTeamChat?:unknown,model?:unknown,skills?:unknown,options?:unknown,look?:unknown,blueprint?:unknown,values?:unknown,openTeamChat?:()=>Promise<string>,access?:typeof readModelAccess}} request */
export async function changeAgentRoutine(db,request) {
 const answer=await changed(db,request);
 if(!('routine' in answer)||answer.routine?.startsAfter?.state!=='found') return answer;
 return {...answer,routine:asShown(await shownAgents(db,request.company)??[],answer.routine)};
}
/** @param {any} db @param {Parameters<typeof changeAgentRoutine>[1]} request @returns {Promise<any>} */
async function changed(db,{company,agent,action,routine,name,prompt,was,schedule,timezone,toTeamChat,model,skills,options,look,blueprint,values,openTeamChat,access=readModelAccess}) {
 if(!isUuid(company)||!isUuid(agent)||typeof action!=='string'||!Object.hasOwn(calls,action)) return {state:'invalid'};
 if(action==='deliver'&&typeof toTeamChat!=='boolean') return {state:'invalid'};
 if(action==='create'&&toTeamChat!==undefined&&typeof toTeamChat!=='boolean') return {state:'invalid'};
 // An edit names the parts it changes, the text, the name or both, so a part another person changed meanwhile stays theirs.
 if(action==='edit'&&((prompt===undefined&&name===undefined)||(prompt!==undefined&&(typeof prompt!=='string'||prompt.length>4000))||(name!==undefined&&(typeof name!=='string'||name.length>200))||(was!==undefined&&typeof was!=='string'))) return {state:'invalid'};
 if(action==='model'&&model!==null&&(typeof model!=='string'||!modelPair.test(model))) return {state:'invalid'};
 if(action==='skills'&&!isRoutineSkills(skills)) return {state:'invalid'};
 if(action==='options'&&!isRoutineOptions(options)) return {state:'invalid'};
 // What it looks at is chosen from what gtmworks offers; anything else in it, a script or a command above all, is refused (#4204).
 if(action==='look'&&(look===undefined||!isRoutineLook(look))) return {state:'invalid'};
 const zone=routineZone(timezone);
 if(zone===false&&(action==='create'||action==='change'||action==='blueprint')) return {state:'zoneUnknown'};
 if(action==='blueprint') return fromBlueprint(db,{company,agent,blueprint,values,zone,toTeamChat,openTeamChat});
 if(action==='create'&&(typeof prompt!=='string'||!prompt.trim()||prompt.length>4000||(name!==undefined&&(typeof name!=='string'||name.length>200)))) return {state:'invalid'};
 if((action==='create'||action==='change')&&!isRoutineSchedule(schedule)) return {state:'invalid'};
 if(action!=='create'&&(typeof routine!=='string'||!/^[0-9a-f]{6,64}$/.test(routine))) return {state:'invalid'};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed'};
 const target=agents.find(row=>row.agent===agent);
 // Only an Agent whose profile is its own: one still on the Company's shared profile would reach the main Agent's jobs.
 if(!target||!ownedBy(target)) return {state:'missing'};
 const engine=await companyEngine(company);
 const at=engine?.on(target.profile);
 if(!at) return {state:'noEngine'};
 // The name the log keeps: a new Routine's own, else the one its profile holds now (read before a delete removes it).
 let title=null;
 if(action==='create') title=(typeof name==='string'&&name.trim()?name.trim():String(prompt).trim()).slice(0,200);
 else {
  const listed=await at.routines.read();
  if(listed.state!=='found') return {state:listed.state};
  const found=listed.routines.find(each=>each.id===routine);
  if(!found) return {state:'missing'};
  // Its own time is the latest one it starts at, once a day (#5424, gtmworks-plugin/after_tool.py ONE_A_DAY).
  if(action==='change'&&found.startsAfter&&!/^\d{1,2} \d{1,2} \S+ \S+ \S+$/.test(String(schedule).trim())) return {state:'startsAfterDaily'};
  title=(found.name||found.prompt).slice(0,200);
  if(edits.has(action)) {
   // The Role first, so a Member who may not change it learns nothing of what the Agent may use. The title here is the
   // one the Engine holds, which a wider secret list must not lock out of a rename or an edit (#2020).
   const allowed=await db.rpc('check_routine_change',{c:company,agent,act:acts[action],routine:title,schedule:null,stored:true});
   if(allowed.error) return {state:checkState(allowed.error)};
   const wanted=await editOf(db,{company,engine,at,action,found,routines:listed.routines,name,prompt,was,model,skills,options,look,access});
   if(wanted.state!=='change') return wanted;
   return applyEdit(db,{company,agent,act:acts[action],at,routine:found,wanted,checked:title});
  }
 }
 // The database checks the Role and everything the log row will hold before the Engine is changed, so after a change
 // only an outage can keep the row from being written. A title the Engine already holds is allowed (`stored`): a wider
 // secret list must not lock a Routine out of its own pause, delete or rename (#2020).
 const row={c:company,agent,act:action==='deliver'?deliverActs[toTeamChat?'on':'off']:acts[action],routine:title,schedule:action==='create'||action==='change'?String(schedule):null,
  stored:action!=='create'};
 const {error}=await db.rpc('check_routine_change',row);
 if(error) return {state:error.message==='routineNotAllowed'?'notAllowed':error.message==='routineInvalid'?'invalid':'failed'};
 // An add that asks for the team chat (#1824): the chat is made first, so the one create call already delivers into it.
 // A chat that cannot be made is no failure of the add: the Routine is made with its result kept on the task.
 let toChat=false;
 if(action==='create'&&toTeamChat===true) {
  const chat=await (openTeamChat?.()??Promise.resolve('failed')).catch(()=>'unreachable');
  toChat=chat==='found';
 }
 const sent=toChat?{...row,act:deliverActs.on,schedule:null}:null;
 if(sent) {
  const checked=await db.rpc('check_routine_change',sent);
  if(checked.error) return {state:checkState(checked.error)};
 }
 const call=/** @type {(change:any)=>Promise<any>} */(at.routines[/** @type {keyof typeof at.routines} */(calls[/** @type {keyof typeof calls} */(action)])]);
 const apply=async()=>{
  if(action==='create') return call({name:title,prompt:String(prompt),schedule:String(schedule),timezone:zone,toTeamChat:toChat});
  if(action==='change') return call({id:routine,schedule:String(schedule),timezone:zone});
  if(action!=='deliver') return call({id:routine});
  if(toTeamChat) {
   const chat=await (openTeamChat?.()??Promise.resolve('failed')).catch(()=>'unreachable');
   if(chat!=='found') return {state:chat==='unreachable'?'unreachable':'failed'};
  }
  return call({id:routine,toTeamChat});
 };
 const answer=await apply();
 if(answer.state!=='done'&&answer.state!=='deleted') return {state:answer.state==='notAllowed'?'notAllowed':answer.state};
 // The Engine holds the change, so it is answered as done whatever the log does: answering it as failed would invite a
 // second create. A row the database could not write is said in the server log and in the answer (`logged: false`).
 // A failed write is tried again; one that still fails is said in the server log and in the answer.
 // The change's own key makes a write tried again after a lost answer one row, never two (log_routine_change).
 // The delivery is logged only for the job the Engine answered with: one that does not hold `bot-chat` is a create it
 // kept without the delivery asked, and its add is logged alone.
 const held=answer.state==='done'?answer.routine:null;
 const rows=sent&&held?.toTeamChat===true?[row,sent]:[row];
 // The Engine's own id of the Routine (#3384), so its line opens that Routine and no same-named one: the answer's job
 // for a create or a change, and the id the change named for a delete, which answers without it.
 const routineId=held?.id??(typeof routine==='string'?routine:null);
 let logged=true;
 for(const each of rows) logged=await logChange(db,{company,agent,row:each,routineId})&&logged;
 return {state:'done',routine:held,logged,...('zoneUnset' in answer&&answer.zoneUnset?{zoneUnset:true}:{})};
}

// One row of the Company log for a change the Engine holds, tried again after a failed write with the key of that one
// change; a row still unwritten is said in the server log.
/** @param {any} db @param {{company:string,agent:string,row:{act:string},routineId:string|null}} change */
export async function logChange(db,{company,agent,row,routineId}) {
 const entry={...row,change:randomUUID(),routine_id:routineId};
 let logged=await db.rpc('log_routine_change',entry);
 for(let attempt=1;logged.error&&attempt<logAttempts;attempt++) { await pause(attempt*250); logged=await db.rpc('log_routine_change',entry); }
 if(logged.error) { console.error('Routine change not logged:',company,agent,row.act,logged.error.message||'unknown error'); return false; }
 return true;
}

// What one of #1258's changes asks the Engine for, checked against what the Agent may use, and the words its log row
// keeps: `same` when the Routine holds it already.
/** @param {any} db @param {{company:string,engine:any,at:any,action:string,found:import('./engine.mjs').Routine,routines:import('./engine.mjs').Routine[],name:unknown,prompt:unknown,was:unknown,model:unknown,skills:unknown,options:unknown,look:unknown,access:typeof readModelAccess}} request */
async function editOf(db,{company,engine,at,action,found,routines,name,prompt,was,model,skills,options,look,access}) {
 if(action==='look') return holdsLook(found.look??null,look)?{state:'done',routine:found,logged:true}:{state:'change',change:{look},value:'only_new'};
 if(action==='options') return optionsOf(at,found,routines,/** @type {Partial<import('./engine.mjs').RoutineOptions>} */(options));
 if(action==='edit') {
  const nextName=typeof name==='string'?name.trim():found.name; const nextPrompt=typeof prompt==='string'?prompt.trim():found.prompt;
  // Whether a Routine may run with no text is the Engine's to say: one its Skills or a script drive may (cron.py
  // _validate_dashboard_cron_effective_job refuses only a job left with nothing to run, answered `refused`).
  const parts=[...(nextName!==found.name?['name']:[]),...(nextPrompt!==found.prompt?['text']:[])];
  if(!parts.length) return {state:'done',routine:found,logged:true};
  if(was!==undefined&&parts.includes('text')&&found.prompt!==was) return {state:'textChanged',routine:found};
  return {state:'change',change:{...(parts.includes('name')?{name:nextName}:{}),...(parts.includes('text')?{prompt:nextPrompt}:{})},
   title:(nextName||nextPrompt).slice(0,200),value:parts.join(' ')};
 }
 if(action==='model') {
  const matched=typeof model==='string'?modelPair.exec(model):null;
  const pair=matched?{provider:matched[1],model:matched[2]}:null;
  const same=pair?found.model?.model===pair.model&&found.model.provider===pair.provider:found.model===null;
  if(same) return {state:'done',routine:found,logged:true};
  if(pair) {
   const [listed,offered]=await Promise.all([at.models.read(),access(db,{company,engine}).catch(()=>null)]);
   if(listed.state!=='found') return {state:listed.state};
   if(!offeredModels(listed.models,offered).some(choice=>choice.provider===pair.provider&&choice.model===pair.model)) return {state:'modelNotOffered'};
  }
  return {state:'change',change:{model:pair},value:pair?`${pair.provider}/${pair.model}`:null};
 }
 const wanted=/** @type {string[]} */(skills);
 if(sameSkills(wanted,found.skills)) return {state:'done',routine:found,logged:true};
 if(wanted.length) {
  const listed=await at.skills.read();
  if(listed.state!=='found') return {state:listed.state};
  const has=new Set(listed.skills.filter(skill=>skill.enabled).map(skill=>skill.name));
  if(!wanted.every(skill=>has.has(skill))) return {state:'skillUnknown'};
 }
 return {state:'change',change:{skills:wanted},value:wanted.length?wanted.join(', ').slice(0,1000):null};
}

// One of #1258's changes: the database checks the Role and the row before the Engine is asked, the Engine's job is
// changed and read back, and the change it holds is one row of the Company log naming who, the Routine and what changed.
// The Role was checked with the Routine's name before anything was read (`checked`); a new name is checked again, as
// the log row will hold it.
/** @param {any} db @param {{company:string,agent:string,act:string,at:any,routine:import('./engine.mjs').Routine,wanted:{change:object,value:string|null,title?:string},checked:string}} request */
async function applyEdit(db,{company,agent,act,at,routine,wanted,checked}) {
 const kept=String(routine.name||routine.prompt).slice(0,200);
 const title=(wanted.title??kept).slice(0,200);
 // A title the Engine already holds is allowed (`stored`); one written new here is checked as new. The pre-check was the
 // old title, so only a change of it is checked again.
 const stored=title===kept;
 if(title!==checked) {
  const {error}=await db.rpc('check_routine_change',{c:company,agent,act,routine:title,schedule:null});
  if(error) return {state:checkState(error)};
 }
 const options=act==='routine_options_changed';
 const look='look' in wanted.change;
 let answer=look?await at.routines.look({id:routine.id,.../** @type {{look:any}} */(wanted.change)}):options?await at.routines.options({id:routine.id,options:wanted.change}):await at.routines.edit({id:routine.id,...wanted.change});
 // An answer lost on its way back leaves it unknown whether the Engine changed the job: its list is read again, and a
 // job that holds the change is answered done and logged, as the create path does (a retry then finds nothing to change).
 if(answer.state==='unreachable'&&!look) {
  const listed=await at.routines.read();
  const held=listed.state==='found'?listed.routines.find(each=>each.id===routine.id):null;
  if(held&&(options?holdsOptions(held.options,wanted.change):holds(held,wanted.change))) answer={state:'done',routine:held};
 }
 if(answer.state==='notKept') return {state:'notKept',routine:answer.routine};
 if(answer.state!=='done') return {state:answer.state==='notAllowed'?'notAllowed':answer.state};
 const entry={c:company,agent,act,routine:title,value:wanted.value,change:randomUUID(),stored,routine_id:routine.id};
 let logged=await db.rpc('log_routine_edit',entry);
 for(let attempt=1;logged.error&&attempt<logAttempts;attempt++) { await pause(attempt*250); logged=await db.rpc('log_routine_edit',entry); }
 if(logged.error) console.error('Routine change not logged:',company,agent,act,logged.error.message||'unknown error');
 return {state:'done',routine:answer.routine,logged:!logged.error};
}

// What a change of how a Routine runs asks the Engine for (#3707), checked against what the Agent has: the toolsets it has
// on, the channels connected to the Engine that have a home chat, and its own other Routines to follow. A channel the
// Routine already sends to stays allowed, so a target set in the Engine itself is never refused for being kept. Only the
// parts that differ from what it holds are sent, and the log row names them; none differing writes nothing.
/** @param {any} at @param {import('./engine.mjs').Routine} found @param {import('./engine.mjs').Routine[]} routines @param {Partial<import('./engine.mjs').RoutineOptions>} options */
async function optionsOf(at,found,routines,options) {
 const change=Object.fromEntries(Object.entries(options).filter(([key,value])=>!holdsOptions(found.options,{[key]:value})));
 const parts=Object.keys(optionParts).filter(key=>Object.hasOwn(change,key));
 if(!parts.length) return {state:'done',routine:found,logged:true};
 // A page is watched before the look for something new is made, so one that did not change would stop it (#4204).
 if(change.watchUrl&&found.look) return {state:'watchesPage'};
 if(change.watchUrl&&found.startsAfter) return {state:'startsAfter'};
 if(change.after&&!change.after.every(id=>id!==found.id&&routines.some(each=>each.id===id))) return {state:'invalid'};
 if(change.toolsets?.length) {
  const listed=await at.toolsets.read();
  if(listed.state!=='found') return {state:listed.state};
  const has=new Set(listed.toolsets.filter(toolset=>toolset.enabled).map(toolset=>toolset.name));
  if(!change.toolsets.every(name=>has.has(name))) return {state:'toolsetUnknown'};
 }
 const newTargets=[...(change.alsoTo??[]).filter(id=>!found.options.alsoTo.includes(id)),
  ...(typeof change.failuresTo==='string'&&!['local','bot-chat'].includes(change.failuresTo)&&change.failuresTo!==found.options.failuresTo?[change.failuresTo]:[])];
 if(newTargets.length) {
  const listed=await at.routines.targets();
  if(listed.state!=='found') return {state:listed.state};
  const ready=new Set(listed.targets.filter(target=>target.ready).map(target=>target.id));
  if(!newTargets.every(id=>ready.has(id))) return {state:'targetUnknown'};
 }
 return {state:'change',change,value:parts.map(key=>optionParts[/** @type {keyof typeof optionParts} */(key)]).join(' ')};
}

// A Routine made from one of the Engine's blueprints (#3707), as the reader. The database checks their Role before the
// Engine is read (with the blueprint's key, which is the Engine's own word), then the blueprint is found in the Agent's
// own catalog and checked again with its title, which the log row keeps. Its result goes to the Agent's team chat when
// asked (`toTeamChat`), the chat made first as an add's is, or stays on the task; the blueprint's other slots are the
// person's. The Routine the Engine made is one row of the Company log, with the delivery on beside it when it holds it.
// States as changeAgentRoutine, with `refused` carrying the Engine's words for a slot it refused (`reason`).
/** @param {any} db @param {{company:string,agent:string,blueprint:unknown,values:unknown,zone:string|null,toTeamChat:unknown,openTeamChat?:()=>Promise<string>}} request */
async function fromBlueprint(db,{company,agent,blueprint,values,zone,toTeamChat,openTeamChat}) {
 if(!isBlueprintKey(blueprint)||!values||typeof values!=='object'||Array.isArray(values)
  ||(toTeamChat!==undefined&&typeof toTeamChat!=='boolean')) return {state:'invalid'};
 const agents=await shownAgents(db,company);
 if(!agents) return {state:'failed'};
 const target=agents.find(row=>row.agent===agent);
 if(!target||!ownedBy(target)) return {state:'missing'};
 const first=await db.rpc('check_routine_change',{c:company,agent,act:acts.blueprint,routine:blueprint,schedule:null});
 if(first.error) return {state:checkState(first.error)};
 const at=(await companyEngine(company))?.on(target.profile);
 if(!at) return {state:'noEngine'};
 const catalog=await at.routines.blueprints();
 if(catalog.state!=='found') return {state:catalog.state};
 const found=catalog.blueprints.find(each=>each.key===blueprint);
 if(!found) return {state:'missing'};
 const title=found.title.slice(0,200);
 const row={c:company,agent,act:acts.blueprint,routine:title,schedule:null};
 const checked=await db.rpc('check_routine_change',row);
 if(checked.error) return {state:checkState(checked.error)};
 const filled=/** @type {Record<string,string>} */({...values});
 const delivers=found.fields.some(field=>field.name==='deliver');
 let toChat=false;
 if(delivers) {
  if(toTeamChat===true) toChat=(await (openTeamChat?.()??Promise.resolve('failed')).catch(()=>'unreachable'))==='found';
  filled.deliver=toChat?'bot-chat':'local';
 }
 const sent=toChat?{c:company,agent,act:deliverActs.on,routine:title,schedule:null,stored:true}:null;
 if(sent) { const ok=await db.rpc('check_routine_change',sent); if(ok.error) return {state:checkState(ok.error)}; }
 const answer=await at.routines.fromBlueprint({blueprint,values:filled,timezone:zone});
 if(answer.state!=='done') return answer.state==='refused'&&answer.reason?{state:'refused',reason:answer.reason}:{state:answer.state};
 const held=answer.routine;
 let logged=true;
 for(const each of sent&&held.toTeamChat?[row,sent]:[row]) logged=await logChange(db,{company,agent,row:each,routineId:held.id})&&logged;
 return {state:'done',routine:held,logged};
}
