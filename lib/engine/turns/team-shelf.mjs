import { cut, goalView } from './shelf.mjs';
import { attachedNow, callRoute, openWatch, placed, teamChatUnsettled, unhold } from './watch.mjs';

// The shelf of an Agent's Team chat (#5069, ADR 0097): the goal and the loop that keep the Agent working there by itself, for every
// Member on the chat. The Engine keeps both on the profile's Bot Chat; the watch (watch.mjs) is told what they are when it attaches
// (the `control` call of the plugin's route, lib/engine/gtmworks-plugin/team_watch.py) and each time they change
// (`session.control.update`), and holds the latest for its readers. Nothing of it is stored. An act is one of six the route names;
// who may ask it is checked before this (lib/team-chat-shelf.ts).
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{title:string,state:'active'|'waiting'|'paused'|'done',every:number|null,runs:number|null,most:number|null,next:number|null,until:string|null,why:string|null,setAt:number|null}} ShelfLoop
 * `state`: `waiting` while a goal is active, whose Turns come first; `every`: the seconds between two runs, null when the Agent says
 * itself when the next is; `runs`: null when the Engine does not say; `most`: null when it has no end but its own; `next`: when the next run is due, in ms */
/** `setAt`: when it was set, as the Engine says it, which names it: an act is for the one the person saw, never one set in its place. */
/** @typedef {{goal:(import('./shelf.mjs').ShelfGoal&{setAt:number|null})|null,loop:ShelfLoop|null}} TeamShelf */
/** @typedef {'goal.pause'|'goal.resume'|'goal.clear'|'loop.pause'|'loop.resume'|'loop.stop'} TeamShelfAct */

const whole=value=>Math.max(0,Math.floor(Number(value)||0));

const setAt=one=>typeof one.created_at==='number'&&Number.isFinite(one.created_at)?one.created_at:null;

/** The Engine's loop in the shelf's words, or null with none. @param {any} loop @returns {ShelfLoop|null} */
function loopView(loop) {
 if(!loop||typeof loop!=='object'||loop.status==='cleared') return null;
 const title=cut(loop.prompt).trim(); if(!title) return null;
 const state=loop.status==='done'?'done':loop.status==='paused'?'paused':loop.deferred_by_goal===true?'waiting':'active';
 const why=state==='done'?cut(loop.last_stop_reason,800):state==='paused'?cut(loop.paused_reason,400):'';
 const due=Number(loop.next_due_at);
 return {title,state,every:loop.mode==='interval'?whole(loop.interval_seconds)||null:null,runs:Number.isFinite(loop.ticks_fired)?whole(loop.ticks_fired):null,most:whole(loop.times)||whole(loop.max_ticks)||null,
  next:state==='active'&&loop.awaiting_response!==true&&Number.isFinite(due)&&due>0?Math.round(due*1000):null,until:cut(loop.until).trim()||null,why:why.trim()||null,setAt:setAt(loop)};
}

/** What the Engine says stands on the chat, as the shelf draws it; null with neither a goal nor a loop. @param {any} control
 * @returns {TeamShelf|null} */
export function teamShelf(control) {
 const goal=goalView(control?.goal); const loop=loopView(control?.loop);
 return goal||loop?{goal:goal&&{...goal,setAt:setAt(control.goal)},loop}:null;
}

/** The shelf the watch's readers are told from here on; one like the last is told to nobody.
 * @param {any} watch @param {any} control */
export function shelfTold(watch,control) {
 // Before the first read nothing is known (`undefined`), so that read is always told.
 const shelf=teamShelf(control);
 watch.shelfTold=(watch.shelfTold??0)+1;
 if(JSON.stringify(shelf)===JSON.stringify(watch.shelf)) return;
 watch.shelf=shelf;
 for(const reader of [...watch.readers]) reader.shelf?.(shelf);
}

/** One call to the route's `control` on an attached watch, and what it says stands told to the readers. A change told while the
 * answer was on its way is the newer of the two: the answer is then told to nobody. @param {any} watch @param {{action?:TeamShelfAct,created_at?:number}} params */
async function asked(watch,params) {
 const told=watch.shelfTold;
 const answer=await callRoute(watch,'control',params);
 if(!watch.gone&&answer.result&&watch.shelfTold===told) shelfTold(watch,answer.result.control);
 return answer;
}

/** The shelf read as the watch attaches: what was set or changed while nobody watched. A route of an earlier release does not name
 * the call, and one that says nothing leaves the shelf as it was: the chat goes on either way. @param {any} watch */
export async function shelfRead(watch) { await asked(watch,{}); }

/** What would begin another Turn on the watch's chat, read from the Engine now and paused: a person's Stop that found no Turn left to
 * stop (it ended on its way, or the next had not begun) still holds the goal and the loop. False when the Engine did not say or did
 * not take it, so the Stop is never told as done. A plugin of an earlier release starts neither here, so nothing is left to hold.
 * @param {any} watch @returns {Promise<boolean>} */
export async function heldAtStop(watch) {
 const stands=(/** @type {{state:string}|null|undefined} */ one)=>one?.state==='active'||one?.state==='waiting';
 watch.holds++;
 try {
  const now=await asked(watch,{});
  if(!now.result) return now.error?.message==='method_not_named';
  const standing=teamShelf(now.result.control);
  /** @type {TeamShelfAct[]} */ const acts=[...(stands(standing?.loop)?[/** @type {const} */('loop.pause')]:[]),...(stands(standing?.goal)?[/** @type {const} */('goal.pause')]:[])];
  let held=true;
  for(const action of acts) if(!(await asked(watch,{action})).result) held=false;
  return held;
 } finally { unhold(watch); }
}

/** One call to the route's `control` on the Agent's chat: read with no act. `older`: the Company's Engine runs a plugin without this
 * call; `declined`: which chat is the Agent's is not settled (#3156); `unreachable`: the Engine did not answer; `replaced`: another
 * goal or loop took the place of the one set at `setAt`, and nothing was done; `failed`: refused.
 * @param {import('../handle.mjs').ProfileConnection} connection @param {{agent:string,company:string,act?:TeamShelfAct,setAt?:number|null}} asked
 * @returns {Promise<{state:'done',shelf:TeamShelf|null}|{state:'replaced'|'older'|'declined'|'unreachable'|'failed'}>} */
export async function controlTeamChat(connection,{agent,company,act,setAt:seen}) {
 if(teamChatUnsettled(agent,connection)) return {state:'declined'};
 const watch=placed(agent,connection)??openWatch(connection,{agent,company});
 watch.holds++;
 try {
  if(!await attachedNow(watch)) return watch.moved?await controlTeamChat(connection,{agent,company,...(act?{act,setAt:seen}:{})}):{state:'unreachable'};
  const answer=await asked(watch,act?{action:act,...(typeof seen==='number'?{created_at:seen}:{})}:{});
  if(answer.lost) return {state:'unreachable'};
  if(answer.error) return {state:answer.error.message==='method_not_named'?'older':answer.error.message==='replaced'?'replaced':answer.error.code===5000?'unreachable':'failed'};
  return {state:'done',shelf:watch.gone?teamShelf(answer.result?.control):watch.shelf??null};
 } finally { unhold(watch); }
}
