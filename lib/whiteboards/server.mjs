import { isUuid } from '../uuid.mjs';
import { kindOf } from './kinds.mjs';
import { nudge } from './nudge.mjs';

// The one place on the server a whiteboard is read and changed (#5050, ADR 0090): the page's routes come here, and so do the
// tools of an Agent later, each with the database session of the person it is done for. What a kind may hold is said by the
// kind (./kinds.mjs); who may do what is said by the database's functions (public.whiteboard_…), which every call ends in.
/** @typedef {import('./doc.mjs').Act} Act @typedef {import('./doc.mjs').Answer} Answer */
/** @typedef {{rpc:(name:string,args?:object)=>PromiseLike<{data:any,error:any}>,from:(table:string)=>any}} Db */

/** What a refusal of the database's is to the page: its word and the answer's status; null for a fault. @param {any} error @returns {{reason:string,status:number}|null} */
export function refusal(error) {
 const reason = /\bwhiteboard[A-Z][A-Za-z]+/.exec(String(error?.message ?? ''))?.[0]; const code = String(error?.code ?? '');
 if (code === 'P0002') return { reason: 'whiteboardNotFound', status: 404 };
 if (code === '42501') return { reason: reason ?? 'whiteboardReadOnly', status: 403 };
 if (code === '55000' || code === '54000') return { reason: reason ?? 'whiteboardInvalid', status: 409 };
 // A value the tables refuse: not of its type, or against a check.
 return /^2[23]/.test(code) ? { reason: 'whiteboardInvalid', status: 400 } : null;
}

const number = (/** @type {unknown} */ value) => typeof value === 'number' && Number.isFinite(value);
const place = (/** @type {unknown} */ value) => value === null || number(value);

/** The acts as they may be kept: each of a shape the database takes, with a node's words made safe by its kind. Null when one
 * is not an act. @param {unknown} acts @param {(id:string)=>string|undefined} kindNamed the kind of a thing that is there @returns {Act[]|null} */
export function cleanActs(acts, kindNamed) {
 if (!Array.isArray(acts) || !acts.length || acts.length > 500) return null;
 /** @type {Map<string,string>} */ const made = new Map(); /** @type {Act[]} */ const kept = [];
 for (const act of acts) {
  if (!act || typeof act !== 'object') return null;
  if (act.op === 'remove') {
   if (!Array.isArray(act.ids) || !act.ids.length || act.ids.length > 2000 || !act.ids.every(isUuid)) return null;
   kept.push({ op: 'remove', ids: act.ids }); continue;
  }
  if (act.op === 'board') {
   const set = act.set && typeof act.set === 'object' ? act.set : null; if (!set) return null;
   /** @type {{title?:string|null,grows?:'left'|'right'|'both'|null}} */ const own = {};
   if ('title' in set) { if (set.title !== null && typeof set.title !== 'string') return null; own.title = set.title === null ? null : [...set.title.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()].slice(0, 200).join('') || null; }
   if ('grows' in set) { if (![null, 'left', 'right', 'both'].includes(set.grows)) return null; own.grows = set.grows; }
   if (!Object.keys(own).length) return null;
   kept.push({ op: 'board', set: own }); continue;
  }
  if (act.op !== 'put' && act.op !== 'patch' || !isUuid(act.id)) return null;
  const from = act.op === 'put' ? act : act.set; if (!from || typeof from !== 'object') return null;
  if ('parent' in from && from.parent !== null && !isUuid(from.parent) || 'rank' in from && !number(from.rank) || 'x' in from && !place(from.x) || 'y' in from && !place(from.y)) return null;
  if ('data' in from && (!from.data || typeof from.data !== 'object' || Array.isArray(from.data))) return null;
  const kind = act.op === 'put' ? kindOf(String(act.kind)) : from.data ? kindOf(made.get(act.id) ?? kindNamed(act.id) ?? '') : null;
  if (act.op === 'put') {
   if (!kind) return null;
   made.set(act.id, kind.kind);
   const data = Object.fromEntries(Object.entries(kind.clean(from.data ?? {})).filter(([, value]) => value !== null));
   kept.push({ op: 'put', id: act.id, kind: kind.kind, parent: from.parent ?? null, rank: from.rank ?? 0, x: from.x ?? null, y: from.y ?? null, data }); continue;
  }
  /** @type {Extract<Act,{op:'patch'}>['set']} */ const set = {};
  for (const name of /** @type {const} */ (['parent', 'rank', 'x', 'y'])) if (name in from) set[name] = from[name];
  // A thing that is gone has no kind to read its words by, and the database leaves its patch out too.
  if (kind) { const clean = kind.clean(from.data); set.data = Object.fromEntries(Object.keys(clean).filter(key => key in from.data).map(key => [key, clean[key]])); }
  if (Object.keys(set).length) kept.push({ op: 'patch', id: act.id, set });
 }
 return kept;
}

/** @param {Db} db @param {string} board @param {number} [since] @returns {Promise<{answer:Answer}|{error:any}>} */
export async function readBoard(db, board, since = 0) {
 const { data, error } = await db.rpc('whiteboard_changes', { b: board, since });
 return error ? { error } : { answer: data };
}

/** Changes a board for the person `db` belongs to, and tells every page that has it open. The answer holds what changed on it
 * after `since`, theirs and anybody's. @param {Db} db @param {{board:string,acts:unknown,since?:number}} change @returns {Promise<{answer:Answer}|{error:any}>} */
export async function applyChange(db, { board, acts, since = 0 }) {
 const invalid = { error: { code: '22023', message: 'whiteboardInvalid' } };
 // The kinds of the things whose words change, for a patch names none.
 const asked = Array.isArray(acts) ? acts.slice(0, 500).flatMap(act => act?.op === 'patch' && act.set?.data && isUuid(act.id) ? [String(act.id).toLowerCase()] : []) : [];
 /** @type {Map<string,string>} */ const kinds = new Map();
 if (asked.length) {
  const { data, error } = await db.rpc('whiteboard_kinds', { b: board, ids: asked });
  if (error) return { error };
  for (const [id, kind] of Object.entries(data ?? {})) kinds.set(id, String(kind));
 }
 const kept = cleanActs(acts, id => kinds.get(id.toLowerCase()));
 if (!kept) return invalid;
 if (!kept.length) return readBoard(db, board, since);
 const { data, error } = await db.rpc('whiteboard_apply', { b: board, acts: kept, since });
 if (error) return { error };
 nudge(board); return { answer: data };
}

/** Whether a request's `since` is a change's number. @param {unknown} value */
export const sinceOf = value => { const since = Number(value ?? 0); return Number.isSafeInteger(since) && since >= 0 ? since : 0; };
