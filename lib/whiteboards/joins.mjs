// Which piece of work a node of a whiteboard became or was joined to (#5053, ADR 0092): a Task of the Kanban board or a card of
// the Plan board, by its id alone. What it is called, how it is going and who has it are read from where it lives each time.
import { isUuid } from '../uuid.mjs';
/** @typedef {{kind:'task',board:string,id:string}|{kind:'card',id:string}} Join */
const task = /^task:([a-z0-9][a-z0-9_-]{0,63}):([A-Za-z0-9_-]{1,64})$/;
const card = /^card:([0-9a-f-]{36})$/;

/** The join a node keeps, read. @param {unknown} value @returns {Join|null} */
export function joinRead(value) {
 if (typeof value !== 'string') return null;
 const one = task.exec(value); if (one) return { kind: 'task', board: one[1], id: one[2] };
 const two = card.exec(value); return two && isUuid(two[1]) ? { kind: 'card', id: two[1] } : null;
}
/** The same, as it is kept; null for what is none. @param {unknown} value */
export const joinOf = value => joinRead(value) ? /** @type {string} */ (value) : null;
/** @param {string} board @param {string} id */
export const joinTask = (board, id) => joinOf(`task:${board || 'default'}:${id}`);
/** @param {string} id */
export const joinCard = id => joinOf(`card:${id.toLowerCase()}`);

/** The Task or the card of this Company an address of gtmworks opens, when that is all that was pasted.
 * @param {string} text @param {{origin:string,slug:string}} here @returns {string|null} */
export function joinAt(text, { origin, slug }) {
 const written = text.trim(); if (!written || /\s/.test(written)) return null;
 let url; try { url = new URL(written, origin); } catch { return null; }
 if (url.origin !== origin) return null;
 if (url.pathname === `/c/${slug}/work/kanban` && url.searchParams.get('card')) return joinTask(url.searchParams.get('board') ?? '', /** @type {string} */(url.searchParams.get('card')));
 const found = new RegExp(`^/c/${slug.replace(/[^\w-]/g, '')}/plan/c/([0-9a-fA-F-]{36})(?:/|$)`).exec(url.pathname);
 return found ? joinCard(found[1]) : null;
}
