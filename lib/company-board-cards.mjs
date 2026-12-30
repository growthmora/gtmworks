import { companyEngine, seenAgents } from './engine/handle.mjs';
import { serviceDb } from './company-engine.mjs';
import { reachedWithoutAgent, readCompanyBoard } from './company-board.mjs';
import { isTaskId } from './task-id.mjs';
import { readBusinessLinesOn } from './business-lines.mjs';
import { slugShape } from './business-lines-skill.mjs';
import { boardSlugOf } from './board-slug.mjs';
import { isUuid } from './uuid.mjs';
import { knownEffort } from './engine-effort.mjs';
import { compareNames } from './arabic-search.mjs';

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
// worked by nobody, until a person gives it an Agent or the Engine's dispatcher picks one. A Task is given to an Agent
// only (ADR 0050 item 5): there is no Member Assignee and no "Assign to me".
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
// The Engine's own default for a Task's goal (session_rules/automation.py DEFAULT_MAX_TURNS): its loop never reads `goals.max_turns`.
const goalDefaultTurns=250;
const workspaceKinds=new Set(['scratch','worktree','dir']);

/**
 * The Agent a Task is given to as the browser names it, `agent:<id>`, or null for nobody; undefined for anything else.
 * @param {unknown} value @returns {string|null|undefined}
 */
export function assigneeOf(value) {
 if(value===''||value===null||value===undefined) return null;
 const found=typeof value==='string'?/^agent:(.+)$/.exec(value):null;
 return found&&isUuid(found[1])?found[1]:undefined;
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

/** The parent Tasks: the one Hermes's form offers, or as many as the caller takes, each once; undefined for anything else or
 * more. @param {unknown} value @param {number} most */
function parentsOf(value,most) {
 if(value===''||value===null||value===undefined) return [];
 const list=[...new Set(Array.isArray(value)?value:[value])];
 return list.length<=most&&list.every(id=>isTaskId(id))?list:undefined;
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

/** The model this Task alone runs on, with its provider, and its thinking level (#4908; Hermes's own form has both): null for
 * its Agent's own; undefined for anything else. @param {unknown} model @param {unknown} provider @param {unknown} effort */
function modelOf(model,provider,effort) {
 const name=(/** @type {unknown} */ value,/** @type {number} */ limit)=>value===''||value===null||value===undefined?null:typeof value==='string'&&value.trim()&&value.trim().length<=limit&&!/[\u0000-\u001f]/.test(value)?value.trim():undefined;
 const chosen=name(model,200); const by=name(provider,100); const level=effort===''||effort===null||effort===undefined?null:knownEffort(effort)??undefined;
 return chosen===undefined||by===undefined||by&&!chosen||level===undefined?undefined:{model:chosen,provider:by,effort:level};
}

/** Whether the form was opened from Triage, whose Agent is the specifier. @param {unknown} value */
function triageOf(value) {
 if(value===true) return true;
 if(value===false||value===''||value===null||value===undefined) return false;
 return undefined;
}

/** The profile an Agent the reader sees runs on, or null when they see no such Agent.
 * @param {Awaited<ReturnType<typeof seenAgents>>} seen @param {string} agent */
export const agentProfile=(seen,agent)=>seen?.find(row=>row.agent===agent&&typeof row.profile==='string')?.profile??null;

/** The Task as the reader `me` may reach it on the board: the Engine, the Agents they see and the Task, or why not. A
 * Task of an Agent hidden from the reader is not theirs to reach (missing), as an archived one is on no board, and nor is
 * a Task with no Agent the board would not show them (reachedWithoutAgent, #912).
 * @param {any} db @param {string} company @param {string} card @param {string} me @param {string} [board] */
async function reachCard(db,company,card,me,board='default') {
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db,board}),seenAgents(db,company)]);
 if(!engine) return {state:/** @type {const} */('noEngine')};
 if(!seen) return {state:/** @type {const} */('failed')};
 const read=await engine.board.read();
 if(read.state!=='found') return {state:read.state==='failed'?/** @type {const} */('failed'):/** @type {const} */('unreachable')};
 const now=read.cards.find(found=>found.id===card);
 const seenProfiles=new Set(seen.map(row=>row.profile));
 if(!now||now.assignee&&engine.profiles.includes(now.assignee)&&!seenProfiles.has(now.assignee)) return {state:/** @type {const} */('missing')};
 if(!now.assignee) {
  const loose=await reachedWithoutAgent(db,engine,{company,me,cards:[now],seen,board});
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
 * @param {{company:string,person:string,key:unknown,title:unknown,description?:unknown,assignee:unknown,priority?:unknown,skills?:unknown,workspaceKind?:unknown,workspacePath?:unknown,parents?:unknown,triage?:unknown,goalMode?:unknown,goalMaxTurns?:unknown,model?:unknown,provider?:unknown,effort?:unknown,board?:string,line?:unknown,via?:string|null}} card
 * @param {{store?:any,mostParents?:number}} [server] the server's own database client, which alone writes the Activity log row (default: the server role's);
 * `mostParents`: a branch of a whiteboard makes a Task that waits for several (#5149)
 * `waits` on a Task made: the Engine said nothing would start it, and the tick asked for after it did not either (#4908).
 * @returns {Promise<{state:'made',id:string,waits?:true}|{state:'alreadyMade',id:string}|{state:'invalid'|'assigneeInvalid'|'lineInvalid'|'parentInvalid'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function makeCompanyCard(db,{company,person,key,title,description='',assignee,priority=0,skills=[],workspaceKind='scratch',workspacePath=null,parents=[],triage=false,goalMode=false,goalMaxTurns=null,model=null,provider=null,effort=null,line,board='default',via=null},{store=serviceDb(),mostParents=1}={}) {
 const who=assigneeOf(assignee); const slug=lineOf(line);
 const name=typeof title==='string'?title.trim():''; const body=typeof description==='string'?description:'';
 const weight=priorityOf(priority); const wanted=skillsOf(skills); const workspace=workspaceOf(workspaceKind,workspacePath);
 const waitsFor=parentsOf(parents,mostParents); const onTriage=triageOf(triage); const target=goalOf(goalMode,goalMaxTurns); const runs=modelOf(model,provider,effort);
 if(!isUuid(company)||!isUuid(key)||!name||name.length>titleLimit||body.length>descriptionLimit||who===undefined||slug===undefined||weight===undefined||!wanted||!workspace||!waitsFor||onTriage===undefined||!target||!runs) return {state:'invalid'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db,board}),seenAgents(db,company)]);
 if(!engine) return {state:'noEngine'};
 if(!seen) return {state:'failed'};
 if(slug!==null) {
  if(!slugShape.test(slug)) return {state:'lineInvalid'};
  const lines=await readBusinessLinesOn(engine,company);
  if(!lines.lines) return {state:lines.state==='failed'?'failed':'unreachable'};
  if(!lines.lines.some(held=>held.slug===slug)) return {state:'lineInvalid'};
 }
 const profile=who?agentProfile(seen,who):null;
 if(who&&!profile) return {state:'assigneeInvalid'};
 // A parent the maker may not see is no parent: a hidden Agent's Task never enters through this field (ADR 0031).
 if(waitsFor.length) {
  const read=await readCompanyBoard(db,{company,me:person,board});
  if(read.state!=='found') return {state:read.state==='failed'?'failed':'unreachable'};
  const known=new Set(read.cards.map(card=>card.id));
  if(!waitsFor.every(id=>known.has(id))) return {state:'parentInvalid'};
 }
 const made=await engine.board.make({title:name,body,assignee:profile,key,tenant:slug,priority:weight,skills:wanted,
  workspaceKind:workspace.kind,workspacePath:workspace.path,parents:waitsFor,triage:onTriage,goalMode:target.mode,goalMaxTurns:target.maxTurns,...runs});
 if(made.state==='invalid') return {state:'invalid'};
 if(made.state!=='made') return {state:made.state==='failed'?'failed':'unreachable'};
 const {card}=made; const id=card.id;
 // Goal mode's blank turn limit is the Engine's own default (session_rules/automation.py), so a stored null
 // and a stored 250 behave the same; compare what the Task would run with, not the two spellings of it.
 const turns=value=>value??goalDefaultTurns;
 // A Task the key had already made comes back as the Engine holds it: one that is not what this request sends is not
 // the Task typed now, and none of its fields is written. Space around a title or a description is no change, nor is a
 // workspace path the Engine filled from the board's own workdir. The parent set is no field of the Engine's POST answer,
 // so the stored Task is read for it; a read that fails leaves the comparison as the fields allow. A Task sent with no line
 // takes its parent's from the Engine (create_task), which is no change of the person's.
 const sameFields=card.title.trim()===name&&card.body.trim()===body.trim()&&card.assignee===profile&&(card.tenant===slug||slug===null&&waitsFor.length>0)&&card.priority===weight
  &&(card.status==='triage')===onTriage&&String(card.skills??[])===String(wanted)&&card.workspaceKind===workspace.kind&&(workspace.path===null||card.workspacePath===workspace.path)
  &&card.modelOverride===runs.model&&(runs.provider===null||card.providerOverride===runs.provider)&&card.effort===runs.effort
  &&card.goalMode===target.mode&&turns(card.goalMaxTurns)===turns(target.maxTurns);
 let sameParents=true;
 if(sameFields) {
  const detail=await engine.board.task(id).catch(()=>null);
  if(detail?.state==='found') sameParents=detail.card.waitsFor.map(link=>link.id).sort().join()===[...waitsFor].sort().join();
 }
 // A whiteboard's node has one key for a press and for an Agent (#5425): a Task an Agent had made with it stays that Agent's, in the row and the log.
 if(card.createdBy&&engine.profiles.includes(card.createdBy)) return {state:sameFields&&sameParents?'made':'alreadyMade',id};
 // gtmworks's row holds only who made the Task (ADR 0033), and the Activity log keeps its row under their name. A changed
 // retry writes no field of the Task: only who made it and its log row are kept, when the first request ended before them.
 const kept=await db.from('kanban_cards').insert({company_id:company,board,task_id:id,made_by:person});
 if(kept.error&&kept.error.code!=='23505') return {state:'notKept'};
 // A key two people share (a whiteboard's node, #5149) can come back with a Task the other one's request had made: it stays theirs, in
 // the row and in the log, and this person is not held up by it.
 const maker=kept.error?(await db.from('kanban_cards').select('made_by').eq('company_id',company).eq('board',board).eq('task_id',id).maybeSingle()).data?.made_by??person:person;
 if(!await logMade(store,{company,maker,board,task:id,title:card.title,column:card.status,agent:logAgentOf(card.assignee),via})&&maker===person) return {state:'notKept'};
 if(!sameFields||!sameParents) return {state:'alreadyMade',id};
 // A Task the Engine made ready with an Agent starts at once, not at the dispatcher's next minute. One in triage or
 // behind an open parent is not startable, and no tick is asked for it.
 if(profile&&card.status==='ready') await engine.board.dispatch();
 // The Engine warns that nothing runs its board's Tasks: the tick just asked for may have started this one all the same, so
 // it waits only when it is still ready now.
 if(!made.unstarted) return {state:'made',id};
 const now=await engine.board.task(id).catch(()=>null);
 return {state:'made',id,...now?.state==='found'&&now.card.status!=='ready'?{}:{waits:/** @type {const} */(true)}};

 /** The Agent id of a profile the reader sees, so the Activity row is hidden from a reader the Agent is hidden from.
  * @param {string|null} profile */
 function logAgentOf(profile) {
  return profile?seen.find(row=>row.profile===profile)?.agent??null:null;
 }
}

/** The Activity log row of a Task made, under the maker's name (log_kanban_card_made): one row a Task, however often the
 * request is retried. Written with the server's own role from what the Engine answered (the title, the status it gave and
 * the Agent's profile) and the signed-in person the route has checked, never from anything the browser could word: the
 * function is granted to the server alone, so no session can log a creation it did not make. A refused row makes the
 * request a failure the person can retry with the same key, which completes it, so a Task never stands without its line.
 * @param {any} store the server's own database client
 * @param {{company:string,maker:string,board:string,task:string,title:string,column:string,agent:string|null,via?:string|null}} made
 * `via` is the Outside assistant's name when one made the Task (#2138): the same row carries it. */
async function logMade(store,{company,maker,board,task,title,column,agent,via=null}) {
 try {
  if(!store) { console.error('Kanban Task made not logged: no server database'); return false; }
  const {error}=await store.rpc('log_kanban_card_made',{c:company,maker,task,title,placed:column,agent,board,...via?{assistant:via}:{}});
  if(error) console.error('Kanban Task made not logged',error.code||'');
  return !error;
 } catch { console.error('Kanban Task made not logged'); return false; }
}

/**
 * Gives a Task on the board to an Agent or to nobody. A Task of an Agent hidden from the reader is not theirs to reach
 * (missing), and one an Agent is working now keeps its Agent (busy).
 * @param {any} db the reader's own session @param {{company:string,me:string,card:unknown,assignee:unknown,board?:string}} change
 * @returns {Promise<{state:'assigned'}|{state:'invalid'|'assigneeInvalid'|'missing'|'busy'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function assignCompanyCard(db,{company,me,card,assignee,board='default'}) {
 const who=assigneeOf(assignee);
 if(!isUuid(company)||!isTaskId(card)||who===undefined) return {state:'invalid'};
 const reached=await reachCard(db,company,card,me,board);
 if(reached.state!=='found') return {state:reached.state};
 const {engine,seen}=reached;
 const profile=who?agentProfile(seen,who):null;
 if(who&&!profile) return {state:'assigneeInvalid'};
 const assigned=await engine.board.assign({id:card,assignee:profile});
 if(assigned.state!=='assigned') return {state:assigned.state==='refused'?'unreachable':assigned.state};
 if(profile) await engine.board.dispatch();
 return {state:'assigned'};
}

/**
 * Whom a Task on the board may be given to, as the reader sees them: the Agents they see. Null when the database does
 * not answer.
 * @param {any} db the reader's own session @param {{company:string}} target
 * @returns {Promise<{agents:{id:string,name:string}[]}|null>}
 */
export async function cardChoices(db,{company}) {
 if(!isUuid(company)) return null;
 const seen=await seenAgents(db,company);
 if(!seen) return null;
 const agents=[...new Map(seen.map(row=>[row.agent,{id:row.agent,name:String(row.name??''),main:row.main===true}])).values()]
  .sort((a,b)=>Number(b.main)-Number(a.main)||compareNames(a.name,b.name)).map(({id,name})=>({id,name}));
 return {agents};
}

/**
 * "Start ready tasks" (#2156): asks the Company's Engine for one dispatcher tick now (POST /dispatch, as the Engine's own page
 * does with its Nudge button), so the Tasks waiting for it start without waiting for its next minute. The tick is the board
 * the Member chose (#2162, #3103), sent as the Engine's `?board=`, so only that board's Tasks can start from it: a slug the
 * Engine would not read is invalid before it is asked, and a board it does not have (never made, or archived) is its 404,
 * `missing`, never the default board in its place. The route has checked the Role (Owner, Manager or Contributor) before
 * this; the Engine is the Company's own, found for a Member only. What it spawned is the Engine's to tell: nothing of it is
 * answered, and no answer names a profile, the Engine's address or key.
 * @param {any} db the signed-in person's own session @param {{company:unknown,board?:unknown}} target
 * @returns {Promise<{state:'asked'}|{state:'invalid'|'missing'|'noEngine'|'unreachable'|'failed'}>}
 */
export async function nudgeCompanyDispatcher(db,{company,board='default'}) {
 const slug=boardSlugOf(board);
 if(!isUuid(company)||!slug) return {state:'invalid'};
 const engine=await companyEngine(company,{reader:db,board:slug});
 if(!engine) return {state:'noEngine'};
 const asked=await engine.board.dispatch();
 return asked.state==='asked'||asked.state==='missing'?{state:asked.state}:{state:asked.state==='refused'?'failed':'unreachable'};
}
