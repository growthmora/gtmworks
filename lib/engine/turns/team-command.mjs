import { directiveOf } from './commands.mjs';
import { resumesGoal } from './goal-gates.mjs';
import { goalUngated } from './team-shelf.mjs';
import { attachedNow, callRoute, openWatch, placed, teamChatUnsettled, unhold } from './watch.mjs';

// A command or a Skill run on an Agent's Team chat (#4476, ADR 0090): the `command` call of the plugin's route
// (lib/engine/gtmworks-plugin/team_watch.py), through the one watch this process holds on the chat. The route's chat is the
// profile's own Bot Chat, so nothing here names a session or a method. The gate (lib/engine-commands.mjs) checked the command
// first, and nothing is kept: an answer that is a message goes to the chat as its writer's own (lib/team-chat-commands.ts).
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** How long a command waits for the Engine's answer (ms): longer than the route gives the Engine (COMMAND_WAIT), so what the
 * route answers is heard, and shorter than an install's gateway keeps a silent request open (60 s). */
export const commandWait={ms:45000};
// What the Engine answers, as a command's words, for one it does not run while a Turn does (gateway/slash_dispatch.py; the
// probe of docs/engine-probes/team-chat-viewer.md, question 6, fails when these words change).
const busyWords=/^(?:⏳ )?Agent is running\b/;

/** What a command answered on a Team chat: words to show (`output`), a message to send (`send`); `busy`: it does not run while
 * the Agent works; `unfit`: the Engine does not run it on a Bot Chat; `older`: the Company's Engine runs a plugin without this
 * call; `failed`: refused, nothing ran; `declined`: which chat is the Agent's is not settled (#3156); `unreachable`: nothing
 * ran; `unknown`: asked and not answered, so it may have run.
 * @typedef {{state:'output',output:string}|{state:'send',message:string,notice:string}|{state:'busy'|'unfit'|'older'|'failed'|'declined'|'unreachable'|'unknown'}} TeamCommandAnswer */

/**
 * `builds`: the command only builds a message (a Skill, /plan), so one whose answer was lost did nothing and may be asked again.
 * @param {import('../handle.mjs').ProfileConnection} connection
 * @param {{agent:string,company:string,name:string,arg:string,builds?:boolean}} run @returns {Promise<TeamCommandAnswer>}
 */
export async function runTeamChatCommand(connection,{agent,company,name,arg,builds=false}) {
 if(teamChatUnsettled(agent,connection)) return {state:'declined'};
 // The page's live read holds the watch; one whose live read is not there yet has it opened here, and let go a moment after.
 const watch=placed(agent,connection)??openWatch(connection,{agent,company});
 watch.holds++;
 try {
  const attached=await attachedNow(watch);
  if(!attached) return watch.moved?await runTeamChatCommand(connection,{agent,company,name,arg,builds}):{state:'unreachable'};
  // It begins the goal's next Turn at once: one whose gate will not go stays paused (#5553).
  if(resumesGoal(name,arg)&&await goalUngated(watch)) return {state:'failed'};
  const answer=await callRoute(watch,'command',{name:name.replace(/^\//,''),arg},commandWait.ms);
  if(answer.lost) return {state:builds?'unreachable':'unknown'};
  if(answer.error) return refusalOf(answer.error,builds);
  const said=directiveOf(answer.result);
  if(said.state==='output') return busyWords.test(said.output)?{state:'busy'}:{state:'output',output:said.output};
  return said.state==='send'?{state:'send',message:said.message,notice:said.notice}:{state:'failed'};
 } finally { unhold(watch); }
}

/** @param {{code?:number,message?:string}} error @param {boolean} builds @returns {TeamCommandAnswer} */
function refusalOf({code,message},builds) {
 if(message==='method_not_named') return {state:'older'};
 if(message==='unsupported_command') return {state:'unfit'};
 if(code===4009) return {state:'busy'};
 // The route's own word for an answer no frame carries, which asking again does not change; the command itself has run.
 if(message==='too_long') return {state:builds?'failed':'unknown'};
 // A gateway that went quiet: the command may have run.
 if(code===5000&&message!=='Gateway not attachable') return {state:builds?'unreachable':'unknown'};
 return {state:code===5000?'unreachable':'failed'};
}
