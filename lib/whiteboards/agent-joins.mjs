import { appUrl } from '../app-origin.mjs';
import { companyEngine } from '../engine/handle.mjs';
import { isTaskId } from '../task-id.mjs';
import { joinAt, joinRead, joinTask } from './joins.mjs';
import { worksOf } from './works.mjs';

// The Tasks an Agent names to join nodes of a whiteboard to (#5425, ADR 0092), found before its acts are worked out (./agent-acts.mjs):
// each by its id, on whichever of the Company's Kanban boards it is, or by its address in gtmworks. It is joined only when the person
// being answered may open it. In a Run that is nobody's (ADR 0092 items 2 and 3) there is no such person, and it is enough that the Task is there: the
// node keeps its id alone, and each reader is told of it by their own right.
/** @typedef {{join:string}|{reason:'taskInvalid'|'taskGone'|'taskClosed'|'taskUnread'}} Named */

/** What each ask names, by the words it was named with. @param {any[]} asks @returns {string[]} */
const namesIn = asks => [...new Set(asks.flatMap(ask => ask && typeof ask === 'object' && ['string', 'number'].includes(typeof ask.task) ? [String(ask.task).trim()] : []))].filter(Boolean);

/** @param {any} db reads as the person @param {{company:string,person:string|null,slug:string,asks:any[]}} asked @returns {Promise<Map<string,Named>>} */
export async function tasksNamed(db, { company, person, slug, asks }) {
 const names = namesIn(asks); /** @type {Map<string,Named>} */ const named = new Map(); if (!names.length) return named;
 /** Where each may be. @type {Map<string,string[]>} */ const places = new Map(); const ids = names.filter(isTaskId);
 for (const name of names) if (!isTaskId(name)) { const join = joinAt(name, { origin: appUrl('/').origin, slug }); if (join && joinRead(join)?.kind === 'task') places.set(name, [join]); else named.set(name, { reason: 'taskInvalid' }); }
 // An id says no board. The ones the Company has are the Engine's to name.
 const engine = await companyEngine(company).catch(() => null); const listed = ids.length ? await engine?.boards.list().catch(() => null) : null;
 for (const id of ids) if (listed?.state === 'found') places.set(id, [...new Set(['default', ...listed.boards.map(board => board.slug)])].flatMap(board => joinTask(board, id) ?? [])); else named.set(id, { reason: 'taskUnread' });
 const joins = [...new Set([...places.values()].flat())]; const states = !joins.length || !engine ? {} : person ? await seenBy(db, { company, person, joins }) : await there(engine, joins);
 for (const [name, own] of places) {
  const at = (/** @type {string} */ state) => own.find(join => (states[join] ?? 'unread') === state); const join = at('found');
  named.set(name, join ? { join } : { reason: at('closed') ? 'taskClosed' : at('unread') ? 'taskUnread' : 'taskGone' });
 }
 return named;
}

/** How each stands for a person: found, closed to them, gone, or not read. @param {any} db @param {{company:string,person:string,joins:string[]}} asked @returns {Promise<Record<string,string>>} */
async function seenBy(db, asked) { const read = await worksOf(db, asked).catch(() => null); return Object.fromEntries(Object.entries(read?.works ?? {}).map(([join, { state }]) => [join, state])); }

/** Whether each is there, asked for nobody. @param {NonNullable<Awaited<ReturnType<typeof companyEngine>>>} engine @param {string[]} joins @returns {Promise<Record<string,string>>} */
async function there(engine, joins) {
 /** @type {Map<string,{join:string,id:string}[]>} */ const boards = new Map(); for (const join of joins) { const one = joinRead(join); if (one?.kind === 'task') boards.set(one.board, [...boards.get(one.board) ?? [], { join, id: one.id }]); }
 const read = await Promise.all([...boards].map(async ([board, own]) => { const tasks = await engine.boardFor(board).tasks(own.map(one => one.id)).catch(() => null); return own.map(({ join, id }) => { const one = tasks?.get(id); return [join, one?.state === 'missing' || one?.card?.status === 'archived' ? 'gone' : one?.state === 'found' ? 'found' : 'unread']; }); }));
 return Object.fromEntries(read.flat());
}
