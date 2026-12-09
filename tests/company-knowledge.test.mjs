import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { knowledgeBlocks, knowledgeCharacters, knowledgeEnter, knowledgeLimit, knowledgePagesOf, knowledgeParts, pickPart } from '../lib/company-knowledge.mjs';
import { i18n } from '../lib/i18n.mjs';

// The Company knowledge (#27): five parts in one order, each with a title in both languages, and a part's text read as
// paragraphs and bullets.
test('the app and the database know the same parts, in the same order', () => {
 const sql = readdirSync('supabase/migrations').filter(name => !name.endsWith('.verify.sql')).sort().map(name => readFileSync(`supabase/migrations/${name}`, 'utf8')).filter(text => text.includes('function public.company_knowledge_parts')).at(-1);
 const listed = sql?.match(/function public\.company_knowledge_parts\(\)[^$]*\$\$\s*select array\[([^\]]*)\]/)?.[1];
 assert.deepEqual(listed?.split(',').map(part => part.trim().replace(/^'|'$/g, '')), knowledgeParts.map(([part]) => part));
 assert.deepEqual(knowledgeParts.map(([part]) => part), ['voice', 'audience', 'products', 'banned', 'decisions']);
 for (const language of ['en', 'ar']) for (const [, title] of knowledgeParts) assert.ok(i18n(language).t(title), `${language} ${title}`);
});

// #1927: the count under the editor and the database's refusal are one limit.
test('the page limit the editor counts against is the one the database refuses at', () => {
 const sql = readdirSync('supabase/migrations').filter(name => !name.endsWith('.verify.sql')).sort().map(name => readFileSync(`supabase/migrations/${name}`, 'utf8')).filter(text => text.includes('function public.check_company_knowledge')).at(-1);
 assert.equal(Number(sql?.match(/length\(kept\)\s*>\s*(\d+)/)?.[1]), knowledgeLimit);
 assert.equal(knowledgeLimit, 20000);
});

// The database trims the four characters btrim names, not every Unicode space, and length() counts characters, so an
// emoji is one and a non-breaking space at either end stays.
test('a page is counted as the database counts it', () => {
 assert.equal(knowledgeCharacters('\n\t  We talk like a colleague.  \r\n'), 25);
 assert.equal(knowledgeCharacters('😀😀'), 2);
 assert.equal(knowledgeCharacters('\u00a0x\u00a0'), 3);
 assert.equal(knowledgeCharacters(undefined), 0);
});

// #1927 review: the editor counts on every draft render, so a long run of spaces inside the page costs one pass, not
// a retry from each of them.
test('a long run of spaces is read in time', () => {
 const started = performance.now();
 assert.equal(knowledgeCharacters('x' + ' '.repeat(40000) + 'x'), 40002);
 assert.equal(knowledgeCharacters(' '.repeat(40000) + 'x' + ' '.repeat(40000)), 1);
 assert.ok(performance.now() - started < 200, `${performance.now() - started} ms`);
});

// #2064: the pages a reply is given are the pages that hold text, in the pages' order, whatever order the Skill kept them.
test('the pages that hold text are the pages a reply was given, in their order', () => {
 assert.deepEqual(knowledgePagesOf({ products: 'A workshop.', voice: 'Warm.' }), ['voice', 'products']);
 assert.deepEqual(knowledgePagesOf({ decisions: 'One.', products: 'A workshop.' }), ['products', 'decisions']);
 assert.deepEqual(knowledgePagesOf({}), []);
 assert.deepEqual(knowledgePagesOf(null), []);
 assert.deepEqual(knowledgePagesOf(undefined), []);
});

test('a part asked for by its key is shown, and anything else shows the brand voice', () => {
 assert.equal(pickPart('banned'), 'banned');
 for (const other of [undefined, '', 'memory', 'Voice', ['banned']]) assert.equal(pickPart(other), 'voice', String(other));
});

// #2069: Enter on a "•" line starts the next "• " line, so a new item looks like the ones above it; Enter on a line
// that holds only the bullet ends the list. Anything else is the browser's own Enter, and the saved text is untouched.
test('Enter on a "•" line starts the next "• " line, and on a line of only the bullet it ends the list', () => {
 // What the editor does with the rule: put `insert` in place of [from, to), the caret after it.
 const enter = (text, caret) => {
  const edit = knowledgeEnter(text, caret);
  return edit ? { text: text.slice(0, edit.from) + edit.insert + text.slice(edit.to), caret: edit.from + edit.insert.length } : null;
 };
 // At the end of a line, and in its middle: the rest of the line moves behind the new "• ".
 assert.deepEqual(enter('• a', 3), { text: '• a\n• ', caret: 6 });
 assert.deepEqual(enter('• abcd', 4), { text: '• ab\n• cd', caret: 7 });
 assert.deepEqual(enter('Lead\n• Egyptian ads', 10), { text: 'Lead\n• Egy\n• ptian ads', caret: 13 });
 // Leading spaces before the bullet are allowed; the new bullet starts at the line's start.
 assert.deepEqual(enter('  • a', 5), { text: '  • a\n• ', caret: 8 });
 // A caret before the bullet is the browser's own Enter: the line above stays empty and the bullet is not doubled.
 assert.equal(enter('• a', 0), null);
 assert.equal(enter('  • a', 2), null);
 // A line that holds only the bullet loses it and leaves an empty line, wherever the caret stands on it.
 assert.deepEqual(enter('• a\n•', 4), { text: '• a\n', caret: 4 });
 assert.deepEqual(enter('• a\n• ', 6), { text: '• a\n', caret: 4 });
 assert.deepEqual(enter('• a\n  •  ', 9), { text: '• a\n', caret: 4 });
 assert.deepEqual(enter('• \n• b', 1), { text: '\n• b', caret: 0 });
 // A plain line, a dash line and a bullet that is not at the line's start are left to the browser.
 for (const [text, caret] of [['plain', 5], ['- a', 3], ['- dash\nplain', 11], ['a • b', 5], ['', 0]]) assert.equal(enter(text, caret), null, JSON.stringify(text));
});

test('a part\'s text reads as paragraphs, and lines starting with a bullet or a dash as one list while they follow each other', () => {
 assert.deepEqual(knowledgeBlocks('  We talk like a colleague.  \n• Egyptian ads in Egyptian Arabic\n-   Saudi ads lightly Saudi\r\n\n\nPrices follow the course page.\n• No emojis\n'), [
  { kind: 'p', text: 'We talk like a colleague.' },
  { kind: 'ul', items: ['Egyptian ads in Egyptian Arabic', 'Saudi ads lightly Saudi'] },
  { kind: 'p', text: 'Prices follow the course page.' },
  { kind: 'ul', items: ['No emojis'] },
 ]);
 assert.deepEqual(knowledgeBlocks(' \n '), []);
});
