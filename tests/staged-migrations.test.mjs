import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// ADR 0023: an update applies every migration before this release's app starts, while the release it replaces still
// serves, and a migration whose name ends in _cutover only once this release's app and worker answer. So every other
// migration from the staged removal of Agent levels on keeps the database usable by the previous release: it takes no
// column, no table and no function signature away. The first step of that removal only adds; the cutover removes.
const migrations=readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')&&!name.endsWith('.verify.sql')).sort();
const read=name=>readFileSync(`supabase/migrations/${name}`,'utf8');
const firstStep='20270408100000_one_set_of_tools.sql';
const cutover='20270416000000_one_set_of_tools_cutover.sql';

// The Supabase CLI applies migrations in the numeric order of their versions, the installer and the local database in
// the order their names sort in: one order only while every version has the same 14 digits.
test('every migration version has 14 digits, so the order its name sorts in is the order it is applied in', () => {
 for(const name of readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')))
  assert.match(name,/^\d{14}_[a-z0-9_]+(\.verify)?\.sql$/,`${name} has a version of other than 14 digits`);
});

test('a migration before the cutover takes no column, table or function away that the previous release reads', () => {
 for(const name of migrations.filter(name=>name>=firstStep&&!name.endsWith('_cutover.sql'))) {
  const sql=read(name);
  assert.doesNotMatch(sql,/\bdrop\s+(column|table)\b/i,`${name} drops a column or a table`);
  assert.doesNotMatch(sql,/\balter\s+table\b[^;]*\brename\b/i,`${name} renames what the previous release reads`);
  // A function may be dropped only to be made again in the same file with every argument it had, in order, so the
  // previous release's call by name still reaches it.
  for(const [,fn,args] of sql.matchAll(/drop function (?:if exists )?public\.(\w+)\(([^)]*)\)/gi)) {
   const made=[...sql.matchAll(new RegExp(`create function public\\.${fn}\\(([^)]*)\\)`,'g'))].map(([,params])=>params);
   assert.ok(made.length,`${name} drops ${fn} and makes no new one`);
   const before=args.split(',').map(type=>type.trim()).filter(Boolean);
   const types=made[0].split(',').map(param=>param.trim().split(/\s+/)[1]).filter(Boolean);
   assert.deepEqual(types.slice(0,before.length),before,`${name} makes ${fn} again without every argument the previous release passes`);
  }
 }
});

// #981: an update runs its migrations in one transaction while the release it replaces keeps serving, and the failed
// install-sandbox-update run showed a worker session there reading companies and then conversations. The transaction takes
// both tables in that order before any migration alters them, so the two cannot deadlock; a fresh install has neither
// table yet, so the lock is skipped there.
test('the installer takes companies and conversations in the worker\'s order before it migrates', () => {
 const install=readFileSync('scripts/install.sh','utf8');
 const start=install.indexOf('apply_migrations() {');
 const block=install.slice(start,install.indexOf('\n}\n',start));
 assert.match(block,/both_tables/,'the lock is taken only where both tables exist');
 assert.match(block,/lock table public\.companies, public\.conversations in access exclusive mode;/);
 assert.ok(block.indexOf('lock table public.companies')<block.indexOf('for file in supabase/migrations/*.sql'),'the lock comes before every migration');
});

test('the first step of the levels removal keeps the level, and the cutover removes it after every other migration', () => {
 const first=read(firstStep);
 for(const kept of [/companies drop column agent_level/,/drop column tools_level/,/drop column tools_policy/,/drop function[^;]*set_agent_level/,/drop function[^;]*engine_tool_policy/])
  assert.doesNotMatch(first,kept);
 // The previous release's call that makes an Agent for Lead keeps its meaning: one naming no own_profile takes its path.
 assert.match(first,/own_level integer default null, own_policy integer default null, own_answers boolean default true, own_profile boolean default null/);
 assert.match(first,/if own_profile is null then/);
 const last=read(cutover);
 for(const removed of [/alter table public\.companies drop column agent_level;/,/drop column tools_level;/,/drop column tools_policy;/,
  /drop function if exists public\.set_agent_level\(uuid,integer\);/,/drop function if exists public\.engine_tool_policy\(\);/])
  assert.match(last,removed);
 assert.ok(migrations.indexOf(cutover)>migrations.indexOf(firstStep),'the cutover sorts after the first step it follows');
});

// The installer applies a cutover by its name, after every other migration, wherever its name sorts; the Supabase CLI
// and the local database apply it in the order the names sort. So a migration whose name sorts after the cutover (once
// no version is left before it) is applied after the cutover there and before it on an install: the same only when it
// makes nothing the cutover makes and reads nothing the cutover takes away. A later cutover is the exception: the
// installer applies every cutover in the order its name sorts, so it follows this one on an install too (#883).
test('a migration sorting after the cutover makes nothing the cutover makes and reads nothing it takes away', () => {
 const last=read(cutover);
 const made=new Set([...last.matchAll(/create (?:or replace )?(?:function|view|trigger|policy) (?:public\.)?"?(\w+)/gi)].map(([,name])=>name));
 const removed=new Set([...last.matchAll(/drop (?:function|table|column|policy|view|trigger)(?: if exists)? (?:public\.)?"?(\w+)/gi)].map(([,name])=>name));
 assert.ok(made.size&&removed.size,'the cutover makes and removes what it names');
 for(const name of migrations.slice(migrations.indexOf(cutover)+1).filter(name=>!name.endsWith('_cutover.sql'))) {
  const sql=read(name);
  for(const word of [...made,...removed]) assert.doesNotMatch(sql,new RegExp(`\\b${word}\\b`),`${name} names ${word}, which the cutover makes or takes away`);
 }
});

// #1152: the installer applies every cutover after every other migration, so a function a migration remakes after a
// cutover made it would be the cutover's on an install and the migration's everywhere else. The file that makes each
// function last is the same in both orders: a function a cutover makes is remade by a later cutover only.
test('each function is last made by the same migration in the order names sort and in the installer\'s order', () => {
 const installed=[...migrations.filter(name=>!name.endsWith('_cutover.sql')),...migrations.filter(name=>name.endsWith('_cutover.sql'))];
 const lastMaker=order=>{ const last=new Map(); for(const name of order) for(const [,fn] of read(name).matchAll(/create (?:or replace )?function (?:public\.)?"?(\w+)/gi)) last.set(fn,name); return last; };
 const sorted=lastMaker(migrations); const install=lastMaker(installed);
 for(const [fn,name] of sorted) assert.equal(install.get(fn),name,`${fn} is last made by ${name}, but by ${install.get(fn)} on an install`);
});

test('the installer applies the cutover only once this release answers, and puts the previous Engines back when an update cannot start its own', () => {
 const install=readFileSync('scripts/install.sh','utf8');
 assert.match(install,/\*_cutover\.sql\) \[ "\$stage" = cutover \] \|\| continue;;/);
 const early=install.indexOf('\napply_migrations\n');
 const engines=install.indexOf('if ! engines_up; then');
 const app=install.indexOf('compose up -d --wait --wait-timeout 300\n',engines);
 const health=install.indexOf("compose exec -T web node -e \"for(const url of");
 const late=install.indexOf('\napply_migrations cutover ||');
 assert.ok(early>0&&early<engines&&engines<app&&app<health&&health<late,'migrations, Engines, app, health, cutover');
 assert.match(install.slice(engines,app),/restore_previous_engine/);
 // The previous sandboxes start again from the image the previous run recorded: this run's is dropped, and a source
 // build's previous image, kept under its own name before the tag was rebuilt, gets the tag back.
 const restore=install.slice(install.indexOf('restore_previous_engine() {'),install.indexOf('\n}\n',install.indexOf('restore_previous_engine() {')));
 const filesBack=install.slice(install.indexOf('previous_engine_files_kept_back() {'),install.indexOf('\n}\n',install.indexOf('previous_engine_files_kept_back() {')));
 assert.ok(restore.indexOf('previous_engine_files_kept_back || return 1')>=0&&restore.indexOf('previous_engine_files_kept_back || return 1')<restore.indexOf('engine "$name" up -d'),'the files and the image go back before the Engines start');
 // The files this release brought go only once every Engine runs from the previous ones (#554).
 assert.ok(restore.indexOf('engine "$name" up -d')<restore.indexOf('new_engine_files_removed'),'and the new ones only after');
 assert.match(filesBack,/rm -f \.install-lock\/work-sandbox-image/);
 // Each restored sandbox gets its own Engine's key, read again per Engine, never the one another Company's start left.
 assert.match(restore,/for name in \$\(engine_names\); do[\s\S]*sandbox_key=\n[\s\S]*sandbox_keys "\$name"[\s\S]*engine "\$name" up -d --remove-orphans/);
 assert.match(restore,/engine "\$name" up -d --remove-orphans[\s\S]*sandbox_reachable "\$name"/,'and each restored sandbox is reached over SSH by its own Engine');
 assert.match(filesBack,/docker tag "\$work_sandbox_tag-previous" "\$work_sandbox_tag"/);
 const build=install.slice(install.indexOf('work_sandbox_image() {'));
 assert.ok(build.indexOf('docker tag "$work_sandbox_tag" "$work_sandbox_tag-previous"')<build.indexOf('docker build --tag "$work_sandbox_tag" sandbox'),'the running image keeps a name before the build replaces its tag');
 // The previous release's Engine files are kept before an update replaces anything, in both kinds of update.
 assert.equal(install.match(/\n {2}keep_previous_engine \|\| exit 1\n/g)?.length,2);
 // A restore applies the cutover too, once the restored install answers.
 assert.match(install,/apply_migrations \|\| return 1[\s\S]*apply_migrations cutover \|\| \{ echo 'The restore finished/);
});

// #1295, ADR 0036 item 6: a table is dropped only after a full backup that was checked. A cutover that drops a table says
// so on its first line, `-- drops tables`, and an update that would apply it backs the install up and checks the archive
// first (scripts/install.sh backup_before_drop). Only the role agents' cutover drops tables without it: it was released
// before the backup was, and an update that takes it starts from a release whose install the backup does not cover.
test('a cutover that drops a table says so on its first line, so the update backs up first', () => {
 const released=['20270418000001_legacy_role_agents_cutover.sql'];
 for(const name of migrations.filter(name=>name.endsWith('_cutover.sql'))) {
  const sql=read(name),code=sql.replace(/--[^\n]*/g,'');
  const drops=/\bdrop\s+table\b/i.test(code),marked=sql.split('\n')[0]==='-- drops tables';
  if(released.includes(name)) { assert.ok(drops&&!marked,`${name} is the one released cutover that drops tables unmarked`); continue; }
  assert.equal(marked,drops,drops?`${name} drops a table: its first line must be -- drops tables`:`${name} drops no table: it takes no backup's marker`);
 }
 for(const name of migrations.filter(name=>!name.endsWith('_cutover.sql')))
  assert.notEqual(read(name).split('\n')[0],'-- drops tables',`${name} is no cutover: only a cutover's marker makes the update back up`);
 const install=readFileSync('scripts/install.sh','utf8');
 assert.match(install,/\[ "\$\(head -n 1 "\$file"\)" = '-- drops tables' \]/);
 assert.ok(install.indexOf('backup_before_drop || exit 1\napply_migrations\n')>0,'the backup comes right before the first migration');
});

// #4495: while the pages switch with people at work, nobody may wait on a migration for longer than a moment. What the
// database answers to these limits was run on the pinned Postgres; here, what is sent, and what is made of each answer.
test('while people work only what is new is sent, under limits, and one that needs longer applies nothing and says so',t=>{
 const install=readFileSync('scripts/install.sh','utf8'); const start=install.indexOf('apply_migrations() {');
 const block=install.slice(start,install.indexOf('\n}\n',start)+3);
 const run=(/** @type {string} */ applied,answers=/** @type {string[]} */([]),env={GTMWORKS_PAGES_SWITCH:'yes'})=>{
  const dir=mkdtempSync(join(tmpdir(),'gtmworks-moment-')); t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(dir,'supabase/migrations'),{recursive:true}); mkdirSync(join(dir,'.install-lock'));
  for(const name of ['001.sql','002.sql','002.verify.sql']) writeFileSync(join(dir,'supabase/migrations',name),'');
  writeFileSync(join(dir,'applied'),applied); answers.forEach((answer,at)=>writeFileSync(join(dir,`answer-${at+1}`),answer));
  // Each transaction sent is kept; the database answers it as the file of its number says, and takes it when there is none.
  const done=spawnSync('sh',['-c',`sleep() { :; }
compose() { case "$*" in *'select name from'*) cat applied; return;; esac
 n=$(($(cat tries 2> /dev/null || echo 0)+1)); echo $n > tries; cat > "sent-$n"; [ ! -f "answer-$n" ] || { cat "answer-$n" >&2; return 3; }; }
${block}apply_migrations`],{cwd:dir,encoding:'utf8',env:{...process.env,GTMWORKS_PAGES_SWITCH:'',...env}});
  const sent=readdirSync(dir).filter(name=>name.startsWith('sent-')).map(name=>readFileSync(join(dir,name),'utf8'));
  return {status:done.status,sent,said:done.stderr};
 };
 const lock='ERROR:  canceling statement due to lock timeout\n', slow='FATAL:  terminating connection due to transaction timeout\n';
 assert.deepEqual([run('001.sql\n002.sql\n').status,run('001.sql\n002.sql\n').sent],[0,[]],'nothing new, so no lock is taken');
 const one=run('001.sql\n');
 assert.equal(one.status,0); assert.match(one.sent[0],/\\ir \/migrations\/002\.sql/); assert.doesNotMatch(one.sent[0],/001\.sql|verify/);
 assert.ok(one.sent[0].indexOf("lock_timeout='800ms'; set local transaction_timeout='1800ms'")<one.sent[0].indexOf('lock table public.companies'),'the limits come before the lock');
 assert.deepEqual([run('001.sql\n',[lock,lock]).status,run('001.sql\n',[lock,lock]).sent.length],[0,3],'a lock not had is asked for again');
 const never=run('001.sql\n',Array(5).fill(slow)); assert.deepEqual([never.status,never.sent.length],[85,5]);
 assert.equal(run('001.sql\n',['ERROR:  relation "x" already exists\n']).status,3,'any other failure stops at once');
 // Any other update sends what it did: every migration, and no limit.
 const usual=run('001.sql\n',[],{GTMWORKS_PAGES_SWITCH:''}); assert.match(usual.sent[0],/\\ir \/migrations\/001\.sql/); assert.doesNotMatch(usual.sent[0],/timeout/);
});
