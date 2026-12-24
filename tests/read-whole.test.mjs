import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { readByIds, readWhole, restRows } from '../lib/read-whole.mjs';

// A list the database answers a page of, as PostgREST does: at most `most` rows, and no word that there are more.
const answering = (list, asked = []) => () => ({ range: async (from, to) => { asked.push([from, to]); return { data: list.slice(from, to + 1), error: null }; } });

test('a list longer than one answer is read to its last row, and one that fills its last page exactly is asked once more', async () => {
 const asked = [];
 assert.deepEqual(await readWhole(answering([1, 2, 3, 4, 5], asked), 2), { data: [1, 2, 3, 4, 5], error: null });
 assert.deepEqual(asked, [[0, 1], [2, 3], [4, 5]]);
 assert.deepEqual(await readWhole(answering([1, 2, 3, 4]), 2), { data: [1, 2, 3, 4], error: null });
 assert.deepEqual(await readWhole(answering([]), 2), { data: [], error: null });
});

test('a page the database refuses is a list that was not read, never the part before it', async () => {
 const refused = { message: 'permission denied' };
 const query = () => ({ range: async from => from ? { data: null, error: refused } : { data: [1, 2], error: null } });
 assert.deepEqual(await readWhole(query, 2), { data: null, error: refused });
});

test('one page is as long as the longest answer the database gives', () => {
 assert.equal(restRows, Number(/^max_rows\s*=\s*(\d+)/m.exec(readFileSync('supabase/config.toml', 'utf8'))[1]));
});

// The tables one Company cannot fill past one answer: a row for each of its people, its Agents or its Providers, or for
// each Company of a person. Any other list a read asks for whole must say where it stops.
const small = new Set(['companies', 'members', 'people', 'hermes_agents', 'agent_looks', 'provider_order', 'company_app_sign_ins',
 'member_invitations', 'outside_assistant_uses']);
// Reads that may stop unsaid, each with its reason. This list only shrinks.
const known = new Map([
 ['app/conversation-archive-actions.ts conversations', "a person's pinned Conversations, which they pin one by one"],
 ['lib/approval-queue.ts waiting_items', 'the fallback of company_page_reads, which reads them all'],
 ['lib/conversation-writers.mjs conversation_writers', "the writers of one page's messages, asked by their rows"],
]);
// What ends a read: a limit or a page it names, one row, a count alone, or the ids it was given.
const ends = /\.(?:limit|range|single|maybeSingle|insert|update|upsert|delete)\(|\.in\('(?:\w+_)?id'|\bhead\s*:/;

/** Each read of a table's rows that names no end, as `<file> <table>`. @param {string} file @param {string} text */
function endless(file, text) {
 const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : file.endsWith('ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
 const found = [];
 const visit = node => {
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'from'
   && node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])) {
   let whole = node;
   while (ts.isPropertyAccessExpression(whole.parent) || (ts.isCallExpression(whole.parent) && whole.parent.expression === whole)) whole = whole.parent;
   if (/\.select\(/.test(whole.getText()) && !ends.test(whole.getText()) && !endedLater(whole, text)) found.push(`${file} ${node.arguments[0].text}`);
  }
  ts.forEachChild(node, visit);
 };
 visit(source);
 return found;
}
// A read made by a function readWhole is given, or kept under a name that is ended where it is used.
function endedLater(read, text) {
 for (let at = read.parent; at; at = at.parent) {
  if (ts.isCallExpression(at) && /^(?:readWhole|every)$/.test(at.expression.getText())) return true;
  if (ts.isVariableDeclaration(at) && ts.isIdentifier(at.name)) return new RegExp(`\\b${at.name.text}\\b[^;]*${ends.source}`).test(text.slice(at.end));
  if (ts.isBlock(at) || ts.isAwaitExpression(at)) return false;
 }
 return false;
}

test('no read asks for a whole list that may be longer than one answer, except to its end', () => {
 assert.deepEqual(endless('a.ts', "const { data } = await db.from('company_log').select('id').eq('company_id', c);"), ['a.ts company_log'], 'a read cut unsaid is found');
 assert.deepEqual(endless('a.ts', "const { data } = await readWhole(() => db.from('company_log').select('id').order('id'));"), []);
 assert.deepEqual(endless('a.ts', "let query = db.from('company_log').select('id'); if (p) query = query.eq('p', p); await query.order('id').limit(5);"), []);
 const files = execFileSync('git', ['ls-files', 'app', 'lib', 'worker', 'components'], { encoding: 'utf8' }).split('\n').filter(file => /\.(?:ts|tsx|mjs)$/.test(file) && !file.endsWith('.d.ts') && !file.endsWith('.d.mts'));
 const reads = files.flatMap(file => { const text = readFileSync(file, 'utf8'); return text.includes('.from(') ? endless(file, text) : []; });
 assert.deepEqual(reads.filter(read => !small.has(read.split(' ')[1]) && !known.has(read)), [],
  'these reads stop at 1,000 rows and nothing says so: read them with readWhole (lib/read-whole.mjs), or name a limit and say on the screen that the list is cut');
 assert.deepEqual([...known.keys()].filter(read => !reads.includes(read)), [], 'a read that ends now leaves the list');
});

test('the rows many ids name are asked for a part at a time, so no address is longer than the gateway takes', async () => {
 const asked = []; const query = async part => { asked.push(part); return { data: part.filter(id => id !== 'c').map(id => ({ id })), error: null }; };
 assert.deepEqual(await readByIds([...'abcde'], query, 2), { data: [{ id: 'a' }, { id: 'b' }, { id: 'd' }, { id: 'e' }], error: null });
 assert.deepEqual(asked, [['a', 'b'], ['c', 'd'], ['e']]);
 assert.deepEqual(await readByIds([...'abc'], async part => part.includes('c') ? { data: null, error: 'refused' } : { data: [], error: null }, 2), { data: null, error: 'refused' });
});
