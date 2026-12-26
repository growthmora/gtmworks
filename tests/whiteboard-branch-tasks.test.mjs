import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branchTasks, firstTicks, headingsOf, makesTasks, mostTasks } from '../lib/whiteboards/branch-tasks.mjs';
import { opened } from '../lib/whiteboards/doc.mjs';
import { arrange } from '../lib/whiteboards/layout.mjs';

// Which Tasks a branch of a whiteboard would make, and which of them waits for which (#5149), with no browser and no Engine.
const root = 'root';
/** A board written as lines: `name` hangs under the name it is indented below; `a>b` is an arrow; `name=join` is joined to work.
 * @param {string} lines */
function board(lines) {
  /** @type {any[]} */ const items = [{ id: root, seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'Plan' } }]; const path = [root];
  lines.split('\n').filter(line => line.trim()).forEach((line, rank) => {
    const word = line.trim(); const arrow = /^(\w+)>(\w+)$/.exec(word);
    if (arrow) { items.push({ id: word, seq: 1, kind: 'arrow', parent: null, rank, x: null, y: null, data: { from: arrow[1], to: arrow[2] } }); return; }
    const depth = (line.length - line.trimStart().length) / 2; const [id, join] = word.split('='); path.length = depth + 1;
    items.push({ id, seq: 1, kind: 'topic', parent: path[depth], rank, x: null, y: null, data: { title: id, ...join ? { join } : {} } }); path.push(id);
  });
  const state = opened(/** @type {any} */({ board: { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: null, edits: true, restores: false }, items }));
  return state;
}
const found = (/** @type {boolean} */ done = false) => ({ state: 'found', title: 'T', status: 'S', done, who: [], href: '' });
/** @param {ReturnType<typeof board>} state @param {string[]} tops @param {any} [chosen] @param {{works?:Record<string,any>,kanban?:string}} [more] */
function plan(state, tops, chosen = {}, { works = {}, kanban = 'default' } = {}) {
  const on = { state, ...arrange(state, new Map()), works: new Map(Object.entries(works)), kanban }; const ticked = new Set(firstTicks(on, tops));
  for (const id of chosen.tick ?? []) ticked.add(id); for (const id of chosen.leave ?? []) ticked.delete(id);
  return branchTasks(on, tops, { ...chosen, ticked });
}
/** Each Task to make with what it waits for, in the order they are made. @param {ReturnType<typeof plan>} made */
const waits = made => Object.fromEntries(made.order.map(id => [id, (made.rows.find(row => row.id === id)?.after ?? []).join(' ')]));

test('the ends of a branch are its Tasks, one after another as they stand on the board, and a heading is none', () => {
  const made = plan(board('launch\n  words\n    draft\n    check\n  film\nother'), ['launch']);
  assert.deepEqual(waits(made), { draft: '', check: 'draft', film: 'check' });
  assert.deepEqual(made.rows.map(row => [row.id, row.depth, row.ticked]), [['launch', 0, false], ['words', 1, false], ['draft', 2, true], ['check', 2, true], ['film', 1, true]]);
});

test('nodes stand from the top down as the board shows them, wherever they came in the list', () => {
  const state = board('launch\n  a\n  b\n  c'); const c = /** @type {any} */ (state.things.get('c')); state.things.set('c', { ...c, x: 400, y: -900 });
  assert.deepEqual(plan(state, ['launch']).order, ['c', 'a', 'b']);
});

test('an arrow always holds its two in order, with the switch on or off', () => {
  const drawn = board('launch\n  a\n  b\n  c\nc>a');
  assert.deepEqual(waits(plan(drawn, ['launch'])), { b: '', c: 'b', a: 'c' });
  assert.deepEqual(waits(plan(drawn, ['launch'], { beside: true })), { b: '', c: '', a: 'c' });
  const headings = board('launch\n  words\n    a\n    b\n  film\n    c\n    d\nfilm>words');
  assert.deepEqual(waits(plan(headings, ['launch'], { beside: true })), { c: '', d: '', a: 'c d', b: 'c d' }, 'a heading stands for all that is under it');
  const across = board('launch\n  words\n    a\n    b\n  film\n    c\n    d\na>c\nd>b');
  assert.deepEqual(waits(plan(across, ['launch'])), { a: '', c: 'a', d: 'c', b: 'd' }, 'two headings held together by their parts');
  const skip = board('launch\n  a\n  b\n  c\na>c');
  assert.deepEqual(waits(plan(skip, ['launch'])), { a: '', b: 'a', c: 'a b' }, 'an arrow a person drew is a link of its own');
});

test('a heading that is ticked waits for all of those under it', () => {
  assert.deepEqual(waits(plan(board('launch\n  words\n    a\n    b\n  film'), ['launch'], { tick: ['words'] })), { a: '', b: 'a', words: 'a b', film: 'words' });
  assert.deepEqual(waits(plan(board('launch\n  words\n    a\n    b'), ['launch'], { tick: ['words'], beside: true })), { a: '', b: '', words: 'a b' });
  assert.deepEqual(plan(board('a\n  b'), [root], { tick: [root] }).order, ['b'], 'the central topic is never a Task');
});

test('what is left out lets the order through, and what is moved goes with it', () => {
  assert.deepEqual(waits(plan(board('launch\n  a\n  b\n  c'), ['launch'], { leave: ['b'] })), { a: '', c: 'a' });
  assert.deepEqual(waits(plan(board('launch\n  a\n  b\n  c\na>b\nb>c'), ['launch'], { leave: ['b'], beside: true })), { a: '', c: 'a' });
  const moved = plan(board('launch\n  a\n  b\n  c'), ['launch'], { order: new Map([['launch', ['c', 'a', 'b']]]) });
  assert.deepEqual(waits(moved), { c: '', a: 'c', b: 'a' });
  const held = plan(board('launch\n  a\n  b\n  c\na>b'), ['launch']).rows;
  assert.deepEqual(held.map(row => [row.id, row.up, row.down]), [['launch', false, false], ['a', false, false], ['b', false, true], ['c', true, false]], 'an arrow is not moved past');
});

test('arrows that go round are named, whatever they go round by', () => {
  const round = (/** @type {string} */ lines, chosen = {}) => plan(board(lines), ['launch'], chosen).circles.map(circle => circle.map(({ from, to }) => `${from}>${to}`).sort());
  assert.deepEqual(round('launch\n  a\n  b\n  c\na>b\nb>a\nb>c'), [['a>b', 'b>a']]);
  assert.deepEqual(round('launch\n  words\n    a\n  b\na>b\nb>words'), [['a>b', 'b>words']], 'into the heading it came out of');
  assert.deepEqual(round('launch\n  words\n    a\nwords>a'), [], 'an arrow a heading has to its own says nothing');
  assert.deepEqual(round('launch\n  words\n    a\nwords>a', { tick: ['words'] }), [['words>a']], 'unless the heading is a Task, which waits for it');
  assert.deepEqual(round('launch\n  a\n  b\nother\na>b\nb>other\nother>a'), [['a>b', 'b>other', 'other>a']], 'through a node outside the branch');
  assert.deepEqual(round('launch\n  a\n  b\nc\nd\nc>d\nd>c'), [], 'a circle elsewhere is not this branch\'s');
});

test('a node that has its Task is not made again, and those after it wait for it', () => {
  const drawn = board('launch\n  a=task:default:t1\n  b\n  c');
  const made = plan(drawn, ['launch']); assert.deepEqual(waits(made), { b: 'a', c: 'b' }); assert.equal(made.rows[1].join, 'task:default:t1'); assert.equal(made.rows[1].ticked, false);
  assert.deepEqual(waits(plan(board('launch\n  a\n  b=task:default:t1\n  c'), ['launch'])), { a: '', c: 'a b' }, 'a Task that is there takes no new link, so what comes after waits for both');
  const works = { 'task:other:t1': found() };
  const elsewhere = plan(board('launch\n  a=task:other:t1\n  b\n  c\n  d\n  e'), ['launch'], { beside: true, leave: ['e'] }, { works }); assert.deepEqual(elsewhere.order, ['b', 'c', 'd']);
  const stuck = plan(board('launch\n  a=task:other:t1\n  b\n  c'), ['launch'], {}, { works });
  assert.deepEqual([stuck.order, stuck.rows.map(row => row.stuck)], [[], [null, null, { why: 'elsewhere', by: 'a' }, { why: 'before', by: 'b' }]]);
  assert.deepEqual(plan(board('launch\n  a=task:default:t1\n  b'), ['launch'], {}, { works: { 'task:default:t1': { state: 'closed' } } }).rows[2].stuck, { why: 'closed', by: 'a' });
  for (const free of [{ 'task:other:t1': found(true) }, { 'task:other:t1': { state: 'gone' } }]) assert.deepEqual(waits(plan(board('launch\n  a=task:other:t1\n  b'), ['launch'], {}, { works: free })), { b: '' });
  assert.deepEqual(waits(plan(board('launch\n  a\n  b=card:00000000-0000-4000-8000-000000000001\n  c'), ['launch'])), { a: '', c: 'a' }, 'a Plan card is no Task to wait for');
});

test('going on after a stop gives the links one press would have', () => {
  const made = new Map([['a', []], ['b', ['a']]]);
  assert.deepEqual(waits(plan(board('launch\n  a=task:default:t1\n  b=task:default:t2\n  c\n  d'), ['launch'], { made })), { c: 'b', d: 'c' });
});

test('after a reload the Engine says what the Tasks that are there wait for, and the links are those of one press', () => {
  const works = { 'task:default:t1': found(), 'task:default:t2': { ...found(), after: ['task:default:t1', 'task:default:t9'] } };
  assert.deepEqual(waits(plan(board('launch\n  a=task:default:t1\n  b=task:default:t2\n  c\n  d'), ['launch'], {}, { works })), { c: 'b', d: 'c' });
});

test('a heading folded away keeps the order its nodes stand in', () => {
  const state = board('launch\n  a\n  b\n  c'); const c = /** @type {any} */ (state.things.get('c')); state.things.set('c', { ...c, x: 400, y: -900 });
  const launch = /** @type {any} */ (state.things.get('launch')); state.things.set('launch', { ...launch, data: { ...launch.data, folded: true } }); assert.deepEqual(plan(state, ['launch']).order, ['c', 'a', 'b']);
});

test('an arrow from outside the branch: its Task is waited for, and without one it is said', () => {
  const joined = plan(board('launch\n  a\n  b\nbrief=task:default:t1\nbrief>a'), ['launch']);
  assert.deepEqual(waits(joined), { a: 'brief', b: 'a' }); assert.deepEqual([joined.rows[0].id, joined.rows[0].outside], ['brief', true]);
  const through = plan(board('launch\n  a\n  b\nmid\nb>mid\nmid>a'), ['launch']); assert.deepEqual([waits(through), through.unmet], [{ b: '', a: 'b' }, []], 'a node with no Task between two that have one holds them');
  const without = plan(board('launch\n  a\nbrief\nbrief>a'), ['launch']); assert.deepEqual([waits(without), without.unmet], [{ a: '' }, [{ from: 'brief', to: 'a' }]]);
});

test('several chosen nodes: those under one heading follow each other, and those apart do not', () => {
  assert.deepEqual(waits(plan(board('one\n  a\n  b\n  c\ntwo\n  d'), ['c', 'a', 'd'])), { a: '', c: 'a', d: '' });
  assert.deepEqual(plan(board('one\n  a\n  b'), ['one', 'a']).rows.map(row => row.id), ['one', 'a', 'b'], 'a node under another chosen one is there once');
});

test('the act is there for a node with others under it and for several, and a Task is told the headings over it', () => {
  const state = board('launch\n  words\n    a\nsolo'); const { kids } = arrange(state, new Map()); const may = (/** @type {string[]} */ ...ids) => makesTasks({ state, kids }, new Set(ids));
  assert.deepEqual([may('launch'), may(root), may('a', 'solo'), may('a'), may()], [true, true, true, false, false]);
  assert.deepEqual(headingsOf({ state, kids }, 'a').map(over => over.data.title), ['Plan', 'launch', 'words']); assert.deepEqual(headingsOf({ state, kids }, root), []);
});

test('a branch larger than one press ticks its first fifty in order, and what they wait for among them', () => {
  const many = Array.from({ length: 63 }, (_, index) => `  n${index}`).join('\n');
  const first = plan(board(`launch\n${many}`), ['launch']); assert.equal(mostTasks, 50); assert.deepEqual(first.order, Array.from({ length: 50 }, (_, index) => `n${index}`));
  const drawn = plan(board(`launch\n${many}\nn62>n0`), ['launch'], { beside: true }); assert.equal(drawn.order.length, 50); assert.ok(drawn.order.indexOf('n62') < drawn.order.indexOf('n0') || !drawn.order.includes('n0'));
  const round = plan(board(`launch\n${many}\nn60>n61\nn61>n60`), ['launch']); assert.equal(round.circles.length, 1, 'a circle past the first fifty is named'); assert.equal(round.rows.filter(row => row.ticked).length, 50);
});

test('a board as large as one can be is read at once', () => {
  const lines = Array.from({ length: 900 }, (_, index) => `  n${index}`); const arrows = Array.from({ length: 900 }, (_, index) => `n${(index * 37) % 900}>n${(index * 53 + 1) % 900}`);
  // The processor's time, which is the plan's own: by the clock a full runner's other tests are in it too.
  const drawn = board(['launch', ...lines, ...arrows].join('\n')); const start = process.cpuUsage(); plan(drawn, ['launch']); const { user, system } = process.cpuUsage(start); const spent = (user + system) / 1000; assert.ok(spent < 1000, `${spent} ms`);
});
