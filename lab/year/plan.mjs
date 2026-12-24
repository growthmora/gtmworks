// What the year-old Company holds, said once: both the database's rows (seed.mjs) and the Engine's (fill.mjs) are read from here.
import { agentName, dice, hex, now, personName, span, topics, uuid } from './words.mjs';
// 60 people and 40 Agents with the demo's own four people and Lead's four Agents (scripts/demo-seed.mjs), which this Company starts from.
export const sizes = { people: 56, left: 30, agents: 36, chats: 3000, mine: 1000, archived: 300, team: 15000, longChat: 5000, routines: 300, skills: 200, files: 2000, boards: 25, cards: 4000, bigBoard: 1200, log: 40000, notes: 500, tasks: 1200 };
const roles = n => n < 5 ? 'owner' : n < 17 ? 'manager' : n < 45 ? 'contributor' : 'viewer';
/** Person 0 is the one the browser signs in as. */
export const people = Array.from({ length: sizes.people + sizes.left }, (_, n) => ({ n, id: uuid(`person:${n}`), name: n ? personName(n) : 'Omar Year', email: `year${n}@example.com`,
 role: n < sizes.people ? roles(n) : n % 3 ? 'contributor' : 'manager', left: n >= sizes.people ? Math.round(now - span * ((n - sizes.people) / sizes.left) * 0.9) : null }));
export const agents = Array.from({ length: sizes.agents - 1 }, (_, n) => { const id = uuid(`agent:${n}`); return { n, id, name: agentName(n), profile: `ag-${id.replaceAll('-', '')}` }; });
/** Private chats, newest activity first by `last`: person 0 has `mine` of them, 300 archived; the last one of all is ten months old and says a word nothing else does. */
export const chats = (() => { const roll = dice('chats'); return Array.from({ length: sizes.chats }, (_, n) => {
 const mine = n < sizes.mine; const person = mine ? 0 : 1 + roll.int(44); const agent = roll.int(4) ? roll.int(12) : roll.int(agents.length);
 const started = Math.round(now - roll() * span); const count = n === 0 ? sizes.longChat : 2 + 2 * roll.int(6);
 return { n, id: uuid(`chat:${n}`), session: `year-chat-${n}`, person, agent, title: n === 0 ? 'The long one' : n === 700 ? 'Ten months ago: pomegranate' : roll.int(12) === 0 ? null : roll.int(3) ? roll.of(topics) : `${roll.of(topics)} ${n}`,
  started: n === 700 ? Math.round(now - 305 * 86400) : n === 0 ? Math.round(now - 200 * 86400) : started, count, archived: mine && n >= sizes.mine - sizes.archived, pinned: mine && n > 0 && n < 12 };
}); })();
export const routines = (() => { const roll = dice('routines'); return Array.from({ length: sizes.routines }, (_, n) => ({ n, id: hex(`routine:${n}`, 12), agent: n < 40 ? 0 : n % agents.length, name: `${roll.of(['Morning numbers', 'تقرير الصباح', 'Weekly report', 'مراجعة الإعلانات', 'Inbox check'])}${n % 3 ? ` ${n}` : ''}`,
 daily: n % 3 === 0, hour: 5 + n % 16 })); })();
export const boards = Array.from({ length: sizes.boards }, (_, n) => ({ n, id: uuid(`board:${n}`), name: n === 0 ? 'Content calendar' : `${topics[n % topics.length]} ${n}`, cards: n === 0 ? sizes.bigBoard : n < 24 ? 117 : sizes.cards - sizes.bigBoard - 23 * 117, by: n % 5 }));
