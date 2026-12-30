import { companyEngine, seenAgents } from './engine/handle.mjs';
import { commentLimit } from './card-comment-limit.mjs';
import { cardSymbol } from './board-columns.mjs';
import { reachedWithoutAgent } from './company-board.mjs';
import { isTaskId } from './task-id.mjs';
import { isUuid } from './uuid.mjs';

// A person talks to the work on a Card (spec #831, #838): a comment, an answer to its Agent's question, Stop and Continue,
// each a write to the Card's task on the Company's Engine's own Kanban board (docs/engine-probes/kanban-board.md).
//
// - A comment is the Engine's own, under the writer's name: gtmworks writes the person's name as its author, because the
//   Engine records no identity of its own. A comment starts nothing.
// - Answering a Card stopped on a question is that comment, then a move to ready and a dispatcher tick, so the person
//   presses one button and the Agent's next Run reads the answer at once.
// - Stop is the Engine's own stop for the Card's open Run (reclaim), which ends the worker and its Run and puts the Card
//   back to ready, where the dispatcher would start it again within its minute. So the Card is then parked (`scheduled`,
//   which the dispatcher never starts) until a person lets it go on: wrong work ends and does not begin again by itself.
//   A Run the dispatcher claims between the two is stopped as well (lib/engine/board.mjs holdTask, #1178).
// - Continue lets a Card stopped after two failures, or stopped by a person, go on: a move to ready, which starts the
//   Engine's count of failures again, and a dispatcher tick, so the Engine tries again now.
//
// `db` is the signed-in person's own session: the route has checked their Role (Owner, Manager or Contributor) before
// anything here reaches the Engine. A Card given to an Agent hidden from them is missing, as it is not on their board,
// and nothing is written to it; so is a Card with no Agent the board would not show them (reachedWithoutAgent,
// #912). No answer names a profile, the Engine's address or its key.

export { commentLimit };

/** @typedef {'invalid'|'tooLong'|'missing'|'noEngine'|'unreachable'|'failed'} Refused */

/**
 * The Card as the reader `me` may reach it: the Engine and its task, or why not.
 * @param {any} db @param {string} company @param {unknown} id @param {string} me @param {string} [board]
 * @returns {Promise<{engine:NonNullable<Awaited<ReturnType<typeof companyEngine>>>,task:import('./engine/board.mjs').EngineCardDetail}|{state:Refused}>}
 */
export async function reach(db,company,id,me,board='default') {
 if(!isUuid(company)||!isTaskId(id)) return {state:'invalid'};
 const [engine,seen]=await Promise.all([companyEngine(company,{reader:db,board}),seenAgents(db,company)]);
 if(!engine) return {state:'noEngine'};
 if(!seen) return {state:'failed'};
 const read=await engine.board.task(id);
 if(read.state==='missing'||read.state==='invalid') return {state:'missing'};
 if(read.state!=='found') return {state:read.state==='failed'?'failed':'unreachable'};
 const seenProfiles=new Set(seen.map(row=>row.profile));
 const assignee=read.card.assignee;
 if(assignee&&engine.profiles.includes(assignee)&&!seenProfiles.has(assignee)||read.card.status==='archived') return {state:'missing'};
 if(!assignee) {
  const loose=await reachedWithoutAgent(db,engine,{company,me,cards:[read.card],seen,known:new Map([[read.card.id,read.card]]),board});
  if(!loose) return {state:'failed'};
  if(!loose.has(read.card.id)) return {state:'missing'};
 }
 return {engine,task:read.card};
}

/** The signed-in person's name, which the Engine keeps as a comment's author; null when the database does not answer.
 * @param {any} db @param {string} person */
export async function nameOf(db,person) {
 const {data,error}=await Promise.resolve().then(()=>db.from('people').select('name').eq('id',person).maybeSingle()).catch(failure=>({data:null,error:failure}));
 const name=typeof data?.name==='string'?data.name.trim().slice(0,200):'';
 return error||!name?null:name;
}

export const wrote=(/** @type {string} */ state)=>/** @type {{state:Refused}} */({state:state==='missing'?'missing':state==='invalid'?'invalid':'unreachable'});

/**
 * Comments on a Card under the writer's name; with `answer`, the comment answers the Agent's question and the Card goes
 * on at once. An answer to a Card that is not stopped on a question writes nothing (notAsking).
 * @param {any} db the writer's own session
 * @param {{company:string,person:string,card:unknown,body:unknown,answer?:unknown,board?:string}} comment
 * @returns {Promise<{state:'commented'|'answered'|'notAsking'|Refused}>}
 */
export async function commentOnCard(db,{company,person,card,body,answer=false,board='default'}) {
 const text=typeof body==='string'?body.trim():'';
 if(!text) return {state:'invalid'};
 if(text.length>commentLimit) return {state:'tooLong'};
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {engine,task}=found;
 if(answer===true&&cardSymbol(task)?.kind!=='question') return {state:'notAsking'};
 const author=await nameOf(db,person);
 if(!author) return {state:'failed'};
 const commented=await engine.board.comment({id:task.id,author,body:text});
 if(commented.state!=='commented') return wrote(commented.state);
 if(answer!==true) return {state:'commented'};
 const moved=await engine.board.move({id:task.id,status:'ready'});
 // The comment stays, as any comment does, when the Card moved meanwhile.
 if(moved.state==='conflict') return {state:'commented'};
 if(moved.state!=='moved') return wrote(moved.state);
 await engine.board.dispatch();
 return {state:'answered'};
}

/**
 * Stops the Agent working a Card: the Engine ends its open Run, and the Card is held until a person lets it go on.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,board?:string}} stop
 * @returns {Promise<{state:'stopped'|'idle'|Refused}>}
 */
export async function stopCard(db,{company,person,card,board='default'}) {
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {engine,task}=found;
 if(task.status!=='running') return {state:'idle'};
 const name=await nameOf(db,person);
 // Held where the dispatcher never starts it. A reviewer's Run goes back to review, which a person decides: the Card
 // stays in review.
 const held=await engine.board.hold({id:task.id,reason:name?`Stopped by ${name}`:'Stopped by a person',assignee:task.assignee});
 if(held.state==='idle') return {state:'idle'};
 if(held.state!=='stopped') return wrote(held.state);
 return {state:'stopped'};
}

/**
 * Lets a Card stopped after two failures, or stopped by a person, go on: the Engine tries it again now, its review again when
 * that is what failed.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,board?:string}} target
 * @returns {Promise<{state:'continued'|'notStopped'|Refused}>}
 */
export async function continueCard(db,{company,person,card,board='default'}) {
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {engine,task}=found;
 const kind=cardSymbol(task)?.kind;
 if(kind!=='failed'&&kind!=='stopped'&&kind!=='reviewFailed') return {state:'notStopped'};
 const moved=await engine.board.move({id:task.id,status:'ready'});
 if(moved.state==='conflict') return {state:'notStopped'};
 if(moved.state!=='moved') return wrote(moved.state);
 await engine.board.dispatch();
 return {state:'continued'};
}
