import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { agentProfileColumns, agentProfileFunctions, agentProfileTables, namedIn, productCode, productFiles } from './switched-off.mjs';
import { readDatabase } from '../scripts/database-functions.mjs';

// #1097 (spec #1089): an Agent's profile is named once, in its own row. The table that named it a second time is
// switched off with its sub-agent switch, the same switch on a Company's profile record, and an Agent's template, whose
// only writer is a function nothing calls; the previous release's Look functions that read the template leave with it.
// One function, agent_own_profile, answers which profile is an Agent's own, and the functions that read the table use
// it. The table and columns stay with their rows until Omar removes them (ADR 0036 item 6), and the previous release's
// functions keep answering until the cutover (ADR 0023). The names are listed in tests/switched-off.mjs, where the
// register's check and the check of database functions read them too.

/** Every place a product text names the table or one of the functions, as `name` and its line. */
const named = text => namedIn([...agentProfileTables, ...agentProfileFunctions], text);

/** Every place a product text reads an Agent's template: a select of `hermes_agents`, embedded or not, or a row's field. */
export function templateReads(text) {
 const found = [];
 const at = index => text.slice(0, index).split('\n').length;
 const tokens = value => new Set(value.split(/[^A-Za-z0-9_]+/).filter(Boolean));
 for (const match of text.matchAll(/from\(\s*['"]hermes_agents['"]\s*\)[\s\S]{0,200}?\.select\(\s*(['"`])([\s\S]*?)\1/g)) {
  if (tokens(match[2]).has('template')) found.push({ name: 'template', line: at(match.index) });
 }
 for (const match of text.matchAll(/hermes_agents\s*\(\s*([^)]*)\)/g)) if (tokens(match[1]).has('template')) found.push({ name: 'template', line: at(match.index) });
 for (const match of text.matchAll(/\b(?:row|agent|a)\.template\b/g)) found.push({ name: 'template', line: at(match.index) });
 return found;
}

test('the check finds the table, a leaving Look function and a template read in code, and passes names that only hold one', () => {
 assert.deepEqual(named("db.from('agent_profiles').select('agent_id')"), [{ name: 'agent_profiles', line: 1 }]);
 assert.deepEqual(named("a\nawait db.rpc('ready_made_looks',{c})"), [{ name: 'ready_made_looks', line: 2 }]);
 assert.deepEqual(named("db.rpc('ready_role_looks'); db.from('agent_profiles_seen'); agent_own_profile()"), []);
 assert.deepEqual(templateReads("db.from('hermes_agents').select('id,name,template').eq('company_id',c)"), [{ name: 'template', line: 1 }]);
 assert.deepEqual(templateReads("db.from('conversations').select('id,hermes_agents(name,template)')"), [{ name: 'template', line: 1 }]);
 assert.deepEqual(templateReads("x\nroleOf(row.template)"), [{ name: 'template', line: 2 }]);
 assert.deepEqual(templateReads("db.from('hermes_agents').select('id,name'); const template='x'; roleTemplates.meta"), []);
});

test('the table and the columns are still made by the schema, so nothing was dropped', () => {
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 for (const table of agentProfileTables) assert.match(schema, new RegExp(`^CREATE TABLE public\\.${table} \\(`, 'm'), table);
 for (const [table, columns] of Object.entries(agentProfileColumns)) {
  const body = schema.match(new RegExp(`^CREATE TABLE public\\.${table} \\(([\\s\\S]*?)^\\);`, 'm'))?.[1] || '';
  for (const column of columns) assert.match(body, new RegExp(`^\\s+${column} `, 'm'), `${table}.${column}`);
 }
 for (const name of agentProfileFunctions) assert.match(schema, new RegExp(`^CREATE FUNCTION public\\.${name}\\(`, 'm'), name);
});

test('no product code names the table or a leaving Look function, or reads an Agent\'s template (#1097)', () => {
 const found = productFiles(productCode).flatMap(file => {
  const text = readFileSync(file, 'utf8');
  return [...named(text), ...templateReads(text)].map(({ name, line }) => `${file}:${line} ${name}`);
 });
 assert.deepEqual(found, []);
});

// The one function that answers an Agent's own profile, from its row, and the functions that asked agent_profiles use it.
test('one function gives an Agent\'s own profile from its row, and the readers of the old record use it (#1097)', () => {
 const { functions } = readDatabase(readFileSync('supabase/schema.sql', 'utf8'));
 const own = (functions.get('agent_own_profile') || []).join('\n');
 assert.match(own, /from public\.hermes_agents a\b/);
 assert.doesNotMatch(own, /agent_profiles/);
 for (const name of ['company_engine_target', 'company_app_agents', 'company_agent_models', 'company_key_profiles', 'agent_key_wait_work',
  'release_agent_key_wait', 'finish_provider_key_change', 'keep_agent_profile_leftover']) {
  assert.match((functions.get(name) || []).join('\n'), /public\.agent_own_profile\(/, `${name} reads an Agent's profile through agent_own_profile`);
 }
});

// The ticket's migrations drop no table or column and delete no row.
test('the migrations of #1097, its first step and its cutover, drop no table or column and delete no row', () => {
 const names = readdirSync('supabase/migrations').filter(file => /_agent_profile_from_row(?:_cutover)?\.sql$/.test(file));
 assert.equal(names.length, 2, 'the first step and the cutover are read');
 for (const name of names) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+(?:table|column)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:delete\s+from|truncate)\s+(?:public\.)?(?:agent_profiles|company_profiles|hermes_agents)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:update|alter\s+table)\s+(?:only\s+)?(?:public\.)?(?:agent_profiles|company_profiles|hermes_agents)\b/i, name);
 }
});
