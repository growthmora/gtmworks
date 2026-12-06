import { cleanPreview, stepTool } from '../sessions.mjs';
import { subagentId } from '../../turn-cards.mjs';
import { chatOf } from './chats.mjs';

// The sub-agents a Turn handed work to (#1488, #1753), as their views and as a read that follows them.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{id:string,goal:string,state:'working'|'done'|'failed'|'stopped',lines:{tool:string,preview:string|null}[],count:number,seconds?:number,summary?:string}} SubagentView */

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
  sub={id,goal:typeof payload.goal==='string'?payload.goal.toWellFormed().slice(0,4000):'',state:'working',lines:[],count:0};
  chat.subs.set(id,sub);
  for(const [old,kept] of chat.subs) { if(chat.subs.size<=keptSubagents) break; if(kept.state!=='working') chat.subs.delete(old); }
 }
 if(type==='subagent.tool') {
  const tool=typeof payload.tool_name==='string'?payload.tool_name:'';
  if(!stepTool(tool)) return;
  sub.lines=[...sub.lines,{tool,preview:cleanPreview(payload.tool_preview)}].slice(-keptLines); sub.count++;
 } else if(type==='subagent.complete') {
  const status=String(payload.status??'');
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
export const subagents=conversation=>[...(chatOf(conversation)?.subs.values()??[])].map(sub=>({...sub,lines:[...sub.lines]}));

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
