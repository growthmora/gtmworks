import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { namedIn, oldConversationTables, productCode, productFiles } from './switched-off.mjs';

// Spec #864, #883: a Conversation's messages are kept in the Engine only, and the old Conversation record is switched
// off. No product code reads or writes its stored messages and files, its queued turns, its Run notes, reservations and
// resets, or its Run ends; the tables stay, untouched, until Omar removes them himself (ADR 0033 item 9). Channels are
// switched off too (spec #921), and tests/channels-off.test.mjs keeps their tables out of the product.
// The tables are listed in tests/switched-off.mjs.

/** @param {string} text */
const namedTables = text => namedIn(oldConversationTables, text);

test('the check finds an old Conversation table named in code, and passes code that names none', () => {
 assert.deepEqual(namedTables("const {data}=await db.from('conversation_messages').select('id');"), [{ name: 'conversation_messages', line: 1 }]);
 assert.deepEqual(namedTables("a\ndb.from('conversations').select('conversation_run_ends(run_id)')"), [{ name: 'conversation_run_ends', line: 2 }]);
 assert.deepEqual(namedTables("db.from('conversations').select('hermes_session_id'); db.from('my_conversation_messages'); // conversation_messagesX"), []);
});

test('no product code names an old Conversation table (#883)', () => {
 const found = productFiles(productCode).flatMap(file => namedTables(readFileSync(file, 'utf8')).map(({ name, line }) => `${file}:${line} ${name}`));
 assert.deepEqual(found, []);
});

// The migrations of spec #864 (from its first, the lists from the Engine) drop no table and delete no row of the old
// record. Its cutover drops the Company switch of #876, a column of companies, and nothing of the old record.
const first = '20270425000000';
const specMigrations = () => readdirSync('supabase/migrations').filter(name => name.endsWith('.sql') && name.slice(0, 14) >= first);
test('the Conversation spec\'s migrations drop no table and delete no row of the old record', () => {
 assert.ok(specMigrations().includes('20270430000000_conversation_record_off.sql'), 'the switch-off\'s own migration is read');
 for (const name of specMigrations()) {
  // What a migration runs, not the functions it makes: the old record's functions stay until Omar removes them (ADR 0033 item 9), and
  // one made again without a column that is going (#2317) names the tables it always did. A `do` block runs, so it stays read.
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '').replace(/\bcreate\s+(?:or\s+replace\s+)?function\b[\s\S]*?\$(\w*)\$[\s\S]*?\$\1\$/gi, '');
  // Another group's removal spec drops its own tables (#1296), never one of the old record's.
  const drops = [...sql.matchAll(/\bdrop\s+table\b([^;]*);/gi)].map(match => match[1]).join(' ');
  for (const table of oldConversationTables) {
   assert.doesNotMatch(drops, new RegExp(`\\b(?:public\\.)?${table}\\b`, 'i'), `${name} drops ${table}`);
   assert.doesNotMatch(sql, new RegExp(`\\b(?:delete\\s+from|truncate(?:\\s+table)?)\\s+(?:only\\s+)?(?:public\\.)?${table}\\b`, 'i'), `${name}: ${table}`);
   assert.doesNotMatch(sql, new RegExp(`\\b(?:update|alter\\s+table)\\s+(?:only\\s+)?(?:public\\.)?${table}\\b`, 'i'), `${name}: ${table}`);
  }
 }
});
