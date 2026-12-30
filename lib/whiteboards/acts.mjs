import { branchOf, branches } from './doc.mjs';
import { colors } from './colors.mjs';
import { growsOf, pinOf, sidesOf } from './layout.mjs';

// What a person does to a mind map, each as the acts the server takes (#5050): the toolbar, the keyboard, a drag and a paste
// all come through here, so each of them does the same thing.
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Act} Act @typedef {import('./doc.mjs').Thing} Thing */
/** @typedef {import('./layout.mjs').Placed} Placed */

/** A place among a node's children before the one at `index`, with the ranks to write again when there is no room between
 * two. @param {Thing[]} list @param {number} index @returns {{rank:number,acts:Act[]}} */
function rankAt(list, index) {
 const before = list[index - 1]?.rank; const after = list[index]?.rank;
 if (before === undefined) return { rank: after === undefined ? 1 : after - 1, acts: [] };
 if (after === undefined) return { rank: before + 1, acts: [] };
 if (after - before > 1e-6) return { rank: (before + after) / 2, acts: [] };
 return { rank: index + 1, acts: list.map((one, at) => ({ op: 'patch', id: one.id, set: { rank: at < index ? at + 1 : at + 2 } })) };
}

/** What a new main branch carries: the colour used least, and its side on a board that grows both ways. The first one also
 * settles which way the board grows, so writing the central topic again in another language never turns the map around.
 * @param {State} state @param {Thing[]} mains @returns {{data:Record<string,any>,acts:Act[]}} */
function asMain(state, mains) {
 const used = (/** @type {string} */ color) => mains.filter(one => (one.data.color ?? one.data.hue) === color).length;
 const hue = colors.reduce((best, color) => used(color) < used(best) ? color : best);
 const sides = [...sidesOf(state, mains).values()]; const right = sides.filter(side => side === 'right').length;
 return { data: { hue, ...growsOf(state) === 'both' ? { side: right <= sides.length - right ? 'right' : 'left' } : {} }, acts: state.board.grows ? [] : [{ op: 'board', set: { grows: growsOf(state) } }] };
}

/** A node added under another, last or before the child at `index`. @param {State} state @param {{id:string,parent:string,index?:number,kind?:string,data?:Record<string,any>}} what @returns {Act[]} */
export function add(state, { id, parent, index, kind = 'topic', data = {} }) {
 const list = branches(state).get(parent) ?? []; const { rank, acts } = rankAt(list, index ?? list.length);
 const main = parent === state.board.root ? asMain(state, list) : { data: {}, acts: [] };
 const shut = state.things.get(parent)?.data.folded ? [/** @type {Act} */({ op: 'patch', id: parent, set: { data: { folded: null } } })] : [];
 return [...main.acts, ...acts, ...shut, { op: 'put', id, kind, parent, rank, x: null, y: null, data: { ...main.data, ...data } }];
}

/** A node added beside another, after it. The central topic has none beside it, so it gets a child. @param {State} state @param {string} id @param {string} made @returns {Act[]} */
export function addBeside(state, id, made) {
 const thing = state.things.get(id); if (!thing || id === state.board.root) return add(state, { id: made, parent: state.board.root });
 const kids = branches(state); const [parent, list] = placeOf(state, kids, id);
 const acts = add(state, { id: made, parent, index: list.findIndex(one => one.id === id) + 1 });
 // Beside a main branch is on its side.
 const side = parent === state.board.root ? sidesOf(state, list).get(id) : undefined;
 return growsOf(state) === 'both' && side ? acts.map(act => act.op === 'put' ? { ...act, data: { ...act.data, side } } : act) : acts;
}

/** What a node hangs under on the page, and the children there. @param {State} state @param {Map<string,Thing[]>} kids @param {string} id @returns {[string,Thing[]]} */
function placeOf(state, kids, id) {
 for (const [parent, list] of kids) if (list.some(one => one.id === id)) return [parent, list];
 return [state.board.root, kids.get(state.board.root) ?? []];
}

/** Words, a note, a link, a colour or a fold; null takes one away. @param {string} id @param {Record<string,any>} data @returns {Act[]} */
export const write = (id, data) => [{ op: 'patch', id, set: { data } }];

/** A node with its whole branch. @param {State} state @param {string} id @returns {Act[]} */
export const remove = (state, id) => id === state.board.root || !state.things.has(id) ? [] : [{ op: 'remove', ids: branchOf(branches(state), id) }];

/** A node with its branch hung under another, arranged there; none under itself. @param {State} state @param {string} id @param {string} parent @param {number} [index] @returns {Act[]} */
export function hang(state, id, parent, index) {
 const kids = branches(state); const branch = branchOf(kids, id);
 if (id === state.board.root || branch.includes(parent) || !state.things.has(parent)) return [];
 const list = (kids.get(parent) ?? []).filter(one => one.id !== id); const thing = /** @type {Thing} */ (state.things.get(id));
 const { rank, acts } = rankAt(list, Math.min(index ?? list.length, list.length));
 const [was] = placeOf(state, kids, id); const main = parent === state.board.root;
 const fresh = main && was !== parent ? asMain(state, list) : { data: {}, acts: [] };
 const data = main ? fresh.data : { hue: null, side: null };
 // A node put by hand inside the branch goes back to its place: where it was on the page means nothing there.
 const loose = branch.slice(1).filter(one => state.things.get(one)?.x !== null).map(one => /** @type {Act} */({ op: 'patch', id: one, set: { x: null, y: null, data: { side: null } } }));
 const shut = state.things.get(parent)?.data.folded ? [/** @type {Act} */({ op: 'patch', id: parent, set: { data: { folded: null } } })] : [];
 const changed = Object.fromEntries(Object.entries(data).filter(([key, value]) => (thing.data[key] ?? null) !== value));
 return [...fresh.acts, ...acts, ...shut, { op: 'patch', id, set: { parent, rank, x: null, y: null, ...Object.keys(changed).length ? { data: changed } : {} } }, ...loose];
}

/** The next node beside one, on its own side of the central topic: its place in the list, or one outside it.
 * @param {State} state @param {string} id @param {-1|1} by @returns {{parent:string,list:Thing[],to:number}} */
function nextTo(state, id, by) {
 const [parent, list] = placeOf(state, branches(state), id); const sides = parent === state.board.root ? sidesOf(state, list) : null;
 const at = list.findIndex(one => one.id === id); let to = at < 0 ? -1 : at + by;
 while (sides && list[to] && sides.get(list[to].id) !== sides.get(id)) to += by;
 return { parent, list, to };
}

/** One step up or down among the nodes beside it. @param {State} state @param {string} id @param {-1|1} by @returns {Act[]} */
export function step(state, id, by) {
 const { parent, list, to } = nextTo(state, id, by);
 return list[to] ? hang(state, id, parent, to) : [];
}

/** Under the node before it. @param {State} state @param {string} id @returns {Act[]} */
export function inward(state, id) {
 const { list, to } = nextTo(state, id, -1);
 return list[to] ? hang(state, id, list[to].id) : [];
}

/** Out of its branch, beside what it hung under. @param {State} state @param {string} id @returns {Act[]} */
export function outward(state, id) {
 const kids = branches(state); const [parent] = placeOf(state, kids, id);
 if (id === state.board.root || parent === state.board.root) return [];
 const [above, list] = placeOf(state, kids, parent); const acts = hang(state, id, above, list.findIndex(one => one.id === parent) + 1);
 const side = above === state.board.root && growsOf(state) === 'both' ? sidesOf(state, list).get(parent) : undefined;
 return side ? acts.map(act => act.op === 'patch' && act.id === id ? { ...act, set: { ...act.set, data: { ...act.set.data, side } } } : act) : acts;
}

/** A node put down by hand `by` from where it is drawn, its branch with it: it stays there until the map is tidied.
 * @param {State} state @param {Map<string,Placed>} nodes where each node is, from the central topic @param {string} id @param {{x:number,y:number}} by @returns {Act[]} */
export function place(state, nodes, id, by) {
 const node = nodes.get(id); if (!node?.parent) return [];
 const box = { ...node, x: node.x + by.x, y: node.y + by.y }; const parent = /** @type {Placed} */ (nodes.get(node.parent));
 const middle = parent.x + parent.w / 2; const side = box.x > middle ? 'right' : box.x + box.w < middle ? 'left' : node.side;
 const turned = side !== node.side;
 // Nodes of the branch put by hand before keep their place in it, a folded one too; when the branch turns to the other
 // side their places mean nothing there.
 const others = branchOf(branches(state), id).slice(1).flatMap(one => {
  const thing = /** @type {Thing} */ (state.things.get(one));
  return thing.x === null || thing.y === null ? [] : [/** @type {Act} */(turned ? { op: 'patch', id: one, set: { x: null, y: null, data: { side: null } } } : { op: 'patch', id: one, set: { x: Math.round(thing.x + by.x), y: Math.round(thing.y + by.y) } })];
 });
 return [{ op: 'patch', id, set: { ...pinOf(box, side), data: { side } } }, ...others];
}

/** Every node put by hand back in the arranged map, among the nodes beside it by where it stood. @param {State} state @param {Map<string,Placed>} nodes @returns {Act[]} */
export function tidy(state, nodes) {
 /** @type {Act[]} */ const acts = []; const both = growsOf(state) === 'both';
 for (const [parent, list] of branches(state)) {
  if (!list.some(one => one.x !== null)) continue;
  const height = (/** @type {Thing} */ one) => { const node = nodes.get(one.id); return node ? node.y + node.h / 2 : one.y ?? 0; };
  const order = list.every(one => nodes.has(one.id) || one.x !== null) ? list.toSorted((a, b) => height(a) - height(b)) : list;
  order.forEach((one, index) => {
   const moved = order !== list && one !== list[index]; const main = parent === state.board.root;
   if (one.x === null && !moved) return;
   acts.push({ op: 'patch', id: one.id, set: { rank: order.some((other, at) => other !== list[at]) ? list[index].rank : one.rank, x: null, y: null, ...main && both || !one.data.side ? {} : { data: { side: null } } } });
  });
 }
 return acts;
}

/** Which way the map grows. On both ways the main branches are shared between the sides in their order, cut where
 * the two sides come nearest to one height. @param {State} state @param {'left'|'right'|'both'} way @returns {Act[]} */
export function grow(state, way) {
 if (state.board.grows === way) return [];
 const kids = branches(state); const mains = (kids.get(state.board.root) ?? []).filter(one => one.x === null);
 // A branch is about as tall as the nodes at its ends.
 const tall = mains.map(one => branchOf(kids, one.id).filter(id => !kids.get(id)?.length).length + 1);
 const sum = (/** @type {number[]} */ list) => list.reduce((all, one) => all + one, 0); let cut = 0; let least = Infinity;
 for (let at = 1; at <= mains.length; at += 1) { const apart = Math.abs(sum(tall.slice(0, at)) - sum(tall.slice(at))); if (apart <= least) { least = apart; cut = at; } }
 return [{ op: 'board', set: { grows: way } }, ...mains.flatMap((one, index) => {
  const side = way === 'both' ? index < cut ? 'right' : 'left' : null;
  return (one.data.side ?? null) === side ? [] : [/** @type {Act} */({ op: 'patch', id: one.id, set: { data: { side } } })];
 })];
}

/** @param {import('./paste.mjs').Listed} one */
const dataOf = one => ({ title: one.title, ...one.level ? { level: one.level } : {}, ...one.link ? { link: one.link } : {}, ...one.note ? { note: one.note } : {} });
/** A pasted list as a branch under a node, with its levels. @param {State} state @param {string} parent @param {import('./paste.mjs').Listed[]} list @param {()=>string} newId @returns {{acts:Act[],first:string|null}} */
export function paste(state, parent, list, newId) {
 /** @type {Act[]} */ const acts = []; let first = null; const mains = [...branches(state).get(parent) ?? []];
 const put = (/** @type {string} */ under, /** @type {import('./paste.mjs').Listed} */ one, /** @type {number} */ rank) => {
  const id = newId(); acts.push({ op: 'put', id, kind: 'topic', parent: under, rank, x: null, y: null, data: dataOf(one) });
  one.kids.forEach((kid, index) => put(id, kid, index + 1)); return id;
 };
 for (const one of list) {
  // Each top line is added as a node by hand is, so under the central topic each gets its colour and its side.
  const id = newId(); const own = add({ ...state, things: new Map([...state.things, ...mains.map(main => /** @type {const} */([main.id, main]))]) }, { id, parent, data: dataOf(one) })
   .filter(act => act.op === 'put' || !first);
  acts.push(...own); first ??= id; const made = own.find(act => act.op === 'put'); if (made?.op === 'put') mains.push({ ...made, seq: 0 });
  one.kids.forEach((kid, index) => put(id, kid, index + 1));
 }
 return { acts, first };
}
