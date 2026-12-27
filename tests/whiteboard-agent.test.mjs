import { test } from 'node:test';
import assert from 'node:assert/strict';
import { given, seenIn } from '../lib/whiteboards/seen.mjs';
import { asked, mapped, shortIds } from '../lib/whiteboards/agent-acts.mjs';
import { askedOf, firstOf, hasLevels, newOf, outlineOf } from '../lib/whiteboards/agent-read.mjs';
import { whoOf } from '../lib/whiteboards/agent.mjs';
import { branches } from '../lib/whiteboards/doc.mjs';
import { teamChatOf, wordsJoin } from '../lib/whiteboards/here.mjs';
import { insideOf } from '../lib/whiteboards/loose.mjs';

// #5051 (ADR 0092): what an Agent asks of a board, and how it reads one. Whose right it has is supabase/tests/whiteboard_agents.sql's.
const root = '00000000-0000-4000-8000-000000000001';
const board = () => ({ board: { id: 'b', company: 'c', title: null, shared: false, grows: null, root, seq: 1, archived: false, mine: true, maker: 'A', edits: true, restores: false }, things: new Map([[root, { id: root, seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'Coffee shop' } }]]), gone: new Map() });
const ids = () => { let at = 0; return () => `${String(at += 1).padStart(8, '0')}-0000-4000-8000-000000000000`; };
const does = (state, asks, more = {}) => asked(state, asks, { newId: ids(), ...more });
const plan = '- Menu\n  - Coffee\n    - Beans\n    - Milk\n  - Bakery\n- Marketing\n  - **Instagram**\n  - Opening day';
const titled = (state, title) => [...state.things.values()].find(thing => thing.data.title === title);

test('an outline becomes a map of three levels and more, and is read back as one with short ids', () => {
 const came = does(board(), [{ do: 'outline', outline: plan }]); assert.deepEqual(came.refused, []); assert.deepEqual(came.made.map(one => one.title), ['Menu', 'Marketing']);
 const { outline } = outlineOf(came.state);
 assert.deepEqual(outline.split('\n').map(line => line.replace(/ \[[0-9a-f]{8}\].*/, '')), ['- Coffee shop', '  - Menu', '    - Coffee', '      - Beans', '      - Milk', '    - Bakery', '  - Marketing', '    - Instagram', '    - Opening day']);
 assert.match(askedOf(came.state, { ids: [titled(came.state, 'Coffee').id] }).outline, /^Under Coffee shop › Menu \[\w{8}\]:\n- Coffee \[\w{8}\] \(no Task, key: [\da-f-]{36}\)\n {2}- Beans/);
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
 const lines = askedOf(came.state, { ids: [menu.id] }).outline.split('\n').slice(1); assert.match(lines[0], /^- Menu \[\w{8}\]/); assert.match(lines.at(-1), /^ {2}- Coffee/); assert.deepEqual(lines.slice(1, -1), ['  > # Why', '  > - [ ] ask Nour', '  > - [x] الأسعار']);
 // The whole board stays one line for a node, its details cut.
 const whole = outlineOf(came.state).outline; assert.equal(whole.split('\n').length, 4); assert.match(whole, /- Menu \[\w{8}\] \(blue; note: # Why \/ - \[ \] ask Nour \/ - \[x\] الأسعار\)|\(note: # Why \/ /);
 // What does not go in one answer is said to be there, never told in part.
 const big = does(came.state, [{ do: 'edit', id: menu.id, note: 'سطر طويل\n'.repeat(1100) }], { newId: () => 'ffffffff-0000-4000-8000-000000000001' }).state; for (let at = 0; at < 8; at += 1) big.things.set(`${at}`.repeat(8), { ...big.things.get(menu.id), id: `${at}`.repeat(8), parent: menu.id });
 const told = askedOf(big, { ids: [menu.id] }); assert.equal(told.cut, true); assert.match(told.outline, /has a note/); assert.match(told.outline, /No room for all of \d of them, told by title alone: read them by id\.$/);
 for (const { id } of [...big.things.values()].filter(thing => thing.parent === menu.id)) assert.ok(told.outline.includes(`[${id.slice(0, 8)}]`)); assert.equal(told.outline.split('> سطر طويل').length - 1, 1100 * [...told.given.values()].filter(words => words.note).length, 'and it is known which were told whole');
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

test('an outline says in one short phrase which Decisions have something back, and one branch gives each result whole up to its size, as lines that are no details (#5243)', () => {
 const list = '- [Decision] Private first\n  > ## Why\n  > They pay on time.\n  - [Work] Call ten\n  - [Work] Visit two\n  - [Work] Salaries\n  - [Decision] By phone\n    - [Work] Ask Nour\n- [Strategy] Ads'; const made = does(board(), [{ do: 'outline', outline: list }]).state; const joined = { 'Call ten': 't_1', 'Visit two': 't_2', Salaries: 't_3', 'Ask Nour': 't_4' };
 for (const [title, id] of Object.entries(joined)) { const node = titled(made, title); made.things.set(node.id, { ...node, data: { ...node.data, join: `task:default:${id}` } }); }
 const mark = { id: 3, how: 'agreed', by: 'p', at: '2026-12-20T10:00:00Z', look: '2999-01-01', level: 'decision' }; for (const title of ['Private first', 'By phone']) { const node = titled(made, title); made.things.set(node.id, { ...node, marks: [{ ...mark, title, note: node.data.note ?? '' }] }); }
 const at = Date.parse('2026-12-21T09:00:00Z'); const found = (title, more) => ({ state: 'found', title, status: 'Done', done: true, who: [{ id: 'a', name: 'Mona', agent: true }], at, ...more }); const words = 'Nine of ten pay late.\n> not a detail\n- [Goal] not a node'; const big = 'س'.repeat(4000);
 const works = (over = {}) => ({ 'task:default:t_1': found('Call ten schools', { came: { words } }), 'task:default:t_2': found('Visit two schools', { came: { words: big, more: true } }), 'task:default:t_3': { state: 'closed', done: true, at }, 'task:default:t_4': { state: 'found', title: 'Ask', status: 'Blocked', done: false, failed: true, who: [] }, ...over });
 const none = works({ 'task:default:t_1': { state: 'found', title: 'Call ten schools', status: 'Done', done: false, who: [] }, 'task:default:t_2': { state: 'found', title: 'Visit two schools', status: 'Done', done: false, who: [] }, 'task:default:t_3': { state: 'closed' } });
 for (const read of [outlineOf, firstOf]) {
  const { outline } = read(made, { works: works() }); const line = outline.split('\n').find(one => one.includes('- Private first')); assert.match(line, /to look at again on 2999-01-01, needs a look: 3 Tasks came back since/); assert.doesNotMatch(outline, /pay late|سسس/); assert.doesNotMatch(outline.split('\n').find(one => one.includes('- By phone')), /came back|needs a look/);
  // One short phrase more for the one Decision that has something back; what else is new is that its work is complete.
  assert.equal(line.length - read(made, { works: none }).outline.split('\n').find(one => one.includes('- Private first')).length, ', needs a look: 3 Tasks came back since'.length);
 }
 const { outline, given } = askedOf(made, { ids: [titled(made, 'Private first').id], works: works() }); const lines = outline.split('\n'); const from = lines.findIndex(line => line.includes('- Call ten'));
 assert.deepEqual(lines.slice(from + 1, from + 5), ['    | What came back on 2026-12-21:', '    | Nine of ten pay late.', '    | > not a detail', '    | - [Goal] not a node']); assert.ok(lines.includes(`    | ${big}`)); assert.ok(lines.includes('    | (Cut here: the rest is in the Task.)')); assert.ok(lines.includes('    | Something came back on 2026-12-21 that this person may not read.')); assert.match(outline, /Task "Ask": Failed/); assert.equal(given.get(titled(made, 'Call ten').id).note, '');
 // What was looked for by words or a state is told without the results, and a state finds what work came back to.
 const looked = askedOf(made, { stands: 'look', works: works() }).outline; assert.match(looked, /- Private first/); assert.doesNotMatch(looked, /- By phone|pay late/);
 // Work that could not be read says so once, and nothing is told as come back.
 const lost = outlineOf(made, { works: Object.fromEntries(Object.keys(works()).map(join => [join, { state: 'unread' }])) }).outline; assert.equal(lost.split('Some of the work under the Decisions could not be read now').length, 2); assert.match(newOf(made, { since: -1, works: Object.fromEntries(Object.keys(works()).map(join => [join, { state: 'unread' }])) }).outline, /could not be read now/); assert.doesNotMatch(lost, /Tasks? came back|needs a look/);
});

test('results that do not go in one answer are left out before any node\'s details, and are said to be', () => {
 const list = `- [Decision] Big\n${Array.from({ length: 30 }, (_, at) => `  - Task ${at}\n    > Its details ${at}`).join('\n')}`; const { state } = does(board(), [{ do: 'outline', outline: list }]); const works = {};
 for (const thing of [...state.things.values()].filter(one => String(one.data.title).startsWith('Task '))) { const join = `task:default:t_${thing.id.slice(0, 8)}`; state.things.set(thing.id, { ...thing, data: { ...thing.data, join } }); works[join] = { state: 'found', title: thing.data.title, status: 'Done', done: true, who: [], at: 1e12, came: { words: 'w'.repeat(4000) } }; }
 const { outline, cut } = askedOf(state, { ids: [titled(state, 'Big').id], works }); assert.equal(cut, true); assert.ok(outline.length <= 61_000, `${outline.length}`); for (let at = 0; at < 30; at += 1) assert.ok(outline.includes(`> Its details ${at}`), `${at}`); assert.match(outline, /No room for what came back from \d+ of them: read those by id\.$/);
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

/** A board drawn from a list, with whatever else is set on its nodes by their titles. */
const drawn = (list, set = {}) => { const { state, refused } = does(board(), [{ do: 'outline', outline: list }]); assert.deepEqual(refused, []); for (const [title, data] of Object.entries(set)) { const thing = titled(state, title); state.things.set(thing.id, { ...thing, data: { ...thing.data, ...data } }); } return state; };
/** The nodes an outline tells and the ones it counts. */
const summed = outline => { const told = outline.split('\n').filter(line => /^\s*- /.test(line)).length; const counted = [...outline.matchAll(/^\s*\+ (?:(\d+) Work(?:, \d+ complete)?)?(?:; )?(?:(\d+) others?)?$/gm)].reduce((sum, [, work = 0, others = 0]) => sum + Number(work) + Number(others), 0); return { told, counted, all: told + counted }; };
const inMap = state => [...state.things.values()].filter(thing => thing.kind === 'topic').length;

test('the first read tells every Goal, Strategy and Decision, and counts every other node under the one it is under, hidden branches and orphans too', () => {
 const state = drawn('- [Goal] Grow\n  > A thousand by June.\n  - [Strategy] Schools\n    > Schools pay for a year.\n    - Ideas\n      - [Decision] One price\n        > ## Why\n        > Simple\n        - [Work] Price page\n        - [Work] The offer\n          - Draft\n    - [Work] List fifty\n- [Decision] Under no Strategy\n- [Work] Under nothing\n- Loose thought\n  - One\n  - Two', { 'One price': { folded: true }, 'The offer': { join: 'task:default:t_1' } });
 const lost = titled(state, 'Two'); state.things.set(lost.id, { ...lost, parent: 'gone' });
 const said = firstOf(state, { works: { 'task:default:t_1': { state: 'found', title: 'x', status: 'Done', done: true, who: [] } } }); assert.equal(hasLevels(state), true);
 assert.deepEqual(said.outline.split('\n').slice(1).map(line => line.replace(/ \[\w{8}\]/, '')), ['- Coffee shop', '  + 1 Work; 3 others', '  - Grow (Goal; proposed; summary: A thousand by June.)', '    - Schools (Strategy; proposed; summary: Schools pay for a year.)', '      + 1 Work; 1 other', '      - One price (Decision; proposed, 1 Task came back; has a note)', '        + 2 Work, 1 complete; 1 other', '  - Under no Strategy (Decision; proposed)']);
 assert.match(said.outline.split('\n')[0], /Read on with id, find or level.*all gives every node/); assert.deepEqual(summed(said.outline), { told: 5, counted: 9, all: inMap(state) });
 // What is placed anywhere and the arrows are counted; and more than fits is counted too.
 const more = does(state, [{ do: 'add', kind: 'note', title: 'a', ref: 'a' }, { do: 'add', kind: 'note', title: 'b', ref: 'b' }, { do: 'add', kind: 'frame' }, { do: 'add', kind: 'arrow', from: 'a', to: 'b' }], { newId: (() => { let at = 0; return () => `e${String(at += 1).padStart(7, '0')}-0000-4000-8000-000000000000`; })() }).state; assert.match(firstOf(more).outline, /\nPlaced anywhere: 2 notes, 1 frame; 1 arrow$/);
 const huge = drawn(Array.from({ length: 495 }, (_, at) => `- [Decision] ${at} ${'words '.repeat(30)}`).join('\n')); for (let at = 0; at < 1400; at += 1) { const id = `d${String(at).padStart(7, '0')}-0000-4000-8000-000000000000`; huge.things.set(id, { ...titled(huge, titled(huge, 'x')?.data.title ?? [...huge.things.values()].at(-1).data.title), id, data: { title: `${at} ${'words '.repeat(30)}`, level: 'decision' } }); }
 const { outline, cut } = firstOf(huge); assert.equal(cut, true); const left = Number(/No room for (\d+) more of them/.exec(outline)[1]); assert.equal(summed(outline).told + left, inMap(huge)); assert.ok(outline.length < 60_500);
});

test('the first read of a board of 113 nodes with levels is at most a third of the whole, in Arabic and in English', testing => {
 const words = { en: ['Sell to private schools before the public ones', 'Private schools decide in a week and pay for the whole year, so we start with them.', 'They pay for the whole year, and the numbers of last term say so. '], ar: ['نبيع للمدارس الخاصة قبل المدارس الحكومية', 'المدارس الخاصة بتقرر في أسبوع وبتدفع عن السنة كلها، فهنبدأ بيها.', 'بيدفعوا عن السنة كلها، وأرقام الترم اللي فات بتقول كده. '] };
 for (const [language, [title, summary, why]] of Object.entries(words)) {
  let at = 0; const node = (depth, level) => { const lead = '  '.repeat(depth); return [`${lead}- ${level}${title} ${at += 1}`, `${lead}  > ${summary}`, `${lead}  >`, `${lead}  > ## ${language === 'ar' ? 'ليه' : 'Why'}`, `${lead}  > ${why.repeat(4)}`]; };
  const lines = node(0, '[Goal] '); let decisions = 0; for (let strategy = 0; strategy < 6; strategy += 1) { lines.push(...node(1, '[Strategy] ')); for (let one = 0; one < (strategy ? 4 : 5); one += 1) { decisions += 1; lines.push(...node(2, '[Decision] '), ...node(3, '[Work] '), ...node(3, '[Work] ')); if (decisions <= 15) lines.push(...node(3, '')); if (decisions <= 15) lines.push(...node(3, '[Work] ')); } }
  const state = drawn(lines.join('\n')); assert.deepEqual([inMap(state), decisions], [113, 25]); const first = firstOf(state).outline; const all = outlineOf(state).outline; testing.diagnostic(`${language}: ${first.length} of ${all.length} characters, ${(first.length / all.length).toFixed(3)}`);
  assert.equal(summed(first).all, 113); assert.ok(first.length * 3 <= all.length, `${language}: ${first.length} of ${all.length}`);
 }
});

test('words are found in titles, details and links whatever the form of their letters, each node whole and under its titles, and nothing found says so', () => {
 const state = drawn('- [Strategy] المدارس\n  - [Decision] الإعلانات في رمضان\n    > اتفقنا على أُسبوع واحد.\n    > - [ ] اسأل نور\n    - [Work] صور\n- Prices\n  > We ask for 49 a month.\n  - [Page](https://example.com/Offer)');
 const found = (find, more = {}) => askedOf(state, { find, ...more }).outline; const ads = /^Under Coffee shop › المدارس \[\w{8}\]:\n- الإعلانات في رمضان \[\w{8}\] \(Decision; proposed; 1 node under it\)\n {2}> اتفقنا على أُسبوع واحد\.\n {2}> - \[ \] اسأل نور$/;
 for (const words of ['الإعلانات', 'الاعلانات', 'الأعلانات', 'الآعلانات', 'اعلانات', 'أسبوع', 'اسبوع', 'إسبوع', 'اِسْأَل نور', 'رمضان واحد']) assert.match(found(words), ads, words);
 for (const words of ['PRICES', 'prices', 'A Month', 'month 49']) assert.match(found(words), /^Under Coffee shop:\n- Prices \[\w{8}\] \(1 node under it\)\n {2}> We ask/, words); assert.match(found('offer'), /- Page \[\w{8}\] \(link https:\/\/example\.com\/Offer\)$/);
 assert.equal(found('salaries'), 'Nothing found.'); assert.equal(askedOf(state, { find: 'صور', level: 'decision' }).outline, 'Nothing found.');
 // Two of these together: words of a level, and words or a level in one branch.
 assert.match(askedOf(state, { find: 'رمضان', level: 'decision' }).outline, ads); assert.match(askedOf(state, { level: 'work' }).outline, /^Under Coffee shop › المدارس \[\w{8}\] › الإعلانات في رمضان \[\w{8}\]:\n- صور \[\w{8}\] \(Work\)$/);
 assert.equal(askedOf(state, { ids: [titled(state, 'Prices').id], level: 'decision' }).outline, 'Nothing found.'); assert.match(askedOf(state, { ids: [titled(state, 'المدارس').id], find: 'نور' }).outline, ads);
 const sticky = does(state, [{ do: 'add', kind: 'note', title: 'Ask the bank' }]).state; assert.match(askedOf(sticky, { find: 'bank' }).outline, /^Placed anywhere:\n- note "Ask the bank" \[\w{8}\]/);
 // What does not fit is named, those with the words in their title are told whole first.
 const many = drawn(Array.from({ length: 30 }, (_, at) => `- Node ${at}\n  > ${at === 29 ? 'x' : 'price'} ${'long words '.repeat(200)}`).join('\n'), { 'Node 29': { title: 'The price' } }); const told = askedOf(many, { find: 'price' }); assert.equal(told.cut, true);
 assert.match(told.outline, /^Under Coffee shop:\n- The price \[\w{8}\]\n {2}> x long/); assert.equal(told.outline.split('\n').filter(line => line.startsWith('- ')).length, 30); assert.match(told.outline, /No room for all of \d+ of them/); assert.ok(told.outline.length < 21_000, `${told.outline.length}`);
});

test('several ids give their branches, and one that is gone is said by itself', () => {
 const state = drawn(plan); const id = title => titled(state, title).id; const { outline } = askedOf(state, { ids: [id('Coffee'), id('Bakery'), id('Opening day')], gone: ['deadbeef'] });
 assert.deepEqual(outline.split('\n').map(line => line.replace(/ \[[0-9a-f]{8}\]( \(.*\))?$/, '')), ['Under Coffee shop › Menu [00000001]:', '- Coffee', '  - Beans', '  - Milk', '- Bakery', 'Under Coffee shop › Marketing [00000006]:', '- Opening day', 'Not on the board, or more than one begins so:']);
 assert.equal(askedOf(state, { ids: [id('Menu'), id('Beans')] }).outline.split('- Beans').length, 2, 'one inside another is told once');
});

test('what is new since a version is what was made, changed or deleted after it, and nothing else', () => {
 const state = drawn(plan); for (const thing of state.things.values()) thing.seq = 3; Object.assign(titled(state, 'Milk'), { seq: 5, data: { title: 'Milk', note: 'Oat\n- [x] asked' } }); titled(state, 'Bakery').seq = 6; state.gone.set('abcdef12-0000-4000-8000-000000000000', 6);
 assert.deepEqual(newOf(state, { since: 4 }).outline.replaceAll(/ \[0000\d{4}\]/g, '').split('\n'), ['New or changed since version 4:', 'Under Coffee shop › Menu › Coffee:', '- Milk', '  > Oat', '  > - [x] asked', 'Under Coffee shop › Menu:', '- Bakery', 'Deleted: [abcdef12]']);
 // Where what was there then is known, a new one, a renamed one and one with other details are told apart, and what is deleted by its title.
 const titles = new Map([...state.things.values()].flatMap(({ id, data }) => data.title === 'Bakery' ? [] : [[id, data.title === 'Milk' ? 'Cream' : data.title]])).set('abcdef12-0000-4000-8000-000000000000', 'Tea'); const known = newOf(state, { since: 4, titles }).outline; assert.match(known, /- Milk \[\w+\] \(it was "Cream"\)/); assert.match(known, /- Bakery \[\w+\] \(new\)/); assert.match(known, /Deleted: Tea \[abcdef12\]/); titled(state, 'Coffee').seq = 6; assert.match(newOf(state, { since: 5, titles }).outline, /- Coffee \[\w+\] \(changed\)/);
 // Each is named, however many there are.
 const many = drawn(Array.from({ length: 1500 }, (_, at) => `- ${'Long words '.repeat(12)}${at}`).join('\n')); for (const thing of many.things.values()) thing.seq = 3; const all = newOf(many, { since: 2 }); assert.equal(all.cut, true); for (const id of many.things.keys()) assert.ok(all.outline.includes(`[${id.slice(0, 8)}]`)); assert.ok(all.outline.length < 100_000);
 state.gone.clear(); assert.equal(newOf(state, { since: 6 }).outline, 'Nothing on it is new or changed since version 6.');
});

test('words the Agent was not given whole, or that changed since, are not written over; everything else goes through', () => {
 const note = 'Why we do it.\n\n## Why\nIt is cheap.\n\n## Measure\n30 a month'; const state = drawn('- [Strategy] Schools\n- Marketing', { Schools: { note } }); const id = titled(state, 'Schools').id; const now = data => { const after = { ...state, things: new Map(state.things) }; after.things.set(id, { ...state.things.get(id), data: { ...state.things.get(id).data, ...data } }); return after; };
 const read = { things: new Map([[id, { title: 'Schools', note, link: '' }]]) }; const asks = (on, seen, ...acts) => asked(on, acts.map(act => ({ do: 'edit', id, ...act })), { newId: ids(), seen }); const theirs = note.replace('cheap', 'fast');
 const part = { part: 'ليه', text: 'It is ours.' };
 assert.deepEqual(asks(now({ note: theirs }), read, part).refused, [{ ask: 1, reason: 'changedSince', id, now: { note: theirs } }]); assert.deepEqual(asks(now({ note: theirs }), read, { note: 'x' }).refused[0].reason, 'changedSince');
 // Another part of the same details, a move, a fold and a colour of the person's stop nothing.
 const other = asks(now({ note: theirs }), read, { part: 'Measure', text: '40 a month' }); assert.deepEqual(other.refused, []); assert.equal(other.state.things.get(id).data.note, theirs.replace('30', '40')); assert.equal(other.seen.get(id).note, note.replace('30', '40'), 'and what it had not seen it still has not');
 const moved = now({ folded: true, color: 'pink' }); moved.things.set(id, { ...moved.things.get(id), parent: titled(state, 'Marketing').id, rank: 9 }); assert.deepEqual(asks(moved, read, part, { note: 'All of it' }).refused, []);
 // Words changed for others are held to the whole line they stand in: a person's 130 is no 30, and a "not" before them turns what it says.
 for (const [mine, line] of [['30', '130 a month'], ['30 a month', 'not 30 a month']]) { const { refused, acts } = asks(now({ note: note.replace('30 a month', line) }), read, { old: mine, new: '40' }); assert.deepEqual([refused[0]?.reason, acts], ['changedSince', []], line); }
 assert.deepEqual(asks(now({ note: theirs }), read, { old: '30', new: '40' }).refused, [], 'and a line of theirs elsewhere stops nothing');
 // A part taken away goes with its heading, so that is held to as well; words written under it leave the heading as it is.
 const source = note.replace('## Why', '## [Why](https://example.com/source)'); assert.deepEqual(asks(now({ note: source }), read, { part: 'Why', text: '' }).refused, [{ ask: 1, reason: 'changedSince', id, now: { note: source } }]); assert.deepEqual(asks(state, read, { part: 'Why', text: '' }).refused, []);
 assert.equal(asks(now({ note: source }), read, { part: 'Why', text: 'It is ours.' }).state.things.get(id).data.note, source.replace('It is cheap.', 'It is ours.'));
 // Details a person emptied are told as empty.
 assert.deepEqual(asks(now({ note: '' }), read, { note: 'x' }).refused[0].now, { note: '' });
 // Not read at all: refused with the words. A paragraph more and a part that is not there need no reading.
 const none = { things: new Map() }; assert.deepEqual(asks(state, none, { note: 'x' }, part, { old: '30 a month', new: '40 a month' }, { title: 'y' }).refused.map(one => [one.reason, Object.keys(one.now)]), [['notGiven', ['note']], ['notGiven', ['note']], ['notGiven', ['note']], ['notGiven', ['title']]]);
 const free = asks(state, none, { more: 'Asked Nour.' }, { part: 'Evidence', text: 'Her own words' }, { part: 'Evidence', text: 'Her words' }, { color: 'pink', level: 'decision' }, { title: 'Schools' }); assert.deepEqual(free.refused, [], 'its own part is its to write again'); assert.match(free.state.things.get(id).data.note, /## Evidence\nHer words/);
 // A title and a link are words too, and a node of its own making is known.
 assert.equal(asks(now({ title: 'Universities' }), read, { title: 'Clubs' }).refused[0].now.title, 'Universities'); assert.equal(asks(now({ link: 'https://a.example/' }), read, { link: 'b.example' }).refused[0].now.link, 'https://a.example/');
 assert.deepEqual(asked(state, [{ do: 'add', to: 'root', title: 'New', note: 'One ', ref: 'n' }, { do: 'edit', id: 'n', title: 'Newer', note: 'Two' }], { newId: () => 'ffffffff-0000-4000-8000-000000000001', seen: none }).refused, []);
 // The board's own name goes by the same rule.
 const board = { ...state, board: { ...state.board, title: 'Launch' } }; assert.deepEqual(asked(board, [{ do: 'rename', title: 'x' }], { newId: ids(), seen: none }).refused, [{ ask: 1, reason: 'notGiven', now: { title: 'Launch' } }]); assert.deepEqual(asked(board, [{ do: 'rename', title: 'x' }], { newId: ids(), seen: { things: new Map(), name: 'Launch' } }).refused, []);
 // The first letters of long details are not the whole of them, and short ones told in full are.
 const long = drawn('- A\n- B', { A: { note: 'words '.repeat(60).trim() }, B: { note: 'Short.' } }); const { given } = outlineOf(long); assert.deepEqual(['A', 'B'].map(title => given.get(titled(long, title).id).note), [undefined, 'Short.']);
});

test('a title counts as given whole only when all of it was shown, its lines told in one', () => {
 const lines = Array.from({ length: 30 }, (_, at) => `l${at % 10}`).join('\n'); const loose = Array.from({ length: 1500 }, (_, at) => `l${at % 10}`).join('\n'); assert.ok([...lines].length < 200 && [...loose].length < 5000);
 const state = drawn(Array.from({ length: 700 }, (_, at) => `- ${at} ${'words '.repeat(20)}\n  > ${'why '.repeat(30)}`).join('\n')); const one = [...state.things.values()].find(thing => thing.data.title?.startsWith('5 ')); state.things.set(one.id, { ...one, data: { ...one.data, title: lines } });
 const all = outlineOf(state); const shown = all.outline.split('\n').find(line => line.includes(`[${one.id.slice(0, 8)}`)); assert.match(shown, /l0 \/ l1.*…/, 'cut on the board'); assert.equal(all.given.get(one.id)?.title, undefined);
 const placed = does(drawn('- One'), [{ do: 'add', kind: 'note', title: 'a' }]).state; const note = [...placed.things.values()].find(thing => thing.kind === 'note'); placed.things.set(note.id, { ...note, data: { ...note.data, title: loose } });
 const read = askedOf(placed, { ids: [note.id] }); assert.match(read.outline, /…" \[/); assert.equal(read.given.get(note.id)?.title, undefined);
});

test('what a chat was given is forgotten a day after it was last used, also by the chat itself', testing => {
 testing.mock.timers.enable({ apis: ['Date'], now: 1_000_000 }); given('s', 'B', { things: [['n', { title: 'One' }]], upTo: 4 }); assert.equal(seenIn('s', 'b').upTo, 4);
 testing.mock.timers.setTime(1_000_000 + 25 * 60 * 60 * 1000); assert.deepEqual(seenIn('s', 'b'), { things: new Map() }); given('s', 'b', { things: [['m', { title: 'Two' }]] }); assert.deepEqual([...seenIn('s', 'b').things.keys()], ['m']);
});
