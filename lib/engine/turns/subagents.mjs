import { cleanPreview, stepTool } from '../sessions.mjs';
import { subagentId } from '../../turn-cards.mjs';
import { chatOf, shelfMoved } from './chats.mjs';

// The sub-agents a Turn handed work to (#1488, #1753), as their views and as a read that follows them.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{id:string,goal:string,state:'working'|'done'|'failed'|'stopped',lines:{tool:string,preview:string|null}[],count:number,seconds?:number,summary?:string}} SubagentView */
/** A sub-agent as the shelf above the box draws it (#5412). `since`: when it started (ms), null when this process did not
 * hear it start and the Engine's list did not say. `last`: the tool it called last when its Steps were not heard.
 * @typedef {Omit<SubagentView,'summary'|'seconds'>&{since:number|null,seconds:number|null,last:string|null}} ShelfSubagent */

// A sub-agent a Turn handed work to (#1488; the probe's section 8, lines 16.1 to 16.5): its events come on the Conversation's session, most
// of them after the Turn ended, and are kept here by the sub-agent's own id, as one view of it: its goal, the Steps it
// made (`lines`, the newest keptLines of them, `count` in all), and how it ended. Its thinking and its progress lines are
// not kept: the progress repeats its Steps.
const keptLines=200;
// Sub-agents kept for a Conversation: past this many, those that ended are let go, the oldest first.
const keptSubagents=50;
// Whether a Conversation has a sub-agent working: its session is followed on the socket as one with a Turn open is.
export const subagentWorking=chat=>[...chat.subs.values()].some(sub=>sub.state==='working');
// One event of a sub-agent, kept in its view. The Engine names how it ended (`status`): completed, else failed, or
// interrupted when its Turn's stop reached it.
export function subagentHeard(chat,type,payload) {
 const id=typeof payload.subagent_id==='string'&&subagentId.test(payload.subagent_id)?payload.subagent_id:null;
 if(!id||!['subagent.spawn_requested','subagent.start','subagent.tool','subagent.complete'].includes(type)) return;
 let sub=chat.subs.get(id); const made=!sub;
 if(!sub) {
  sub=kept(chat,id,payload.goal);
  // Heard as it happens, its start is now; one played back started at a time not known here.
  if(!chat.replaying) sub.since=Date.now();
  // One that starts or ends is the shelf's to tell; its Steps are not (#3891, #5412).
  shelfMoved(chat);
 }
 if(type==='subagent.tool') {
  const tool=typeof payload.tool_name==='string'?payload.tool_name:'';
  if(!stepTool(tool)) return;
  sub.lines=[...sub.lines,{tool,preview:cleanPreview(payload.tool_preview)}].slice(-keptLines); sub.heard++; sub.count=Math.max(sub.count,sub.heard);
 } else if(type==='subagent.complete') {
  const status=String(payload.status??'');
  if(sub.state==='working') shelfMoved(chat);
  sub.state=status==='completed'?'done':status==='interrupted'?'stopped':'failed';
  const seconds=Number(payload.duration_seconds);
  if(Number.isFinite(seconds)&&seconds>=0) sub.seconds=Math.round(seconds);
  if(typeof payload.summary==='string'&&payload.summary.trim()) sub.summary=payload.summary.toWellFormed().trim().slice(0,2000);
  // The Turns begun so far: the Engine's Turn that answers the result is one begun after.
  if(!subagentWorking(chat)) chat.subsEndedAt=chat.turnsBegun??0;
 } else if(!made&&(type==='subagent.spawn_requested'||sub.state!=='working')) return;
 chat.subsSeen++;
 for(const listener of chat.listeners) listener();
}
// A sub-agent's view made and kept, the oldest ended ones let go past keptSubagents. `heard`: the Steps heard here;
// `count` also holds the Engine's own number, which counts those not heard. `listed`: the Engine's list has named it.
function kept(chat,id,goal) {
 const sub={id,goal:typeof goal==='string'?goal.toWellFormed().slice(0,4000):'',state:'working',lines:[],count:0,heard:0,since:null,last:null,listed:false,unlisted:false,seq:0};
 chat.subs.set(id,sub);
 for(const [old,held] of chat.subs) { if(chat.subs.size<=keptSubagents) break; if(held.state!=='working') chat.subs.delete(old); }
 return sub;
}
/** The Engine's own list of the sub-agents working on the chat (`subagent.list`, #5412; docs/engine-probes/
 * conversation-socket.md section 26), joined with the views by their ids: it says when each started, how many tools it
 * called and the last one, and still names one whose view this process lost. One it named before and names no longer,
 * whose end was not heard, is left off the shelf. @param {any} chat @param {unknown} rows */
export function subagentsListed(chat,rows) {
 const listed=new Set(); let made=false;
 for(const row of Array.isArray(rows)?rows:[]) {
  const id=typeof row?.subagent_id==='string'&&subagentId.test(row.subagent_id)?row.subagent_id:null;
  if(!id) continue;
  listed.add(id);
  let sub=chat.subs.get(id);
  if(!sub) { sub=kept(chat,id,row.goal); made=true; }
  if(sub.state!=='working') continue;
  const started=Number(row.started_at); const count=Number(row.tool_count); const last=typeof row.last_tool==='string'?row.last_tool:'';
  if(Number.isFinite(started)&&started>0) sub.since=Math.round(started*1000);
  if(Number.isSafeInteger(count)&&count>sub.count) sub.count=count;
  if(stepTool(last)) sub.last=last;
  sub.listed=true;
 }
 for(const sub of chat.subs.values()) sub.unlisted=sub.listed&&sub.state==='working'&&!listed.has(sub.id);
 if(made) { chat.subsSeen++; for(const listener of chat.listeners) listener(); }
}
/** The chat's sub-agents as its shelf draws them, the oldest first. @param {any} chat @returns {ShelfSubagent[]} */
export const shelfSubagents=chat=>[...chat.subs.values()].filter(sub=>!sub.unlisted).map(sub=>({id:sub.id,goal:sub.goal,state:sub.state,lines:[...sub.lines],count:sub.count,since:sub.since,seconds:sub.seconds??null,last:sub.last}));

// The sub-agents still working on a session this process can no longer follow (its socket gave up, or the Conversation
// moved to another session or Engine) are let go of, views and all: the session's record (its async_delegation_complete
// row) then says how each ended.
export function subagentsLost(chat) {
 let changed=false;
 for(const sub of chat.subs.values()) if(sub.state==='working') { chat.subs.delete(sub.id); changed=true; }
 if(changed) { chat.subsSeen++; for(const listener of chat.listeners) listener(); }
}
/** The Conversation's sub-agents as this process keeps their views, the oldest first: none when it keeps none.
 * @param {string} conversation @returns {SubagentView[]} */
export const subagents=conversation=>[...(chatOf(conversation)?.subs.values()??[])].map(({heard:_heard,since:_since,last:_last,listed:_listed,unlisted:_unlisted,seq:_seq,...sub})=>({...sub,lines:[...sub.lines]}));

/**
 * The Conversation's sub-agents, all of their views each time one changes, until none works or `signal` ends the read:
 * the first at once, the last once every one ended.
 * @param {string} conversation @param {AbortSignal} signal @returns {AsyncGenerator<SubagentView[]>}
 */
export async function* followSubagents(conversation,signal) {
 let seen=-1; let watched=false;
 for(;;) {
  const chat=chatOf(conversation);
  const now=chat?.subsSeen??0;
  if(now!==seen) {
   seen=now; const views=subagents(conversation); yield views;
   if(views.some(sub=>sub.state==='working')) watched=true;
   else { if(watched) await turnBegun(conversation,signal); return; }
  }
  if(signal.aborted) return;
  // A minute with no change ends the read, so the page reads its session again: a sub-agent whose end this process
  // missed (a drop whose replay no longer held it) is ended there.
  const quiet=await new Promise(resolve=>{
   const listeners=chat?.listeners??null;
   const done=(timedOut=false)=>{ listeners?.delete(woken); signal.removeEventListener('abort',woken); clearTimeout(timer); resolve(timedOut); };
   const woken=()=>done(false);
   const timer=setTimeout(()=>done(true),quietMost);
   listeners?.add(woken); signal.addEventListener('abort',woken,{once:true});
   if((chatOf(conversation)?.subsSeen??0)!==seen) woken();
  });
  if(signal.aborted||quiet&&(chatOf(conversation)?.subsSeen??0)===seen) return;
 }
}
const quietMost=60000;

// Once the sub-agents a read watched work ended, the Engine answers their result in a Turn of its own (line 16.4): the
// read ends once that Turn began, so the page that reads on finds it open, or after turnWait when none begins.
const turnWait=30000;
// It is told by the Turns begun since the last sub-agent ended, so a Turn of the person's open then is not it, and one
// that began and ended while the read was away still is.
async function turnBegun(conversation,signal) {
 const chat=chatOf(conversation);
 const begun=()=>(chat.turnsBegun??0)>(chat.subsEndedAt??0);
 if(!chat||begun()||signal.aborted) return;
 await new Promise(resolve=>{
  const done=()=>{ if(!begun()&&!signal.aborted&&Date.now()<until) return; chat.listeners.delete(done); signal.removeEventListener('abort',done); clearTimeout(timer); resolve(undefined); };
  const until=Date.now()+turnWait;
  const timer=setTimeout(()=>{ chat.listeners.delete(done); signal.removeEventListener('abort',done); resolve(undefined); },turnWait);
  chat.listeners.add(done); signal.addEventListener('abort',done,{once:true});
 });
}
