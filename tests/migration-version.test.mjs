import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { checkoutVersions, dayAfter, migrationVersion, ruleStart, versionOf, versionParts } from '../scripts/migration-version.mjs';

// ADR 0047 (#1629): a new migration's version is made from its own ticket, so two pull requests built from the same
// `main` never meet on one version and none of them waits for another to merge to learn its number.
const migrations=readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')&&!name.endsWith('.verify.sql')).sort();

// What is wrong with one migration's version by the rule, or null. `versions` are every migration's in the checkout: its
// day is at most the day after the newest version of another ticket that sorts below it, so no version runs ahead of
// the main it was made from (a pull request made from an older main has an earlier day, which is the rule too).
function breaksRule(name,firstLine,versions=[]) {
 const version=versionOf(name);
 const parts=versionParts(version);
 if(parts?.ticket===0) return `${name}: the next version after main's is the old rule; take one with node scripts/migration-version.mjs <ticket> <name> (ADR 0047)`;
 if(!parts) return `${name}: a new migration's version is YYYYMMDD, its ticket in five digits and its place (node scripts/migration-version.mjs <ticket> <name>)`;
 const day=new Date(`${parts.day.slice(0,4)}-${parts.day.slice(4,6)}-${parts.day.slice(6,8)}T00:00:00Z`);
 if(Number.isNaN(day.getTime())||day.toISOString().slice(0,10).replaceAll('-','')!==parts.day) return `${name}: ${parts.day} is not a day`;
 const ticket=/#(\d+)/.exec(firstLine)?.[1];
 if(Number(ticket)!==parts.ticket) return `${name}: its version names ticket #${parts.ticket}, its first line ${ticket?`#${ticket}`:'no ticket'}`;
 const below=versions.filter(other=>other<version&&versionParts(other)?.ticket!==parts.ticket).at(-1);
 if(below&&parts.day>dayAfter(below.slice(0,8))) return `${name}: its day is past the day after ${below}, the newest version of another ticket below it`;
 return null;
}

// The line that names a migration's ticket: its first, or its second in a cutover that drops tables, whose first line
// must stay exactly `-- drops tables` for the installer to back the install up first (scripts/install.sh, #1295).
const ticketLine=sql=>{ const [first,second='']=sql.split('\n'); return first==='-- drops tables'?second:first; };

// The versions from before the rule are a closed list: a migration added below the rule's start would sort among them.
const beforeRule=289;

test('a migration added since the rule began has the version the rule makes, and none is added before it', () => {
 const before=migrations.filter(name=>versionOf(name)<=ruleStart);
 assert.equal(before.length,beforeRule,'a migration was added with a version at or before the rule\'s start: take one with node scripts/migration-version.mjs <ticket> <name>');
 assert.equal(before.at(-1),'20270615000000_person_voice.sql');
 const versions=migrations.map(versionOf);
 const problems=migrations.filter(name=>versionOf(name)>ruleStart)
  .map(name=>breaksRule(name,ticketLine(readFileSync(`supabase/migrations/${name}`,'utf8')),versions)).filter(Boolean);
 assert.deepEqual(problems,[]);
});

test('the check fails a new migration whose version is not the rule\'s, and passes one that is', () => {
 assert.match(breaksRule('20270616000000_next_after_main.sql','-- #1629: …'),/the next version after main's is the old rule/);
 assert.match(breaksRule('20270616000001_next_after_main.sql','-- #1629: …'),/the next version after main's is the old rule/);
 assert.match(breaksRule('20270616016290_x.sql','-- #1634: …'),/names ticket #1629, its first line #1634/);
 assert.match(breaksRule('20270616016290_x.sql','-- no ticket'),/its first line no ticket/);
 assert.match(breaksRule('20271131016290_x.sql','-- #1629: …'),/20271131 is not a day/);
 assert.match(breaksRule('20270614016290_x.sql','-- #1629: …'),/a new migration's version is/,'a version at or before the rule\'s start');
 assert.equal(breaksRule('20270616016290_x.sql','-- #1629 (spec #1365): …'),null);
 // The day is the rule's: no later than the day after the newest version of another ticket below it.
 const main=['20270614000000','20270615000000'];
 assert.match(breaksRule('20991231016290_x.sql','-- #1629: …',[...main,'20991231016290']),/past the day after 20270615000000/);
 assert.equal(breaksRule('20270616016340_x.sql','-- #1634: …',[...main,'20270616016290','20270616016340']),null,'two made from one main, merged in either order');
 assert.equal(breaksRule('20270616016291_x.sql','-- #1629: …',[...main,'20270616016290','20270616016291']),null,'a ticket\'s second migration');
 // A cutover that drops tables keeps `-- drops tables` as its first line and names its ticket on the next.
 assert.equal(ticketLine('-- drops tables\n-- #1629: the old tables go.\ndrop table x;'),'-- #1629: the old tables go.');
 assert.equal(ticketLine('-- #1629: …\nselect 1;'),'-- #1629: …');
 assert.equal(breaksRule('20270616016290_x_cutover.sql',ticketLine('-- drops tables\n-- #1629: …')),null);
 // The one version on main that is not the next whole number came before the rule and is not read as a ticket.
 assert.equal(versionParts('20270613135400'),null);
});

test('two migrations added from the same main by the rule get different versions, each after main', () => {
 const main=checkoutVersions().filter(version=>version<=ruleStart);
 const newest=main.at(-1);
 const first=migrationVersion(main,1629);
 const second=migrationVersion(main,1634);
 assert.notEqual(first,second);
 assert.equal(first,'20270616016290');
 assert.equal(second,'20270616016340');
 assert.ok(first>newest&&second>newest,'each sorts after every migration it was written against');
 // One pull request's second migration takes the next place on the same day.
 const own=migrationVersion([...main,first],1629);
 assert.equal(own,'20270616016291');
 // A migration deleted from the middle of a pull request's places never gives a remaining one's version again.
 assert.equal(migrationVersion([...main,'20270616016290','20270616016292'],1629),'20270616016293');
 // Merged in either order, the next pull request sorts after both.
 assert.equal(migrationVersion([...main,first,second],1640),'20270617016400');
 // A pull request built on an older main still differs from one built on the newer.
 assert.notEqual(migrationVersion(main.slice(0,-3),1629),migrationVersion(main,1634));
 // Across a month and a year the day stays a day.
 assert.equal(migrationVersion(['20271231016290'],1700),'20280101017000');
 // Every pair of tickets and places from one main is distinct.
 const made=new Set();
 for(let ticket=1;ticket<=300;ticket++) {
  let versions=main;
  for(let place=0;place<3;place++) { const version=migrationVersion(versions,ticket); made.add(version); versions=[...versions,version]; }
 }
 assert.equal(made.size,900);
 assert.throws(()=>migrationVersion(main,100000),/1 to 99999/);
});

test('the command prints the new file\'s path', () => {
 const result=spawnSync(process.execPath,['scripts/migration-version.mjs','1629','agent_x'],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.match(result.stdout.trim(),/^supabase\/migrations\/\d{8}016290_agent_x\.sql$/);
 assert.equal(spawnSync(process.execPath,['scripts/migration-version.mjs','x'],{encoding:'utf8'}).status,2);
});
