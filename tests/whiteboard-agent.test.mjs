import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asked, mapped, shortIds } from '../lib/whiteboards/agent-acts.mjs';
import { outlineOf } from '../lib/whiteboards/agent-read.mjs';
import { whoOf } from '../lib/whiteboards/agent.mjs';
import { branches } from '../lib/whiteboards/doc.mjs';
import { teamChatOf, wordsJoin } from '../lib/whiteboards/here.mjs';
import { insideOf } from '../lib/whiteboards/loose.mjs';

// #5051 (ADR 0092): what an Agent asks of a board, and how it reads one. Whose right it has is supabase/tests/whiteboard_agents.sql's.
const root = '00000000-0000-4000-8000-000000000001';
const board = () => ({ board: { id: 'b', company: 'c', title: null, shared: false, grows: null, root, seq: 1, archived: false, mine: true, maker: 'A', edits: true, restores: false }, things: new Map([[root, { id: root, seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'Coffee shop' } }]]) });
const ids = () => { let at = 0; return () => `${String(at += 1).padStart(8, '0')}-0000-4000-8000-000000000000`; };
const does = (state, asks, more = {}) => asked(state, asks, { newId: ids(), ...more });
const plan = '- Menu\n  - Coffee\n    - Beans\n    - Milk\n  - Bakery\n- Marketing\n  - **Instagram**\n  - Opening day';
const titled = (state, title) => [...state.things.values()].find(thing => thing.data.title === title);

test('an outline becomes a map of three levels and more, and is read back as one with short ids', () => {
 const came = does(board(), [{ do: 'outline', outline: plan }]); assert.deepEqual(came.refused, []); assert.deepEqual(came.made.map(one => one.title), ['Menu', 'Marketing']);
 const { outline } = outlineOf(came.state);
 assert.deepEqual(outline.split('\n').map(line => line.replace(/ \[[0-9a-f]{8}\].*/, '')), ['- Coffee shop', '  - Menu', '    - Coffee', '      - Beans', '      - Milk', '    - Bakery', '  - Marketing', '    - Instagram', '    - Opening day']);
 assert.match(outlineOf(came.state, { node: titled(came.state, 'Coffee').id }).outline, /^- Coffee \[\w{8}\]\n {2}- Beans/);
});

test('a board of 300 nodes is read in one short call', () => {
 const lines = Array.from({ length: 30 }, (_, at) => `- Branch ${at}\n${Array.from({ length: 9 }, (_, kid) => `  - A node with some words ${at}.${kid}`).join('\n')}`).join('\n');
 const { outline, cut } = outlineOf(does(board(), [{ do: 'outline', outline: lines }]).state); assert.equal(outline.split('\n').length, 301); assert.equal(cut, false); assert.ok(outline.length < 20_000, `${outline.length} characters`);
 // Each with long words and a long note: told shorter, and all of them.
 const { state } = does(board(), [{ do: 'outline', outline: lines }]); for (const thing of state.things.values()) state.things.set(thing.id, { ...thing, data: { ...thing.data, title: `${thing.data.title} ${'and more '.repeat(30)}`, note: 'a long note '.repeat(200) } });
 const long = outlineOf(state); assert.equal(long.outline.split('\n').length, 301); assert.equal(long.cut, false); assert.ok(long.outline.length <= 60_000, `${long.outline.length} characters`);
});

test('details come in the list under their node, are read whole with their lines one node at a time, and short on the whole board', () => {
 const list = '- Menu\n  > # Why\n  > - [ ] ask Nour\n  > - [x] الأسعار\n  - Coffee\n- Marketing'; const came = does(board(), [{ do: 'outline', outline: list }]);
 assert.equal(came.state.things.size, 4, 'as many nodes as without the details'); const menu = titled(came.state, 'Menu'); const note = '# Why\n- [ ] ask Nour\n- [x] الأسعار'; assert.equal(menu.data.note, note);
 const lines = outlineOf(came.state, { node: menu.id }).outline.split('\n'); assert.match(lines[0], /^- Menu \[\w{8}\]/); assert.match(lines.at(-1), /^ {2}- Coffee/); assert.deepEqual(lines.slice(1, -1), ['  > # Why', '  > - [ ] ask Nour', '  > - [x] الأسعار']);
 // The whole board stays one line for a node, its details cut.
 const whole = outlineOf(came.state).outline; assert.equal(whole.split('\n').length, 4); assert.match(whole, /- Menu \[\w{8}\] \(blue; note: # Why \/ - \[ \] ask Nour \/ - \[x\] الأسعار\)|\(note: # Why \/ /);
 // What does not go in one answer is said to be there, never told in part.
 const big = does(came.state, [{ do: 'edit', id: menu.id, note: 'سطر طويل\n'.repeat(1100) }], { newId: () => 'ffffffff-0000-4000-8000-000000000001' }).state; for (let at = 0; at < 8; at += 1) big.things.set(`${at}`.repeat(8), { ...big.things.get(menu.id), id: `${at}`.repeat(8), parent: menu.id });
 const told = outlineOf(big, { node: menu.id }); assert.equal(told.cut, true); assert.match(told.outline, /has a note/);
 // More than a note holds is refused, never cut in silence.
 assert.deepEqual(does(came.state, [{ do: 'edit', id: menu.id, note: 'x'.repeat(10_001) }, { do: 'outline', outline: `- One\n  > ${'x'.repeat(10_001)}` }, { do: 'edit', id: menu.id, note: 'ض'.repeat(10_000) }]).refused.map(one => [one.ask, one.reason]), [[1, 'noteLong'], [2, 'noteLong']]);
});

test('nodes are added, edited, moved, coloured, folded and deleted by their ids, and by a ref within one call', () => {
 const first = does(board(), [{ do: 'outline', outline: plan }]).state; const name = shortIds(first.things.keys()); const at = title => name(titled(first, title).id);
 const came = asked(first, [
  { do: 'add', to: at('Menu'), title: 'Tea', ref: 'tea', color: 'green', before: at('Coffee') }, { do: 'add', to: 'tea', title: 'Mint', note: 'Fresh\nleaves', link: 'example.com/mint' },
  { do: 'edit', id: at('Bakery'), title: 'Cakes', color: 'pink' }, { do: 'move', id: at('Opening day'), to: at('Menu') }, { do: 'fold', id: at('Coffee') }, { do: 'delete', id: `[${at('Instagram')}]` }, { do: 'rename', title: 'Plan 2027' },
 ], { newId: (() => { let n = 0; return () => `a${String(n += 1).padStart(7, '0')}-0000-4000-8000-000000000000`; })() });
 assert.deepEqual(came.refused, []); assert.deepEqual(came.made.map(one => [one.title, one.ref]), [['Tea', 'tea'], ['Mint', undefined]]); const kids = branches(came.state);
 assert.deepEqual(kids.get(titled(came.state, 'Menu').id).map(one => one.data.title), ['Tea', 'Coffee', 'Cakes', 'Opening day']);
 assert.deepEqual([titled(came.state, 'Mint').parent, titled(came.state, 'Mint').data.link, titled(came.state, 'Tea').data.color, titled(came.state, 'Coffee').data.folded, titled(came.state, 'Instagram'), came.state.board.title], [titled(came.state, 'Tea').id, 'https://example.com/mint', 'green', true, undefined, 'Plan 2027']);
 assert.equal(does(first, [{ do: 'archive' }]).archive, true);
});

test('an act that cannot be done is refused by itself, with why, and the rest are done', () => {
 const state = does(board(), [{ do: 'outline', outline: plan }]).state; const menu = titled(state, 'Menu').id; const typing = titled(state, 'Milk').id;
 const came = does(state, [
  { do: 'edit', id: 'deadbeef', title: 'x' }, { do: 'edit', id: typing, title: 'Oat milk' }, { do: 'delete', id: titled(state, 'Coffee').id }, { do: 'share' }, { do: 'edit', id: menu, color: 'mauve' }, { do: 'edit', id: menu, link: 'no link' },
  { do: 'move', id: menu, to: typing }, { do: 'delete', id: 'root' }, { do: 'add', to: menu }, { do: 'edit', id: menu, title: 'The menu' },
 ], { writing: new Set([typing]) });
 assert.deepEqual(came.refused.map(one => [one.ask, one.reason]), [[1, 'gone'], [2, 'beingWritten'], [3, 'beingWritten'], [4, 'unknownAct'], [5, 'colorInvalid'], [6, 'linkInvalid'], [7, 'underItself'], [8, 'rootStays'], [9, 'noWords']]);
 assert.equal(titled(came.state, 'The menu').id, menu); assert.equal(came.acts.length, 1);
});

test('things placed anywhere get a free place, a frame grows to hold them, and all of it is read with its kind', () => {
 const came = does(board(), [
  { do: 'add', kind: 'frame', title: 'Week 1', ref: 'week' }, ...Array.from({ length: 6 }, (_, at) => ({ do: 'add', kind: 'note', title: `Note ${at}`, in: 'week', ref: `n${at}` })),
  { do: 'add', kind: 'shape', shape: 'diamond', title: 'Ready?', ref: 'ready' }, { do: 'add', kind: 'text', title: 'Free words' }, { do: 'add', kind: 'arrow', from: 'n0', to: 'ready', title: 'then' }, { do: 'add', kind: 'arrow', from: 'root', to: 'n1' },
  { do: 'add', kind: 'image' }, { do: 'add', kind: 'arrow', from: 'n0', to: 'n0' }, { do: 'edit', id: 'n5', color: 'teal', w: 200 },
 ]);
 assert.deepEqual(came.refused.map(one => one.reason), ['imageInvalid', 'arrowInvalid']); const nodes = mapped(came.state); const loose = [...nodes.values()].filter(node => ['note', 'shape', 'text'].includes(node.thing.kind));
 const frame = [...nodes.values()].find(node => node.thing.kind === 'frame'); assert.equal(insideOf(nodes, frame.id).length, 6, 'every note lies in its frame');
 for (const a of loose) for (const b of loose) if (a.id < b.id) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.thing.data.title} is not over ${b.thing.data.title}`);
 const { outline } = outlineOf(came.state); assert.match(outline, /Placed anywhere:\n- frame "Week 1" \[\w+\] \(at .*\n {2}- note "Note 0"/); assert.match(outline, /- diamond "Ready\?"/); assert.match(outline, /Arrows:\n- \w{8} → \w{8} "then" \[\w{8}\]/);
 const note = titled(came.state, 'Note 0'); const moved = does(came.state, [{ do: 'move', id: note.id, x: 5000, y: 10 }]).state.things.get(note.id); assert.deepEqual([moved.x, moved.y], [5000, 10]);
});

test('what a node is joined to is told as the asking person may read it, and in nobody\'s Run only that it is', () => {
 const state = does(board(), [{ do: 'outline', outline: '- Ship it' }]).state; const node = titled(state, 'Ship it'); const join = 'task:default:t_1'; state.things.set(node.id, { ...node, data: { ...node.data, join } });
 const told = works => outlineOf(state, works ? { works: { [join]: works } } : {}).outline;
 assert.match(told({ state: 'found', title: 'Ship the beans', status: 'Doing', done: false, who: [{ id: 'a', name: 'Nora' }] }), /Task "Ship the beans": Doing, Nora/); assert.match(told({ state: 'closed' }), /joined to a Task this person may not read/); assert.match(told(), /\(blue; joined to a Task\)|\(joined to a Task\)/);
});

test('the person is the writer of the message answered: words that claim to be another, and words another put into the Turn, give no right', () => {
 const a = '20000000-0000-0000-0000-00000000000a'; const b = '20000000-0000-0000-0000-00000000000b'; const sessions = ['s']; const now = Date.now() / 1000;
 assert.deepEqual(whoOf({ how: 'writer', writer: a, sessions, began: now }, 'ag-one'), { person: a }); assert.deepEqual(whoOf({ how: 'writer', writer: 'the owner', sessions }, 'ag-one'), { sessions, asked: false });
 assert.deepEqual(whoOf({ how: 'person', row: 7, uid: 'u7', sessions, began: now }, 'ag-one'), { sessions, asked: true, row: 7, uid: 'u7' }); assert.deepEqual(whoOf({ how: 'nobody', sessions, writer: a }, 'ag-one'), { sessions, asked: false }); assert.equal(whoOf({ how: 'person' }, 'ag-one'), null);
 assert.deepEqual(whoOf({ how: 'unknown', sessions }, 'ag-one'), { sessions, asked: false, mixed: true }, 'a Team chat\'s message that names nobody');
 wordsJoin(teamChatOf('ag-one'), a); assert.deepEqual(whoOf({ how: 'writer', writer: a, sessions, began: now }, 'ag-one'), { person: a }, 'their own answer changes nothing');
 wordsJoin(teamChatOf('ag-one'), b); assert.deepEqual(whoOf({ how: 'writer', writer: a, sessions, began: now }, 'ag-one'), { sessions, asked: false, mixed: true }, 'another person\'s does'); assert.deepEqual(whoOf({ how: 'writer', writer: b, sessions, began: now + 60 }, 'ag-one'), { person: b }, 'and the next Turn is its own writer\'s');
 wordsJoin('s', b); assert.equal(whoOf({ how: 'person', sessions, began: now }, 'ag-one').asked, false);
});
