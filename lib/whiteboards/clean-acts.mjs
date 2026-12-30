import { isUuid } from '../uuid.mjs';
import { wordsOf } from './clean.mjs';
import { isLoose, kindOf } from './kinds.mjs';

// The acts of a change as they may be kept (#5050): each of a shape the database takes, with the words of a thing made safe by
// its kind. The server holds every change to it (./server.mjs), and the page plays its own acts through it first, so what a
// person sees, and what their undo looks for, is what is kept.
/** @typedef {import('./doc.mjs').Act} Act */
const number = (/** @type {unknown} */ value) => typeof value === 'number' && Number.isFinite(value);
const place = (/** @type {unknown} */ value) => value === null || number(value);

/** One act, [] for one that says nothing, null for what is no act. @param {any} act @param {(id:string)=>string|undefined} kindNamed the kind of a thing that is there @returns {Act[]|null} */
function cleaned(act, kindNamed) {
 if (!act || typeof act !== 'object') return null;
 if (act.op === 'remove') return Array.isArray(act.ids) && act.ids.length && act.ids.length <= 2000 && act.ids.every(isUuid) ? [{ op: 'remove', ids: act.ids }] : null;
 if (act.op === 'board') {
  const set = act.set && typeof act.set === 'object' ? act.set : null; if (!set) return null;
  /** @type {{title?:string|null,grows?:'left'|'right'|'both'|null}} */ const own = {};
  if ('title' in set) { if (set.title !== null && typeof set.title !== 'string') return null; own.title = wordsOf(set.title, 200); }
  if ('grows' in set) { if (![null, 'left', 'right', 'both'].includes(set.grows)) return null; own.grows = set.grows; }
  return Object.keys(own).length ? [{ op: 'board', set: own }] : null;
 }
 if (act.op !== 'put' && act.op !== 'patch' || !isUuid(act.id)) return null;
 const from = act.op === 'put' ? act : act.set; if (!from || typeof from !== 'object') return null;
 if ('parent' in from && from.parent !== null && !isUuid(from.parent) || 'rank' in from && !number(from.rank) || 'x' in from && !place(from.x) || 'y' in from && !place(from.y)) return null;
 if ('data' in from && (!from.data || typeof from.data !== 'object' || Array.isArray(from.data))) return null;
 if (act.op === 'put') {
  const kind = kindOf(String(act.kind)); if (!kind) return null;
  const data = Object.fromEntries(Object.entries(kind.clean(from.data ?? {})).filter(([, value]) => value !== null));
  // Only a node of the mind map hangs under another; a thing placed anywhere is somewhere, and an arrow is where its ends are.
  const at = isLoose(kind) ? { x: from.x ?? 0, y: from.y ?? 0 } : { x: kind.tree ? from.x ?? null : null, y: kind.tree ? from.y ?? null : null };
  return [{ op: 'put', id: act.id, kind: kind.kind, parent: kind.tree ? from.parent ?? null : null, rank: from.rank ?? 0, ...at, data }];
 }
 /** @type {Extract<Act,{op:'patch'}>['set']} */ const set = {};
 for (const name of /** @type {const} */ (['parent', 'rank', 'x', 'y'])) if (name in from) set[name] = from[name];
 // A thing that is gone has no kind to read its words by, and the database leaves its patch out too.
 const kind = from.data || 'parent' in from ? kindOf(kindNamed(act.id) ?? '') : null;
 if (kind && !kind.tree) delete set.parent;
 if (kind && from.data) { const clean = kind.clean(from.data); set.data = Object.fromEntries(Object.keys(clean).filter(key => key in from.data).map(key => [key, clean[key]])); }
 return Object.keys(set).length ? [{ op: 'patch', id: act.id, set }] : [];
}

/** A list of acts, null when one of them is no act. @param {unknown[]} acts @param {(id:string)=>string|undefined} kindNamed @returns {Act[]|null} */
export function safeActs(acts, kindNamed) {
 /** @type {Map<string,string>} */ const made = new Map(); /** @type {Act[]} */ const kept = [];
 for (const act of acts) {
  const own = cleaned(act, id => made.get(id) ?? kindNamed(id)); if (!own) return null;
  for (const one of own) { if (one.op === 'put') made.set(one.id, one.kind); kept.push(one); }
 }
 return kept;
}

/** What one request may ask for. @param {unknown} acts @param {(id:string)=>string|undefined} kindNamed @returns {Act[]|null} */
export const cleanActs = (acts, kindNamed) => Array.isArray(acts) && acts.length && acts.length <= mostAsked ? safeActs(acts, kindNamed) : null;
export const mostAsked = 500;
