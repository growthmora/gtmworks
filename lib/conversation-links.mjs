import { isUuid } from './uuid.mjs';
import { seenAgents } from './engine/handle.mjs';

// A Conversation linked in a message (#1505, spec #1460 story 69, A16; design-reference-conversation: 1-box-draft-attachments,
// "Dragging onto the box"): a person drags one of their own Conversations onto the box, and the message carries it as a
// reference the Agent reads. Hermes Desktop links a chat as `@session:<profile>/<stored id>` in the message's words
// (apps/desktop/src/app/chat/composer/inline-refs.ts); the Engine does not expand it, and the Agent reads the session with
// its `session_search` tool, which opens the named profile's sessions read-only, another Agent's included
// (docs/engine-probes/conversation-socket.md section 11). gtmworks writes the same line, at the head of the message as a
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

/**
 * The lines the Conversations a message links are sent as, each checked for the person sending it: one of their own
 * Conversations in this Company (asked by their own id, and read as them: conversations_read holds a person to their own
 * rows), with an Agent they may talk to (one of the Agents they see), other than the one the message is sent in, whose session the
 * Engine holds. Any that is not is refused, and nothing is sent.
 * @param {any} db the sender's session
 * @param {{company:string,person:string,conversation:string,chats:string[]}} link
 * @returns {Promise<{state:'ok',lines:string[]}|{state:'refused'}>}
 */
export async function linkedChatLines(db,{company,person,conversation,chats}) {
 if(!chats.length) return {state:'ok',lines:[]};
 const unique=[...new Set(chats)];
 if(unique.length!==chats.length||unique.length>maxLinkedChats||!unique.every(isUuid)||unique.includes(conversation)) return {state:'refused'};
 const [{data:rows,error},seen]=await Promise.all([
  db.from('conversations').select('id,agent_id,hermes_session_id').eq('company_id',company).eq('person_id',person).in('id',unique),
  seenAgents(db,company)]);
 if(error||!Array.isArray(rows)||!seen) return {state:'refused'};
 /** @type {string[]} */
 const lines=[];
 for(const id of unique) {
  const row=rows.find((/** @type {{id:string}} */ each)=>each.id===id);
  const profile=row?.agent_id?seen.find(agent=>agent.agent===row.agent_id)?.profile:undefined;
  if(!row||typeof profile!=='string'||!profileName.test(profile)||typeof row.hermes_session_id!=='string'||!sessionId.test(row.hermes_session_id)) return {state:'refused'};
  lines.push(sessionLine(profile,row.hermes_session_id));
 }
 return {state:'ok',lines};
}

/**
 * The person's own Conversations a page's messages link, by the session each line names: the Conversation's id where it is
 * one the reader sees, so its chip opens it; a session no Conversation of theirs holds is linked still, and named only.
 * @param {any} db the reader's session @param {string} company @param {string[]} sessions
 * @returns {Promise<Map<string,string>>}
 */
export async function linkedChatsOf(db,company,sessions) {
 const wanted=[...new Set(sessions)];
 if(!wanted.length) return new Map();
 const {data}=await db.from('conversations').select('id,hermes_session_id').eq('company_id',company).in('hermes_session_id',wanted);
 return new Map((Array.isArray(data)?data:[]).map((/** @type {{id:string,hermes_session_id:string}} */ row)=>[row.hermes_session_id,row.id]));
}
