import { companyEngine, seenAgents } from './engine/handle.mjs';
import { reachedWithoutAgent } from './company-board.mjs';
import { isTaskId } from './task-id.mjs';
import { readBusinessLinesOn } from './business-lines.mjs';
import { slugShape } from './business-lines-skill.mjs';
import { isUuid } from './uuid.mjs';

// A Card made from the board and given to an Agent, a Member or nobody (spec #831, #836). The Card is a task on the
// Company's Engine's own Kanban board; gtmworks keeps only what is about people, in its row beside the Card
// (public.kanban_cards, ADR 0033): the Member who is its Assignee, its publishing date and the person who made it.
//
// - Given to an Agent, the Card is made on the Engine with that Agent's profile, so it is `ready`, and the Engine's
//   dispatcher is asked for a tick at once (the Agent starts within seconds, not at the dispatcher's next minute).
// - Given to a Member, the Card has no Agent on the Engine, so the dispatcher never starts it; the Member is in the row.
// - Given to nobody, it waits, worked by nobody.
// A Card has at most one Assignee: an Agent given it clears the Member, and a Member given it clears the Agent first, so
// it stops being offered to the dispatcher before the Member holds it.
//
// `db` is the signed-in person's own session: the route has checked their Role (Owner, Manager or Contributor) before
// anything here reaches the Engine, and the row's policies check it again (ADR 0004). An Agent is one the reader sees
// (company_app_agents), a Member an active Member of the Company. No answer names a profile, the Engine's address or key.

const titleLimit=500;
const descriptionLimit=20000;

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
 * @param {{company:string,board:string,task:string,field:'assignee'|'publish_on',value:string|null}} change */
async function keepRow(db,{company,board,task,field,value}) {
 const {data,error}=await db.from('kanban_cards').update({[field]:value}).eq('company_id',company).eq('board',board).eq('task_id',task).select('task_id');
 if(error) return false;
 if(data?.length||!value) return true;
 const made=await db.from('kanban_cards').insert({company_id:company,board,task_id:task,[field]:value});
 return !made.error||made.error.code==='23505'&&await keepRow(db,{company,board,task,field,value});
}

/** The Card as the reader `me` may reach it on the board: the Engine, the Agents they see and the Card, or why not. A
 * Card of an Agent hidden from the reader is not theirs to reach (missing), as an archived one is on no board, and nor is
 * a Card with no Agent the board would not show them (reachedWithoutAgent, #912).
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
 * Makes a Card from the board. `key` is the request's own id, the Engine's idempotency key as Hermes defines it: a retry
 * with it is answered the Card already made, as the Engine holds it, and the same row (#1744). A retry that sends the
 * same Card again is `made`; one that changed what was typed (its title, description, Assignee, publishing date or line,
 * after an answer was lost) changes nothing and is `alreadyMade`, with the first Card's id, which the person changes
 * in the Card window.
 * @param {any} db the maker's own session
 * `line` is the Card's Business line (#1161, spec #1050): the slug of one of the Company's lines, sent as the Engine's
 * `tenant`, as the Engine takes a Card's tenant only when it is made; none for Whole Company. A slug that is not one of
 * the lines the Company's business-lines Skill holds now (a typed name, a line removed meanwhile) is refused.
 * @param {{company:string,person:string,key:unknown,title:unknown,description:unknown,assignee:unknown,publishOn:unknown,line?:unknown,board?:string}} card
 * @returns {Promise<{state:'made'|'alreadyMade',id:string}|{state:'invalid'|'assigneeInvalid'|'lineInvalid'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function makeCompanyCard(db,{company,person,key,title,description,assignee,publishOn,line,board='default'}) {
 const who=assigneeOf(assignee); const day=publishDateOf(publishOn); const slug=lineOf(line);
 const name=typeof title==='string'?title.trim():''; const body=typeof description==='string'?description:'';
 if(!isUuid(company)||!isUuid(key)||!name||name.length>titleLimit||body.length>descriptionLimit||who===undefined||day===undefined||slug===undefined) return {state:'invalid'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db,board}),seenAgents(db,company)]);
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
 const profile=who?.kind==='agent'?found:null; const member=who?.kind==='member'?found:null;
 const made=await engine.board.make({title:name,body,assignee:profile,key,tenant:slug});
 if(made.state==='invalid') return {state:'invalid'};
 if(made.state!=='made') return {state:made.state==='failed'?'failed':'unreachable'};
 const {card}=made; const id=card.id;
 // A Card the key had already made comes back as the Engine holds it: one that is not what this request sends is not
 // the Card typed now, and none of its fields is written. Space around a title or a description is no change. Who made
 // it is kept, when the first request ended before its row did.
 if(card.title.trim()!==name||card.body.trim()!==body.trim()||card.assignee!==profile||card.tenant!==slug) {
  const kept=await db.from('kanban_cards').insert({company_id:company,board,task_id:id,made_by:person});
  return kept.error&&kept.error.code!=='23505'?{state:'notKept'}:{state:'alreadyMade',id};
 }
 // The row, when the Card has a Member or a publishing date, and always who made it. A retry finds the row made, and is
 // the same Card only when the row holds what this request sends.
 const kept=await db.from('kanban_cards').insert({company_id:company,board,task_id:id,assignee:member,publish_on:day,made_by:person});
 if(kept.error) {
  if(kept.error.code!=='23505') return {state:'notKept'};
  const {data:row,error}=await db.from('kanban_cards').select('assignee,publish_on').eq('company_id',company).eq('board',board).eq('task_id',id).maybeSingle();
  if(error||!row) return {state:'notKept'};
  if((row.assignee??null)!==member||(row.publish_on??null)!==day) return {state:'alreadyMade',id};
 }
 if(profile) await engine.board.dispatch();
 return {state:'made',id};
}

/**
 * Gives a Card on the board to an Agent, a Member or nobody. A Card of an Agent hidden from the reader is not theirs to
 * reach (missing), and one an Agent is working now keeps its Agent (busy).
 * @param {any} db the reader's own session @param {{company:string,me:string,card:unknown,assignee:unknown,board?:string}} change
 * @returns {Promise<{state:'assigned'}|{state:'invalid'|'assigneeInvalid'|'missing'|'busy'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function assignCompanyCard(db,{company,me,card,assignee,board='default'}) {
 const who=assigneeOf(assignee);
 if(!isUuid(company)||!isTaskId(card)||who===undefined) return {state:'invalid'};
 const reached=await reachCard(db,company,card,me,board);
 if(reached.state!=='found') return {state:reached.state};
 const {engine,seen}=reached;
 const found=who?await assigneeFound(db,company,who,seen):null;
 if(who&&!found) return {state:'assigneeInvalid'};
 const profile=who?.kind==='agent'?found:null; const member=who?.kind==='member'?found:null;
 const assigned=await engine.board.assign({id:card,assignee:profile});
 if(assigned.state!=='assigned') return {state:assigned.state==='refused'?'unreachable':assigned.state};
 if(!await keepRow(db,{company,board,task:card,field:'assignee',value:member})) return {state:'notKept'};
 if(profile) await engine.board.dispatch();
 return {state:'assigned'};
}

/**
 * Sets a Card's publishing date, a day, or clears it (#845), from the list and the calendar. The date is gtmworks's, in
 * its row beside the Card, so the Engine is only read: the Card must be on the board as the reader may see it, and an
 * archived Card is on none.
 * @param {any} db the reader's own session @param {{company:string,me:string,card:unknown,publishOn:unknown,board?:string}} change
 * @returns {Promise<{state:'dated'}|{state:'invalid'|'missing'|'noEngine'|'unreachable'|'failed'|'notKept'}>}
 */
export async function dateCompanyCard(db,{company,me,card,publishOn,board='default'}) {
 if(!isUuid(company)||!isTaskId(card)||publishDateOf(publishOn)===undefined) return {state:'invalid'};
 const reached=await reachCard(db,company,card,me,board);
 if(reached.state!=='found') return {state:reached.state};
 return await keepPublishDate(db,{company,card,publishOn,board});
}

/**
 * The one writer of a Card's publishing date (#906): the list and the calendar (dateCompanyCard) and the Card window
 * (lib/company-card-edit.mjs) each reach the Card as the reader may, then keep its day, or clear it, here. A value that
 * is no day on the calendar is invalid, and nothing is written.
 * @param {any} db the reader's own session @param {{company:string,card:string,publishOn:unknown,board?:string}} change
 * @returns {Promise<{state:'dated'|'invalid'|'notKept'}>}
 */
export async function keepPublishDate(db,{company,card,publishOn,board='default'}) {
 const day=publishDateOf(publishOn);
 if(day===undefined) return {state:'invalid'};
 return await keepRow(db,{company,board,task:card,field:'publish_on',value:day})?{state:'dated'}:{state:'notKept'};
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
