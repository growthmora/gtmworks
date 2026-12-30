import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branches, opened } from '../lib/whiteboards/doc.mjs';
import { nearest, partWritten, walkOf, walks } from '../lib/whiteboards/walk.mjs';

// #5244: which pages a whiteboard is walked through in, and what is on each, with no page. How they are drawn is components/whiteboard-walk.test.tsx's.
/** @typedef {[name:string,over:string|null,data?:Record<string,any>,more?:Record<string,any>]} Row */
/** A board of nodes named by their titles, each under another by its name. @param {Row[]} rows */
const board = rows => opened(/** @type {any} */({ board: { id: 'b', root: 'root', seq: 1 }, items: [['root', null], ...rows].map(([id, over, data, more], at) => ({ id, seq: 1, kind: 'topic', parent: at ? over ?? 'root' : null, rank: at, x: null, y: null, data: { title: id, ...data }, ...more })) }));
const goal = { level: 'goal' }; const strategy = { level: 'strategy' }; const decision = { level: 'decision' }; const work = { level: 'work' }; const stopped = { marks: [{ id: 1, how: 'stopped', by: 'p', at: '2026-12-26T10:00:00Z', why: 'Too dear' }] };
const names = (/** @type {{id:string}[]} */ things) => things.map(one => one.id).join(' ');
const walk = (/** @type {Row[]} */ rows, works = {}) => { const state = board(rows); return walkOf(state, branches(state), new Map(Object.entries(works))); };
/** Each page as one line: what it is, its Strategies or its Decisions, its work, and how much is closed. @param {Row[]} rows */
const told = (rows, works = {}) => walk(rows, works).pages.map(page => page.is === 'goal' ? `goal ${page.key}: ${names(page.strategies)}` : page.is === 'stopped' ? `stopped: ${page.strategies.map(one => `${one.thing.id} (${names(one.decisions)}; ${names(one.work)}; ${one.closed})`).join(', ')}`
 : `${page.is} ${page.is === 'strategy' ? page.key : ''}: ${names(page.decisions)}; ${names(page.work)}; ${page.closed}`);
/** Three Strategies with five Decisions and eight pieces of work, two of them straight under a Strategy. @param {string|null} over @returns {Row[]} */
const plan = over => [['s1', over, strategy], ['d1', 's1', decision], ['w1', 'd1', work], ['w2', 'd1', { join: 'task:default:a' }], ['d2', 's1', decision], ['w3', 'd2', work], ['w4', 's1', work],
 ['s2', over, strategy], ['d3', 's2', decision], ['w5', 'd3', work], ['d4', 'd3', decision], ['w6', 'd4', work], ['s3', over, strategy], ['d5', 's3', decision], ['w7', 'd5', work], ['w8', 's3', work]];
const three = ['strategy s1: d1 d2; w1 w2 w3 w4; 0', 'strategy s2: d3 d4; w5 w6; 0', 'strategy s3: d5; w7 w8; 0'];

test('a Goal, three Strategies, five Decisions and eight pieces of work are four pages, each Decision and piece of work once, on its own Strategy\'s', () => {
 assert.deepEqual(told([['g', null, goal], ...plan('g')]), ['goal g: s1 s2 s3', ...three]);
 // The central topic may be the Goal itself.
 const state = board(plan(null)); /** @type {any} */(state.things.get('root')).data.level = 'goal'; assert.equal(walkOf(state, branches(state), new Map()).pages[0].key, 'root');
});
test('with no Goal the walk begins at the first Strategy', () => assert.deepEqual(told(plan(null)), three));
test('with two Goals each has its page, followed by its own Strategies, and Strategies under neither come after', () => {
 assert.deepEqual(told([['free', null, strategy], ['g1', null, goal], ['a', 'g1', strategy], ['g2', null, goal], ['b', 'g2', strategy], ['c', 'g2', strategy]]), ['goal g1: a', 'strategy a: ; ; 0', 'goal g2: b c', 'strategy b: ; ; 0', 'strategy c: ; ; 0', 'strategy free: ; ; 0']);
 // A Goal under another keeps its own, and those of the one over it are not cut in two.
 assert.deepEqual(told([['g1', null, goal], ['g2', 'g1', goal], ['b', 'g2', strategy], ['a', 'g1', strategy]]).map(line => line.split(':')[0]), ['goal g1', 'strategy a', 'goal g2', 'strategy b']);
});
test('a Strategy under a Strategy has its own page, and what stands under it is on that one alone', () => {
 assert.deepEqual(told([['g', null, goal], ['s', 'g', strategy], ['d', 's', decision], ['in', 'd', strategy], ['e', 'in', decision], ['w', 'e', work], ['v', 's', work]]), ['goal g: s in', 'strategy s: d; v; 0', 'strategy in: e; w; 0']);
});
test('stopped Strategies are on one page after the others, with what stands under them; what is under no Strategy is on the last', () => {
 assert.deepEqual(told([['g', null, goal], ['x', 'g', strategy, stopped], ['d', 'x', decision], ['w', 'd', work], ['s', 'g', strategy], ['y', null, strategy, stopped], ['loose', 'g', decision], ['v', 'loose', work], ['u', null, { join: 'task:default:u' }]]),
  ['goal g: x s', 'strategy s: ; ; 0', 'stopped: x (d; w; 0), y (; ; 0)', 'elsewhere : loose; v u; 0']);
});
test('a branch that is folded is in the walk, in the order of the map', () => assert.deepEqual(told([['s2', null, { ...strategy, folded: true }, { rank: 9 }], ['d', 's2', decision], ['s1', null, { ...strategy, folded: true }, { rank: 3 }]]), ['strategy s1: ; ; 0', 'strategy s2: d; ; 0']));
test('work the reader may not open is counted and not told; one piece of work joined to two nodes is there once', () => {
 const rows = /** @type {Row[]} */([['s', null, strategy], ['a', 's', { ...work, join: 'task:default:a' }], ['b', 's', { join: 'task:default:a' }], ['c', 's', { join: 'task:default:c' }], ['c2', 's', { join: 'task:default:c' }], ['e', 's', { join: 'task:default:e' }]]);
 assert.deepEqual(told(rows, { 'task:default:c': { state: 'closed' }, 'task:default:a': { state: 'found' }, 'task:default:e': { state: 'gone' } }), ['strategy s: ; a e; 1']);
 assert.deepEqual(told([['s', null, strategy], ['c', null, { join: 'task:default:c' }]], { 'task:default:c': { state: 'closed' } }), ['strategy s: ; ; 0', 'elsewhere : ; ; 1']);
});
test('what is on no page is counted, and a board with neither a Goal nor a Strategy has no walk', () => {
 assert.equal(walk([['s', null, strategy], ['idea', 's'], ['idea2', 'idea'], ['note', null, {}, { kind: 'note', parent: null }], ['arrow', null, { from: 's', to: 'idea' }, { kind: 'arrow', parent: null }]]).rest, 3);
 const bare = board([['d', null, decision], ['w', 'd', work]]); assert.equal(walks(bare.things), false); assert.deepEqual(walkOf(bare, branches(bare), new Map()).pages, []); assert.equal(walks(board([['s', null, strategy]]).things), true);
});

test('a page that is gone leaves the reader at the nearest: the next, else the one before; a Strategy that was stopped is followed', () => {
 const pages = (/** @type {Row[]} */ rows) => walk(rows).pages; const was = ['g', 'a', 'b', 'c']; const rows = /** @type {Row[]} */([['g', null, goal], ['a', 'g', strategy], ['b', 'g', strategy], ['c', 'g', strategy]]); const without = (/** @type {string[]} */ ...gone) => pages(rows.filter(([id]) => !gone.includes(id)));
 assert.equal(nearest(was, pages(rows), 'b'), 2); assert.equal(without('b')[nearest(was, without('b'), 'b')].key, 'c'); assert.equal(without('c')[nearest(was, without('c'), 'c')].key, 'b'); assert.equal(without('b', 'c')[nearest(was, without('b', 'c'), 'b')].key, 'a');
 const now = pages(rows.map(row => row[0] === 'b' ? [row[0], row[1], row[2], stopped] : row)); assert.equal(now[nearest(was, now, 'b')].key, 'stopped');
});

test('a part is told whole, under its English or its Arabic heading, up to the next part; one with nothing under it has no words', () => {
 const of = (/** @type {string} */ level, /** @type {string} */ note, /** @type {string} */ part) => partWritten(/** @type {any} */({ data: { level, note } }), part);
 const long = 'x '.repeat(4900).trim(); assert.equal(of('strategy', `Sum.\n\n## Why\n\n${long}\n### More\n- one\n\n## Measure\n10`, 'why'), `${long}\n### More\n- one`);
 assert.equal(of('strategy', 'ملخص\n\n## ليه:\nعشان بيدفعوا', 'why'), 'عشان بيدفعوا'); assert.equal(of('goal', '## The numbers\n40 schools\n## Why\nx', 'numbers'), '40 schools');
 assert.equal(of('strategy', '## Why\n\n## Measure\n10', 'why'), ''); assert.equal(of('strategy', 'Sum.', 'why'), ''); assert.equal(of('strategy', '## Why\nA\n## Why\nB', 'why'), 'A\n\nB');
});
