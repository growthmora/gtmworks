import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileHtml, replyHtml } from '../lib/reply-html.mjs';

// #5307: what Copy puts beside a reply's Markdown is the same words as an email or a document takes them. It is made of the
// parts the screen draws, so nothing a reply holds can run or load where it is pasted.
const lines = ' border="1" cellpadding="6" style="border-collapse:collapse"';

test('a heading, bold, a link, lists in a list and code go out as what they are', () => {
 assert.equal(replyHtml('## Three lines\n\nHere are **three** *calm* ones, see [the brief](https://example.com/a?b=1&c=2):\n\n1. First\n2. Second\n   - calm\n\nUse `utm`.'),
  '<h2 dir="ltr">Three lines</h2><p dir="ltr">Here are <strong>three</strong> <em>calm</em> ones, see <a href="https://example.com/a?b=1&amp;c=2">the brief</a>:</p>'
  + '<ol dir="ltr"><li dir="ltr">First</li><li dir="ltr">Second<ul dir="ltr"><li dir="ltr">calm</li></ul></li></ol><p dir="ltr">Use <code>utm</code>.</p>');
 assert.equal(replyHtml('3. Third\n4. Fourth'), '<ol dir="ltr" start="3"><li dir="ltr">Third</li><li dir="ltr">Fourth</li></ol>');
 assert.equal(replyHtml('> Kept short\n> and calm\n\n- [x] Draft\n- [ ] Send\n\n```js\nif (a < b) go();\n```'),
  '<blockquote dir="ltr"><p dir="ltr">Kept short<br>and calm</p></blockquote><ul dir="ltr"><li dir="ltr">☑ Draft</li><li dir="ltr">☐ Send</li></ul><pre dir="ltr"><code>if (a &lt; b) go();</code></pre>');
});

test('a table keeps its lines and its figures\' side, and a cell a spreadsheet would run stays words', () => {
 assert.equal(replyHtml('| Line | Rate |\n|---|---|\n| Autumn | 31% |\n| =SUM(A1) | - |'),
  `<table dir="ltr"${lines}><thead><tr><th dir="ltr">Line</th><th dir="ltr">Rate</th></tr></thead><tbody><tr><td dir="ltr">Autumn</td><td>31%</td></tr><tr><td>'=SUM(A1)</td><td>-</td></tr></tbody></table>`);
 assert.match(replyHtml('| Day | Sent |\n|---|---:|\n| Mon | 900 |'), /<th dir="ltr" align="right">Sent<\/th>.*<td align="right">900<\/td>/);
});

test('Arabic words go out right to left, their figures at the left', () => {
 assert.equal(replyHtml('## خطة الإطلاق\n\nنبدأ يوم **الأحد**.'), '<h2 dir="rtl">خطة الإطلاق</h2><p dir="rtl">نبدأ يوم <strong>الأحد</strong>.</p>');
 assert.match(replyHtml('| اليوم | العدد |\n|---|---:|\n| الأحد | 900 |'), /^<table dir="rtl".*<td align="left">900<\/td>/);
});

test('HTML a reply holds stays words, a link leads to the web or an address alone, and a file\'s path is not told', () => {
 assert.equal(replyHtml('<img src=x onerror=go()> [a](javascript:go()) [report](/opt/data/report.pdf) [plan](plan.md) ![pic](https://example.com/p.png)'),
  '<p dir="ltr">&lt;img src=x onerror=go()&gt; a report plan pic</p>');
 assert.equal(replyHtml('[mail](mailto:maya@example.com)'), '<p dir="ltr"><a href="mailto:maya@example.com">mail</a></p>');
 assert.equal(replyHtml('[a"b](https://example.com/"onclick="go())').includes('"onclick'), false);
});

test('a Markdown file and a whole CSV go out as they are drawn, any other file as its words alone', () => {
 assert.equal(fileHtml('brief.MD', '# Brief'), '<h2 dir="ltr">Brief</h2>');
 const costs = fileHtml('costs.csv', `month,spend\n${Array.from({ length: 40 }, (_, at) => `m${at},${at}`).join('\n')}`);
 assert.equal(costs.match(/<tr>/g).length, 41);
 assert.match(costs, /^<table dir="ltr" border.*<thead><tr><th dir="ltr">month<\/th>/);
 assert.equal(fileHtml('notes.txt', '# Notes'), '');
 assert.equal(fileHtml('page.html', '<b>a</b>'), '');
});
