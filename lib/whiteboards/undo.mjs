import { under } from './doc.mjs';

// Undo and redo of one person's own acts since they opened the board (#5050). An act is kept as what each thing was before
// it and after it; taking it back writes only the words and places that are still as this person left them, so another
// person's later change stays. Redo is the same act the other way round.
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Act} Act @typedef {import('./doc.mjs').Thing} Thing */
/** @typedef {{id:string,from:Thing|null,to:Thing|null}} Change */
/** @typedef {{things:Change[],board:{from:Record<string,any>,to:Record<string,any>}|null}} Deed */

/** What a list of acts changed between two states. @param {State} before @param {State} after @param {Act[]} acts @returns {Deed} */
export function deedOf(before, after, acts) {
 const ids = new Set(acts.flatMap(act => act.op === 'board' ? [] : act.op === 'remove' ? act.ids : [act.id]));
 const things = [...ids].map(id => ({ id, from: before.things.get(id) ?? null, to: after.things.get(id) ?? null })).filter(change => change.from !== change.to);
 const names = [...new Set(acts.flatMap(act => act.op === 'board' ? Object.keys(act.set) : []))];
 const pick = (/** @type {Record<string,any>} */ board) => Object.fromEntries(names.map(name => [name, board[name] ?? null]));
 return { things, board: names.length ? { from: pick(before.board), to: pick(after.board) } : null };
}

/** Two deeds of one stretch of work (the words typed into a node) as one. @param {Deed} first @param {Deed} second @returns {Deed} */
export function joined(first, second) {
 const things = new Map(first.things.map(change => [change.id, change]));
 for (const change of second.things) things.set(change.id, { ...change, from: things.has(change.id) ? /** @type {Change} */(things.get(change.id)).from : change.from });
 return { things: [...things.values()].filter(change => change.from || change.to), board: first.board && second.board ? { from: { ...second.board.from, ...first.board.from }, to: { ...first.board.to, ...second.board.to } } : first.board ?? second.board };
}

const same = (/** @type {any} */ a, /** @type {any} */ b) => (a ?? null) === (b ?? null);
const fields = /** @type {const} */ (['parent', 'rank', 'x', 'y']);
const asLeft = (/** @type {Thing} */ now, /** @type {Thing} */ to) => fields.every(field => same(now[field], to[field]))
 && [...new Set([...Object.keys(now.data), ...Object.keys(to.data)])].every(key => same(now.data[key], to.data[key]));

/** The acts that take a deed back, none for what another person changed since. @param {State} state @param {Deed} deed @returns {Act[]} */
export function reverse(state, deed) {
 /** @type {Act[]} */ const acts = [];
 const added = new Set(deed.things.filter(change => !change.from && change.to).map(change => change.id));
 // A node this person added goes only when it is as they left it and nothing of another's hangs under it.
 const goes = new Set([...added].filter(id => { const now = state.things.get(id); return now && asLeft(now, /** @type {Thing} */(deed.things.find(change => change.id === id)?.to)); }));
 for (let more = true; more;) {
  more = false;
  for (const thing of state.things.values()) if (thing.parent && goes.has(thing.parent) && !goes.has(thing.id)) { goes.delete(thing.parent); more = true; }
 }
 if (goes.size) acts.push({ op: 'remove', ids: [...goes] });
 for (const { id, from, to } of deed.things) {
  const now = state.things.get(id);
  if (from && !to) { if (!now) acts.push({ op: 'put', id, kind: from.kind, parent: from.parent, rank: from.rank, x: from.x, y: from.y, data: from.data }); continue; }
  if (!from || !to || !now) continue;
  /** @type {Record<string,any>} */ const set = {};
  // Its place is one thing: a node another person moved since stays where they put it.
  if (fields.some(field => !same(from[field], to[field])) && fields.every(field => same(now[field], to[field])) && !under(state.things, from.parent, id)) for (const field of fields) set[field] = from[field];
  const data = Object.fromEntries([...new Set([...Object.keys(from.data), ...Object.keys(to.data)])]
   .filter(key => !same(from.data[key], to.data[key]) && same(now.data[key], to.data[key])).map(key => [key, from.data[key] ?? null]));
  if (Object.keys(data).length) set.data = data;
  if (Object.keys(set).length) acts.push({ op: 'patch', id, set });
 }
 if (deed.board) {
  const { from, to } = deed.board; const now = /** @type {Record<string,any>} */ (state.board);
  const set = Object.fromEntries(Object.keys(from).filter(name => same(now[name], to[name]) && !same(from[name], to[name])).map(name => [name, from[name]]));
  if (Object.keys(set).length) acts.push({ op: 'board', set });
 }
 return acts;
}
