import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADR, PAGE, REGISTER, adrExceptionLoops, readRegister, registerCounts, registerFaults, registerPage, repeatedKeys, snapshotColumns, snapshotTables, workerLoops } from '../scripts/register.mjs';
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
 loops: workerLoops(readFileSync('worker/index.mjs', 'utf8')),
 off: switchedOffTables(),
 offColumns: switchedOffColumns(),
 repeated: [...repeatedKeys(text, 'tables'), ...repeatedKeys(text, 'loops')],
 adr: adrExceptionLoops(readFileSync(ADR, 'utf8')),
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
 assert.ok(tables.includes('companies') && tables.includes('work_cards'), 'the snapshot\'s tables are read');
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
 assert.deepEqual(changed(copy => { delete copy.register.tables.work_cards.check; }), ['work_cards is off with no check named']);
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
 assert.deepEqual(changed(copy => { copy.register.tables.work_cards.group = 'people'; }), ['work_cards is listed by tests/old-board-off.test.mjs and is not off on the register']);
 assert.deepEqual(changed(copy => { copy.register.tables.companies = { group: 'off', why: 'Gone.', check: 'tests/removed-off.test.mjs' }; }), ['companies is off on the register and no switch-off check lists it']);
 assert.deepEqual(changed(copy => { copy.off.set('members', ['tests/removed-off.test.mjs']); }), ['members is listed by tests/removed-off.test.mjs and is not off on the register']);
 assert.deepEqual(changed(copy => { copy.register.tables.work_cards.check = 'tests/channels-off.test.mjs'; }), ['work_cards names tests/channels-off.test.mjs, and tests/old-board-off.test.mjs lists it']);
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
