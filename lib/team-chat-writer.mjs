import { readCompanyEffort } from './company-effort.mjs';
import { teamMembers } from './agent-seers.mjs';
import { isMainAgentProfile } from './agent-toolsets.mjs';
import { markManager, markOwner, offeredModels } from './conversation-start.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { teamChatOf, wordsJoin } from './agent-turn.mjs';

// Who wrote a message of the main Agent's Team chat, told to the Engine (#4607, ADR 0085). A Team chat is one session for
// everyone, so the right to the team tools is the message's, never the chat's: the message goes with Hermes's own `author`
// field, whose id names the person this server signed in and this one message, and an Administrator's message is marked for the
// plugin under that same name before it is sent. The plugin lets a team tool act only in the turn that very message started
// (gtmworks-plugin/writers.py). Another person's message, a Routine, another Agent's message and a turn that starts by itself
// carry another author or none. Every Agent's Team chat names it, for the whiteboards of the person who wrote (#5051,
// gtmworks-plugin/askers.py); the mark is the main Agent's alone.

// The Engine takes a message that names its author up to 16,200 characters (gateway/session_bot.py _BOT_DM_MAX_CHARS). A longer
// one goes whole with no author, and so without the right.
const longestWithAuthor=16000;
// A message may wait behind other turns before its own starts: the longest a mark lives (gtmworks-plugin/marks.py).
const life=3600;
// The name a message's mark is kept under (gtmworks-plugin/writers.py key), which no session of the Engine's has.
const teamChatMark='team-chat:';

/** The author a Team chat's message goes with, the same on every try of the same send.
 * @param {{person:string,sendKey:string,input:string}} message @returns {{id:string}|undefined} */
export const teamChatAuthor=({person,sendKey,input})=>input.length<=longestWithAuthor?{id:`gtmworks:${person.toLowerCase()}:${sendKey.toLowerCase()}`}:undefined;

/** The mark of one message, written before it is sent when its writer is an Administrator now, as their own session's database says, or a
 * Manager, whose mark lets the Pause tool alone (#5938).
 * One that could not be written sends the message all the same: the tool then refuses, and the Agent says why.
 * What it answers gives the mark the models offered, once the message has gone: the message does not wait for them (#4510).
 * @param {any} db @param {{engine:import('./engine/handle.mjs').ProfileEngine,company:string,person:string,agent:string,sendKey:string}} message @returns {Promise<()=>Promise<void>>} */
export async function markTeamChatMessage(db,{engine,company,person,agent,sendKey}) {
 const none=async()=>{};
 if(!isMainAgentProfile(engine.profile)) return none;
 try {
  const [{data:owner,error},{data:manager,error:unread}]=await Promise.all([db.rpc('is_company_owner',{c:company}),db.rpc('can_manage_company',{target:company})]);
  if(error||unread) throw error??unread;
  if(owner!==true) { if(manager===true) await markManager(engine,{session:`${teamChatMark}${sendKey.toLowerCase()}`,person,seconds:life}); return none; }
  const [members,effort]=await Promise.all([teamMembers(db,{company}).catch(()=>null),readCompanyEffort(db,company)]);
  return await markOwner(engine,{session:`${teamChatMark}${sendKey.toLowerCase()}`,person,agent,access:()=>offeredModels(db,company).catch(()=>null),members,effort,seconds:life});
 } catch { logActionFailure('conversation',new Error('Team chat message not marked for the main Agent\'s plugin')); return none; }
}

/** Words a person sends into a Turn of the main Agent's Team chat that is already running, an answer to its question, bring no
 * right with them (ADR 0085 item 4), as in a private Conversation (lib/conversation-start.mjs joinsWithoutRight): those of a
 * person who is not an Administrator now first take the right off. False when that could not be done, and the words are then
 * not sent. The Turn's own message is not known here, so an Administrator's message waiting behind it goes without the right
 * too, and its Agent says so.
 * @param {any} db @param {{engine:import('./engine/handle.mjs').ProfileEngine,company:string,person:string}} words @returns {Promise<boolean>} */
export async function teamChatWordsJoin(db,{engine,company,person}) {
 // On any Agent's chat the Turn stops acting on whiteboards as the one whose message it answers, when these are another's (#5051).
 if(engine.profile) wordsJoin(teamChatOf(engine.profile),person);
 if(!isMainAgentProfile(engine.profile)) return true;
 const {data:owner}=await db.rpc('is_company_owner',{c:company});
 if(owner===true) return true;
 const held=await engine.plugin.ownerSessions().catch(()=>({state:'unreachable'}));
 if(held.state!=='found') return false;
 const marks=held.sessions.filter((/** @type {{session:string}} */ one)=>one.session.startsWith(teamChatMark));
 const taken=await Promise.all(marks.map((/** @type {{session:string}} */ {session})=>engine.plugin.forgetOwnerSession({session}).catch(()=>({state:'unreachable'}))));
 return taken.every(one=>one.state==='forgotten');
}
