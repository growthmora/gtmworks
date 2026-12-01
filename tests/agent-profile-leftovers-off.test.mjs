import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { leftoverFunctions, leftoverTables, namedIn, productCode, productFiles } from './switched-off.mjs';
import { readDatabase } from '../scripts/database-functions.mjs';

// #1099 (spec #1089): removing an Agent deletes its profile in the Engine, so no record keeps a removed Agent's profile.
// agent_profile_leftovers is switched off: no product code names it or the two functions that wrote and forgot it, its
// trigger is gone, and no function of the database reads it. The table stays with its rows until Omar removes it (ADR
// 0036 item 6), and the previous release's functions stay for it until the cutover (ADR 0023). The names are listed in
// tests/switched-off.mjs, where the register's check and the check of database functions read them too.

const named = text => namedIn([...leftoverTables, ...leftoverFunctions], text);

test('the check finds the table and its functions in code, and passes names that only hold one', () => {
 assert.deepEqual(named("db.from('agent_profile_leftovers').select('profile')"), [{ name: 'agent_profile_leftovers', line: 1 }]);
 assert.deepEqual(named("a\nawait service.rpc('forget_agent_profile_leftovers',{c})"), [{ name: 'forget_agent_profile_leftovers', line: 2 }]);
 assert.deepEqual(named("db.from('agent_profile_leftovers_seen'); keep_agent_profile_leftovers_x()"), []);
});

test('no product code names the table or its functions (#1099)', () => {
 const found = productFiles(productCode).flatMap(file => named(readFileSync(file, 'utf8')).map(({ name, line }) => `${file}:${line} ${name}`));
 assert.deepEqual(found, []);
});

test('the table is still made by the schema, its trigger is gone, and no function reads it', () => {
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 for (const table of leftoverTables) assert.match(schema, new RegExp(`^CREATE TABLE public\\.${table} \\(`, 'm'), table);
 assert.doesNotMatch(schema, /CREATE TRIGGER agent_profile_leftover\b/);
 const { functions } = readDatabase(schema);
 const readers = [...functions].filter(([name, bodies]) => !leftoverFunctions.includes(name) && /\bagent_profile_leftovers\b/.test(bodies.join('\n'))).map(([name]) => name);
 assert.deepEqual(readers, []);
});

test('the migrations of #1099, its first step and its cutover, drop no table and delete no row', () => {
 const names = readdirSync('supabase/migrations').filter(file => /_agent_removed_for_good(?:_cutover)?\.sql$/.test(file));
 assert.equal(names.length, 2, 'the first step and the cutover are read');
 for (const name of names) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+(?:table|column)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:delete\s+from|truncate|update)\s+(?:only\s+)?(?:public\.)?agent_profile_leftovers\b/i, name);
 }
});
