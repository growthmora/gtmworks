import { cut, goalView } from './shelf.mjs';
import { attachedNow, callRoute, openWatch, placed, teamChatUnsettled, unhold } from './watch.mjs';

// The shelf of an Agent's Team chat (#5069, ADR 0097): the goal and the loop that keep the Agent working there by itself, for every
// Member on the chat. The Engine keeps both on the profile's Bot Chat; the watch (watch.mjs) is told what they are when it attaches
// (the `control` call of the plugin's route, lib/engine/gtmworks-plugin/team_watch.py) and each time they change
// (`session.control.update`), and holds the latest for its readers. Nothing of it is stored. An act is one of six the route names;
// who may ask it is checked before this (lib/team-chat-shelf.ts).
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{title:string,state:'active'|'waiting'|'paused'|'done',every:number|null,runs:number|null,most:number|null,next:number|null,until:string|null,why:string|null}} ShelfLoop
 * `state`: `waiting` while a goal is active, whose Turns come first; `every`: the seconds between two runs, null when the Agent says
 * itself when the next is; `runs`: null when the Engine does not say; `most`: null when it has no end but its own; `next`: when the next run is due, in ms */
/** @typedef {{goal:import('./shelf.mjs').ShelfGoal|null,loop:ShelfLoop|null}} TeamShelf */
/** @typedef {'goal.pause'|'goal.resume'|'goal.clear'|'loop.pause'|'loop.resume'|'loop.stop'} TeamShelfAct */

const whole=value=>Math.max(0,Math.floor(Number(value)||0));

/** The Engine's loop in the shelf's words, or null with none. @param {any} loop @returns {ShelfLoop|null} */
function loopView(loop) {
 if(!loop||typeof loop!=='object'||loop.status==='cleared') return null;
 const title=cut(loop.prompt).trim(); if(!title) return null;
 const state=loop.status==='done'?'done':loop.status==='paused'?'paused':loop.deferred_by_goal===true?'waiting':'active';
 const why=state==='done'?cut(loop.last_stop_reason,800):state==='paused'?cut(loop.paused_reason,400):'';
 const due=Number(loop.next_due_at);
 return {title,state,every:loop.mode==='interval'?whole(loop.interval_seconds)||null:null,runs:Number.isFinite(loop.ticks_fired)?whole(loop.ticks_fired):null,most:whole(loop.times)||whole(loop.max_ticks)||null,
  next:state==='active'&&loop.awaiting_response!==true&&Number.isFinite(due)&&due>0?Math.round(due*1000):null,until:cut(loop.until).trim()||null,why:why.trim()||null};
}

/** What the Engine says stands on the chat, as the shelf draws it; null with neither a goal nor a loop. @param {any} control
 * @returns {TeamShelf|null} */
export function teamShelf(control) {
 const goal=goalView(control?.goal); const loop=loopView(control?.loop);
 return goal||loop?{goal,loop}:null;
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

/** The shelf read as the watch attaches: what was set or changed while nobody watched. A route of an earlier release does not name
 * the call, and one that says nothing leaves the shelf as it was: the chat goes on either way. A change told while it was read is the newer of the two. @param {any} watch */
export async function shelfRead(watch) {
 const told=watch.shelfTold;
 const answer=await callRoute(watch,'control',{});
 if(!watch.gone&&answer.result&&watch.shelfTold===told) shelfTold(watch,answer.result.control);
}

/** What would begin another Turn on the watch's chat, as the watch last heard it, paused: a person's Stop that found no Turn left to
 * stop (it ended on its way, or the next had not begun) still holds the goal and the loop. @param {any} watch */
export async function heldAtStop(watch) {
 const stands=(/** @type {{state:string}|null|undefined} */ one)=>one?.state==='active'||one?.state==='waiting';
 /** @type {TeamShelfAct[]} */ const acts=[...(stands(watch.shelf?.loop)?[/** @type {const} */('loop.pause')]:[]),...(stands(watch.shelf?.goal)?[/** @type {const} */('goal.pause')]:[])];
 watch.holds++;
 try {
  for(const action of acts) { const answer=await callRoute(watch,'control',{action}); if(answer.result) shelfTold(watch,answer.result.control); }
 } finally { unhold(watch); }
}

/** One call to the route's `control` on the Agent's chat: read with no act. `older`: the Company's Engine runs a plugin without this
 * call; `declined`: which chat is the Agent's is not settled (#3156); `unreachable`: the Engine did not answer; `failed`: refused.
 * @param {import('../handle.mjs').ProfileConnection} connection @param {{agent:string,company:string,act?:TeamShelfAct}} asked
 * @returns {Promise<{state:'done',shelf:TeamShelf|null}|{state:'older'|'declined'|'unreachable'|'failed'}>} */
export async function controlTeamChat(connection,{agent,company,act}) {
 if(teamChatUnsettled(agent,connection)) return {state:'declined'};
 const watch=placed(agent,connection)??openWatch(connection,{agent,company});
 watch.holds++;
 try {
  if(!await attachedNow(watch)) return watch.moved?await controlTeamChat(connection,{agent,company,...(act?{act}:{})}):{state:'unreachable'};
  const answer=await callRoute(watch,'control',act?{action:act}:{});
  if(answer.lost) return {state:'unreachable'};
  if(answer.error) return {state:answer.error.message==='method_not_named'?'older':answer.error.code===5000?'unreachable':'failed'};
  shelfTold(watch,answer.result?.control);
  return {state:'done',shelf:watch.shelf};
 } finally { unhold(watch); }
}
