import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { roleAtLeast, roleOrder } from '../lib/member-roles.mjs';
import { roleOrder as tableOrder } from '../lib/route-permissions.mjs';

// "Is this Role at least that one" has one answer (#1081): the Roles from the weakest, and a Role reaches every one at
// or below its place. The route table reads the same order.
test('a Role is at least every Role at or below it, and no stronger one', () => {
 assert.deepEqual(roleOrder, ['viewer', 'contributor', 'manager', 'owner']);
 assert.equal(tableOrder, roleOrder);
 for (const [have, role] of roleOrder.entries()) for (const [need, required] of roleOrder.entries())
  assert.equal(roleAtLeast(role, required), have >= need, `${role} at least ${required}`);
});

test('an unknown Role, or an unknown requirement, is never allowed', () => {
 for (const odd of [undefined, null, '', 'Owner', 'admin', 'installOwner', 'public', 'signedIn', 0, {}, ['owner']]) {
  for (const role of roleOrder) {
   assert.equal(roleAtLeast(odd, role), false, `${String(odd)} at least ${role}`);
   assert.equal(roleAtLeast(role, odd), false, `${role} at least ${String(odd)}`);
  }
  assert.equal(roleAtLeast(odd, odd), false, `${String(odd)} at least itself`);
 }
});

// Screens and lib/ modules ask roleAtLeast, never compare a Role's name by hand. What stays is a fact about a row, an
// option or a value that is not the reader's Role; each is listed here with its reason, and a new one fails this test.
const kept = [
 ['app/c/[slug]/[[...section]]/actions.ts', "before?.role==='owner'", 'the last Administrator is not demoted or removed: the row changed is an Administrator'],
 ['app/c/[slug]/[[...section]]/actions.ts', "values.role!=='owner'", 'the last Administrator is not demoted: the Role the row is given'],
 ['app/c/[slug]/[[...section]]/members.tsx', "r!=='owner'", 'the Administrator option of the Role picker: an option, not the reader'],
 ['app/c/[slug]/[[...section]]/members.tsx', "member?.role==='owner'", 'the row being edited is an Administrator, so its Role picker keeps Administrator'],
 ['app/c/[slug]/[[...section]]/members.tsx', "m.role!=='owner'", 'the member row is not an Administrator'],
 ['app/team-table.tsx', "member.role!=='owner'", 'the team table: the row is not an Administrator'],
 ['app/team-table.tsx', "member.role==='owner'", 'the team table marks the Administrator row as seeing every Agent'],
 ['lib/agent-details.mjs', "member.role === 'owner'", 'another Member of the Company is an Administrator'],
 ['app/agent-empty-chat.tsx', "empty.reader==='owner'", "the empty chat's reader kind ('alone', 'owner', 'member'), not a Role"],
];
const names = '(owner|manager|contributor|viewer)';
const patterns = [
 new RegExp(`[\\w?.\\]\\)]*\\s*[!=]==?\\s*(['"])${names}\\1`, 'g'),
 new RegExp(`(['"])${names}\\1\\s*[!=]==?\\s*[\\w?.]+`, 'g'),
 new RegExp(`\\[\\s*(['"])${names}\\1[^\\]]*\\]\\s*\\.(includes|indexOf)\\(`, 'g'),
];
const sources = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
 const path = join(dir, entry.name);
 if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path);
 return /\.(ts|tsx|mjs|js)$/.test(entry.name) && !entry.name.endsWith('.d.mts') ? [path] : [];
});
const roleComparisons = (dirs = ['app', 'components', 'lib']) => dirs.flatMap(sources)
 .filter(file => file !== 'lib/member-roles.mjs')
 .flatMap(file => { const text = readFileSync(file, 'utf8'); return patterns.flatMap(pattern => [...text.matchAll(pattern)].map(([found]) => [file, found])); });

test('no Role is compared by its name outside lib/member-roles.mjs and the places kept', () => {
 const found = roleComparisons();
 const key = ([file, match]) => `${file}: ${match}`;
 const listed = new Set(kept.map(key));
 assert.deepEqual(found.map(key).filter(one => !listed.has(one)), [], 'ask roleAtLeast instead of comparing a Role by name');
 const seen = new Set(found.map(key));
 assert.deepEqual([...listed].filter(one => !seen.has(one)), [], 'a kept place no file has any more is taken off the list');
});
