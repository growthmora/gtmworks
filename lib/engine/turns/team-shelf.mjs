import { clearGates, withoutGates } from './goal-gates.mjs';
import { cut, goalView } from './shelf.mjs';
import { shelfSubagents, subagentHeard, subagentsListed } from './subagents.mjs';
import { attachedNow, callRoute, openWatch, placed, teamChatUnsettled, unhold } from './watch.mjs';

// The shelf of an Agent's Team chat (#5069, ADR 0097): the goal and the loop that keep the Agent working there by itself, for every
// Member on the chat. The Engine keeps both on the profile's Bot Chat; the watch (watch.mjs) is told what they are when it attaches
// (the `control` call of the plugin's route, lib/engine/gtmworks-plugin/team_watch.py) and each time they change
// (`session.control.update`), and holds the latest for its readers. Nothing of it is stored. An act is one of six the route names;
// who may ask it is checked before this (lib/team-chat-shelf.ts).
// The sub-agents working on the chat (#5412) are on the same shelf: their views, kept from the events the watch carries
// (subagents.mjs), joined with the Engine's own list, read by the route's `subagents` call as the watch attaches. Any Member
// who may write stops one with the route's `stop_subagent`. A plugin of an earlier release names neither, and the shelf
// then draws no sub-agent.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{title:string,state:'active'|'waiting'|'paused'|'done',every:number|null,runs:number|null,most:number|null,next:number|null,until:string|null,why:string|null,setAt:number|null}} ShelfLoop
 * `state`: `waiting` while a goal is active, whose Turns come first; `every`: the seconds between two runs, null when the Agent says
 * itself when the next is; `runs`: null when the Engine does not say; `most`: null when it has no end but its own; `next`: when the next run is due, in ms */
/** `setAt`: when it was set, as the Engine says it, which names it: an act is for the one the person saw, never one set in its place. */
/** @typedef {{goal:(import('./shelf.mjs').ShelfGoal&{setAt:number|null})|null,loop:ShelfLoop|null,subagents?:import('./subagents.mjs').ShelfSubagent[]}} TeamShelf
 * `subagents`: absent with none. */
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

/** The goal and the loop the Engine says stand, then the shelf told to the watch's readers. @param {any} watch @param {any} control */
export function shelfTold(watch,control) {
 watch.goalAndLoop=teamShelf(control);
 watch.shelfTold=(watch.shelfTold??0)+1;
 tellShelf(watch);
 void withoutGates(watch,control??null,gateCalls(watch));
}

/** The route's calls that remove a goal's gate (goal-gates.mjs, #5553), the watch held open until each is answered. @param {any} watch */
function gateCalls(watch) {
 const did=async(/** @type {string} */ method,/** @type {object} */ params)=>{
  watch.holds++;
  try { const {result}=await callRoute(watch,method,params); if(!result) throw new Error('the route did not do it'); return result; }
  finally { unhold(watch); }
 };
 return {clear:()=>did('command',clearGates),read:async()=>(await did('control',{})).control,pause:()=>did('control',{action:'goal.pause'})};
}

/** The chat's goal read now, and a gate it holds removed, or the goal paused, before a Turn is begun on it: the watch may have
 * read none of it yet. Answers whether a gate stays. @param {any} watch the watch, attached */
export const goalUngated=watch=>withoutGates(watch,undefined,gateCalls(watch));

/** The same before a message goes to the chat as a Run, whose Turn the goal goes on from (lib/team-chat.ts). An Engine or a plugin
 * that cannot be asked holds the message up no more than that. @param {import('../handle.mjs').ProfileConnection} connection
 * @param {{agent:string,company:string}} of @returns {Promise<void>} */
export async function beforeTeamMessage(connection,{agent,company}) {
 if(teamChatUnsettled(agent,connection)) return;
 const watch=placed(agent,connection)??openWatch(connection,{agent,company});
 watch.holds++;
 try {
  if(await attachedNow(watch)) await goalUngated(watch);
  else if(watch.moved) await beforeTeamMessage(connection,{agent,company});
 } finally { unhold(watch); }
}

/** The shelf the watch's readers are told from here on; one like the last is told to nobody. Before the first read of either
 * part nothing is known (`undefined`), so that read is always told. @param {any} watch */
function tellShelf(watch) {
 const subagents=watch.listsSubagents?shelfSubagents(watch.chat):[];
 if(watch.goalAndLoop===undefined&&!subagents.length) return;
 const shelf=subagents.length?{goal:watch.goalAndLoop?.goal??null,loop:watch.goalAndLoop?.loop??null,subagents}:watch.goalAndLoop??null;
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
export async function shelfRead(watch) { await Promise.all([asked(watch,{}),listSubagents(watch)]); }

/** The Engine's list of the sub-agents working on the chat, through the watch, and the shelf told. @param {any} watch */
async function listSubagents(watch) {
 const answer=await callRoute(watch,'subagents',{});
 if(watch.gone||!answer.result) return;
 watch.listsSubagents=true;
 subagentsListed(watch.chat,answer.result.subagents);
 tellShelf(watch);
}

/** A sub-agent's event on the chat's stream (#5412), which may come long after its Turn ended and names no Turn then. One
 * played back twice, as the stream is after a drop, is taken once. @param {any} watch @param {any} frame */
export function subagentFrame(watch,frame) {
 const payload=frame.payload&&typeof frame.payload==='object'?frame.payload:{};
 const seq=Number(frame.seq); const before=watch.chat.subs.get(payload.subagent_id);
 if(before&&seq<=before.seq) return;
 watch.chat.replaying=seq<=watch.settledAt;
 try { subagentHeard(watch.chat,frame.type,payload); } finally { watch.chat.replaying=false; }
 const sub=watch.chat.subs.get(payload.subagent_id);
 if(sub&&Number.isSafeInteger(seq)) sub.seq=seq;
 tellShelf(watch);
}

/** A Member's Stop of one working sub-agent of the Agent's Team chat (#5412): the Engine's `subagent.interrupt` through the
 * watch. `ended`: the Engine found none to stop, and its list is read again; it is never told as stopped. Who may ask is
 * checked before this (lib/team-chat-shelf.ts).
 * @param {import('../handle.mjs').ProfileConnection} connection @param {{agent:string,company:string,subagent:string}} asked
 * @returns {Promise<{state:'stopped'|'ended',shelf:TeamShelf|null}|{state:'older'|'declined'|'unreachable'|'failed'}>} */
export async function stopTeamSubagent(connection,{agent,company,subagent}) {
 if(teamChatUnsettled(agent,connection)) return {state:'declined'};
 const watch=placed(agent,connection)??openWatch(connection,{agent,company});
 watch.holds++;
 try {
  if(!await attachedNow(watch)) return watch.moved?await stopTeamSubagent(connection,{agent,company,subagent}):{state:'unreachable'};
  const answer=await callRoute(watch,'stop_subagent',{subagent_id:subagent});
  if(answer.lost) return {state:'unreachable'};
  if(answer.error) return {state:answer.error.message==='method_not_named'?'older':answer.error.code===5000?'unreachable':'failed'};
  const found=answer.result?.found===true;
  if(!found) await listSubagents(watch);
  return {state:found?'stopped':'ended',shelf:watch.shelf??null};
 } finally { unhold(watch); }
}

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
  // Resumed, the goal's next Turn begins at once: one whose gate will not go stays paused.
  if(act==='goal.resume'&&await goalUngated(watch)) return {state:'failed'};
  const answer=await asked(watch,act?{action:act,...(typeof seen==='number'?{created_at:seen}:{})}:{});
  // A gate the goal held is gone, or the goal paused, before anything asked after this read begins a Turn.
  await watch.gating;
  if(answer.lost) return {state:'unreachable'};
  if(answer.error) return {state:answer.error.message==='method_not_named'?'older':answer.error.message==='replaced'?'replaced':answer.error.code===5000?'unreachable':'failed'};
  return {state:'done',shelf:watch.gone?teamShelf(answer.result?.control):watch.shelf??null};
 } finally { unhold(watch); }
}
