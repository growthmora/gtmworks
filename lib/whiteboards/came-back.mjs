import { branchOf } from './doc.mjs';
import { inTree } from './kinds.mjs';
import { joinRead } from './joins.mjs';

// What came back to the Decisions of a whiteboard (#5243, ADR 0096): the finished Tasks and Plan cards under each, read from the work as it
// is read now. Nothing of it is kept: a Task taken out of Done takes itself away here, and one that failed, is blocked, was archived or is gone
// never came back.
/** @typedef {import('./doc.mjs').Thing} Thing @typedef {import('./works.mjs').Work} Work */
/** @template {Work} [W=Work] @typedef {ReadonlyMap<string,W>|Record<string,W>} Works */
/** One piece of finished work, by the node that is joined to it. `at`: when it was finished, in milliseconds; null where nobody can say, and then it marks nothing.
 * @template {Work} [W=Work] @typedef {{node:string,join:string,kind:'task'|'card',at:number|null,work:W}} Back */

/** @template {Work} W @param {Works<W>} works @param {string} join @returns {W|undefined} */
const of = (works, join) => works instanceof Map ? works.get(join) : /** @type {Record<string,W>} */(works)[join];
/** The work a node is joined to when it is finished, whether its words may be read or not. @template {Work} W @param {Thing} thing @param {Works<W>} works @returns {Back<W>|null} */
function backOf(thing, works) {
 const { join } = thing.data; const work = join && of(works, join); if (!work || !('done' in work) || !work.done) return null;
 return { node: thing.id, join, kind: joinRead(join)?.kind === 'card' ? 'card' : 'task', at: work.at ?? null, work };
}
/** Each piece of work once, by the first of the nodes joined to it, the latest first. @template {Work} W @param {Back<W>[]} all */
const latest = all => [...new Map(all.toReversed().map(one => [one.join, one])).values()].reverse().sort((a, b) => (b.at ?? -Infinity) - (a.at ?? -Infinity) || 0);

/** The nearest Decision over a node, itself when it is one. @param {ReadonlyMap<string,Thing>} things @param {Thing} from */
function decisionOver(things, from) {
 for (let at = /** @type {Thing|undefined} */(from), step = 0; at && step <= things.size; step += 1) { if (at.data.level === 'decision') return at.id; at = at.parent ? things.get(at.parent) : undefined; }
 return null;
}
/** Worked out once for a board as it is with its work as it is, for a map asks it of every node at every step. @type {WeakMap<object,{state:object,near:ReadonlyMap<string,any>}>} */
const known = new WeakMap();
/** The finished work of each Decision that has some, the nearest one over it alone: a Decision under another keeps its own.
 * @template {Work} W @param {{things:ReadonlyMap<string,Thing>}} state @param {Works<W>} works @returns {ReadonlyMap<string,Back<W>[]>} */
export function cameBack(state, works) {
 const held = known.get(works); if (held?.state === state) return held.near;
 /** @type {Map<string,Back<W>[]>} */ const near = new Map();
 for (const thing of state.things.values()) { const back = thing.data.join && inTree(thing) ? backOf(thing, works) : null; const id = back && decisionOver(state.things, thing); if (id) { const all = near.get(id); if (all) all.push(back); else near.set(id, [back]); } }
 for (const [id, all] of near) near.set(id, latest(all));
 known.set(works, { state, near }); return near;
}

/** Whether all of it is Tasks, and so called that. @param {readonly Back[]} back */
export const onlyTasks = back => back.every(one => one.kind === 'task');

/** All the work anywhere under a Decision, its own among it: what is finished, the latest first, and what is still going, in the order the map is read. What was
 * archived or deleted is neither.
 * @template {Work} W @param {{things:ReadonlyMap<string,Thing>}} state @param {Map<string,Thing[]>} kids @param {string} id @param {Works<W>} works @returns {{back:Back<W>[],going:{node:string,join:string,work:W|undefined}[]}} */
export function workUnder({ things }, kids, id, works) {
 const joined = branchOf(kids, id).flatMap(at => { const thing = things.get(at); return thing?.data.join ? [thing] : []; });
 const back = latest(joined.flatMap(thing => backOf(thing, works) ?? [])); const done = new Set(back.map(one => one.join)); /** @type {Set<string>} */ const told = new Set();
 return { back, going: joined.flatMap(({ id: node, data: { join } }) => { const work = of(works, join); if (done.has(join) || told.has(join) || work?.state === 'gone') return []; told.add(join); return [{ node, join, work }]; }) };
}

/** Whether work under a Decision could not be read now, so what came back to it is not known. @param {{things:ReadonlyMap<string,Thing>}} state @param {Works} works */
export const unreadUnder = (state, works) => new Set([...state.things.values()].flatMap(thing => thing.data.join && inTree(thing) && of(works, thing.data.join)?.state === 'unread' ? decisionOver(state.things, thing) ?? [] : []));
