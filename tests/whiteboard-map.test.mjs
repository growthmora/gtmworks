import test from 'node:test';
import assert from 'node:assert/strict';
import { branches, branchOf, opened, play, squeeze, take } from '../lib/whiteboards/doc.mjs';
import { deedOf, joined, reverse } from '../lib/whiteboards/undo.mjs';
import { arrange, gaps, growsOf, lineOf } from '../lib/whiteboards/layout.mjs';
import * as acts from '../lib/whiteboards/acts.mjs';
import { noteOver } from '../lib/whiteboards/kinds/topic.mjs';
import { listed } from '../lib/whiteboards/paste.mjs';
import { kindOf, kinds } from '../lib/whiteboards/kinds.mjs';
import { colors } from '../lib/whiteboards/colors.mjs';
import { linkOf } from '../lib/whiteboards/clean.mjs';

// The mind map's own rules, with no page and no server (#5050): what each act does to the map, what an undo takes back when
// another person changed the same board, where every node goes, and how a pasted list is read.
/** @typedef {import('../lib/whiteboards/doc.mjs').State} State @typedef {import('../lib/whiteboards/doc.mjs').Act} Act */
const head = { id: 'b', company: 'c', title: null, shared: true, grows: /** @type {'left'|'right'|'both'|null} */ (null), root: 'root', seq: 1, archived: false, mine: true, maker: 'A', edits: true, restores: false };
const start = (title = 'Topic', grows = head.grows) => opened({ board: { ...head, grows }, items: [{ id: 'root', seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title } }] });
/** A map from an outline: `{a:{b:{},c:{}}}`. @param {Record<string,any>} tree @param {State} [from] @returns {State} */
const grown = (tree, from = start(), parent = 'root') => Object.entries(tree).reduce((state, [id, kids]) => grown(kids, play(state, acts.add(state, { id, parent, data: { title: id } })), id), from);
/** The outline of a map, as `a(b c)`. @param {State} state */
const outline = (state, id = 'root') => { const kids = branches(state); const say = (/** @type {string} */ one) => { const list = kids.get(one) ?? []; return list.length ? `${one}(${list.map(kid => /** @type {string} */ (say(kid.id))).join(' ')})` : one; }; return say(id); };
const sizes = new Map([['root', { w: 200, h: 60 }]]);
const at = (/** @type {State} */ state) => arrange(state, sizes).nodes;
const middle = (/** @type {{y:number,h:number}} */ box) => box.y + box.h / 2;
const named = (/** @type {Map<string,any>} */ map, /** @type {string} */ id) => { const found = map.get(id); assert.ok(found, id); return found; };

test('a node is added under another, beside another and between two, and keeps its order', () => {
  let state = grown({ a: { b: {} }, c: {} });
  state = play(state, acts.addBeside(state, 'a', 'd'));
  assert.equal(outline(state), 'root(a(b) d c)');
  state = play(state, acts.addBeside(state, 'root', 'e'));
  assert.equal(outline(state), 'root(a(b) d c e)', 'beside the central topic is under it');
  for (let n = 0; n < 80; n += 1) state = play(state, acts.addBeside(state, 'a', `n${n}`));
  assert.equal(branches(state).get('root')?.map(one => one.id).slice(0, 3).join(), 'a,n79,n78', 'eighty nodes put in one place keep their order');
});

test('a branch moves up, down, in and out, and never under itself', () => {
  const state = grown({ a: { b: { c: {} } }, d: {}, e: {} });
  assert.equal(outline(play(state, acts.step(state, 'e', -1))), 'root(a(b(c)) e d)');
  assert.equal(outline(play(state, acts.step(state, 'a', 1))), 'root(d a(b(c)) e)');
  assert.deepEqual(acts.step(state, 'a', -1), []);
  assert.equal(outline(play(state, acts.inward(state, 'd'))), 'root(a(b(c) d) e)');
  assert.equal(outline(play(state, acts.outward(state, 'b'))), 'root(a b(c) d e)');
  assert.deepEqual(acts.outward(state, 'a'), []);
  assert.deepEqual(acts.hang(state, 'a', 'c'), []);
  assert.deepEqual(acts.hang(state, 'root', 'c'), []);
  assert.equal(outline(play(state, [{ op: 'patch', id: 'a', set: { parent: 'c' } }])), outline(state), 'one that comes from elsewhere is left out');
});

test('a node dropped on a folded one opens it, and one deleted takes its branch', () => {
  let state = grown({ a: { b: { c: {} } }, d: {} });
  state = play(state, acts.write('a', { folded: true }));
  assert.equal(named(at(state), 'a').hides, 2);
  assert.ok(!at(state).has('b'));
  const dropped = play(state, acts.hang(state, 'd', 'a'));
  assert.equal(outline(dropped), 'root(a(b(c) d))'); assert.ok(at(dropped).has('b'));
  assert.equal(outline(play(state, acts.remove(state, 'a'))), 'root(d)');
  assert.deepEqual(acts.remove(state, 'root'), []);
});

test('two people at once: what each changed stays, and what comes late does not take back what is newer', () => {
  const base = grown({ a: {}, b: {} });
  const answer = (/** @type {number} */ seq, /** @type {any[]} */ items) => ({ board: { ...head, seq }, items });
  const a = named(base.things, 'a');
  const later = take(base, answer(9, [{ ...a, seq: 9, data: { title: 'nine' } }]));
  const late = take(later, answer(8, [{ ...a, seq: 8, data: { title: 'eight' } }]));
  assert.equal(late.things.get('a')?.data.title, 'nine'); assert.equal(late.board.seq, 9);
  const gone = take(later, answer(10, [{ id: 'a', seq: 10, removed: true }]));
  assert.ok(!take(gone, answer(9, [{ ...a, seq: 9 }])).things.has('a'));
  assert.equal(play(gone, acts.write('a', { title: 'ghost' })).things.size, gone.things.size, 'a change to a node another deleted brings nothing back');
  // One whose parent another person deleted shows under the central topic until the server says where it went.
  assert.equal(outline(play(play(base, acts.add(base, { id: 'c', parent: 'a' })), [{ op: 'remove', ids: ['a'] }])), 'root(c b)');
});

test('undo takes back this person\'s acts one by one, and redo puts them back', () => {
  /** @type {State[]} */ const seen = [grown({ a: { b: { c: {} } }, d: {} })]; /** @type {import('../lib/whiteboards/undo.mjs').Deed[]} */ const deeds = [];
  const does = (/** @type {(state:State)=>Act[]} */ make) => { const before = seen[seen.length - 1]; const done = make(before); const after = play(before, done); deeds.push(deedOf(before, after, done)); seen.push(after); };
  does(state => acts.add(state, { id: 'n', parent: 'b', data: { title: 'new' } }));
  does(() => acts.write('n', { title: 'newer', note: 'x' }));
  does(state => acts.hang(state, 'd', 'b', 0));
  does(state => acts.place(state, at(state), 'a', { x: 30, y: 40 }));
  does(state => acts.remove(state, 'b'));
  does(state => acts.grow(state, 'both'));
  does(state => acts.tidy(state, at(state)));
  does(() => [{ op: 'board', set: { title: 'Named' } }]);
  const plain = (/** @type {State} */ state) => ({ board: state.board, things: [...state.things.values()].sort((x, y) => x.id < y.id ? -1 : 1) });
  let state = seen[seen.length - 1]; /** @type {typeof deeds} */ const redo = [];
  for (let index = deeds.length - 1; index >= 0; index -= 1) { const back = reverse(state, deeds[index]); const next = play(state, back); redo.push(deedOf(state, next, back)); state = next; assert.deepEqual(plain(state), plain(seen[index]), `undo ${index}`); }
  for (let index = 0; index < deeds.length; index += 1) { const again = reverse(state, redo[deeds.length - 1 - index]); state = play(state, again); assert.deepEqual(plain(state), plain(seen[index + 1]), `redo ${index}`); }
});

test('undo never takes back another person\'s change', () => {
  const before = grown({ a: {}, b: {} });
  const mine = acts.write('a', { title: 'mine', color: 'teal' }); const after = play(before, mine); const deed = deedOf(before, after, mine);
  const theirs = play(after, acts.write('a', { title: 'theirs' })); const back = play(theirs, reverse(theirs, deed));
  assert.equal(back.things.get('a')?.data.title, 'theirs'); assert.equal(back.things.get('a')?.data.color, undefined, 'the colour nobody else touched goes back');
  // A node I added that another person wrote in, or added to, stays.
  const add = acts.add(before, { id: 'n', parent: 'a', data: { title: 'n' } }); const added = play(before, add); const made = deedOf(before, added, add);
  assert.deepEqual(reverse(added, made), [{ op: 'remove', ids: ['n'] }]);
  for (const other of [acts.write('n', { note: 'theirs' }), acts.add(added, { id: 'm', parent: 'n' })]) assert.deepEqual(reverse(play(added, other), made), []);
  // One I moved that they moved again stays where they put it; one I deleted that they do not have comes back under what is there.
  const move = acts.hang(before, 'b', 'a'); const moved = play(before, move); const again = play(moved, acts.hang(moved, 'b', 'root', 0));
  assert.deepEqual(reverse(again, deedOf(before, moved, move)), []);
  const cut = acts.remove(added, 'a'); const without = play(added, cut);
  assert.equal(outline(play(without, reverse(without, deedOf(added, without, cut)))), 'root(a(n) b)');
});

test('typing a new node\'s words is one act with adding it', () => {
  const before = start(); const add = acts.add(before, { id: 'n', parent: 'root' }); const added = play(before, add);
  const type = acts.write('n', { title: 'words' }); const typed = play(added, type);
  const deed = joined(deedOf(before, added, add), deedOf(added, typed, type));
  assert.equal(outline(play(typed, reverse(typed, deed))), 'root');
  const cut = acts.remove(added, 'n'); assert.deepEqual(joined(deedOf(before, added, add), deedOf(added, play(added, cut), cut)).things, [], 'one left with no words leaves nothing behind');
});

test('the map is arranged beside the central topic with nothing over anything else', () => {
  const wide = grown(Object.fromEntries(Array.from({ length: 7 }, (_, a) => [`m${a}`, Object.fromEntries(Array.from({ length: a % 4 }, (_, b) => [`m${a}-${b}`, Object.fromEntries(Array.from({ length: b * 2 }, (_, c) => [`m${a}-${b}-${c}`, {}]))]))])));
  for (const way of /** @type {const} */ (['right', 'left', 'both'])) {
    const nodes = at(play(wide, acts.grow(wide, way))); const boxes = [...nodes.values()];
    for (const [index, one] of boxes.entries()) for (const other of boxes.slice(index + 1)) assert.ok(one.x + one.w <= other.x || other.x + other.w <= one.x || one.y + one.h <= other.y || other.y + other.h <= one.y, `${way}: ${one.id} over ${other.id}`);
    for (const one of boxes) if (one.parent) { const parent = named(nodes, one.parent); assert.equal(one.side === 'right' ? one.x - parent.x - parent.w : parent.x - one.x - one.w, one.depth === 1 ? gaps.rootAcross : gaps.across); }
    const sides = boxes.filter(one => one.depth === 1).map(one => one.side); assert.deepEqual([sides.filter(side => side === 'right').length, sides.filter(side => side === 'left').length], way === 'both' ? [4, 3] : way === 'right' ? [7, 0] : [0, 7]);
  }
  const nodes = at(wide); assert.equal((middle(named(nodes, 'm3-0')) + middle(named(nodes, 'm3-2'))) / 2, middle(named(nodes, 'm3')), 'a node is centred on its children');
});

test('a board whose central topic is Arabic starts to the left and stays the way it started', () => {
  assert.equal(growsOf(start('Plan')), 'right'); assert.equal(growsOf(start('خطة الربع')), 'left'); assert.equal(growsOf(start('2026: خطة')), 'left'); assert.equal(growsOf(start('')), 'right');
  const state = grown({ a: {} }, start('خطة')); assert.equal(state.board.grows, 'left'); assert.equal(named(at(state), 'a').side, 'left');
  assert.equal(growsOf(play(state, acts.write('root', { title: 'Plan' }))), 'left');
});

test('a map set to grow both ways is shared so its two sides are nearly as tall, its branches in their order', () => {
  const leaves = (/** @type {string} */ name, /** @type {number} */ count) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`${name}${index}`, {}]));
  const wide = grown({ a: leaves('a', 6), b: leaves('b', 2), c: leaves('c', 2), d: {} }); const nodes = at(play(wide, acts.grow(wide, 'both')));
  assert.deepEqual(['a', 'b', 'c', 'd'].map(id => named(nodes, id).side), ['right', 'left', 'left', 'left']);
});

test('each main branch has its own colour and a branch wears its main branch\'s', () => {
  const state = grown(Object.fromEntries(colors.map((_, index) => [`m${index}`, { [`k${index}`]: {} }]))); const nodes = at(state);
  assert.equal(new Set(colors.map((_, index) => named(nodes, `m${index}`).color)).size, colors.length);
  assert.equal(named(nodes, 'k3').color, named(nodes, 'm3').color);
  const fewer = play(state, acts.remove(state, 'm0')); assert.equal(named(at(fewer), 'm3').color, named(nodes, 'm3').color, 'one that goes changes no other');
  const moved = play(state, acts.hang(state, 'm1', 'm2')); assert.equal(named(at(moved), 'k1').color, named(nodes, 'm2').color);
  const chosen = play(state, acts.write('m1', { color: 'red' })); assert.equal(named(at(chosen), 'k1').color, 'red');
});

test('a node put by hand stays put, its branch goes with it, and Tidy up arranges it again', () => {
  const state = grown({ a: { b: { c: {} }, d: {} }, e: {} }); const before = at(state);
  let placed = play(state, acts.place(state, before, 'b', { x: 50, y: -90 })); let after = at(placed);
  for (const id of ['b', 'c']) assert.deepEqual([named(after, id).x, named(after, id).y], [named(before, id).x + 50, named(before, id).y - 90], id);
  // The whole branch above it moves, and it goes along; then another branch grows, and it stays.
  placed = play(placed, acts.place(placed, after, 'a', { x: 10, y: 20 })); const moved = at(placed);
  assert.deepEqual([named(moved, 'b').x, named(moved, 'b').y], [named(after, 'b').x + 10, named(after, 'b').y + 20]);
  const more = grown({ f: {}, g: {}, h: {} }, placed, 'e'); after = at(more); assert.deepEqual([named(after, 'b').x, named(after, 'b').y], [named(moved, 'b').x, named(moved, 'b').y]);
  const neat = play(more, acts.tidy(more, after)); assert.ok([...neat.things.values()].every(one => one.x === null && one.y === null && !one.data.side));
  // Put on the other side of its parent it grows that way.
  const across = play(state, acts.place(state, before, 'a', { x: -900, y: 0 })); assert.equal(named(at(across), 'a').side, 'left'); assert.equal(named(at(across), 'c').side, 'left');
  // One put above the node before it is above it once the map is tidied.
  const over = play(state, acts.place(state, before, 'e', { x: 0, y: -900 })); assert.equal(outline(play(over, acts.tidy(over, at(over)))), 'root(e a(b(c) d))');
});

test('a line leaves the edge a branch grows from', () => {
  assert.match(lineOf({ x: 0, y: 0, w: 100, h: 40 }, { x: 144, y: 60, w: 80, h: 20 }, 'right'), /^M100\.0 20\.0C124\.0 20\.0 120\.0 70\.0 144\.0 70\.0$/);
  assert.match(lineOf({ x: 0, y: 0, w: 100, h: 40 }, { x: -200, y: 0, w: 80, h: 40 }, 'left'), /^M0\.0 20\.0C.* -120\.0 20\.0$/);
});

test('a pasted list keeps its levels, however it is written', () => {
  /** @param {import('../lib/whiteboards/paste.mjs').Listed[]} list @returns {string} */
  const say = list => list.map(one => one.kids.length ? `${one.title}(${say(one.kids)})` : one.title).join(' ');
  const wanted = 'A(B(C) D) E';
  for (const text of ['A\n\tB\n\t\tC\n\tD\nE', 'A\n  B\n     C\n  D\nE', '- A\n  - B\n    - C\n  - D\n- E', '1. A\n   1) B\n      * C\n   2) D\n2. E', '# A\n## B\n### C\n## D\n# E', '# A\n- B\n  - C\n- D\n# E', '    • A\r\n        • B\r\n            • C\r\n        • D\r\n    • E\r\n'])
    assert.equal(say(listed(text)), wanted, text);
  assert.deepEqual(listed('- [ ] **Bold** and `code`\n- [Site](https://example.com/a) page'), [{ title: 'Bold and code', kids: [] }, { title: 'Site page', link: 'https://example.com/a', kids: [] }]);
  assert.equal(say(listed('- الأهداف\n  - زيادة المبيعات')), 'الأهداف(زيادة المبيعات)');
  assert.equal(listed('snake_case_name and 5 * 3 * 2')[0].title, 'snake_case_name and 5 * 3 * 2');
  assert.equal(listed(Array.from({ length: 900 }, (_, index) => `line ${index}`).join('\n')).length, 500);
  assert.deepEqual(listed('\n---\n  \n'), []);
  let n = 0; const state = start(); const { acts: pasted, first } = acts.paste(state, 'root', listed('A\n B\n  C\n D\nE'), () => `p${n += 1}`); const after = play(state, pasted);
  assert.equal(outline(after), 'root(p1(p2(p3) p4) p5)'); assert.equal(first, 'p1');
  assert.notEqual(named(at(after), 'p1').color, named(at(after), 'p5').color);
});

test('lines that begin with > under a branch are its details, with their lines, and make no node', () => {
  /** Each node with its details, by its place. @param {import('../lib/whiteboards/paste.mjs').Listed[]} list @returns {any[]} */
  const say = list => list.map(one => [one.title, one.note ?? null, ...one.kids.length ? [say(one.kids)] : []]);
  const with_ = ['- Prices', '  > # Why', '  >', '  > - [ ] ask Nour', '  >   - [x] cut 10%', '  - Beans', '    > > quoted', '    >no space', '> after its node', '- الأسعار', '  > السبب: الـ API غالي', '  > ---', '  > ```js', '  > x()', '  > ```', '- Last', '> the same indent'];
  const without = with_.filter(line => !/^\s*>/.test(line));
  assert.deepEqual(say(listed(with_.join('\n'))), [['Prices', '# Why\n\n- [ ] ask Nour\n  - [x] cut 10%\nafter its node', [['Beans', '> quoted\nno space']]], ['الأسعار', 'السبب: الـ API غالي\n---\n```js\nx()\n```'], ['Last', 'the same indent']]);
  /** @param {import('../lib/whiteboards/paste.mjs').Listed[]} list @returns {any[]} */
  const bare = list => list.map(({ note: _, ...one }) => ({ ...one, kids: bare(one.kids) }));
  assert.deepEqual(bare(listed(with_.join('\n'))), listed(without.join('\n')), 'the same nodes as without them');
  // Under a heading, and the last node a list may hold has its own details, never those of one left out.
  assert.deepEqual(say(listed('# Plan\n> what it is\n- One')), [['Plan', 'what it is', [['One', null]]]]);
  assert.deepEqual(say(listed('- a\n- b\n  > of b\n- c\n  > of c', 2)), [['a', null], ['b', 'of b']]);
  // With no branch above, the words are the list's own: a quoted list is that list, and one long line is kept whole.
  assert.deepEqual(say(listed('> - One\n>   - Two\n- Three\n  > of three')), [['One', null, [['Two', null]]], ['Three', 'of three']]);
  // A blank line between two of them is a blank line of the details.
  assert.deepEqual(say(listed('- a\n\n  > لماذا\n\n\n  > two\n  > three\n- b\n  > of b')), [['a', 'لماذا\n\ntwo\nthree'], ['b', 'of b']]);
  // What is too long is counted by what is to be taken off its end, in letters and in the database's bytes.
  assert.deepEqual(['ض'.repeat(10_000), 'ض'.repeat(10_002), ' a ', '👍'.repeat(7_500), '👍'.repeat(7_501), '👍'.repeat(20_000)].map(noteOver), [0, 2, 0, 0, 1, 12_500]);
  assert.deepEqual(say(listed('  > alone\n- One')), [['alone', null], ['One', null]]);
  const long = 'كلام '.repeat(300).trim(); const [whole] = listed(`> ${long}`); assert.equal(whole.note, long);
  // The details come on the board with the node, under the central topic and deeper.
  let n = 0; const state = start(); const after = play(state, acts.paste(state, 'root', listed('- A\n  > one\n  > two\n  - B\n    > three'), () => `p${n += 1}`).acts);
  assert.deepEqual(['p1', 'p2'].map(id => after.things.get(id)?.data.note), ['one\ntwo', 'three']);
});

test('words, links and colours are kept as they may be, and a kind is named once', () => {
  const clean = /** @type {NonNullable<ReturnType<typeof kindOf>>} */ (kindOf('topic')).clean;
  assert.deepEqual(clean({ title: '  a\n b ', note: '\nx\n y \n', link: 'example.com/a', color: 'teal', hue: 'mauve', side: 'up', folded: 1, level: 'Decision', past: 'task:default:t_1', other: 'x' }), { title: 'a b', note: 'x\n y', link: 'https://example.com/a', color: 'teal', hue: null, side: null, folded: null, level: 'decision', join: null, past: 'task:default:t_1' });
  assert.equal(clean({ level: 'dream' }).level, null);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'mailto:a@example.com', 'just words', '', null, 4]) assert.equal(linkOf(bad), null, String(bad));
  assert.equal(linkOf('example.com:8080/x'), 'https://example.com:8080/x'); assert.equal(linkOf('http://example.com'), 'http://example.com/');
  assert.equal([...String(clean({ title: 'ض'.repeat(900) }).title)].length, 500);
  assert.equal(new Set(kinds.map(kind => kind.kind)).size, kinds.length); assert.equal(kindOf('nothing'), null);
});

test('what waits to be sent is sent as few acts, and comes to the same', () => {
  const state = start(); const list = /** @type {Act[]} */ ([...acts.add(state, { id: 'n', parent: 'root' }), ...acts.write('n', { title: 'a' }), ...acts.write('n', { title: 'ab', note: 'x' }), { op: 'patch', id: 'root', set: { data: { title: 'T' } } }, { op: 'patch', id: 'root', set: { x: null } }]);
  const few = squeeze(list); assert.equal(few.length, 3); assert.deepEqual(play(state, few).things, play(state, list).things);
  assert.deepEqual(branchOf(branches(play(state, list)), 'root'), ['root', 'n']);
});

test('undo of one stretch of writing leaves what another person did to the node in the middle of it', () => {
  const start0 = grown({ a: {} }); const write = (/** @type {State} */ state, /** @type {Record<string,any>} */ data) => play(state, acts.write('a', data));
  const one = write(start0, { title: 'first' }); const theirs = play(write(one, { color: 'red' }), [{ op: 'patch', id: 'a', set: { x: 9, y: 9 } }]); const two = write(theirs, { title: 'first words' });
  const deed = joined(deedOf(start0, one, acts.write('a', { title: '' })), deedOf(theirs, two, acts.write('a', { title: '' })));
  const back = play(two, reverse(two, deed)).things.get('a'); assert.deepEqual([back?.data.title, back?.data.color, back?.x], ['a', 'red', 9]);
  // Words the other wrote in between are what comes back, not the ones from before them.
  const other = write(one, { title: 'theirs' }); const over = write(other, { title: 'mine again' });
  const last = joined(deedOf(start0, one, acts.write('a', { title: '' })), deedOf(other, over, acts.write('a', { title: '' })));
  assert.equal(play(over, reverse(over, last)).things.get('a')?.data.title, 'theirs');
  // A node made in the stretch, which another person coloured since, stays.
  const made = acts.add(start0, { id: 'n', parent: 'root' }); const put = play(start0, made); const coloured = play(put, acts.write('n', { color: 'red' })); const named0 = play(coloured, acts.write('n', { title: 'mine' }));
  assert.ok(play(named0, reverse(named0, joined(deedOf(start0, put, made), deedOf(coloured, named0, acts.write('n', { title: '' }))))).things.has('n'));
});
