import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { namedIn, productAndScripts } from './switched-off.mjs';

// Spec #926: the features ADR 0033 removes are switched off. No product code (the app, its libraries, the worker, the
// scripts) names a table one of them kept, or a database function of its own; the tables, their functions and their rows
// stay, unread, until the removal spec drops them (ADR 0036 item 6). That spec reads the same list,
// tests/removed-names.json, one entry per feature with the ticket that switched it off. Migrations, the generated schema
// file and database tests are outside the check. A function of a kept feature that also reads a removed table (the list
// of "Waiting on you", the shared Skills' work) is not listed: it changes with the drop.
const features=JSON.parse(readFileSync('tests/removed-names.json','utf8'));
const names=Object.values(features).flatMap(({tables,functions})=>[...tables,...functions]);
/** @param {string} text */
const removedNames=text=>namedIn(names,text);

test('the rule record (#929) lists its table and every database function made for it', () => {
 const { tables, functions } = features.rules;
 assert.deepEqual(tables,['agent_rules']);
 const schema=readFileSync('supabase/schema.sql','utf8');
 const made=[...new Set([...schema.matchAll(/^CREATE FUNCTION public\.(\w+)\(/gm)].map(match=>match[1]))];
 // Every function named for a rule, a learning mode's excepted: the learning mode stays.
 assert.deepEqual(made.filter(name=>/rule/.test(name)&&!functions.includes(name)).sort(),[],'a rule function the list leaves out');
 assert.deepEqual(functions.filter(name=>!made.includes(name)),[],'a listed function the schema does not have');
});

test('the check finds a removed table or function named in code, and passes names that only hold one', () => {
 assert.deepEqual(removedNames("const {data}=await db.from('agent_rules').select('id');"),[{name:'agent_rules',line:1}]);
 assert.deepEqual(removedNames("a\nawait db.rpc('decide_agent_rule',{c})"),[{name:'decide_agent_rule',line:2}]);
 assert.deepEqual(removedNames("db.from('waiting_items').select('id,agent_rules(body)')"),[{name:'agent_rules',line:1}]);
 assert.deepEqual(removedNames("db.from('agent_rules_seen'); my_agent_rules(); // agent_rulesX"),[]);
});

test('no product code names a table or a database function of a removed feature (#926)', () => {
 const found=productAndScripts().flatMap(file=>removedNames(readFileSync(file,'utf8')).map(({name,line})=>`${file}:${line} ${name}`));
 assert.deepEqual(found,[]);
});
