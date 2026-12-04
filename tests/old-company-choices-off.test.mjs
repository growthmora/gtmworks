import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { storedChoiceNames, storedChoiceTables } from './switched-off.mjs';

// Spec #935: a Company-wide setting is applied, not stored, and this list is the one the removal spec reads (ADR 0036
// item 6). Each name stays in the database, untouched, with its rows, until Omar removes it himself there.
// - #937: the Fallback model lives only in each Agent's profile in the Engine: no product code reads or writes the
//   Company's stored choice, the function that kept it, or the worker's list that copied it into every profile.
// - #938: no Agent follows the Company for its default model or its learning mode: no product code reads or writes each
//   Agent's two stored choices (the columns on agent_profiles and company_profiles), the two functions that wrote them or
//   the one that listed the learning choices. company_agent_models still answers a model_choice column, unread.
// - #939: a model of a Provider has no switch: no product code reads the per-model switches or calls the function that
//   kept one.
// - #940: a Provider's name is kept beside its order and its switch: no product code reads or writes the old names table
//   or calls rename_provider, which the previous release calls and which now also writes the name beside the order.
// The names are listed in tests/switched-off.mjs.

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
 storedChoiceNames.filter(name => new RegExp(`\\b${name}\\b`).test(line)).map(name => ({ name, line: at + 1 })));
/** @param {string[]} roots */
const foundIn = roots => roots.flatMap(root => [...files(root)].flatMap(file => namedOld(readFileSync(file, 'utf8')).map(({ name, line }) => `${file}:${line} ${name}`)));

test('the check finds the stored Fallback model named in code, and passes code that names none', () => {
 assert.deepEqual(namedOld("const {data}=await db.from('company_fallback_models').select('provider,model');"), [{ name: 'company_fallback_models', line: 1 }]);
 assert.deepEqual(namedOld("a\nawait db.rpc('set_company_fallback_model',{c})\ndb.rpc('fallback_model_work')"),
  [{ name: 'set_company_fallback_model', line: 2 }, { name: 'fallback_model_work', line: 3 }]);
 assert.deepEqual(namedOld("db.rpc('record_fallback_move'); writeFallbackChain(); // company_fallback_modelsX"), []);
});

test('the check finds an Agent\'s stored model or learning choice named in code (#938)', () => {
 assert.deepEqual(namedOld("await db.rpc('set_agent_model',{agent,model});\nrow.learning_mode_choice"), [{ name: 'set_agent_model', line: 1 }, { name: 'learning_mode_choice', line: 2 }]);
 assert.deepEqual(namedOld("db.rpc('company_learning_modes'); row.model_choice; db.rpc('set_agent_learning_mode')"), [{ name: 'model_choice', line: 1 }, { name: 'set_agent_learning_mode', line: 1 }, { name: 'company_learning_modes', line: 1 }]);
 // A conversation's own model choice is another thing, and its check function is not named here.
 assert.deepEqual(namedOld("public.model_choice_valid(choice); db.rpc('company_agent_models')"), []);
});

test('the check finds the per-model switches of a Provider named in code (#939)', () => {
 assert.deepEqual(namedOld("db.from('company_provider_models').select('entry,model,enabled')\nawait db.rpc('set_provider_model',{c})"),
  [{ name: 'company_provider_models', line: 1 }, { name: 'set_provider_model', line: 2 }]);
 // The order of a Provider's accounts and its own switch stay (spec #935): their names are not listed.
 assert.deepEqual(namedOld("db.rpc('order_providers'); db.from('company_provider_order'); readProviderModels()"), []);
});

test('the check finds the old names table of the Providers named in code (#940)', () => {
 assert.deepEqual(namedOld("db.from('provider_names').select('provider,account,name')\nawait db.rpc('rename_provider',{c})"),
  [{ name: 'provider_names', line: 1 }, { name: 'rename_provider', line: 2 }]);
 // The one row that keeps a Provider's name beside its order and its switch, and its writer, are not listed.
 assert.deepEqual(namedOld("db.from('provider_order').select('provider,account,name'); db.rpc('name_provider'); readProviderNames()"), []);
});

test('no product code names a stored Company-wide choice (#937, #938, #939, #940)', () => {
 assert.deepEqual(foundIn(product), []);
});

// The migrations of #937 drop no table or function. A later migration may drop a function of another feature, never one
// of the stored choice; it deletes, empties, changes or alters no row of the stored choice either.
const first = '20270502000000';
// The tickets' own migrations (#937, #938, #940): the check is strict for each of them.
const own = '20270504000000';
const ticketMigrations = () => readdirSync('supabase/migrations').filter(name => name.endsWith('.sql') && name.slice(0, 14) >= first);
test('the Fallback model\'s migrations drop nothing and delete no row of the stored choice', () => {
 assert.ok(ticketMigrations().includes('20270502000000_fallback_model_applied.sql'), 'the ticket\'s own migration is read');
 const stored = new Set(storedChoiceNames);
 for (const name of ticketMigrations()) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  // Another group's removal spec drops its own tables (#1296), never one of the stored choice's.
  for (const [, dropped] of sql.matchAll(/\bdrop\s+table\b([^;]*);/gi))
   for (const table of storedChoiceTables) assert.doesNotMatch(dropped, new RegExp(`\\b(?:public\\.)?${table}\\b`, 'i'), `${name} drops ${table}`);
  if (name < own) assert.doesNotMatch(sql, /\bdrop\s+function\b/i, name);
  for (const [, dropped] of sql.matchAll(/\bdrop\s+function(?:\s+if\s+exists)?\s+(?:public\.)?(\w+)/gi)) {
   assert.ok(!stored.has(dropped), `${name} drops ${dropped}, a name of the stored choice`);
  }
  assert.doesNotMatch(sql, /\b(?:delete\s+from|truncate(?:\s+table)?|update|alter\s+table)\s+(?:only\s+)?(?:public\.)?company_fallback_models\b/i, name);
 }
});
