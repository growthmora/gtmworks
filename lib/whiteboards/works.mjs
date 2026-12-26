import { createHash } from 'node:crypto';
import { columnOfCard, columnText } from '../board-columns.mjs';
import { canCreateCard } from '../card-permissions.mjs';
import { agentsByProfile, reachedWithoutAgent } from '../company-board.mjs';
import { companyEngine, seenAgents } from '../engine/handle.mjs';
import { planBoardAsked } from '../plan-board-gate.mjs';
import { memberRole } from '../shared-reads.mjs';
import { joinOf, joinRead } from './joins.mjs';

// How the Tasks and the Plan cards that nodes of a whiteboard are joined to are going (#5053, ADR 0092), as one person may read
// each: asked all together, from the Engine's board and the Plan board, every time. Nothing of it is kept with the whiteboard.
// With it comes what came of a finished Task (#5243): the first letters of its result, or of its latest summary where it has none, and
// when it was finished. A Task the reader may not open says that it is finished and when, and no word of it.
/** @typedef {{id:string|null,name:string,agent?:boolean}} Who */
/** What came of a finished Task: its first letters, none when nothing was written; `more`: they are not all of it; `print`: what they are known by, so a
 * reader who holds them is told `same` and is not sent them again. @typedef {{words:string,more?:boolean,print?:string}|{same:true,print:string}} Came */
/** `closed`: it is there and this person may not read it. `gone`: archived or deleted, `archived` where that is known. `off`: the Plan board is off. `unread`: it could not be read now.
 * @typedef {{state:'closed',done?:boolean,at?:number}|{state:'gone',archived?:boolean}|{state:'off'}|{state:'unread',done?:boolean,at?:number}
 *  |{state:'found',title:string,status:string,done:boolean,failed?:boolean,who:Who[],after?:string[],at?:number,by?:Who,came?:Came}} Work
 * `after`: which of the other Tasks asked for a Task waits for, as the Engine holds it (#5149); `failed`: it is blocked because the Engine gave up on it; `at`: when it was
 * finished, in milliseconds, where that is known; `by`: who completed a Plan card, where the Plan board knows; `came`: none where it was not asked for or is not known. An `unread` one that
 * is `done` is the page's own: what it knew before (app/c/[slug]/work/whiteboards/canvas/use-works.ts) */
/** @typedef {{engine?:typeof companyEngine,seen?:typeof seenAgents,reached?:typeof reachedWithoutAgent,plan?:typeof planBoardAsked}} Reads */
/** As many as a board holds things. */
export const mostWorks = 2000;
/** As many cards as the Plan board answers at once (addons/plan-board/store/whiteboards.mjs mostJoined). */
const together = 500;
/** How much of what came of a Task a page draws, and an Agent that reads a branch is given: one letter less than the most the Engine's read gives
 * (lib/engine/board.mjs mostWords), or a longer one would be cut and not said to be. */
export const pageWords = 600; export const agentWords = 4000;
/** The end of the second the Engine says a Task was finished in, so that one finished in the very second a person kept its Decision counts as after it. @param {any} card */
const finished = ({ completedAt }) => Number.isFinite(completedAt) ? { at: completedAt * 1000 + 999 } : {};
/** @param {any} card @param {number} most @param {string|undefined} held @returns {{came?:Came}} */
function cameOf({ result, summary, latestSummary, completedAt }, most, held) {
 if (!most) return {}; // It comes cut at one letter more than asked for, and that letter may be a space, so it is counted before the end is trimmed.
 const all = [...String(result || latestSummary || summary || '').trimStart()];
 // A plugin from before it says neither the words nor when: that is not known, and not that nothing was written.
 if (!all.length) return Number.isFinite(completedAt) ? { came: { words: '' } } : {};
 const words = all.slice(0, most).join('').trimEnd(); const more = all.length > most; const print = createHash('sha256').update(`${more}${words}`).digest('base64url').slice(0, 12);
 return { came: print === held ? { same: true, print } : { words, ...more ? { more } : {}, print } };
}

/** @param {any} db reads as the person @param {{company:string,person:string,joins:string[],may?:boolean,words?:number,held?:Record<string,string>}} asked `may`: also which of the two they may make; `words`: how much of what
 * came of each finished Task; `held`: the `print` of what the asker holds already, by join
 * @param {Reads} [reads] @returns {Promise<{works:Record<string,Work>,may?:{task:boolean,card:boolean}}|null>} null when who they are could not be read */
export async function worksOf(db, { company, person, joins, may = false, words = 0, held = {} }, reads = {}) {
 const named = [...new Set(joins)].flatMap(join => { const read = joinRead(join); return read && joinOf(join) ? [{ join, ...read }] : []; });
 /** @type {Record<string,Work>} */ const works = {}; const tasks = named.filter(one => one.kind === 'task'); const cards = named.filter(one => one.kind === 'card');
 const [{ data: member }, { data: row }] = await Promise.all([memberRole(db, company, person), cards.length || may ? db.from('companies').select('id,slug,name').eq('id', company).maybeSingle() : { data: null }]);
 if (!member?.role) return null;
 const plan = reads.plan ?? planBoardAsked; const ask = (/** @type {{path:string,body?:object}} */ asked) => row ? plan(db, { company: row, role: member.role, person }, asked) : Promise.resolve(/** @type {{state:'failed'}} */({ state: 'failed' }));
 const [places] = await Promise.all([
  may && canCreateCard(member) ? ask({ path: '/api/whiteboards/places' }) : null,
  tasks.length ? tasksOf(db, { company, person, tasks, words, held }, works, reads) : null,
  ...Array.from({ length: Math.ceil(cards.length / together) }, (_, part) => cardsOf(ask, cards.slice(part * together, (part + 1) * together), works)),
 ]);
 return { works, ...may ? { may: { task: canCreateCard(member), card: places?.state === 'answered' && places.status === 200 && places.answer?.boards?.length > 0 } } : {} };
}

/** @param {any} db @param {{company:string,person:string,tasks:{join:string,board:string,id:string}[],words:number,held:Record<string,string>}} asked @param {Record<string,Work>} works @param {Reads} reads */
async function tasksOf(db, { company, person, tasks, words, held }, works, reads) {
 for (const { join } of tasks) works[join] = { state: 'unread' };
 const [engine, seen] = await Promise.all([(reads.engine ?? companyEngine)(company, { reader: db }), (reads.seen ?? seenAgents)(db, company)]); if (!engine || !seen) return;
 const shape = await engine.board.workflow().catch(() => null); const workflow = shape?.state === 'found' ? shape.workflow : null; const { byProfile, hidden } = agentsByProfile(seen, engine.profiles);
 await Promise.all([...new Set(tasks.map(task => task.board))].map(async board => {
  const own = tasks.filter(task => task.board === board); const on = engine.boardFor(board); const read = await on.tasks(own.map(task => task.id), words ? { words: words + 1 } : {}).catch(() => null); if (!read) return;
  const joinsOf = new Map(own.map(({ id, join }) => [id, join]));
  const known = new Map([...read].flatMap(([id, one]) => one.state === 'found' ? [[id, one.card]] : []));
  // A Task with no Agent is seen as its board shows it (lib/company-board.mjs).
  const loose = await (reads.reached ?? reachedWithoutAgent)(db, { profiles: engine.profiles, board: on }, { company, me: person, seen, board, known, cards: [...known].map(([id, card]) => ({ id, assignee: card.assignee ?? null })) }).catch(() => null);
  for (const { join, id } of own) {
   const one = read.get(id);
   if (one?.state === 'missing') { works[join] = { state: 'gone' }; continue; }
   if (one?.state !== 'found') continue;
   const card = /** @type {any} */(one.card); if (!card.assignee && !loose) continue;
   const done = card.status === 'done';
   if (card.assignee ? hidden(card.assignee) : !loose?.has(id)) { works[join] = { state: 'closed', ...done ? { done, ...finished(card) } : {} }; continue; }
   if (card.status === 'archived') { works[join] = { state: 'gone', archived: true }; continue; }
   const agent = card.assignee ? byProfile.get(card.assignee) : null; const column = columnOfCard(workflow, card);
   const after = (card.waitsFor ?? []).flatMap((/** @type {{id:string}} */ link) => joinsOf.get(link.id) ?? []);
   works[join] = { state: 'found', title: String(card.title ?? ''), status: column ? columnText(workflow, column) : String(card.status), done, ...card.gaveUp ? { failed: true } : {}, who: agent ? [{ id: agent.id, name: agent.name, agent: true }] : [], ...after.length ? { after } : {}, ...done ? { ...finished(card), ...cameOf(card, words, held[join]) } : {} };
  }
 }));
}

/** @param {any} one @returns {Who} */
const named = one => ({ id: one.id, name: String(one.name ?? ''), ...one.agent ? { agent: true } : {} });
/** @param {any} said */
const completedOf = said => { const at = Date.parse(said.at); return { ...Number.isFinite(at) ? { at } : {}, ...said.by?.name ? { by: named(said.by) } : {} }; };
/** @param {(asked:{path:string,body?:object})=>ReturnType<typeof planBoardAsked>} ask @param {{join:string,id:string}[]} cards @param {Record<string,Work>} works */
async function cardsOf(ask, cards, works) {
 const said = await ask({ path: '/api/whiteboards/joined', body: { cards: cards.map(card => card.id) } });
 const told = new Map(said.state === 'answered' && said.status === 200 && Array.isArray(said.answer?.cards) ? said.answer.cards.map((/** @type {any} */ card) => [card.id, card]) : []);
 for (const { join, id } of cards) {
  const card = told.get(id);
  works[join] = said.state === 'off' ? { state: 'off' } : !card ? { state: 'unread' } : card.state !== 'found' ? { state: card.state }
   : { state: 'found', title: card.name, status: card.list, done: card.complete === true, who: card.people.map(named).filter((/** @type {Who} */ one) => one.name), ...card.complete === true && card.completed ? completedOf(card.completed) : {} };
 }
}
