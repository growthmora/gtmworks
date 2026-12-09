import { companyEngine, seenAgents } from './engine/handle.mjs';
import { reachedWithoutAgent, readCompanyBoard } from './company-board.mjs';
import { isTaskId } from './task-id.mjs';
import { readBusinessLinesOn } from './business-lines.mjs';
import { slugShape } from './business-lines-skill.mjs';
import { isUuid } from './uuid.mjs';

// A Task made from the board, with everything Hermes's own create form asks (spec #2118, #2157; kanban/dashboard
// dist/index.js InlineCreate): a title, an Agent or none, a priority, skills, a workspace and its path, a parent Task, and
// goal mode with a turn limit. In Triage the Agent named is the specifier, as Hermes's form sends it (the Engine's
// `assignee` under `triage: true`). The Task is made on the Company's Engine's own Kanban board, in the status the
// Engine gives it: `triage` from Triage, else `ready`, or `todo` behind a parent that is not done (create_task). The
// Business line is the Company's Skills' line, sent as the Engine's tenant (ADR 0038). gtmworks keeps only what is about
// people, in its row beside the Task (public.kanban_cards, ADR 0033): the person who made it, and the Activity log row
// under their name.
//
// Given to an Agent, the Task is made with that Agent's profile, so it is `ready`, and the Engine's dispatcher is asked
// for a tick at once (the Agent starts within seconds, not at the dispatcher's next minute). Given to nobody it waits,
// worked by nobody, until a person gives it an Agent or the Engine's dispatcher picks one.
//
// `db` is the signed-in person's own session: the route has checked their Role (Owner, Manager or Contributor) before
// anything here reaches the Engine, and the row's policies check it again (ADR 0004). An Agent is one the reader sees
// (company_app_agents); a parent Task is one on the board as they read it. No answer names a profile, the Engine's
// address or key.

const titleLimit=500;
const descriptionLimit=20000;
const skillLimit=64;
const workspacePathLimit=1000;
const goalTurnsLimit=1000;
const workspaceKinds=new Set(['scratch','worktree','dir']);

/** @typedef {{kind:'agent',id:string}|{kind:'member',id:string}|null} Assignee */
/**
 * An Assignee as the browser names it: `agent:<id>`, `member:<id>`, or '' for nobody; undefined for anything else.
 * @param {unknown} value @returns {Assignee|undefined}
 */
function assigneeOf(value) {
 if(value===''||value===null) return null;
 const found=typeof value==='string'?/^(agent|member):(.+)$/.exec(value):null;
 if(!found||!isUuid(found[2])) return undefined;
 return found[1]==='agent'?{kind:'agent',id:found[2]}:{kind:'member',id:found[2]};
}
/** A publishing date as a day (YYYY-MM-DD) that is on the calendar, null for none; undefined for anything else. @param {unknown} value */
function publishDateOf(value) {
 if(value===''||value===null||value===undefined) return null;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
 const day=new Date(`${value}T00:00:00Z`);
 return Number.isNaN(day.getTime())||day.toISOString().slice(0,10)!==value?undefined:value;
}

/** A Business line as New card names it (#1161): a slug, null for Whole Company; undefined for anything but a string.
 * Whether the slug is one of the Company's lines is read from the Engine. @param {unknown} value */
function lineOf(value) {
 if(value===''||value===null||value===undefined) return null;
 return typeof value==='string'?value:undefined;
}

/** A Task's priority (Hermes's form: a number, 0 by default): a whole number at least 0; undefined for anything else.
 * @param {unknown} value */
function priorityOf(value) {
 if(value===''||value===null||value===undefined) return 0;
 const number=typeof value==='string'?Number(value.trim()):value;
 return Number.isSafeInteger(number)&&number>=0?number:undefined;
}

/** The skills Hermes's form asks for, comma-separated there and a list here (kanban_db.py _normalize_task_skills): each a
 * name with no comma and no control character, made once; [] for none, undefined for anything else. @param {unknown} value */
function skillsOf(value) {
 if(value===''||value===null||value===undefined) return [];
 const names=Array.isArray(value)?value:typeof value==='string'?value.split(','):undefined;
 if(!Array.isArray(names)||names.length>skillLimit) return undefined;
 const cleaned=names.map(name=>typeof name==='string'?name.trim():null);
 if(cleaned.some(name=>!name||name.length>skillLimit||name.includes(',')||/[\u0000-\u001f]/.test(name))) return undefined;
 return [...new Set(cleaned)];
}

/** A Task's workspace (Hermes's form: Temporary, a Git worktree or a folder, with its path): the kind and its path, a
 * folder needing one; undefined for anything else. @param {unknown} kind @param {unknown} path */
function workspaceOf(kind,path) {
 const chosen=kind===''||kind===null||kind===undefined?'scratch':kind;
 if(typeof chosen!=='string'||!workspaceKinds.has(chosen)) return undefined;
 if(path!==undefined&&path!==null&&typeof path!=='string') return undefined;
 const given=typeof path==='string'?path.trim():'';
 if(given.length>workspacePathLimit||/[\u0000-\u001f]/.test(given)) return undefined;
 if(chosen==='scratch') return {kind:chosen,path:null};
 if(chosen==='dir'&&!given) return undefined;
 return {kind:chosen,path:given||null};
}

/** The one parent Task Hermes's form offers: a Task id, or none; undefined for anything else or more than one.
 * @param {unknown} value */
function parentsOf(value) {
 if(value===''||value===null||value===undefined) return [];
 const list=Array.isArray(value)?value:[value];
 return list.length<=1&&list.every(id=>isTaskId(id))?list:undefined;
}

/** Goal mode as Hermes's form sends it (a checkbox, and the turn limit only when on): false, or true with a limit or the
 * Engine's own default; undefined for anything else. @param {unknown} mode @param {unknown} turns */
function goalOf(mode,turns) {
 if(mode===''||mode===null||mode===undefined||mode===false) return {mode:false,maxTurns:null};
 if(mode!==true) return undefined;
 if(turns===''||turns===null||turns===undefined) return {mode:true,maxTurns:null};
 const number=typeof turns==='string'?Number(turns.trim()):turns;
 return Number.isSafeInteger(number)&&number>=1&&number<=goalTurnsLimit?{mode:true,maxTurns:number}:undefined;
}

/** Whether the form was opened from Triage, whose Agent is the specifier. @param {unknown} value */
function triageOf(value) {
 if(value===true) return true;
 if(value===false||value===''||value===null||value===undefined) return false;
 return undefined;
}

/** The profile an Agent the reader sees runs on, or the Member's id when they are an active Member; null when neither.
 * @param {any} db @param {string} company @param {NonNullable<Assignee>} assignee @param {Awaited<ReturnType<typeof seenAgents>>} seen */
async function assigneeFound(db,company,assignee,seen) {
 if(assignee.kind==='agent') return seen?.find(row=>row.agent===assignee.id&&typeof row.profile==='string')?.profile??null;
 const {data,error}=await db.from('members').select('person_id').eq('company_id',company).eq('person_id',assignee.id).is('removed_at',null).maybeSingle();
 if(error) throw new Error(error.message);
 return data?assignee.id:null;
}

/** One field of the row beside a Card, its Member or its publishing date: updated when the Card has a row, else made with
 * it; a Card with no row and nothing to hold gets none. @param {any} db
 * @param {{company:string,task:string,field:'assignee'|'publish_on',value:string|null}} change */
async function keepRow(db,{company,task,field,value}) {
 const {data,error}=await db.from('kanban_cards').update({[field]:value}).eq('company_id',company).eq('task_id',task).select('task_id');
 if(error) return false;
 if(data?.length||!value) return true;
 const made=await db.from('kanban_cards').insert({company_id:company,task_id:task,[field]:value});
 return !made.error||made.error.code==='23505'&&await keepRow(db,{company,task,field,value});
}

/** The Card as the reader `me` may reach it on the board: the Engine, the Agents they see and the Card, or why not. A
 * Card of an Agent hidden from the reader is not theirs to reach (missing), as an archived one is on no board, and nor is
 * a Card with no Agent the board would not show them (reachedWithoutAgent, #912).
 * @param {any} db @param {string} company @param {string} card @param {string} me */
async function reachCard(db,company,card,me) {
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db}),seenAgents(db,company)]);
 if(!engine) return {state:/** @type {const} */('noEngine')};
 if(!seen) return {state:/** @type {const} */('failed')};
 const read=await engine.board.read();
 if(read.state!=='found') return {state:read.state==='failed'?/** @type {const} */('failed'):/** @type {const} */('unreachable')};
 const now=read.cards.find(found=>found.id===card);
 const seenProfiles=new Set(seen.map(row=>row.profile));
 if(!now||now.assignee&&engine.profiles.includes(now.assignee)&&!seenProfiles.has(now.assignee)) return {state:/** @type {const} */('missing')};
 if(!now.assignee) {
  const loose=await reachedWithoutAgent(db,engine,{company,me,cards:[now],seen});
  if(!loose) return {state:/** @type {const} */('failed')};
  if(!loose.has(card)) return {state:/** @type {const} */('missing')};
 }
 return {state:/** @type {const} */('found'),engine,seen};
}

/**
 * Makes a Task from the board, with every field Hermes's create form sends. `key` is the request's own id, the Engine's
 * idempotency key as Hermes defines it: a retry with it is answered the Task already made, as the Engine holds it, and
 * the same row (#1744). A retry that sends the same Task again is `made`; one that changed what was typed (its title,
 * description, Agent, priority, skills, workspace, goal mode or line, after an answer was lost) changes nothing and is
 * `alreadyMade`, with the first Task's id, which the person changes in the Task window. gtmworks stores no Task field:
 * the row beside it is only who made it, and the Activity log keeps the row under their name.
 * @param {any} db the maker's own session
 * `line` is the Task's Business line (#1161, spec #1050): the slug of one of the Company's lines, sent as the Engine's
 * `tenant`, as the Engine takes a Task's tenant only when it is made; none for Whole Company. A slug that is not one of
 * the lines the Company's business-lines Skill holds now (a typed name, a line removed meanwhile) is refused.
 * `parents` is the one parent Task Hermes's form offers, and must be on the board as the maker reads it. `triage` is
 * the form opened from Triage: its Agent is the specifier, and the Engine makes the Task `triage`.
 * @param {{company:string,person:string,key:unknown,title:unknown,description?:unknown,assignee:unknown,publishOn?:unknown,priority?:unknown,skills?:unknown,workspaceKind?:unknown,workspacePath?:unknown,parents?:unknown,triage?:unknown,goalMode?:unknown,goalMaxTurns?:unknown,line?:unknown}} card
 * @returns {Promise<{state:'made'|'alreadyMade',id:string}|{state:'invalid'|'assigneeInvalid'|'lineInvalid'|'parentInvalid'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function makeCompanyCard(db,{company,person,key,title,description='',assignee,publishOn=null,priority=0,skills=[],workspaceKind='scratch',workspacePath=null,parents=[],triage=false,goalMode=false,goalMaxTurns=null,line}) {
 const who=assigneeOf(assignee); const slug=lineOf(line); const day=publishDateOf(publishOn);
 const name=typeof title==='string'?title.trim():''; const body=typeof description==='string'?description:'';
 const weight=priorityOf(priority); const wanted=skillsOf(skills); const workspace=workspaceOf(workspaceKind,workspacePath);
 const waitsFor=parentsOf(parents); const onTriage=triageOf(triage); const target=goalOf(goalMode,goalMaxTurns);
 if(!isUuid(company)||!isUuid(key)||!name||name.length>titleLimit||body.length>descriptionLimit||who===undefined||slug===undefined||day===undefined||weight===undefined||!wanted||!workspace||!waitsFor||onTriage===undefined||!target) return {state:'invalid'};
 // A Task is an Agent's, never a person's (spec #2118, ADR 0050 item 5): the form offers the Agents the maker sees.
 if(who?.kind==='member') return {state:'assigneeInvalid'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db}),seenAgents(db,company)]);
 if(!engine) return {state:'noEngine'};
 if(!seen) return {state:'failed'};
 if(slug!==null) {
  if(!slugShape.test(slug)) return {state:'lineInvalid'};
  const lines=await readBusinessLinesOn(engine,company);
  if(!lines.lines) return {state:lines.state==='failed'?'failed':'unreachable'};
  if(!lines.lines.some(held=>held.slug===slug)) return {state:'lineInvalid'};
 }
 const found=who?await assigneeFound(db,company,who,seen):null;
 if(who&&!found) return {state:'assigneeInvalid'};
 // A parent the maker may not see is no parent: a hidden Agent's Task never enters through this field (ADR 0031).
 if(waitsFor.length) {
  const board=await readCompanyBoard(db,{company,me:person});
  if(board.state!=='found') return {state:board.state==='failed'?'failed':'unreachable'};
  if(!board.cards.some(known=>known.id===waitsFor[0])) return {state:'parentInvalid'};
 }
 const profile=who?.kind==='agent'?found:null;
 const made=await engine.board.make({title:name,body,assignee:profile,key,tenant:slug,priority:weight,skills:wanted,
  workspaceKind:workspace.kind,workspacePath:workspace.path,parents:waitsFor,triage:onTriage,goalMode:target.mode,goalMaxTurns:target.maxTurns});
 if(made.state==='invalid') return {state:'invalid'};
 if(made.state!=='made') return {state:made.state==='failed'?'failed':'unreachable'};
 const {card}=made; const id=card.id;
 // Goal mode's blank turn limit is the Engine's own default (hermes_cli/goals.py DEFAULT_MAX_TURNS), so a stored null
 // and a stored 20 behave the same; compare what the Task would run with, not the two spellings of it.
 const turns=value=>value??20;
 // A Task the key had already made comes back as the Engine holds it: one that is not what this request sends is not
 // the Task typed now, and none of its fields is written. Space around a title or a description is no change, nor is a
 // workspace path the Engine filled from the board's own workdir. The parent set is no field of the Engine's POST answer,
 // so the stored Task is read for it; a read that fails leaves the comparison as the fields allow.
 let storedParents=null;
 if(card.title.trim()===name&&card.body.trim()===body.trim()&&card.assignee===profile&&card.tenant===slug&&card.priority===weight
  &&(card.status==='triage')===onTriage&&String(card.skills??[])===String(wanted)&&card.workspaceKind===workspace.kind&&(workspace.path===null||card.workspacePath===workspace.path)
  &&card.goalMode===target.mode&&turns(card.goalMaxTurns)===turns(target.maxTurns)) {
  const detail=await engine.board.task(id).catch(()=>null);
  if(detail?.state==='found') storedParents=detail.card.waitsFor.map(link=>link.id).sort();
 }
 if(storedParents?storedParents.join()!==[...waitsFor].sort().join():card.title.trim()!==name||card.body.trim()!==body.trim()||card.assignee!==profile||card.tenant!==slug||card.priority!==weight
  ||(card.status==='triage')!==onTriage||String(card.skills??[])!==String(wanted)||card.workspaceKind!==workspace.kind||(workspace.path!==null&&card.workspacePath!==workspace.path)
  ||card.goalMode!==target.mode||turns(card.goalMaxTurns)!==turns(target.maxTurns)) {
  // A changed retry writes no field of the Task: only who made it and its log row are kept, when the first request
  // ended before them.
  const kept=await db.from('kanban_cards').insert({company_id:company,task_id:id,made_by:person});
  if(kept.error&&kept.error.code!=='23505') return {state:'notKept'};
  if(!await logMade(db,{company,task:id,title:card.title,column:card.status,agent:logAgentOf(card.assignee)})) return {state:'notKept'};
  return {state:'alreadyMade',id};
 }
 // The row holds only who made the Task, and a publishing date until it leaves with #2155 (ADR 0033). A retry finds it
 // made, and is the same Task only when the row holds the date this request sends.
 const kept=await db.from('kanban_cards').insert({company_id:company,task_id:id,assignee:null,publish_on:day,made_by:person});
 if(kept.error) {
  if(kept.error.code!=='23505') return {state:'notKept'};
  const {data:row,error}=await db.from('kanban_cards').select('publish_on').eq('company_id',company).eq('task_id',id).maybeSingle();
  if(error||!row) return {state:'notKept'};
  if((row.publish_on??null)!==day) { await logMade(db,{company,task:id,title:card.title,column:card.status,agent:logAgentOf(card.assignee)}); return {state:'alreadyMade',id}; }
 }
 if(!await logMade(db,{company,task:id,title:card.title,column:card.status,agent:logAgentOf(card.assignee)})) return {state:'notKept'};
 // A Task the Engine made ready with an Agent starts at once, not at the dispatcher's next minute. One in triage or
 // behind an open parent is not startable, and no tick is asked for it.
 if(profile&&card.status==='ready') await engine.board.dispatch();
 return {state:'made',id};

 /** The Agent id of a profile the reader sees, so the Activity row is hidden from a reader the Agent is hidden from.
  * @param {string|null} profile */
 function logAgentOf(profile) {
  return profile?seen.find(row=>row.profile===profile)?.agent??null:null;
 }
}

/** The Activity log row of a Task made, under the maker's name (log_kanban_card_made): one row a Task, however often the
 * request is retried. A refused row makes the request a failure the person can retry with the same key, which completes
 * it, so a Task never stands without its line. @param {any} db
 * @param {{company:string,task:string,title:string,column:string,agent:string|null}} made */
async function logMade(db,{company,task,title,column,agent}) {
 try {
  const {error}=await db.rpc('log_kanban_card_made',{c:company,task,title,placed:column,agent});
  if(error) console.error('Kanban Task made not logged',error.code||'');
  return !error;
 } catch { console.error('Kanban Task made not logged'); return false; }
}

/**
 * Gives a Card on the board to an Agent, a Member or nobody. A Card of an Agent hidden from the reader is not theirs to
 * reach (missing), and one an Agent is working now keeps its Agent (busy).
 * @param {any} db the reader's own session @param {{company:string,me:string,card:unknown,assignee:unknown}} change
 * @returns {Promise<{state:'assigned'}|{state:'invalid'|'assigneeInvalid'|'missing'|'busy'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function assignCompanyCard(db,{company,me,card,assignee}) {
 const who=assigneeOf(assignee);
 if(!isUuid(company)||!isTaskId(card)||who===undefined) return {state:'invalid'};
 const reached=await reachCard(db,company,card,me);
 if(reached.state!=='found') return {state:reached.state};
 const {engine,seen}=reached;
 const found=who?await assigneeFound(db,company,who,seen):null;
 if(who&&!found) return {state:'assigneeInvalid'};
 const profile=who?.kind==='agent'?found:null; const member=who?.kind==='member'?found:null;
 const assigned=await engine.board.assign({id:card,assignee:profile});
 if(assigned.state!=='assigned') return {state:assigned.state==='refused'?'unreachable':assigned.state};
 if(!await keepRow(db,{company,task:card,field:'assignee',value:member})) return {state:'notKept'};
 if(profile) await engine.board.dispatch();
 return {state:'assigned'};
}

/**
 * Sets a Card's publishing date, a day, or clears it (#845), from the list and the calendar. The date is gtmworks's, in
 * its row beside the Card, so the Engine is only read: the Card must be on the board as the reader may see it, and an
 * archived Card is on none.
 * @param {any} db the reader's own session @param {{company:string,me:string,card:unknown,publishOn:unknown}} change
 * @returns {Promise<{state:'dated'}|{state:'invalid'|'missing'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function dateCompanyCard(db,{company,me,card,publishOn}) {
 if(!isUuid(company)||!isTaskId(card)||publishDateOf(publishOn)===undefined) return {state:'invalid'};
 const reached=await reachCard(db,company,card,me);
 if(reached.state!=='found') return {state:reached.state};
 return await keepPublishDate(db,{company,card,publishOn});
}

/**
 * The one writer of a Card's publishing date (#906): the list and the calendar (dateCompanyCard) and the Card window
 * (lib/company-card-edit.mjs) each reach the Card as the reader may, then keep its day, or clear it, here. A value that
 * is no day on the calendar is invalid, and nothing is written.
 * @param {any} db the reader's own session @param {{company:string,card:string,publishOn:unknown}} change
 * @returns {Promise<{state:'dated'|'invalid'|'notKept'}>}
 */
export async function keepPublishDate(db,{company,card,publishOn}) {
 const day=publishDateOf(publishOn);
 if(day===undefined) return {state:'invalid'};
 return await keepRow(db,{company,task:card,field:'publish_on',value:day})?{state:'dated'}:{state:'notKept'};
}

/**
 * Whom a Card on the board may be given to, as the reader sees them: the Agents they see and the active Members, with
 * the reader's own id for "Assign to me". Null when the database does not answer.
 * @param {any} db the reader's own session @param {{company:string,person:string}} target
 * @returns {Promise<{me:string,agents:{id:string,name:string}[],people:{id:string,name:string}[]}|null>}
 */
export async function cardChoices(db,{company,person}) {
 if(!isUuid(company)) return null;
 const [seen,{data:members,error}]=await Promise.all([seenAgents(db,company),
  db.from('members').select('person_id,people(name)').eq('company_id',company).is('removed_at',null)]);
 if(!seen||error) return null;
 const agents=[...new Map(seen.map(row=>[row.agent,{id:row.agent,name:String(row.name??''),main:row.main===true}])).values()]
  .sort((a,b)=>Number(b.main)-Number(a.main)||a.name.localeCompare(b.name)).map(({id,name})=>({id,name}));
 const people=(members||[]).map((/** @type {any} */ row)=>({id:String(row.person_id),name:String(row.people?.name??'')}))
  .sort((/** @type {{name:string}} */ a,/** @type {{name:string}} */ b)=>a.name.localeCompare(b.name));
 return {me:person,agents,people};
}
