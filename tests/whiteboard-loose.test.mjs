import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanActs, safeActs } from '../lib/whiteboards/clean-acts.mjs';
import { opened, play } from '../lib/whiteboards/doc.mjs';
import { joinAt, joinCard, joinRead, joinTask } from '../lib/whiteboards/joins.mjs';
import { arrange } from '../lib/whiteboards/layout.mjs';
import * as loose from '../lib/whiteboards/loose.mjs';
import { changedSince, deedOf, reverse } from '../lib/whiteboards/undo.mjs';
import { readFileSync } from 'node:fs';
import { colors } from '../lib/whiteboards/colors.mjs';
import { readPart } from '../lib/design-parts.mjs';

// What is placed anywhere on a whiteboard (#5052), and which work a node is joined to (#5053), with no browser and no server.
const id = (/** @type {number} */ n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`; const root = id(1);
let next = 500; const newId = () => id(next += 1);
/** @param {any[]} items */
const board = items => opened(/** @type {any} */({ board: { id: id(999), company: id(998), title: null, shared: false, grows: 'right', root, seq: 1, archived: false, mine: true, maker: null, edits: true, restores: false }, items: [thing(1, 'topic', { title: 'Plan' }), ...items] }));
/** @param {number} n @param {string} kind @param {Record<string,any>} data @param {{x?:number|null,y?:number|null,parent?:string|null,rank?:number}} [at] */
const thing = (n, kind, data, { x = null, y = null, parent = null, rank = n } = {}) => ({ id: id(n), seq: 1, kind, parent, rank, x, y, data });
const node = (/** @type {number} */ n, title = `N${n}`, parent = root) => thing(n, 'topic', { title }, { parent });
const note = (/** @type {number} */ n, x = 0, y = 0, data = {}) => thing(n, 'note', { title: `Note ${n}`, color: 'pink', w: 100, h: 100, ...data }, { x, y });
const arrow = (/** @type {number} */ n, /** @type {number} */ from, /** @type {number} */ to) => thing(n, 'arrow', { from: id(from), to: id(to) });
const seen = (/** @type {ReturnType<typeof board>} */ state) => loose.placed(state, arrange(state, new Map()).nodes, new Map());
/** What a list of acts makes, and what takes it back. @param {ReturnType<typeof board>} state @param {any[]} acts */
const done = (state, acts) => { const safe = safeActs(acts, one => state.things.get(one)?.kind) ?? []; const after = play(state, safe); const deed = deedOf(state, after, safe); return { after, deed, back: play(after, reverse(after, deed)) }; };
const words = (/** @type {ReturnType<typeof board>} */ state) => [...state.things.values()].map(one => ({ ...one, seq: 0 })).sort((a, b) => a.id < b.id ? -1 : 1);

test('each kind keeps what it may hold and no more', () => {
  const kept = (/** @type {string} */ kind, /** @type {any} */ data, more = {}) => cleanActs([{ op: 'put', id: id(5), kind, x: 3, y: 4, parent: root, data, ...more }], () => undefined)?.[0];
  assert.deepEqual(kept('note', { title: 'One\nTwo\u0007', color: 'pink', w: 10.2, h: 1e9, onclick: 'x' }), { op: 'put', id: id(5), kind: 'note', parent: null, rank: 0, x: 3, y: 4, data: { title: 'One\nTwo', color: 'pink', w: 24, h: 20000 } });
  assert.deepEqual(/** @type {any} */ (kept('shape', { shape: 'star', color: 'gold' })).data, { shape: 'rectangle' });
  assert.deepEqual(/** @type {any} */ (kept('frame', { title: 'Week\n1' })).data, { title: 'Week 1' });
  assert.deepEqual(/** @type {any} */ (cleanActs([{ op: 'put', id: id(5), kind: 'text', data: { title: 'Free' } }], () => undefined)?.[0]).x, 0, 'a thing placed anywhere is somewhere');
  assert.deepEqual(/** @type {any} */ (kept('image', { image: '../../secret', title: 'A cup' })).data, { title: 'A cup' }, 'an image is named by its id alone');
  assert.deepEqual(kept('arrow', { from: id(2), to: id(3), title: 'then' }), { op: 'put', id: id(5), kind: 'arrow', parent: null, rank: 0, x: null, y: null, data: { from: id(2), to: id(3), title: 'then' } });
  assert.equal(kept('video', {}), undefined, 'a kind nobody has written is refused');
  assert.deepEqual(cleanActs([{ op: 'patch', id: id(5), set: { parent: root, x: 9, y: 9 } }], () => 'note'), [{ op: 'patch', id: id(5), set: { x: 9, y: 9 } }], 'a loose thing hangs under nothing');
});

test('words stay readable on every colour of the board: WCAG AA', () => {
  const { colors: values } = readPart(new URL('..', import.meta.url).pathname, 'whiteboard');
  const light = (/** @type {string} */ hex) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(one => one <= 0.03928 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4).reduce((sum, one, index) => sum + one * [0.2126, 0.7152, 0.0722][index], 0);
  const contrast = (/** @type {string} */ a, /** @type {string} */ b) => { const [one, two] = [light(a), light(b)].sort((x, y) => y - x); return (one + 0.05) / (two + 0.05); };
  for (const name of colors) assert.ok(contrast(values[`wb-${name}`], values['wb-ink']) >= 4.5, name);
  assert.match(readFileSync(new URL('../app/c/[slug]/work/whiteboards/canvas/loose.css', import.meta.url), 'utf8'), /\.gw \.wb-note-card \{[^}]*background: var\(--wb-c[^}]*color: var\(--wb-ink\)/);
});

test('a frame moves what is in it, a frame in it too, and its delete leaves them', () => {
  const state = board([thing(10, 'frame', { title: 'F', w: 400, h: 400 }, { x: 0, y: 0 }), thing(11, 'frame', { title: 'In', w: 200, h: 200 }, { x: 20, y: 20 }), note(12, 30, 30), note(13, 390, 390), arrow(14, 12, 13)]); const nodes = seen(state);
  assert.deepEqual(loose.insideOf(nodes, id(10)).sort(), [id(11), id(12)], 'by where its middle is, and the note at the corner is out');
  const { after, back } = done(state, loose.shifted(state, nodes, [id(10)], { x: 100, y: 50 }));
  assert.deepEqual([10, 11, 12, 13].map(n => [after.things.get(id(n))?.x, after.things.get(id(n))?.y]), [[100, 50], [120, 70], [130, 80], [390, 390]]);
  assert.deepEqual(words(back), words(state), 'one undo puts all of it back');
  const without = done(state, loose.removed(state, [id(10)])).after;
  assert.deepEqual([...without.things.keys()].sort(), [root, id(11), id(12), id(13), id(14)].sort());
});

test('an arrow follows both ends, comes to a folded branch\'s node, goes with either end and comes back with it', () => {
  const state = board([node(2), node(3, 'Deep', id(2)), note(10, 600, 0), thing(11, 'shape', { shape: 'circle', w: 100, h: 100 }, { x: 600, y: 300 }), arrow(20, 3, 10), arrow(21, 10, 11)]);
  const line = seen(state).get(id(21)); assert.deepEqual(line?.ends, { from: id(10), to: id(11) }); assert.ok(line && line.y > 100 && line.y < 300);
  // The circle is met on its outline, the note on its edge, each a little off.
  assert.match(loose.arrowOf(/** @type {any} */ (seen(state).get(id(10))), /** @type {any} */ (seen(state).get(id(11)))).d, /^M650\.0 105\.0L650\.0 295\.0M/);
  const folded = play(state, [{ op: 'patch', id: id(2), set: { data: { folded: true } } }]); assert.equal(seen(folded).get(id(20))?.ends?.from, id(2), 'an end that is hidden is the node that hides it');
  const { after, back } = done(state, loose.removed(state, [id(10)]));
  assert.deepEqual([...after.things.keys()].filter(one => [id(20), id(21)].includes(one)), []); assert.deepEqual(words(back), words(state));
  // Another person's arrow, whose end this one deletes with an act that does not name it, comes back too.
  const plain = done(state, [{ op: 'remove', ids: [id(10)] }]); assert.equal(plain.after.things.has(id(21)), false); assert.deepEqual(words(plain.back), words(state));
  assert.deepEqual(loose.join(state, { id: newId(), from: id(10), to: id(10) }), []); assert.deepEqual(loose.join(state, { id: newId(), from: id(10), to: id(21) }), [], 'an arrow joins two things, never an arrow');
});

test('a thing someone added stays while another person\'s arrow is joined to it', () => {
  const state = board([note(9)]); const { after, deed } = done(state, loose.put(state, { id: id(10), kind: 'note', at: { x: 50, y: 50 }, data: { title: 'Mine' } }));
  const joined = play(after, [{ op: 'put', id: id(20), kind: 'arrow', parent: null, rank: 0, x: null, y: null, data: { from: id(9), to: id(10) } }]);
  assert.deepEqual(reverse(joined, deed), []);
});

test('a note dropped on a node becomes its child with its words and colour, and one undo makes it a note again', () => {
  const state = board([node(2), note(10, 500, 500, { title: 'Free\ndelivery' })]); const { after, back } = done(state, loose.becomes(state, id(10), id(2))); const now = after.things.get(id(10));
  assert.deepEqual([now?.kind, now?.parent, now?.x, now?.data], ['topic', id(2), null, { title: 'Free delivery', color: 'pink' }]);
  assert.deepEqual(words(back), words(state));
  const long = done(state, loose.becomes(play(state, [{ op: 'patch', id: id(10), set: { data: { title: 'word '.repeat(80).trim() } } }]), id(10), id(2))).after.things.get(id(10)); assert.ok(long && long.data.title.length < 130 && long.data.note.length > 300, 'long words are its note, none lost');
  assert.deepEqual(loose.becomes(state, id(2), id(10)), []);
});

test('several things are put on one line, spaced evenly, and put over or under the others', () => {
  const state = board([note(10, 0, 0), note(11, 150, 40, { w: 50 }), note(12, 400, 90)]); const nodes = seen(state); const ids = [id(10), id(11), id(12)];
  const at = (/** @type {any[]} */ acts, /** @type {'x'|'y'} */ way) => { const after = done(state, acts).after; return ids.map(one => after.things.get(one)?.[way]); };
  assert.deepEqual(at(loose.aligned(state, nodes, ids, 'top'), 'y'), [0, 0, 0]); assert.deepEqual(at(loose.aligned(state, nodes, ids, 'right'), 'x'), [400, 450, 400]);
  assert.deepEqual(at(loose.aligned(state, nodes, ids, 'middle'), 'y'), [45, 45, 45]);
  assert.deepEqual(at(loose.spaced(state, nodes, ids, 'x'), 'x'), [0, 225, 400], 'the room between them is the same: 125');
  assert.deepEqual(loose.aligned(state, nodes, [id(10)], 'top'), []);
  const front = done(state, loose.raised(state, [id(10)], 'front')).after; assert.ok((front.things.get(id(10))?.rank ?? 0) > 12); const behind = done(state, loose.raised(state, [id(12), id(11)], 'back')).after;
  assert.ok((behind.things.get(id(11))?.rank ?? 0) < (behind.things.get(id(12))?.rank ?? 0) && (behind.things.get(id(12))?.rank ?? 0) < 0, 'in the order they had');
});

test('a copy holds a frame\'s contents, a branch and the arrows between, new each time, with no join to any work', () => {
  const state = board([thing(2, 'topic', { title: 'Ads', hue: 'blue', join: joinTask('default', 't_1') }, { parent: root }), node(3, 'Deep', id(2)), thing(10, 'frame', { w: 300, h: 300 }, { x: 0, y: 0 }), note(11, 50, 50), arrow(20, 11, 3), arrow(21, 11, 1)]);
  const clip = loose.copied(state, seen(state), [id(10), id(2)]); assert.ok(clip);
  assert.deepEqual(clip.things.map(one => one.id).sort(), [id(2), id(3), id(10), id(11), id(20)], 'an arrow with one end outside stays behind');
  assert.deepEqual(loose.clipRead(JSON.stringify(clip)), clip); assert.equal(loose.clipRead('{"whiteboard":1}'), null); assert.equal(loose.clipRead('- a list'), null);
  const { acts, made } = loose.putCopy(state, clip, { at: { x: 1000, y: 1000 }, under: root, newId }); const { after, back } = done(state, acts); const copies = made.map(one => /** @type {any} */ (after.things.get(one)));
  assert.equal(copies.length, 5); assert.ok(copies.every(one => !('join' in one.data))); assert.equal(copies.find(one => one.data.title === 'Ads').parent, root); assert.equal(copies.find(one => one.data.title === 'Deep').parent, copies.find(one => one.data.title === 'Ads').id);
  assert.deepEqual([copies.find(one => one.kind === 'frame').x, copies.find(one => one.kind === 'frame').y], [850, 850]); assert.deepEqual(copies.find(one => one.kind === 'arrow').data, { from: copies.find(one => one.kind === 'note').id, to: copies.find(one => one.data.title === 'Deep').id });
  assert.deepEqual(words(back), words(state)); assert.equal(loose.copied(state, seen(state), [root]), null, 'the central topic is each board\'s own');
});

test('nodes pasted at a point stand there by hand, clear of one another and of the things pasted with them, on the side they are on', () => {
  const state = board([node(2), node(3, 'Kid', id(2)), node(4), note(10, 0, 0)]); const placed = seen(state); const pins = /** @type {any} */ (placed.get(root)); const at = { x: -900, y: 40 };
  /** @param {string[]} ids */ const pasted = ids => { const clip = loose.copied(state, placed, ids); assert.ok(clip); const { acts, made } = loose.putCopy(state, clip, { at, under: root, newId, pins }); const { after } = done(state, acts); return made.map(one => /** @type {any} */ (after.things.get(one))); };
  const [alone] = pasted([id(4)]); assert.deepEqual([alone.x, alone.y, alone.parent, alone.data.side], [-900, 40, root, 'left']);
  const [first, kid, second] = pasted([id(2), id(4)]); assert.deepEqual([first.y, kid.x], [40, null]); assert.ok(second.y - first.y >= 40);
  const both = pasted([id(4), id(10)]); const top = both.find(one => one.kind === 'topic'); const by = both.find(one => one.kind === 'note'); assert.deepEqual([by.x, by.y], [-950, -10]); assert.ok(top.y - 20 > by.y + by.data.h);
});

test('lines become a note each, side by side and none over another', () => {
  const state = board([]); const { after } = done(state, loose.notes(state, ['a', 'b', 'c', 'd', 'e'], { x: 0, y: 0 }, newId)); const boxes = [...seen(after).values()].filter(one => one.thing.kind === 'note');
  assert.equal(boxes.length, 5); for (const a of boxes) for (const b of boxes) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
});

test('what another person changed since a turn is counted, and stays', () => {
  const state = board([]); const { after, deed } = done(state, [{ op: 'put', id: id(2), kind: 'topic', parent: root, rank: 1, x: null, y: null, data: { title: 'A' } }, { op: 'put', id: id(3), kind: 'topic', parent: root, rank: 2, x: null, y: null, data: { title: 'B' } }]);
  const since = play(after, [{ op: 'patch', id: id(2), set: { data: { title: 'A, by a person' } } }]); assert.equal(changedSince(since, deed), 1); assert.equal(changedSince(after, deed), 0);
  assert.deepEqual([...play(since, reverse(since, deed)).things.values()].map(one => one.data.title), ['Plan', 'A, by a person']);
});

test('the address of a Task or a Plan card is read as the work it opens, and nothing else is', () => {
  const here = { origin: 'https://gw.example', slug: 'acme' };
  assert.equal(joinAt('https://gw.example/c/acme/work/kanban?card=t_9f&board=launch', here), 'task:launch:t_9f'); assert.equal(joinAt(' /c/acme/work/kanban?card=t_9f ', here), 'task:default:t_9f');
  assert.equal(joinAt(`https://gw.example/c/acme/plan/c/${id(7).toUpperCase()}`, here), joinCard(id(7)));
  for (const other of ['https://else.example/c/acme/work/kanban?card=t_9f', 'https://gw.example/c/other/work/kanban?card=t_9f', 'https://gw.example/c/acme/work/kanban', 'words with a space', '', 'https://gw.example/c/acme/plan/b/x']) assert.equal(joinAt(other, here), null, other);
  assert.deepEqual(joinRead('task:launch:t_9f'), { kind: 'task', board: 'launch', id: 't_9f' }); assert.equal(joinRead('task:launch:../x'), null); assert.equal(joinRead(7), null);
});
