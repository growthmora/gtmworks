import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roleTemplates } from '../lib/role-templates.mjs';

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
