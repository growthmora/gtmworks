import { openTodos } from '../card-description.mjs';

// Whether a Goal, a Strategy or a Decision on a whiteboard is agreed to (#5241, ADR 0095). The database keeps each time a person
// agreed to it, kept it or stopped it, with the words as they were (public.whiteboard_marks); what the node is now is stored
// nowhere and worked out here, for the page and for an Agent alike, from its newest mark, its words and the reader's own day.
/** @typedef {{title:string,note:string,level:string}} Words */
/** One time it was agreed to, kept or stopped, newest first on its node. `by` and `owner` are people of the board's `people`; `look`:
 * the day it is looked at again. The words are there once the page has read it (`withWords`).
 * @typedef {{id:number,how:'agreed'|'kept'|'stopped',by:string,at:string,why?:string,owner?:string,look?:string} & Words} Mark */
/** `look`: agreed, and its day has come, or work came back to it since (#5243). @typedef {'proposed'|'agreed'|'look'|'stopped'} State */
/** `mark`: the newest, null while nobody agreed to it or stopped it; `changed`: its words are not the ones last agreed to;
 * `day`: its day has come; `back`: the work that came back since it was last agreed to or kept, the latest first. @template [B=any] @typedef {{state:State,mark:Mark|null,changed:boolean,day:boolean,back:B[]}} Agreement */

const levels = ['goal', 'strategy', 'decision'];
/** Whether a level is one that people agree to. @param {unknown} level */
export const agreedTo = level => levels.includes(/** @type {string} */(level));
const states = /** @type {readonly State[]} */ (['proposed', 'agreed', 'look', 'stopped']);
/** A state by its word, as an Agent asks for it; null for anything else. @param {unknown} value @returns {State|null} */
export const readState = value => { const word = typeof value === 'string' ? value.trim().toLowerCase().replace(/^needs a look$/, 'look') : ''; return states.find(state => state === word) ?? null; };

/** A node's words, as they are agreed to. @param {Record<string,any>} data @returns {Words} */
export const wordsOf = ({ title, note, level }) => ({ title: String(title ?? ''), note: String(note ?? ''), level: String(level ?? '') });
/** Whether two are the same words: a to-do that was ticked or opened again changes none. @param {Words} a @param {Words} b */
export const sameWords = (a, b) => a.title === b.title && a.level === b.level && (a.note === b.note || openTodos(a.note) === openTodos(b.note));

/** What the server sends of a thing's marks, with the words it left out: those the same as the mark's after it, or as the node's now.
 * @template {{data:Record<string,any>,marks?:any[]}} T @param {T} thing @returns {T} */
export function withWords(thing) {
 if (!thing.marks) return thing; let last = wordsOf(thing.data);
 return { ...thing, marks: thing.marks.map(mark => { const { title = last.title, note = last.note, level = last.level } = mark; last = { title, note, level }; return { ...mark, ...last }; }) };
}

/** Whether a node's words are its newest mark's: worked out once for a node as it is, for a map asks it of all of them at every step. @type {WeakMap<object,boolean>} */
const stands = new WeakMap();
/** @param {{data:Record<string,any>,marks?:Mark[]}} thing @param {Mark} mark */
function asAgreed(thing, mark) { let same = stands.get(thing); if (same === undefined) stands.set(thing, same = sameWords(wordsOf(thing.data), mark)); return same; }

/** @template {{at:number|null}} B @param {{data:Record<string,any>,marks?:Mark[]}} thing @param {string} today the reader's own day, as 2026-12-26
 * @param {readonly B[]} [came] the finished work of a Decision (./came-back.mjs cameBack): it marks no Goal and no Strategy @returns {Agreement<B>|null} null for a node nobody agrees to */
export function agreementOf(thing, today, came = []) {
 if (!agreedTo(thing.data.level)) return null; const mark = thing.marks?.[0] ?? null; const rest = { mark, changed: false, day: false, back: [] };
 if (!mark) return { ...rest, state: 'proposed' };
 if (mark.how === 'stopped') return { ...rest, state: 'stopped' };
 if (!asAgreed(thing, mark)) return { ...rest, state: 'proposed', changed: true };
 const day = Boolean(mark.look && mark.look <= today); const back = came.length && thing.data.level === 'decision' ? came.filter(one => one.at !== null && one.at > Date.parse(mark.at)) : [];
 return { ...rest, state: day || back.length ? 'look' : 'agreed', day, back };
}
