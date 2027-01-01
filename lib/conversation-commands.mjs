import { randomUUID } from 'node:crypto';
import { agentEngine, standingWork } from './engine/handle.mjs';
import { argumentsFor, beginsCommand, commandsFor, firstWord, helpWords, readableBy, typedCommand } from './engine-commands.mjs';
import { commandInvocationText, personsMessage, writesMessage } from './skill-invocation.mjs';
import { standingTurn } from './standing-turn.mjs';
import { withCarried } from './carried-boards.mjs';
import { carriedFor } from './carried-check.mjs';
import { logTurnFallback, offerOf, openTurnSession, unsent } from './conversation-start.mjs';
import { pauseByCommand } from './agent-pauses.mjs';
import { recordConversationWriter } from './conversation-writers.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { copiesWithheld } from './library-attachments.mjs';
import { checkReferences, letImagesGo, oneSendAtATime, prepareReferences, referenceEngine, referenceRefusals, referenceStatus, toolsOf, withStaged, workEntries } from './conversation-references.mjs';

// "/" in a private Conversation (#1490, ADR 0046 items 5 and 6): the commands and Skills a person may run there, and one
// of them run. The page names a Conversation and what was typed; this checks the person, their Role and that the
// Conversation is theirs, reads the Engine's catalogue from the socket gtmworks holds (lib/engine/turns.mjs), and filters
// it through the written Roles (lib/engine-commands.mjs) before anything reaches the page or the Engine. The page never
// gets the Engine's whole catalogue, and no method name or frame passes through from it. Nothing is stored: a command's
// words are shown once in the person's page, as Hermes Desktop shows them, and a Skill's run is the Conversation's next
// Turn, which the Engine keeps. A chat with no message sent yet lists and runs them too (#4828), but those with nothing to
// act on there (`fresh`, lib/engine-commands.mjs).

/** @typedef {import('./engine-commands.mjs').Catalogue} Catalogue */
/** @typedef {{commands:{name:string,description:string}[],skills:{name:string,description:string,usage:number}[],plugins:{name:string,description:string}[]}} CommandList */
const none=/** @type {CommandList} */({commands:[],skills:[],plugins:[]});

/** The person's Role in the Company, read now (members.role), or null. @param {any} db @param {string} company @param {string} person */
export async function roleOf(db,company,person) {
 const {data}=await db.from('members').select('role').eq('company_id',company).eq('person_id',person).is('removed_at',null).maybeSingle();
 return typeof data?.role==='string'?data.role:null;
}

// The Agent of the Conversation: its own row's, read as the person (so only theirs), else, for a Conversation whose
// first message is not sent yet, the Agent the page names, else the main Agent. agentEngine checks the person sees it.
/** @param {any} db @param {{company:string,conversation:string,person:string,agent?:string}} at */
async function agentOf(db,{company,conversation,person,agent}) {
 const {data:row,error}=await db.from('conversations').select('agent_id,person_id').eq('id',conversation).eq('company_id',company).maybeSingle();
 if(error) return {agent:null,known:true,refused:true};
 if(row) {
  if(row.person_id&&row.person_id!==person) {
   const {data:admin,error:gate}=await db.rpc('is_company_owner',{c:company});
   if(gate||admin!==true) return {agent:null,known:true,refused:true};
  }
  return {agent:row.agent_id??null,known:true,others:!!row.person_id&&row.person_id!==person};
 }
 if(agent) return {agent,known:false};
 const {data:main}=await db.from('hermes_agents').select('id').eq('company_id',company).eq('is_default',true).maybeSingle();
 return {agent:main?.id??null,known:false};
}

/** The Conversation's Agent on its Engine, for a person whose Role runs commands. @param {any} db @param {{company:string,conversation:string,person:string,agent?:string}} at
 * @returns {Promise<{state:'found',role:string,engine:import('./engine/handle.mjs').ProfileEngine,agent:string,known:boolean,others?:boolean}|{state:'none'}|{state:'refused',error:string,status:number}>} */
async function engineFor(db,at) {
 const role=await roleOf(db,at.company,at.person);
 if(!role) return {state:'refused',error:'conversationNotAllowed',status:403};
 if(!roleAtLeast(role,'contributor')) return {state:'none'};
 const {agent,known,refused,others}=await agentOf(db,at);
 if(refused||!agent) return {state:'refused',error:'conversationNotFound',status:404};
 const target=await agentEngine(db,{company:at.company,agent});
 if(target.state==='missing'||target.state==='invalid') return {state:'refused',error:'conversationNotFound',status:404};
 if(target.state==='profileMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
 if(target.state!=='found') return {state:'refused',error:'conversationHermesFailed',status:502};
 return {state:'found',role,engine:target.engine,agent,known,...(others?{others}:{})};
}

/** The Engine's catalogue for the Conversation, with the person's Role. @param {any} db @param {{company:string,conversation:string,person:string,agent?:string}} at
 * @returns {Promise<{state:'read',role:string,catalogue:Catalogue,version:string,engine:import('./engine/handle.mjs').ProfileEngine,agent:string,known:boolean,others?:boolean}|{state:'none'}|{state:'refused',error:string,status:number}>} */
async function catalogueFor(db,at) {
 const found=await engineFor(db,at);
 if(found.state!=='found') return found;
 // The session a process holds is read only for the person's own Conversation; a draft one reads the profile's.
 const read=await found.engine.turns.commands({conversation:found.known?at.conversation:null});
 if(read.state!=='read') return {state:'refused',error:'conversationHermesFailed',status:502};
 return {...found,state:'read',catalogue:read.catalogue,version:read.version};
}

/**
 * What "/" lists for the person in their Conversation: the built-in commands their Role allows, the Agent's Skills and a
 * plugin's commands, read fresh each time (a Skill added to the Agent is in it with no restart). A Viewer gets none.
 * `open`, for a list still open (#5068): the `version` it was drawn from and what ends the wait. It answers once the Engine
 * says its commands or Skills changed, the person and their Role read again then, or `same` when they did not meanwhile.
 * @param {any} db @param {{company:string,conversation:string,person:string,agent?:string}} at @param {{since:string,signal:AbortSignal}} [open]
 * @returns {Promise<{state:'listed',version?:string}&CommandList|{state:'same'}|{state:'refused',error:string,status:number}>}
 */
export async function conversationCommands(db,at,open) {
 const waits=open?await engineFor(db,at):null;
 if(open&&waits?.state==='found'&&!await waits.engine.turns.commandsMoved(open)) return {state:'same'};
 const read=await catalogueFor(db,at);
 if(read.state==='none') return {state:'listed',...none};
 if(read.state!=='read') return read;
 const listed=commandsFor(read.role,read.catalogue,{fresh:!read.known,others:read.others});
 return {state:'listed',version:read.version,
  commands:listed.commands.map(({name,description})=>({name,description})),
  skills:listed.skills.map(({name,description,usage})=>({name,description,usage})),
  plugins:listed.plugins.map(({name,description})=>({name,description}))};
}

/**
 * What can follow the command the person typed at the start of the message (#1509, A38): the Engine's own completion of
 * `text` (the message up to the caret), filtered by their Role (lib/engine-commands.mjs argumentsFor): nothing after a
 * command they may not run, and no argument that would make one. `from` is where a picked argument takes the typed
 * words' place. A Viewer gets none; nothing is kept.
 * @param {any} db @param {{company:string,conversation:string,person:string,agent?:string,text:string}} at
 * @returns {Promise<{state:'listed',items:{text:string,description:string}[],from:number}|{state:'refused',error:string,status:number}>}
 */
export async function conversationArguments(db,at) {
 const none={state:/** @type {const} */('listed'),items:[],from:at.text.length};
 if(!/^\/[\w][\w.-]*\s/.test(at.text)) return none;
 const read=await catalogueFor(db,at);
 if(read.state==='none') return none;
 if(read.state!=='read') return read;
 // A command the Role does not run asks the Engine nothing.
 const place={fresh:!read.known,others:read.others};
 if(typedCommand(read.role,firstWord(at.text),read.catalogue,place).kind!=='command') return none;
 const completed=await read.engine.turns.complete({conversation:read.known?at.conversation:null,text:at.text});
 if(completed.state!=='read') return {state:'refused',error:'conversationHermesFailed',status:502};
 return {state:'listed',items:argumentsFor(read.role,at.text,read.catalogue,completed,place),from:completed.from};
}

/**
 * Why a message the person sends with files, links or linked Conversations is not sent, if it is not (#1509, A39): its
 * words begin with a command or a Skill (one their Role does not allow too, since a command never goes with an
 * attachment, and the box says why). Words that name none (`/brunch`) go as words (null). A catalogue that cannot be
 * read cannot say which they are, so nothing goes with an attachment then either: the read's own refusal answers (#1918).
 * A send this process already took is answered by its Turn at the route, before this check (#1918).
 * @param {any} db @param {{company:string,conversation:string,person:string,agent?:string,text:string}} at
 * @returns {Promise<{error:string,status:number}|null>}
 */
export async function attachedCommandRefusal(db,at) {
 if(!/^\/\w/.test(at.text.trim())||/^\/agent(\s|$)/.test(at.text.trim())) return null;
 const read=await catalogueFor(db,at);
 if(read.state==='refused') return {error:read.error,status:read.status};
 if(read.state!=='read'||typedCommand(read.role,at.text,read.catalogue).kind==='none') return null;
 return {error:'commandWithAttachment',status:400};
}

/**
 * What "@" lists for the person in their Conversation (#1501): the files, folders and images of one folder of the Agent's
 * own work folder (`folder`, a relative path; '' is its top), read through the Engine as the Library reads them, and the
 * toolsets the Conversation's session has on, when this process holds it. Only for a Member who may write
 * in it; nothing is kept.
 * @param {any} db @param {{company:string,conversation:string,person:string,agent?:string,folder:string}} at
 * @returns {Promise<{state:'listed',entries:import('./conversation-references.mjs').WorkEntry[],tools:{name:string,description:string}[]}|{state:'refused',error:string,status:number}>}
 */
export async function conversationReferences(db,at) {
 const empty={state:/** @type {const} */('listed'),entries:[],tools:[]};
 const role=await roleOf(db,at.company,at.person);
 if(!role) return {state:'refused',error:'conversationNotAllowed',status:403};
 if(!roleAtLeast(role,'contributor')) return empty;
 const {agent,known,refused}=await agentOf(db,at);
 if(refused||!agent) return {state:'refused',error:'conversationNotFound',status:404};
 const target=await agentEngine(db,{company:at.company,agent});
 if(target.state==='missing'||target.state==='invalid') return {state:'refused',error:'conversationNotFound',status:404};
 if(target.state==='profileMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
 if(target.state!=='found') return {state:'refused',error:'conversationHermesFailed',status:502};
 const engine=target.engine;
 const [listed,toolsets]=await Promise.all([
  workEntries(referenceEngine(engine,at.conversation,path=>copiesWithheld(db,at.company,path)).files,at.folder),
  known?engine.turns.toolsets({conversation:at.conversation}):Promise.resolve({state:'notOpen'}),
 ]);
 if(listed.state==='invalid') return {state:'refused',error:'conversationReferenceOutside',status:400};
 if(listed.state!=='listed') return {state:'refused',error:'conversationHermesFailed',status:502};
 return {state:'listed',entries:listed.entries,tools:toolsets.state==='read'&&'rows' in toolsets?toolsOf(toolsets.rows):[]};
}

/** A command's answer to the page. Besides the Engine's own words (`output`), Hermes's own commands of #1502 answer in a
 * shape the page words: `whoami` (their Role here), `needsWords` (a /bg or /btw with nothing
 * after it), `background` (the new Conversation a /bg runs in), `side` (a /btw's question and its answer, null when none
 * came within the wait, and none will show) and `agents` (what runs beside the Conversation). A Turn a command starts may carry the
 * Engine's `notice` (/moa's), and names its message's `words` as the session's read draws them, which the page draws (#5571). `began` is the Conversation a new chat's first command left with work of its own in it (a
 * loop), which the page goes to with the command's words; any other that answers words leaves no Conversation. /undo (#1509) puts the message it took back in the box (`prefill`), with how many turns it took
 * back (`turns`, read from the Engine's notice, else the notice itself); `busy` is a command the Engine refuses while a
 * Turn runs, and `nothing` an /undo with no message to take back.
 * `control` (#5604): the page opens the control the command stands for.
 * @typedef {{state:'words'}|{state:'control',name:string}|{state:'refused',name:string,who:import('./engine-commands.mjs').RefusedFor}|{state:'output',name:string,output:string,began?:string}|{state:'prefill',name:string,text:string,turns?:number,notice?:string}
 *  |{state:'busy'|'nothing',name:string}
 *  |{state:'whoami',name:string,role:string}|{state:'needsWords',name:string}|{state:'background',name:string,conversation:string}|{state:'side',name:string,asked:string,answer:string|null}
 *  |{state:'agents',name:string,agents:{goal:string,status:string,tools:number,depth:number}[],processes:{command:string}[]}
 *  |{state:'started',name:string,conversation:string,run?:string,queued:boolean,words:string,row?:number,notice?:string,moved?:import('./engine/turns/model.mjs').Moved}|{state:'failed',error?:string,code?:string,status?:number,kept?:boolean,again?:()=>Promise<CommandRun>}} CommandRun */

// Hermes's own commands that run beside the Conversation's session on methods of their own, as Hermes Desktop runs them
// (#1502, docs/engine-probes/conversation-socket.md lines 17.x): each needs words after it but /agents.
// Hermes's own commands run beside the session's Turn (#1502), and those of them that need words after them.
const sides=new Set(['/bg','/btw','/agents']);
const needWords=new Set(['/bg','/btw']);

// The answers of the commands this process ran, by their send key, for a few minutes: a run asked again (an answer lost
// on its way to the page) answers what the first did, never a second Turn. A kept failure that names what is left to do
// (`again`: a /bg's Conversation row, its task already running) does only that when asked again.
/** @type {Map<string,{at:number,answer:Promise<CommandRun>}>} */
export const commandRuns=/** @type {any} */(globalThis)[Symbol.for('gtmworks.commandRuns')]??=new Map();
const runLife=10*60*1000;

/**
 * A message the person sends that begins with "/": a command or a Skill run in their Conversation, refused with who may
 * run it, or (`words`) no command at all, which the page then sends as words. Checked here again, whatever the page's
 * list said. As a new chat's first message (#4828) it opens the Conversation with `agent`, in its project when the chat is
 * one's (`project`), as a first message does. `carry` (#5173): the board open beside the chat, which goes with the message a
 * Skill or a command writes, asked as a message's is before either runs; a command that writes none names no board.
 * @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{company:string,person:string,conversation:string,agent?:string,project?:string,text:string,sendKey:string,carry?:readonly import('./carried-boards.mjs').CarriedRef[]}} run
 * @returns {Promise<CommandRun>}
 */
export function runConversationCommand(db,service,run) {
 return keptRun(`${run.person}:${run.conversation}:${run.sendKey}`,()=>runOnce(db,service,run));
}

/** A command's run by its send key: the first asks `start`, the same key asked again answers what it did (`runs`).
 * A Team chat's runs are kept here too (lib/team-chat-commands.ts), so a hand-over carries both (lib/takeover.mjs).
 * @template {{state:string,kept?:boolean,again?:()=>Promise<Run>}} Run
 * @param {string} key @param {()=>Promise<Run>} start @returns {Promise<Run>} */
export function keptRun(key,start) {
 for(const [held,{at}] of commandRuns) if(Date.now()-at>runLife) commandRuns.delete(held);
 const kept=commandRuns.get(key);
 if(kept) return kept.answer.then(done=>{
  if(done.state!=='failed'||!done.again) return done;
  const again=done.again();
  if(commandRuns.get(key)===kept) commandRuns.set(key,{at:Date.now(),answer:again});
  return again;
 });
 const answer=start();
 commandRuns.set(key,{at:Date.now(),answer});
 void answer.then(done=>{ if(done.state==='failed'&&!done.kept) commandRuns.delete(key); },()=>commandRuns.delete(key));
 return answer;
}

/** @param {any} db @param {any} service @param {{company:string,person:string,conversation:string,agent?:string,project?:string,text:string,sendKey:string,carry?:readonly import('./carried-boards.mjs').CarriedRef[]}} run @returns {Promise<CommandRun>} */
async function runOnce(db,service,{company,person,conversation,agent,project,text,sendKey,carry=[]},again=false) {
 if(!beginsCommand(text)) return {state:'words'};
 const read=await catalogueFor(db,{company,conversation,person,agent});
 if(read.state==='none') return {state:'refused',name:firstWord(text),who:'writer'};
 if(read.state!=='read') return {state:'failed',error:read.error,status:read.status};
 const place={fresh:!read.known,others:read.others};
 let typed=typedCommand(read.role,text,read.catalogue,place);
 if(typed.kind==='none') return {state:'words'};
 if(typed.kind==='refused') return {state:'refused',name:typed.name,who:typed.who};
 // /model and /reasoning alone open the control beside the box (#5604): the Engine is asked nothing.
 if(typed.kind==='control') return {state:'control',name:typed.name};
 // gtmworks's own /whoami: who the person is here, by their Role, which is the commands' only gate.
 if(typed.kind==='whoami') return {state:'whoami',name:typed.name,role:read.role};
 if(typed.kind==='pause') return pauseByCommand({company,person,name:typed.name,arg:typed.arg});
 if(typed.kind==='command'&&needWords.has(typed.name)&&!typed.arg) return {state:'needsWords',name:typed.name};
 // What the words reference with "@" (#1501) is checked as a message's is: a path outside the Agent's own work folder,
 // and git, diff or staged, run nothing.
 const checked=checkReferences(typed.arg);
 if(checked.state!=='ok') return {state:'failed',error:referenceRefusals[checked.state],status:400};
 if(typed.kind==='help') return {state:'output',name:typed.name,output:helpWords(read.role,read.catalogue,place)};
 // The command was checked against this Agent's catalogue, so it goes to this Agent: no "@" in its words moves it.
 const opened=await openTurnSession(db,service,{company,person,conversation,agent:read.agent,message:text,pinned:true,...(project?{project}:{})});
 if(opened.state!=='open') return {state:'failed',...('code' in opened&&opened.code?{code:opened.code}:{}),...(opened.error?{error:opened.error}:{}),...(opened.status?{status:opened.status}:{})};
 // The session's mark is given the models offered once the command has run (#4510, openTurnSession).
 const after=()=>{ void opened.models(); };
 // A first send elsewhere bound the draft to another Agent meanwhile: the command is checked again on that Agent's catalogue.
 if(opened.agent!==read.agent) { after(); return again?{state:'failed',error:'conversationHermesFailed',status:502}:runOnce(db,service,{company,person,conversation,agent:opened.agent,project,text,sendKey,carry},true); }
 const settled=(/** @type {CommandRun} */ ran)=>firstCommand(service,{conversation,person,made:opened.made,name:typed.name},ran);
 const name=typed.name;
 if(typed.kind==='command'&&sides.has(name)) return runSideCommand(service,{company,person,conversation,engine:opened.engine,name,arg:typed.arg}).then(settled).finally(after);
 const writes=typed.kind==='skill'||typed.kind==='command'&&writesMessage(typed.name,typed.arg);
 const carried=await carriedFor(db,{company,person,agent:read.agent,conversation,refs:writes?carry:[]});
 if(carried.state!=='ok') { after(); return settled({state:'failed',error:carried.error,status:carried.status}); }
 const {carries}=carried;
 // Staged and run while no other send of the Conversation goes, so the images staged are its message's own.
 return oneSendAtATime(conversation,async()=>{
  // Before anything is staged: an image staged lets a retry that waits for its limit's reset go (#5574).
  if(typed.kind==='command'&&opened.engine.turns.commandWaits({conversation,name:typed.name})) return {state:'busy',name};
  // A Skill's words, and a built-in's that writes a message (/plan, /moa), carry their references as a message's do:
  // each file, folder and image staged on the Engine first. The command itself is given the words as typed, so a goal the
  // Engine keeps names no staged file (#5585).
  const staging=referenceEngine(opened.engine,conversation,path=>copiesWithheld(db,company,path));
  /** @type {string[]} */
  let images=[]; /** @type {ReadonlyMap<string,string>} */ let names=new Map();
  if(writes&&checked.references.length) {
   const ready=await prepareReferences(staging,typed.arg);
   if(ready.state!=='ready') return {state:'failed',error:referenceRefusals[ready.state],status:referenceStatus(ready.state)};
   ({images,names}=ready);
  }
  const ran=await (async()=>{
   for(let follows=0;;follows++) {
    // The Engine runs a plugin's command before a Skill of the same name, so a lost answer then may be the plugin's work.
    const lower=typed.name.toLowerCase(); const shadowed=read.catalogue.plugins.some(each=>each.name.toLowerCase()===lower);
    const answer=await opened.engine.turns.command({conversation,name:typed.name,arg:typed.arg,dispatch:typed.kind!=='command',skill:typed.kind==='skill'&&!shadowed});
    if(answer.state==='notOpen'||answer.state==='unreachable') return {state:'failed',error:'conversationHermesFailed',status:502};
    // Its answer was lost after the Engine was asked: it may have run. The answer is kept for its send key, so the same
    // message sent again says so again rather than running it twice.
    if(answer.state==='unknown') return {state:'failed',error:'commandUnknown',status:502,kept:true};
    // The Engine's busy session (4009) is worded for the person, as /undo's empty session (4018) is (#1509).
    if(answer.state==='refused'&&answer.code===4009) return {state:'busy',name};
    if(answer.state==='refused'&&answer.code===4018&&name==='/undo') return {state:'nothing',name};
    if(answer.state==='refused') return {state:'output',name,output:answer.message};
    if(answer.state==='output') return {state:'output',name,output:readableBy(read.role,typed.name,answer.output)};
    if(answer.state==='prefill') {
     const turns=Number(/Undid (\d+) turns?/.exec(answer.notice)?.[1]);
     // The box gets what the person typed: a command's message as its command, and nothing of the message that began a
     // goal's or a loop's Turn, which is the Engine's instruction to the Agent.
     const text=standingTurn({role:'user',content:answer.text})?'':commandInvocationText(answer.text)??answer.text;
     return {state:'prefill',name,text,...(turns>0?{turns}:answer.notice.trim()?{notice:answer.notice.trim()}:{})};
    }
    // An alias the Engine names (a quick command of the profile) is checked as the command it names, once.
    if(answer.state==='alias') {
     const next=follows?{kind:'none'}:typedCommand(read.role,`/${answer.target.replace(/^\//,'')} ${typed.arg}`,read.catalogue,place);
     if(next.kind==='refused') return {state:'refused',name:next.name,who:next.who};
     if(next.kind==='control') return {state:'control',name:next.name};
     if(next.kind!=='command'&&next.kind!=='skill'&&next.kind!=='plugin') return {state:'output',name,output:''};
     typed=next; continue;
    }
    // A Skill's run, or a built-in that writes a message (/plan, /moa): the message is the Conversation's next Turn.
    const writer={company,conversation,sendKey,person};
    const onRow=Object.assign((/** @type {number} */ row,/** @type {string|undefined} */ uid)=>recordConversationWriter(service,{...writer,row,uid}),{writer});
    const own=personsMessage(typed.name,typed.arg,answer.message); const message=writes?withStaged(own,checked.references,names):own;
    const words=commandInvocationText(message)??message;
    const sent=await opened.engine.turns.send({conversation,text:withCarried(message,carries),words,...(carries.length?{carries}:{}),person,key:sendKey,offer:offerOf(db,company,opened.engine),onRow});
    if(sent.state==='stray') return {state:'failed',error:'conversationImageStray',status:503};
    if(sent.state!=='started'&&sent.state!=='queued') return {state:'failed',error:'conversationHermesFailed',status:502};
    await recordConversationWriter(service,{company,conversation,sendKey,person,...(sent.row!==undefined?{row:sent.row}:{})});
    // A Skill's Turn is logged as any Turn when the Company's Fallback model answers it (#1485).
    void logTurnFallback(service,{company,conversation,turn:sent.turn,engine:opened.engine});
    return {state:'started',name,conversation,run:sent.turn,queued:sent.state==='queued',words,...(sent.row!==undefined?{row:sent.row}:{}),...(sent.moved?{moved:sent.moved}:{}),...(answer.notice.trim()?{notice:answer.notice.trim()}:{})};
   }
  })();
  // An image staged for a Skill that did not start is let go, so the next message does not carry it.
  if(ran.state!=='started') await letImagesGo(staging.detach,images);
  return ran;
 }).then(settled).finally(after);
}

// The commands that leave work of their own in a Conversation (`session.control.read`'s goal and loop).
const leavesWork=new Set(['/goal','/loop']);
/**
 * A command that was a new chat's first message (#4828; `made`: this send wrote the Conversation's row). One that started
 * no Turn leaves no empty Conversation in the person's list: its row goes, as a refused first send's does (unsent), and the
 * chat stays a new one under the same id. The row stays where the command left work the Engine goes on with there by itself
 * (a /loop; standingWork), and the answer names it (`began`); also when the Engine cannot say so of a command that leaves
 * such work (`leavesWork`), its answer lost included, since a loop at work in no Conversation could be neither seen nor stopped.
 * @param {any} service @param {{conversation:string,person:string,made:boolean,name:string}} send @param {CommandRun} ran @returns {Promise<CommandRun>}
 */
async function firstCommand(service,send,ran) {
 if(!send.made||ran.state==='started') return ran;
 // A /bg whose own Conversation is still to be written reads this one's row for it: let go once that is done.
 if(ran.state==='failed'&&ran.again) { const {again}=ran; return {...ran,again:()=>again().then(done=>firstCommand(service,send,done))}; }
 const ranThere=ran.state==='output'||ran.state==='failed'&&!!ran.kept;
 if(ranThere&&(await standingWork({conversation:send.conversation})??leavesWork.has(send.name))) return ran.state==='output'?{...ran,began:send.conversation}:ran;
 return unsent(service,send,ran);
}

/**
 * /bg, /btw and /agents in the person's Conversation, its session open (#1502). A /bg's background session is the
 * person's own: it is kept as a new Conversation of theirs with the same Agent (branch_conversation, the row of a session
 * the Engine made from one of theirs, #1491), so it is in their Conversations list and opens as any other. Its id is new
 * for each run; the same send asked again answers this one's (runConversationCommand), so a lost answer makes no second.
 * @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:any}>}} service
 * @param {{company:string,person:string,conversation:string,engine:import('./engine/handle.mjs').ProfileEngine,name:string,arg:string}} run
 * @returns {Promise<CommandRun>}
 */
export async function runSideCommand(service,{company,person,conversation,engine,name,arg}) {
 const failed=/** @type {CommandRun} */({state:'failed',error:'conversationHermesFailed',status:502});
 if(name==='/agents') {
  const read=await engine.turns.agents({conversation});
  return read.state==='agents'?{state:'agents',name,agents:read.agents,processes:read.processes}:failed;
 }
 const made=randomUUID();
 const ran=await engine.turns.side({conversation,kind:name==='/bg'?'background':'btw',text:arg,...(name==='/bg'?{follow:made,person}:{})});
 if(ran.state==='notOpen'||ran.state==='unreachable') return failed;
 if(ran.state==='unknown') return {state:'failed',error:'commandUnknown',status:502,kept:true};
 if(ran.state==='refused') return {state:'output',name,output:ran.message};
 if(ran.state==='answered') return {state:'side',name,asked:arg,answer:ran.text};
 if(ran.state==='asking') return {state:'side',name,asked:arg,answer:null};
 // The task runs from here whatever the row's write answers: one that fails is kept for the send key with the write
 // alone to do again, so the same send asked again writes the row of this task and never starts a second (`again`).
 const session=ran.session;
 /** @returns {Promise<CommandRun>} */
 const branch=async()=>{
  const {data:kept,error}=await service.rpc('branch_conversation',{c:company,person,original:conversation,conversation:made,session});
  if(error||kept!==true) return {state:'failed',...(error?.code?{code:error.code}:{error:'conversationHermesFailed',status:502}),kept:true,again};
  return {state:'background',name,conversation:made};
 };
 /** @type {Promise<CommandRun>|null} */
 let trying=null;
 const again=()=>trying??=branch().finally(()=>{ trying=null; });
 return branch();
}
