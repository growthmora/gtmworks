import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hex, mainHex, mainRef, machine, ok } from './get-machine.mjs';

// When the pages move while people and Agents work (#4495, ADR 0088), what holds them, and what each end leaves, on the
// machine of tests/get-machine.mjs. The switch itself (scripts/pages-switch.sh) is played here by a script that writes down
// what it was asked and keeps the state file as the real one does; the real one is proved in pages-switch.test.mjs.
const newer=hex('9');
const newerRef=mainRef.replace(mainHex,newer);
const played=`#!/bin/sh
cd "$(dirname "$0")/.." || exit 1
echo "$*" >> "$SWITCH_LOG"
state=.gtmworks-switch/state
now() { sed -n "s/^$1=//p" "$state" 2> /dev/null | tail -n 1; }
case "$1" in
 begin) [ -z "\${BEGIN_FAILS:-}" ] || exit 1; mkdir -p .gtmworks-switch/previous
  for one in install.sh docker-compose.install.yml gtmworks.sh .install-release .gtmworks-version; do cp "$one" ".gtmworks-switch/previous/$one"; done
  printf 'new_release=%s\\nseen=%s\\nphase=placed\\n' "$2" "$3" > "$state";;
 commit) printf 'phase=kept\\nlive=%s\\nold_web=web-1\\nnew_web=web-2\\nopen=2\\n' "$(date +%s)" >> "$state"
  echo "$(now new_release) built=$2 seen=$(now seen) began=1 live=$(date +%s)" >> .gtmworks-switches;;
 undo|back) [ -z "\${UNDO_FAILS:-}" ] || exit 1; [ -f "$state" ] || exit 0
  for one in install.sh docker-compose.install.yml gtmworks.sh .install-release .gtmworks-version; do cp ".gtmworks-switch/previous/$one" "$one"; done; rm -f .gtmworks-pending; rm -rf .gtmworks-pending.d; rm -f "$state";;
 watch) [ -z "\${WATCH_ENDS:-}" ] || { echo 'The new version stopped answering: the visitors go back to the version before.' >&2; sh "$0" undo; exit "$WATCH_ENDS"; };;
 tick) [ -z "\${TICK_ENDS:-}" ] || { sh "$0" undo; exit "$TICK_ENDS"; }; [ -z "\${TICK_REMOVES:-}" ] || rm -f "$state";;
 settle) rm -f "$state";;
esac
exit 0
`;
/** An install on main with the switch on, at work: someone used it a minute ago and an Agent works. @param {import('node:test').TestContext} t */
function working(t,{on=true}={}) {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 m.freeze(Date.UTC(2026,11,24,12)/1000);
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 writeFileSync(join(m.root,'switch.sh'),played);
 // An Engine that runs from files of its own, as every install's do since #4492.
 mkdirSync(join(m.dir,'.engines/first'),{recursive:true});
 writeFileSync(join(m.dir,'.engines/first/.env'),'ENGINE_NAME=gtmworks-engine-first\nENGINE_KEY=k\nENGINE_TEMPLATE=.engines/.releases/a/scripts/engine-template-1.yml\nENGINE_PLUGIN_REVISION=aaaaaaaaaaaa\n');
 const log=join(m.root,'switch.log');
 const busy=()=>{ m.setRow('button=t auto=t state=idle used=60'); m.clear(); m.clearUpdates(); rmSync(log,{force:true}); };
 const env={MAIN_HEX:newer,AGENTS_FOLLOW:'yes',TZ:'UTC',BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working',SWITCH_SCRIPT:join(m.root,'switch.sh'),SWITCH_LOG:log,
  GTMWORKS_WARM_MEM_MB:'4096',GTMWORKS_WARM_DISK_MB:'20000',GTMWORKS_SWITCH_WATCH:'0'};
 const run=(extra={},args=['updater'])=>m.gtmworks(args,{extra:{...env,...extra}});
 if(on) ok(run({},['pages-switch','on']));
 busy();
 return {m,run,busy,asked:()=>existsSync(log)?readFileSync(log,'utf8').split('\n').filter(Boolean).map(line=>line.split(' ')[0]):[],
  why:()=>m.updates().filter(line=>line.startsWith('pages-waiting')),reason:()=>/The automatic update waits[^\n]*/.exec(m.file('.gtmworks-updater.log'))?.[0]??''};
}

test('it does nothing until it is turned on for this very install and machine, and one command turns it off again',t=>{
 const {m,run,busy,asked,reason}=working(t,{on:false});
 const nothing=(why)=>{ busy(); ok(run()); assert.deepEqual([asked(),m.steps()],[[],[]],why); assert.match(reason(),/^The automatic update waits for a quiet hour: /,why); assert.doesNotMatch(reason(),/pages did not go first/,why); };
 nothing('never turned on');
 const marker=join(m.home,'.local/state/gtmworks/pages-switch');
 // A marker of another folder or machine, and a value from the environment, turn nothing on.
 writeFileSync(marker,`schema=1\ninstall=/somewhere/else\nhost=another\n`); nothing('another install');
 writeFileSync(marker,`schema=1\ninstall=${realpathSync(m.dir)}\nhost=another\n`); nothing('another machine');
 rmSync(marker); busy(); ok(run({GTMWORKS_PAGES_SWITCH:'yes'})); assert.deepEqual(asked(),[],'the environment turns nothing on');
 ok(run({},['pages-switch','on'])); busy(); ok(run());
 assert.deepEqual(asked(),['begin','commit','watch']);
 ok(run({},['pages-switch','off'])); assert.equal(existsSync(marker),false);
 m.setRow('button=t auto=t state=idle used=60');
 const status=run({},['status']); assert.doesNotMatch(status.stdout,/The pages move to each newer version/);
 // An install that follows tagged releases cannot have it.
 const tagged=machine(t); ok(tagged.line(['--version','v1.2.3']));
 const refused=tagged.gtmworks(['pages-switch','on']); assert.equal(refused.status,1); assert.match(refused.stderr,/Only an install that follows the main channel/);
});

test('while people and Agents work the pages go in at once, with only a copy of the database, and the time to live is recorded',t=>{
 const {m,run,asked}=working(t);
 const done=run();
 ok(done,m.file('.gtmworks-updater.log'));
 assert.deepEqual(asked(),['begin','commit','watch']);
 assert.deepEqual(m.steps(),['update'],'no full backup, and no wait');
 assert.ok(m.installer().includes('pages switch')&&m.installer().includes('pages alone'));
 assert.equal(m.file('.install-release'),`${newerRef}\n`); assert.equal(m.file('.gtmworks-version'),'main\n');
 assert.match(m.file('.gtmworks-updater.log'),/^Database copy: /m);
 const at=Date.UTC(2026,11,24,12)/1000;
 assert.match(m.file('.gtmworks-switches'),new RegExp(`^${newerRef} built=\\d* seen=${at} began=1 live=${at}$`,'m'));
 assert.match(run({},['status']).stdout,/^The pages moved to gtmworks:main@sha256:9+ at 2026-12-24 12:00 UTC, 0 seconds after this machine saw it published/m);
 assert.deepEqual(m.updates().filter(line=>/^(updated|failed)/.test(line)),[`updated main@sha256:${newer}`]);
});

test('each thing the pages cannot move with holds them, is said on the update screen, and is not asked of that build again',t=>{
 for(const [code,extra,words] of [
  ['cutover',{AGENTS_FOLLOW:'',FOLLOW_STATUS:'81',FOLLOW_SAYS:'it applies a cutover (009_x_cutover.sql).'},/cannot run on\.$/],
  ['engine',{AGENTS_FOLLOW:'',FOLLOW_STATUS:'82'},/pins another Engine\.$/],
  ['services',{AGENTS_FOLLOW:'',FOLLOW_STATUS:'83',FOLLOW_SAYS:'it changes a service around the app, or one does not run as it was made.'},/service around the app\.$/],
  ['plugin',{AGENTS_FOLLOW:'',FOLLOW_STATUS:'84',FOLLOW_SAYS:'its pages are not proven with the version gtmworks-engine-first runs.'},/not proven with the version the Agents run\.$/],
  ['unread',{AGENTS_FOLLOW:'',FOLLOW_STATUS:'1',FOLLOW_SAYS:'what the release changes could not be read.'},/could not be read\.$/],
  ['unread',{AGENTS_FOLLOW:'',FOLLOW_STATUS:'137',FOLLOW_SAYS:''},/could not be read\.$/],
 ]) {
  const {m,run,busy,asked,why,reason}=working(t);
  ok(run(extra),code);
  assert.deepEqual([asked(),m.steps()],[[],[]],`${code}: nothing was switched, copied or installed`);
  assert.equal(why().at(-1),`pages-waiting ${code}`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'a wait is no failure');
  busy(); ok(run(extra),code);
  assert.doesNotMatch(m.installer().join('\n'),/agents-follow/,`${code}: the same build is not asked about again`);
  assert.match(reason(),/^The automatic update waits for a quiet hour: /); assert.match(reason(),words);
  // The quiet hour takes it as today: everything together, after a full backup.
  m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear();
  ok(run({...extra,BUSY_ENGINES:''}),code);
  assert.deepEqual(m.steps(),['backup','update'],code); assert.ok(!m.installer().includes('pages switch'));
 }
});

test('too little memory or disk, or either unread, holds the pages before anything is downloaded, and lets them go once there is room',t=>{
 for(const [code,extra] of [['memory',{GTMWORKS_WARM_MEM_MB:'900'}],['disk',{GTMWORKS_WARM_DISK_MB:'900'}]]) {
  const {m,run,busy,asked,why}=working(t);
  ok(run(extra));
  assert.deepEqual(asked(),[]); assert.equal(why().at(-1),`pages-waiting ${code}`); assert.doesNotMatch(m.docker(),/^pull /m);
  busy(); ok(run()); assert.deepEqual(asked(),['begin','commit','watch']); assert.equal(why().at(-1),'pages-waiting ');
 }
});

test('a build that cannot be proved to be the published one is not switched to, and is asked about again in ten minutes, not each minute',t=>{
 const {m,run,busy,asked,why,reason}=working(t);
 const given=join(m.root,'published.json');
 ok(run({UNPROVEN:'no successful main CI run published it',PUBLISHED_ASKED:given}));
 assert.deepEqual([asked(),m.steps(),why().at(-1)],[[],[],'pages-waiting unproven']);
 const sent=JSON.parse(readFileSync(given,'utf8')); assert.equal(sent.digest,`sha256:${newer}`); assert.match(sent.pin,/@sha256:/);
 assert.match(m.file('.gtmworks-updater.log'),/could not be proved to be the one the checks passed \(no successful main CI run published it\)\. Nothing was switched/);
 busy(); m.tick(60); ok(run()); assert.deepEqual(asked(),[]); assert.match(reason(),/could not be proved/);
 // Nor in a quiet hour: what is not proved is not installed.
 m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear(); ok(run({BUSY_ENGINES:''})); assert.deepEqual(m.steps(),[]);
 busy(); m.tick(600); ok(run()); assert.deepEqual(asked(),['begin','commit','watch']);
});

test('a version that fails before it serves leaves the one before on its own files; that build is not tried again, a newer one is',t=>{
 const {m,run,busy,asked,why,reason}=working(t);
 const before=['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version'].map(m.file);
 const failed=run({SWITCH_END:'1'});
 assert.equal(failed.status,1);
 assert.deepEqual(asked(),['begin','undo']);
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version'].map(m.file),before);
 assert.deepEqual(m.outcomes(),['install restored ']); assert.equal(why().at(-1),'pages-waiting failed');
 assert.doesNotMatch(m.installer().join('\n'),/ restore /,'nothing is put back over what people wrote');
 assert.equal(existsSync(join(m.dir,'.gtmworks-way-back')),false,'nor is anyone told to, later on');
 assert.equal(readFileSync(m.env.DB_FILE,'utf8').includes('005.sql'),true,'the staged migration stays');
 // The database is ahead of the release that serves, by changes it runs on: a repair of it is not refused.
 ok(run({},['install']));
 // Not in the quiet hour either.
 m.tick(3700); m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear();
 ok(run({BUSY_ENGINES:''})); assert.deepEqual(m.steps(),[]); assert.match(reason(),/did not pass its checks or stopped answering/);
 const newest=hex('8'); writeFileSync(join(m.env.FIXTURE,'migrations',newest),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 busy(); ok(run({MAIN_HEX:newest,PROBE_HEX:newest})); assert.deepEqual(asked(),['begin','commit','watch']);
});

test('a version that serves whole keeps its visitors when a later step of its update fails, and is watched like any other',t=>{
 const {m,run,asked}=working(t);
 const late=run({LATE_FAIL_REF:newerRef});
 assert.notEqual(late.status,0); assert.deepEqual(asked(),['begin','commit','watch']);
 assert.match(late.stderr,/came up healthy, then the update stopped on a later step/); assert.equal(m.file('.install-release'),`${newerRef}\n`);
});

test('a version that stops answering just after the switch, or before the updater looks again, gives its place back and is said to have failed',t=>{
 const {m,run,why}=working(t);
 assert.equal(run({WATCH_ENDS:'3'}).status,1);
 assert.equal(m.file('.install-release'),`${mainRef}\n`); assert.deepEqual(m.outcomes(),['install restored ']); assert.equal(why().at(-1),'pages-waiting failed');
 const later=working(t); ok(later.run()); later.m.clearUpdates();
 // One cut off before its end is in no record of finished switches, and is held all the same.
 rmSync(join(later.m.dir,'.gtmworks-switches'));
 later.m.tick(60); ok(later.run({TICK_ENDS:'3'}));
 assert.equal(later.m.file('.install-release'),`${mainRef}\n`); assert.deepEqual(later.m.outcomes(),['install restored interrupted']);
 later.busy(); later.m.tick(3700); ok(later.run()); assert.deepEqual(later.asked(),[],'the build that failed is not tried again');
});

test('a switch the machine stopped in the middle is said to have been put back, as the version before serves by then',t=>{
 const {m,run}=working(t); ok(run()); m.clearUpdates();
 m.setRow('button=t auto=t state=updating used=60'); writeFileSync(join(m.dir,'.gtmworks-update-progress'),'install 1 2 engines\n');
 m.tick(60); ok(run({TICK_ENDS:'3'}));
 assert.deepEqual(m.outcomes(),['install restored interrupted']); assert.equal(m.file('.install-release'),`${mainRef}\n`);
});

test('a build held while the server\'s clock was ahead waits a day at most from now, never for that day',t=>{
 const {m,run,busy,asked}=working(t);
 assert.equal(run({SWITCH_END:'1'}).status,1);
 const held=join(m.dir,'.gtmworks-switch-held'), written=readFileSync(held,'utf8');
 busy(); m.tick(3700); ok(run()); assert.deepEqual(asked(),[],'held for the day');
 writeFileSync(held,written.replace(/ (\d+) /,(_,at)=>` ${Number(at)+86400*365} `));
 busy(); m.tick(3700); ok(run()); assert.deepEqual(asked(),['begin','commit','watch']);
});

test('waits that are nobody\'s fault undo the switch and are no failure: a long write, a slow migration, another install step',t=>{
 for(const [status,code] of [['86','busy'],['76','unread'],['85','slow']]) {
  const {m,run,asked,why}=working(t);
  ok(run({SWITCH_END:status}));
  assert.deepEqual(asked(),['begin','undo']); assert.equal(why().at(-1),`pages-waiting ${code}`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false); assert.equal(m.file('.install-release'),`${mainRef}\n`);
 }
 const {m,run,asked}=working(t);
 ok(run({SWITCH_END:'75'})); assert.deepEqual(asked(),['begin','undo']); assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false);
 const unable=working(t); ok(unable.run({BEGIN_FAILS:'1'})); assert.deepEqual([unable.asked(),unable.m.steps()],[['begin'],[]]); assert.equal(unable.m.file('.install-release'),`${mainRef}\n`);
});

test('one switch at a time: while the version before is kept, newer builds wait for its tabs, and then the newest alone goes in',t=>{
 const {m,run,busy,asked,why,reason}=working(t);
 ok(run());
 const [second,third]=[hex('8'),hex('6')]; for(const one of [second,third]) writeFileSync(join(m.env.FIXTURE,'migrations',one),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 busy(); ok(run({MAIN_HEX:second,PROBE_HEX:second}));
 assert.deepEqual([asked(),m.steps(),why().at(-1)],[['tick'],[],'pages-waiting open']); assert.match(reason(),/still open in a browser/);
 // An hour without anybody does not take the version away from a tab that is still open.
 m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear();
 ok(run({MAIN_HEX:second,PROBE_HEX:second,BUSY_ENGINES:''})); assert.deepEqual(m.steps(),[]);
 busy(); ok(run({MAIN_HEX:third,PROBE_HEX:third,TICK_REMOVES:'1'}));
 assert.deepEqual(asked(),['tick','begin','commit','watch']); assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,third)}\n`);
});

test('no Company\'s Agents move while the version before may still take back, and gtmworks pages-switch back brings it back at once',t=>{
 const {m,run,asked}=working(t);
 ok(run());
 writeFileSync(join(m.dir,'.gtmworks-switch/state'),`${m.file('.gtmworks-switch/state')}`);
 ok(run({},['pages-switch','back'])); assert.equal(asked().at(-1),'back');
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 m.setRow('button=t auto=t state=idle used=60'); const count=asked().length;
 ok(run()); assert.equal(asked().length,count,'the version gone back from is not installed again');
 const nothing=run({},['pages-switch','back']); assert.equal(nothing.status,1); assert.match(nothing.stderr,/No version before is kept/);
});

test('Update now and a person\'s own update still bring everything, after the version kept beside is gone',t=>{
 for(const [row,args] of [['button=t auto=t state=requested used=0',['updater']],['button=t auto=t state=idle used=0',['update']]]) {
  const {m,run,busy,asked}=working(t);
  ok(run()); busy(); m.setRow(row);
  const newest=hex('8'); writeFileSync(join(m.env.FIXTURE,'migrations',newest),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
  ok(run({MAIN_HEX:newest,PROBE_HEX:newest},/** @type {string[]} */(args)));
  assert.deepEqual(m.steps(),['backup','update']); assert.ok(!m.installer().includes('pages switch'));
  assert.equal(asked().at(-1),'settle');
 }
});
