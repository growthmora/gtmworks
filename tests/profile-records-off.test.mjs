import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { namedIn, productCode, productFiles } from './switched-off.mjs';

// #1057 (spec #1054): what is an Agent's own is written once, when its profile is made, and nothing confirms it. The
// records of what was written and confirmed on a profile, and of the shared space, are switched off: no product code
// names their flags or the work and record functions that kept them. The tables stay with their rows, because a part of
// each still names a profile for a function that stays (supabase/register.json says which, with the reason), and the
// previous release keeps calling the functions until a removal spec drops them (ADR 0023, ADR 0036 item 6). The install
// proof's update areas drive the previous release with its own columns, so they are no part of this check.
export const profileFlags = ['tools_confirmed', 'tools_pending', 'skills_shared'];
export const profileRecordFunctions = ['company_profile_work', 'agent_profile_work', 'shared_skills_work', 'record_shared_skills',
 'forget_shared_space', 'shared_skills_active'];
const names = [...profileFlags, ...profileRecordFunctions];
/** @param {string} text */
const named = text => namedIn(names, text);

test('the check finds a profile flag or a record function named in code, and passes names that only hold one', () => {
 assert.deepEqual(named("await db.rpc('shared_skills_work')"), [{ name: 'shared_skills_work', line: 1 }]);
 assert.deepEqual(named("a\nconfirmed:row.tools_confirmed===true"), [{ name: 'tools_confirmed', line: 2 }]);
 assert.deepEqual(named("db.from('company_profiles').select('skills_shared')"), [{ name: 'skills_shared', line: 1 }]);
 assert.deepEqual(named("db.rpc('company_profile_make_work'); const tools_pendingly=1; agent_profile_work_x()"), []);
});

test('each listed name is one the schema still makes, so nothing was dropped', () => {
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 for (const name of profileRecordFunctions) assert.match(schema, new RegExp(`^CREATE FUNCTION public\\.${name}\\(`, 'm'), name);
 for (const table of ['company_profiles', 'agent_profiles']) {
  const body = schema.match(new RegExp(`^CREATE TABLE public\\.${table} \\(([\\s\\S]*?)^\\);`, 'm'))?.[1] || '';
  for (const column of profileFlags) assert.match(body, new RegExp(`^\\s+${column} `, 'm'), `${table}.${column}`);
 }
 assert.match(schema, /^CREATE TABLE public\.company_shared_spaces \(/m);
});

test('no product code reads a profile\'s set-up flags or the functions that kept them (#1057)', () => {
 const found = productFiles(productCode).flatMap(file => named(readFileSync(file, 'utf8')).map(({ name, line }) => `${file}:${line} ${name}`));
 assert.deepEqual(found, []);
});

// The ticket's migrations drop nothing and delete no row.
test('the migrations of #1057, its first step and its cutover, drop no table, column or function and delete no row', () => {
 const names = readdirSync('supabase/migrations').filter(file => /_profiles_made_with_their_skills(?:_cutover)?\.sql$/.test(file));
 assert.equal(names.length, 2, 'the first step and the cutover are read');
 for (const name of names) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+(?:table|function|column)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:delete\s+from|truncate)\b/i, name);
 }
});
