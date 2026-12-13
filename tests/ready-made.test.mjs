import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roleTemplates } from '../lib/role-templates.mjs';
import { appByKey } from '../lib/app-catalogue.mjs';

// The gallery (lib/ready-roles.ts) names each ready-made role from its own catalogue, keyed by the role's id. Every role
// needs its words in both languages, its English line is the job the Agent is then given (so the card promises what
// Lead makes), and no line names a role that does not exist. A new Agent's empty chat offers the general first sentence
// (#170): no Agent has a ready-made role since #1097, so no role has a sentence of its own.
const catalogue = language => JSON.parse(readFileSync(`lib/messages/ready-made.${language}.json`, 'utf8'));

test('every ready-made role has its name, line and category in both languages, a new Agent has the general sentence, and the English line is its job', () => {
 for (const language of ['en', 'ar']) {
  const text = catalogue(language);
  for (const [id, role] of Object.entries(roleTemplates)) {
   for (const key of [`role.${id}`, `line.${id}`, `category.${role.category}`]) assert.ok(text[key]?.trim(), `${language}: ${key}`);
  }
  assert.ok(text.exampleGeneral?.trim(), `${language}: exampleGeneral, for a new Agent`);
  const ids = new Set(Object.keys(roleTemplates));
  for (const key of Object.keys(text).filter(key => /^(role|line|hand|handAlone)\./.test(key))) assert.ok(ids.has(key.split('.')[1]), `${language}: ${key} names a ready-made role`);
 }
 const en = catalogue('en');
 for (const [id, role] of Object.entries(roleTemplates)) assert.equal(en[`line.${id}`], role.job, `${id}: the card's line is the job`);
});

// #2983 (played-user round 2026-12-12): 5 of the gallery's 8 tool tiles named an App no Company can connect as named
// (Google Search Console, WordPress, Google Ads, Google Sheets, GitHub), and the writer's card promised drafts in
// WordPress though the Agent made from it is told nothing of WordPress. A card shows a tile only for an App on Connect
// apps, named as Connect apps names it, and says the writer leaves each article as a draft for the person to publish.
test('every ready-made role\'s tool tile is an App on Connect apps, and no card promises WordPress', () => {
 const shown = Object.values(roleTemplates).flatMap(role => role.apps);
 for (const key of shown) assert.ok(appByKey(key) && key !== 'own', `${key} is on Connect apps`);
 assert.deepEqual([...new Set(shown.map(key => appByKey(key).name))], ['Meta Ads', 'Google Analytics'], 'named as Connect apps names them');
 assert.deepEqual(roleTemplates.writer.apps, []);
 for (const language of ['en', 'ar']) {
  const text = catalogue(language);
  for (const key of Object.keys(text).filter(key => /^(line|hand|handAlone)\./.test(key))) assert.doesNotMatch(text[key], /WordPress|GitHub|Search Console|Google (Ads|Sheets)/, `${language}: ${key}`);
  assert.doesNotMatch(text.searchHint, /WordPress/, `${language}: the search hint names a tool a card shows`);
 }
 assert.equal(catalogue('en')['line.writer'], 'Writes long-form articles on keywords people search for, and leaves each one as a draft for you to publish.');
 assert.equal(catalogue('en')['hand.writer'], 'It leaves each article as a draft, and you publish it.');
 assert.match(readFileSync('ROADMAP.md', 'utf8'), /An article writer \(leaves each article as a draft for you to publish\)/);
});
