import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Spec #935, #937: a Company-wide setting is applied, not stored. The Fallback model lives only in each Agent's profile
// in the Engine: no product code reads or writes the Company's stored choice, the function that kept it, or the
// worker's list that copied it into every profile. The table, its rows and the two functions stay, untouched, until
// Omar removes them himself in the removal spec (ADR 0036 item 6); this list is the one that spec reads.
const oldFallbackModelNames = ['company_fallback_models', 'set_company_fallback_model', 'fallback_model_work'];

// The product: what the install runs for a person or an Agent. Tests, fixtures, the install proof and migrations are not.
const product = ['app', 'components', 'lib', 'worker', 'middleware.ts', 'instrumentation.ts', 'server.js', 'scripts/web-server.mjs'];
const code = /\.(?:[cm]?[jt]sx?|py)$/;
function* files(path) {
 if (!existsSync(path)) return;
 if (!statSync(path).isDirectory()) { if (code.test(path)) yield path; return; }
 for (const name of readdirSync(path)) yield* files(join(path, name));
}

/** Every place a text names the stored Fallback model, as `name` and its line. @param {string} text */
const namedOld = text => text.split('\n').flatMap((line, at) =>
 oldFallbackModelNames.filter(name => new RegExp(`\\b${name}\\b`).test(line)).map(name => ({ name, line: at + 1 })));
/** @param {string[]} roots */
const foundIn = roots => roots.flatMap(root => [...files(root)].flatMap(file => namedOld(readFileSync(file, 'utf8')).map(({ name, line }) => `${file}:${line} ${name}`)));

test('the check finds the stored Fallback model named in code, and passes code that names none', () => {
 assert.deepEqual(namedOld("const {data}=await db.from('company_fallback_models').select('provider,model');"), [{ name: 'company_fallback_models', line: 1 }]);
 assert.deepEqual(namedOld("a\nawait db.rpc('set_company_fallback_model',{c})\ndb.rpc('fallback_model_work')"),
  [{ name: 'set_company_fallback_model', line: 2 }, { name: 'fallback_model_work', line: 3 }]);
 assert.deepEqual(namedOld("db.rpc('record_fallback_move'); writeFallbackChain(); // company_fallback_modelsX"), []);
});

test('no product code names the stored Fallback model (#937)', () => {
 assert.deepEqual(foundIn(product), []);
});

// The migrations of #937 drop no table or function and delete no row of the stored choice.
const first = '20270502000000';
const ticketMigrations = () => readdirSync('supabase/migrations').filter(name => name.endsWith('.sql') && name.slice(0, 14) >= first);
test('the Fallback model\'s migrations drop nothing and delete no row of the stored choice', () => {
 assert.ok(ticketMigrations().includes('20270502000000_fallback_model_applied.sql'), 'the ticket\'s own migration is read');
 for (const name of ticketMigrations()) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+(?:table|function)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:delete\s+from|truncate(?:\s+table)?|update|alter\s+table)\s+(?:only\s+)?(?:public\.)?company_fallback_models\b/i, name);
 }
});
