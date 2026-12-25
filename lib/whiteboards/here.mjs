// Who is at a whiteboard now (#5051, ADR 0092): the node each person who has it open is writing in, told by their page's socket
// (./stream.mjs), so an Agent leaves it alone, and the Agents that are changing it, told by their tools (./agent.mjs), so every
// open page shows whose hand it is. Kept in the web server's memory alone, as ./nudge.mjs is, and gone in moments.
/** @typedef {{typing:Map<object,string>,agents:Map<string,number>,told:Set<()=>void>}} Here */
/** @type {Map<string,Here>} */
const boards = /** @type {any} */ (globalThis)[Symbol.for('gtmworks.whiteboards.here')] ??= new Map();
const lasts = 10_000;
const at = (/** @type {string} */ board) => { const id = board.toLowerCase(); let here = boards.get(id); if (!here) boards.set(id, here = { typing: new Map(), agents: new Map(), told: new Set() }); return here; };
/** A board nobody is at is kept no longer. */
const letGo = (/** @type {string} */ board) => { const id = board.toLowerCase(); const here = boards.get(id); if (here && !here.typing.size && !here.agents.size && !here.told.size) boards.delete(id); };

/** The node one page is writing in, or none any more. @param {string} board @param {object} page @param {string|null} node */
export function writesIn(board, page, node) { const here = at(board); if (node) here.typing.set(page, node.toLowerCase()); else here.typing.delete(page); letGo(board); }
/** The nodes people are writing in. @param {string} board @returns {Set<string>} */
export const writtenIn = board => new Set(boards.get(board.toLowerCase())?.typing.values());
/** An Agent is at work on a board, for a few seconds after each thing it does. @param {string} board @param {string} agent @param {number} [time] */
export function agentWorks(board, agent, time = lasts) {
 const here = at(board); const until = Date.now() + time; here.agents.set(agent, until); for (const told of here.told) told();
 setTimeout(() => { if (here.agents.get(agent) !== until) return; here.agents.delete(agent); for (const told of here.told) told(); letGo(board); }, time).unref?.();
}
/** @param {string} board @returns {string[]} */
export const agentsAt = board => [...boards.get(board.toLowerCase())?.agents.keys() ?? []];
/** @param {string} board @param {()=>void} told @returns {()=>void} the end of it */
export function onAgents(board, told) { at(board).told.add(told); return () => { boards.get(board.toLowerCase())?.told.delete(told); letGo(board); }; }

/** Words a person put into a Turn of a Team chat that was running already, an answer to its question: whose, and when (#5051,
 * ./agent.mjs). @type {{session:string,person:string,at:number}[]} */
const joined = /** @type {any} */ (globalThis)[Symbol.for('gtmworks.whiteboards.joined')] ??= [];
/** The name an Agent's one Team chat goes by here. @param {string} profile */
export const teamChatOf = profile => `team-chat:${profile}`;
/** @param {string} session @param {string} person */
export function wordsJoin(session, person) { const day = Date.now() - 24 * 60 * 60 * 1000; while (joined.length && joined[0].at < day) joined.shift(); joined.push({ session, person: person.toLowerCase(), at: Date.now() }); }
/** Whether anybody but the writer has put words into one of these chats since the Turn began. @param {string[]} sessions @param {string|null} writer @param {number} began in seconds */
export const joinedSince = (sessions, writer, began) => joined.some(one => sessions.includes(one.session) && one.person !== writer?.toLowerCase() && one.at >= (began - 5) * 1000);
