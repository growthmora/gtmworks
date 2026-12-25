import { commentLimit, nameOf, reach, wrote } from './company-card-talk.mjs';
import { restoresOf } from './company-card-restores.mjs';
import { nextDoneAt, writtenBy } from './card-done-line.mjs';

// A Card that needs review is passed or sent back, by an Agent as Hermes does it or by a person (spec #831, #839;
// docs/engine-probes/kanban-board.md). A worker hands its work in with kanban_request_review (its Run ends
// `review_requested` with its summary, the Card in `review`); the Engine's own tick then starts a reviewing Agent, which
// passes with kanban_complete or returns with kanban_request_changes(reason). A person decides instead:
//
// - A pass completes the Card with its Agent's summary and one more line naming the person, because the Engine records no
//   identity of its own. The Engine keeps that summary on a Run of no length it makes for the completion, which no claim
//   names; only there is the line alone read as a person's, so an Agent that writes the same words is still the Agent.
//   When the Engine's own tick started a reviewer just before the completion, the Engine closes that reviewer's Run with
//   the person's summary instead (#4863): the pass then writes its line as a comment under the person's name too, which no
//   Agent can, and the line on that Run is the person's only with it.
// - A return is the reason as a comment under the person's name, then a move back to ready, which restores the Agent that
//   did the work (review_reopened), and a dispatcher tick, so that Agent's next Run reads the reason at once.
// - A reviewing Agent the Engine already started is stopped first (reclaim, which puts the Card back in review), so the
//   decision is the person's alone, as the install proof's check does it. One the Engine's own tick starts between that
//   and a return's move turns the move back: the move ends its Run and leaves the Card in review, so it is asked again
//   (#4852).
// - A Card whose reviewing Agent failed until the Engine gave up is `blocked`, and its work still waits on the decision
//   (#5018). The Engine completes it from there; a return's first move takes it back to `review`, the next to ready.
//
// `db` is the signed-in person's own session: the route has checked their Role (Owner or Manager) before anything here
// reaches the Engine. No answer names a profile, the Engine's address or its key.

/** A person's name as a pass's line holds it, on one line. @param {string} name */
const oneLine=name=>name.replace(/\s+/g,' ').trim();
/** The line a person's pass adds to the Agent's summary. @param {string} name */
const passLine=name=>`Passed by ${oneLine(name)}`;
/** The person a pass's summary names, or null. @param {string|null} summary */
const passer=summary=>(summary??'').trimEnd().match(/(?:^|\n\n)Passed by ([^\n]+)$/)?.[1]?.trim()||null;
/** The summary without the pass's line. @param {string} summary */
export const withoutPassLine=summary=>summary.trimEnd().replace(/(?:^|\n\n)Passed by [^\n]+$/,'');

// How long after its comment, in seconds, a return may still be asking for its move (sendBackCard).
const returnTime=60;
// How many times a return asks for its move. The Engine's own tick comes once a minute, so a second move is met by a new
// reviewer only when another tick lands on it.
const returnTries=3;

/**
 * Who sent the Card back: the person whose comment gtmworks wrote just before the move back to ready, or, when a
 * reviewer's Run turned that move back (#4852), just before the moves; each one turned back is a `status` event among the
 * reviewers' starts and stops. Null for a move no person's comment came with, and for one after a return whose every move
 * was turned back, which went through by no one's word (#4863). A return cut short before that (the Engine stopped
 * answering after a move was turned back) leaves the same events as one that went on, so a move within the minute after
 * it still names its person. A return from a failed review (#5018) takes the Card out of its block first (`unblocked`).
 * @param {import('./engine/board.mjs').EngineEvent[]} events @param {number} index the move back, `review_reopened`
 * @param {(name:string)=>boolean} isProfile @returns {string|null}
 */
function returnedBy(events,index,isProfile) {
 let from=index-1;
 while(['claimed','reclaimed','status','unblocked'].includes(events[from]?.kind)) from--;
 const between=events.slice(from+1,index);
 const comment=events[from];
 if(comment?.kind!=='commented'||!comment.author||isProfile(comment.author)) return null;
 if(!between.length) return comment.author;
 const turnedBack=between.filter(event=>event.kind==='status').length;
 return (turnedBack>0||between[0].kind==='unblocked')&&turnedBack<returnTries&&(events[index].at??Infinity)-(comment.at??0)<=returnTime?comment.author:null;
}

/** @typedef {{state:'requested'|'passed'|'sentBack',profile:string|null,person:string|null,text:string|null,at:number|null}} ReviewState */

/**
 * The Card's latest review, from the Engine's own record of it: handed in (its Agent and summary), passed or sent back (by
 * an Agent's profile or a person's name, a return with its reason); null for a Card that never waited on a review, or
 * one done since without one. With it, the Runs that passed the Card (by a person's name, or null for an Agent) and the
 * moves back to ready a person made (the event's id, by their name).
 * @param {import('./engine/board.mjs').EngineCardDetail} task @param {(name:string)=>boolean} isProfile
 * @param {Set<number>} [restored] the Runs the Engine made for restores from the archive (#1357), which pass nothing
 * @returns {{review:ReviewState|null,passes:Map<number,string|null>,returns:Map<number,string>}}
 */
export function reviewsOf(task,isProfile,restored=restoresOf(task).runs) {
 /** @type {ReviewState|null} */
 let review=null;
 const passes=new Map(); const returns=new Map();
 const claimed=new Set(task.events.filter(event=>event.kind==='claimed'&&event.run!=null).map(event=>event.run));
 const runOf=(/** @type {number|null} */ id)=>task.runs.find(run=>run.id===id);
 task.events.forEach((event,index)=>{
  const run=runOf(event.run);
  if(event.kind==='review_requested') review={state:'requested',profile:run?.profile??null,person:null,text:run?.summary??null,at:event.at};
  else if(event.kind==='changes_requested') review={state:'sentBack',profile:run?.profile??null,person:null,text:run?.summary??null,at:event.at};
  else if(event.kind==='review_reopened') {
   const person=returnedBy(task.events,index,isProfile);
   const reason=person?[...task.comments].reverse().find(comment=>comment.author===person&&(comment.at??0)<=(event.at??Infinity)):null;
   review={state:'sentBack',profile:null,person,text:reason?.body??null,at:event.at};
   if(person) returns.set(event.id,person);
  } else if(event.kind==='completed') {
   // A restore's completion (#1357) brings the Card back as it was, its review with it.
   if(event.run!=null&&restored.has(event.run)) return;
   if(review?.state!=='requested'||!run) { review=null; return; }
   const named=passer(run.summary);
   const person=named&&(!claimed.has(run.id)||writtenBy(passLine(named),named,{comments:task.comments,at:event.at,until:nextDoneAt(task.events,event),isProfile}))?named:null;
   review={state:'passed',profile:person?null:run.profile,person,text:null,at:event.at};
   passes.set(run.id,person);
  }
 });
 return {review,passes,returns};
}

const anyProfile=(/** @type {string} */ name)=>/^(ag|co)-[0-9a-f]{32}$/.test(name);
/** @typedef {import('./company-card-talk.mjs').Refused} Refused */

/** Whether the Card waits on a review now: a reviewing Agent at work on it, none, or one that failed for good (#5018). @param {import('./engine/board.mjs').EngineCardDetail} task */
const inReview=task=>reviewsOf(task,anyProfile).review?.state==='requested'&&(['review','running'].includes(task.status)||task.reviewFailed);

/** Stops the reviewing Agent at work on the Card; one that ended meanwhile is no failure.
 * @param {any} engine @param {string} id @param {string} name the person who decides
 * @returns {Promise<{state:Refused}|null>} why it could not be stopped, or null */
async function stopReviewer(engine,id,name) {
 const stopped=await engine.board.stop({id,reason:`Stopped by ${name}, who decides the review`});
 return stopped.state==='stopped'||stopped.state==='idle'?null:wrote(stopped.state);
}

/**
 * The Card as the person may decide its review: the Engine, the task and their name, with a reviewing Agent the Engine
 * started stopped first; or why not.
 * @param {any} db @param {string} company @param {string} person @param {unknown} card @param {string} board
 */
async function deciding(db,company,person,card,board='default') {
 const found=await reach(db,company,card,person,board);
 if('state' in found) return found;
 const {engine,task}=found;
 if(!inReview(task)) return {state:/** @type {const} */('notInReview')};
 // The Engine would hold a blocked Card that waits for another Card in `todo`, and review it again after: nothing is written.
 if(task.reviewFailed&&task.parents) return {state:/** @type {const} */('waits')};
 const name=await nameOf(db,person);
 if(!name) return {state:/** @type {const} */('failed')};
 if(task.status==='running') {
  const refused=await stopReviewer(engine,task.id,name);
  if(refused) return refused;
 }
 return {engine,task,name};
}

/**
 * Passes a Card that waits on a review: it is done, with its Agent's summary and the line naming the person.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,board?:string}} pass
 * @returns {Promise<{state:'passed'|'notInReview'|'waits'|Refused}>}
 */
export async function passCard(db,{company,person,card,board='default'}) {
 const found=await deciding(db,company,person,card,board);
 if('state' in found) return found;
 const {engine,task,name}=found;
 const handedIn=[...task.runs].reverse().find(run=>run.outcome==='review_requested')?.summary?.trim()??'';
 const done=await engine.board.complete({id:task.id,summary:[handedIn,passLine(name)].filter(Boolean).join('\n\n')});
 if(done.state==='conflict') return {state:'notInReview'};
 if(done.state!=='completed') return wrote(done.state);
 await signPass(engine,task.id,name);
 return {state:'passed'};
}

/** Writes the pass's line as the person's comment when the completion closed a reviewing Agent's Run, which the line on
 * that Run alone would leave the Agent's (reviewsOf); when the Card cannot be read to know, it is written all the same. The
 * pass stands whether or not the comment is taken.
 * @param {any} engine @param {string} id @param {string} name */
async function signPass(engine,id,name) {
 const now=await engine.board.task(id);
 const events=now.state==='found'?now.card.events:[];
 const closed=events.findLast((/** @type {import('./engine/board.mjs').EngineEvent} */ event)=>event.kind==='completed')?.run;
 const closedReviewer=closed!=null&&events.some((/** @type {import('./engine/board.mjs').EngineEvent} */ event)=>event.kind==='claimed'&&event.run===closed);
 if(closedReviewer||now.state!=='found') await engine.board.comment({id,author:oneLine(name),body:passLine(name)});
}

/** Where a return whose move did not land in `ready` left the Card, from its record: back all the same (`sentBack`: waiting
 * for another Card, or its Agent started at once), still in review with a reviewing Agent (`running`) or none (`review`),
 * or out of its review by another's act. @param {any} engine @param {string} id
 * @returns {Promise<'sentBack'|'running'|'review'|'notInReview'|Refused>} */
async function returnStands(engine,id) {
 const now=await engine.board.task(id);
 if(now.state!=='found') return wrote(now.state).state;
 if(reviewsOf(now.card,anyProfile).review?.state==='sentBack') return 'sentBack';
 return !inReview(now.card)?'notInReview':now.card.status==='running'?'running':'review';
}

/** Moves the Card back to the Agent that did the work, out of the block a failed review left it in first (`blocked`), and
 * again when a reviewer's Run turned the move back; `failed` when the Card is still in review after every move.
 * @param {any} engine @param {string} id @param {string} name the person who returns it @param {boolean} blocked
 * @returns {Promise<'sentBack'|'notInReview'|Refused>} */
async function moveBack(engine,id,name,blocked) {
 if(blocked) {
  const opened=await engine.board.move({id,status:'ready'});
  if(opened.state==='conflict') return 'notInReview';
  if(opened.state!=='moved') return wrote(opened.state).state;
  if(opened.status==='ready') return 'sentBack';
  // One given another Card to wait for since it was read is held in `todo`, and goes back to its review from there.
  if(opened.status==='todo') return 'failed';
 }
 for(let tries=1;;tries++) {
  const moved=await engine.board.move({id,status:'ready'});
  if(moved.state==='conflict') return 'notInReview';
  if(moved.state!=='moved') return wrote(moved.state).state;
  if(moved.status==='ready') return 'sentBack';
  let stands=await returnStands(engine,id);
  if(stands==='running'&&tries<returnTries) {
   const refused=await stopReviewer(engine,id,name);
   if(refused) return refused.state;
   // Read again: a reviewer that passed the Card before the stop left it done, which a move would open again.
   stands=await returnStands(engine,id);
  }
  if(stands!=='running'&&stands!=='review') return stands;
  if(tries===returnTries) return 'failed';
 }
}

/**
 * Sends a Card that waits on a review back with the person's reason: the reason is a comment under their name, and the
 * Agent that did the work goes on at once, its next Run given the reason. A return needs a reason.
 * @param {any} db the person's own session @param {{company:string,person:string,card:unknown,reason:unknown,board?:string}} back
 * @returns {Promise<{state:'sentBack'|'notInReview'|'waits'|Refused,commented?:true}>} `commented` is set when the reason was saved
 * but the Card did not go back, so a caller can still say who wrote the comment; `failed` with it when the Card is still
 * in review after every move.
 */
export async function sendBackCard(db,{company,person,card,reason,board='default'}) {
 const text=typeof reason==='string'?reason.trim():'';
 if(!text) return {state:'invalid'};
 if(text.length>commentLimit) return {state:'tooLong'};
 const found=await deciding(db,company,person,card,board);
 if('state' in found) return found;
 const {engine,task,name}=found;
 const commented=await engine.board.comment({id:task.id,author:name,body:text});
 if(commented.state!=='commented') return wrote(commented.state);
 const state=await moveBack(engine,task.id,name,task.reviewFailed);
 // The comment stays, as any comment does, when the Card did not go back.
 if(state!=='sentBack') return {state,commented:true};
 await engine.board.dispatch();
 return {state};
}
