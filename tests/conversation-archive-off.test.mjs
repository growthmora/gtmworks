import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { conversationArchiveColumns, conversationArchiveFunctions, namedIn, productCode, productFiles, withoutComments } from './switched-off.mjs';
import { workerLoops } from '../scripts/register.mjs';

// #1098 (spec #1089, ADR 0036 item 3): a Conversation's archived mark is its Engine session's own, written at the click,
// and gtmworks keeps no copy of it. No product code reads or writes the five columns that held gtmworks's copy and the
// worker's carrying of it (conversations.archived_at, archived_by, session_archived, session_mark_after and
// session_missing_since), or names the six functions that wrote the copy and carried it. Who archived and when is the
// Activity log's (conversation_archives). The columns and functions stay, untouched, until their removal spec drops them
// (ADR 0036 item 6); the previous release still calls the functions (ADR 0023), and nothing here drops them.
// Every other table that has an archived_at or archived_by is switched off (the old board, Channels), so the two names
// are found anywhere in product code.

const archiveNames = (text, file) => namedIn([...conversationArchiveColumns.conversations, ...conversationArchiveFunctions], withoutComments(text, file));

test('the check finds the archive mark\'s columns and functions named in code, and passes a name that only holds one', () => {
 assert.deepEqual(archiveNames("const {data}=await db.from('conversations').select('id,archived_at').eq('id',id);\nawait db.rpc('archive_conversations',{c,chats});"),
  [{ name: 'archived_at', line: 1 }, { name: 'archive_conversations', line: 2 }]);
 assert.deepEqual(archiveNames("db.rpc('conversation_sessions_to_mark',{})\nrow.session_mark_after; row.archived_by\nawait db.rpc('restore_conversations',{c,chats})"),
  [{ name: 'conversation_sessions_to_mark', line: 1 }, { name: 'archived_by', line: 2 }, { name: 'session_mark_after', line: 2 }, { name: 'restore_conversations', line: 3 }]);
 // An address in a string before a call is not a comment: the call after it is still found.
 assert.deepEqual(archiveNames('const url = "https://example.test"; db.rpc("archive_conversations", {});'), [{ name: 'archive_conversations', line: 1 }]);
 // A regex literal is not a comment or a string either: its `//` hides nothing, and its lone quote opens no string (#1198).
 assert.deepEqual(archiveNames("const r=/\\/\\//; db.rpc('archive_conversations')"), [{ name: 'archive_conversations', line: 1 }]);
 assert.deepEqual(archiveNames('const r=/"/; s="http://x"; db.rpc(\'archive_conversations\')'), [{ name: 'archive_conversations', line: 1 }]);
 assert.deepEqual(archiveNames("const r=/[/'\"]/g; s='http://x'; db.rpc('archive_conversations')"), [{ name: 'archive_conversations', line: 1 }]);
 assert.deepEqual(archiveNames("if (ok) /\\/\\//.test(s); db.rpc('archive_conversations')"), [{ name: 'archive_conversations', line: 1 }]);
 // A `/*` inside a regex literal opens no comment.
 assert.deepEqual(archiveNames("if (ok) /[/*]/.test(s);\ndb.rpc('archive_conversations')"), [{ name: 'archive_conversations', line: 2 }]);
 // A template literal nested in another's `${…}` ends where it ends: the comment after it is blanked, the call kept.
 assert.deepEqual(archiveNames("const u=`/a/${f(`/b/${c}`)}/'`; // archived_at\ndb.rpc('archive_conversations')"), [{ name: 'archive_conversations', line: 2 }]);
 // A division after `++` is not a regex literal: the strings after it stay strings.
 assert.deepEqual(archiveNames('a++ / 2; u = "x/y"; v = "//"; db.rpc("archive_conversations")'), [{ name: 'archive_conversations', line: 1 }]);
 // A division is not a regex literal, and a comment after it is still blanked.
 assert.deepEqual(archiveNames("const half=total/2; // archive_conversations of a row\nconst rate=(a)/b; /* archived_at */"), []);
 // JSX text is text: its apostrophe opens no string, and its `//` is no comment (#1291).
 assert.deepEqual(archiveNames("<p>Don't miss it</p>; s='http://x'; db.rpc('archive_conversations')"), [{ name: 'archive_conversations', line: 1 }]);
 assert.deepEqual(archiveNames("const a = <p>see http://x</p>;\ndb.rpc('archive_conversations') // archived_at"), [{ name: 'archive_conversations', line: 2 }]);
 // A comment inside JSX, in braces or a tag, is still blanked.
 assert.deepEqual(archiveNames("const a = <p>{/* archived_at */}<b /* archive_conversations */ x={1} /></p>;"), []);
 // A `.ts` file is read without JSX: its `<T>value` is a cast, and the comment after it is blanked.
 assert.deepEqual(archiveNames("const a = <T>b; // archived_at\ndb.rpc('archive_conversations')", 'x.ts'), [{ name: 'archive_conversations', line: 2 }]);
 assert.throws(() => archiveNames('const a = (;', 'x.ts'), /x\.ts does not parse/);
 // The Engine's own flag, a word that only ends in a name, and a comment are not the columns.
 assert.deepEqual(archiveNames("set_session_archived(); session.archived; log_conversations_archived; // archived_at of a row"), []);
});

test('no product code reads the Conversation\'s own archive mark or names the functions that carried it (#1098)', () => {
 const found = productFiles(productCode).flatMap(file => archiveNames(readFileSync(file, 'utf8'), file).map(({ name, line }) => `${file}:${line} ${name}`));
 assert.deepEqual(found, []);
});

test('the worker starts no loop that carries an archive mark to the Engine (#1098)', () => {
 const loops = workerLoops(readFileSync('worker/index.mjs', 'utf8'));
 assert.ok(loops.length > 0, 'the worker\'s loops are read');
 assert.ok(!loops.includes('Conversation archive marks'), 'the worker starts no archive loop');
 assert.doesNotMatch(readFileSync('worker/index.mjs', 'utf8'), /conversation-archive|markConversationSessions/);
});

test('the five columns are still made by the schema, and the previous release\'s six functions stay', () => {
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 const body = schema.match(/^CREATE TABLE public\.conversations \(([\s\S]*?)^\);/m)?.[1] || '';
 for (const name of conversationArchiveColumns.conversations) assert.match(body, new RegExp(`^\\s+${name} `, 'm'), `conversations.${name}`);
 for (const name of conversationArchiveFunctions) assert.match(schema, new RegExp(`^CREATE FUNCTION public\\.${name}\\(`, 'm'), name);
});

// The ticket's two steps drop nothing and delete no row.
test('the first step and the cutover of #1098 drop no table, column or function and delete no row', () => {
 const names = readdirSync('supabase/migrations').filter(name => /_conversation_archive_in_engine(?:_cutover)?(?:\.verify)?\.sql$/.test(name));
 assert.equal(names.length, 4, 'the first step, the cutover and their verify files are read');
 for (const name of names) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+(?:table|function|column)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:delete\s+from|truncate)\b/i, name);
 }
});
