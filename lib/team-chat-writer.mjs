import { readCompanyEffort } from './company-effort.mjs';
import { teamMembers } from './agent-seers.mjs';
import { isMainAgentProfile } from './agent-toolsets.mjs';
import { markOwner, offeredModels } from './conversation-start.mjs';
import { logActionFailure } from './diagnostics.mjs';

// Who wrote a message of the main Agent's Team chat, told to the Engine (#4607, ADR 0084). A Team chat is one session for
// everyone, so the right to the team tools is the message's, never the chat's: the message goes with Hermes's own `author`
// field, whose id names the person this server signed in and this one message, and an Administrator's message is marked for the
// plugin under that same name before it is sent. The plugin lets a team tool act only in the turn that very message started
// (gtmworks-plugin/writers.py). Another person's message, a Routine, another Agent's message and a turn that starts by itself
// carry another author or none.

// The Engine takes a message that names its author up to 16,200 characters (gateway/session_bot.py _BOT_DM_MAX_CHARS). A longer
// one goes whole with no author, and so without the right.
const longestWithAuthor=16000;
// A message may wait behind other turns before its own starts: the longest a mark lives (gtmworks-plugin/marks.py).
const life=3600;

/** The author the main Agent's Team chat message goes with, the same on every try of the same send; none for another Agent's chat.
 * @param {{profile:string,person:string,sendKey:string,input:string}} message @returns {{id:string}|undefined} */
export const teamChatAuthor=({profile,person,sendKey,input})=>isMainAgentProfile(profile)&&input.length<=longestWithAuthor?{id:`gtmworks:${person.toLowerCase()}:${sendKey.toLowerCase()}`}:undefined;

/** The mark of one message, written before it is sent when its writer is an Administrator now, as their own session's database says.
 * One that could not be written sends the message all the same: the tool then refuses, and the Agent says why.
 * What it answers gives the mark the models offered, once the message has gone: the message does not wait for them (#4510).
 * @param {any} db @param {{engine:import('./engine/handle.mjs').ProfileEngine,company:string,person:string,sendKey:string}} message @returns {Promise<()=>Promise<void>>} */
export async function markTeamChatMessage(db,{engine,company,person,sendKey}) {
 const none=async()=>{};
 if(!isMainAgentProfile(engine.profile)) return none;
 try {
  const {data:owner,error}=await db.rpc('is_company_owner',{c:company});
  if(error) throw error;
  if(owner!==true) return none;
  const [members,effort]=await Promise.all([teamMembers(db,{company}).catch(()=>null),readCompanyEffort(db,company)]);
  return await markOwner(engine,{session:`team-chat:${sendKey.toLowerCase()}`,person,access:()=>offeredModels(db,company).catch(()=>null),members,effort,seconds:life});
 } catch { logActionFailure('conversation',new Error('Team chat message not marked for the main Agent\'s plugin')); return none; }
}
