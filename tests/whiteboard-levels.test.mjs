import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copied, putCopy } from '../lib/whiteboards/loose.mjs';
import { arrange } from '../lib/whiteboards/layout.mjs';
import { asked, mapped } from '../lib/whiteboards/agent-acts.mjs';
import { taskKeyOf } from '../lib/whiteboards/task-key.mjs';
import { askedOf, outlineOf } from '../lib/whiteboards/agent-read.mjs';
import { branchTasks, firstTicks, mostTasks } from '../lib/whiteboards/branch-tasks.mjs';
import { branches } from '../lib/whiteboards/doc.mjs';
import { taskWords } from '../lib/whiteboards/task-words.mjs';
import { levelled, levels, missingOf, summaryOf, underPart } from '../lib/whiteboards/levels.mjs';

// #5239: what a node's level says, and what its details say of it: the summary its card shows and the parts still to be written.
// The parts as the ticket names them, in English and in Arabic.
const parts = {
 goal: [['Why', 'ليه'], ['The numbers', 'الأرقام'], ['What we will not do', 'مش هنعمل إيه']],
 strategy: [['Why', 'ليه'], ['What we will do', 'هنعمل إيه'], ['Evidence', 'الدليل'], ['Alternatives', 'البدايل'], ['Measure', 'المقياس']],
 decision: [['Why', 'ليه'], ['Evidence', 'الدليل'], ['Alternatives', 'البدايل'], ['What would change our mind', 'إمتى نغيّر رأينا']],
 work: [['What is asked', 'المطلوب'], ['Done when', 'يخلص لما']],
};
const missing = (level, note, title = 'Grow') => missingOf(level, note, title).map(one => one.heading);

test('every part of every level is found under its English and its Arabic name, at any size, with a colon or without', () => {
 assert.deepEqual(levels, ['goal', 'strategy', 'decision', 'work']);
 for (const [level, names] of Object.entries(parts)) {
  assert.deepEqual(missing(level, null), names.map(([english]) => english), `${level}, with no details`);
  assert.deepEqual(missing(level, null, 'نكبر في مصر'), names.map(([, arabic]) => arabic), `${level}, with an Arabic title`);
  names.forEach(([english, arabic], at) => {
   const others = names.filter((_, other) => other !== at).map(([one]) => one);
   for (const name of [english, arabic]) for (const line of [`# ${name}`, `## ${name}:`, `###### ${name} :`, `### **${name}**`, `## ${name.toUpperCase()} ##`]) assert.deepEqual(missing(level, `${line}\nsomething`), others, `${level}: ${line}`);
  });
 }
 assert.deepEqual(missing(null, null), [], 'a node with no level misses nothing');
});

test('a heading with nothing under it is missing, and so is one in code or only said in the words', () => {
 const left = note => missing('work', note);
 assert.deepEqual(left('## What is asked\n\n## Done when\nIt is live'), ['What is asked']);
 assert.deepEqual(left('## What is asked\n\n---\n- [ ] \n## Done when\n- [ ] It is live'), ['What is asked'], 'a divider and an empty to-do say nothing');
 assert.deepEqual(left('What is asked: a page\nDone when: it is live'), ['What is asked', 'Done when']);
 assert.deepEqual(left('```\n# What is asked\nx\n```\n## Done when\n```\nnpm test\n```'), ['What is asked']);
 // What stands under a smaller heading is its own; under another part's, or a heading as large, it is not.
 assert.deepEqual(left('## What is asked\n### The page\nOne column\n## Notes\nx\n## Done when\n## Notes\nx'), ['Done when']);
 assert.deepEqual(left('# What is asked\n## Done when\nIt is live'), ['What is asked']);
 assert.deepEqual(left('## What is asked\n## What is asked\nA page\n## المطلوب\n\n## يخلص لما\nتنزل'), []);
});

test('the summary is the first paragraph before any heading, in plain words and on one line', () => {
 assert.equal(summaryOf('We raise the **monthly** price to [240](https://example.com),\nfrom `200`.\n\nSecond.\n\n## Why\nCosts'), 'We raise the monthly price to 240, from 200.');
 assert.equal(summaryOf('- a list\n\nThen words'), 'Then words'); assert.equal(summaryOf('نرفع السعر **٢٠٪**\n# ليه'), 'نرفع السعر ٢٠٪'); assert.equal(summaryOf('__Grow__ _fast_ with snake_case_names'), 'Grow fast with snake_case_names');
 for (const none of [null, undefined, '', '\n\n', '# Why\nCosts went up', '- only a list', '---\n## Why\nx']) assert.equal(summaryOf(none), '', String(none));
});

test('a part is written under its own heading: added once, at the end, in the language of the title', () => {
 const at = (note, part, title = 'Grow') => { const { text, at } = underPart(note, 'strategy', part, title); return `${text.slice(0, at)}|${text.slice(at)}`; };
 assert.equal(at('', 'evidence'), '## Evidence\n|'); assert.equal(at('Said shortly.\n', 'evidence'), 'Said shortly.\n\n## Evidence\n|'); assert.equal(at('جملة', 'measure', 'نكبر في API'), 'جملة\n\n## المقياس\n|');
 // One that stands there with nothing under it is not written twice, in whichever language it is.
 assert.equal(at('## Evidence', 'evidence'), '## Evidence\n|'); assert.equal(at('## الدليل:\n\n## Why\nx', 'evidence'), '## الدليل:\n|\n## Why\nx'); assert.equal(at('## Evidence\n## Why\nx', 'evidence'), '## Evidence\n|\n## Why\nx');
 // Details that end inside code nobody closed: it is closed, or the heading would be code.
 const open = underPart('Said.\n```\ncode', 'strategy', 'evidence', 'Grow').text; assert.equal(open, 'Said.\n```\ncode\n```\n\n## Evidence\n'); assert.equal(underPart(open, 'strategy', 'evidence', 'Grow').text, open);
 const once = underPart('Said.', 'strategy', 'evidence', 'Grow').text; assert.equal(underPart(once, 'strategy', 'evidence', 'Grow').text, once);
});

test('"Alternatives considered", as Agents write it, is the Alternatives part, and the heading offered stays "Alternatives" (#5462)', () => {
 const note = under => `## Why\nCosts\n\n## Alternatives considered\n${under}\n## Evidence\nMarch bill`;
 for (const level of ['strategy', 'decision']) {
  assert.ok(!missing(level, note('- Ads first\n')).includes('Alternatives'), level); assert.ok(missing(level, note('')).includes('Alternatives'), `${level}, with nothing under it`);
 }
 // Its place is under the heading that is there: no second one is added.
 for (const under of ['- Ads first\n', '']) { const { text, at } = underPart(note(under), 'decision', 'alternatives', 'Grow'); assert.deepEqual(text.match(/^## Alternatives.*$/gm), ['## Alternatives considered']); assert.ok(text.slice(0, at).endsWith('## Alternatives considered\n')); }
 assert.equal(underPart('', 'decision', 'alternatives', 'Grow').text, '## Alternatives\n');
});

test('a title that begins with a level in brackets has that level, and any other word in brackets stays in it', () => {
 assert.deepEqual(levelled('[Goal] Grow in Egypt'), { title: 'Grow in Egypt', level: 'goal' }); assert.deepEqual(levelled('[work]: كتابة الصفحة'), { title: 'كتابة الصفحة', level: 'work' });
 for (const kept of ['[Idea] Grow', '[Goal]', '[Goals] Grow', '[Work]shop', 'The [Goal] Grow', 'Goal: Grow', '[هدف] نكبر']) assert.deepEqual(levelled(kept), { title: kept });
});

const root = '00000000-0000-4000-8000-000000000001'; const idOf = n => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
/** A board drawn from a list as an Agent or a paste draws it; its nodes are numbered as they come. */
function board(list, more = []) {
 const empty = { board: { id: 'b', company: 'c', title: null, shared: false, grows: null, root, seq: 1, archived: false, mine: true, maker: 'A', edits: true, restores: false }, things: new Map([[root, { id: root, seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'Launch' } }]]) };
 let at = 0; const came = asked(empty, [{ do: 'outline', outline: list }, ...more], { newId: () => idOf(at += 1) }); assert.deepEqual(came.refused, []); return came.state;
}
const titled = (state, title) => [...state.things.values()].find(thing => thing.data.title === title);
const set = (state, title, data) => { const thing = titled(state, title); state.things.set(thing.id, { ...thing, data: { ...thing.data, ...data } }); };
const on = state => ({ state, ...arrange(state, new Map()), works: new Map(), kanban: 'default' });
/** What the window shows of a branch as it opens. */
function opens(state, ...titles) { const all = on(state); const tops = titles.map(title => titled(state, title).id); const first = firstTicks(all, tops); const plan = branchTasks(all, tops, { ticked: new Set(first) }); const names = id => state.things.get(id).data.title; return { ticked: plan.rows.filter(row => row.ticked).map(row => names(row.id)), stays: plan.rows.filter(row => row.stays && !row.ticked && !row.join).map(row => names(row.id)) }; }

test('a board with no levels is read by an Agent and ticked for Tasks as it was before there were levels', () => {
 // The outlines are what the code before #5239 gave for this very board.
 const state = board("- Plan\n  > We sell to **schools** first.\n  >\n  > # Why\n  > They pay by the year.\n  - Words\n  - [Page](https://example.com/page)\n- الأسعار\n  > # ليه\n  > التكلفة زادت\n  - [Idea] Yearly only", [{ do: 'add', kind: 'note', title: 'Ask Nour' }]);
 set(state, 'Words', { folded: true, join: 'task:default:t_1' });
 assert.equal(outlineOf(state).outline, ["- Launch [00000000]", "  - Plan [00000001] (note: We sell to **schools** first. / # Why / They pay by the year.)", "    - Words [00000002] (folded; joined to a Task)", "    - Page [00000003] (link https://example.com/page)", "  - الأسعار [00000004] (note: # ليه / التكلفة زادت)", "    - [Idea] Yearly only [00000005]", "Placed anywhere:", "- note \"Ask Nour\" [00000006] (at -44,125; 180×180; yellow)"].join('\n'));
 const key = (/** @type {number} */ n) => `no Task, key: ${taskKeyOf(state.board.id, /** @type {any} */ (state.things.get(idOf(n))))}`;
 assert.equal(askedOf(state, { ids: [idOf(1)] }).outline, ["Under Launch:", `- Plan [00000001] (${key(1)})`, "  > We sell to **schools** first.", "  > ", "  > # Why", "  > They pay by the year.", "  - Words [00000002] (folded; joined to a Task)", `  - Page [00000003] (link https://example.com/page; ${key(3)})`].join('\n'));
 assert.deepEqual(opens(state, 'Plan'), { ticked: ['Page'], stays: [] }); assert.deepEqual(opens(state, 'Launch'), { ticked: ['Page', '[Idea] Yearly only'], stays: [] });
});

const plan = '- [Strategy] Schools\n  > Schools buy for a year.\n  - [Decision] Private first\n    > They decide in a week.\n    - [Work] List fifty\n    - [Work] Call ten\n  - [Decision] One price\n    - [Work] Price page\n    - [Work] The offer\n    - [Work] A film';
test('in a branch that holds Work, the Work is ticked and every other row stays here', () => {
 const state = board(plan); assert.deepEqual(opens(state, 'Schools'), { ticked: ['List fifty', 'Call ten', 'Price page', 'The offer', 'A film'], stays: ['Schools', 'Private first', 'One price'] });
 // Work that holds Work, Work that is a Task already, and what lies under Work with no level.
 const more = board(`${plan}\n      - Script\n      - [Work] Cut it\n    - [Work] Post it\n      - Tags`); set(more, 'Call ten', { join: 'task:default:t_1' });
 assert.deepEqual(opens(more, 'Schools'), { ticked: ['List fifty', 'Price page', 'The offer', 'Cut it', 'Post it'], stays: ['Schools', 'Private first', 'One price', 'A film', 'Script', 'Tags'] });
 // Work alone elsewhere on the board says nothing of this branch, and one whose Work is all joined ticks nothing.
 const other = board(`${plan}\n- Party\n  - Cake`); assert.deepEqual(opens(other, 'Party'), { ticked: ['Cake'], stays: [] }); const two = opens(other, 'Private first', 'Party'); assert.deepEqual([two.ticked.toSorted(), two.stays], [['Cake', 'Call ten', 'List fifty'], ['Private first']], 'chosen together, each branch goes by its own'); set(other, 'List fifty', { join: 'task:default:t_1' }); set(other, 'Call ten', { join: 'task:default:t_2' }); assert.deepEqual(opens(other, 'Private first').ticked, []);
 // More than one press makes: the first of them, and the rest are said to be there.
 const many = board(`- [Goal] Big\n${Array.from({ length: 60 }, (_, at) => `  - [Work] W${at}`).join('\n')}\n  - Loose`); assert.equal(opens(many, 'Big').ticked.length, mostTasks); assert.deepEqual(opens(many, 'Big').stays, ['Big', 'Loose']);
});

test('a Task says why: the title and the summary of the nearest Decision and the nearest Strategy over it, once each', () => {
 const state = board('- [Goal] Grow\n  > More people.\n  - [Strategy] Far\n    > Not this one.\n    - [Strategy] Schools\n      > Schools buy **for a year**.\n      >\n      > ## Why\n      > Budgets\n      - Autumn\n        - [Decision] Private first\n          - [Work] List fifty\n            > ## What is asked\n            > Names and numbers');
 const words = (more = {}) => taskWords({ state, kids: branches(state) }, titled(state, 'List fifty').id, { back: 'From a whiteboard: x', ...more });
 assert.equal(words({ under: headings => `Under: ${headings}` }), 'Under: Launch › Grow › Far › Autumn\n\nStrategy: Schools\nSchools buy for a year.\n\nDecision: Private first\n\n## What is asked\nNames and numbers\n\nFrom a whiteboard: x');
 assert.equal(words({ words: 'From the node: List' }), 'Strategy: Schools\nSchools buy for a year.\n\nDecision: Private first\n\nFrom the node: List\n\n## What is asked\nNames and numbers\n\nFrom a whiteboard: x');
 // With none over it, nothing is said.
 const bare = board('- Plan\n  - Words'); assert.equal(taskWords({ state: bare, kids: branches(bare) }, idOf(2), { back: 'x', under: headings => `Under: ${headings}` }), 'Under: Launch › Plan\n\nx');
});

test('at their longest the reasons give way to the node\'s own details, and nothing is longer than a Task holds', () => {
 for (const letter of ['ض', '😀']) {
  const whole = letter === 'ض' ? 10_000 : 7500; const state = board('- [Strategy] S\n  - [Decision] D\n    - [Work] W'); const long = (most, first) => `${first}${letter.repeat(most - 1)}`;
  set(state, 'S', { note: long(whole, 'س') }); set(state, 'S', { title: long(500, 'س') }); set(state, 'D', { note: long(whole, 'ق') }); set(state, 'D', { title: long(500, 'ق') }); set(state, 'W', { note: long(whole, 'ش') });
  const said = taskWords({ state, kids: branches(state) }, idOf(3), { words: `From: ${long(500, 'W')}`, back: 'x', under: headings => `Under: ${headings}` });
  assert.ok(said.length <= 20_000 && said.length > 19_000, `${said.length}`); for (const kept of [long(whole, 'ش'), long(500, 'س'), long(500, 'ق')]) assert.ok(said.includes(kept)); assert.ok(said.isWellFormed());
  if (letter === 'ض') for (const one of ['س', 'ق']) assert.equal(said.split(`\n${one}ضض`).length, 2, 'the summary, cut');
 }
});

test('a copy keeps its levels, and a card is given the room of its words', () => {
 const state = board(plan); const all = mapped(state); const clip = copied(state, all, new Set([titled(state, 'Private first').id])); let at = 100;
 const { acts } = putCopy(state, JSON.parse(JSON.stringify(clip)), { under: root, newId: () => idOf(at += 1) }); assert.deepEqual(acts.flatMap(act => act.op === 'put' ? [[act.data.title, act.data.level]] : []), [['Private first', 'decision'], ['List fifty', 'work'], ['Call ten', 'work']]);
 const plain = board(plan.replace(/\[\w+\] /g, '')); assert.ok(all.get(titled(state, 'Schools').id).h > mapped(plain).get(titled(plain, 'Schools').id).h);
});

test('the outline of a board as large as the largest one grows by less than a tenth once every node has a level', () => {
 // 113 nodes, their details 256 characters on average, first said shortly and then under the headings of a level.
 const list = Array.from({ length: 113 }, (_, at) => { const lead = '  '.repeat([0, 1, 2, 2, 3, 3, 3][at % 7]); const note = `نبيع للمدارس الخاصة الأول لأنها بتقرر أسرع (${at}).\n\n## Why\n${'They pay for the whole year, and the numbers of last term say so. '.repeat(6).slice(0, 110 + at % 7 * 28)}`; return `${lead}- LEVELA node with a title as long as most of them are ${at}\n${note.split('\n').map(line => `${lead}  > ${line}`).join('\n')}`; }).join('\n');
 let at = 0; const before = outlineOf(board(list.replaceAll('LEVEL', ''))).outline; const after = outlineOf(board(list.replaceAll('LEVEL', () => `[${['Goal', 'Strategy', 'Decision', 'Work'][at++ % 4]}] `))).outline;
 assert.equal(after.split('\n').length, 114); assert.ok(after.length <= before.length * 1.1, `${before.length} to ${after.length}`);
 // At its worst, where the first paragraph is as long as what is told of details today.
 const worst = list.replace(/\n\s*>\s*\n\s*> ## Why\n\s*> /g, ' '); at = 0; const one = outlineOf(board(worst.replaceAll('LEVEL', ''))).outline; const two = outlineOf(board(worst.replaceAll('LEVEL', () => `[${['Goal', 'Strategy', 'Decision', 'Work'][at++ % 4]}] `))).outline; assert.ok(two.length <= one.length * 1.1, `${one.length} to ${two.length}`);
});
