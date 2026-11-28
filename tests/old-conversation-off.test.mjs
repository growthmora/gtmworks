import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { namedIn, productCode, productFiles } from './switched-off.mjs';

// Spec #864, #883: a Conversation's messages are kept in the Engine only, and the old Conversation record is switched
// off. No product code reads or writes its stored messages and files, its queued turns, its Run notes, reservations and
// resets, or its Run ends; the tables stay, untouched, until Omar removes them himself (ADR 0033 item 9). Channels are
// switched off too (spec #921), and tests/channels-off.test.mjs keeps their tables out of the product.
const oldConversationTables = ['conversation_messages', 'conversation_attachments', 'conversation_queued_turns',
 'conversation_notes', 'conversation_run_notes', 'conversation_run_reservations', 'conversation_run_resets',
 'conversation_run_ran_out', 'conversation_run_ends'];

/** Every place a text names an old Conversation table, as `table` and its line. @param {string} text */
const namedTables = text => namedIn(oldConversationTables, text).map(({ name, line }) => ({ table: name, line }));

test('the check finds an old Conversation table named in code, and passes code that names none', () => {
 assert.deepEqual(namedTables("const {data}=await db.from('conversation_messages').select('id');"), [{ table: 'conversation_messages', line: 1 }]);
 assert.deepEqual(namedTables("a\ndb.from('conversations').select('conversation_run_ends(run_id)')"), [{ table: 'conversation_run_ends', line: 2 }]);
 assert.deepEqual(namedTables("db.from('conversations').select('open_runs'); db.from('my_conversation_messages'); // conversation_messagesX"), []);
});

test('no product code names an old Conversation table (#883)', () => {
 const found = productFiles(productCode).flatMap(file => namedTables(readFileSync(file, 'utf8')).map(({ table, line }) => `${file}:${line} ${table}`));
 assert.deepEqual(found, []);
});

// The migrations of spec #864 (from its first, the lists from the Engine) drop no table and delete no row of the old
// record. Its cutover drops the Company switch of #876, a column of companies, and nothing of the old record.
const first = '20270425000000';
const specMigrations = () => readdirSync('supabase/migrations').filter(name => name.endsWith('.sql') && name.slice(0, 14) >= first);
test('the Conversation spec\'s migrations drop no table and delete no row of the old record', () => {
 assert.ok(specMigrations().includes('20270430000000_conversation_record_off.sql'), 'the switch-off\'s own migration is read');
 for (const name of specMigrations()) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+table\b/i, name);
  for (const table of oldConversationTables) {
   assert.doesNotMatch(sql, new RegExp(`\\b(?:delete\\s+from|truncate(?:\\s+table)?)\\s+(?:only\\s+)?(?:public\\.)?${table}\\b`, 'i'), `${name}: ${table}`);
   assert.doesNotMatch(sql, new RegExp(`\\b(?:update|alter\\s+table)\\s+(?:only\\s+)?(?:public\\.)?${table}\\b`, 'i'), `${name}: ${table}`);
  }
 }
});
