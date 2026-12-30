import { tabBoard } from './chat-tabs.mjs';
import { readCompanyBoards } from './company-boards.mjs';
import { planBoardAsked } from './plan-board-gate.mjs';
import { listBoards } from './whiteboards/server.mjs';

// The names of the boards a person has open as tabs (#5171, app/chat-tabs.tsx), for the side panel's one poll (app/api/sidebar): each
// asked of what holds it, as the person may see it now. gtmworks keeps none of them; which boards are open stays in the browser.
// A kind that could not be read says nothing of its boards, so its tabs stay as they are.
/** @typedef {{company:string,person:string,role:string}} Reader */
/** @typedef {{kanban?:typeof readCompanyBoards,plan?:typeof planBoardAsked,patience?:number,now?:()=>number}} Reads */

// The Engine's list of boards is one for the whole Company, so it is asked for once however many poll, as the Agents' projects are
// (lib/project-marks.mjs), and held in memory this long, a failed read shorter; one that does not name a board asked for, made
// since or gone, is read again.
const freshFor = 15000, failedFor = 5000;
/** How long the poll waits for the Engine's or the Plan board's names before it answers without them. */
const waitsFor = 2000;
/** @typedef {Map<string,string>|null} Names */
/** @type {Map<string,{at:number,failed:boolean,read:Promise<Names>}>} */
const held = /** @type {any} */(globalThis)[Symbol.for('gtmworks.kanban-names')] ??= new Map();
/** The Company's boards changed here: their names are read again. @param {string} company */
export const forgetKanbanNames = company => { held.delete(company.toLowerCase()); };

/** @param {any} db @param {string} company @param {string[]} slugs @param {Reads} reads @returns {Promise<Names>} */
async function kanbanNames(db, company, slugs, { kanban = readCompanyBoards, now = Date.now }) {
 const key = company.toLowerCase(), at = now(); for (const [one, { at: read, failed }] of held) if (at - read >= (failed ? failedFor : freshFor)) held.delete(one);
 const last = held.get(key), told = await last?.read;
 if (last && (!told || slugs.every(slug => told.has(slug)))) return told ?? null;
 // Another poll may have asked again meanwhile.
 const newer = held.get(key); if (newer && newer !== last) return newer.read;
 const made = { at, failed: false, read: kanban(db, { company }).then(read => read.state === 'found' && read.boards ? new Map(read.boards.map(board => [board.slug, board.name])) : null).catch(() => null) };
 held.set(key, made); void made.read.then(names => { made.failed = !names; }); return made.read;
}

/** @param {any} db @param {Reader} reader @param {string[]} ids @param {Reads} reads */
async function planNames(db, { company, person, role }, ids, { plan = planBoardAsked, patience = waitsFor }) {
 const { data: row } = await db.from('companies').select('id,slug,name').eq('id', company).maybeSingle(); if (!row) return null;
 const said = await plan(db, { company: row, role, person }, { path: `/api/me/board-names?boards=${ids.join(',')}`, patience });
 return said.state === 'answered' && said.status === 200 && Array.isArray(said.answer?.boards) ? new Map(said.answer.boards.map((/** @type {any} */ board) => [board.id, String(board.name)])) : null;
}

/** @param {any} db @param {string} company */
async function whiteboardNames(db, company) {
 const { data, error } = await listBoards(db, company);
 return error || !Array.isArray(data) ? null : new Map(data.flatMap(board => board.archived ? [] : [[board.id, String(board.title ?? board.topic ?? '')]]));
}

/**
 * Each board of these tabs by its tab: its name (empty while nobody has named it), null for one archived, closed, deleted or not the
 * person's to see, and nothing for one that could not be told.
 * @param {any} db reads as the person @param {Reader} reader @param {string[]} tabs @param {Reads} [reads] @returns {Promise<Record<string,string|null>>}
 */
export async function tabBoards(db, reader, tabs, reads = {}) {
 const asked = tabs.flatMap(key => { const board = tabBoard(key); return board ? [{ key, ...board }] : []; });
 /** @param {string} kind @param {(ids:string[])=>Promise<Map<string,string>|null>} read */
 const of = async (kind, read) => {
  const own = asked.filter(board => board.kind === kind); if (!own.length) return [];
  /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer; const late = new Promise(done => { timer = setTimeout(() => done(null), reads.patience ?? waitsFor); });
  const names = /** @type {Map<string,string>|null} */(await Promise.race([read(own.map(board => board.id)).catch(() => null), late])); clearTimeout(timer);
  return names ? own.map(({ key, id }) => [key, names.get(id) ?? null]) : [];
 };
 return Object.fromEntries((await Promise.all([of('plan', ids => planNames(db, reader, ids, reads)), of('kanban', async slugs => kanbanNames(db, reader.company, slugs, reads)), of('whiteboard', () => whiteboardNames(db, reader.company))])).flat());
}
