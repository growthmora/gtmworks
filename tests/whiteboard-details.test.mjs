import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMore, changeWords, partText, writePart } from '../lib/whiteboards/details.mjs';
import { levels, missingOf } from '../lib/whiteboards/levels.mjs';

// #5240: a small change to a node's details leaves every other line letter for letter as it was.
const table = '| القناة | Channel | التكلفة |\n|---|---|---|\n| إعلانات | Ads | ٣٠٠ |\n| مدارس | Schools | 120 |';
const code = '```\n## Measure\nnot a heading\n```';
/** 9,000 characters of Arabic with English and a table in it. */
const long = (() => {
 const words = 'المدارس الخاصة بتقرر في أسبوع، and they pay for the whole year.'; const some = count => Array.from({ length: count }, (_, at) => `${at % 3 ? '' : '- [ ] '}${words} ${at}`).join('\n');
 return ['نبيع للمدارس الخاصة الأول.', '', '## ليه', some(50), '', table, '', '## What we will do', some(40), '- [ ] كلّم خمس مدارس', '', code, '', '### تفاصيل', '  indented  words', '', '## الدليل', some(40), '', '## ملاحظات نور', 'كلام نور زي ما هو', '', '## المقياس', '30 a month', '', 'آخر سطر'].join('\n');
})();
const strategy = { level: /** @type {const} */ ('strategy'), title: 'المدارس' };
/** Which lines went and which came. */
function lines(/** @type {string} */ before, /** @type {{note:string}|{why:string}} */ after) {
 assert.ok('note' in after, JSON.stringify(after)); const [a, b] = [before.split('\n'), after.note.split('\n')]; let top = 0; while (top < a.length && a[top] === b[top]) top += 1; let end = 0; while (end < Math.min(a.length, b.length) - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
 return { went: a.slice(top, a.length - end), came: b.slice(top, b.length - end) };
}

test('a part replaced, a part added, a paragraph added, a figure changed and a to-do ticked each leave every other line of 9,000 characters as it was', () => {
 assert.ok(long.length >= 9000 && long.length <= 10_000, `${long.length}`);
 assert.deepEqual(lines(long, writePart(long, { ...strategy, part: 'Measure', text: '40 a month\n\nCounted on Sundays' })), { went: ['30 a month', '', 'آخر سطر'], came: ['40 a month', '', 'Counted on Sundays'] });
 // In its level's order: after the evidence, before the measure, in the language of the headings there.
 const added = writePart(long, { ...strategy, part: 'Alternatives', text: 'الجامعات' }); assert.deepEqual(lines(long, added), { went: [], came: ['## البدايل', 'الجامعات', ''] }); assert.ok('note' in added && added.note.includes('\n\n## البدايل\nالجامعات\n\n## ملاحظات نور\n'));
 assert.deepEqual(lines(long, addMore(long, { ...strategy, more: 'سألنا نور.' })), { went: [], came: ['', 'سألنا نور.'] }); assert.deepEqual(lines(long, addMore(long, { ...strategy, part: 'Evidence', more: 'A call with Nour' })), { went: [], came: ['A call with Nour', ''] });
 assert.deepEqual(lines(long, changeWords(long, { old: '30 a month', with: '40 a month' })), { went: ['30 a month'], came: ['40 a month'] });
 assert.deepEqual(lines(long, changeWords(long, { old: '- [ ] كلّم خمس مدارس', with: '- [x] كلّم خمس مدارس' })), { went: ['- [ ] كلّم خمس مدارس'], came: ['- [x] كلّم خمس مدارس'] });
});

test('a part is found under its Arabic and its English name, and another heading by its own words', () => {
 for (const level of levels) for (const { heading: ar } of missingOf(level, '', 'نكبر')) { const en = missingOf(level, '', 'Grow')[missingOf(level, '', 'نكبر').findIndex(one => one.heading === ar)].heading;
  for (const [written, asked] of [[ar, en], [en, ar], [`**${en}**:`, en.toUpperCase()]]) assert.deepEqual(writePart(`First.\n\n### ${written}\nold\n\n### Other\nstays`, { level, title: 'x', part: asked, text: 'new' }), { note: `First.\n\n### ${written}\nnew\n\n### Other\nstays`, what: written }); }
 assert.deepEqual(writePart(long, { ...strategy, part: 'ملاحظات نُور', text: 'x' }), { note: long.replace('كلام نور زي ما هو', 'x'), what: 'ملاحظات نور' }); assert.equal(partText(long, 'strategy', 'Measure'), '30 a month\n\nآخر سطر'); assert.equal(partText(long, 'strategy', 'Nothing'), null);
 // With no level a heading works by its own words, and a new one goes last, as large as asked of nothing: a second heading.
 assert.deepEqual(writePart('Said.', { level: null, title: 'x', part: '## Prices', text: '49' }), { note: 'Said.\n\n## Prices\n49', what: 'Prices' }); assert.deepEqual(writePart('', { level: 'goal', title: 'نكبر', part: 'Why', text: 'x' }), { note: '## ليه\nx', what: 'ليه' });
});

test('empty text takes a part away, a part begins no other, and what cannot be told apart is refused', () => {
 assert.deepEqual(writePart(long, { ...strategy, part: 'What we will do', text: '' }), { note: `${long.slice(0, long.indexOf('## What we will do'))}${long.slice(long.indexOf('## الدليل'))}`, what: 'What we will do', away: true });
 assert.deepEqual(writePart('a\n\n## Why\nb', { ...strategy, part: 'Evidence', text: '' }), { why: 'partGone' }); assert.deepEqual(writePart('## Why\na\n## ليه\nb', { ...strategy, part: 'why', text: 'x' }), { why: 'partTwice' }); assert.deepEqual(writePart('a', { ...strategy, part: '##', text: 'x' }), { why: 'noPart' });
 for (const text of ['x\n## More\ny', 'x\n### Evidence\ny']) assert.deepEqual(writePart('## Why\na', { ...strategy, part: 'why', text }), { why: 'partHeading' }); assert.deepEqual(writePart('## Why\na', { ...strategy, part: 'why', text: '## Why\n\nb\n### Small\nc' }), { note: '## Why\nb\n### Small\nc', what: 'Why' }, 'its own heading said again is one');
 assert.deepEqual(changeWords('30 a month, not 30 a week', { old: '30 a', with: '40 a' }), { why: 'oldTwice' }); assert.deepEqual(changeWords('aaa', { old: 'aa', with: 'b' }), { why: 'oldTwice' }); assert.deepEqual(changeWords('a', { old: 'b', with: 'c' }), { why: 'oldMissing' }); assert.deepEqual(changeWords('a', { old: ' ', with: 'c' }), { why: 'noWords' });
});

test('a heading in code is none, code nobody closed is closed before what is added, and an item goes right under its list', () => {
 assert.deepEqual(writePart(`## Why\n${code}`, { ...strategy, part: 'Measure', text: '9' }), { note: `## Why\n${code}\n\n## Measure\n9`, what: 'Measure' }); assert.deepEqual(addMore('a\n```\nb', { ...strategy, more: 'c' }), { note: 'a\n```\nb\n```\n\nc', what: '' });
 assert.deepEqual(writePart('## Why\na\n## Evidence\nb', { ...strategy, part: 'Why', text: '```\nx' }), { note: '## Why\n```\nx\n```\n\n## Evidence\nb', what: 'Why' });
 assert.deepEqual(addMore('## Why\n- [ ] a\n\n## Measure\n| a |\n|---|', { ...strategy, part: 'why', more: '- [ ] b' }), { note: '## Why\n- [ ] a\n- [ ] b\n\n## Measure\n| a |\n|---|', what: 'Why' }); assert.deepEqual(addMore('| a |\n|---|', { ...strategy, more: '| 1 |' }), { note: '| a |\n|---|\n| 1 |', what: '' });
 assert.deepEqual(addMore('## Why\n\n## Measure\n9', { ...strategy, part: 'why', more: 'b' }), { note: '## Why\nb\n\n## Measure\n9', what: 'Why' }); assert.deepEqual(addMore('a', { ...strategy, part: 'Measure', more: '9' }), { note: 'a\n\n## المقياس\n9', what: 'المقياس' }); assert.deepEqual(addMore('a', { ...strategy, more: ' ' }), { why: 'noWords' });
});
