import { chatOf, noShelfSeen, shelfMoved, textOf } from './chats.mjs';
import { clearGates, withoutGates } from './goal-gates.mjs';
import { oneSubmit, turnBusy } from './send.mjs';
import { call, Refused } from './socket.mjs';
import { shelfSubagents, subagentsListed } from './subagents.mjs';

// The shelf above the box (#1508; spec #1460 A133, A134, B11, B12): the Agent's background processes, its goal, its
// to-do list and its working sub-agents (#5412) on the Conversation's session, read and acted on as Hermes Desktop's status stack does
// (apps/desktop/src/store/composer-status.ts, goals.ts, session-control.ts, todos.ts; docs/engine-probes/
// conversation-socket.md section 13, lines 20.x). Nothing of it is stored: the Engine keeps every part, and this process
// keeps only the to-do list and the goal it heard, to tell a reader they changed.
// Where each concern of the Conversation lives: docs/conversation-code.md.
//  - A background process: `process.list` (the session's own, 20.2) read when the shelf is read; no event says one began or
//    ended (20.7), so a reader asks again while one runs. Stop is `process.kill` (20.5). One started with a notice
//    (`notify_on_complete`) begins a Turn of the Engine's own when it ends (20.4): its row `resumes` the Turn.
//  - The goal: `session.control.read` and `session.control {action}` (20.8 to 20.13), and `session.control.update`.
//  - The sub-agents (#5412): `subagent.list` joined with the views its events keep (subagents.mjs), and Stop is
//    `subagent.interrupt`, whose `found: false` means it had ended (section 26).
//  - The to-do list: `todo.updated`, the whole list each time (20.15), and `todo_state` on a session resumed (20.17).

/** @typedef {{id:string,command:string,state:'running'|'done'|'failed'|'stopped',exitCode:number|null,output:string,since:number|null,resumes:boolean}} ShelfProcess */
/** @typedef {{kind:'outcome'|'verification'|'constraints'|'boundaries'|'stopWhen',text:string}} GoalCriterion */
/** @typedef {{title:string,state:'active'|'waiting'|'paused'|'blocked'|'done',turns:number,most:number,criteria:GoalCriterion[],subgoals:string[],
 * waiting:{kind:'process'|'session'|'until',reason:string,until:number|null}|null,why:string|null}} ShelfGoal */
/** @typedef {{id:string,text:string,state:'done'|'now'|'next'|'dropped',parent:string|null}} ShelfTodo */
/** @typedef {{processes:ShelfProcess[],goal:ShelfGoal|null,todos:ShelfTodo[]|null,subagents?:import('./subagents.mjs').ShelfSubagent[]}} ShelfView
 * `subagents`: absent with none. */

const outputMost=4000; const textMost=2000;
export const cut=(value,most=textMost)=>textOf(value).toWellFormed().slice(0,most);
const criteria=[['outcome','outcome'],['verification','verification'],['constraints','constraints'],['boundaries','boundaries'],['stop_when','stopWhen']];

/** The Engine's goal in the shelf's words, or null with none (20.9). @returns {ShelfGoal|null} */
export function goalView(goal) {
 if(!goal||typeof goal!=='object'||!textOf(goal.title)||goal.status==='cleared') return null;
 const barrier=goal.wait_barrier&&typeof goal.wait_barrier==='object'?goal.wait_barrier:null;
 const waiting=barrier?{kind:barrier.type==='pid'?'process':barrier.type==='session'?'session':'until',reason:cut(barrier.reason,400),until:Number.isFinite(Number(barrier.until_at))?Number(barrier.until_at)*1000:null}:null;
 const blocked=goal.status==='paused'&&goal.last_verdict==='blocked';
 const state=goal.status==='done'?'done':blocked?'blocked':goal.status==='paused'?'paused':waiting?'waiting':'active';
 const contract=goal.contract&&typeof goal.contract==='object'?goal.contract:{};
 const why=state==='blocked'||state==='done'?cut(goal.last_reason,800):state==='paused'?cut(goal.paused_reason,400):'';
 return {title:cut(goal.title),state,turns:Math.max(0,Math.floor(Number(goal.turns_used)||0)),most:Math.max(0,Math.floor(Number(goal.max_turns)||0)),
  criteria:criteria.flatMap(([field,kind])=>textOf(contract[field]).trim()?[{kind:/** @type {GoalCriterion['kind']} */(kind),text:cut(contract[field]).trim()}]:[]),
  subgoals:Array.isArray(goal.subgoals)?goal.subgoals.map(each=>cut(each)).filter(Boolean).slice(0,20):[],waiting:state==='waiting'?waiting:null,why:why||null};
}
/** The Engine's to-do snapshot in the shelf's words (20.15), or null when it holds none. @returns {ShelfTodo[]|null} */
function todosView(state) {
 if(!state||typeof state!=='object'||!Array.isArray(state.todos)) return null;
 const named={completed:'done',in_progress:'now',pending:'next',cancelled:'dropped'};
 const todos=state.todos.flatMap(item=>{
  const id=textOf(item?.id).trim(); const text=cut(item?.content).trim(); const status=named[textOf(item?.status)];
  return id&&text&&status?[{id,text,state:status,parent:textOf(item?.parent).trim()&&item.parent!==id?textOf(item.parent).trim():null}]:[];
 });
 return todos.length?todos:null;
}
function processView(row) {
 const exitCode=Number.isInteger(row.exit_code)?row.exit_code:null;
 const running=row.status==='running';
 const started=Date.parse(textOf(row.started_at));
 return {id:textOf(row.session_id),command:cut(row.command,4000),state:running?'running':row.completion_reason==='killed'?'stopped':exitCode===0?'done':'failed',
  exitCode,output:cut(row.output_tail??row.output_preview,outputMost),since:Number.isFinite(started)?started:null,resumes:running&&row.notify_on_complete===true};
}

// A todo list the Engine sent, kept by its revision: an older one that comes after a newer one is left.
const keepTodos=(chat,state)=>{
 const revision=Number(state?.revision);
 if(Number.isFinite(revision)&&Number.isFinite(chat.todoRevision)&&revision<chat.todoRevision) return;
 chat.todos=todosView(state); chat.todoRevision=Number.isFinite(revision)?revision:chat.todoRevision;
};
/** A gate the goal of the Conversation's session holds is removed (goal-gates.mjs, #5553); its `control` is read first when none
 * is given. Each call goes to the session the Conversation is on by then. @param {any} chat @param {any} [control] */
const ungated=(chat,control)=>{
 const on=(/** @type {string} */ method,params={})=>call(chat.link,method,{session_id:chat.live,...params});
 return withoutGates(chat,control,{
  clear:()=>on('command.dispatch',clearGates),
  read:async()=>(await on('session.control.read'))?.control,
  pause:()=>on('session.control',{action:'goal.pause'}),
 });
};
/** A session just attached, its goal read for a gate it holds from before; `chat.gating` until it is removed, which a Turn
 * begun meanwhile waits for. One that cannot be read now is read again with the shelf. @param {any} chat */
export function goalChecked(chat) { void ungated(chat); }
/** What the Engine says of the session's goal, kept for the shelf, and a gate it holds removed. @param {any} chat @param {any} control */
const keepGoal=(chat,control)=>{ chat.goal=goalView(control?.goal); void ungated(chat,control??null); };
/** Before a Resume: its goal's gate asked to go once more; whether one stays. @param {any} chat */
export const gateStays=chat=>ungated(chat);
const told=chat=>{ shelfMoved(chat); for(const listener of chat.listeners) listener(); };

/** One event of the Conversation's session, for the shelf: the to-do list and the goal it says, kept; a process told, or
 * a background terminal call started, marks the shelf changed so a reader reads its processes again. A Turn's ordinary
 * Steps and its beginning or end touch no shelf part, so they mark nothing (#3891). Answers whether the event was the
 * shelf's alone. */
export function shelfHeard(chat,type,payload) {
 if(type==='todo.updated') { keepTodos(chat,payload); told(chat); return true; }
 if(type==='session.control.update') { keepGoal(chat,payload?.control); told(chat); return true; }
 if(type==='status.update'&&payload?.kind==='process'||type==='tool.complete'&&payload?.name==='terminal'&&payload?.args?.background===true) shelfMoved(chat);
 return false;
}
/** What a session resumed carries (20.17): its to-do list; one of another session is not this one's. */
export function shelfResumed(chat,answer,stored) {
 if(chat.stored!==stored) { chat.todos=null; chat.todoRevision=undefined; chat.goal=undefined; }
 if(answer?.todo_state) keepTodos(chat,answer.todo_state);
 shelfMoved(chat);
}

/** Whether the Agent finished its whole to-do list on this Conversation, as this process heard it (B12): every to-do done
 * or dropped, one done at least. @param {string} conversation */
export const tasksDone=conversation=>{
 const todos=chatOf(conversation)?.todos;
 return !!todos?.length&&todos.every(todo=>todo.state==='done'||todo.state==='dropped')&&todos.some(todo=>todo.state==='done');
};

/** The shelf of the Conversation's session now: its processes and its goal read from the Engine, its to-do list as heard.
 * `seen` is the number a reader gives back to wait for the next change (followShelf).
 * @param {{conversation:string}} read @returns {Promise<{state:'shelf',shelf:ShelfView,seen:number}|{state:'notOpen'|'unreachable'}>} */
export async function readShelf({conversation}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 const seen=chat.shelfSeen??noShelfSeen; const live=chat.live;
 try {
  // The sub-agents' list is the one read the shelf does without: the views this process heard stand in (#5412).
  const [listed,control,working]=await Promise.all([call(chat.link,'process.list',{session_id:live}),call(chat.link,'session.control.read',{session_id:live}),
   call(chat.link,'subagent.list',{session_id:live}).catch(()=>null)]);
  // Another session opened on the Conversation meanwhile: these answers are the one before's.
  if(chat.live!==live) return {state:'notOpen'};
  const rows=Array.isArray(listed?.processes)?listed.processes.filter(row=>row&&typeof row==='object'&&textOf(row.session_id)):[];
  keepGoal(chat,control?.control);
  if(working) subagentsListed(chat,working.subagents);
  const subagents=shelfSubagents(chat);
  return {state:'shelf',shelf:{processes:rows.slice(0,50).map(processView),goal:chat.goal,todos:chat.todos??null,...(subagents.length?{subagents}:{})},seen};
 } catch { return {state:'unreachable'}; }
}

/** Whether the Conversation's session has work of its own standing (#4828): a goal, a loop or a heartbeat, which the Engine
 * begins Turns for by itself. Null when it cannot be said. One this process made that holds no Turn yet is not stored by
 * the Engine until the first of them, so a read of it answers no message meanwhile (heldSession).
 * @param {{conversation:string}} read @returns {Promise<boolean|null>} */
export async function standingWork({conversation}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return null;
 const stored=chat.stored;
 try {
  const control=(await call(chat.link,'session.control.read',{session_id:chat.live}))?.control;
  if(chat.stored!==stored||!control||typeof control!=='object') return null;
  const standing=!!(control.goal||control.loop||control.heartbeat);
  chat.standing=standing?stored:'';
  return standing;
 } catch { return null; }
}

/** Waits until the shelf changed since `seen`, `wait` passed or `signal` ended; while a process runs a reader asks again
 * within `wait`, since the Engine tells no process's end but its notice. @returns {Promise<void>} */
export function followShelf({conversation,seen,wait,signal}) {
 const chat=chatOf(conversation);
 if(!chat||(chat.shelfSeen??noShelfSeen)!==seen||signal.aborted) return Promise.resolve();
 return new Promise(resolve=>{
  const done=()=>{ chat.listeners.delete(woken); signal.removeEventListener('abort',done); clearTimeout(timer); resolve(); };
  const woken=()=>{ if((chat.shelfSeen??noShelfSeen)!==seen) done(); };
  const timer=setTimeout(done,wait); timer.unref?.();
  chat.listeners.add(woken); signal.addEventListener('abort',done,{once:true});
 });
}

/** @typedef {{shelf:number}} LiveShelf */
/**
 * `source`'s values as they come, and `{shelf:n}` only when the shelf changed meanwhile (#3028, #3891): `since` is the
 * number the page's last shelf read answered, so a change heard between that read and this one is told first; without it
 * the page read no shelf yet (its Conversation had no session, or its first read had not answered), so any change the
 * shelf ever had is told first: a goal the first Turn set with /goal included (#3925). The live read of a Turn tells the page to
 * read the shelf again, so the shelf's own read answers at once and holds no connection of the browser's. A value of
 * `source` that comes after a change is still its next: the wait for it is kept, never asked again.
 * @template T @param {AsyncIterable<T>} source @param {string} conversation @param {AbortSignal} signal @param {number} [since]
 * @returns {AsyncIterableIterator<T|LiveShelf>}
 */
export function withShelf(source,conversation,signal,since) {
 const inner=source[Symbol.asyncIterator]();
 /** @type {Promise<IteratorResult<T>>|null} */
 let waiting=null;
 let seen=Number.isSafeInteger(since)&&Number(since)>=0?Number(since):noShelfSeen;
 const changed=Symbol('changed');
 return {
  [Symbol.asyncIterator]() { return this; },
  async next() {
   waiting??=inner.next();
   const asked=waiting;
   for(;;) {
    const chat=chatOf(conversation);
    const now=chat?.shelfSeen??noShelfSeen;
    if(chat&&now!==seen) { seen=now; return {done:false,value:{shelf:now}}; }
    // No session held here, or the read ended: only the source's next value is waited for.
    if(!chat||signal.aborted) { const value=await asked; waiting=null; return value; }
    const follow=new AbortController(); const stop=()=>follow.abort();
    signal.addEventListener('abort',stop,{once:true});
    try {
     const first=await Promise.race([asked,followShelf({conversation,seen,wait:600_000,signal:follow.signal}).then(()=>changed)]);
     if(first!==changed) { waiting=null; return /** @type {IteratorResult<T>} */(first); }
    } catch(error) { waiting=null; throw error; }
    finally { follow.abort(); signal.removeEventListener('abort',stop); }
   }
  },
  async return(value) {
   waiting=null;
   await inner.return?.(value);
   return {done:true,value};
  },
 };
}

/** One background process of the Conversation's session stopped (20.5): `stopped`, `ended` (it had ended already), or
 * `notFound` (not this session's). @param {{conversation:string,process:string}} stop
 * @returns {Promise<'stopped'|'ended'|'notFound'|'notOpen'|'unreachable'>} */
export async function stopProcess({conversation,process}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return 'notOpen';
 try {
  const answer=await call(chat.link,'process.kill',{session_id:chat.live,process_id:process});
  told(chat);
  return answer?.status==='killed'?'stopped':answer?.status==='already_exited'?'ended':answer?.status==='not_found'?'notFound':'unreachable';
 } catch(error) { return error instanceof Refused&&error.code===4044?'notFound':'unreachable'; }
}

/** One working sub-agent of the Conversation's session stopped (#5412): `stopped`, or `ended` when the Engine found none to
 * stop (it had ended, or is not this session's), which is never told as stopped. Only that one: the others and the Agent
 * go on. @param {{conversation:string,subagent:string}} stop
 * @returns {Promise<'stopped'|'ended'|'notOpen'|'unreachable'>} */
export async function stopSubagent({conversation,subagent}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return 'notOpen';
 try {
  const answer=await call(chat.link,'subagent.interrupt',{session_id:chat.live,subagent_id:subagent});
  told(chat);
  return answer?.found===true?'stopped':answer?.found===false?'ended':'unreachable';
 } catch { return 'unreachable'; }
}

/**
 * A goal the Engine resumed goes on once its client sends the message the resume answered with, as Hermes Desktop does:
 * nothing begins otherwise. Hidden, so no read draws it as a person's; its `token` lets the Engine drop it when the goal was
 * paused or cleared meanwhile. With a Turn running or a message waiting nothing is sent: the Engine goes on with the goal
 * once that Turn ends. Answers whether the goal goes on; one whose message did not go is paused again, never left active
 * with nothing to run it.
 * @param {any} chat @param {string} text @param {string} token */
export const goalGoesOn=(chat,text,token)=>oneSubmit(chat,async()=>{
 if(turnBusy(chat)) return true;
 try { await call(chat.link,'prompt.submit',{session_id:chat.live,text,queued:true,display_kind:'hidden',goal_resume:token}); return true; }
 catch { await call(chat.link,'session.control',{session_id:chat.live,action:'goal.pause'}).catch(()=>{}); return false; }
});
/** The Engine's own goal paused, resumed or cleared (20.11 to 20.13), as Hermes Desktop's goal card acts on it.
 * @param {{conversation:string,act:'pause'|'resume'|'clear'}} acted
 * @returns {Promise<{state:'done',goal:ShelfGoal|null}|{state:'notOpen'|'unreachable'}>} */
export async function actOnGoal({conversation,act}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 // A goal whose gate will not go stays paused: nothing was asked of the Engine, and a Resume may be tried again.
 if(act==='resume'&&await gateStays(chat)) return {state:'unreachable'};
 try {
  const answer=await call(chat.link,'session.control',{session_id:chat.live,action:`goal.${act}`});
  keepGoal(chat,answer?.control);
  told(chat);
  // Only a resume answers a `goal_resume` token.
  const message=textOf(answer?.dispatch?.message);
  if(message&&typeof answer.goal_resume==='string'&&!await goalGoesOn(chat,message,answer.goal_resume)) return {state:'unreachable'};
  return {state:'done',goal:chat.goal};
 } catch { return {state:'unreachable'}; }
}
