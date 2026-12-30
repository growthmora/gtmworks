import { effortDefault, knownEffort, levelsOf, nearestLevel } from '../../engine-effort.mjs';
import { readSavedConfig } from '../config.mjs';
import { readOffered, readOwnProfile, seenLevels } from '../models.mjs';
import { readSessionRuntime, readSessionTip } from '../sessions.mjs';
import { chatOf } from './chats.mjs';
import { attached, optionsOf } from './options.mjs';
import { takeMoved } from './model.mjs';
import { oneSubmit, turnRuns } from './send.mjs';
import { call, Refused } from './socket.mjs';

// The model and the thinking level of one Conversation (#5604, ADR 0111): read from the Engine's session and picked on it with the
// Engine's own `config.set`, never on the Agent's profile and never kept by gtmworks. Who may do it is the route's to say.
// What the pinned Engine does with a pick, and why each step below is there: docs/engine-probes/conversation-choice.md.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** @typedef {{model:string|null,provider:string|null,effort:string}} Runs what a session, or its Agent, runs on */
/** `levels`: the thinking levels its model takes, left out while the Engine has not said; `agent`: what its Agent is set to.
 * @typedef {Runs&{levels?:string[],agent?:Runs}} Choice */

/** The Agent's own thinking level: its profile's, Medium where it says none (lib/engine-effort.mjs). Null when unread.
 * @param {any} connection @returns {Promise<string|null>} */
async function agentLevel(connection) {
 const saved=await readSavedConfig(connection);
 if(saved.state!=='found') return null;
 const kept=/** @type {any} */(saved.config)?.agent?.reasoning_effort;
 return kept===false?'none':knownEffort(kept)??effortDefault;
}

/**
 * What the Conversation runs on, read from its stored session, so no session is opened for it: a session given no level thinks as
 * its Agent is set to. With `agent`, what "Use the Agent's default" would put it back to, too; with `tell`, a move off a model that
 * was gone which no send has told (`moved`).
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{conversation:string,session:string,agent?:boolean,tell?:boolean}} asked
 * @returns {Promise<{state:'found',choice:Choice,moved?:import('./model.mjs').Moved}|{state:'notOpen'|'unreachable'}>}
 */
export async function readChoice(connection,{conversation,session,agent=false,tell=false}) {
 const chat=chatOf(conversation);
 // A session the Engine summed up goes on in another one: the row is the one its next Turn is written to.
 const tip=chat?.attached&&chat.stored?{state:'found',session:chat.stored}:await readSessionTip(connection,session);
 if(tip.state!=='found') return {state:tip.state==='missing'?'notOpen':'unreachable'};
 const [runs,own]=await Promise.all([readSessionRuntime(connection,tip.session),agent?readOwnProfile(connection).catch(()=>null):null]);
 if(runs.state!=='found') return {state:runs.state==='missing'?'notOpen':'unreachable'};
 const level=agent||!runs.effort?await agentLevel(connection):null;
 if(!runs.effort&&!level) return {state:'unreachable'};
 const provider=runs.provider??(own?.current&&own.current.model===runs.model?own.current.provider:runs.billed);
 const levels=seenLevels(connection,provider,runs.model);
 return {state:'found',...(tell&&chat?takeMoved(chat):{}),choice:{model:runs.model,provider,effort:runs.effort??/** @type {string} */(level),...(levels?{levels}:{}),
  ...(own?.current&&level?{agent:{...own.current,effort:level}}:{})}};
}

// How long a pick waits for the Engine to build the agent of a session just opened, 5 to 8 seconds on a machine at rest.
export const agentBuild={asks:50,wait:400};
/** Whether the session's agent is built: until then a level or a model given to it is answered as set and then dropped.
 * @param {any} chat */
async function built(chat) {
 for(let ask=1;ask<=agentBuild.asks;ask++) {
  if(ask>1) await new Promise(resolve=>{ setTimeout(resolve,agentBuild.wait).unref?.(); });
  // Refused, it counted what a built agent holds, and could not.
  const counted=await call(chat.link,'session.context_breakdown',{session_id:chat.live}).catch(error=>{ if(error instanceof Refused) return {context_max:1}; throw error; });
  if(counted?.context_max>0) return true;
 }
 return false;
}

/** @typedef {{state:'saved',choice:Choice,options:object}|{state:'refused',why?:string}|{state:'invalid'|'notOffered'|'levelNotOffered'|'running'|'notOpen'|'unreachable'}} Chosen */
/**
 * One pick on the Conversation's session alone, for its next Turn: a model, with the level kept or the nearest the model takes; a
 * thinking level; or its Agent's default, both at once. Refused while a Turn runs or waits to begin (`running`): the Engine would
 * put a model off to the next Turn and a level into the one that runs.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{conversation:string,session:string,of?:{company:string,agent:string},key:'model'|'effort'|'default',value?:unknown,offered:import('../models.mjs').Offered}} asked
 * @returns {Promise<Chosen>}
 */
export async function choose(connection,{conversation,session,of,key,value,offered}) {
 const pick=key==='model'?pairOf(value):null; const level=key==='effort'?knownEffort(value):null;
 if(key==='model'&&!pick||key==='effort'&&!level) return {state:'invalid'};
 const held=chatOf(conversation); if(held&&turnRuns(held)) return {state:'running'};
 const [chat,now,models]=await Promise.all([attached(connection,conversation,session,of).catch(()=>null),readChoice(connection,{conversation,session,agent:true}),
  key==='default'?null:readOffered(connection,key==='model'?offered:rows=>rows)]);
 if(!chat) return {state:'notOpen'};
 if(now.state!=='found') return {state:now.state};
 if(key!=='default'&&!models) return {state:'unreachable'};
 /** @type {Choice} */ let next; /** @type {[string,string][]} */ let writes;
 if(pick) {
  const row=models?.find(each=>each.provider===pick.provider&&each.model===pick.model);
  if(!row) return {state:'notOffered'};
  // The level goes with the model: a switch without it puts the session back on its profile's. A model without reasoning is given
  // none, so the stored session says so before any list is read; the level then starts from the Agent's again.
  const from=seenLevels(connection,now.choice.provider,now.choice.model)?.length===0?now.choice.agent?.effort??effortDefault:now.choice.effort;
  const effort=nearestLevel(from,row.levels)??'none';
  next={...pick,effort,levels:row.levels}; writes=[['model',`${pick.model} --provider ${pick.provider} --session --reasoning ${effort}`]];
 } else if(level) {
  const levels=models?.find(each=>each.provider===now.choice.provider&&each.model===now.choice.model)?.levels??levelsOf(null);
  if(!levels.includes(level)) return {state:'levelNotOffered'};
  next={model:now.choice.model,provider:now.choice.provider,effort:level,levels}; writes=[['reasoning',level]];
 } else {
  const agent=now.choice.agent; if(!agent) return {state:'unreachable'};
  const levels=seenLevels(connection,agent.provider,agent.model);
  // The Engine takes a reset with no flag, and has none for the level.
  next={...agent,...(levels?{levels}:{})}; writes=[['model','reset'],['reasoning',agent.effort]];
 }
 try {
  // An agent that cannot be built, its Provider's key gone, takes another model all the same, and is built on it.
  const ready=await built(chat); if(!ready&&!pick) return {state:'unreachable'};
  return await oneSubmit(chat,async()=>{
   if(turnRuns(chat)) return {state:'running'};
   for(const [name,given] of writes) {
    const answer=await call(chat.link,'config.set',{session_id:chat.live,key:name,value:given,...(name==='model'?{confirm_expensive_model:true}:{})});
    if(answer?.confirm_required===true) return {state:'refused',why:whyOf(answer.confirm_message)};
   }
   if(!ready) { const kept=await readSessionRuntime(connection,chat.stored); if(kept.state!=='found'||kept.model!==next.model) return {state:'unreachable'}; }
   if(next.model) chat.model=next.model;
   if(next.provider) chat.provider=next.provider;
   chat.reasoningEffort=next.effort; takeMoved(chat);
   return {state:'saved',choice:next,options:optionsOf(chat)};
  });
 } catch(error) { return error instanceof Refused?{state:'refused',why:whyOf(error.message)}:{state:'unreachable'}; }
}
/** The model the Conversation's Turns were to run on where one was set on its session, by a pick or a move; null where it runs on its
 * Agent's. A Fallback model that answered instead is not on the row. @param {any} connection @param {{conversation:string}} asked */
export async function readPicked(connection,{conversation}) {
 const stored=chatOf(conversation)?.stored; const runs=stored?await readSessionRuntime(connection,stored):null;
 return runs?.state==='found'&&runs.provider&&runs.model?{provider:runs.provider,model:runs.model}:null;
}
/** The Engine's own words for a refusal, as one line. @param {unknown} words */
const whyOf=words=>String(words??'').replace(/\s+/g,' ').trim().slice(0,300);
/** `provider/model` as the page names a model; null for what is no such pair. @param {unknown} value */
function pairOf(value) {
 const found=typeof value==='string'?/^([^/\s]{1,100})\/(\S{1,200})$/.exec(value):null;
 return found?{provider:found[1],model:found[2]}:null;
}
