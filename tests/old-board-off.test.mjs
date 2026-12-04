import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { namedIn, oldCardTables, productCode, productFiles } from './switched-off.mjs';

// Spec #831, #846: the board is the Engine's own Kanban board, and the old board is switched off. No product code reads
// or writes the old Card tables (listed in tests/switched-off.mjs). They were dropped after a checked backup by
// 20270609000001_old_board_dropped_cutover.sql (spec #1290, #1296; ADR 0036 item 6), and this check stays so no product
// code names them again.

/** @param {string} text */
const namedTables = text => namedIn(oldCardTables, text);

test('the check finds an old Card table named in code, and passes code that names none', () => {
 assert.deepEqual(namedTables("const {data}=await db.from('work_cards').select('id');"), [{ name: 'work_cards', line: 1 }]);
 assert.deepEqual(namedTables("a\ndb.rpc('x').select('approval_steps(id)')"), [{ name: 'approval_steps', line: 2 }]);
 assert.deepEqual(namedTables("db.from('kanban_cards').select('task_id'); // a work_card's id"), []);
});

test('no product code names an old Card table (#846)', () => {
 const found = productFiles(productCode).flatMap(file => namedTables(readFileSync(file, 'utf8')).map(({ name, line }) => `${file}:${line} ${name}`));
 assert.deepEqual(found, []);
});

// The migrations of spec #831 (from its first, the Run's board brief) drop no table and delete no row of the old board,
// up to the cutover of spec #1290 that drops them.
const first = '20270420084400';
const dropped = '20270609000001_old_board_dropped_cutover.sql';
const specMigrations = () => readdirSync('supabase/migrations').filter(name => name.endsWith('.sql') && name.slice(0, 14) >= first && name < dropped);
test('the board spec\'s migrations drop no table and delete no row of the old board', () => {
 assert.ok(specMigrations().includes('20270421000000_kanban_cards.sql'), 'the spec\'s own migration is read');
 for (const name of specMigrations()) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+table\b/i, name);
  for (const table of oldCardTables) {
   assert.doesNotMatch(sql, new RegExp(`\\b(?:delete\\s+from|truncate(?:\\s+table)?)\\s+(?:only\\s+)?(?:public\\.)?${table}\\b`, 'i'), `${name}: ${table}`);
   assert.doesNotMatch(sql, new RegExp(`\\b(?:update|alter\\s+table)\\s+(?:only\\s+)?(?:public\\.)?${table}\\b`, 'i'), `${name}: ${table}`);
  }
 }
});

test('the old Card tables are gone from the schema, dropped by one cutover that backs up first (#1296)', () => {
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 assert.deepEqual(oldCardTables.filter(table => new RegExp(`^CREATE TABLE public\\.${table} \\(`, 'm').test(schema)), []);
 const sql = readFileSync(`supabase/migrations/${dropped}`, 'utf8');
 assert.equal(sql.split('\n')[0], '-- drops tables');
 const tables = /drop table ([^;]+);/.exec(sql)?.[1].split(',').map(name => name.trim().replace(/^public\./, '')).sort();
 assert.deepEqual(tables, [...oldCardTables].sort());
});

test('the database test that nothing names the old board lists every table and function the cutover drops (#1296)', () => {
 const sql = readFileSync(`supabase/migrations/${dropped}`, 'utf8').replace(/--[^\n]*/g, '');
 const functions = [...sql.matchAll(/^drop function\s([^;]+);/gm)].flatMap(match => [...match[1].matchAll(/public\.(\w+)\(/g)].map(name => name[1]));
 assert.ok(functions.includes('work_stage_place') && functions.includes('board_cards'), 'the cutover\'s functions are read');
 const test = readFileSync('supabase/tests/old_board_dropped.sql', 'utf8');
 const listed = [...(/select unnest\(array\[([\s\S]*?)\]\);/.exec(test)?.[1] || '').matchAll(/'(\w+)'/g)].map(match => match[1]);
 assert.deepEqual([...listed].sort(), [...new Set([...oldCardTables, ...functions])].sort());
});
