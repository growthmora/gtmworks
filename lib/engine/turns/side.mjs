import { onlyWaits } from '../../holding-wait.mjs';
import { sessionIdLike } from '../sessions.mjs';
import { held } from '../../open-turns.mjs';
import { chatOf, keep, newChat, textOf } from './chats.mjs';
import { add } from './events.mjs';
import { call, NotSent, Refused } from './socket.mjs';
import { asksFor } from './told.mjs';

// Side tasks (#1502, #1753): /btw and /bg on their own methods, and what runs beside the session for /agents.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// The side tasks of a Conversation (#1502; docs/engine-probes/conversation-socket.md lines 17.x), run as Hermes Desktop
// runs them (use-prompt-actions/slash.ts `btw` and `background`): `/btw` with `prompt.btw`, a side question answered from
// a snapshot of the session that neither stops its Turn nor adds a row to it; `/bg` with `prompt.background`, a prompt
// run in a stored session of its own (`bg_…`), in the same profile, which a socket can resume as any session. Each answers
// its task's id at once; its answer comes later as `btw.complete` or `background.complete` on the asking session. The
// /btw answers this process heard are kept, by their task's id, only until asked for or until sideKept more came in.
const sideKept=200;
// How long a /btw is waited for: the side question is one call to the Agent's model.
const sideWait=180000;
/** @param {any} link @param {any} payload */
export function sideDone(link,payload) {
 const task=typeof payload?.task_id==='string'?payload.task_id:'';
 if(!task) return;
 link.sides??=new Map();
 const text=textOf(payload.text);
 const waiting=link.sides.get(task);
 if(typeof waiting==='function') { link.sides.delete(task); waiting(text); return; }
 link.sides.set(task,text);
 for(const old of link.sides.keys()) { if(link.sides.size<=sideKept) break; if(typeof link.sides.get(old)!=='function') link.sides.delete(old); }
}
/** The answer of a side task, heard or still to come, or null once `wait` passed. @returns {Promise<string|null>} */
function sideAnswer(link,task,wait) {
 link.sides??=new Map();
 const heard=link.sides.get(task);
 if(typeof heard==='string') { link.sides.delete(task); return Promise.resolve(heard); }
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{ if(link.sides.get(task)===done) link.sides.delete(task); resolve(null); },wait);
  timer.unref?.();
  const done=(/** @type {string} */ text)=>{ clearTimeout(timer); resolve(text); };
  link.sides.set(task,done);
 });
}
// An answer the Engine's side agent ended in error is worded `error: <reason>` (_spawn_side_agent).
const sideFailed=/^error: /;

// A /bg's session made a Conversation of its own (`follow`) has the task as its open Turn until the Engine says the task
// is done (`background.complete`): its page follows it as any Turn, the Agent working, and reads the session at its end;
// its row in the list shows it working. Only the Turn's start and its end are told: the side agent's steps and words come
// on no session this socket holds. The task is kept apart from the session's own Turns (`background`), so a person who
// opens the Conversation meanwhile, to send or to run a command, leaves it followed; nothing stops it (the Engine has no
// stop for a side task on its socket), so its view says so (`background`) and the page offers no Stop.
// A socket that closes is no end (#1757): the session that asked is kept followed through its resume, where the end comes
// live or in the events it replays (probe 17.35 to 17.39); only a session that can no longer be resumed ends its tasks as
// not known (`backgroundLost`), never as done.
function backgroundTurn(link,{conversation,parent,task,person}) {
 link.backgrounds??=new Map();
 const parentChat=chatOf(parent);
 const chat=chatOf(conversation)??{...newChat(conversation,link,parentChat?.profile??''),stored:task};
 chat.background=task;
 chat.backgroundParent=parent;
 // The parent session is the one the Engine's end comes on: the holder keeps it attached while its task runs, so a
 // socket that drops is opened again and the end is heard (live, or in the events a resume plays back; probe 17.35 to
 // 17.39).
 if(parentChat) { parentChat.backgrounds??=new Set(); parentChat.backgrounds.add(task); }
 const of=held.of.get(parent); if(of) held.of.set(conversation,of);
 link.backgrounds.set(task,conversation);
 keep(conversation,chat);
 asksFor(chat,task,person);
 add(chat,{turn:task,kind:'turn',at:Date.now()});
 if(link.backgroundsEnded?.delete(task)) backgroundDone(link,task);
}
export function backgroundDone(link,task) {
 const conversation=link.backgrounds?.get(task);
 // One that ends before its task is named here (the answer to prompt.background read after it) is kept for its naming.
 if(!conversation) {
  if(!task) return;
  link.backgroundsEnded??=new Set(); link.backgroundsEnded.add(task);
  for(const old of link.backgroundsEnded) { if(link.backgroundsEnded.size<=sideKept) break; link.backgroundsEnded.delete(old); }
  return;
 }
 endBackground(link,task,conversation,'done');
}
/** A task whose end this process can no longer hear: its Turn ends not known, not done (#1757). */
function backgroundLost(link,task) {
 const conversation=link.backgrounds?.get(task);
 if(conversation) endBackground(link,task,conversation,'unknown','unfollowed');
}
/** Every task a Conversation asked from this session, ended not known (#1757): the session can no longer be resumed. */
export function backgroundsLost(chat) {
 for(const task of [...(chat.backgrounds??[])]) backgroundLost(chat.link,task);
 chat.backgrounds?.clear();
}
/** @param {any} link @param {string} task @param {string} conversation @param {'done'|'unknown'} outcome @param {string} [cause] */
function endBackground(link,task,conversation,outcome,cause) {
 link.backgrounds.delete(task);
 const chat=chatOf(conversation);
 const parent=chatOf(chat?.backgroundParent);
 parent?.backgrounds?.delete(task);
 if(chat?.background!==task) return;
 chat.background=null;
 chat.backgroundParent=null;
 add(chat,{turn:task,kind:'end',outcome,...(cause?{cause}:{})});
}
/** The /bg task a Conversation's open Turn is, while it runs. @param {string} conversation @returns {string|null} */
export const backgroundOf=conversation=>chatOf(conversation)?.background??null;

/**
 * A side task run in the Conversation's session (#1502): `background`, a prompt in a background session of its own,
 * answered at once with that session's stored id; `btw`, a side question, answered with its answer when it comes within
 * `wait` (`asking` past it). The gate checked the command first (lib/engine-commands.mjs).
 * @param {{conversation:string,kind:'background'|'btw',text:string,follow?:string|null,person?:string,wait?:number}} side `person`: who asked, told when a background task they follow ends (#5081)
 * @returns {Promise<{state:'background',session:string}|{state:'answered',text:string}|{state:'asking'}|{state:'refused',message:string}|{state:'notOpen'|'unreachable'|'unknown'}>}
 */
export async function runSide({conversation,kind,text,follow=null,person,wait=sideWait}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 let task='';
 try { task=textOf((await call(chat.link,kind==='background'?'prompt.background':'prompt.btw',{session_id:chat.live,text}))?.task_id); }
 catch(error) {
  if(error instanceof Refused) return {state:'refused',message:error.message};
  if(error instanceof NotSent) return {state:'unreachable'};
  // Asked and not answered: the side task may run all the same, so it is never asked again on its own.
  return {state:'unknown'};
 }
 if(!sessionIdLike.test(task)) return {state:'unknown'};
 if(kind==='background') { if(follow) backgroundTurn(chat.link,{conversation:follow,parent:conversation,task,person}); return {state:'background',session:task}; }
 const answer=await onlyWaits(sideAnswer(chat.link,task,wait));
 if(answer===null) return {state:'asking'};
 return sideFailed.test(answer)?{state:'refused',message:answer.replace(sideFailed,'')}:{state:'answered',text:answer};
}

/**
 * What runs beside the Conversation's session now (#1502, `/agents`), read as Hermes Desktop reads it
 * (slash-desktop-commands.ts `agents`): its sub-agents (`subagent.list`), each with its goal, its state and how many tools
 * it called, and its background processes still running (`process.list`), each by its command.
 * @param {{conversation:string}} read
 * @returns {Promise<{state:'agents',agents:{goal:string,status:string,tools:number,depth:number}[],processes:{command:string}[]}|{state:'notOpen'|'unreachable'}>}
 */
export async function readAgents({conversation}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 try {
  const [agents,running]=await Promise.all([call(chat.link,'subagent.list',{session_id:chat.live}),call(chat.link,'process.list',{session_id:chat.live})]);
  const rows=(/** @type {unknown} */ list)=>Array.isArray(list)?list.filter(row=>row&&typeof row==='object'):[];
  return {state:'agents',
   agents:rows(agents?.subagents).map(row=>({goal:textOf(row.goal)||textOf(row.subagent_id),status:textOf(row.status)||'running',tools:Number(row.tool_count)>0?Number(row.tool_count):0,depth:Number(row.depth)>1?Math.floor(Number(row.depth)):1})),
   processes:rows(running?.processes).filter(row=>!row.status||row.status==='running').map(row=>({command:textOf(row.command)}))};
 } catch { return {state:'unreachable'}; }
}
