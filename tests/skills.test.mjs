import test from 'node:test';
import assert from 'node:assert/strict';

test('the Skills page strings exist in both languages and stay out of the browser bundle', async () => {
 const { readFileSync, readdirSync } = await import('node:fs');
 const en = JSON.parse(readFileSync('lib/messages/skills.en.json', 'utf8')), ar = JSON.parse(readFileSync('lib/messages/skills.ar.json', 'utf8'));
 // The page's own words and the list's (#2039, skills-list.tsx), which the page gives it.
 const page = readFileSync('app/c/[slug]/[[...section]]/skills.tsx', 'utf8') + readFileSync('app/c/[slug]/[[...section]]/skills-list.tsx', 'utf8');
 assert.match(page, /groupWord=\{company:'groupCompany',team:'groupTeam',learned:'groupLearned',builtin:'groupBuiltin'\}/);
 for (const key of [...page.matchAll(/\bs\('([A-Za-z]+)'/g)].map(match => match[1]).concat(['groupCompany', 'groupTeam', 'groupLearned', 'groupBuiltin', 'skillProblemHeader', 'skillProblemShared', 'skillProblemNotOwn', 'skillProblemNotAllowed', 'skillProblemSecret'])) {
  assert.ok(en[key] && ar[key], `${key} in both languages`);
 }
 // The skills hub's words (#1259), drawn by app/skill-hub.tsx from the words the page gives it: every key it names, and
 // each trust, verdict and policy the Engine answers.
 const hub = readFileSync('app/skill-hub.tsx', 'utf8');
 const named = [...hub.matchAll(/\bs\('(hub[A-Za-z]+)'/g), ...hub.matchAll(/'(hubError[A-Za-z]+)'/g)].map(match => match[1]);
 for (const key of [...named, ...['builtin', 'trusted', 'community'].map(one => `hubTrust${one}`), ...['safe', 'caution', 'dangerous'].map(one => `hubVerdict${one}`), ...['One', 'Two', 'Few', 'Many'].map(one => `hubVerdictsafe${one}`), ...['allow', 'ask', 'block'].map(one => `hubPolicy${one}`)]) {
  assert.ok(en[key] && ar[key], `${key} in both languages`);
 }
 assert.ok(named.length > 30, 'the hub\'s words are read');
 // The list is handed its own words only (#2039): every key it names, and no other.
 const { listWordKeys } = await import('../lib/skills-page.mjs');
 const list = readFileSync('app/c/[slug]/[[...section]]/skills-list.tsx', 'utf8');
 assert.deepEqual(Object.keys(en).filter(key => list.includes(`'${key}'`)).sort(), [...listWordKeys].sort(), 'the list is given exactly the words it shows');
 const walk = directory => readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(`${directory}/${entry.name}`) : [`${directory}/${entry.name}`]);
 for (const file of [...walk('app'), ...walk('lib'), ...walk('components')].filter(file => /\.(tsx?|mjs)$/.test(file))) {
  const source = readFileSync(file, 'utf8');
  if (/^['"]use client['"]/.test(source)) assert.doesNotMatch(source, /messages\/skills\./, `${file} must not bundle the server-only strings`);
 }
});

test('every Skills control is at least 44px tall on a phone', async () => {
 const { readFileSync } = await import('node:fs');
 const page = readFileSync('app/c/[slug]/[[...section]]/skills.tsx', 'utf8');
 assert.equal(page.match(/className="panel agents-panel section-title"/g), null, 'each Skills panel carries skills-controls');
 assert.equal(page.match(/className="panel agents-panel section-title skills-controls"/g).length, 2);
 const phone = readFileSync('app/globals.css', 'utf8').split('@media(max-width:767px) {')[1].split('@media(prefers-reduced-motion')[0];
 assert.match(phone, /\.skills-controls button,\.skills-controls input\[type=file\] \{ min-height:44px; \}/);
});
