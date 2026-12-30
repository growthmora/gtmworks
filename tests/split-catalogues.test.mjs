import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { messages } from '../lib/i18n.mjs';

// Components with their own catalogue (kept out of the catalogue every route loads) translate through a local helper;
// every key they ask for is in their catalogue, so a typo fails here, not at render.
const owners = [
 ['app/member-note.tsx', 'member-note', /\bt\('([A-Za-z]+)'/g],
 ['app/member-note-actions.ts', 'member-note', /'(memberNote[A-Za-z]*)'/g],
 // The Conversation's parts (#1753): each that asks its strings directly reads the Conversation's own catalogue; a part
 // that only hands c/cb to a child (the first preview drawing StepsList, #4152) asks no key itself.
 ...readdirSync('app/conversation').filter(name => {
  if (!name.endsWith('.tsx')) return false;
  const source = readFileSync(`app/conversation/${name}`, 'utf8');
  return /=\s*useConversationText\(\)/.test(source) && /\bcb?\('[A-Za-z]+'/.test(source);
 }).map(name => [`app/conversation/${name}`, 'conversation', /\bcb?\('([A-Za-z]+)'/g]),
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
test('every key a split catalogue owner asks for is in its catalogue', () => {
 for (const [file, name, pattern] of owners) {
  const source = readFileSync(file, 'utf8');
  const keys = [...new Set([...source.matchAll(pattern)].map(match => match[1]))];
  assert.ok(keys.length > 0, `${file} uses its catalogue`);
  const catalogue = JSON.parse(readFileSync(`lib/messages/${name}.en.json`, 'utf8'));
  for (const key of keys) assert.ok(Object.hasOwn(catalogue, key), `${file}: ${key} in ${name}.en.json`);
 }
});
// A counted message (lib/i18n.mjs: counted) is asked by its base and held as its One, Two, Few and Many forms.
test('every counted message the bulk bar asks for has all four forms', () => {
 for (const file of ['app/board-bulk.tsx', 'app/c/[slug]/[[...section]]/board.tsx']) {
  const bases = [...new Set([...readFileSync(file, 'utf8').matchAll(/counted\('(bulk[A-Za-z]+)'/g)].map(match => match[1]))];
  const catalogue = JSON.parse(readFileSync('lib/messages/board-bulk.en.json', 'utf8'));
  for (const base of bases) for (const form of ['One', 'Two', 'Few', 'Many']) assert.ok(Object.hasOwn(catalogue, base + form), `${file}: ${base}${form} in board-bulk.en.json`);
 }
});
test('every counted message deleting asks for has all four forms', () => {
 const bases = [...new Set([...readFileSync('app/board-delete.tsx', 'utf8').matchAll(/counted\('(delete[A-Za-z]*)'/g)].map(match => match[1]))];
 assert.deepEqual(bases.sort(), ['deleteHeading', 'deleteLead', 'deleted']);
 const catalogue = JSON.parse(readFileSync('lib/messages/board-delete.en.json', 'utf8'));
 for (const base of bases) for (const form of ['One', 'Two', 'Few', 'Many']) assert.ok(Object.hasOwn(catalogue, base + form), `${base}${form} in board-delete.en.json`);
});
// The interface is English only (ADR 0070): a split catalogue is its English file, and a file in another language is refused.
test('the message check finds every split catalogue by its files, and refuses one in another language', async () => {
 const { splitCatalogueProblems } = await import('../scripts/check-i18n.mjs');
 const dir = mkdtempSync(join(tmpdir(), 'split-catalogues-'));
 try {
  writeFileSync(join(dir, 'fine.en.json'), JSON.stringify({ k: 'Hello {0}' }));
  writeFileSync(join(dir, 'empty.en.json'), JSON.stringify({ k: ' ' }));
  writeFileSync(join(dir, 'other.ar.json'), JSON.stringify({ k: 'Salut' }));
  writeFileSync(join(dir, 'broken.en.json'), 'null');
  const problems = splitCatalogueProblems(dir);
  assert.ok(!problems.some(problem => problem.startsWith('fine:')), problems.join('\n'));
  assert.ok(problems.includes('empty: en: missing or empty message k'), problems.join('\n'));
  assert.ok(problems.some(problem => /^other: .*other\.ar\.json is not English, and the interface is English only \(ADR 0070\)$/.test(problem)), problems.join('\n'));
  assert.ok(problems.some(problem => /^broken: .*broken\.en\.json holds no message catalogue$/.test(problem)), problems.join('\n'));
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
// The composer (app/conversation-composer.tsx) draws a send's refusal with the catalogue every company route loads, on
// every chat that sends (a Conversation, a new chat, a team chat), so every refusal the send route can answer is there,
// (#1120): one only a split catalogue holds crashed the page. Every key a refusal names there is a
// `conversation…` one, whether it is given to refuse(), in an answer, in a ternary or in the route's table of refusals.
test('every refusal a send can answer is in the catalogue every route loads', () => {
 const sources = ['app/api/conversations/route.ts', 'lib/conversation-send.ts', 'lib/conversation-start.mjs'];
 const keys = [...new Set(sources.flatMap(file => [...readFileSync(file, 'utf8').matchAll(/'(conversation[A-Z][A-Za-z]+)'/g)].map(match => match[1])))];
 assert.ok(keys.includes('conversationAgentMissing'), keys.join(', '));
 for (const key of keys) assert.ok(Object.hasOwn(messages, key), `${key} in the catalogue`);
});

// The words every route loads are one file per area (#2523, lib/messages/areas.mjs).
test('the area check fails a key two areas define, an empty word, a file the list lacks, a file in another language and a word `common` should not hold', async () => {
 const { areaProblems } = await import('../scripts/check-i18n.mjs');
 const dir = mkdtempSync(join(tmpdir(), 'areas-'));
 const area = (name, words) => { writeFileSync(join(dir, `${name}.en.json`), JSON.stringify(words)); return words; };
 try {
  const listed = {
   common: area('common', { save: 'Save', fresh: 'Fresh' }),
   board: area('board', { boardTitle: 'Board', saveAgain: 'Again' }),
   team: area('team', { teamTitle: 'Team', boardTitle: 'Board again' }),
   half: area('half', { halfTitle: 'Half', halfMore: '' }),
   gone: {},
  };
  area('unlisted', { unlistedTitle: 'Unlisted' });
  writeFileSync(join(dir, 'board.ar.json'), JSON.stringify({ boardTitle: 'Tableau' }));
  writeFileSync(join(dir, 'stray.json'), '{}');
  const problems = areaProblems(dir, listed, ['save']).join('\n');
  assert.match(problems, /boardTitle: defined in more than one area \(board, team\)/, problems);
  assert.match(problems, /half: en: missing or empty message halfMore/, problems);
  assert.match(problems, /unlisted: its file has no line in lib\/messages\/areas\.mjs/, problems);
  assert.match(problems, /gone: lib\/messages\/areas\.mjs lists an area with no file/, problems);
  assert.match(problems, /board: .*board\.ar\.json is not English, and the interface is English only \(ADR 0070\)/, problems);
  assert.match(problems, /common: fresh is not a word every screen says/, problems);
  assert.doesNotMatch(problems, /common: save/, problems);
  assert.match(problems, /stray\.json: an area's words are <area>\.en\.json/, problems);
  // An import of another area's file under a name is found, not trusted.
  const swapped = areaProblems(dir, { board: listed.team }, []).join('\n');
  assert.match(swapped, /board: lib\/messages\/areas\.mjs loads another file than .*board\.en\.json as its words/, swapped);
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('every area of the catalogue every route loads is one file with a line in the list, and no key is in two', async () => {
 const { areaProblems } = await import('../scripts/check-i18n.mjs');
 assert.deepEqual(areaProblems('lib/messages/areas', (await import('../lib/messages/areas.mjs')).areas, JSON.parse(readFileSync('scripts/i18n-common-keys.json', 'utf8'))), []);
});
// #4555: a decision's number is the developers' own and says nothing to the person reading, so it stays in the code's comments.
test('the message check refuses a word that names a decision by its ADR number', async () => {
 const { catalogueProblems } = await import('../scripts/check-i18n.mjs');
 for (const text of ['Bot Room: off (ADR 0037).', 'Held by ADR-0076', 'Held by ADR0076', 'Waits on the Engine, see ADR 76']) assert.deepEqual(catalogueProblems({ k: text }), ['en: k names an ADR, which means nothing to the person reading: say the fact, and keep the number in a code comment (#4555)'], text);
 assert.deepEqual(catalogueProblems({ k: 'Bot Room: off. Agents talk in the Team chat.' }), []);
});
test('add-messages puts a key in its area, refuses one another area defines, and starts an area with its line in the list', () => {
 // Run on a copy, so the real files stay as they are.
 const root = mkdtempSync(join(tmpdir(), 'add-messages-'));
 try {
  cpSync('lib/messages/areas.mjs', join(root, 'lib/messages/areas.mjs'), { recursive: true });
  cpSync('lib/messages/areas', join(root, 'lib/messages/areas'), { recursive: true });
  const run = (area, words) => {
   writeFileSync(join(root, 'in.json'), JSON.stringify(words));
   return execFileSync('node', [join(process.cwd(), 'scripts/add-messages.mjs'), area, 'in.json'], { cwd: root, stdio: 'pipe' });
  };
  const read = name => JSON.parse(readFileSync(join(root, `lib/messages/areas/${name}.en.json`), 'utf8'));
  run('zz-area', { zzNewKey: 'Hi {0}' });
  assert.deepEqual(read('zz-area'), { zzNewKey: 'Hi {0}' });
  assert.deepEqual(readdirSync(join(root, 'lib/messages/areas')).filter(file => file.startsWith('zz-area.')), ['zz-area.en.json'], 'one English file');
  run('zz-area', { zzNewKey: 'Hello {0}' });
  assert.equal(read('zz-area').zzNewKey, 'Hello {0}');
  const list = readFileSync(join(root, 'lib/messages/areas.mjs'), 'utf8');
  assert.match(list, /import zzArea from '\.\/areas\/zz-area\.en\.json'/);
  assert.match(list, /'zz-area': zzArea,\n\};\n$/);
  // A word given in more than English is refused: it is English words, as a string.
  assert.throws(() => run('zz-area', { zzPair: { en: 'Hi', ar: 'Salut' } }), /zzPair needs its English words, as a string/);
  // Another area's word is refused, and nothing is written; so is an area whose import would take another's name.
  const before = readFileSync(join(root, 'lib/messages/areas/common.en.json'), 'utf8');
  assert.throws(() => run('zz-area', { zzOther: 'Other', save: 'Keep' }), /save is a word of the common area, not zz-area/);
  const [boardKey] = Object.keys(read('board'));
  assert.throws(() => run('team', { [boardKey]: 'Again' }), new RegExp(`${boardKey} is a word of the board area, not team`));
  assert.throws(() => run('zz-v-2', { zzV2: 'A' }) && run('zz-v2', { zzV2b: 'B' }), /already has/);
  assert.equal(readFileSync(join(root, 'lib/messages/areas/common.en.json'), 'utf8'), before);
  assert.ok(!Object.hasOwn(read('zz-area'), 'zzOther'));
 } finally { rmSync(root, { recursive: true, force: true }); }
});
