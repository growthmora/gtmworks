import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { hex, ref, sandboxRef, engineRef, alpineRef, tools, machine, ok, utc } from './get-machine.mjs';

// The quiet hour read from each Engine's live work (#3096), the backup an update that waited keeps (#4451) and how an update
// ends, on the machine of tests/get-machine.mjs.

// #3096: the updater read each Engine's saved count (GET /health/detailed), which can stay at 1 after the last Agent
// finished, so a stale count renewed the quiet hour for ever. It now asks each Engine's own live work report, inside the
// Engine, and the saved count speaks only when that answer cannot be had.
const engineFolder=(m,name='first',key='k'.repeat(64))=>{
 mkdirSync(join(m.dir,'.engines',name),{recursive:true});
 writeFileSync(join(m.dir,'.engines',name,'.env'),`ENGINE_NAME=gtmworks-engine-${name}\nENGINE_KEY=${key}\n`);
};
const liveIdle=JSON.stringify({home:'/opt/data',before:{kind:'hermes-gateway',pid:202,start_time:7,hermes_home:'/opt/data'},work:{pid:202,active_agents:0,kinds:{}},after:{kind:'hermes-gateway',pid:202,start_time:7,hermes_home:'/opt/data'}});
const staleNote='Note: Engine gtmworks-engine-first is idle on its live check, though its saved count says 1 Agent working';
test('an Engine idle on its live check lets the quiet hour pass however its saved count stays, and the log names the mismatch (#3096)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 engineFolder(m);
 const asked=join(m.root,'asked'), probe=join(m.root,'probe');
 const live={LIVE_WORK:liveIdle,BUSY_ENGINES:staleNote,ENGINES_ASKED:asked,PROBE_SEEN:probe};
 m.setRow('button=t auto=t state=idle used=');
 // One clock for the test and the updater (#3138), so 50 minutes idle stay 50, and 10 to go stay 10.
 m.freeze();
 // The previous failure: the saved count alone, read as work, renews the quiet hour run after run.
 writeFileSync(join(m.dir,'.gtmworks-busy-at'),`${m.now()-3000}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'}}));
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.equal(m.file('.gtmworks-busy-at'),`${m.now()}\n`,'work renews the quiet hour');
 // Now the live check says idle while the saved count still says 1: the hour counts on, and the log says how long is
 // left and which signals disagree.
 writeFileSync(join(m.dir,'.gtmworks-busy-at'),`${m.now()-3000}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:live}));
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.equal(m.file('.gtmworks-busy-at'),`${m.now()-3000}\n`,'a live idle answer does not renew the quiet hour');
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits for a quiet hour: the Engines have been idle for 50 minutes, 10 minutes to go\. Signals that disagree: Engine gtmworks-engine-first is idle on its live check, though its saved count says 1 Agent working\.$/m);
 assert.match(m.gtmworks(['status']).stdout,/^Why it waits: the Engines have been idle for 50 minutes, 10 minutes to go\. Signals that disagree: /m);
 // The Engine was asked live, inside it, as its own user: its name and key on one line, the live answer last, the port
 // empty. The probe asks identify, then active-work with no profile, then identify again, and keeps only kinds.
 assert.match(m.docker(),/^exec -i -u hermes gtmworks-engine-first \/opt\/hermes\/\.venv\/bin\/python -$/m);
 assert.equal(readFileSync(asked,'utf8').split('\n')[0],`gtmworks-engine-first\t${'k'.repeat(64)}\t\t${liveIdle}`);
 const sent=readFileSync(probe,'utf8');
 assert.match(sent,/query_gateway_control\(home, "identify"[^\n]*\n[\s\S]*query_gateway_control\(home, "active-work", timeout=8\)\nafter = who\(\)/);
 assert.doesNotMatch(sent,/profile|goal|session/,'the query is the unscoped one, and nothing of the work but its kind leaves the Engine');
 // The hour has passed on live idle answers alone: the next eligible run updates, with nobody stepping in.
 m.tick(600);
 rmSync(asked);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:live}));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 // Asked again right before the backup and right before the switch (#3079), each time live.
 assert.equal(readFileSync(asked,'utf8').split('\n').filter(Boolean).length,4);
});

test('an Engine whose work cannot be known holds the automatic update and its fallback; one that is stopped holds nothing (#3096)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 engineFolder(m);
 const unverified='Unverified: Engine gtmworks-engine-first: its live check did not answer, and its saved count alone is no proof it is idle';
 // The test and the updater read one clock (#3138), so the fallback hour is the updater's hour.
 const at=m.freeze();
 m.setRow('button=t auto=t state=idle used=');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_ENGINES:unverified}}));
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits for a quiet hour: an Engine's work could not be checked \(Engine gtmworks-engine-first: its live check did not answer, and its saved count alone is no proof it is idle\)\.$/m);
 assert.equal(m.file('.gtmworks-busy-at'),`${at}\n`,'an Engine not known to be idle renews the quiet hour');
 // Due for 24 hours, at the fallback hour: an Engine not checked live whose saved count says an Agent works holds it.
 const hour=m.hour();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${at-25*3600}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_ENGINES:'Unverified: Engine gtmworks-engine-first: its live check did not answer, and its saved count says 1 Agent working',GTMWORKS_UPDATE_FALLBACK_HOUR:hour}}));
 assert.deepEqual(m.updates(),['read ','read ']);
 // One that answers neither way (its gateway down, its container paused) holds the quiet hour but not the fallback, so no
 // Engine can hold the install's updates for good.
 const fallen=machine(t);
 ok(fallen.line(['--version','v1.2.3']));
 fallen.freeze(at);
 engineFolder(fallen);
 fallen.setRow('button=t auto=t state=idle used=');
 writeFileSync(join(fallen.dir,'.gtmworks-auto-due'),`${at-25*3600}\n`);
 fallen.clear(); fallen.clearUpdates();
 ok(fallen.gtmworks(['updater'],{extra:{BUSY_ENGINES:unverified,GTMWORKS_UPDATE_FALLBACK_HOUR:hour}}));
 assert.deepEqual(fallen.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 // What follows asks the quiet hour alone: the update is due from now, not for 24 hours, so the fallback hour (04:00 by
 // default) has no say whatever the hour the test runs at (#3138).
 rmSync(join(m.dir,'.gtmworks-auto-due'));
 // The app that reads the answers does not answer: a running Engine is not known to be idle.
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_FAIL:'1',LIVE_WORK:liveIdle}}));
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.match(m.file('.gtmworks-updater.log'),/an Engine's work could not be checked \(Engine gtmworks-engine-first: the app did not answer to read its check\)/);
 // Only a container Docker names stopped is stopped: one restarting, or one Docker could not be asked about, may run again,
 // so it is handed on as not answering, never as stopped.
 for(const extra of [{ENGINE_RESTARTING:'gtmworks-engine-first'},{ENGINE_UNKNOWN:'gtmworks-engine-first'}]) {
  const asked=join(m.root,'asked-unknown');
  rmSync(asked,{force:true});
  m.idle();
  m.clear(); m.clearUpdates();
  ok(m.gtmworks(['updater'],{extra:{...extra,BUSY_ENGINES:unverified,ENGINES_ASKED:asked}}),JSON.stringify(extra));
  assert.equal(readFileSync(asked,'utf8').split('\n')[0],`gtmworks-engine-first\t${'k'.repeat(64)}\t\t`,JSON.stringify(extra));
  assert.doesNotMatch(m.docker(),/\/opt\/hermes\/\.venv\/bin\/python/,JSON.stringify(extra));
 }
 // A temp folder the updater cannot make does not skip the check: each Engine is asked in turn, its answer handed on.
 const noTemp=join(m.root,'asked-no-temp');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{TMPDIR:join(m.root,'no-such-folder'),LIVE_WORK:liveIdle,BUSY_ENGINES:unverified,ENGINES_ASKED:noTemp}}));
 assert.equal(readFileSync(noTemp,'utf8').split('\n')[0],`gtmworks-engine-first\t${'k'.repeat(64)}\t\t${liveIdle}`);
 assert.deepEqual(m.updates(),['read ','read ']);
 // A stopped Engine is not asked inside, and holds nothing, whether or not the app answers.
 for(const extra of [{},{BUSY_FAIL:'1'}]) {
  const down=machine(t);
  ok(down.line(['--version','v1.2.3']));
  engineFolder(down);
  const asked=join(down.root,'asked');
  down.setRow('button=t auto=t state=idle used=');
  down.idle();
  down.clear(); down.clearUpdates();
  ok(down.gtmworks(['updater'],{extra:{...extra,ENGINE_STOPPED:'gtmworks-engine-first',ENGINES_ASKED:asked}}),JSON.stringify(extra));
  assert.doesNotMatch(down.docker(),/\/opt\/hermes\/\.venv\/bin\/python/);
  assert.equal(readFileSync(asked,'utf8').split('\n')[0],`gtmworks-engine-first\t${'k'.repeat(64)}\t\tstopped`);
  assert.deepEqual(down.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0'],JSON.stringify(extra)+down.file('.gtmworks-updater.log'));
 }
});

test('an Engine whose work cannot be known once the backup has begun holds the switch, and Update now never asks the Engines (#3096)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 engineFolder(m);
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const later=join(m.root,'busy-later');
 const held=m.gtmworks(['updater'],{extra:{LIVE_WORK:liveIdle,BUSY_LATER:later,AT_BACKUP:`echo 'Unverified: Engine gtmworks-engine-first: its live check answered from another gateway, and its saved count alone is no proof it is idle' > '${later}'`}});
 ok(held);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup']);
 // gtmworks status says why, as the updater's last line says it.
 assert.match(m.gtmworks(['status']).stdout,/^Why it waits: an Engine's work could not be checked after it was decided \(/m);
 assert.match(held.stdout,/^The automatic update waits: an Engine's work could not be checked after it was decided \(Engine gtmworks-engine-first: its live check answered from another gateway, and its saved count alone is no proof it is idle\)\. Nothing was switched/m);
 // Update now is a person's own moment: no Engine is asked, live or saved.
 const asked=machine(t);
 ok(asked.line(['--version','v1.2.3']));
 engineFolder(asked);
 asked.setRow('button=t auto=t state=requested used=60');
 asked.clear(); asked.clearUpdates();
 ok(asked.gtmworks(['updater'],{extra:{LIVE_WORK:liveIdle,BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working (1 delegation, on its live check)'}}));
 assert.deepEqual(asked.updates(),['read ','updating ','updated v1.10.0']);
 assert.doesNotMatch(asked.docker(),/engines-busy\.mjs|\/opt\/hermes\/\.venv\/bin\/python/);
});

// #3079: an automatic update is decided while the install is quiet, then downloads and backs up before it switches,
// which takes minutes. A Member who comes back or an Agent that begins working meanwhile holds the switch: the release
// that runs keeps serving as it was, the update stays due with the time it has waited, and no failure pauses it.
test('an automatic update holds its switch when someone comes back or an Agent begins working after it was decided', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const due=Math.floor(Date.now()/1000)-300;
 // Each case takes its own backup: none starts with one an earlier wait kept (#4451).
 const quiet=()=>{ rmSync(join(m.dir,'.gtmworks-deferred-backup'),{force:true}); m.setRow('button=t auto=t state=idle used=7200'); m.idle(); writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${due}\n`); m.clear(); m.clearUpdates(); };
 const comeBack=`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`;
 // A Member comes back while the backup copies: the backup is kept, nothing is switched.
 quiet();
 const back=m.gtmworks(['updater'],{extra:{AT_BACKUP:comeBack}});
 ok(back);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup'],'it backed up, and did not switch');
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read '],'asked before and after the backup; no updated, no failed');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.match(back.stdout,new RegExp(`^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\\. Nothing was switched: gtmworks v1\\.2\\.3 keeps serving as it was\\. The backup it took is kept: ${m.dir.replaceAll('/','\\/')}\\/backups\\/gtmworks-test\\.tgz$`,'m'));
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 assert.equal(m.file('.gtmworks-auto-due'),`${due}\n`,'it stays due, with the time it has waited');
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'a held update is not a failed one');
 assert.match(m.gtmworks(['status']).stdout,/^Update now button: on\. Automatic updates: on, waiting for a quiet hour \(last use 0 minutes ago\)\.$/m);
 // The next run waits for a quiet hour again, as for any person's use.
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer(),[]);
 // A Member who comes back while the release downloads holds it before the backup: nothing is copied or held.
 quiet();
 const early=m.gtmworks(['updater'],{extra:{AT_PULL:comeBack}});
 ok(early);
 assert.deepEqual(m.installer(),[],'no backup, no switch');
 assert.match(early.stdout,/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\. Nothing was switched: gtmworks v1\.2\.3 keeps serving as it was\.$/m);
 // An Agent that begins working while the backup copies holds it too, and the quiet hour counts again from then.
 quiet();
 const busyLater=join(m.root,'busy-later');
 const working=m.gtmworks(['updater'],{extra:{BUSY_LATER:busyLater,AT_BACKUP:`echo 'Engine gtmworks-engine-first: 1 Agent working' > '${busyLater}'`}});
 ok(working);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup']);
 assert.match(working.stdout,/^The automatic update waits: an Agent began working after it was decided \(Engine gtmworks-engine-first: 1 Agent working\)\. Nothing was switched: gtmworks v1\.2\.3 keeps serving as it was\. The backup it took is kept: /m);
 assert.ok(Number(m.file('.gtmworks-busy-at'))>=Math.floor(Date.now()/1000)-60,'the Engines count as busy from now');
 rmSync(busyLater);
 // Still quiet through the backup: it switches.
 quiet();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup','update']);
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 // Update now is the install owner's own moment (ADR 0058): someone coming back during its backup does not hold it.
 const asked=machine(t);
 ok(asked.line(['--version','v1.2.3']));
 asked.setRow('button=t auto=t state=requested used=7200');
 asked.clear(); asked.clearUpdates();
 ok(asked.gtmworks(['updater'],{extra:{AT_BACKUP:comeBack,BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'}}));
 assert.deepEqual(asked.installer().map(line=>line.split(' ')[1]),['backup','update']);
 assert.deepEqual(asked.updates(),['read ','updating ','updated v1.10.0']);
 assert.doesNotMatch(asked.docker(),/engines-busy\.mjs/);
 // Nor does a person's own gtmworks update.
 const own=machine(t);
 ok(own.line(['--version','v1.2.3']));
 own.setRow('button=t auto=t state=idle used=0');
 own.clear();
 ok(own.gtmworks(['update'],{extra:{BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'}}));
 assert.deepEqual(own.installer().map(line=>line.split(' ')[1]),['backup','update']);
});

// #3116: an automatic update asks twice whether the install is still quiet (#3079), and the installer after the last
// asking recreates the Engines. Every image the installer runs before that, the work sandbox image and the Engine image
// above all, is downloaded before the first asking, so no download is left between the last one and the Engines'
// recreation, where a Turn begun meanwhile would be cut. A person's own update downloads them in its installer, as before.
test('an automatic update downloads its work sandbox and Engine images before it last asks whether the install is quiet', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.freeze();
 m.setRow('button=t auto=t state=idle used=7200'); m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()-300}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup','update']);
 const steps=m.docker().split('\n').filter(Boolean);
 const lastAsked=steps.findLastIndex(step=>step.includes('scripts/engines-busy.mjs'));
 assert.ok(lastAsked>0,'it asked the Engines');
 const pulled=image=>steps.findIndex(step=>step===`pull ${image}`);
 for(const image of [ref('v1.10.0'),sandboxRef('v1.10.0'),engineRef,alpineRef]) {
  assert.ok(pulled(image)>=0&&pulled(image)<lastAsked,`${image} is downloaded before the last asking`);
 }
 // Before the first asking too, so a download that fails changes nothing and keeps nobody waiting.
 const firstAsked=steps.findIndex((step,at)=>at>pulled(ref('v1.10.0'))&&step.includes('scripts/engines-busy.mjs'));
 assert.ok(firstAsked<lastAsked,'asked twice after the release was downloaded');
 for(const image of [sandboxRef('v1.10.0'),engineRef,alpineRef]) assert.ok(pulled(image)<firstAsked,`${image} is downloaded before the first asking`);
 assert.deepEqual(steps.slice(lastAsked+1).filter(step=>/^(pull|build|compose (pull|build))\b/.test(step)),[],'no download or build after the last asking');
 // #3195: each is pinned by digest, so one Docker already holds is not asked of the registry again, and a warm host's
 // update neither waits on it nor fails while it does not answer. An image Docker lacks is still downloaded.
 const warm=machine(t);
 ok(warm.line(['--version','v1.2.3']));
 warm.freeze();
 warm.setRow('button=t auto=t state=idle used=7200'); warm.idle();
 writeFileSync(join(warm.dir,'.gtmworks-auto-due'),`${warm.now()-300}\n`);
 warm.clear(); warm.clearUpdates();
 ok(warm.gtmworks(['updater'],{extra:{HELD_IMAGES:`${engineRef} ${alpineRef}`}}));
 assert.deepEqual(warm.installer().map(line=>line.split(' ')[1]),['backup','update']);
 const warmSteps=warm.docker().split('\n').filter(Boolean);
 for(const image of [engineRef,alpineRef]) assert.ok(!warmSteps.includes(`pull ${image}`),`${image}, already held, is not downloaded again`);
 assert.ok(warmSteps.includes(`pull ${sandboxRef('v1.10.0')}`),'the work sandbox image it lacks is still downloaded');
 // #3212: one Docker holds for another platform than the one it runs could not start here, so it is downloaded.
 const foreign=machine(t);
 ok(foreign.line(['--version','v1.2.3']));
 foreign.freeze();
 foreign.setRow('button=t auto=t state=idle used=7200'); foreign.idle();
 writeFileSync(join(foreign.dir,'.gtmworks-auto-due'),`${foreign.now()-300}\n`);
 foreign.clear(); foreign.clearUpdates();
 ok(foreign.gtmworks(['updater'],{extra:{HELD_IMAGES:`${engineRef} ${alpineRef}`,HELD_PLATFORM:'linux/arm64'}}));
 const foreignSteps=foreign.docker().split('\n').filter(Boolean);
 for(const image of [engineRef,alpineRef]) assert.ok(foreignSteps.includes(`pull ${image}`),`${image}, held for another platform, is downloaded`);
 // A person's own update is unchanged: its installer downloads them.
 const own=machine(t);
 ok(own.line(['--version','v1.2.3']));
 own.clear();
 ok(own.gtmworks(['update']));
 assert.doesNotMatch(own.docker(),new RegExp(`^pull ${engineRef.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`,'m'));
});

// #3084: an automatic update that waits after its backup keeps that archive, and a try 2 hours on backs up again (#4451).
// A try that waits again for the same target with a newer archive removes the one the earlier wait kept; an archive taken
// by hand, or by a wait for another target, is never removed.
test('automatic updates that wait after their backup leave one archive for their target, not one per try', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const byHand='gtmworks-20261212T090000Z-99.tgz';
 writeFileSync(join(backups,byHand),'');
 writeFileSync(join(backups,'my-own-copy.tgz'),'');
 m.freeze();
 const comeBack=`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`;
 const waitAgain=name=>{
  m.tick(7200);
  m.setRow('button=t auto=t state=idle used=7200'); m.idle(); writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()-300}\n`); m.clear(); m.clearUpdates();
  const run=m.gtmworks(['updater'],{extra:{AT_BACKUP:comeBack,BACKUP_NAME:name}});
  ok(run);
  assert.match(run.stdout,new RegExp(`The backup it took is kept: .*${name.replaceAll('.','\\.')}$`,'m'));
  return run;
 };
 const first='gtmworks-20261213T100000Z-101.tgz', second='gtmworks-20261213T110000Z-102.tgz', third='gtmworks-20261213T120000Z-103.tgz';
 waitAgain(first);
 assert.deepEqual(readdirSync(backups).sort(),[byHand,first,'my-own-copy.tgz'].sort());
 waitAgain(second);
 assert.deepEqual(readdirSync(backups).sort(),[byHand,second,'my-own-copy.tgz'].sort(),'the earlier wait\'s archive went');
 assert.match(m.file('.gtmworks-updater.log'),new RegExp(`^The backup an earlier wait kept for v1\\.10\\.0 is removed: .*${first.replaceAll('.','\\.')}$`,'m'));
 waitAgain(third);
 assert.deepEqual(readdirSync(backups).sort(),[byHand,third,'my-own-copy.tgz'].sort());
 // A wait recorded for another target is not this one's: its archive stays.
 writeFileSync(join(m.dir,'.gtmworks-deferred-backup'),`v1.9.0\n${join(backups,third)}\n`);
 const fourth='gtmworks-20261213T130000Z-104.tgz';
 waitAgain(fourth);
 assert.deepEqual(readdirSync(backups).sort(),[byHand,third,fourth,'my-own-copy.tgz'].sort());
 // A record that names an archive gtmworks did not name (a person's own file) never removes it.
 writeFileSync(join(m.dir,'.gtmworks-deferred-backup'),`v1.10.0\n${join(backups,'my-own-copy.tgz')}\n`);
 const fifth='gtmworks-20261213T140000Z-105.tgz';
 waitAgain(fifth);
 assert.ok(readdirSync(backups).includes('my-own-copy.tgz'));
});

// #4451: a backup takes about 20 minutes on a large install, so an update that waited after it uses it on a later try
// instead of taking another, while it is less than 2 hours old and is still a backup of what runs.
// A machine whose automatic update to the newest release waited: a Member came back in the 20 minutes its backup took.
function waited(t,from='v1.2.3',options) {
 const m=machine(t,options);
 ok(m.line(['--version',from]));
 m.freeze();
 const quiet=()=>{ m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear(); m.clearUpdates(); };
 const comeBack=`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`;
 const [kept,second]=['gtmworks-20261223T060000Z-101.tgz','gtmworks-20261223T080000Z-102.tgz'].map(name=>join(m.dir,'backups',name));
 quiet();
 const takenAt=m.now();
 const held=m.gtmworks(['updater'],{extra:{BACKUP_NAME:'gtmworks-20261223T060000Z-101.tgz',AT_BACKUP:`${comeBack}; echo ${takenAt+1200} > "$CLOCK_FILE"`}});
 ok(held);
 assert.deepEqual(m.steps(),['backup'],'the first try backed up, and waited');
 assert.match(held.stdout,/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 quiet();
 // AT_CHECK is what happens while a try reads the kept archive whole, between its two askings.
 writeFileSync(join(m.root,'bin/sha256sum'),`#!/bin/sh\n[ -z "\${AT_CHECK:-}" ] || sh -c "$AT_CHECK"\nexec '${join(tools,'sha256sum')}' "$@"\n`,{mode:0o755});
 // The next run of the updater in a quiet install; a backup it takes is the second one.
 const next=(extra={})=>m.gtmworks(['updater'],{extra:{BACKUP_NAME:'gtmworks-20261223T080000Z-102.tgz',TZ:'UTC',...extra}});
 return {m,quiet,comeBack,kept,second,takenAt,next};
}

test('an automatic update that waited after its backup switches on the next quiet try with that backup', t => {
 const {m,kept,takenAt,next}=waited(t);
 ok(next());
 assert.deepEqual(m.steps(),['update'],'no second backup');
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 const log=m.file('.gtmworks-updater.log');
 assert.match(log,new RegExp(`^Backup: ${kept}$`,'m'));
 assert.equal(log.trim().split('\n').at(-1),`To go back to v1.2.3, with the data of the backup taken at ${utc(takenAt)}: gtmworks restore '${kept}' --version v1.2.3`);
 // Used, it is the way back from v1.10.0: no later wait takes it for one it kept, and removes it.
 assert.equal(existsSync(join(m.dir,'.gtmworks-deferred-backup')),false);
 assert.ok(existsSync(kept));
});

test('a kept backup is used until it is 2 hours old, by a newer release too, and waiting again never makes it younger', t => {
 // A release published meanwhile is updated to with it: the archive belongs to the release that runs.
 const newer=waited(t,'v1.2.3',{list:['v1.2.3','v1.3.0']});
 writeFileSync(join(newer.m.env.FIXTURE,'releases.json'),JSON.stringify([{tag_name:'v1.3.0'},{tag_name:'v1.10.0'}]));
 newer.m.freeze(newer.takenAt+7199); newer.quiet();
 ok(newer.next());
 assert.deepEqual(newer.m.steps(),['update']);
 assert.equal(newer.m.file('.gtmworks-version'),'v1.10.0\n');
 // An Agent that begins working after the try began, before the switch, still holds it; the try reads the archive between.
 const {m,quiet,kept,second,takenAt,next}=waited(t);
 const busyLater=join(m.root,'busy-later');
 m.freeze(takenAt+3600); quiet();
 const working=next({BUSY_LATER:busyLater,AT_CHECK:`echo 'Engine gtmworks-engine-first: 1 Agent working' > '${busyLater}'`});
 ok(working);
 assert.deepEqual(m.steps(),[],'no backup, no switch');
 assert.match(working.stdout,new RegExp(`^The automatic update waits: an Agent began working after it was decided \\(Engine gtmworks-engine-first: 1 Agent working\\)\\. .* The backup it took is kept: ${kept}$`,'m'));
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 rmSync(busyLater);
 // 2 hours after it was taken, not after the last wait, it is too old: the try backs up again.
 m.freeze(takenAt+7200); quiet();
 ok(next());
 assert.deepEqual(m.steps(),['backup','update']);
 assert.match(m.file('.gtmworks-updater.log'),new RegExp(`^Backup: ${second}$`,'m'));
});

test('a kept backup that is no longer of what runs, or not the file that was kept, is not used: the update backs up again', t => {
 for(const [why,from,change] of [
  ['the running release changed','v1.3.0',({m})=>ok(m.gtmworks(['update','--version','v1.3.1'],{extra:{BACKUP_NAME:'gtmworks-20261223T070000Z-103.tgz'}}))],
  ['a migration was applied','v1.2.3',({m})=>writeFileSync(m.env.DB_FILE,'001.sql\n002.sql\n')],
  ['an Add-on applied its migrations','v1.2.3',({m})=>writeFileSync(m.env.ADDON_FILE,'0001_boards.sql\n')],
  ['a restore made the data anew','v1.2.3',({m})=>{ writeFileSync(`${m.env.DB_FILE}.created`,'anew\n'); writeFileSync(join(m.dir,'.gtmworks-data'),'anew\n'); }],
  ['the file is gone','v1.2.3',({kept})=>rmSync(kept)],
  ['the file was altered','v1.2.3',({kept})=>writeFileSync(kept,'altered')],
  // A wait of a release from before #4451 recorded only the target and the archive.
  ['the record is from before #4451','v1.2.3',({m,kept})=>writeFileSync(join(m.dir,'.gtmworks-deferred-backup'),`v1.10.0\n${kept}\n`)],
 ]) {
  const setup=waited(t,from);
  change(setup);
  setup.quiet();
  ok(setup.next(),why);
  assert.deepEqual(setup.m.steps(),['backup','update'],why);
  assert.match(setup.m.file('.gtmworks-updater.log'),new RegExp(`^Backup: ${setup.second}$`,'m'),why);
 }
});

test('an automatic update that waits for the install lock after its backup keeps it for the next run', t => {
 const {m,quiet,next}=waited(t);
 const mark=join(m.root,'lock-refused');
 // Another install step takes the lock while the try reads the archive, and lets go once the update met it.
 const step=`exec 8>>'${join(m.dir,'.install.lock')}'; flock 8; { until [ -e '${mark}' ]; do sleep 0.1; done; } > /dev/null 2>&1 &`;
 const locked=next({AT_CHECK:step,LOCK_REFUSED_MARK:mark,INSTALL_LOCK_WAIT:'1',GTMWORKS_INSTALL_LOCK_WAIT:'10'});
 ok(locked);
 assert.match(locked.stdout,/^Another install step holds the install lock: the update waits for the next run of the updater\.$/m);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 quiet();
 ok(next());
 assert.deepEqual(m.steps(),['update'],'no second backup');
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
});

test('a kept backup is not used once a restore replaced the data, or a Company was added', t => {
 const {m,next}=waited(t);
 // A plain restore keeps the data volume, so only the restore itself can say the data is another.
 const byHand=join(m.dir,'backups/by-hand.tgz');
 writeFileSync(byHand,'');
 ok(m.gtmworks(['restore',byHand]));
 m.clear();
 ok(next());
 assert.deepEqual(m.steps(),['backup','update']);
 // A Company added since: its Engine's key is in a file the restore would replace.
 const added=waited(t);
 ok(added.m.gtmworks(['company','list']));
 assert.ok(existsSync(join(added.m.dir,'.gtmworks-deferred-backup')),'reading the Companies changes nothing');
 ok(added.m.gtmworks(['company','add','--name','Acme']));
 added.m.clear();
 ok(added.next());
 assert.deepEqual(added.m.steps(),['backup','update']);
});
test('Update now and gtmworks update take their own backup when an automatic update kept one', t => {
 const asked=waited(t);
 asked.m.setRow('button=t auto=t state=requested used=0');
 ok(asked.next());
 assert.deepEqual(asked.m.steps(),['backup','update']);
 const own=waited(t);
 ok(own.m.gtmworks(['update']));
 assert.deepEqual(own.m.steps(),['backup','update']);
});

// The new version migrates and never comes up, on a try that uses a kept backup: people wrote to the install since it was
// taken, so what they wrote is saved before the backup is put back, and nothing is put back when it cannot be.
const neverComesUp={FAIL_REF:ref('v1.10.0'),FAIL_AFTER_MIGRATE:'1'};
const savedFolders=m=>readdirSync(join(m.dir,'backups')).filter(name=>name.startsWith('written-since-backup-'));
test('an update put back from a kept backup first saves what was written since that backup', t => {
 const {m,kept,takenAt,next}=waited(t);
 writeFileSync(`${m.env.DB_FILE}.written`,'a message written after the backup\n');
 const failed=next(neverComesUp);
 assert.equal(failed.status,1);
 assert.deepEqual(m.steps(),['update','save-since','restore','update'],'saved, then put back');
 assert.ok(m.installer().includes(`${hex('a')} restore ${kept}`),m.installer().join('\n'));
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.deepEqual(m.outcomes(),['install restored ']);
 const [name,...more]=savedFolders(m);
 assert.deepEqual(more,[]);
 const folder=join(m.dir,'backups',name);
 assert.equal(readFileSync(join(folder,'database.dump'),'utf8'),`PGDMP\n${readFileSync(join(m.env.FIXTURE,'migrations',hex('a')),'utf8')}the database\na message written after the backup\n`);
 assert.equal(readFileSync(join(folder,'files.tgz'),'utf8'),`files written since ${takenAt}\n`);
 assert.equal(statSync(folder).mode&0o777,0o700);
 assert.equal(statSync(join(folder,'database.dump')).mode&0o777,0o600);
 // The log and the run both say what the running install does not hold, and where it is.
 const said=`The new version did not come up healthy: gtmworks v1.2.3 is back, with the data of the backup taken at ${utc(takenAt)}. What people and Agents wrote since then is not in it: it is saved in ${folder}, the database as it was right before the update in database.dump and the files in files.tgz. What went into the database while the update ran is in neither.`;
 assert.ok(failed.stdout.includes(said),failed.stdout);
 assert.ok(m.file('.gtmworks-updater.log').includes(said));
 assert.equal(existsSync(join(m.dir,'backups/database-before-update.dump')),false,'moved, not copied');
});
test('a kept backup is not put back when what was written since it cannot be saved', t => {
 const {m,kept,takenAt,next}=waited(t);
 const failed=next({...neverComesUp,SAVE_FAILS:'1'});
 assert.equal(failed.status,1);
 assert.deepEqual(m.steps(),['update','save-since'],'no restore');
 assert.deepEqual(m.outcomes(),['install unconfirmed ']);
 assert.equal(readFileSync(m.env.DB_FILE,'utf8'),readFileSync(join(m.env.FIXTURE,'migrations',hex('c')),'utf8'),'the data stays as the update left it');
 assert.ok(existsSync(kept));
 const log=m.file('.gtmworks-updater.log');
 for(const text of [failed.stderr,log]) {
  assert.ok(text.includes(`what was written since the backup taken at ${utc(takenAt)} could not be saved`),text);
  assert.ok(text.includes(`To go back to gtmworks v1.2.3 instead, and lose what people and Agents wrote since ${utc(takenAt)}: gtmworks restore '${kept}' --version v1.2.3 --no-backup`),text);
 }
 assert.match(log,/No space left on device/);
 assert.doesNotMatch(failed.stdout,/is back/);
 assert.deepEqual(savedFolders(m),[],'no folder that holds half of it');
 // The copy of the database stays until the install runs a release whole: the repair the message names removes it.
 const dump=join(m.dir,'backups/database-before-update.dump');
 assert.ok(existsSync(dump));
 ok(m.gtmworks(['install']));
 assert.equal(existsSync(dump),false);
});
test('a kept backup whose put-back does not finish still says where what was written since is', t => {
 const {m,next}=waited(t);
 const failed=next({...neverComesUp,RESTORE_FAILS:'1'});
 assert.equal(failed.status,1);
 assert.deepEqual(m.outcomes(),['install unconfirmed ']);
 assert.match(failed.stderr,/putting gtmworks v1\.2\.3 back did not finish: run gtmworks install\./);
 // The restore replaced nothing, so what saving the files stopped runs again.
 assert.match(m.docker().slice(m.docker().lastIndexOf('ps -q --filter name=^gtmworks-')),/ start$/m);
 assert.ok(failed.stderr.includes(`is saved in ${join(m.dir,'backups',savedFolders(m)[0])}.`),failed.stderr);
});
test('an update that cannot save the database takes a full backup instead of using a kept one', t => {
 const {m,second,next}=waited(t);
 ok(next({DUMP_FAILS:'1'}));
 assert.deepEqual(m.steps(),['backup','update']);
 const log=m.file('.gtmworks-updater.log');
 assert.match(log,new RegExp(`^Backup: ${second}$`,'m'));
 assert.doesNotMatch(log,/^Using the backup/m);
 assert.deepEqual(readdirSync(join(m.dir,'backups')).filter(name=>name.endsWith('.dump')),[]);
 // Its own fresh backup goes back as before, with nothing to save first.
 const fresh=waited(t);
 const failed=fresh.next({...neverComesUp,DUMP_FAILS:'1'});
 assert.equal(failed.status,1);
 assert.deepEqual(fresh.m.steps(),['backup','update','restore','update']);
 assert.match(failed.stdout,/gtmworks v1\.2\.3 is back, with the data from before the update\.$/m);
});
test('someone who comes back while the database is saved holds the update, which removes the copy', t => {
 const {m,comeBack,kept,next}=waited(t);
 ok(next({AT_DUMP:comeBack}));
 assert.deepEqual(m.steps(),[],'nothing switched');
 assert.ok(existsSync(kept));
 assert.deepEqual(readdirSync(join(m.dir,'backups')).filter(name=>name.endsWith('.dump')),[]);
});

test('a failed update shows the version still running: put back by the update, or by the updater from the backup', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 // Its migrations rolled back: the update put v1.2.3 back itself.
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 const rolled=m.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0')}});
 assert.equal(rolled.status,1);
 assert.deepEqual(m.updates(),['read ','updating ','failed v1.2.3']);
 // #3098: it failed in the new release's installer, and the update put v1.2.3 back itself.
 assert.deepEqual(m.outcomes(),['install restored ']);
 assert.match(rolled.stderr,/The update failed; gtmworks v1\.2\.3 runs\./);
 assert.ok(!m.installer().some(line=>/ restore /.test(line)));
 // Its migrations ran before the new version failed to come up: the updater restores the update's backup with v1.2.3.
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 const restored=m.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0'),FAIL_AFTER_MIGRATE:'1'}});
 assert.equal(restored.status,1,restored.stdout+restored.stderr);
 assert.ok(m.installer().includes(`${hex('a')} restore ${join(m.dir,'backups/gtmworks-test.tgz')}`),m.installer().join('\n'));
 // The update's own backup is the data from before; the half-started install is not backed up again (it cannot be).
 assert.equal(m.installer().filter(line=>/ backup /.test(line)).length,1,m.installer().join('\n'));
 assert.match(restored.stdout,/gtmworks v1\.2\.3 is back, with the data from before the update\./);
 assert.deepEqual(m.updates(),['read ','updating ','restored ','read ','generation ','failed v1.2.3'],'the restore is a new generation before the result is written');
 assert.deepEqual(m.outcomes(),['install restored '],'the backup put back restored it (#3098)');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 // The new version came up healthy and recorded itself, then a later step failed: it stays, and no backup goes back.
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 const late=m.gtmworks(['updater'],{extra:{LATE_FAIL_REF:ref('v1.10.0')}});
 assert.equal(late.status,1);
 assert.ok(!m.installer().some(line=>/ restore /.test(line)),m.installer().join('\n'));
 assert.deepEqual(m.updates(),['read ','updating ','updated v1.10.0']);
 assert.match(late.stderr,/came up healthy, then the update stopped on a later step/);
 ok(m.gtmworks(['restore',join(m.dir,'backups/gtmworks-test.tgz'),'--version','v1.2.3','--yes']),'back to v1.2.3 for the next case');
 // An update still marked running when an updater starts was stopped with the machine: it is failed, nothing runs.
 m.setRow('button=t auto=f state=updating used=');
 rmSync(join(m.dir,'.gtmworks-auto-failed'),{force:true});
 m.clear(); m.clearUpdates();
 writeFileSync(join(m.dir,'.gtmworks-update-progress'),'start 1 2 engines\n');
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','failed v1.2.3']);
 // #3098: it stopped in the stage it last reported, and nothing tells whether the previous version serves again.
 assert.deepEqual(m.outcomes(),['start unconfirmed interrupted']);
 // One stopped before anything was switched kept the version it ran.
 m.setRow('button=t auto=f state=updating used=');
 m.clearUpdates();
 writeFileSync(join(m.dir,'.gtmworks-update-progress'),'backup   \n');
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.outcomes(),['backup kept interrupted']);
 // One stopped with the new version's files in place waits to be finished: the window says so and has Update now.
 const whole=m.file('.install-release');
 rmSync(join(m.dir,'.install-release'));
 m.setRow('button=t auto=f state=updating used=');
 m.clearUpdates();
 writeFileSync(join(m.dir,'.gtmworks-update-progress'),'start 1 2 engines\n');
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.outcomes(),['start unconfirmed unfinished']);
 writeFileSync(join(m.dir,'.install-release'),whole);
 assert.deepEqual(m.installer(),[]);
 // That failure holds the automatic update for an hour, as any failed update does (#2923).
 assert.match(m.file('.gtmworks-auto-failed'),/^[0-9]+\n$/);
 m.setRow('button=t auto=t state=failed used=');
 m.idle();
 rmSync(join(m.dir,'.gtmworks-auto-checked'),{force:true});
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ']);
 assert.deepEqual(m.installer(),[]);
 // An hour on, the automatic update runs.
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
});

// #3411: an automatic update whose Engine did not start after its migrations ran stayed on the new release's files, and
// every later run refused until a person ran gtmworks install. The updater finishes it itself in the next quiet hour.
test('an automatic update that failed after its migrations finishes itself in the next quiet hour, and status says it waits to', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const failed=m.gtmworks(['updater'],{extra:{ENGINE_FAIL_REF:ref('v1.10.0')}});
 assert.equal(failed.status,1,failed.stdout+failed.stderr);
 // The release's files stay, the release from before is what runs, and nothing is put back from the backup.
 assert.match(m.file('install.sh'),new RegExp(`^release_image=${ref('v1.10.0').replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`,'m'));
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 assert.ok(!m.installer().some(line=>/ restore /.test(line)),m.installer().join('\n'));
 assert.deepEqual(m.outcomes(),['install unconfirmed unfinished'],'the window is told it waits to finish');
 assert.match(failed.stderr,/The updater finishes it in the next quiet hour/);
 // A person's own gtmworks update keeps today's refusal.
 const refused=m.gtmworks(['update']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/an install or update did not finish\. Repair it first with: gtmworks install\. Nothing was changed\./);
 // gtmworks status says the automatic update waits to finish it.
 const status=m.gtmworks(['status']);
 assert.match(status.stdout,/Automatic updates: on, waiting to finish the update that stopped [0-9]+ minutes? ago\./);
 // An hour on, someone used gtmworks a minute ago: it waits for the quiet hour, and says why.
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 m.setRow('button=t auto=t state=failed used=60');
 m.clear(); m.clearUpdates();
 const waiting=m.gtmworks(['updater']);
 ok(waiting);
 assert.deepEqual(m.installer(),[]);
 assert.match(waiting.stdout,/The automatic update waits for a quiet hour: someone used gtmworks 1 minute ago\./);
 // Quiet, then someone comes back while the finish prepares: it is asked again right before it starts anything, and waits.
 m.setRow('button=t auto=t state=failed used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const held=m.gtmworks(['updater'],{extra:{AT_DOWNLOAD:`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`}});
 ok(held);
 assert.deepEqual(m.installer(),[],'nothing started');
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 // Someone comes back while the finish downloads the images its installer runs before the Engines start: those downloads
 // come before the last asking, so it waits too, with nothing started (CodeRabbit, #3434).
 m.setRow('button=t auto=t state=failed used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const pulling=m.gtmworks(['updater'],{extra:{AT_PULL:`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`}});
 ok(pulling);
 assert.deepEqual(m.installer(),[],'nothing started');
 assert.match(m.docker(),/^pull /m,'it downloaded before it asked');
 // The database's image too, which an install starts before its Engines (CodeRabbit, #3434).
 assert.match(m.docker(),new RegExp(`^pull supabase/postgres:17@sha256:${'f'.repeat(64)}$`,'m'));
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 // Quiet, and the finish fails again: the install records no release while it runs, and none is put back from a backup,
 // since this release's migrations ran; the window is told it still waits to finish (CodeRabbit, #3434).
 m.setRow('button=t auto=t state=failed used=7200');
 m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 m.clear(); m.clearUpdates();
 const again=m.gtmworks(['updater'],{extra:{ENGINE_FAIL_REF:ref('v1.10.0')}});
 assert.equal(again.status,1,again.stdout+again.stderr);
 assert.equal(existsSync(join(m.dir,'.install-release')),false);
 assert.ok(!m.installer().some(line=>/ restore /.test(line)),m.installer().join('\n'));
 assert.deepEqual(m.outcomes(),['install unconfirmed unfinished']);
 assert.match(m.gtmworks(['status']).stdout,/Automatic updates: on, waiting to finish the update that stopped [0-9]+ minutes? ago\./);
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 // Quiet again: the next run finishes the same release with gtmworks install, and the install then records it.
 m.setRow('button=t auto=t state=failed used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const finished=m.gtmworks(['updater']);
 ok(finished);
 assert.match(finished.stdout,/The updater runs gtmworks install \(auto\) to finish the update that did not finish/);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[0]),[hex('c')]);
 assert.equal(m.file('.install-release'),`${ref('v1.10.0')}\n`);
 assert.deepEqual(m.updates().at(-1),'updated v1.10.0');
 assert.doesNotMatch(m.gtmworks(['status']).stdout,/waiting to finish/);
 // A finish the updater decided on, run after a person finished the update meanwhile, installs nothing over again: it asks
 // again under the install lock (CodeRabbit, #3434).
 m.clear();
 const stale=m.gtmworks(['install'],{extra:{GTMWORKS_FINISH:'yes'}});
 ok(stale);
 assert.match(stale.stdout,/^The update that did not finish was finished meanwhile: nothing to do\.$/m);
 assert.deepEqual(m.installer(),[]);
 assert.equal(m.file('.install-release'),`${ref('v1.10.0')}\n`);
});

// With automatic updates off, one a power cut left half installed waited for a person, with no nightly backup meanwhile.
test('an update that did not finish finishes itself with automatic updates off too, and nothing newer comes with it', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const cut=m.gtmworks(['update','--version','v1.3.0'],{extra:{DIE_REF:ref('v1.3.0')}});
 assert.equal(cut.signal,'SIGKILL',cut.stderr);
 assert.match(m.gtmworks(['status']).stdout,/^An update did not finish: the updater finishes it in the next quiet hour\. To finish it now: Update now, or gtmworks install\.$/m);
 // Someone uses gtmworks: it waits, and status says why.
 m.setRow('button=t auto=f state=idle used=60');
 m.idle(); m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer(),[]);
 assert.match(m.gtmworks(['status']).stdout,/^Why it waits: someone used gtmworks 1 minute ago\.$/m);
 // Quiet: the version that was begun is finished, and not v1.10.0, the newest there is.
 m.setRow('button=t auto=f state=idle used=7200');
 m.idle(); m.clear(); m.clearUpdates();
 const finished=m.gtmworks(['updater']);
 ok(finished);
 assert.match(finished.stdout,/The updater runs gtmworks install \(auto\) to finish the update that did not finish/);
 assert.equal(m.file('.install-release'),`${ref('v1.3.0')}\n`);
 assert.deepEqual(m.updates().at(-1),'updated v1.3.0');
 assert.match(m.row(),/^button=t auto=f /,'automatic updates stay off');
 // And with it whole, the newer one still waits for a person.
 m.idle(); m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer(),[]);
 assert.equal(m.file('.install-release'),`${ref('v1.3.0')}\n`);
});

// A database that stopped before this release's migrations has no reason unfinished yet: the failure is still recorded,
// with no reason, never lost (Claude review, #3434).
test('a failure the database cannot name unfinished is recorded with no reason', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 assert.equal(m.gtmworks(['updater'],{extra:{ENGINE_FAIL_REF:ref('v1.10.0'),UNFINISHED_REFUSED:'1'}}).status,1);
 assert.deepEqual(m.outcomes(),['install unconfirmed '],'written again with no reason');
});

test('Update now finishes an update that did not finish, at once', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=f state=requested used=');
 assert.equal(m.gtmworks(['updater'],{extra:{ENGINE_FAIL_REF:ref('v1.10.0')}}).status,1);
 const status=m.gtmworks(['status']);
 assert.match(status.stdout,/Automatic updates: off\.\nAn update did not finish: the updater finishes it in the next quiet hour\. To finish it now: Update now, or gtmworks install\./);
 m.setRow('button=t auto=f state=requested used=0');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','updating ','updated v1.10.0']);
 assert.equal(m.file('.install-release'),`${ref('v1.10.0')}\n`);
});

// #3098: Update now's progress window reads the stage the update is in from the row, written only for the update the
// install owner asked for and only while it runs; an automatic one keeps its stages in its own file. A failure says
// where it stopped and whether the previous version was kept, put back or cannot be confirmed, never more than the
// update did.
test('Update now writes its stages on the row while it runs, and a failure says where it stopped and how the previous version was left', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.stages(),['download   ','backup   ','install   '],'each stage, in order, with no count it does not know');
 assert.deepEqual(m.updates(),['read ','updating ','updated v1.10.0']);
 // The download fails: nothing was switched, and the previous version keeps serving.
 const failing=machine(t);
 ok(failing.line(['--version','v1.2.3']));
 failing.setRow('button=t auto=f state=requested used=');
 failing.clear(); failing.clearUpdates();
 assert.equal(failing.gtmworks(['updater'],{extra:{PULL_FAILS:'1'}}).status,1);
 assert.deepEqual(failing.stages(),['download   ']);
 assert.deepEqual(failing.outcomes(),['download kept ']);
 // The disk had no room for the download: Docker's own words are the reason, and never the machine's internet access.
 const full={PULL_FAILS:'failed to copy: write /var/lib/docker/ingest/data: no space left on device',NOT_HELD:'1'};
 failing.setRow('button=t auto=f state=requested used=');
 failing.clear(); failing.clearUpdates();
 assert.equal(failing.gtmworks(['updater'],{extra:full}).status,1);
 assert.deepEqual(failing.outcomes(),['download kept space']);
 const told=failing.gtmworks(['update','--version','v1.3.0'],{extra:full});
 assert.equal(told.status,1);
 assert.match(told.stderr,/no space left on device\nDocker could not download gtmworks v1\.3\.0 \(.*\): the reason is above\. Nothing was changed\./);
 assert.doesNotMatch(told.stderr,/internet access/);
 // Too little space for the backup: kept, and the reason says so.
 mkdirSync(join(failing.dir,'backups'),{recursive:true});
 writeFileSync(join(failing.dir,'backups/gtmworks-20261212T090000Z-1.tgz'),Buffer.alloc(1048576));
 writeFileSync(join(failing.root,'bin/df'),'#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 1000000 1 0 100%% /\\n"\n',{mode:0o755});
 failing.setRow('button=t auto=f state=requested used=');
 failing.clear(); failing.clearUpdates();
 assert.equal(failing.gtmworks(['updater']).status,1);
 assert.deepEqual(failing.stages(),['download   ','backup   ']);
 assert.deepEqual(failing.outcomes(),['backup kept space']);
 rmSync(join(failing.root,'bin/df'));
 // A backup that stopped the install and could not start all of it again: nothing was switched, but that the previous
 // version runs cannot be confirmed.
 failing.setRow('button=t auto=f state=requested used=');
 failing.clear(); failing.clearUpdates();
 assert.equal(failing.gtmworks(['updater'],{extra:{BACKUP_LEFT_STOPPED:'1'}}).status,1);
 assert.deepEqual(failing.outcomes(),['backup unconfirmed ']);
 // The new version fails after its migrations ran, and the update took no backup to put back (Update now takes
 // one here; the archive it names is gone): the window is told the previous version cannot be confirmed.
 const lost=machine(t);
 ok(lost.line(['--version','v1.2.3']));
 lost.setRow('button=t auto=f state=requested used=');
 lost.clear(); lost.clearUpdates();
 assert.equal(lost.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0'),FAIL_AFTER_MIGRATE:'1',AT_BACKUP:'true',RESTORE_FAILS:'1'}}).status,1);
 assert.deepEqual(lost.outcomes(),['install unconfirmed ']);
 // The new release's installer stopped before it switched anything, and putting the previous release's files back
 // stopped the same way: the record still names v1.2.3, but nothing proves the update put it back, so the window is not
 // told it was restored (#3098: never a rollback claimed without evidence).
 const stuck=machine(t);
 ok(stuck.line(['--version','v1.2.3']));
 stuck.setRow('button=t auto=f state=requested used=');
 stuck.clear(); stuck.clearUpdates();
 const unfinished=stuck.gtmworks(['updater'],{extra:{PULL_FAIL_REFS:`${ref('v1.10.0')} ${ref('v1.2.3')}`}});
 assert.equal(unfinished.status,1);
 assert.match(readFileSync(join(stuck.dir,'.gtmworks-updater.log'),'utf8'),/Putting the previous release's files back did not finish/);
 assert.equal(readFileSync(join(stuck.dir,'.install-release'),'utf8').trim(),ref('v1.2.3'));
 assert.deepEqual(stuck.outcomes(),['install unconfirmed ']);
 // An automatic update writes no stage on the row: no window follows it.
 const auto=machine(t);
 ok(auto.line(['--version','v1.2.3']));
 auto.setRow('button=t auto=t state=idle used=7200');
 auto.idle();
 auto.clear(); auto.clearUpdates();
 ok(auto.gtmworks(['updater']));
 assert.deepEqual(auto.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.deepEqual(auto.stages(),[]);
 // A person's own gtmworks update writes no stage at all.
 const own=machine(t);
 ok(own.line(['--version','v1.2.3']));
 own.clear();
 ok(own.gtmworks(['update']));
 assert.equal(existsSync(join(own.dir,'.gtmworks-update-progress')),false);
});

test('gtmworks update-button and auto-update write the switch, gtmworks status shows them, and an old database refuses', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const off=m.gtmworks(['update-button','off']);
 ok(off);
 assert.match(off.stdout,/^Update now is off: Administrators see no button/m);
 const on=m.gtmworks(['auto-update','on']);
 ok(on);
 assert.match(on.stdout,/^Automatic updates are on:/m);
 assert.match(on.stdout,/once an hour has passed with no one using gtmworks and no Agent working; while it stays quiet, each newer version goes in the minute it is out\. An update that finds no quiet hour for 24 hours runs at 04:00, once no Agent is working\. On the main channel a working Agent holds only its own Company's Agents, which take the version by themselves once they have finished\.$/m);
 assert.equal(m.row(),'button=f auto=t state=idle used=');
 assert.match(m.gtmworks(['status']).stdout,/^Update now button: off\. Automatic updates: on\.$/m);
 ok(m.gtmworks(['update-button','on'])); ok(m.gtmworks(['auto-update','off']));
 assert.match(m.gtmworks(['status']).stdout,/^Update now button: on\. Automatic updates: off\.$/m);
 const old=m.gtmworks(['auto-update','on'],{extra:{UPDATES_MISSING:'1'}});
 assert.equal(old.status,1);
 assert.match(old.stderr,/comes from before Update now \(gtmworks update brings it\)\. Nothing was changed\./);
 for(const args of [['update-button'],['update-button','maybe'],['auto-update','on','extra'],['updater','now'],['auto-update','on','--version','v1.2.3']]) {
  assert.equal(m.gtmworks(args).status,2,args.join(' '));
 }
});

test('the web app\'s container has no Docker socket and no host access: the updater outside it is the only way to update', () => {
 const compose=load(readFileSync('docker-compose.install.yml','utf8'));
 for(const name of ['web','worker']) {
  const service=compose.services[name];
  assert.ok(service,name);
  // No mount at all: no Docker socket, no host folder, no volume.
  assert.equal(service.volumes,undefined,`${name} mounts nothing`);
  for(const key of ['privileged','cap_add','devices','pid','ipc','network_mode','userns_mode','security_opt','group_add']) {
   assert.equal(service[key],undefined,`${name} has no ${key}`);
  }
  assert.doesNotMatch(JSON.stringify(service),/docker\.sock|DOCKER_HOST/,`${name} names no Docker daemon`);
 }
 // No service of the install, nor any Engine, mounts the Docker socket.
 for(const file of ['docker-compose.install.yml','scripts/engine-template.yml']) {
  assert.doesNotMatch(readFileSync(file,'utf8'),/docker\.sock/,file);
 }
});
