import { reachable } from '../wire.mjs';
import { movedAway } from '../../holding.mjs';
import { chatOf, textOf } from './chats.mjs';
import { resumesGoal } from './goal-gates.mjs';
import { turnBusy } from './send.mjs';
import { gateStays, goalGoesOn } from './shelf.mjs';
import { call, linkOf, NotSent, ready, Refused } from './socket.mjs';

// Commands and Skills (#1490, #1753): the catalogue "/" offers, read from the session, and one run in it.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// The commands and Skills of a Conversation's session (#1490, docs/engine-probes/conversation-socket.md section 5), in
// gtmworks's words: the built-in commands with their category, the aliases that name them, the Agent's Skills with the
// Engine's own count of their use, and a plugin's commands. A Conversation whose session this process does not hold yet
// is read on its Agent's profile, as Hermes Desktop reads a draft's. Read each time "/" opens. The Engine may answer the
// catalogue it had and rebuild it behind that answer (#5068), so an answer carries which one it is (`version`), and the
// open list is read again once the Engine says it changed (`commandsMoved`). Nothing is kept: the gate (lib/engine-commands.mjs) filters it before any page gets it.
/** @typedef {import('../../engine-commands.mjs').Catalogue} Catalogue */
/** @param {{address:string,key:string,managementAddress?:string,profile:string}} connection @param {{conversation:string|null}} read
 * @returns {Promise<{state:'read',catalogue:Catalogue,version:string}|{state:'unreachable'}>} */
export async function readCommands(connection,{conversation}) {
 if(!reachable(connection)) return {state:'unreachable'};
 const link=linkOf(connection);
 if(!await ready(link)) return {state:'unreachable'};
 // No Conversation (a draft, or one not the caller's): the profile's catalogue, never a held session's.
 const chat=conversation?chatOf(conversation):null;
 const held=chat?.attached&&chat.link===link?{session_id:chat.live}:{profile:connection.profile};
 // Taken before the Engine is asked: a change told while it answers may not be in the answer.
 const version=link.catalogue;
 try { return {state:'read',catalogue:catalogueOf(await call(link,'commands.catalog',held)),version}; }
 catch { return {state:'unreachable'}; }
}
// How long an open list's wait is held before its page asks again: under the time the install's proxy waits (60 s).
const waitMost=20000;
/** Whether the Engine's commands and Skills are others than those of `since` (a `version` readCommands gave), told as soon as
 * they are; false once `wait` has passed, the asker left (`signal`) or this process gave what it holds. An Engine that cannot
 * be reached is told as moved: the read that follows says so.
 * @param {{address:string,key:string,managementAddress?:string}} connection @param {{since:string,signal:AbortSignal,wait?:number}} asked @returns {Promise<boolean>} */
export async function commandsMoved(connection,{since,signal,wait=waitMost}) {
 if(!reachable(connection)) return true;
 const link=linkOf(connection);
 if(!await ready(link)||link.catalogue!==since) return true;
 const leaving=[signal,movedAway()];
 if(leaving.some(each=>each.aborted)) return false;
 return new Promise(resolve=>{
  const end=(/** @type {boolean} */ moved)=>{ clearTimeout(timer); link.catalogueWaits.delete(wake); for(const each of leaving) each.removeEventListener('abort',left); resolve(moved); };
  const wake=()=>end(true); const left=()=>end(false);
  const timer=setTimeout(left,wait); link.catalogueWaits.add(wake);
  for(const each of leaving) each.addEventListener('abort',left,{once:true});
 });
}
/** What can follow the command a person typed (#1509, A38): the Engine's own completion of the words up to the caret
 * (`complete.slash`, docs/engine-probes/conversation-socket.md part 14, lines 21.x), read on the Conversation's held session or,
 * for a draft, its Agent's profile, as `readCommands` reads the catalogue. `from` is where an item's `text` takes the
 * typed words' place. Nothing is kept: the gate (lib/engine-commands.mjs argumentsFor) filters it before any page gets it.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection @param {{conversation:string|null,text:string}} asked
 * @returns {Promise<{state:'read',items:{text:string,description:string}[],from:number}|{state:'unreachable'}>} */
export async function completeCommand(connection,{conversation,text}) {
 if(!reachable(connection)) return {state:'unreachable'};
 const link=linkOf(connection);
 if(!await ready(link)) return {state:'unreachable'};
 const chat=conversation?chatOf(conversation):null;
 const held=chat?.attached&&chat.link===link?{session_id:chat.live}:{profile:connection.profile};
 try {
  const answer=/** @type {any} */(await call(link,'complete.slash',{...held,text}));
  const items=(Array.isArray(answer?.items)?answer.items:[]).filter(item=>typeof item?.text==='string')
   .map(item=>({text:item.text,description:textOf(item.meta)}));
  const from=Number.isInteger(answer?.replace_from)?answer.replace_from:text.length;
  return {state:'read',items,from};
 } catch { return {state:'unreachable'}; }
}

/** @param {any} answer @returns {Catalogue} */
function catalogueOf(answer) {
 const pairs=new Map((Array.isArray(answer?.pairs)?answer.pairs:[]).filter(pair=>Array.isArray(pair)&&typeof pair[0]==='string').map(pair=>[pair[0],textOf(pair[1])]));
 const categories=Array.isArray(answer?.categories)?answer.categories:[];
 const commands=categories.filter(category=>!['Plugin commands','User commands'].includes(category?.name))
  .flatMap(category=>(Array.isArray(category?.pairs)?category.pairs:[]).filter(pair=>typeof pair?.[0]==='string').map(pair=>({name:pair[0],category:textOf(category.name),description:textOf(pair[1])})));
 const names=new Set(commands.map(command=>command.name));
 const canon=answer?.canon&&typeof answer.canon==='object'?answer.canon:{};
 const aliases=Object.fromEntries(Object.entries(canon).filter(([alias,name])=>typeof name==='string'&&names.has(name)&&alias!==name.toLowerCase()));
 const skillsOf=answer?.skills&&typeof answer.skills==='object'?answer.skills:{};
 const skills=Object.entries(skillsOf).map(([name,meta])=>({name,description:pairs.get(name)??'',usage:Number(/** @type {any} */(meta)?.usage)||0}));
 const pluginsOf=answer?.plugin_commands&&typeof answer.plugin_commands==='object'?answer.plugin_commands:{};
 const plugins=Object.entries(pluginsOf).map(([name,description])=>({name:`/${name}`,description:textOf(description)}));
 // The profile's own quick commands ("User commands"): their names keep a Skill or plugin of the same name from being
 // listed or run. An alias entry carries the target the Engine lists as its description (`alias → /goal …`), which the
 // gate resolves and checks by the Role rules; a shell entry carries no alias and stays refused (#3707).
 const quickPairs=categories.filter(category=>category?.name==='User commands').flatMap(category=>(Array.isArray(category?.pairs)?category.pairs:[]).filter(pair=>typeof pair?.[0]==='string'));
 const quick=quickPairs.map(pair=>String(pair[0]).toLowerCase());
 const quickAliases=Object.fromEntries(quickPairs.flatMap(([pairName,description])=>{
  const target=/^alias\s*(?:→|->)\s*(\/[\s\S]+)$/.exec(textOf(description).trim());
  return target?[[String(pairName).toLowerCase(),target[1].trim()]]:[];
 }));
 return {commands,aliases,skills,plugins,quick,quickAliases};
}

/** What a command run in a Conversation answered (#1490): words to show (`output`), a message to send as its next Turn
 * (`send`: a Skill's, or a built-in that writes one, such as /plan), words to put back in the box (`prefill`: /undo, with the Engine's `notice` of what it took back),
 * another command it names (`alias`), or the Engine's refusal (`refused`, its own words).
 * @typedef {{state:'output',output:string}|{state:'send',message:string,display:string,notice:string}|{state:'prefill',text:string,notice:string}|{state:'alias',target:string}|{state:'refused',message:string,code?:number}|{state:'notOpen'|'unreachable'|'unknown'}} CommandAnswer */

/** What the Engine's directive says, in a private Conversation or a Team chat (team-command.mjs). @param {any} result @returns {CommandAnswer} */
export function directiveOf(result) {
 if(result&&typeof result==='object'&&typeof result.type==='string') {
  if(result.type==='skill'||result.type==='send') return textOf(result.message).trim()?{state:'send',message:textOf(result.message),display:textOf(result.display),notice:textOf(result.notice)}:{state:'refused',message:''};
  if(result.type==='prefill') return {state:'prefill',text:textOf(result.message),notice:textOf(result.notice)};
  if(result.type==='alias') return {state:'alias',target:textOf(result.target)};
  return {state:'output',output:workerWords(result.output)};
 }
 return {state:'output',output:workerWords(result?.output)};
}
// A command the Engine runs in its slash worker (a CLI of its own) may begin with the worker's progress line, "⏳ Processing
// skills command..." (probe lines 17.25 to 17.34): it says nothing once the answer is in, so it is not shown.
/** @param {unknown} output */
const workerWords=output=>textOf(output).replace(/^⏳ Processing [\w-]+ command\.\.\.\n?/,'');

/** Whether a command is not to be asked of the Engine now (#5574). /moa's model is for the next Turn to end, so one asked for
 * while another Turn runs, or waits, is spent on that one: the message is answered without it, and a Turn that was summed up
 * has the messages its summary replaced back in the session. While the events the socket missed are asked for (`buffer`), a
 * Turn the Engine runs may not be known here yet, so it waits then too. @param {{conversation:string,name:string}} run */
export function commandWaits({conversation,name}) { const chat=chatOf(conversation); return name==='/moa'&&!!chat&&(turnBusy(chat)||!!chat.buffer); }

/**
 * A built-in command run in the Conversation's session, with the Engine's own command method (`slash.exec`); a Skill or
 * a plugin's command (`dispatch`) with the one Hermes Desktop sends them with (`command.dispatch`). The gate checked it
 * first (lib/engine-commands.mjs): nothing here decides who may run what.
 * `skill`: a Skill's dispatch, which only builds its message, so a lost answer may be asked again.
 * @param {{conversation:string,name:string,arg:string,dispatch?:boolean,skill?:boolean}} run @returns {Promise<CommandAnswer>}
 */
export async function runCommand({conversation,name,arg,dispatch=false,skill=false}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 // As before a message (send.mjs oneSubmit); /goal resume begins a Turn too, and never one of a goal whose gate stays.
 if(resumesGoal(name,arg)) { if(await gateStays(chat)) return {state:'unreachable'}; }
 else if(chat.gating) await chat.gating;
 // Refused as the Engine refuses a command it does not run while a Turn does, with its code.
 if(commandWaits({conversation,name})) return {state:'refused',message:'session busy',code:4009};
 try {
  const result=dispatch?await call(chat.link,'command.dispatch',{session_id:chat.live,name:name.replace(/^\//,''),arg})
   :await call(chat.link,'slash.exec',{session_id:chat.live,command:`${name.replace(/^\//,'')}${arg?` ${arg}`:''}`});
  // A goal resumed by its command (`/goal resume`) goes on as the shelf's Resume does: its message is the Engine's own
  // instructions, never one to send as the person's.
  if(typeof result?.goal_resume==='string'&&textOf(result.message)) return await goalGoesOn(chat,textOf(result.message),result.goal_resume)
   ?{state:'output',output:textOf(result.notice)}:{state:'unreachable'};
  return directiveOf(result);
 } catch(error) {
  // The Engine's code goes with its words: a session busy with a Turn (4009) is worded for the person (#1509).
  if(error instanceof Refused) return {state:'refused',message:error.message,...(typeof error.code==='number'?{code:error.code}:{})};
  // Never sent (the socket was already closing): nothing ran, so it may be asked again.
  if(error instanceof NotSent) return {state:'unreachable'};
  // Asked and not answered: a built-in or a plugin's command may have run (a /cron made, a /title set, a plugin's
  // handler), so it is `unknown`, never run again on its own. A Skill's command.dispatch only builds its message.
  return {state:skill?'unreachable':'unknown'};
 }
}
