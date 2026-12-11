import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { knowledgeBlocks, knowledgeCharacters, knowledgeLimit, knowledgePagesOf, knowledgeParts, pickPart } from '../lib/company-knowledge.mjs';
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

test('a part\'s text reads as paragraphs, and lines starting with a bullet or a dash as one list while they follow each other', () => {
 assert.deepEqual(knowledgeBlocks('  We talk like a colleague.  \n• Egyptian ads in Egyptian Arabic\n-   Saudi ads lightly Saudi\r\n\n\nPrices follow the course page.\n• No emojis\n'), [
  { kind: 'p', text: 'We talk like a colleague.' },
  { kind: 'ul', items: ['Egyptian ads in Egyptian Arabic', 'Saudi ads lightly Saudi'] },
  { kind: 'p', text: 'Prices follow the course page.' },
  { kind: 'ul', items: ['No emojis'] },
 ]);
 assert.deepEqual(knowledgeBlocks(' \n '), []);
});
