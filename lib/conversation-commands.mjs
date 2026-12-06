import { agentEngine } from './engine/handle.mjs';
import { commandsFor, typedCommand, writesMessage } from './engine-commands.mjs';
import { logTurnFallback, openTurnSession, turnsOnSocket } from './conversation-start.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { checkReferences, letImagesGo, oneSendAtATime, prepareReferences, referenceEngine, referenceRefusals, referenceStatus, toolsOf, workEntries } from './conversation-references.mjs';

// "/" in a private Conversation (#1490, ADR 0046 items 5 and 6): the commands and Skills a person may run there, and one
// of them run. The page names a Conversation and what was typed; this checks the person, their Role and that the
// Conversation is theirs, reads the Engine's catalogue from the socket gtmworks holds (lib/engine/turns.mjs), and filters
// it through the written Roles (lib/engine-commands.mjs) before anything reaches the page or the Engine. The page never
// gets the Engine's whole catalogue, and no method name or frame passes through from it. Nothing is stored: a command's
// words are shown once in the person's page, as Hermes Desktop shows them, and a Skill's run is the Conversation's next
// Turn, which the Engine keeps.

/** @typedef {import('./engine-commands.mjs').Catalogue} Catalogue */
/** @typedef {{commands:{name:string,description:string}[],skills:{name:string,description:string,usage:number}[],plugins:{name:string,description:string}[]}} CommandList */
const none=/** @type {CommandList} */({commands:[],skills:[],plugins:[]});

/** The person's Role in the Company, read now (members.role), or null. @param {any} db @param {string} company @param {string} person */
async function roleOf(db,company,person) {
 const {data}=await db.from('members').select('role').eq('company_id',company).eq('person_id',person).is('removed_at',null).maybeSingle();
 return typeof data?.role==='string'?data.role:null;
}

// The Agent of the Conversation: its own row's, read as the person (so only theirs), else, for a Conversation whose
// first message is not sent yet, the Agent the page names, else the main Agent. agentEngine checks the person sees it.
/** @param {any} db @param {{company:string,conversation:string,person:string,agent?:string}} at */
async function agentOf(db,{company,conversation,person,agent}) {
 const {data:row}=await db.from('conversations').select('agent_id').eq('id',conversation).eq('company_id',company).eq('person_id',person).maybeSingle();
 if(row) return {agent:row.agent_id??null,known:true};
 if(agent) return {agent,known:false};
 const {data:main}=await db.from('hermes_agents').select('id').eq('company_id',company).eq('is_default',true).maybeSingle();
 return {agent:main?.id??null,known:false};
}

/** The Engine's catalogue for the Conversation, with the person's Role. @param {any} db @param {{company:string,conversation:string,person:string,agent?:string}} at
 * @returns {Promise<{state:'read',role:string,catalogue:Catalogue,engine:import('./engine/handle.mjs').ProfileEngine,agent:string}|{state:'none'}|{state:'refused',error:string,status:number}>} */
async function catalogueFor(db,at) {
 const role=await roleOf(db,at.company,at.person);
 if(!role) return {state:'refused',error:'conversationNotAllowed',status:403};
 if(!roleAtLeast(role,'contributor')) return {state:'none'};
 const {agent,known}=await agentOf(db,at);
 if(!agent) return {state:'refused',error:'conversationNotFound',status:404};
 const target=await agentEngine(db,{company:at.company,agent});
 if(target.state==='missing'||target.state==='invalid') return {state:'refused',error:'conversationNotFound',status:404};
 if(target.state==='profileMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
 if(target.state!=='found') return {state:'refused',error:'conversationHermesFailed',status:502};
 // The session a process holds is read only for the person's own Conversation; a draft one reads the profile's.
 const read=await target.engine.turns.commands({conversation:known?at.conversation:null});
 if(read.state!=='read') return {state:'refused',error:'conversationHermesFailed',status:502};
 return {state:'read',role,catalogue:read.catalogue,engine:target.engine,agent};
}

/**
 * What "/" lists for the person in their Conversation: the built-in commands their Role allows, the Agent's Skills and a
 * plugin's commands, read fresh each time (a Skill added to the Agent is in it with no restart). A Company whose
 * Conversations do not run on the socket yet, and a Viewer, get none.
 * @param {any} db @param {{company:string,conversation:string,person:string,agent?:string}} at
 * @returns {Promise<{state:'listed'}&CommandList|{state:'refused',error:string,status:number}>}
 */
export async function conversationCommands(db,at) {
 if(!await turnsOnSocket(db,at.company)) return {state:'listed',...none};
 const read=await catalogueFor(db,at);
 if(read.state==='none') return {state:'listed',...none};
 if(read.state!=='read') return read;
 const listed=commandsFor(read.role,read.catalogue);
 return {state:'listed',
  commands:listed.commands.map(({name,description})=>({name,description})),
  skills:listed.skills.map(({name,description,usage})=>({name,description,usage})),
  plugins:listed.plugins.map(({name,description})=>({name,description}))};
}

/**
 * What "@" lists for the person in their Conversation (#1501): the files, folders and images of one folder of the Agent's
 * own work folder (`folder`, a relative path; '' is its top), read through the Engine as the Library reads them, and the
 * toolsets the Conversation's session has on, when this process holds it. Only a Conversation on the socket, and only
 * for a Member who may write in it; nothing is kept.
 * @param {any} db @param {{company:string,conversation:string,person:string,agent?:string,folder:string}} at
 * @returns {Promise<{state:'listed',entries:import('./conversation-references.mjs').WorkEntry[],tools:{name:string,description:string}[]}|{state:'refused',error:string,status:number}>}
 */
export async function conversationReferences(db,at) {
 const empty={state:/** @type {const} */('listed'),entries:[],tools:[]};
 if(!await turnsOnSocket(db,at.company)) return empty;
 const role=await roleOf(db,at.company,at.person);
 if(!role) return {state:'refused',error:'conversationNotAllowed',status:403};
 if(!roleAtLeast(role,'contributor')) return empty;
 const {agent,known}=await agentOf(db,at);
 if(!agent) return {state:'refused',error:'conversationNotFound',status:404};
 const target=await agentEngine(db,{company:at.company,agent});
 if(target.state==='missing'||target.state==='invalid') return {state:'refused',error:'conversationNotFound',status:404};
 if(target.state==='profileMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
 if(target.state!=='found') return {state:'refused',error:'conversationHermesFailed',status:502};
 const engine=target.engine;
 const [listed,toolsets]=await Promise.all([
  workEntries(referenceEngine(engine,at.conversation).files,at.folder),
  known?engine.turns.toolsets({conversation:at.conversation}):Promise.resolve({state:'notOpen'}),
 ]);
 if(listed.state==='invalid') return {state:'refused',error:'conversationReferenceOutside',status:400};
 if(listed.state!=='listed') return {state:'refused',error:'conversationHermesFailed',status:502};
 return {state:'listed',entries:listed.entries,tools:toolsets.state==='read'&&'rows' in toolsets?toolsOf(toolsets.rows):[]};
}

/** @typedef {{state:'words'}|{state:'refused',name:string,who:import('./engine-commands.mjs').RefusedFor}|{state:'output',name:string,output:string}|{state:'prefill',name:string,text:string}
 *  |{state:'started',name:string,conversation:string,run?:string,queued:boolean,row?:number}|{state:'failed',error?:string,code?:string,status?:number,kept?:boolean}} CommandRun */

// The answers of the commands this process ran, by their send key, for a few minutes: a run asked again (an answer lost
// on its way to the page) answers what the first did, never a second Turn.
/** @type {Map<string,{at:number,answer:Promise<CommandRun>}>} */
const runs=/** @type {any} */(globalThis)[Symbol.for('gtmworks.commandRuns')]??=new Map();
const runLife=10*60*1000;

/**
 * A message the person sends that begins with "/": a command or a Skill run in their Conversation, refused with who may
 * run it, or (`words`) no command at all, which the page then sends as words. Checked here again, whatever the page's
 * list said.
 * @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{company:string,person:string,conversation:string,agent?:string,text:string,sendKey:string}} run
 * @returns {Promise<CommandRun>}
 */
export function runConversationCommand(db,service,run) {
 const key=`${run.person}:${run.conversation}:${run.sendKey}`;
 for(const [held,{at}] of runs) if(Date.now()-at>runLife) runs.delete(held);
 const kept=runs.get(key);
 if(kept) return kept.answer;
 const answer=runOnce(db,service,run);
 runs.set(key,{at:Date.now(),answer});
 void answer.then(done=>{ if(done.state==='failed'&&!done.kept) runs.delete(key); },()=>runs.delete(key));
 return answer;
}

/** @param {any} db @param {any} service @param {{company:string,person:string,conversation:string,agent?:string,text:string}} run @returns {Promise<CommandRun>} */
async function runOnce(db,service,{company,person,conversation,agent,text},again=false) {
 if(!/^\/\w/.test(text.trim())||!await turnsOnSocket(db,company)) return {state:'words'};
 const read=await catalogueFor(db,{company,conversation,person,agent});
 if(read.state==='none') return {state:'refused',name:text.trim().split(/\s/)[0],who:'writer'};
 if(read.state!=='read') return {state:'failed',error:read.error,status:read.status};
 let typed=typedCommand(read.role,text,read.catalogue);
 if(typed.kind==='none') return {state:'words'};
 if(typed.kind==='refused') return {state:'refused',name:typed.name,who:typed.who};
 // What the words reference with "@" (#1501) is checked as a message's is: a path outside the Agent's own work folder,
 // and git, diff or staged, run nothing.
 const checked=checkReferences(typed.arg);
 if(checked.state!=='ok') return {state:'failed',error:referenceRefusals[checked.state],status:400};
 // gtmworks's own /help: what this person may use, never the Engine's whole list.
 if(typed.kind==='help') {
  const listed=commandsFor(read.role,read.catalogue);
  const lines=[...listed.commands,...listed.skills,...listed.plugins].map(each=>`${each.name}${each.description?` · ${each.description}`:''}`);
  return {state:'output',name:typed.name,output:lines.join('\n')};
 }
 // The command was checked against this Agent's catalogue, so it goes to this Agent: no "@" in its words moves it.
 const opened=await openTurnSession(db,service,{company,person,conversation,agent:read.agent,message:text,pinned:true});
 if(opened.state!=='open') return {state:'failed',...('code' in opened&&opened.code?{code:opened.code}:{}),...(opened.error?{error:opened.error}:{}),...(opened.status?{status:opened.status}:{})};
 // A first send elsewhere bound the draft to another Agent meanwhile: the command is checked again on that Agent's catalogue.
 if(opened.agent!==read.agent) return again?{state:'failed',error:'conversationHermesFailed',status:502}:runOnce(db,service,{company,person,conversation,agent:opened.agent,text},true);
 const name=typed.name;
 // Staged and run while no other send of the Conversation goes, so the images staged are its message's own.
 return oneSendAtATime(conversation,async()=>{
  // A Skill's words, and a built-in's that writes a message (/plan, /queue), carry their references as a message's do:
  // each file, folder and image staged on the Engine first.
  const staging=referenceEngine(opened.engine,conversation);
  /** @type {string[]} */
  let images=[];
  if((typed.kind==='skill'||typed.kind==='command'&&writesMessage(typed.name))&&checked.references.length) {
   const ready=await prepareReferences(staging,typed.arg);
   if(ready.state!=='ready') return {state:'failed',error:referenceRefusals[ready.state],status:referenceStatus(ready.state)};
   typed={...typed,arg:ready.text}; images=ready.images;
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
    if(answer.state==='refused') return {state:'output',name,output:answer.message};
    if(answer.state==='output') return {state:'output',name,output:answer.output};
    if(answer.state==='prefill') return {state:'prefill',name,text:answer.text};
    // An alias the Engine names (a quick command of the profile) is checked as the command it names, once.
    if(answer.state==='alias') {
     const next=follows?{kind:'none'}:typedCommand(read.role,`/${answer.target.replace(/^\//,'')} ${typed.arg}`,read.catalogue);
     if(next.kind==='refused') return {state:'refused',name:next.name,who:next.who};
     if(next.kind!=='command'&&next.kind!=='skill'&&next.kind!=='plugin') return {state:'output',name,output:''};
     typed=next; continue;
    }
    // A Skill's run, or a built-in that writes a message (/plan, /queue): the message is the Conversation's next Turn.
    const sent=await opened.engine.turns.send({conversation,text:answer.message});
    if(sent.state!=='started'&&sent.state!=='queued') return {state:'failed',error:'conversationHermesFailed',status:502};
    // A Skill's Turn is logged as any Turn when the Company's Fallback model answers it (#1485).
    void logTurnFallback(service,{company,conversation,turn:sent.turn,engine:opened.engine});
    return {state:'started',name,conversation,run:sent.turn,queued:sent.state==='queued',...(sent.row!==undefined?{row:sent.row}:{})};
   }
  })();
  // An image staged for a Skill that did not start is let go, so the next message does not carry it.
  if(ran.state!=='started') await letImagesGo(staging.detach,images);
  return ran;
 });
}
