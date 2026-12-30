import { branches } from './doc.mjs';
import { colors } from './colors.mjs';

// Where every node of a mind map goes (#5050): the central topic at 0,0, each branch beside what it hangs under, its
// children stacked and centred on it, on the side the board grows. A node a person dragged stays where they put it, as the
// place of the edge its line comes to, and takes no room in the stack; its own branch goes with it. gtmworks arranges the
// map itself: the canvas (React Flow) draws what it is given.
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Thing} Thing */
/** @typedef {{w:number,h:number}} Size @typedef {'left'|'right'} Side */
/** @typedef {{id:string,thing:Thing,parent:string|null,depth:number,side:Side,x:number,y:number,w:number,h:number,color:string|null,kids:number,hides:number,pinned:boolean,ends?:{from:string,to:string}}} Placed `ends`: what an arrow joins (./loose.mjs) */

/** The space between a node and its children, and between the branches of one node: design/whiteboard.md names them. */
export const gaps = { rootAcross: 72, across: 44, rootDown: 28, down: 12 };
const unmeasured = { w: 120, h: 36 };
const isArabic = /[\u0600-\u06ff]/;

/** Which way a board grows: as a person picked, else by its central topic, Arabic to the left. @param {State} state */
export const growsOf = ({ board, things }) => board.grows ?? (isArabic.test(String(things.get(board.root)?.data.title ?? '').match(/\p{L}/u)?.[0] ?? '') ? 'left' : 'right');

/** The side a main branch grows on: as the board grows, and on a board that grows both ways its own, one without going
 * to the side with fewer. @param {State} state @param {Thing[]} mains @returns {Map<string,Side>} */
export function sidesOf(state, mains) {
 const grows = growsOf(state); /** @type {Map<string,Side>} */ const sides = new Map();
 const count = { left: 0, right: 0 };
 for (const one of mains) if (grows !== 'both' || one.data.side || one.x !== null) {
  const side = one.x !== null && one.data.side ? one.data.side : grows === 'both' ? one.data.side ?? 'right' : grows;
  sides.set(one.id, side); count[/** @type {Side} */(side)] += 1;
 }
 for (const one of mains) if (!sides.has(one.id)) { const side = count.right <= count.left ? 'right' : 'left'; sides.set(one.id, side); count[side] += 1; }
 return sides;
}

/**
 * @param {State} state @param {Map<string,Size>} sizes
 * @param {(thing:Thing)=>boolean} [folded] whether a branch is hidden, for a reader who folds only for themselves
 * @returns {{nodes:Map<string,Placed>,kids:Map<string,Thing[]>}}
 */
export function arrange(state, sizes, folded = thing => thing.data.folded === true) {
 const kids = branches(state); const root = state.things.get(state.board.root);
 /** @type {Map<string,Placed>} */ const nodes = new Map();
 if (!root) return { nodes, kids };
 const size = (/** @type {string} */ id) => sizes.get(id) ?? unmeasured;
 const open = (/** @type {Thing} */ thing) => thing.id === root.id || !folded(thing) ? kids.get(thing.id) ?? [] : [];
 const mains = open(root); const sides = sidesOf(state, mains);
 /** How far a branch reaches above and below its node's centre, and where its stacked children's centres are. @type {Map<string,{up:number,down:number,at:Map<string,number>}>} */
 const spans = new Map();
 const stack = (/** @type {string} */ id, /** @type {Thing[]} */ list, /** @type {number} */ gap) => {
  let y = 0; /** @type {Map<string,number>} */ const at = new Map(); let first = 0; let last = 0;
  list.forEach((kid, index) => { const span = /** @type {{up:number,down:number}} */ (spans.get(kid.id)); if (index) y += gap; y += span.up; at.set(kid.id, y); if (!index) first = y; last = y; y += span.down; });
  const middle = (first + last) / 2; const half = size(id).h / 2;
  for (const [kid, centre] of at) at.set(kid, centre - middle);
  return { up: Math.max(half, list.length ? middle : 0), down: Math.max(half, list.length ? y - middle : 0), at };
 };
 // Deepest first, with no recursion: a branch may be as deep as the board holds nodes.
 const order = [root]; for (let at = 0; at < order.length; at += 1) order.push(...open(order[at]));
 for (let at = order.length - 1; at > 0; at -= 1) { const thing = order[at]; spans.set(thing.id, stack(thing.id, open(thing).filter(kid => kid.x === null), gaps.down)); }
 /** @type {Map<string,number>} */ const under = new Map();
 const hidden = (/** @type {string} */ id) => { let count = 0; const list = [id]; for (let at = 0; at < list.length; at += 1) for (const kid of kids.get(list[at]) ?? []) { count += 1; list.push(kid.id); } return count; };
 const rootSize = size(root.id);
 nodes.set(root.id, { id: root.id, thing: root, parent: null, depth: 0, side: 'right', x: -rootSize.w / 2, y: -rootSize.h / 2, ...rootSize, color: root.data.color ?? null, kids: mains.length, hides: 0, pinned: false });
 for (const side of /** @type {Side[]} */ (['right', 'left'])) for (const [id, y] of stack(root.id, mains.filter(one => one.x === null && sides.get(one.id) === side), gaps.rootDown).at) under.set(id, y);
 for (const thing of order.slice(1)) {
  const parent = /** @type {Placed} */ (nodes.get(thing.parent && nodes.has(thing.parent) && kids.get(thing.parent)?.includes(thing) ? thing.parent : root.id));
  const main = parent.id === root.id; const { w, h } = size(thing.id); const pinned = thing.x !== null;
  const side = main ? /** @type {Side} */ (sides.get(thing.id)) : pinned && thing.data.side ? thing.data.side : parent.side;
  const gap = main ? gaps.rootAcross : gaps.across;
  const edge = pinned ? /** @type {number} */ (thing.x) : side === 'right' ? parent.x + parent.w + gap : parent.x - gap;
  const y = pinned ? /** @type {number} */ (thing.y) : parent.y + parent.h / 2 + (main ? under.get(thing.id) ?? 0 : spans.get(parent.id)?.at.get(thing.id) ?? 0);
  const list = kids.get(thing.id) ?? []; const shut = list.length > 0 && folded(thing);
  nodes.set(thing.id, { id: thing.id, thing, parent: parent.id, depth: parent.depth + 1, side, x: side === 'right' ? edge : edge - w, y: y - h / 2, w, h,
   color: thing.data.color ?? (main ? thing.data.hue ?? colors[mains.indexOf(thing) % colors.length] : parent.color), kids: list.length, hides: shut ? hidden(thing.id) : 0, pinned });
 }
 return { nodes, kids };
}

/** The place kept for a node a person put down: the edge its line comes to, and its centre. @param {{x:number,y:number,w:number,h:number}} box @param {Side} side */
export const pinOf = (box, side) => ({ x: Math.round(side === 'right' ? box.x : box.x + box.w), y: Math.round(box.y + box.h / 2) });

/** The smooth line from a node to one of its children. @param {{x:number,y:number,w:number,h:number}} from @param {{x:number,y:number,w:number,h:number}} to @param {Side} side */
export function lineOf(from, to, side, root = false) {
 const x1 = root ? from.x + from.w / 2 : side === 'right' ? from.x + from.w : from.x; const y1 = from.y + from.h / 2;
 const x2 = side === 'right' ? to.x : to.x + to.w; const y2 = to.y + to.h / 2;
 const bend = Math.max(24, Math.abs(x2 - x1) / 2) * (side === 'right' ? 1 : -1);
 return `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + bend).toFixed(1)} ${y1.toFixed(1)} ${(x2 - bend).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}
