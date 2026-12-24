import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReply, plainOf } from '../lib/reply-markdown.mjs';

// #1474: a reply's words are read as Markdown into parts the screen draws itself. The parts are data, never HTML: what a
// reply holds that is not Markdown the screen draws (HTML, a script, an image from another site) stays words or goes.

const text = value => ({ kind: 'text', text: value });

test('a heading, a list, a table and a code block are each read as their part', () => {
 const reply = [
  '# Launch week at a glance',
  'Instagram and email **beat** the plan.',
  '',
  '## By channel',
  '',
  '- 5 Instagram posts',
  '- 4 LinkedIn posts',
  '',
  '1. Run the reel again',
  '2. Move LinkedIn',
  '',
  '| Channel | Reach |',
  '|---|---:|',
  '| Instagram | 52,300 |',
  '| LinkedIn | 14,900 |',
  '',
  '```python',
  'print("hi")',
  '```',
 ].join('\n');
 const parts = parseReply(reply);
 assert.deepEqual(parts.map(part => part.kind), ['heading', 'paragraph', 'heading', 'list', 'list', 'table', 'code']);
 assert.deepEqual(parts[0], { kind: 'heading', level: 2, inline: [text('Launch week at a glance')] });
 assert.deepEqual(parts[1].inline, [text('Instagram and email '), { kind: 'strong', children: [text('beat')] }, text(' the plan.')]);
 assert.equal(parts[2].level, 3);
 assert.equal(parts[3].ordered, false);
 assert.deepEqual(parts[3].items.map(item => item.inline), [[text('5 Instagram posts')], [text('4 LinkedIn posts')]]);
 assert.equal(parts[4].ordered, true);
 assert.equal(parts[4].start, 1);
 assert.deepEqual(parts[5].align, ['start', 'end']);
 assert.deepEqual(parts[5].head, [[text('Channel')], [text('Reach')]]);
 assert.deepEqual(parts[5].rows, [[[text('Instagram')], [text('52,300')]], [[text('LinkedIn')], [text('14,900')]]]);
 // A table copies as tab-separated rows, which a spreadsheet takes as rows (design-reference-conversation NOTES).
 assert.equal(parts[5].copy, 'Channel\tReach\nInstagram\t52,300\nLinkedIn\t14,900');
 assert.deepEqual(parts[6], { kind: 'code', lang: 'python', info: '', copy: 'print("hi")', terminal: null, open: false });
});

test('a reply still streaming reads its open code block to the end, and a half-written mark as words', () => {
 const parts = parseReply('Here it is:\n```js\nconst a = 1;\nconst b');
 assert.deepEqual(parts.map(part => part.kind), ['paragraph', 'code']);
 assert.equal(parts[1].copy, 'const a = 1;\nconst b');
 assert.deepEqual(parseReply('This is **bold so far')[0].inline, [text('This is **bold so far')]);
 // A table's head with no rows yet is still a table.
 assert.equal(parseReply('| A | B |\n|---|---|')[0].kind, 'table');
});

test('a nested list keeps its items under their item', () => {
 const [list] = parseReply('- one\n  - one a\n  - one b\n- two');
 assert.equal(list.items.length, 2);
 assert.equal(list.items[0].blocks[0].kind, 'list');
 assert.equal(list.items[0].blocks[0].items.length, 2);
});

test('a link opens only to the web or an address; a path is a file the reply may have handed over', () => {
 const inline = parseReply('[site](https://example.com/a?b=1) [mail](mailto:a@example.com) [bad](javascript:alert(1)) [route](/c/acme/settings) [report](report.md) see https://example.org/x.').at(0).inline;
 const kinds = inline.filter(part => part.kind !== 'text');
 assert.deepEqual(kinds, [
  { kind: 'link', href: 'https://example.com/a?b=1', children: [text('site')] },
  { kind: 'link', href: 'mailto:a@example.com', children: [text('mail')] },
  { kind: 'file', path: 'report.md', children: [text('report')] },
  { kind: 'link', href: 'https://example.org/x', children: [text('https://example.org/x')] },
 ]);
 // A script's address and a path into gtmworks's own routes are no link: their words stay.
 assert.match(plainOf(inline), /bad route report/);
});

test('HTML, a script and an image are words or nothing, never parts that load or run', () => {
 const parts = parseReply('<script>alert(1)</script>\n\n<img src="https://tracker.example/p.gif">\n\n![a chart](https://cdn.example/chart.png) done');
 const kinds = JSON.stringify(parts);
 assert.doesNotMatch(kinds, /"kind":"(image|html)"/);
 assert.equal(plainOf(parts[0].inline), '<script>alert(1)</script>');
 assert.equal(plainOf(parts[1].inline), '<img src="https://tracker.example/p.gif">');
 // An image is its words alone: nothing of it is fetched.
 assert.equal(plainOf(parts[2].inline), 'a chart done');
 assert.doesNotMatch(JSON.stringify(parts[2]), /cdn\.example/);
});

test('terminal colour is read onto the meanings the system has, and copied as plain words', () => {
 const out = '\u001b[2m$\u001b[0m run\nReading… \u001b[32mdone\u001b[0m\n\u001b[1minstagram\u001b[22m \u001b[33m! below\u001b[39m \u001b[31merror\u001b[0m \u001b[34mblue\u001b[0m';
 const [part] = parseReply('```\n' + out + '\n```');
 assert.equal(part.kind, 'code');
 assert.equal(part.copy, '$ run\nReading… done\ninstagram ! below error blue');
 assert.deepEqual(part.terminal, [
  { text: '$', tone: 'dim' }, { text: ' run\nReading… ' }, { text: 'done', tone: 'ok' }, { text: '\n' },
  { text: 'instagram', tone: 'b' }, { text: ' ' }, { text: '! below', tone: 'warn' }, { text: ' ' }, { text: 'error', tone: 'err' },
  { text: ' blue' },
 ]);
 // A block the Agent names as terminal output is drawn as one, colour or none.
 assert.deepEqual(parseReply('```console\n$ ls\n```')[0].terminal, [{ text: '$ ls' }]);
 // An escape outside a block is taken out of the words.
 assert.equal(plainOf(parseReply('ok \u001b[32mgreen\u001b[0m')[0].inline), 'ok green');
});

test('a paragraph keeps the Agent\'s line breaks, and inline code is not read for marks', () => {
 const [part] = parseReply('line one\nline `**two**` and *three*');
 assert.deepEqual(part.inline, [text('line one'), { kind: 'break' }, text('line '), { kind: 'code', text: '**two**' }, text(' and '), { kind: 'em', children: [text('three')] }]);
 assert.equal(plainOf(parseReply('a\\*b\\* snake_case_name')[0].inline), 'a*b* snake_case_name');
});

// The milliseconds of processor the reading itself took: a runner busy with other work makes it wait, never cost more.
const spent = started => { const { user, system } = process.cpuUsage(started); return (user + system) / 1000; };

test('a reply full of marks left open is read in time', () => {
 const long = '`' + '*a _b [d '.repeat(20000).trimEnd();
 const started = process.cpuUsage();
 assert.ok(plainOf(parseReply(long)[0].inline) === long, 'the words stay as they were written');
 // Quadratic reading took minutes here; a slow runner still reads it well within this.
 assert.ok(spent(started) < 5000);
});

// CodeRabbit on #1573.
test('a code span closes on a run of its own length, past a longer run inside it', () => {
 assert.deepEqual(parseReply('see `a `` b` done')[0].inline, [text('see '), { kind: 'code', text: 'a `` b' }, text(' done')]);
});

test('a shorter fence inside a longer code block is no heading baseline', () => {
 const parts = parseReply('````\n```\n# example\n````\n\n## Result');
 assert.deepEqual(parts.map(part => part.kind), ['code', 'heading']);
 assert.equal(parts[1].level, 2);
});

test('an address followed by many closing brackets is read in time, and a balanced one keeps its own', () => {
 const started = process.cpuUsage();
 const [part] = parseReply(`https://example.com/x${')'.repeat(30000)}`);
 assert.ok(spent(started) < 5000);
 assert.equal(part.inline[0].href, 'https://example.com/x');
 assert.equal(parseReply('see https://en.wikipedia.org/wiki/Foo_(bar).')[0].inline[1].href, 'https://en.wikipedia.org/wiki/Foo_(bar)');
});

// Codex on #1573: a strong mark inside an emphasis, or an emphasis inside a strong one, is read as both, never as stray marks.
test('bold inside italic and italic inside bold are each read as both', () => {
 const words = reply => parseReply(reply)[0].inline;
 const strong = value => ({ kind: 'strong', children: [text(value)] });
 const em = value => ({ kind: 'em', children: [text(value)] });
 assert.deepEqual(words('*a **b** c*'), [{ kind: 'em', children: [text('a '), strong('b'), text(' c')] }]);
 assert.deepEqual(words('**a *b* c**'), [{ kind: 'strong', children: [text('a '), em('b'), text(' c')] }]);
 assert.deepEqual(words('*a **b***'), [{ kind: 'em', children: [text('a '), strong('b')] }]);
 assert.deepEqual(words('**a *b***'), [{ kind: 'strong', children: [text('a '), em('b')] }]);
 assert.deepEqual(words('_a __b__ c_'), [{ kind: 'em', children: [text('a '), strong('b'), text(' c')] }]);
});

// Codex on #1573: a mark inside a code span, or one escaped, never closes the emphasis around it.
test('a mark in a code span or escaped does not close the emphasis around it', () => {
 const words = reply => parseReply(reply)[0].inline;
 const code = value => ({ kind: 'code', text: value });
 assert.deepEqual(words('**Use `**` for bold**'), [{ kind: 'strong', children: [text('Use '), code('**'), text(' for bold')] }]);
 assert.deepEqual(words('*see `x*y` here*'), [{ kind: 'em', children: [text('see '), code('x*y'), text(' here')] }]);
 assert.deepEqual(words('*a \\* b*'), [{ kind: 'em', children: [text('a * b')] }]);
 assert.deepEqual(words('_a \\_ b_'), [{ kind: 'em', children: [text('a _ b')] }]);
 // A backtick left open is a backtick: the marks after it still close.
 assert.deepEqual(words('*a ` b*'), [{ kind: 'em', children: [text('a ` b')] }]);
});

test('a mark inside a link, an image or a web address does not close the emphasis around it', () => {
 const words = reply => parseReply(reply)[0].inline;
 const link = (href, value) => ({ kind: 'link', href, children: [text(value)] });
 assert.deepEqual(words('*Click [here](https://example.com/a*b) now*'), [{ kind: 'em', children: [text('Click '), link('https://example.com/a*b', 'here'), text(' now')] }]);
 assert.deepEqual(words('*see [a*b](https://example.com) now*'), [{ kind: 'em', children: [text('see '), link('https://example.com', 'a*b'), text(' now')] }]);
 assert.deepEqual(words('*a ![b*c](x.png) d*'), [{ kind: 'em', children: [text('a b*c d')] }]);
 assert.deepEqual(words('*go <https://example.com/a*b> now*'), [{ kind: 'em', children: [text('go '), link('https://example.com/a*b', 'https://example.com/a*b'), text(' now')] }]);
 assert.deepEqual(words('*go https://example.com/a*b now*'), [{ kind: 'em', children: [text('go '), link('https://example.com/a*b', 'https://example.com/a*b'), text(' now')] }]);
});

test('a copied table cell a spreadsheet would read as a formula starts with an apostrophe; a number is copied as it is', () => {
 const table = rows => parseReply(['| A |', '| --- |', ...rows.map(row => `| ${row} |`)].join('\n'))[0];
 const part = table(['=HYPERLINK("https://example.com","x")', '+cmd', '-1+1', '@SUM(A1)', '-14%', '+3.5', '1,200', 'plain', '- note']);
 assert.equal(part.copy, ['A', `'=HYPERLINK("https://example.com","x")`, "'+cmd", "'-1+1", "'@SUM(A1)", '-14%', '+3.5', '1,200', 'plain', "'- note"].join('\n'));
 // The table drawn on the page keeps its words as written.
 assert.deepEqual(part.rows[1][0], [text('+cmd')]);
});

// #4758: a quote, a checklist and struck-out words are read as their parts, never shown as the marks they are typed with.
const paragraph = (...inline) => ({ kind: 'paragraph', inline });

test('lines that start with > are one quote that holds blocks of its own, a quote inside it included', () => {
 assert.deepEqual(parseReply('Send this:\n> Welcome to **the course**\n> See you on Sunday\n\nDone.'), [
  paragraph(text('Send this:')),
  { kind: 'quote', blocks: [paragraph(text('Welcome to '), { kind: 'strong', children: [text('the course')] }, { kind: 'break' }, text('See you on Sunday'))] },
  paragraph(text('Done.')),
 ]);
 assert.deepEqual(parseReply('> - one\n> - two\n>\n> > inner\n> ```\n> a > b\n> ```')[0].blocks.map(part => part.kind), ['list', 'quote', 'code']);
 // Its headings are sized by the reply's largest, as every other's; a # in its code is no heading.
 assert.deepEqual(parseReply('# Plan\n> ## Part\n> ```\n> # note\n> ```')[1].blocks[0].level, 3);
 // A code block its quote ends is whole; one the reply ends inside is still being written.
 assert.deepEqual(['> ```\n> a\n\nafter','> ```\n> a'].map(reply => parseReply(reply)[0].blocks[0].open), [false, true]);
 // A > inside a line is a word, and a quote whose words have not come yet draws nothing.
 assert.deepEqual(parseReply('a > b'), [paragraph(text('a > b'))]);
 assert.deepEqual(parseReply('>'), []);
});

test('a list item that starts with [x] or [ ] is done or not, and keeps its words alone', () => {
 const [list] = parseReply('- [x] done\n- [ ] **not** yet\n- plain\n- [x](https://example.com)');
 assert.deepEqual(list.items.map(item => [item.done, plainOf(item.inline)]), [[true, 'done'], [false, 'not yet'], [undefined, 'plain'], [undefined, 'x']]);
 assert.deepEqual(parseReply('1. [X] first')[0].items[0], { done: true, inline: [text('first')], blocks: [] });
});

test('words between two ~~ are struck out, and a ~~ that never closes stays words', () => {
 const words = reply => parseReply(reply)[0].inline;
 const del = (...children) => ({ kind: 'del', children });
 assert.deepEqual(words('~~old~~ new'), [del(text('old')), text(' new')]);
 assert.deepEqual(words('**~~a~~ b** ~~*c* d~~'), [{ kind: 'strong', children: [del(text('a')), text(' b')] }, text(' '), del({ kind: 'em', children: [text('c')] }, text(' d'))]);
 assert.deepEqual(words('~~use `~~` here~~'), [del(text('use '), { kind: 'code', text: '~~' }, text(' here'))]);
 for (const open of ['~~old so far', 'about ~5 or ~~ 6', 'a~~~b~~~c']) assert.deepEqual(words(open), [text(open)]);
});

test('a reply of many quote marks or open ~~ is read in time', () => {
 const started = process.cpuUsage();
 assert.equal(parseReply('>'.repeat(20000) + ' deep')[0].kind, 'quote');
 const long = '~~a '.repeat(20000).trimEnd();
 assert.equal(plainOf(parseReply(long)[0].inline), long);
 assert.ok(spent(started) < 5000);
});
