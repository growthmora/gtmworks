import { add, place, remove } from './acts.mjs';
import { branchOf, branches } from './doc.mjs';
import { firstLook, inTree, isLoose, kindOf } from './kinds.mjs';

// What is placed anywhere on a whiteboard (#5052): notes, shapes, text, frames and images, and the arrows between any two
// things. The mind map is arranged by ./layout.mjs; here is where these are, what a frame holds, and what a person does to
// several things at once, each as the acts the server takes.
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Act} Act @typedef {import('./doc.mjs').Thing} Thing */
/** @typedef {import('./layout.mjs').Placed} Placed @typedef {import('./layout.mjs').Size} Size */
/** @typedef {{x:number,y:number,w:number,h:number}} Box */
/** @typedef {{whiteboard:string,company:string,things:{id:string,kind:string,parent:string|null,rank:number,x:number|null,y:number|null,data:Record<string,any>}[]}} Clip What was copied, and from where. */

/** The things placed anywhere and the arrows, each where it is drawn. An arrow whose end is in a folded branch comes to the
 * node that hides it. @param {State} state @param {Map<string,Placed>} nodes the mind map, arranged @param {Map<string,Size>} sizes @returns {Map<string,Placed>} */
export function placed(state, nodes, sizes) {
 const all = new Map(nodes); const rest = { parent: null, depth: -1, side: /** @type {const} */ ('right'), kids: 0, hides: 0 };
 for (const thing of state.things.values()) {
  if (!isLoose(thing)) continue;
  const box = /** @type {Size} */ (kindOf(thing.kind)?.box); const w = thing.data.w ?? box.w;
  // Plain words are as tall as they are drawn.
  const h = thing.kind === 'text' ? sizes.get(thing.id)?.h ?? thing.data.h ?? box.h : thing.data.h ?? box.h;
  all.set(thing.id, { ...rest, id: thing.id, thing, x: thing.x ?? 0, y: thing.y ?? 0, w, h, color: thing.data.color ?? null, pinned: true });
 }
 const seen = (/** @type {string|null|undefined} */ id) => { let at = id; for (let step = 0; at && !all.has(at) && step <= state.things.size; step += 1) at = state.things.get(at)?.parent; return at && all.has(at) ? at : null; };
 for (const thing of state.things.values()) {
  if (thing.kind !== 'arrow') continue;
  const from = seen(thing.data.from); const to = seen(thing.data.to); if (!from || !to || from === to) continue;
  const size = sizes.get(thing.id) ?? { w: 1, h: 1 }; const { mid } = arrowOf(/** @type {Placed} */(all.get(from)), /** @type {Placed} */(all.get(to)));
  all.set(thing.id, { ...rest, id: thing.id, thing, x: mid.x - size.w / 2, y: mid.y - size.h / 2, ...size, color: thing.data.color ?? null, pinned: false, ends: { from, to } });
 }
 return all;
}

const middle = (/** @type {Box} */ box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
const gap = 5; const head = 11;
/** Where a line from a thing's middle towards a point leaves its outline. @param {Box} box @param {string|undefined} shape @param {{x:number,y:number}} to */
function edgeOf(box, shape, to) {
 const from = middle(box); const dx = to.x - from.x; const dy = to.y - from.y; const long = Math.hypot(dx, dy); if (!long) return from;
 const w = box.w / 2; const h = box.h / 2;
 const share = shape === 'circle' ? 1 / Math.hypot(dx / w, dy / h) : shape === 'diamond' ? 1 / (Math.abs(dx) / w + Math.abs(dy) / h) : Math.min(dx ? w / Math.abs(dx) : Infinity, dy ? h / Math.abs(dy) : Infinity);
 const at = Math.min(1, share + gap / long); return { x: from.x + dx * at, y: from.y + dy * at };
}
const shapeOf = (/** @type {{thing?:Thing}} */ node) => node.thing?.kind === 'shape' ? node.thing.data.shape : undefined;

/** An arrow's line with its head, and its middle, where its label is. @param {Box&{thing?:Thing}} from @param {Box&{thing?:Thing}} to */
export function arrowOf(from, to) {
 const a = edgeOf(from, shapeOf(from), middle(to)); const b = edgeOf(to, shapeOf(to), middle(from)); const turn = Math.atan2(b.y - a.y, b.x - a.x);
 const n = (/** @type {number} */ value) => value.toFixed(1); const tip = (/** @type {number} */ by) => `${n(b.x - head * Math.cos(turn + by))} ${n(b.y - head * Math.sin(turn + by))}`;
 return { d: `M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}M${tip(0.45)}L${n(b.x)} ${n(b.y)}L${tip(-0.45)}`, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
}

/** The things lying in a frame: those placed anywhere whose middle is in it. A frame in a frame is one of them.
 * @param {Map<string,Placed>} nodes @param {string} frame @returns {string[]} */
export function insideOf(nodes, frame) {
 const box = nodes.get(frame); if (box?.thing.kind !== 'frame') return [];
 return [...nodes.values()].filter(node => {
  if (node.id === frame || !isLoose(node.thing)) return false;
  if (node.thing.kind === 'frame' && node.w * node.h >= box.w * box.h) return false;
  const at = middle(node); return at.x > box.x && at.x < box.x + box.w && at.y > box.y && at.y < box.y + box.h;
 }).map(node => node.id);
}
/** What moves when these are moved: a node with its branch, a frame with what is in it. @param {Map<string,Placed>} nodes @param {Map<string,Thing[]>} kids @param {Iterable<string>} ids @returns {Set<string>} */
export function carried(nodes, kids, ids) {
 const all = new Set();
 for (const id of ids) { const node = nodes.get(id); if (!node || node.ends) continue; for (const one of inTree(node.thing) ? branchOf(kids, id) : [id, ...insideOf(nodes, id)]) all.add(one); }
 return all;
}
/** The boxes of several things as one. @param {Box[]} boxes @returns {Box} */
export function around(boxes) {
 const x = Math.min(...boxes.map(box => box.x)); const y = Math.min(...boxes.map(box => box.y));
 return { x, y, w: Math.max(...boxes.map(box => box.x + box.w)) - x, h: Math.max(...boxes.map(box => box.y + box.h)) - y };
}

/** Several things moved by the same way: a frame with what is in it, a node with its branch. The central topic stays, and an arrow
 * follows its ends. @param {State} state @param {Map<string,Placed>} nodes @param {Iterable<string>} ids @param {{x:number,y:number}} by @returns {Act[]} */
export function shifted(state, nodes, ids, by) {
 const kids = branches(state); const all = [...ids]; const loose = carried(nodes, kids, all.filter(id => { const node = nodes.get(id); return node && isLoose(node.thing); }));
 const map = all.filter(id => { const node = nodes.get(id); return node && inTree(node.thing) && node.parent; });
 // A node whose branch is moved from higher up goes with it.
 const tops = map.filter(id => !map.some(other => other !== id && branchOf(kids, other).includes(id)));
 return [...moved(nodes, [...loose].map(id => ({ id, ...by }))), ...tops.flatMap(id => place(state, nodes, id, by))];
}
/** @param {Map<string,Placed>} nodes @param {{id:string,x:number,y:number}[]} each how far each goes @returns {Act[]} */
const moved = (nodes, each) => each.flatMap(({ id, x, y }) => {
 const node = nodes.get(id); if (!node || !Math.round(x) && !Math.round(y)) return [];
 return [/** @type {Act} */ ({ op: 'patch', id, set: { x: Math.round(node.x + x), y: Math.round(node.y + y) } })];
});

/** Several things taken away: a node with its branch, a frame without what is in it, and every arrow joined to one of them.
 * @param {State} state @param {Iterable<string>} ids @returns {Act[]} */
export function removed(state, ids) {
 const gone = new Set([...ids].flatMap(id => { const thing = state.things.get(id); return !thing ? [] : inTree(thing) ? remove(state, id).flatMap(act => act.op === 'remove' ? act.ids : []) : [id]; }));
 for (const thing of state.things.values()) if (thing.kind === 'arrow' && (gone.has(thing.data.from) || gone.has(thing.data.to))) gone.add(thing.id);
 return gone.size ? [{ op: 'remove', ids: [...gone] }] : [];
}

/** @typedef {'left'|'center'|'right'|'top'|'middle'|'bottom'} Edge */
/** Things placed anywhere put on one line; a frame takes what is in it along. @param {State} state @param {Map<string,Placed>} nodes @param {string[]} ids @param {Edge} edge @returns {Act[]} */
export function aligned(state, nodes, ids, edge) {
 const boxes = own(nodes, ids); if (boxes.length < 2) return []; const all = around(boxes);
 return each(state, nodes, boxes, box => ({
  x: edge === 'left' ? all.x - box.x : edge === 'right' ? all.x + all.w - box.x - box.w : edge === 'center' ? all.x + all.w / 2 - box.x - box.w / 2 : 0,
  y: edge === 'top' ? all.y - box.y : edge === 'bottom' ? all.y + all.h - box.y - box.h : edge === 'middle' ? all.y + all.h / 2 - box.y - box.h / 2 : 0 }));
}
/** The room between things made the same, the first and the last where they are. @param {State} state @param {Map<string,Placed>} nodes @param {string[]} ids @param {'x'|'y'} way @returns {Act[]} */
export function spaced(state, nodes, ids, way) {
 const long = way === 'x' ? 'w' : 'h'; const boxes = own(nodes, ids).sort((a, b) => a[way] + a[long] / 2 - b[way] - b[long] / 2); if (boxes.length < 3) return [];
 const last = boxes[boxes.length - 1]; const room = (last[way] + last[long] - boxes[0][way] - boxes.reduce((sum, box) => sum + box[long], 0)) / (boxes.length - 1);
 let at = boxes[0][way]; const goes = new Map(boxes.map(box => { const to = at; at += box[long] + room; return [box.id, to - box[way]]; }));
 return each(state, nodes, boxes, box => ({ x: 0, y: 0, [way]: goes.get(box.id) ?? 0 }));
}
/** The things of a choice that are placed anywhere, but for those a chosen frame carries. @param {Map<string,Placed>} nodes @param {string[]} ids */
function own(nodes, ids) {
 const inside = new Set(ids.flatMap(id => insideOf(nodes, id)));
 return ids.flatMap(id => { const node = nodes.get(id); return node && isLoose(node.thing) && !inside.has(id) ? [node] : []; });
}
/** @param {State} state @param {Map<string,Placed>} nodes @param {Placed[]} boxes @param {(box:Placed)=>{x:number,y:number}} by @returns {Act[]} */
const each = (state, nodes, boxes, by) => boxes.flatMap(box => shifted(state, nodes, [box.id], by(box)));

/** Things put over all the others, or under them. @param {State} state @param {string[]} ids @param {'front'|'back'} way @returns {Act[]} */
export function raised(state, ids, way) {
 const chosen = ids.flatMap(id => { const thing = state.things.get(id); return thing && isLoose(thing) ? [thing] : []; }).sort((a, b) => a.rank - b.rank);
 const ranks = [...state.things.values()].filter(isLoose).map(thing => thing.rank); const from = way === 'front' ? Math.max(0, ...ranks) + 1 : Math.min(0, ...ranks) - chosen.length;
 return chosen.map((thing, index) => ({ op: 'patch', id: thing.id, set: { rank: from + index } }));
}
/** The rank of a thing put down now: over the others. @param {State} state */
const topRank = state => Math.max(0, ...[...state.things.values()].filter(isLoose).map(thing => thing.rank)) + 1;

/** A thing put down on the board, its middle at a point. @param {State} state @param {{id:string,kind:string,at:{x:number,y:number},data?:Record<string,any>}} what @returns {Act[]} */
export function put(state, { id, kind, at, data = {} }) {
 const box = kindOf(kind)?.box; if (!box) return []; const w = data.w ?? box.w; const h = data.h ?? box.h;
 return [{ op: 'put', id, kind, parent: null, rank: topRank(state), x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2), data: { w, h, ...data } }];
}
/** An arrow between two things. @param {State} state @param {{id:string,from:string,to:string,data?:Record<string,any>}} what @returns {Act[]} */
export function join(state, { id, from, to, data = {} }) {
 const ends = [from, to].map(one => state.things.get(one)); if (from === to || ends.some(one => !one || one.kind === 'arrow')) return [];
 return [{ op: 'put', id, kind: 'arrow', parent: null, rank: 0, x: null, y: null, data: { ...data, from, to } }];
}
/** Lines of text as notes in rows, their middle at a point. @param {State} state @param {string[]} lines @param {{x:number,y:number}} at @param {()=>string} newId @param {string} [color] @returns {Act[]} */
export function notes(state, lines, at, newId, color = firstLook('note').color) {
 const { w, h } = /** @type {Size} */ (kindOf('note')?.box); const room = 20; const across = Math.ceil(Math.sqrt(lines.length)); const down = Math.ceil(lines.length / across); const rank = topRank(state);
 return lines.map((title, index) => ({ op: 'put', id: newId(), kind: 'note', parent: null, rank: rank + index,
  x: Math.round(at.x - (across * (w + room) - room) / 2 + index % across * (w + room)), y: Math.round(at.y - (down * (h + room) - room) / 2 + Math.floor(index / across) * (h + room)), data: { title, color, w, h } }));
}
/** A thing with words dropped on a node of the mind map: it becomes the node's child, with its words and its colour. Words too long for a
 * title are its note. @param {State} state @param {string} id @param {string} parent @returns {Act[]} */
export function becomes(state, id, parent) {
 const thing = state.things.get(id); const under = state.things.get(parent); if (thing?.kind !== 'note' || !under || !inTree(under)) return [];
 const words = String(thing.data.title ?? ''); const line = words.replace(/\s+/g, ' ').trim(); const long = line.length > 200 || words.trim().split('\n').length > 3;
 return add(state, { id, parent, data: { title: long ? `${[...line].slice(0, 120).join('')}…` : line, ...long ? { note: words } : {}, ...thing.data.color ? { color: thing.data.color } : {} } });
}

/** @param {Record<string,any>} data @param {string[]} names @returns {Record<string,any>} */
const without = (data, ...names) => Object.fromEntries(Object.entries(data).filter(([name]) => !names.includes(name)));
/** What a copy of the chosen things holds: a node with its branch, a frame with what is in it, the arrows between them. Which work
 * a node is joined to stays behind. @param {State} state @param {Map<string,Placed>} nodes @param {Iterable<string>} ids @returns {Clip|null} */
export function copied(state, nodes, ids) {
 const all = carried(nodes, branches(state), [...ids].filter(id => id !== state.board.root));
 for (const thing of state.things.values()) if (thing.kind === 'arrow' && all.has(thing.data.from) && all.has(thing.data.to)) all.add(thing.id);
 const things = [...state.things.values()].filter(thing => all.has(thing.id)).map(({ id, kind, parent, rank, x, y, data }) => ({ id, kind, parent: parent && all.has(parent) ? parent : null, rank, x, y, data: without(data, 'join', 'past') }));
 return things.length ? { whiteboard: state.board.id, company: state.board.company, things } : null;
}
/** The room a row of a pasted branch takes before it is measured, and what is left under the things pasted with it. */
const pasted = { row: 48, gap: 40 };
/** A copy put on a board: things placed anywhere round a point, or a little beside where they were when there is none; nodes under
 * the one given, and with `pins`, that one as it is placed, put by hand at the point, one below another and all below the things.
 * @param {State} state @param {Clip} clip @param {{at?:{x:number,y:number},under:string,newId:()=>string,pins?:{x:number,w:number}}} where @returns {{acts:Act[],made:string[]}} */
export function putCopy(state, clip, { at, under, newId, pins }) {
 const ids = new Map(clip.things.map(thing => [thing.id, newId()])); const loose = clip.things.filter(isLoose); let now = state; /** @type {Act[]} */ const acts = []; let rank = topRank(state);
 const all = loose.length ? around(loose.map(thing => ({ x: thing.x ?? 0, y: thing.y ?? 0, w: thing.data.w ?? kindOf(thing.kind)?.box?.w ?? 0, h: thing.data.h ?? kindOf(thing.kind)?.box?.h ?? 0 }))) : null;
 const by = all && at ? { x: at.x - all.x - all.w / 2, y: at.y - all.y - all.h / 2 } : { x: 24, y: 24 };
 for (const thing of loose.toSorted((a, b) => a.rank - b.rank)) acts.push({ op: 'put', id: /** @type {string} */ (ids.get(thing.id)), kind: thing.kind, parent: null, rank: rank++, x: Math.round((thing.x ?? 0) + by.x), y: Math.round((thing.y ?? 0) + by.y), data: thing.data });
 /** @type {Map<string|null,typeof clip.things>} */ const kids = new Map();
 for (const thing of clip.things.filter(inTree).sort((a, b) => a.rank - b.rank)) kids.set(thing.parent, [...kids.get(thing.parent) ?? [], thing]);
 const branch = (/** @type {typeof clip.things[number]} */ thing) => { for (const kid of kids.get(thing.id) ?? []) { acts.push({ op: 'put', id: /** @type {string} */ (ids.get(kid.id)), kind: kid.kind, parent: /** @type {string} */ (ids.get(thing.id)), rank: kid.rank, x: null, y: null, data: without(kid.data, 'side') }); branch(kid); } };
 /** How many rows a branch takes. @param {typeof clip.things[number]} thing @returns {number} */
 const rows = thing => Math.max(1, (kids.get(thing.id) ?? []).reduce((sum, kid) => sum + rows(kid), 0));
 let down = at ? at.y + (all ? all.h / 2 + pasted.gap : 0) : 0;
 for (const top of kids.get(null) ?? []) {
  const own = add(now, { id: /** @type {string} */ (ids.get(top.id)), parent: under, kind: top.kind, data: without(top.data, 'side', 'hue') });
  if (pins && at) {
   const put = own.find(act => act.op === 'put'); const tall = rows(top) * pasted.row;
   // The first is at the point itself; the next is clear of the branch before it.
   if (put?.op === 'put') { if (down !== at.y) down += tall / 2; Object.assign(put, { x: Math.round(at.x), y: Math.round(down), data: { ...put.data, side: at.x < pins.x + pins.w / 2 ? 'left' : 'right' } }); down += tall / 2 + 1; }
  }
  acts.push(...own);
  now = { ...now, things: new Map([...now.things, ...own.flatMap(act => act.op === 'put' ? [/** @type {const} */ ([act.id, { ...act, seq: 0 }])] : [])]) }; branch(top);
 }
 for (const thing of clip.things) if (thing.kind === 'arrow') acts.push({ op: 'put', id: /** @type {string} */ (ids.get(thing.id)), kind: 'arrow', parent: null, rank: 0, x: null, y: null, data: { ...thing.data, from: ids.get(thing.data.from), to: ids.get(thing.data.to) } });
 return { acts, made: [...ids.values()] };
}
/** The same, read from what a browser's clipboard holds; null for anything else. @param {unknown} text @returns {Clip|null} */
export function clipRead(text) {
 if (typeof text !== 'string' || !text.startsWith('{"whiteboard"')) return null;
 try { const clip = JSON.parse(text); return Array.isArray(clip.things) && clip.things.length <= 2000 && clip.things.every((/** @type {any} */ thing) => thing && typeof thing.id === 'string' && kindOf(thing.kind) && thing.data && typeof thing.data === 'object') ? clip : null; } catch { return null; }
}
