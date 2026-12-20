import { isUuid } from './uuid.mjs';
import { agentEngine, seenAgents } from './engine/handle.mjs';

// A Conversation linked in a message (#1505, spec #1460 story 69, A16; design-reference-conversation: 1-box-draft-attachments,
// "Dragging onto the box"): a person drags one of their own Conversations onto the box, and the message carries it as a
// reference the Agent reads. Hermes Desktop links a chat as `@session:<profile>/<stored id>` in the message's words
// (apps/desktop/src/app/chat/composer/inline-refs.ts); the Engine does not expand it, and the Agent reads the session with
// its `session_search` tool, which opens the named profile's sessions read-only, another Agent's included
// (docs/engine-probes/conversation-socket.md section 12). gtmworks writes the same line, at the head of the message as a
// link's `@url:` is (#1494), from what the page names it by: the Conversation's own id, never a profile or a session.

import { maxLinkedChats } from './attachments.mjs';
export { maxLinkedChats };

const profileName=/^[A-Za-z0-9][\w-]{0,63}$/;
const sessionId=/^[\w.:-]{1,200}$/;
/** The line a linked session is sent as, Hermes Desktop's `@session:` reference. @param {string} profile @param {string} session */
export const sessionLine=(profile,session)=>`@session:${profile}/${session}`;
/** A message's head line that links a session, read back: its profile and its stored session id; null for any other line.
 * @param {string} line @returns {{profile:string,session:string}|null} */
export function linkedSession(line) {
 const found=/^@session:([^/\s]+)\/(\S+)$/.exec(line);
 return found&&profileName.test(found[1])&&sessionId.test(found[2])?{profile:found[1],session:found[2]}:null;
}

const teamPrefix='team:';
/** A name a message may link by: a Conversation's own id, or a Team chat as `team:<Agent id>` (#3706).
 * @param {unknown} name @returns {boolean} */
export const linkable=name=>typeof name==='string'&&(isUuid(name)||(name.startsWith(teamPrefix)&&isUuid(name.slice(teamPrefix.length))));

/**
 * The lines the Conversations a message links are sent as, each checked for the person sending it: one of their own
 * Conversations in this Company (asked by their own id, and read as them: conversations_read holds a person to their own
 * rows), with an Agent they may talk to (one of the Agents they see), other than the one the message is sent in, whose session the
 * Engine holds now: a row keeps the id the database chose (`gtmworks-<uuid>`) until its first send opens a session, so
 * the Engine is asked, and nothing is made. A Team chat (`team:<Agent id>`, #3706, CRITIQUE Fix 1) links as its Agent's
 * Bot Chat session the Engine holds now, for an Agent they see: every Member who may talk to an Agent reads its Team chat
 * (GLOSSARY "Team chat"). Any that is not is refused, and nothing is sent.
 * @param {any} db the sender's session
 * @param {{company:string,person:string,conversation:string,chats:string[]}} link
 * @param {{held?:(agent:string,session:string)=>Promise<string>,teamSession?:(agent:string)=>Promise<{state:string,session?:string}>}} [engine]
 * whether the Engine holds a session of an Agent's, and the session of an Agent's Team chat
 * @returns {Promise<{state:'ok',lines:string[]}|{state:'refused'}>}
 */
export async function linkedChatLines(db,{company,person,conversation,chats},{held=(agent,session)=>sessionOf(db,company,agent,session),teamSession=agent=>teamChatOf(db,company,agent)}={}) {
 if(!chats.length) return {state:'ok',lines:[]};
 const unique=[...new Set(chats)];
 if(unique.length!==chats.length||unique.length>maxLinkedChats||!unique.every(linkable)||unique.includes(conversation)) return {state:'refused'};
 const owned=unique.filter(isUuid), teams=unique.filter(name=>!isUuid(name)).map(name=>name.slice(teamPrefix.length));
 const [{data:rows,error},seen]=await Promise.all([
  owned.length?db.from('conversations').select('id,agent_id,hermes_session_id').eq('company_id',company).eq('person_id',person).in('id',owned):Promise.resolve({data:[],error:null}),
  seenAgents(db,company)]);
 if(error||!Array.isArray(rows)||!seen) return {state:'refused'};
 const profileOf=(/** @type {string|null|undefined} */ agent)=>agent?seen.find(each=>each.agent===agent)?.profile:undefined;
 /** @type {Map<string,string>} */
 const lineOf=new Map();
 for(const id of owned) {
  const row=rows.find((/** @type {{id:string}} */ each)=>each.id===id);
  const profile=profileOf(row?.agent_id);
  if(!row||typeof profile!=='string'||!profileName.test(profile)||typeof row.hermes_session_id!=='string'||!sessionId.test(row.hermes_session_id)) return {state:'refused'};
  lineOf.set(id,sessionLine(profile,row.hermes_session_id));
 }
 const kept=await Promise.all(owned.map(id=>{ const row=rows.find((/** @type {{id:string}} */ each)=>each.id===id); return held(row.agent_id,row.hermes_session_id).catch(()=>'unreachable'); }));
 if(!kept.every(state=>state==='found')) return {state:'refused'};
 for(const agent of teams) {
  const profile=profileOf(agent);
  if(typeof profile!=='string'||!profileName.test(profile)) return {state:'refused'};
  const chat=await teamSession(agent).catch(()=>({state:'unreachable'}));
  if(chat.state!=='found'||typeof chat.session!=='string'||!sessionId.test(chat.session)) return {state:'refused'};
  lineOf.set(`${teamPrefix}${agent}`,sessionLine(profile,chat.session));
 }
 return {state:'ok',lines:unique.map(name=>/** @type {string} */(lineOf.get(name)))};
}
/** The session of an Agent's Team chat the Engine holds now: its profile's Bot Chat, only read, never made here, so a
 * send refused for another link leaves no chat behind (CodeRabbit on #3726).
 * @param {any} db @param {string} company @param {string} agent */
async function teamChatOf(db,company,agent) {
 const target=await agentEngine(db,{company,agent});
 return target.state==='found'&&target.engine?await target.engine.botChat.held():{state:'unreachable'};
}
/** @param {any} db @param {string} company @param {string} agent @param {string} session */
async function sessionOf(db,company,agent,session) {
 const target=await agentEngine(db,{company,agent});
 return target.state==='found'&&target.engine?await target.engine.sessions.held(session):'unreachable';
}

/**
 * The linked Conversations a message sent again (Try again) carries, checked again as they would be now: its `@session:`
 * lines read from its own row are each the sender's own Conversation's still, or the send is refused.
 * @param {any} db @param {{company:string,person:string,conversation:string,refs:string[]}} send
 * @param {{held?:(agent:string,session:string)=>Promise<string>}} [engine] as linkedChatLines takes it
 * @returns {Promise<{state:'ok',refs:string[]}|{state:'refused'}>}
 */
export async function linkedAgain(db,{company,person,conversation,refs},engine) {
 const links=refs.map(line=>linkedSession(line)).filter(link=>link!==null);
 const sessions=links.map(link=>link.session);
 if(!sessions.length) return {state:'ok',refs};
 const owned=await ownedSessions(db,company,person,sessions);
 if(!owned) return {state:'refused'};
 // A session no Conversation of theirs holds may be a Team chat's, of an Agent they see (#3706): checked again as
 // `team:<Agent>`, and kept only while it is that Team chat's session still, so a deleted Conversation's line never
 // goes as some other chat (CodeRabbit on #3726).
 const seen=owned.size<sessions.length?(await seenAgents(db,company))??[]:[];
 const teamOf=(/** @type {string} */ profile)=>{ const agent=seen.find(each=>each.profile===profile)?.agent; return agent?`${teamPrefix}${agent}`:undefined; };
 const ids=links.map(link=>owned.get(link.session)??teamOf(link.profile));
 if(ids.some(id=>id===undefined)) return {state:'refused'};
 const again=await linkedChatLines(db,{company,person,conversation,chats:/** @type {string[]} */(ids)},engine);
 if(again.state!=='ok') return again;
 if(links.some((link,at)=>!owned.has(link.session)&&again.lines[at]!==sessionLine(link.profile,link.session))) return {state:'refused'};
 const lineOf=new Map(sessions.map((session,at)=>[session,again.lines[at]]));
 return {state:'ok',refs:refs.map(line=>{ const linked=linkedSession(line); return linked?lineOf.get(linked.session)??line:line; })};
}

/**
 * The Team chats a page's messages link (#3706), by the session each line names: a line whose profile is an Agent's the
 * reader sees, while that session is the Agent's Team chat still, read as `team:<Agent>` with the Agent's name, so its chip
 * opens the Team chat (CodeRabbit on #3726). Any other line is named only.
 * @param {any} db the reader's session @param {string} company @param {string[]} lines the `@session:` lines no Conversation of theirs holds
 * @param {{teamSession?:(agent:string)=>Promise<{state:string,session?:string}>}} [engine]
 * @returns {Promise<Map<string,{chat:string,name:string}>>}
 */
export async function linkedTeamChats(db,company,lines,{teamSession=agent=>teamChatOf(db,company,agent)}={}) {
 const links=lines.map(line=>linkedSession(line)).filter(link=>link!==null);
 if(!links.length) return new Map();
 const seen=(await seenAgents(db,company))??[];
 const agents=[...new Set(links.flatMap(link=>{ const agent=seen.find(each=>each.profile===link.profile)?.agent; return agent?[agent]:[]; }))];
 if(!agents.length) return new Map();
 const [{data:rows},chats]=await Promise.all([db.from('hermes_agents').select('id,name').eq('company_id',company).in('id',agents),
  Promise.all(agents.map(agent=>teamSession(agent).catch(()=>({state:'unreachable'}))))]);
 /** @type {Map<string,{chat:string,name:string}>} */
 const found=new Map();
 agents.forEach((agent,at)=>{
  const chat=chats[at]; const name=(Array.isArray(rows)?rows:[]).find((/** @type {{id:string}} */ row)=>row.id===agent)?.name;
  if(chat.state==='found'&&typeof chat.session==='string'&&typeof name==='string') found.set(chat.session,{chat:`${teamPrefix}${agent}`,name});
 });
 return found;
}

/** The sender's own Conversations that hold these sessions, by session; null when they could not be read, which refuses.
 * @param {any} db @param {string} company @param {string} person @param {string[]} sessions @returns {Promise<Map<string,string>|null>} */
async function ownedSessions(db,company,person,sessions) {
 const {data,error}=await db.from('conversations').select('id,hermes_session_id').eq('company_id',company).eq('person_id',person).in('hermes_session_id',[...new Set(sessions)]);
 if(error||!Array.isArray(data)) return null;
 return new Map(data.map((/** @type {{id:string,hermes_session_id:string}} */ row)=>[row.hermes_session_id,row.id]));
}

/**
 * The person's own Conversations a page's messages link, by the session each line names: the Conversation's id where it is
 * one the reader sees, so its chip opens it; a session no Conversation of theirs holds is linked still, and named only.
 * @param {any} db the reader's session @param {string} company @param {string[]} sessions @param {string} [person] whose Conversations only
 * @returns {Promise<Map<string,string>>}
 */
export async function linkedChatsOf(db,company,sessions,person) {
 const wanted=[...new Set(sessions)];
 if(!wanted.length) return new Map();
 const query=db.from('conversations').select('id,hermes_session_id').eq('company_id',company);
 const {data}=await (person?query.eq('person_id',person):query).in('hermes_session_id',wanted);
 return new Map((Array.isArray(data)?data:[]).map((/** @type {{id:string,hermes_session_id:string}} */ row)=>[row.hermes_session_id,row.id]));
}
