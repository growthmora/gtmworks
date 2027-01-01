import type { SupabaseClient } from '@supabase/supabase-js';
import { agentEngine, type ProfileEngine } from './engine/handle.mjs';
import { pauseByCommand } from './agent-pauses.mjs';
import { argumentsFor, beginsCommand, commandsFor, firstWord, helpWords, readableBy, typedCommand, type Catalogue, type RefusedFor } from './engine-commands.mjs';
import { keptRun, roleOf } from './conversation-commands.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { commandInvocationText, onlyWrites, personsMessage, writesMessage } from './skill-invocation.mjs';
import type { CarriedRef } from './carried-boards.mjs';
import { carriedFor } from './carried-check.mjs';
import { sendTeamChat } from './team-chat';

// "/" in an Agent's Team chat (#4476, ADR 0090): the commands and Skills a Member may run there, and one of them run. The gate
// is the private Conversation's (lib/engine-commands.mjs), by the Member's Role read now, less what does not fit a chat its
// whole team reads. The page names an Agent and what was typed, never a session, a method or another list. A Skill, or a
// command that writes a message, goes to the chat as the Member's own message, so everyone reads it and its reply under their
// name; a command's words are answered to the Member who ran it and kept nowhere.

type Database=SupabaseClient;
type At={company:string,agent:string,person:string};
type Refusal={state:'refused',error:string,status:number};
export type TeamCommandList=ReturnType<typeof commandsFor>;
/** What became of a "/" message: `words` names no command and is sent as words; `refused` with who may run it; `output` the
 * command's words; `started` the message sent, in the words the chat draws it by (`words`), with its Run and the Engine's
 * notice; `failed` nothing went, in the catalogue's words (`kept`: it may have run, so the same send never runs it again). */
export type TeamCommandRun={state:'words'}|{state:'refused',name:string,who:RefusedFor}|{state:'output',name:string,output:string}
 |{state:'whoami',name:string,role:string}|{state:'started',name:string,run:string,words:string,notice?:string}
 |{state:'failed',error:string,status:number,kept?:boolean,again?:()=>Promise<TeamCommandRun>};

const team={team:true};

/** The Agent on its Engine, for a Member whose Role runs commands. */
async function engineFor(db:Database,{company,agent,person}:At):Promise<{state:'found',role:string,engine:ProfileEngine}|{state:'none'}|Refusal> {
 const role=await roleOf(db,company,person);
 if(!role) return {state:'refused',error:'teamChatNotAllowed',status:403};
 if(!roleAtLeast(role,'contributor')) return {state:'none'};
 const target=await agentEngine(db,{company,agent});
 if(target.state==='missing'||target.state==='invalid'||target.state==='profileMissing') return {state:'refused',error:'teamChatNotFound',status:404};
 if(target.state!=='found') return {state:'refused',error:'teamChatCommandsUnread',status:503};
 return {state:'found',role,engine:target.engine};
}

/** The Agent's catalogue with the Member's Role, read fresh each time, so a Skill added to the Agent is in it at once. */
async function catalogueFor(db:Database,at:At):Promise<{state:'read',role:string,catalogue:Catalogue,version:string,engine:ProfileEngine}|{state:'none'}|Refusal> {
 const found=await engineFor(db,at);
 if(found.state!=='found') return found;
 // The profile's catalogue: a Bot Chat's session answers the same one, and no session is held for it here.
 const read=await found.engine.turns.commands({conversation:null});
 if(read.state!=='read') return {state:'refused',error:'teamChatCommandsUnread',status:503};
 return {...found,state:'read',catalogue:read.catalogue,version:read.version};
}

/** What "/" lists for the Member in the Agent's Team chat. A Viewer gets nothing. `open`, for a list still open, as
 * conversationCommands takes it (#5068): it answers once the Engine says its commands or Skills changed, or `same`. */
export async function teamChatCommands(db:Database,at:At,open?:{since:string,signal:AbortSignal}):Promise<{state:'listed',version?:string}&TeamCommandList|{state:'same'}|Refusal> {
 const waits=open?await engineFor(db,at):null;
 if(open&&waits?.state==='found'&&!await waits.engine.turns.commandsMoved(open)) return {state:'same'};
 const read=await catalogueFor(db,at);
 if(read.state==='none') return {state:'listed',commands:[],skills:[],plugins:[]};
 return read.state==='read'?{state:'listed',version:read.version,...commandsFor(read.role,read.catalogue,team)}:read;
}

/** What can follow the command typed at the start of the message (`text`, up to the caret), as the Engine completes it, less
 * what the Member may not run here. */
export async function teamChatArguments(db:Database,at:At&{text:string}):Promise<{state:'listed',items:{text:string,description:string}[],from:number}|Refusal> {
 const none={state:'listed' as const,items:[],from:at.text.length};
 if(!/^\/[\w][\w.-]*\s/.test(at.text)) return none;
 const read=await catalogueFor(db,at);
 if(read.state==='none') return none;
 if(read.state!=='read') return read;
 if(typedCommand(read.role,firstWord(at.text),read.catalogue,team).kind!=='command') return none;
 const completed=await read.engine.turns.complete({conversation:null,text:at.text});
 if(completed.state!=='read') return {state:'refused',error:'teamChatCommandsUnread',status:503};
 return {state:'listed',items:argumentsFor(read.role,at.text,read.catalogue,completed,team),from:completed.from};
}

/** A message a Member sends in a Team chat that begins with "/", run as a command or a Skill when it names one they may run
 * there. The same send asked again answers what the first did (`keptRun`). `sent` is told of the Run a message became, once. */
export function runTeamChatCommand(db:Database,run:At&{text:string,sendKey:string,carry?:readonly CarriedRef[]},sent:(run:string,engine:ProfileEngine)=>void):Promise<TeamCommandRun> {
 return keptRun<TeamCommandRun>(`team:${run.person}:${run.agent}:${run.sendKey}`,()=>runOnce(db,run,sent));
}

// What keeps the Agent working by itself once it is run.
const keepsWorking=new Set(['/goal','/subgoal','/loop']);

const failures={
 busy:{error:'teamChatCommandBusy',status:409},
 older:{error:'agentsOlder',status:409},
 failed:{error:'teamChatCommandFailed',status:502},
 declined:{error:'teamChatUnsettled',status:409},
 unreachable:{error:'teamChatCommandUnreached',status:503},
 // It may have run: the answer is kept for its send, which then says so again and never runs it twice.
 unknown:{error:'commandUnknown',status:502,kept:true},
} as const;

const sendFailures:Record<string,{error:string,status:number}>={
 notFound:{error:'teamChatNotFound',status:404},
 notAllowed:{error:'teamChatNotAllowed',status:403},
 unresolved:{error:'teamChatMaybeSent',status:409},
 failed:{error:'teamChatFailed',status:502},
};

async function runOnce(db:Database,{company,agent,person,text,sendKey,carry=[]}:At&{text:string,sendKey:string,carry?:readonly CarriedRef[]},sent:(run:string,engine:ProfileEngine)=>void):Promise<TeamCommandRun> {
 if(!beginsCommand(text)) return {state:'words'};
 const read=await catalogueFor(db,{company,agent,person});
 if(read.state==='none') return {state:'refused',name:firstWord(text),who:'writer'};
 if(read.state!=='read') return {state:'failed',error:read.error,status:read.status};
 const typed=typedCommand(read.role,text,read.catalogue,team);
 if(typed.kind==='none') return {state:'words'};
 if(typed.kind==='refused') return {state:'refused',name:typed.name,who:typed.who};
 const {name,arg}=typed;
 if(typed.kind==='whoami') return {state:'whoami',name,role:read.role};
 if(typed.kind==='pause') return pauseByCommand({company,person,name,arg});
 if(typed.kind==='help') return {state:'output',name,output:helpWords(read.role,read.catalogue,team)};
 // The Engine runs a plugin's command before a Skill of the same name, so a lost answer then may be the plugin's work.
 const shadowed=read.catalogue.plugins.some(each=>each.name.toLowerCase()===name.toLowerCase());
 const builds=typed.kind==='skill'?!shadowed:typed.kind==='command'&&onlyWrites(name);
 // The board open beside the chat (#5173) goes with the message it writes, and is asked before it runs.
 const writes=builds||typed.kind==='command'&&writesMessage(name,arg);
 const refs=writes?carry:[]; const carried=await carriedFor(db,{company,person,agent,refs});
 if(carried.state!=='ok') return {state:'failed',error:carried.error,status:carried.status};
 // A goal or a loop keeps the Agent working by itself, so it runs only where its shelf shows it and ends it (#5069): a plugin of
 // an earlier release runs the command and has no shelf.
 if(keepsWorking.has(name)) {
  const shelf=await read.engine.teamChat.control({agent,company});
  if(shelf.state!=='done') return {state:'failed',...failures[shelf.state==='replaced'?'failed':shelf.state]};
 }
 const ran=await read.engine.teamChat.command({agent,company,name,arg,builds});
 if(ran.state==='output') return {state:'output',name,output:readableBy(read.role,name,ran.output)};
 if(ran.state==='unfit') return {state:'refused',name,who:'team'};
 if(ran.state!=='send') return {state:'failed',...failures[ran.state]};
 // The Member's own message from here: one Run under their name, checked and sent as every message of this chat is. A send that
 // failed is asked again with the very message the command wrote, never by running it again: another wording under the same key
 // would be a second message to the Engine.
 const notice=ran.notice.trim(); const message=personsMessage(name,arg,ran.message);
 const deliver=async():Promise<TeamCommandRun>=>{
  const went=await sendTeamChat(db,{company,agent,person,message,sendKey,...(refs.length?{carry:refs}:{})});
  if(went.state==='refused') return {state:'failed',error:went.error,status:went.status};
  if(went.state!=='started') return {state:'failed',...(sendFailures[went.state]??sendFailures.failed),kept:true,again:deliver};
  sent(went.run,went.engine);
  return {state:'started',name,run:went.run,words:commandInvocationText(message)??message,...(notice?{notice}:{})};
 };
 return deliver();
}
