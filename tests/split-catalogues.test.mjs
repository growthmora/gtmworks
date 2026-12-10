import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Components with their own catalogue (kept out of the catalogue every route loads) translate through a local helper;
// every key they ask for is in both of their catalogues, so a typo fails here, not at render.
const owners = [
 ['app/member-note.tsx', 'member-note', /\bt\('([A-Za-z]+)'/g],
 ['app/member-note-actions.ts', 'member-note', /'(memberNote[A-Za-z]*)'/g],
 // The Conversation's parts (#1753): each that reads its strings asks the Conversation's own catalogue.
 ...readdirSync('app/conversation').filter(name => name.endsWith('.tsx') && /=\s*useConversationText\(\)/.test(readFileSync(`app/conversation/${name}`, 'utf8'))).map(name => [`app/conversation/${name}`, 'conversation', /\bcb?\('([A-Za-z]+)'/g]),
 ['app/ready-made.tsx', 'ready-made', /\bt\('([A-Za-z]+)'/g],
 ['app/agent-card.tsx', 'agent-card', /\bcb?\('([A-Za-z]+)'/g],
 ['app/settings-apps-client.tsx', 'apps', /\bsay\('([A-Za-z]+)'/g],
 ['app/settings-apps.tsx', 'apps', /\btext\.([A-Za-z]+)\b/g],
 ['app/card-window.tsx', 'card-window', /\bc\('([A-Za-z]+)'/g],
 ['app/card-description.tsx', 'card-window', /\bc\('([A-Za-z]+)'/g],
 ['app/card-window-edit.tsx', 'card-window', /\bc\('([A-Za-z]+)'/g],
 // The bulk bar (#2160): its text helper `b`, and the keys its left line names by why.
 ['app/board-bulk.tsx', 'board-bulk', /\bb\('([A-Za-z]+)'/g],
 ['app/board-bulk.tsx', 'board-bulk', /'(bulkLeft[A-Za-z]+)'/g],
 ['app/c/[slug]/[[...section]]/board.tsx', 'board-bulk', /\bb\('([A-Za-z]+)'/g],
 // Deleting a Task for good (#2161): its text helper `d` (and the board's `dl`), and the keys its left line names by why.
 ['app/board-delete.tsx', 'board-delete', /\bd\('([A-Za-z]+)'/g],
 ['app/board-delete.tsx', 'board-delete', /'(deleteLeft[A-Za-z]+)'/g],
 ['app/c/[slug]/[[...section]]/board.tsx', 'board-delete', /\bdl\('([A-Za-z]+)'/g],
];
test('every key a split catalogue owner asks for is in its catalogue in both languages', () => {
 for (const [file, name, pattern] of owners) {
  const source = readFileSync(file, 'utf8');
  const keys = [...new Set([...source.matchAll(pattern)].map(match => match[1]))];
  assert.ok(keys.length > 0, `${file} uses its catalogue`);
  for (const language of ['en', 'ar']) {
   const catalogue = JSON.parse(readFileSync(`lib/messages/${name}.${language}.json`, 'utf8'));
   for (const key of keys) assert.ok(Object.hasOwn(catalogue, key), `${file}: ${key} in ${name}.${language}.json`);
  }
 }
});
// A counted message (lib/i18n.mjs: counted) is asked by its base and held as its One, Two, Few and Many forms.
test('every counted message the bulk bar asks for has all four forms in both languages', () => {
 for (const file of ['app/board-bulk.tsx', 'app/c/[slug]/[[...section]]/board.tsx']) {
  const bases = [...new Set([...readFileSync(file, 'utf8').matchAll(/counted\('(bulk[A-Za-z]+)'/g)].map(match => match[1]))];
  for (const language of ['en', 'ar']) {
   const catalogue = JSON.parse(readFileSync(`lib/messages/board-bulk.${language}.json`, 'utf8'));
   for (const base of bases) for (const form of ['One', 'Two', 'Few', 'Many']) assert.ok(Object.hasOwn(catalogue, base + form), `${file}: ${base}${form} in board-bulk.${language}.json`);
  }
 }
});
test('every counted message deleting asks for has all four forms in both languages', () => {
 const bases = [...new Set([...readFileSync('app/board-delete.tsx', 'utf8').matchAll(/counted\('(delete[A-Za-z]*)'/g)].map(match => match[1]))];
 assert.deepEqual(bases.sort(), ['deleteHeading', 'deleteLead', 'deleted']);
 for (const language of ['en', 'ar']) {
  const catalogue = JSON.parse(readFileSync(`lib/messages/board-delete.${language}.json`, 'utf8'));
  for (const base of bases) for (const form of ['One', 'Two', 'Few', 'Many']) assert.ok(Object.hasOwn(catalogue, base + form), `${base}${form} in board-delete.${language}.json`);
 }
});
test('the message check finds every split catalogue by its files, and needs both languages as message catalogues', async () => {
 const { splitCatalogueProblems } = await import('../scripts/check-i18n.mjs');
 const dir = mkdtempSync(join(tmpdir(), 'split-catalogues-'));
 try {
  writeFileSync(join(dir, 'pair.en.json'), JSON.stringify({ k: 'Hello {0}' }));
  writeFileSync(join(dir, 'pair.ar.json'), JSON.stringify({ k: 'أهلاً {1}' }));
  writeFileSync(join(dir, 'alone.en.json'), JSON.stringify({ k: 'Hello' }));
  writeFileSync(join(dir, 'broken.en.json'), JSON.stringify({ k: 'Hello' }));
  writeFileSync(join(dir, 'broken.ar.json'), 'null');
  const problems = splitCatalogueProblems(dir);
  assert.ok(problems.includes('pair: k: interpolation parameters differ'), problems.join('\n'));
  assert.ok(problems.some(problem => /^alone: a split catalogue needs both languages, and .*alone\.ar\.json is missing$/.test(problem)), problems.join('\n'));
  assert.ok(problems.some(problem => /^broken: .*broken\.ar\.json holds no message catalogue$/.test(problem)), problems.join('\n'));
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
// The composer (app/conversation-composer.tsx) draws a send's refusal with the catalogue every company route loads, on
// every chat that sends (a Conversation, a new chat, a team chat), so every refusal the send route can answer is there,
// in both languages (#1120): one only a split catalogue holds crashed the page. Every key a refusal names there is a
// `conversation…` one, whether it is given to refuse(), in an answer, in a ternary or in the route's table of refusals.
test('every refusal a send can answer is in the catalogue every route loads', () => {
 const sources = ['app/api/conversations/route.ts', 'lib/conversation-send.ts', 'lib/conversation-start.mjs'];
 const keys = [...new Set(sources.flatMap(file => [...readFileSync(file, 'utf8').matchAll(/'(conversation[A-Z][A-Za-z]+)'/g)].map(match => match[1])))];
 assert.ok(keys.includes('conversationAgentMissing'), keys.join(', '));
 for (const language of ['en', 'ar']) {
  const catalogue = JSON.parse(readFileSync(`lib/messages/${language}.json`, 'utf8'));
  for (const key of keys) assert.ok(Object.hasOwn(catalogue, key), `${key} in ${language}.json`);
 }
});
