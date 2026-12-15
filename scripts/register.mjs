#!/usr/bin/env node
// The register of tables and worker loops (#1033, ADR 0036 item 3): supabase/register.json lists every table of the
// schema snapshot and every loop the worker starts, each with its group or its kind and the reason it exists, so a new
// table or loop is a line somebody wrote on purpose and a reviewer read. tests/register.test.mjs runs `registerFaults`
// against the tracked tree; docs/register.md is `registerPage` of the register, with the counts "done" is read from.
//
// Usage: node scripts/register.mjs write|--print
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const REGISTER = 'supabase/register.json';
export const PAGE = 'docs/register.md';
export const ADR = 'docs/adr/0036-the-move-onto-hermes-ends-at-a-count.md';
export const groups = ['people', 'install', 'exception', 'off'];
// The field a group's entry must also carry, and the column the page shows it under.
/** @type {Record<string,{field:'goes'|'check',label:string,fault:string}>} */
const groupField = {
 exception: { field: 'goes', label: 'What lets it go', fault: 'is an exception with nothing that lets it go' },
 off: { field: 'check', label: 'Guarded by', fault: 'is off with no check named' },
};
const copies = 'copies from the Engine';
export const kinds = ['pushes to the Engine', 'checks and corrects', 'serves the Activity log', 'drives Runs', copies];
// What a foreign key onto the Agents table does to its row when an Agent is removed, and how a fault says it (#1107).
// `restrict` and `no action` are read too: such a key would refuse the removal, and the check must show it.
const keyWording = /** @type {Record<string,string>} */ ({
 cascade: 'cascades into', 'set null': 'sets its Agent to null in', 'set default': 'sets its Agent to its default in', restrict: 'refuses the removal from', 'no action': 'refuses the removal from',
});
export const keyActions = Object.keys(keyWording);
const keyAction = new RegExp(`\\bON DELETE (${keyActions.join('|')})\\b`, 'i');

/**
 * @typedef {{group:string,why:string,goes?:string,check?:string,columns?:Record<string,string>,agentKeys?:Record<string,string>}} TableEntry
 * @typedef {{kind:string,does:string,why?:string}} LoopEntry
 * @typedef {{does:string,gone:string}} GoneLoopEntry
 * @typedef {{about?:string,tables:Record<string,TableEntry>,loops:Record<string,LoopEntry>,gone?:Record<string,GoneLoopEntry>}} Register
 */

/** @returns {Register} */
export const readRegister = (path = REGISTER) => JSON.parse(readFileSync(path, 'utf8'));
/** The worker loops ADR 0036's exceptions record, by the name each bullet gives in that section alone (#1100). @param {string} text */
export const adrExceptionLoops = text => [...((text.split('## Exceptions to item 3')[1] || '').split(/\n## /)[0]).matchAll(/\*\*The worker's "([^"]+)" loop\*\*/gi)].map(match => match[1]);
/** Every table the schema snapshot makes, in its order. @param {string} schema */
// An Add-on's tables (#1367, ADR 0045 item 2) are made by its own migrations in its own schema when its container starts,
// not by gtmworks's: they are read from addons/<add-on>/migrations, each `create table [if not exists] <schema>.<name>`.
// A table's reason is its comment, said in the Add-on's own migrations (#1821): `comment on table <schema>.<name> is '…'`.
// A later comment on one table takes the place of an earlier one, as in the database, and `is null` takes it away.
export const addonMigrationReasons = sql => [...sql.matchAll(/^comment on table (\w+)\.(\w+) is (?:'((?:[^']|'')*)'|(null))\s*;/gim)].map(match => [match[2], match[4] ? '' : match[3].replace(/''/g, "'")]);
export const addonMigrationTables = sql => [...sql.matchAll(/^create table (?:if not exists )?(\w+)\.(\w+)\s*\(/gim)].map(match => match[2]);
// A table an Add-on's later migration drops leaves its register with its reason (#3420): `drop table [if exists] <schema>.<name>`.
export const addonMigrationDrops = sql => [...sql.matchAll(/^drop table (?:if exists )?(\w+)\.(\w+)\s*;/gim)].map(match => match[2]);
// The table an Add-on's own migration runner makes to record what it applied (addons/plan-board/store/migrations.mjs),
// read from any of its code, in its folders too (#1701).
const addonCodeTables = code => [...code.matchAll(/'create table if not exists (\w+)\.(\w+) \(/gi)].map(match => match[2]);
/**
 * Every Add-on's tables, by its folder under addons/: its migrations' and its runner's, and the reason its migrations
 * give each table. @returns {Map<string,{tables:string[],reasons:Map<string,string>}>}
 */
export function addonTables(root = 'addons') {
 const found = new Map();
 for (const addon of readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()) {
  let files = [];
  try { files = readdirSync(`${root}/${addon}/migrations`).filter(name => name.endsWith('.sql')).sort(); } catch { continue; }
  const code = readdirSync(`${root}/${addon}`, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.mjs') && !name.split('/').includes('node_modules')).sort();
  const sql = files.map(name => readFileSync(`${root}/${addon}/migrations/${name}`, 'utf8'));
  const tables = code.flatMap(name => addonCodeTables(readFileSync(`${root}/${addon}/${name}`, 'utf8')));
  const reasons = new Map();
  for (const one of sql) {
   tables.push(...addonMigrationTables(one));
   for (const [table, reason] of addonMigrationReasons(one)) reasons.set(table, reason);
   for (const dropped of addonMigrationDrops(one)) { tables.splice(0, tables.length, ...tables.filter(table => table !== dropped)); reasons.delete(dropped); }
  }
  found.set(addon, { tables, reasons });
 }
 return found;
}
export const snapshotTables = schema => [...schema.matchAll(/^CREATE TABLE public\.(\w+) \(/gm)].map(match => match[1]);
/** Every column the schema snapshot makes for each table. @param {string} schema @returns {Map<string,string[]>} */
export const snapshotColumns = schema => new Map([...schema.matchAll(/^CREATE TABLE public\.(\w+) \(([\s\S]*?)^\);/gm)]
 .map(match => [match[1], [...match[2].matchAll(/^    (?!CONSTRAINT\b)(\w+) /gm)].map(column => column[1])]));
/**
 * Every foreign key the schema snapshot makes onto the Agents table, `hermes_agents`, by its table and its name, with
 * what it does to its row when an Agent is removed (#1107). @param {string} schema @returns {Map<string,Map<string,string>>}
 */
export function snapshotAgentKeys(schema) {
 /** @type {Map<string,Map<string,string>>} */ const keys = new Map();
 for (const match of schema.matchAll(/^ALTER TABLE ONLY public\.(\w+)\n {4}ADD CONSTRAINT (\w+) FOREIGN KEY \([^)]*\) REFERENCES public\.hermes_agents\([^)]*\)([^;]*);/gm)) {
  const action = (keyAction.exec(match[3])?.[1] || 'no action').toLowerCase();
  keys.set(match[1], (keys.get(match[1]) || new Map()).set(match[2], action));
 }
 return keys;
}
/** The foreign keys onto the Agents table the register lists, in table order. @param {Register} register */
export const registerAgentKeys = register => Object.entries(register.tables).sort(([a], [b]) => a.localeCompare(b))
 .flatMap(([table, entry]) => Object.entries(entry.agentKeys || {}).map(([key, action]) => ({ table, key, action })));
/** Every loop the worker starts, by the name it gives `loop(...)`, in any quote. @param {string} worker */
export const workerLoops = worker => [...worker.matchAll(/(?<![\w.$])loop\s*\(\s*(['"`])((?:(?!\1)[^\\]|\\.)+)\1/g)].map(match => match[2]);
/**
 * JSON.parse keeps the last of two equal keys, so a name the register's text holds twice under `part` would hide one
 * entry: find it in the text itself, whatever its layout. @param {string} text @param {'tables'|'loops'} part
 */
export function repeatedKeys(text, part) {
 /** @type {string[]} */ const path = []; /** @type {string[]} */ const keys = [];
 let pending = '';
 for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:|"(?:[^"\\]|\\.)*"|[{}[\]]/g)) {
  if (token.endsWith(':')) {
   pending = JSON.parse(token.slice(0, -1).trim());
   if (path.length === 2 && path[1] === part) keys.push(pending);
  } else if (token === '{' || token === '[') { path.push(pending); pending = ''; }
  else if (token === '}' || token === ']') path.pop();
  else pending = '';
 }
 return [...new Set(keys.filter((key, at) => keys.indexOf(key) !== at))];
}

const said = (/** @type {unknown} */ text) => typeof text === 'string' && text.trim().length > 0;
const unexplained = (/** @type {LoopEntry} */ entry) => entry.kind === copies && !said(entry.why);

/**
 * Every way the register and the tree disagree, as sentences; none when it holds.
 * @param {{register:Register,tables:string[],loops:string[],off:Map<string,string[]>,offColumns?:Map<string,{column:string,checks:string[]}[]>,columns?:Map<string,string[]>,agentKeys?:Map<string,Map<string,string>>,repeated?:string[],adr?:string[]}} tree
 * `tables` are the snapshot's, `loops` the worker's, `off` each table a switch-off check lists with that check's file,
 * `offColumns` each column a switch-off check lists with that check's file, `columns` every table's columns in the snapshot,
 * `agentKeys` every foreign key of the snapshot onto the Agents table with its action, `adr` the loops ADR 0036's exceptions record.
 */
export function registerFaults({ register, tables, loops, off, offColumns = new Map(), columns = new Map(), agentKeys = new Map(), repeated = [], adr = [], addons = new Map() }) {
 const faults = repeated.map(name => `${name} is on the register twice`);
 // An Add-on's tables are registered in its own migrations, each with its reason as its comment (#1821): not here.
 if ('addons' in register) faults.push('the register lists Add-on tables, whose reasons are their comments in the Add-on\'s migrations');
 for (const [addon, { tables: made, reasons }] of addons) {
  for (const name of made) if (!said(reasons.get(name))) faults.push(`${addon}'s migrations make ${name} and give it no reason (comment on table)`);
  for (const name of reasons.keys()) if (!made.includes(name)) faults.push(`${addon}'s migrations give ${name} a reason and make no such table`);
 }
 const entries = register.tables || {}; const running = register.loops || {}; const gone = register.gone || {};
 for (const name of tables) if (!(name in entries)) faults.push(`${name} is in the schema snapshot and not on the register`);
 for (const [name, entry] of Object.entries(entries)) {
  if (!tables.includes(name)) faults.push(`${name} is on the register and not in the schema snapshot`);
  if (!groups.includes(entry.group)) faults.push(`${name} has no group of ${groups.join(', ')}`);
  if (!said(entry.why)) faults.push(`${name} has no reason`);
  const needs = groupField[entry.group];
  if (needs && !said(entry[needs.field])) faults.push(`${name} ${needs.fault}`);
  const listed = off.get(name) || [];
  if (entry.group === 'off' && listed.length === 0) faults.push(`${name} is off on the register and no switch-off check lists it`);
  if (entry.group !== 'off' && listed.length > 0) faults.push(`${name} is listed by ${listed.join(', ')} and is not off on the register`);
  if (entry.group === 'off' && listed.length > 0 && said(entry.check) && !listed.includes(entry.check || '')) faults.push(`${name} names ${entry.check}, and ${listed.join(', ')} lists it`);
 }
 for (const name of off.keys()) if (!(name in entries) && tables.includes(name)) faults.push(`${name} is listed by ${off.get(name)?.join(', ')} and is not on the register`);
 for (const [table, listed] of offColumns) {
  const made = columns.get(table) || [];
  for (const { column, checks } of listed) {
   if (!made.includes(column)) faults.push(`${table}.${column} is listed by ${checks.join(', ')} and the schema does not make it`);
   if (!(entries[table]?.columns || {})[column]) faults.push(`${table}.${column} is off in code and the register lacks it`);
  }
 }
 for (const [table, entry] of Object.entries(entries)) for (const [column, why] of Object.entries(entry.columns || {})) {
  if (!(columns.get(table) || []).includes(column)) faults.push(`${table}.${column} is a switched-off column the schema does not make`);
  if (!said(why)) faults.push(`${table}.${column} has no reason`);
  if (!(offColumns.get(table) || []).some(item => item.column === column)) faults.push(`${table}.${column} is on the register as switched off and no switch-off check lists it`);
 }
 // Removing an Agent reaches a switched-off table only through a foreign key onto the Agents table, and the register
 // names each one with its action, so the table's removal spec knows the key leaves with it (#1107).
 for (const [table, keys] of agentKeys) if (entries[table]?.group === 'off') for (const [key, action] of keys) {
  const listed = (entries[table].agentKeys || {})[key];
  if (listed === undefined) faults.push(`${table}.${key} ${keyWording[action]} a switched-off table when an Agent is removed, and the register lacks it`);
  else if (listed !== action && keyActions.includes(listed)) faults.push(`${table}.${key} is ${action} in the schema, and the register says ${listed}`);
 }
 for (const [table, entry] of Object.entries(entries)) for (const [key, action] of Object.entries(entry.agentKeys || {})) {
  if (!keyActions.includes(action)) faults.push(`${table}.${key} has no action of ${keyActions.join(', ')}`);
  if (entry.group !== 'off') faults.push(`${table}.${key} is on the register, and ${table} is not off`);
  else if (!agentKeys.get(table)?.has(key)) faults.push(`${table}.${key} is on the register and the schema makes no such key onto the Agents table`);
 }
 for (const name of new Set(loops)) if (!(name in running)) faults.push(`the worker runs the loop ${name}, which the register lacks`);
 for (const [name, entry] of Object.entries(running)) {
  if (!loops.includes(name)) faults.push(`the loop ${name} is on the register and the worker does not run it`);
  if (!kinds.includes(entry.kind)) faults.push(`the loop ${name} has no kind of ${kinds.join(', ')}`);
  if (!said(entry.does)) faults.push(`the loop ${name} does not say what it does`);
  if (unexplained(entry)) faults.push(`the loop ${name} copies from the Engine with no written reason`);
 }
 // Every loop that still copies from the Engine is an exception ADR 0036 records, and nothing else is (#1100).
 const recorded = new Set(adr);
 for (const [name, entry] of Object.entries(running)) if (entry.kind === copies && !recorded.has(name)) faults.push(`the loop ${name} copies from the Engine and ADR 0036's exceptions do not name it`);
 for (const name of recorded) {
  if (adr.filter(one => one === name).length > 1) faults.push(`ADR 0036's exceptions name the loop ${name} twice`);
  if (!loops.includes(name)) faults.push(`ADR 0036's exceptions name the loop ${name}, which the worker does not run`);
 }
 // A loop that is gone stays named with what it did and what took its place (#1098), so it never comes back unread.
 for (const [name, entry] of Object.entries(gone)) {
  if (loops.includes(name)) faults.push(`the worker runs the loop ${name}, which the register lists as gone`);
  if (name in running) faults.push(`the loop ${name} is on the register both running and gone`);
  if (!said(entry.does)) faults.push(`the gone loop ${name} does not say what it did`);
  if (!said(entry.gone)) faults.push(`the gone loop ${name} does not say what took its place`);
 }
 return faults;
}

/** How many tables are in each group and how many loops of each kind. @param {Register} register */
export function registerCounts(register) {
 const tables = Object.fromEntries(groups.map(group => [group, Object.values(register.tables).filter(entry => entry.group === group).length]));
 const loops = Object.fromEntries(kinds.map(kind => [kind, Object.values(register.loops).filter(entry => entry.kind === kind).length]));
 return { tables, loops };
}

const cell = (/** @type {string|undefined} */ text) => (text || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** docs/register.md, made from the register alone. @param {Register} register */
export function registerPage(register) {
 const { tables, loops } = registerCounts(register);
 const total = Object.values(register.tables).length;
 const offColumns = Object.values(register.tables).reduce((count, entry) => count + Object.keys(entry.columns || {}).length, 0);
 const done = tables.off === 0 && !Object.values(register.loops).some(unexplained);
 const lines = [
  '# The register of tables and worker loops',
  '',
  `Generated from \`${REGISTER}\` by \`node scripts/register.mjs write\`; never edit it by hand. \`tests/register.test.mjs\` fails when the register misses a table of \`supabase/schema.sql\` or a loop of \`worker/index.mjs\`, names one they lack, gives an entry no reason, puts a table in no group or in \`open\` (#1100), calls a table off that no switch-off check lists, misses a switched-off column one lists (#1033, #1090), leaves a loop that copies from the Engine out of ADR 0036's exceptions (#1100), the worker runs a loop the register lists as gone (#1098), or a foreign key from \`hermes_agents\` to a switched-off table is added, removed or changes its action without the register (#1107).`,
  '',
  `The move onto Hermes is done when no table is \`off\` and no loop copies from the Engine without a written reason (ADR 0036 item 3). A table carries one of four groups: ${groups.join(', ')}. Today: **${done ? 'done' : 'not done'}**.`,
  '',
  `## Counts`,
  '',
  `| Tables | ${total} |`,
  '|---|---|',
  ...groups.map(group => `| ${group} | ${tables[group]} |`),
  `| Switched-off columns | ${offColumns} |`,
  '',
  `| Loops | ${Object.values(register.loops).length} |`,
  '|---|---|',
  ...kinds.map(kind => `| ${kind} | ${loops[kind]} |`),
  '',
 ];
 const agentKeys = registerAgentKeys(register);
 if (agentKeys.length) lines.push(
  `## Removing an Agent reaches switched-off tables only through foreign keys (${agentKeys.length})`,
  '',
  'gtmworks\'s own code touches no switched-off table when an Agent is removed (#1091). The database\'s foreign keys onto `hermes_agents` still do: a `cascade` deletes the removed Agent\'s rows in that table, a `set null` writes its Agent id to null and keeps the row for the history that reads it. Each key leaves with its table in that table\'s removal spec (ADR 0036 item 6); none is dropped before (#1107).',
  '',
  '| Table | Foreign key | When an Agent is removed |',
  '|---|---|---|',
  ...agentKeys.map(({ table, key, action }) => `| \`${table}\` | \`${key}\` | ${action} |`),
  '',
 );
 for (const group of groups) {
  const rows = Object.entries(register.tables).filter(([, entry]) => entry.group === group);
  const extra = groupField[group];
  const columns = rows.some(([, entry]) => Object.keys(entry.columns || {}).length > 0);
  const head = ['Table', 'Why it exists', ...(columns ? ['Switched-off columns'] : []), ...(extra ? [extra.label] : [])];
  lines.push(`## Tables: ${group} (${rows.length})`, '', `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`);
  for (const [name, entry] of rows) {
   const more = extra && (extra.field === 'check' ? `\`${entry.check}\`` : entry[extra.field]);
   const off = Object.keys(entry.columns || {}).map(column => `\`${column}\``).join(', ');
   const cells = [`\`${name}\``, cell(entry.why), ...(columns ? [cell(off)] : []), ...(extra ? [cell(more || '')] : [])];
   lines.push(`| ${cells.join(' | ')} |`);
  }
  lines.push('');
 }
 lines.push('## Tables of the Add-ons', '', 'An Add-on\'s tables are made by its own migrations in its own schema when its container starts (ADR 0045 item 2), so they are not in `supabase/schema.sql`, and are not listed here: each one\'s reason is its comment, `comment on table`, in the Add-on\'s migrations (`addons/<add-on>/migrations/`, #1821), so a feature that makes a table edits no shared list. `tests/register.test.mjs` fails a table an Add-on\'s migrations make with no reason. In the database, `\\dt+ <schema>.*` shows them with their reasons.', '');
 lines.push(`## Worker loops (${Object.values(register.loops).length})`, '', '| Loop | Kind | What it does | Why it copies |', '|---|---|---|---|');
 for (const [name, entry] of Object.entries(register.loops)) lines.push(`| ${cell(name)} | ${entry.kind} | ${cell(entry.does)} | ${cell(entry.why)} |`);
 const gone = Object.entries(register.gone || {});
 if (gone.length) {
  lines.push('', `## Worker loops gone (${gone.length})`, '', '| Loop | What it did | What took its place |', '|---|---|---|');
  for (const [name, entry] of gone) lines.push(`| ${cell(name)} | ${cell(entry.does)} | ${cell(entry.gone)} |`);
 }
 return `${lines.join('\n')}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
 const register = readRegister();
 const page = registerPage(register);
 if (process.argv[2] === 'write') writeFileSync(PAGE, page);
 else if (process.argv[2] === '--print') process.stdout.write(page);
 else { console.error('usage: node scripts/register.mjs write|--print'); process.exit(2); }
 const { tables, loops } = registerCounts(register);
 if (process.argv[2] === 'write') console.log(`${PAGE}: tables ${JSON.stringify(tables)}, loops ${JSON.stringify(loops)}`);
}
