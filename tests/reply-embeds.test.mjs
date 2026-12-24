import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReply } from '../lib/reply-markdown.mjs';
import { artifactsBefore, artifactVersions, embedOf, madeFileName, pageDocument, previewKind, splitReply, videoDocument } from '../lib/reply-embeds.mjs';

// #1489: a reply's cards are read from its Markdown: an artifact (a page, an SVG, or code named as a file), a Mermaid
// diagram, and a video or a link alone on its line. Every other part stays in the words.
const split = text => splitReply(parseReply(text));

test('a page, an SVG and named code are artifacts; plain code stays in the words', () => {
 const { words, cards } = split([
  'Here is the plan.',
  '```html',
  '<!doctype html><title>Week 2 &amp; plan</title><p>Hi</p>',
  '```',
  '```svg',
  '<svg xmlns="http://www.w3.org/2000/svg"><title>Logo</title></svg>',
  '```',
  '```python report.py',
  'print("hi")',
  'print("bye")',
  '```',
  '```ts title="plan.ts"',
  'export {}',
  '```',
  '```',
  'utm_source=instagram',
  '```',
 ].join('\n'));
 assert.deepEqual(words.map(part => part.kind), ['paragraph', 'code']);
 assert.deepEqual(cards.map(card => card.kind === 'artifact' && [card.type, card.name, card.title, card.lines]), [
  ['page', '', 'Week 2 & plan', 1],
  ['svg', '', 'Logo', 1],
  ['code', 'report.py', '', 2],
  ['code', 'plan.ts', '', 1],
 ]);
});

test('a block still being written is open, and a finished one is not', () => {
 const writing = split('Drafting:\n```html\n<p>one</p>\n<p>two</p>');
 assert.equal(writing.cards[0].kind, 'artifact');
 assert.equal(writing.cards[0].open, true);
 assert.equal(writing.cards[0].lines, 2);
 assert.equal(split('```html\n<p>one</p>\n```').cards[0].open, false);
});

test('a Mermaid block is a diagram', () => {
 const { words, cards } = split('```mermaid\ngraph TD\n A-->B\n```');
 assert.deepEqual(words, []);
 assert.deepEqual(cards, [{ kind: 'diagram', text: 'graph TD\n A-->B', open: false }]);
});

test('a bare address alone on its line is a video or a link card; a link in a sentence or with words of its own stays a link', () => {
 const { words, cards } = split([
  'See https://example.com/a in the text.',
  '',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  '',
  '<https://video.example/reel.mp4>',
  '',
  '[The plan](https://example.com/plan)',
  '',
  'https://brewtrade.example/rtd-launch-week',
 ].join('\n'));
 assert.equal(words.length, 2);
 assert.deepEqual(cards.map(card => card.kind === 'embed' && [card.type, card.host, card.play?.via ?? null, card.play?.src ?? null]), [
  ['video', 'youtube-nocookie.com', 'youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
  ['video', 'video.example', 'file', 'https://video.example/reel.mp4'],
  ['link', 'brewtrade.example', null, null],
 ]);
});

test('only a web address is an embed', () => {
 assert.equal(embedOf('mailto:a@example.com'), null);
 assert.equal(embedOf('javascript:alert(1)'), null);
 assert.equal(embedOf('https://user:pw@example.com/'), null);
 assert.equal(embedOf('https://vimeo.com/123456').play.src, 'https://player.vimeo.com/video/123456?dnt=1');
 assert.equal(embedOf('https://youtu.be/dQw4w9WgXcQ').type, 'video');
 assert.equal(embedOf('https://youtube.com/watch?v=bad').type, 'link');
});

test('an artifact is counted across the Conversation by its name, for its version', () => {
 const plan = '```html plan.html\n<p>v</p>\n```';
 const before = artifactsBefore([plan, 'words', `${plan}\n\n${plan}`, '```html plan.html\n<p>still']);
 assert.deepEqual(before.map(seen => seen.get('plan.html') ?? 0), [0, 1, 1, 3]);
});

test('every finished version of an artifact is found by its name, in order, and nothing else is one (#4562)', () => {
 const plan = day => `Words.\n\n\`\`\`html plan.html\n<p>${day}</p>\n\`\`\``;
 const texts = [plan('Mon'), '', 'words', '```html other.html\n<p>x\n```', `${plan('Tue')}\n\n${plan('Wed')}`, '```html plan.html\n<p>still'];
 assert.deepEqual(artifactVersions(texts, 'plan.html').map(card => card.text), ['<p>Mon</p>', '<p>Tue</p>', '<p>Wed</p>']);
 assert.deepEqual(artifactVersions(texts, ''), []);
});

test('a made thing is saved under its own name, or its title with the ending of what it is, Arabic included (#4562)', () => {
 const of = text => madeFileName(splitReply(parseReply(text)).cards[0]);
 assert.equal(of('```html plan.html\n<p>x\n```'), 'plan.html');
 assert.equal(of('```html\n<title>خطة: الأسبوع / ٢</title>\n```'), 'خطة-الأسبوع-٢.html');
 assert.equal(of('```svg\n<svg xmlns="http://www.w3.org/2000/svg"></svg>\n```'), 'drawing.svg');
 assert.equal(of('```mermaid\ngraph TD; A-->B\n```'), 'diagram.svg');
});

test("an Agent's page is given a policy before a word of it, that takes away every request, in a frame that holds it there", () => {
 const page = pageDocument('<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head></html>', 'A "plan"');
 const policy = /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*connect-src 'none'; frame-src 'none';[^"]*form-action 'none'/;
 // The frame around it: the same policy, and the page written into it whole, sandboxed with scripts alone.
 assert.match(page, policy);
 const inner = /<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="A &quot;plan&quot;" srcdoc="([^"]*)"><\/iframe>$/.exec(page);
 const written = inner[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
 assert.match(written, policy);
 assert.equal(written.match(/<!doctype/gi).length, 1);
 assert.match(written, /<meta http-equiv="Content-Security-Policy" content="default-src \*">/);
});

test('a handed-over file previews by its kind', () => {
 assert.deepEqual(['a.html', 'b.svg', 'c.md', 'd.csv', 'e.png', 'f.pdf'].map(previewKind), ['page', 'svg', 'markdown', 'text', null, null]);
});

test('each bare address on a line of its own is a card, even within a paragraph; the rest of the paragraph stays in the words', () => {
 const { words, cards } = split('Two to see:\nhttps://a.example/x\nhttps://b.example/y\nand https://c.example/z in a line.');
 assert.deepEqual(cards.map(card => card.kind === 'embed' && card.url), ['https://a.example/x', 'https://b.example/y']);
 assert.equal(words.length, 1);
 assert.deepEqual(words[0].inline.map(part => part.kind), ['text', 'break', 'text', 'link', 'text']);
 assert.deepEqual(split('https://a.example/x\nhttps://b.example/y').words, []);
});

test("a title's own escaped brackets are words, and its tags are not", () => {
 const { cards } = split('```html\n<title>List &lt;T&gt; <b>now</b></title>\n```');
 assert.equal(cards[0].kind === 'artifact' && cards[0].title, 'List <T> now');
});

test('a video file plays in a frame of its own, whose policy lets it load from its own site alone, every redirect included', () => {
 const page = videoDocument('https://video.example/a "b".mp4', 'video.example', 'A video');
 assert.match(page, /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src https:\/\/video\.example https:\/\/\*\.video\.example; style-src 'unsafe-inline'">/);
 assert.match(page, /<video src="https:\/\/video\.example\/a &quot;b&quot;\.mp4" controls preload="none" aria-label="A video"><\/video>$/);
});
