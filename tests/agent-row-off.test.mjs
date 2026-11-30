import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { agentRowColumns, agentRowTables, namedIn, productCode, productFiles } from './switched-off.mjs';

// #1058 (spec #1054, ADR 0040): the code that served installs from before ADR 0016 is gone. The record of which Agent
// keeps a Company's profile is switched off, and the two columns of an Agent's row it alone wrote (its instructions and
// the Apps asked for it) are read by no product code: an Agent's instructions are the Engine profile's soul, and the
// Apps it lacks are no longer listed from a copy. The table and columns stay with their rows until Omar removes them
// (ADR 0036 item 6), and the previous release's functions still answer (ADR 0023). The names are listed in
// tests/switched-off.mjs, where the register's check reads the table too.

/** Every place a product text reads an Agent's two dead columns, as `name` and its line. Only a select of `hermes_agents`
 * counts: `instructions` and `apps` are ordinary words elsewhere (a Run's instructions, an app's key). */
export function deadAgentColumnReads(text) {
 const found = [];
 const at = index => text.slice(0, index).split('\n').length;
 const tokens = value => new Set(value.split(/[^A-Za-z0-9_]+/).filter(Boolean));
 for (const match of text.matchAll(/from\(\s*['"]hermes_agents['"]\s*\)[\s\S]{0,200}?\.select\(\s*(['"`])([\s\S]*?)\1/g)) {
  const names = tokens(match[2]);
  for (const name of agentRowColumns.hermes_agents) if (names.has(name)) found.push({ name, line: at(match.index) });
 }
 // An embedded select of another table's row: `hermes_agents(instructions)`.
 for (const match of text.matchAll(/hermes_agents\s*\(\s*([^)]*)\)/g)) {
  const names = tokens(match[1]);
  for (const name of agentRowColumns.hermes_agents) if (names.has(name)) found.push({ name, line: at(match.index) });
 }
 return found;
}

const agentRowNames = text => namedIn(agentRowTables, text);

test('the check finds the keeper record and a dead column read in code, and passes names that only hold one', () => {
 assert.deepEqual(agentRowNames("db.from('company_profile_keepers').select('company_id')"), [{ name: 'company_profile_keepers', line: 1 }]);
 assert.deepEqual(agentRowNames('db.from(\'company_profile_keepers_seen\').select()'), []);
 assert.deepEqual(deadAgentColumnReads("const {data}=await db.from('hermes_agents').select('id,instructions').eq('id',agent);"),
  [{ name: 'instructions', line: 1 }]);
 assert.deepEqual(deadAgentColumnReads("db.from('hermes_agents')\n  .select('id,apps')\n  .eq('id',agent)"), [{ name: 'apps', line: 1 }]);
 assert.deepEqual(deadAgentColumnReads("db.from('conversations').select('id,hermes_agents(instructions)')"), [{ name: 'instructions', line: 1 }]);
 assert.deepEqual(deadAgentColumnReads("runInstructions('instructions'); appKey('apps'); db.from('hermes_agents').select('id,profile,name')"), []);
});

test('the keeper table and the two columns are still made by the schema, so nothing was dropped', () => {
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 assert.match(schema, /^CREATE TABLE public\.company_profile_keepers \(/m);
 const body = schema.match(/^CREATE TABLE public\.hermes_agents \(([\s\S]*?)^\);/m)?.[1] || '';
 for (const name of agentRowColumns.hermes_agents) assert.match(body, new RegExp(`^\\s+${name} `, 'm'), `hermes_agents.${name}`);
});

test('no product code names the keeper record or reads an Agent\'s dead columns (#1058)', () => {
 const found = productFiles(productCode).flatMap(file => {
  const text = readFileSync(file, 'utf8');
  return [...agentRowNames(text).map(({ name, line }) => `${file}:${line} ${name}`),
   ...deadAgentColumnReads(text).map(({ name, line }) => `${file}:${line} ${name}`)];
 });
 assert.deepEqual(found, []);
});

// The ticket's migrations drop nothing and delete no row of the keeper record or an Agent's row.
test('the migrations of #1058 drop no table, column or function and delete no row', () => {
 const names = readdirSync('supabase/migrations').filter(name => /_lost_profile_missing(?:_cutover)?\.sql$/.test(name));
 assert.equal(names.length, 2, 'the first step and the cutover are read');
 for (const name of names) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+(?:table|function|column)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:delete\s+from|truncate)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:update|alter\s+table)\s+(?:only\s+)?(?:public\.)?(?:hermes_agents|company_profile_keepers)\b/i, name);
 }
});
