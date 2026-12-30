import { isPrint, isRoutineId } from './routine-print.mjs';
import { isUuid } from './uuid.mjs';

// Whose message a Turn answers, for the tools an Agent acts with by that person's right: its whiteboards (#5051, ADR 0092) and the
// questions it leaves (#5559, ADR 0103). gtmworks's plugin says which message that is (gtmworks-plugin/askers.py), the database whose
// (public.agent_turn); here is what the plugin told, read and made safe, and the words another person put in since.
export const sessionId = /^[\w.:-]{1,200}$/; const messageUid = /^[\w.:-]{1,200}$/;

/** Words a person put into a Turn of a Team chat that was running already, an answer to its question: whose, and when (#5051, #5559). @type {{session:string,person:string,at:number}[]} */
const joined = /** @type {any} */ (globalThis)[Symbol.for('gtmworks.agentTurn.joined')] ??= [];
/** The name an Agent's one Team chat goes by here. @param {string} profile */
export const teamChatOf = profile => `team-chat:${profile}`;
/** @param {string} session @param {string} person */
export function wordsJoin(session, person) { const day = Date.now() - 24 * 60 * 60 * 1000; while (joined.length && joined[0].at < day) joined.shift(); joined.push({ session, person: person.toLowerCase(), at: Date.now() }); }
/** Whether anybody but the writer has put words into one of these chats since the Turn began. @param {string[]} sessions @param {string|null} writer @param {number} began in seconds */
const joinedSince = (sessions, writer, began) => joined.some(one => sessions.includes(one.session) && one.person !== writer?.toLowerCase() && one.at >= (began - 5) * 1000);

/** Words an Outside assistant put into a Turn that was running already, a steer or an answer to its question (#5561): in which chat, and when. @type {{session:string,at:number}[]} */
const assistants = /** @type {any} */ (globalThis)[Symbol.for('gtmworks.agentTurn.assistants')] ??= [];
/** @param {string} session */
export function assistantJoins(session) { const day = Date.now() - 24 * 60 * 60 * 1000; while (assistants.length && assistants[0].at < day) assistants.shift(); assistants.push({ session, at: Date.now() }); }

/** Who the tool is used for, as the plugin tells it: the chat's session and the ones it goes on from, and the message this Turn answers.
 * @param {any} by @param {string} profile @returns {Record<string,any>|null} */
export function whoOf(by, profile) {
 if (!by || typeof by !== 'object' || !Array.isArray(by.sessions) || by.sessions.length > 200 || !by.sessions.every((/** @type {any} */ one) => typeof one === 'string' && sessionId.test(one))) return null;
 const nobody = { sessions: by.sessions, asked: false }; const began = Number(by.began) || 0;
 // Words another person put into the Turn since it began take its writer's right off it, for the Agent answers both. Whose a board
 // made there would be cannot be told, so none is (`mixed`), nor for a Team chat's message that names nobody.
 const mixed = { ...nobody, mixed: true };
 // The message is one an Outside assistant sent in the person's name (askers.py reads its mark), or the assistant's words joined it since.
 const assistant = by.assistant === true || assistants.some(one => by.sessions.includes(one.session) && one.at >= (began - 5) * 1000) ? { assistant: true } : {};
 // A private Conversation: its message by its row and its uid, whose writer the database knows.
 if (by.how === 'person') return joinedSince(by.sessions, null, began) ? mixed : { sessions: by.sessions, asked: true, ...Number.isSafeInteger(by.row) ? { row: by.row } : {}, ...typeof by.uid === 'string' && messageUid.test(by.uid) ? { uid: by.uid } : {}, ...assistant };
 // A Team chat: the author gtmworks gave the message when it sent it (lib/team-chat-writer.mjs).
 if (by.how === 'writer' && isUuid(by.writer)) return joinedSince([teamChatOf(profile)], by.writer, began) ? mixed : { person: by.writer.toLowerCase(), ...assistant };
 // A Routine's own Run: its print as it began and as the Engine has it now, compared with the one that was allowed.
 if (by.how === 'routine' && isRoutineId(by.routine) && by.sessions.length) return { ...nobody, routine: by.routine, ...typeof by.now?.name === 'string' ? { name: by.now.name.slice(0, 200) } : {}, ...isPrint(by.print) ? { print: by.print } : {}, ...isPrint(by.now?.print) ? { now: by.now.print } : {} };
 return by.how === 'unknown' ? mixed : nobody;
}
