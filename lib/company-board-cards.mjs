import { companyEngine, seenAgents } from './engine/handle.mjs';
import { reachedWithoutAgent } from './company-board.mjs';
import { isTaskId } from './task-id.mjs';
import { readBusinessLinesOn } from './business-lines.mjs';
import { slugShape } from './business-lines-skill.mjs';
import { isUuid } from './uuid.mjs';

// A Task made from the board and given to an Agent or to nobody (spec #831, #836; ADR 0050 item 5). The Task is a task on
// the Company's Engine's own Kanban board; gtmworks keeps only what is about people, in its row beside the Task
// (public.kanban_cards, ADR 0033): the person who made it.
//
// - Given to an Agent, the Task is made on the Engine with that Agent's profile, so it is `ready`, and the Engine's
//   dispatcher is asked for a tick at once (the Agent starts within seconds, not at the dispatcher's next minute).
// - Given to nobody, it waits, worked by nobody.
// A Task is given to an Agent only (ADR 0050 item 5): there is no Member Assignee and no "Assign to me".
//
// `db` is the signed-in person's own session: the route has checked their Role (Owner, Manager or Contributor) before
// anything here reaches the Engine, and the row's policies check it again (ADR 0004). An Agent is one the reader sees
// (company_app_agents). No answer names a profile, the Engine's address or key.

const titleLimit=500;
const descriptionLimit=20000;

/**
 * The Agent a Task is given to as the browser names it, `agent:<id>`, or null for nobody; undefined for anything else.
 * @param {unknown} value @returns {string|null|undefined}
 */
function assigneeOf(value) {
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

/** The profile an Agent the reader sees runs on, or null when they see no such Agent.
 * @param {Awaited<ReturnType<typeof seenAgents>>} seen @param {string} agent */
const agentProfile=(seen,agent)=>seen?.find(row=>row.agent===agent&&typeof row.profile==='string')?.profile??null;

/** The Task as the reader `me` may reach it on the board: the Engine, the Agents they see and the Task, or why not. A
 * Task of an Agent hidden from the reader is not theirs to reach (missing), as an archived one is on no board, and nor is
 * a Task with no Agent the board would not show them (reachedWithoutAgent, #912).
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
 * Makes a Task from the board. `key` is the request's own id, the Engine's idempotency key as Hermes defines it: a retry
 * with it is answered the Task already made, as the Engine holds it, and the same row (#1744). A retry that sends the
 * same Task again is `made`; one that changed what was typed (its title, description, Assignee or line, after an answer
 * was lost) changes nothing and is `alreadyMade`, with the first Task's id, which the person changes in the Task window.
 * @param {any} db the maker's own session
 * `line` is the Task's Business line (#1161, spec #1050): the slug of one of the Company's lines, sent as the Engine's
 * `tenant`, as the Engine takes a Task's tenant only when it is made; none for Whole Company. A slug that is not one of
 * the lines the Company's business-lines Skill holds now (a typed name, a line removed meanwhile) is refused.
 * @param {{company:string,person:string,key:unknown,title:unknown,description:unknown,assignee:unknown,line?:unknown}} card
 * @returns {Promise<{state:'made'|'alreadyMade',id:string}|{state:'invalid'|'assigneeInvalid'|'lineInvalid'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function makeCompanyCard(db,{company,person,key,title,description,assignee,line}) {
 const who=assigneeOf(assignee); const slug=lineOf(line);
 const name=typeof title==='string'?title.trim():''; const body=typeof description==='string'?description:'';
 if(!isUuid(company)||!isUuid(key)||!name||name.length>titleLimit||body.length>descriptionLimit||who===undefined||slug===undefined) return {state:'invalid'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db}),seenAgents(db,company)]);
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
 const made=await engine.board.make({title:name,body,assignee:profile,key,tenant:slug});
 if(made.state==='invalid') return {state:'invalid'};
 if(made.state!=='made') return {state:made.state==='failed'?'failed':'unreachable'};
 const {card}=made; const id=card.id;
 // A Task the key had already made comes back as the Engine holds it: one that is not what this request sends is not
 // the Task typed now, and none of its fields is written. Space around a title or a description is no change. Who made
 // it is kept, when the first request ended before its row did.
 if(card.title.trim()!==name||card.body.trim()!==body.trim()||card.assignee!==profile||card.tenant!==slug) {
  const kept=await db.from('kanban_cards').insert({company_id:company,task_id:id,made_by:person});
  return kept.error&&kept.error.code!=='23505'?{state:'notKept'}:{state:'alreadyMade',id};
 }
 const kept=await db.from('kanban_cards').insert({company_id:company,task_id:id,made_by:person});
 if(kept.error&&kept.error.code!=='23505') return {state:'notKept'};
 if(profile) await engine.board.dispatch();
 return {state:'made',id};
}

/**
 * Gives a Task on the board to an Agent or to nobody. A Task of an Agent hidden from the reader is not theirs to reach
 * (missing), and one an Agent is working now keeps its Agent (busy).
 * @param {any} db the reader's own session @param {{company:string,me:string,card:unknown,assignee:unknown}} change
 * @returns {Promise<{state:'assigned'}|{state:'invalid'|'assigneeInvalid'|'missing'|'busy'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function assignCompanyCard(db,{company,me,card,assignee}) {
 const who=assigneeOf(assignee);
 if(!isUuid(company)||!isTaskId(card)||who===undefined) return {state:'invalid'};
 const reached=await reachCard(db,company,card,me);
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
  .sort((a,b)=>Number(b.main)-Number(a.main)||a.name.localeCompare(b.name)).map(({id,name})=>({id,name}));
 return {agents};
}

/**
 * "Nudge dispatcher" (#2156): asks the Company's Engine for one dispatcher tick now (POST /dispatch, as the Engine's own page
 * does with its Nudge button), so the Tasks waiting for it start without waiting for its next minute. The route has checked
 * the Role (Owner, Manager or Contributor) before this; the Engine is the Company's own, found for a Member only. What it
 * spawned is the Engine's to tell: nothing of it is answered, and no answer names a profile, the Engine's address or key.
 * @param {any} db the signed-in person's own session @param {{company:unknown}} target
 * @returns {Promise<{state:'asked'}|{state:'invalid'|'noEngine'|'unreachable'|'failed'}>}
 */
export async function nudgeCompanyDispatcher(db,{company}) {
 if(!isUuid(company)) return {state:'invalid'};
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return {state:'noEngine'};
 const asked=await engine.board.dispatch();
 return asked.state==='asked'?{state:'asked'}:{state:asked.state==='refused'?'failed':'unreachable'};
}
