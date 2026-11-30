import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { namedIn, productAndScripts } from './switched-off.mjs';

// Spec #926: the features ADR 0033 removes are switched off. No product code (the app, its libraries, the worker, the
// scripts) names a table one of them kept, or a database function of its own; the tables, their functions and their rows
// stay, unread, until the removal spec drops them (ADR 0036 item 6). That spec reads the same list,
// tests/removed-names.json, one entry per feature with the ticket that switched it off. Migrations, the generated schema
// file and database tests are outside the check. A function of a kept feature that also reads a removed table (the list
// of "Waiting on you", the shared Skills' work) is not listed: it changes with the drop. A feature that kept columns on a
// table that stays (the Grants on a Member and on an invitation) lists them by table, and the check finds each by name.
/** @type {Record<string,{issue:number,tables:string[],functions:string[],columns?:Record<string,string[]>}>} */
const features=JSON.parse(readFileSync('tests/removed-names.json','utf8'));
const names=[...new Set(Object.values(features).flatMap(({tables,functions,columns={}})=>[...tables,...functions,...Object.values(columns).flat()]))];
/** @param {string} text */
const removedNames=text=>namedIn(names,text);
// Every database function the schema makes, and each listed function the schema does not have.
const made=[...new Set([...readFileSync('supabase/schema.sql','utf8').matchAll(/^CREATE FUNCTION public\.(\w+)\(/gm)].map(match=>match[1]))];
const unmade=(/** @type {string[]} */ functions)=>functions.filter(name=>!made.includes(name));

test('the rule record (#929) lists its table and every database function made for it', () => {
 const { tables, functions } = features.rules;
 assert.deepEqual(tables,['agent_rules']);
 // Every function named for a rule, a learning mode's excepted: the learning mode stays.
 assert.deepEqual(made.filter(name=>/rule/.test(name)&&!functions.includes(name)).sort(),[],'a rule function the list leaves out');
 assert.deepEqual(unmade(functions),[],'a listed function the schema does not have');
});

test('the three request queues (#930) list their tables and every database function made for them', () => {
 const { tables, functions } = features.requests;
 assert.deepEqual(tables,['lead_agent_requests','agent_access_requests','agent_change_proposals']);
 // Every function named for a request for an Agent, a request to open one or a change proposal. The held changes of
 // memory and Skills (hold_, drop_, finish_agent_change and finish_held_agent_changes) are the "Held changes" loop's,
 // which stays.
 const held=new Set(['hold_agent_change','drop_agent_change','finish_agent_change','finish_held_agent_changes']);
 const queue=/agent_access|agent_change|agent_request|request_agent|ask_to_open|ask_lead_for_agents|propose/;
 assert.deepEqual(made.filter(name=>queue.test(name)&&!held.has(name)&&!functions.includes(name)).sort(),[],'a request function the list leaves out');
 assert.deepEqual(unmade(functions),[],'a listed function the schema does not have');
});

test('the Grants (#931) list role_permissions and the three Grant columns of a Member and an invitation', () => {
 const { tables, columns, functions } = features.grants;
 assert.deepEqual(tables,['role_permissions']);
 assert.deepEqual(functions,[]);
 const grants=['grant_publishing','grant_money_figures','grant_customer_data'];
 assert.deepEqual(columns,{members:grants,member_invitations:grants});
 // Each listed column is one the schema makes on its table.
 const schema=readFileSync('supabase/schema.sql','utf8');
 for(const [table,listed] of Object.entries(columns)) {
  const body=schema.match(new RegExp(`^CREATE TABLE public\\.${table} \\(([\\s\\S]*?)^\\);`,'m'))?.[1]||'';
  assert.deepEqual(listed.filter(column=>!new RegExp(`^\\s+${column} `,'m').test(body)),[],`a listed column ${table} does not have`);
 }
 assert.match(schema,/^CREATE TABLE public\.role_permissions \(/m);
});

test('the dead tables (#1033) list the four tables no code a person or an Agent reaches writes any more', () => {
 const { tables, functions } = features.dead;
 assert.deepEqual(tables,['agent_requests','lead_agent_temperaments','invitation_agent_access','lead_made_agents']);
 // Their kept functions (agent_work, which also reads the requests, and the old made Agents' readers) change with the
 // drop, as the other kept functions do.
 assert.deepEqual(functions,[]);
 const schema=readFileSync('supabase/schema.sql','utf8');
 for(const table of tables) assert.match(schema,new RegExp(`^CREATE TABLE public\\.${table} \\(`,'m'),table);
});

test('the Projects page (#1034) lists work_projects, and the schema still has it', () => {
 const { tables, functions } = features.projects;
 assert.deepEqual(tables,['work_projects']);
 assert.deepEqual(functions,[]);
 const schema=readFileSync('supabase/schema.sql','utf8');
 assert.match(schema,/^CREATE TABLE public\.work_projects \(/m);
});

test('a running Routine\'s copy (#1035) lists routine_runs_open and the function that kept it, and the schema still has them', () => {
 const { tables, functions } = features.routineRuns;
 assert.deepEqual(tables,['routine_runs_open']);
 assert.deepEqual(functions,['keep_running_routines']);
 const schema=readFileSync('supabase/schema.sql','utf8');
 assert.match(schema,/^CREATE TABLE public\.routine_runs_open \(/m);
 for (const name of functions) assert.match(schema,new RegExp(`^CREATE FUNCTION public\\.${name}\\(`,'m'),name);
});

test('Good morning\'s machinery (#1030) lists its three tables, the copies of Routine results, its Conversation columns and every function made for it', () => {
 const { tables, columns, functions } = features.goodMorning;
 assert.deepEqual(tables,['agent_morning_leases','good_mornings','good_morning_results','routine_results']);
 assert.deepEqual(columns,{conversations:['good_morning','good_morning_day']});
 const schema=readFileSync('supabase/schema.sql','utf8');
 for(const table of tables) assert.match(schema,new RegExp(`^CREATE TABLE public\\.${table} \\(`,'m'),table);
 const body=schema.match(/^CREATE TABLE public\.conversations \(([\s\S]*?)^\);/m)?.[1]||'';
 assert.deepEqual(columns.conversations.filter(column=>!new RegExp(`^\\s+${column} `,'m').test(body)),[],'a listed column conversations does not have');
 // Every function named for the morning, its lease or the kept Routine results. The first start's own switch, which
 // turns Good morning's team chat switch on once (good_morning_switches), is this release's and stays.
 const update=new Set(['good_morning_switch_work','record_good_morning_switch']);
 assert.deepEqual(made.filter(name=>/morning|routine_result/.test(name)&&!functions.includes(name)&&!update.has(name)).sort(),[],'a Good morning function the list leaves out');
 assert.deepEqual(unmade(functions),[],'a listed function the schema does not have');
});

test('the Handover (#1031) lists its table, the old board\'s note Runs it last read, and every database function made for it', () => {
 const { tables, functions } = features.handover;
 assert.deepEqual(tables,['agent_handovers','note_runs']);
 const schema=readFileSync('supabase/schema.sql','utf8');
 for(const table of tables) assert.match(schema,new RegExp(`^CREATE TABLE public\\.${table} \\(`,'m'),table);
 // Every function named for a Handover or for handing a job to an Agent, a Channel's excepted (the Channels' check
 // lists those): the hand card a person marks done is another thing and stays.
 const handover=/handover|hand_to_agent/;
 const channels=JSON.parse(readFileSync('tests/channel-names.json','utf8')).functions;
 assert.deepEqual(made.filter(name=>handover.test(name)&&!channels.includes(name)&&!functions.includes(name)).sort(),[],'a Handover function the list leaves out');
 assert.deepEqual(unmade(functions),[],'a listed function the schema does not have');
});

test('gtmworks\'s own cards and the stopped Runs (#1059) list their two tables and the functions of the tool mechanism', () => {
 const { tables, functions } = features.storedCards;
 assert.deepEqual(tables,['reply_cards','stopped_runs']);
 // Every function gtmworks's cards and their Runs left product code able to call: the module's card writer, the hand
 // card's press, the Screen's hand read, the card checks and pins, the app ask. stopped_runs_open is the Handover
 // entry's (its last reader went there, #1031); the old stored question and permission record's functions change with
 // their table's drop and are no part of this list.
 assert.deepEqual(functions,['agent_show_card','mark_hand_done','may_show_reply_cards','pin_run','postpone_app_card','reply_card_waits','run_tools','screen_hands']);
 const schema=readFileSync('supabase/schema.sql','utf8');
 for(const table of tables) assert.match(schema,new RegExp(`^CREATE TABLE public\\.${table} \\(`,'m'),table);
 for (const name of functions) assert.match(schema,new RegExp(`^CREATE FUNCTION public\\.${name}\\(`,'m'),name);
});

test('the check finds a removed table or function named in code, and passes names that only hold one', () => {
 assert.deepEqual(removedNames("const {data}=await db.from('agent_rules').select('id');"),[{name:'agent_rules',line:1}]);
 assert.deepEqual(removedNames("const {data}=await db.from('work_projects').select('name,goal,status');"),[{name:'work_projects',line:1}]);
 assert.deepEqual(removedNames("a\nawait db.rpc('decide_agent_rule',{c})"),[{name:'decide_agent_rule',line:2}]);
 assert.deepEqual(removedNames("db.from('waiting_items').select('id,agent_rules(body)')"),[{name:'agent_rules',line:1}]);
 assert.deepEqual(removedNames("db.from('members').update({role,grant_publishing:true})"),[{name:'grant_publishing',line:1}]);
 assert.deepEqual(removedNames("await service.rpc('good_morning_work');\ndb.from('conversations').select('id,good_morning_day')"),[{name:'good_morning_work',line:1},{name:'good_morning_day',line:2}]);
 assert.deepEqual(removedNames("db.from('agent_rules_seen'); my_agent_rules(); // agent_rulesX"),[]);
 assert.deepEqual(removedNames("db.from('routine_runs_open').select('routine_id')"),[{name:'routine_runs_open',line:1}]);
 assert.deepEqual(removedNames("await service.rpc('keep_running_routines',{c})"),[{name:'keep_running_routines',line:1}]);
 assert.deepEqual(removedNames("db.from('reply_cards').select('id'); db.from('stopped_runs').select('run_id')"),[{name:'reply_cards',line:1},{name:'stopped_runs',line:1}]);
 assert.deepEqual(removedNames("await db.rpc('agent_show_card',{run}); await db.rpc('mark_hand_done',{card})"),[{name:'agent_show_card',line:1},{name:'mark_hand_done',line:1}]);
});

test('no product code names a table or a database function of a removed feature (#926)', () => {
 const found=productAndScripts().flatMap(file=>removedNames(readFileSync(file,'utf8')).map(({name,line})=>`${file}:${line} ${name}`));
 assert.deepEqual(found,[]);
});
