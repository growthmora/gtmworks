import { agreementOf } from './agreement.mjs';
import { inTree } from './kinds.mjs';
import { headsIn, levelOf, missingOf, underEnds } from './levels.mjs';

// A whiteboard walked through (#5244): the same board from the top down, a page for each Goal and one for each Strategy after it, worked out
// from what the page holds and kept nowhere. A Decision or a piece of work is on the page of the nearest Strategy over it, once; what was
// stopped is on one page near the end, and what stands under no Strategy on the last one.
/** @typedef {import('./doc.mjs').Thing} Thing */
/** What a page tells: `work` is each piece of it the reader may read, or that is joined to nothing yet; `closed`: how many more there are that they may not open.
 * @typedef {{thing:Thing,decisions:Thing[],work:Thing[],closed:number}} Told */
/** `key` names a page for as long as it is there: its node, or the kind of the two that are about several.
 * @typedef {{is:'goal',key:string,thing:Thing,strategies:Thing[]} | ({is:'strategy',key:string} & Told) | {is:'stopped',key:'stopped',strategies:Told[]} | ({is:'elsewhere',key:'elsewhere'} & Omit<Told,'thing'>)} Page */

/** @type {WeakMap<ReadonlyMap<string,Thing>,boolean>} */ const known = new WeakMap();
/** Whether a board has a Goal or a Strategy to walk through: asked at every step on the map, so worked out once for the things as they are. @param {ReadonlyMap<string,Thing>} things */
export function walks(things) {
 let has = known.get(things); if (has === undefined) known.set(things, has = [...things.values()].some(thing => inTree(thing) && ['goal', 'strategy'].includes(levelOf(thing.data.level) ?? '')));
 return has;
}

/** What was stopped is so whatever the day and whatever came back. @param {Thing} thing */
const isStopped = thing => agreementOf(thing, '')?.state === 'stopped';
const none = () => ({ decisions: /** @type {Thing[]} */([]), work: /** @type {Thing[]} */([]), closed: 0 });

/** The pages of a board in their order, and how many things on it are on none of them: nodes with no level, and what is placed anywhere.
 * @param {{board:{root:string},things:ReadonlyMap<string,Thing>}} state @param {ReadonlyMap<string,Thing[]>} kids @param {ReadonlyMap<string,{state:string}>} works @returns {{pages:Page[],rest:number}} */
export function walkOf({ board, things }, kids, works) {
 if (!walks(things)) return { pages: [], rest: 0 };
 /** @typedef {{thing:Thing|null,strategies:Told[]}} Under */
 /** @type {Under[]} */ const goals = []; /** @type {Under} */ const free = { thing: null, strategies: [] }; /** @type {Told[]} */ const all = []; const elsewhere = none(); let rest = 0;
 /** The joins each page has, for two nodes may be joined to one piece of work. @type {Map<object,Set<string>>} */ const joins = new Map();
 const addWork = (/** @type {Omit<Told,'thing'>} */ on, /** @type {Thing} */ thing) => {
  const join = thing.data.join; if (join) { const has = joins.get(on) ?? new Set(); joins.set(on, has); if (has.has(join)) return; has.add(join); }
  if (join && works.get(join)?.state === 'closed') on.closed += 1; else on.work.push(thing);
 };
 const visit = (/** @type {Thing} */ thing, /** @type {Under} */ goal, /** @type {Omit<Told,'thing'>} */ on) => {
  const level = levelOf(thing.data.level);
  if (level === 'goal') goals.push(goal = { thing, strategies: [] });
  else if (level === 'strategy') { const own = { thing, ...none() }; goal.strategies.push(own); all.push(own); on = own; }
  else if (level === 'decision') on.decisions.push(thing);
  if (level === 'work' || thing.data.join) addWork(on, thing); else if (!level && thing.id !== board.root) rest += 1;
  for (const kid of kids.get(thing.id) ?? []) visit(kid, goal, on);
 };
 const root = things.get(board.root); if (root) visit(root, free, elsewhere);
 for (const thing of things.values()) if (!inTree(thing) && thing.kind !== 'arrow') rest += 1;
 const stopped = all.filter(one => isStopped(one.thing));
 /** @type {Page[]} */ const pages = [...goals, free].flatMap(({ thing, strategies }) => [...thing ? [/** @type {Page} */({ is: 'goal', key: thing.id, thing, strategies: strategies.map(one => one.thing) })] : [],
  ...strategies.filter(one => !isStopped(one.thing)).map(one => /** @type {Page} */({ is: 'strategy', key: one.thing.id, ...one }))]);
 if (stopped.length) pages.push({ is: 'stopped', key: 'stopped', strategies: stopped });
 if (elsewhere.decisions.length || elsewhere.work.length || elsewhere.closed) pages.push({ is: 'elsewhere', key: 'elsewhere', ...elsewhere });
 return { pages, rest };
}

/** The titles of the Goals and Strategies a walk tells, in the order of its pages, those that were stopped among them. @param {readonly Page[]} pages */
export const titlesOf = pages => pages.flatMap(page => page.is === 'stopped' ? page.strategies.map(one => one.thing) : 'thing' in page ? [page.thing] : []).map(thing => String(thing.data.title ?? ''));
/** Which page a node is told on, by its place; -1 for none. @param {readonly Page[]} pages @param {string} id */
export function pageOf(pages, id) { const own = pages.findIndex(page => page.key === id); return own >= 0 ? own : pages.findIndex(page => page.is === 'stopped' && page.strategies.some(one => one.thing.id === id)); }
/** Where a person who was reading `key` is now: the same page, the one its Strategy went to when it was stopped, else the nearest that is still there, the next one first.
 * @param {readonly string[]} was the pages before, by their keys @param {readonly Page[]} pages @param {string} key */
export function nearest(was, pages, key) {
 const held = pageOf(pages, key); if (held >= 0) return held;
 const from = was.indexOf(key); for (let step = 1; step <= was.length; step += 1) for (const near of [was[from + step], was[from - step]]) { const at = near === undefined ? -1 : pageOf(pages, near); if (at >= 0) return at; }
 return 0;
}

/** What is written under one part of a node's level, all of it; no words where the part is missing or empty. @param {Thing} thing @param {string} part */
export function partWritten({ data }, part) {
 const level = levelOf(data.level); const note = String(data.note ?? ''); if (missingOf(level, note, '').some(one => one.part === part)) return '';
 const of = headsIn(note); return of.heads.filter(head => head.part === part).map(head => of.lines.slice(head.at + 1, underEnds(level, of, head)).join('\n').replace(/^(?:[^\S\n]*\n)+|\s+$/g, '')).filter(Boolean).join('\n\n');
}
