import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { conversationModelFunctions, namedIn, productCode, productFiles, withoutComments } from './switched-off.mjs';

// #1095 (spec #1089, vault decision 0096): a Conversation runs on its Agent's model, and has none of its own. No product
// code reads or writes the two columns that held the choice (conversations.model and model_before), or names the two
// functions that set and refused it. The columns and functions stay, untouched, until the removal spec drops them
// (ADR 0036 item 6); the previous release still calls the functions (ADR 0023), and nothing here drops them.
// `model` is an ordinary word elsewhere (a Provider's model, an Agent's setting), so only a read or write of the
// conversations table counts; model_before is specific enough to be found anywhere.

/** Every place a product text reads a Conversation's dead columns, as `name` and its line. @param {string} text @param {string} [file] */
export function conversationColumnReads(text, file) {
 const found = [];
 const at = index => text.slice(0, index).split('\n').length;
 const clean = withoutComments(text, file);
 for (const match of clean.matchAll(/from\(\s*['"]conversations['"]\s*\)/g)) {
  // The chain up to its first statement end: only a quoted selector or filter, and an object key, name a column.
  const chain = clean.slice(match.index, match.index + 400).split(';')[0];
  const tokens = new Set([
   ...[...chain.matchAll(/(['"`])([\s\S]*?)\1/g)].flatMap(quoted => quoted[2].split(/[^A-Za-z0-9_]+/)),
   ...[...chain.matchAll(/(?:^|[{,\s])(\w+)\s*:/g)].map(key => key[1]),
  ].filter(Boolean));
  // `model` is an ordinary word, so only its chain counts; model_before is specific and found anywhere below.
  if (tokens.has('model')) found.push({ name: 'model', line: at(match.index) });
 }
 for (const foundByName of namedIn(['model_before'], clean)) found.push(foundByName);
 return found;
}

const conversationModelNames = (text, file) => namedIn(conversationModelFunctions, withoutComments(text, file));

test('the check finds a Conversation\'s dead model columns and functions named in code, and passes a word that only holds one', () => {
 assert.deepEqual(conversationModelNames("await db.rpc('set_conversation_model',{c,conversation,choice});\nawait db.rpc('refuse_conversation_model',{c,conversation,refused})"),
  [{ name: 'set_conversation_model', line: 1 }, { name: 'refuse_conversation_model', line: 2 }]);
 assert.deepEqual(conversationColumnReads("const {data}=await db.from('conversations').select('model,hermes_agents(profile)').eq('id',conversation);"),
  [{ name: 'model', line: 1 }]);
 assert.deepEqual(conversationColumnReads("db.from('conversations')\n .select('id,model_before')"), [{ name: 'model_before', line: 2 }]);
 // A model elsewhere is not a Conversation's: a Provider's, an Agent's setting, a Run's own, a comment.
 assert.deepEqual(conversationColumnReads("db.from('conversations').select('id,agent_id')\nprovider.model; settings.model; // the model of a Conversation"),
  []);
 // An address in a string before a call is not a comment: the call after it is still found.
 assert.deepEqual(conversationModelNames('const url = "https://example.test"; db.rpc("set_conversation_model", {});'), [{ name: 'set_conversation_model', line: 1 }]);
 assert.deepEqual(conversationModelNames("set_conversation_model_seen(); refuse_run_model(); // set_conversation_modelX"), []);
});

test('no product code reads a Conversation\'s dead model columns or names its two functions (#1095)', () => {
 const found = productFiles(productCode).flatMap(file => {
  const text = readFileSync(file, 'utf8');
  return [...conversationColumnReads(text, file).map(({ name, line }) => `${file}:${line} ${name}`),
   ...conversationModelNames(text, file).map(({ name, line }) => `${file}:${line} ${name}`)];
 });
 assert.deepEqual(found, []);
});

test('the four columns are still made by the schema, and the previous release\'s two functions stay', () => {
 const schema = readFileSync('supabase/schema.sql', 'utf8');
 const body = schema.match(/^CREATE TABLE public\.conversations \(([\s\S]*?)^\);/m)?.[1] || '';
 for (const name of ['model', 'model_before', 'good_morning', 'good_morning_day']) assert.match(body, new RegExp(`^\\s+${name} `, 'm'), `conversations.${name}`);
 for (const name of conversationModelFunctions) assert.match(schema, new RegExp(`^CREATE FUNCTION public\\.${name}\\(`, 'm'), name);
});

// The ticket's two steps drop nothing and delete no row.
test('the first step and the cutover of #1095 drop no table, column or function and delete no row', () => {
 const names = readdirSync('supabase/migrations').filter(name => /_conversation_agent_model(?:_cutover)?(?:\.verify)?\.sql$/.test(name));
 assert.equal(names.length, 4, 'the first step, the cutover and their verify files are read');
 for (const name of names) {
  const sql = readFileSync(`supabase/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
  assert.doesNotMatch(sql, /\bdrop\s+(?:table|function|column)\b/i, name);
  assert.doesNotMatch(sql, /\b(?:delete\s+from|truncate)\b/i, name);
 }
});
