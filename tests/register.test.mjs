import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADR, PAGE, REGISTER, adrExceptionLoops, readRegister, registerCounts, registerAgentKeys, registerFaults, registerPage, repeatedKeys, addonTables, addonMigrationDrops, addonMigrationReasons, addonMigrationTables, snapshotAgentKeys, snapshotColumns, snapshotTables, workerLoops } from '../scripts/register.mjs';
import { storedChoiceNames, storedChoiceTables, switchedOffColumns, switchedOffTables } from './switched-off.mjs';

// #1033 (spec #1032, ADR 0036 item 3): every table of the schema snapshot and every loop the worker starts is on one
// register, supabase/register.json, with its group or kind and the reason it exists; a table is "off" there exactly when
// one of the six switch-off checks lists it. The register's page, docs/register.md, is made from it alone.
const text = readFileSync(REGISTER, 'utf8');
const schema = readFileSync('supabase/schema.sql', 'utf8');
const tree = () => ({
 register: readRegister(),
 tables: snapshotTables(schema),
 columns: snapshotColumns(schema),
 agentKeys: snapshotAgentKeys(schema),
 loops: workerLoops(readFileSync('worker/index.mjs', 'utf8')),
 off: switchedOffTables(),
 offColumns: switchedOffColumns(),
 repeated: [...repeatedKeys(text, 'tables'), ...repeatedKeys(text, 'loops')],
 adr: adrExceptionLoops(readFileSync(ADR, 'utf8')),
 addons: addonTables(),
});

test('the register holds every table of the snapshot and every loop of the worker, each with a reason (#1033)', t => {
 assert.deepEqual(registerFaults(tree()), []);
 const { tables, loops } = registerCounts(readRegister());
 t.diagnostic(`tables ${JSON.stringify(tables)}`);
 t.diagnostic(`loops ${JSON.stringify(loops)}`);
});

test('the register reads the worker\'s and the snapshot\'s own lists', () => {
 const { tables, loops } = tree();
 assert.equal(new Set(tables).size, tables.length);
 assert.ok(tables.includes('companies') && tables.includes('channel_runs'), 'the snapshot\'s tables are read');
 assert.ok(loops.includes('Held changes') && loops.includes('Provider accounts'), 'the worker\'s loops are read');
 assert.deepEqual(workerLoops("await Promise.all([loop('A',()=>a(db)),\n selfHosted&&loop('B c',()=>b(db),2000)]);"), ['A', 'B c']);
 // Any quote and any space before the call's parenthesis; a method or a name that only ends in loop is no loop.
 assert.deepEqual(workerLoops("loop(\"Double\",go); loop ('Spaced',go); loop(\n `Template`,go)"), ['Double', 'Spaced', 'Template']);
 assert.deepEqual(workerLoops("runLoop('No',go); event.loop('No',go)"), []);
 // The old stored choices' tables are exactly the names that check holds which the snapshot makes as tables.
 assert.deepEqual([...storedChoiceTables].sort(), storedChoiceNames.filter(name => tables.includes(name)).sort());
});

/** The tree, with one change. @param {(tree: ReturnType<typeof tree>) => void} change */
const changed = change => { const copy = structuredClone(tree()); change(copy); return registerFaults(copy); };

test('the check is red on a snapshot table the register lacks', () => {
 assert.deepEqual(changed(copy => copy.tables.push('brand_new_table')), ['brand_new_table is in the schema snapshot and not on the register']);
});

test('the check is red on a register table the snapshot lacks', () => {
 assert.deepEqual(changed(copy => { copy.register.tables.gone_table = { group: 'people', why: 'It was here.' }; }), ['gone_table is on the register and not in the schema snapshot']);
});

test('the check is red on an entry with no reason', () => {
 assert.deepEqual(changed(copy => { copy.register.tables.companies.why = ' '; }), ['companies has no reason']);
 assert.deepEqual(changed(copy => { delete copy.register.tables.provider_order.goes; }), ['provider_order is an exception with nothing that lets it go']);
 // No fifth group: "open" left the register with #1100, and a table put there is refused like any unknown one.
 assert.deepEqual(changed(copy => { copy.register.tables.companies.group = 'open'; }), ['companies has no group of people, install, exception, off']);
 assert.deepEqual(changed(copy => { delete copy.register.tables.channel_runs.check; }), ['channel_runs is off with no check named']);
 assert.deepEqual(changed(copy => { copy.register.tables.companies.group = 'kept'; }), ['companies has no group of people, install, exception, off']);
 assert.deepEqual(changed(copy => { copy.register.loops['Held changes'].does = ''; }), ['the loop Held changes does not say what it does']);
 assert.deepEqual(changed(copy => { copy.register.loops['Held changes'].kind = 'copies from the Engine'; }), ['the loop Held changes copies from the Engine with no written reason', "the loop Held changes copies from the Engine and ADR 0036's exceptions do not name it"]);
 assert.deepEqual(changed(copy => { copy.register.loops['Held changes'].kind = 'keeps'; }), ['the loop Held changes has no kind of pushes to the Engine, checks and corrects, serves the Activity log, drives Runs, copies from the Engine']);
});

test('the check is red on a loop that copies from the Engine that ADR 0036 does not record, or one it records that does not run (#1100)', () => {
 assert.deepEqual(changed(copy => { copy.adr = copy.adr.filter(name => name !== 'Made Agents'); }), ['the loop Made Agents copies from the Engine and ADR 0036\'s exceptions do not name it']);
 assert.deepEqual(changed(copy => { copy.adr.push('Copy everything'); }), ['ADR 0036\'s exceptions name the loop Copy everything, which the worker does not run']);
 assert.deepEqual(changed(copy => { copy.adr.push('Provider accounts'); }), ['ADR 0036\'s exceptions name the loop Provider accounts twice']);
 // The exceptions record more than the loops that copy: "Agent replies" drives Runs and is written there too.
 assert.ok(tree().adr.includes('Agent replies'), 'the record names the loop that drives Runs');
 // The section ends at the next level-two heading: a loop recorded in a later note is not an exception.
 const adr = readFileSync(ADR, 'utf8');
 const later = `${adr.split('## Exceptions to item 3')[0]}## Exceptions to item 3\n\nNo loop is recorded here.\n\n## Note, later\n\n- **The worker's "Made Agents" loop** goes here now.\n`;
 assert.deepEqual(adrExceptionLoops(later), []);
});

test('the check is red on a worker loop the register lacks, and on a register loop the worker does not run', () => {
 assert.deepEqual(changed(copy => copy.loops.push('Copy everything')), ['the worker runs the loop Copy everything, which the register lacks']);
 assert.deepEqual(changed(copy => { copy.loops = copy.loops.filter(name => name !== 'Card rows'); }), ['the loop Card rows is on the register and the worker does not run it']);
});

test('the check is red on a loop the register lists as gone that the worker runs again, or one gone with no reason (#1098)', () => {
 assert.ok(!tree().loops.includes('Conversation archive marks'), 'the worker starts no archive loop');
 assert.ok('Conversation archive marks' in (readRegister().gone || {}), 'the register lists the archive loop as gone');
 assert.deepEqual(changed(copy => copy.loops.push('Conversation archive marks')), ['the worker runs the loop Conversation archive marks, which the register lacks', 'the worker runs the loop Conversation archive marks, which the register lists as gone']);
 assert.deepEqual(changed(copy => { copy.register.loops['Conversation archive marks'] = { kind: 'pushes to the Engine', does: 'Back.' }; copy.loops.push('Conversation archive marks'); }),
  ['the worker runs the loop Conversation archive marks, which the register lists as gone', 'the loop Conversation archive marks is on the register both running and gone']);
 assert.deepEqual(changed(copy => { copy.register.gone['Conversation archive marks'].gone = ' '; }), ['the gone loop Conversation archive marks does not say what took its place']);
 assert.deepEqual(changed(copy => { copy.register.gone['Conversation archive marks'].does = ''; }), ['the gone loop Conversation archive marks does not say what it did']);
});

test('the check is red when "off" on the register and the switch-off checks disagree', () => {
 assert.deepEqual(changed(copy => { copy.register.tables.channel_runs.group = 'people'; }), ['channel_runs is listed by tests/channels-off.test.mjs and is not off on the register', 'channel_runs.channel_runs_agent_id_fkey is on the register, and channel_runs is not off']);
 assert.deepEqual(changed(copy => { copy.register.tables.companies = { group: 'off', why: 'Gone.', check: 'tests/removed-off.test.mjs' }; }), ['companies is off on the register and no switch-off check lists it']);
 assert.deepEqual(changed(copy => { copy.off.set('members', ['tests/removed-off.test.mjs']); }), ['members is listed by tests/removed-off.test.mjs and is not off on the register']);
 assert.deepEqual(changed(copy => { copy.register.tables.channel_runs.check = 'tests/removed-off.test.mjs'; }), ['channel_runs names tests/removed-off.test.mjs, and tests/channels-off.test.mjs lists it']);
});

test('the check is red on a switched-off column the register lacks, or one it changes alone (#1090)', () => {
 assert.deepEqual(changed(copy => { delete copy.register.tables.hermes_agents.columns.instructions; }), ['hermes_agents.instructions is off in code and the register lacks it']);
 assert.deepEqual(changed(copy => { copy.register.tables.members.columns.role = 'It changed.'; }), ['members.role is on the register as switched off and no switch-off check lists it']);
 assert.deepEqual(changed(copy => { copy.register.tables.members.columns.grant_publishing = ' '; }), ['members.grant_publishing has no reason']);
 assert.deepEqual(changed(copy => { copy.register.tables.members.columns.gone_column = 'Gone.'; }), ['members.gone_column is a switched-off column the schema does not make', 'members.gone_column is on the register as switched off and no switch-off check lists it']);
});

test('every switched-off column is on the register beside its table (#1090)', () => {
 const { register, offColumns } = tree();
 for (const [table, listed] of offColumns) {
  assert.deepEqual(Object.keys(register.tables[table].columns).sort(), listed.map(item => item.column).sort(), table);
 }
});

test('the check is red on a table the register names twice, whatever the file\'s layout', () => {
 const twice = text.replace('\n  "people": {', '\n  "people": {"group":"people","why":"x"},\n  "people": {');
 assert.deepEqual(repeatedKeys(twice, 'tables'), ['people']);
 assert.deepEqual(repeatedKeys(JSON.stringify(JSON.parse(text)).replace('"people":{', '"people":{"why":"x"},"people":{'), 'tables'), ['people']);
 // A field named in two entries, or a table named like a loop, is no repeat.
 assert.deepEqual(repeatedKeys(text, 'tables'), []);
 assert.deepEqual(repeatedKeys(text, 'loops'), []);
});

test('the four dead tables are off on the register, guarded by the removed features\' check (#1033)', () => {
 const { tables } = readRegister();
 for (const name of ['agent_requests', 'lead_agent_temperaments', 'invitation_agent_access', 'lead_made_agents']) {
  assert.equal(tables[name].group, 'off', name);
  assert.equal(tables[name].check, 'tests/removed-off.test.mjs', name);
 }
});

test('the docs page is the register\'s, with the count of each group and kind (#1033, #1100), and the loops that are gone (#1098)', () => {
 const page = registerPage(readRegister());
 assert.match(page, /^\| Conversation archive marks \| Gave each archived or restored Conversation's session /m);
 assert.equal(readFileSync(PAGE, 'utf8'), page, `${PAGE} is stale: run node scripts/register.mjs write`);
 const { tables, loops } = registerCounts(readRegister());
 for (const [group, count] of Object.entries(tables)) assert.match(page, new RegExp(`^\\| ${group} \\| ${count} \\|$`, 'm'));
 for (const [kind, count] of Object.entries(loops)) assert.match(page, new RegExp(`^\\| ${kind} \\| ${count} \\|$`, 'm'));
 const columns = Object.values(readRegister().tables).reduce((count, entry) => count + Object.keys(entry.columns || {}).length, 0);
 assert.match(page, new RegExp(`^\\| Switched-off columns \\| ${columns} \\|$`, 'm'), 'the page counts the switched-off columns');
 assert.doesNotMatch(page, /^\| open \|/m, 'the page shows no open group since #1100');
});

// #1107 (spec #1089): removing an Agent reaches switched-off tables only through the database's foreign keys onto
// `hermes_agents`. The register names each such key with its action beside its table, so a removal spec that drops the
// table knows the key leaves with it, and the list cannot go stale.
test('the register names every foreign key from the Agents table to a switched-off table, with its action (#1107)', () => {
 assert.deepEqual(registerAgentKeys(readRegister()).map(({ table, key, action }) => `${table} ${key} ${action}`), [
  'agent_access_requests agent_access_requests_agent_id_fkey cascade',
  'agent_change_proposals agent_change_proposals_agent_id_fkey cascade',
  'agent_change_proposals agent_change_proposals_proposed_by_fkey cascade',
  'agent_profiles agent_profiles_agent cascade',
  'agent_rules agent_rules_agent_id_fkey set null',
  'channel_agents channel_agents_company_id_agent_id_fkey cascade',
  'channel_runs channel_runs_agent_id_fkey set null',
  'good_morning_results good_morning_results_agent_id_fkey cascade',
  'good_mornings good_mornings_agent_id_fkey set null',
  'invitation_agent_access invitation_agent_access_agent_id_fkey cascade',
  'lead_made_agents lead_made_agents_agent_id_fkey set null',
  'routine_results routine_results_agent_id_fkey cascade',
  'routine_runs_open routine_runs_open_agent_id_fkey cascade',
 ]);
});

test('the snapshot\'s foreign keys onto the Agents table are read with their action (#1107)', () => {
 const keys = snapshotAgentKeys(schema);
 assert.equal(keys.get('channel_runs')?.get('channel_runs_agent_id_fkey'), 'set null', 'a set null that names its column');
 assert.equal(keys.get('agent_profiles')?.get('agent_profiles_agent'), 'cascade', 'a deferrable cascade');
 assert.equal(keys.get('conversations')?.get('conversations_agent_id_fkey'), 'set null', 'a table that is not off is read too');
 assert.ok(!keys.has('companies'), 'a key onto another table is not one');
 const plain = 'ALTER TABLE ONLY public.a_table\n    ADD CONSTRAINT a_key FOREIGN KEY (agent_id) REFERENCES public.hermes_agents(id);\n';
 assert.equal(snapshotAgentKeys(plain).get('a_table')?.get('a_key'), 'no action', 'a key with no action blocks the removal and is read as such');
});

test('the check is red when a foreign key from the Agents table to a switched-off table is added, removed or changes its action (#1107)', () => {
 assert.deepEqual(changed(copy => { copy.agentKeys.get('agent_rules')?.set('agent_rules_agent_id_fkey', 'cascade'); }),
  ['agent_rules.agent_rules_agent_id_fkey is cascade in the schema, and the register says set null']);
 assert.deepEqual(changed(copy => { copy.agentKeys.get('routine_results')?.set('routine_results_agent_id_fkey', 'set null'); }),
  ['routine_results.routine_results_agent_id_fkey is set null in the schema, and the register says cascade']);
 assert.deepEqual(changed(copy => { copy.agentKeys.get('routine_results')?.set('routine_results_agent_id_fkey', 'no action'); copy.register.tables.routine_results.agentKeys = {}; }),
  ['routine_results.routine_results_agent_id_fkey refuses the removal from a switched-off table when an Agent is removed, and the register lacks it']);
 assert.deepEqual(changed(copy => { copy.agentKeys.set('channel_archives', new Map([['channel_archives_agent_fkey', 'cascade']])); }),
  ['channel_archives.channel_archives_agent_fkey cascades into a switched-off table when an Agent is removed, and the register lacks it']);
 assert.deepEqual(changed(copy => { copy.agentKeys.get('routine_results')?.delete('routine_results_agent_id_fkey'); }),
  ['routine_results.routine_results_agent_id_fkey is on the register and the schema makes no such key onto the Agents table']);
 assert.deepEqual(changed(copy => { copy.register.tables.routine_results.agentKeys = { routine_results_agent_id_fkey: 'removes' }; }),
  ['routine_results.routine_results_agent_id_fkey has no action of cascade, set null, set default, restrict, no action']);
 // Only switched-off tables are listed: a key onto a table about people is not the register's to name.
 assert.deepEqual(changed(copy => { copy.register.tables.conversations.agentKeys = { conversations_agent_id_fkey: 'set null' }; }),
  ['conversations.conversations_agent_id_fkey is on the register, and conversations is not off']);
});

test('the register\'s page names what removing an Agent reaches in switched-off tables (#1107)', () => {
 const page = registerPage(readRegister());
 assert.match(page, /^## Removing an Agent reaches switched-off tables only through foreign keys \(13\)$/m);
 assert.match(page, /^\| `agent_rules` \| `agent_rules_agent_id_fkey` \| set null \|$/m);
 assert.match(page, /^\| `agent_change_proposals` \| `agent_change_proposals_proposed_by_fkey` \| cascade \|$/m);
 assert.match(page, /leaves with its table in that table's removal spec/);
});

test('an Add-on\'s tables, made by its own migrations, each have their reason there as the table\'s comment (#1367, #1821)', () => {
 const planBoard = tree().addons.get('plan-board');
 assert.ok(planBoard?.tables.includes('boards') && planBoard.tables.includes('migrations'), 'the Plan board\'s migrations and runner are read');
 // A table a later migration drops leaves the register, its reason with it (#3420).
 assert.ok(!planBoard?.tables.includes('focus_blocks') && !planBoard?.reasons.has('focus_blocks'), 'the Planner\'s focus time is gone');
 assert.deepEqual(addonMigrationDrops('drop table plan_board.focus_blocks;\nDROP TABLE IF EXISTS plan_board.old ;'), ['focus_blocks', 'old']);
 // A card's description images are the files table's alone; its attachments are another table's, in the storage (#1719).
 assert.match(planBoard?.reasons.get('files') ?? '', /description's editor.*install's storage under the Company/);
 assert.doesNotMatch(planBoard?.reasons.get('files') ?? '', /attachments/);
 assert.deepEqual(addonMigrationTables('create table if not exists plan_board.cards (id int);\nCREATE TABLE plan_board.lists(\n'), ['cards', 'lists']);
 assert.deepEqual(addonMigrationReasons("comment on table plan_board.cards is 'A card''s row.';\nCOMMENT ON TABLE plan_board.lists IS 'Lists.' ;"), [['cards', 'A card\'s row.'], ['lists', 'Lists.']]);
 // A later `is null` takes the reason away, as the database does: the table is then without one.
 assert.deepEqual(addonMigrationReasons("comment on table plan_board.cards is 'Cards.';\ncomment on table plan_board.cards is null;"), [['cards', 'Cards.'], ['cards', '']]);
 const faults = extra => registerFaults({ ...tree(), ...extra });
 const withTable = (/** @type {string} */ name, /** @type {string|undefined} */ why) => new Map([...tree().addons, ['plan-board', {
  tables: [...planBoard.tables, name], reasons: new Map([...planBoard.reasons, ...(why === undefined ? [] : [[name, why]])]) }]]);
 assert.deepEqual(faults({ addons: withTable('stickers') }), ['plan-board\'s migrations make stickers and give it no reason (comment on table)']);
 assert.deepEqual(faults({ addons: withTable('stickers', ' ') }), ['plan-board\'s migrations make stickers and give it no reason (comment on table)']);
 assert.deepEqual(faults({ addons: withTable('stickers', 'Stickers.') }), []);
 assert.deepEqual(faults({ addons: new Map([['plan-board', { ...planBoard, reasons: new Map([...planBoard.reasons, ...addonMigrationReasons('comment on table plan_board.boards is null;')]) }]]) }), ['plan-board\'s migrations make boards and give it no reason (comment on table)']);
 assert.deepEqual(faults({ addons: new Map([['plan-board', { ...planBoard, reasons: new Map([...planBoard.reasons, ['gone', 'Gone.']]) }]]) }), ['plan-board\'s migrations give gone a reason and make no such table']);
 // The shared register lists none of them, so a feature that makes a table edits no shared file.
 assert.deepEqual(faults({ register: { ...readRegister(), addons: {} } }), ['the register lists Add-on tables, whose reasons are their comments in the Add-on\'s migrations']);
});
