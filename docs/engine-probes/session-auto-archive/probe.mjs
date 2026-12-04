// The record of #1470 (docs/engine-probes/session-auto-archive.md): the pinned Engine's own sweep of stale sessions,
// through its own HTTP routes, on the listeners gtmworks's driver reaches them on. Run it through run.sh beside it. The
// setting is written as gtmworks writes it (lib/engine/config.mjs writeConfig, one config body), the marks are read as the
// Conversation lists read them (lib/engine/sessions.mjs readSessionList) and the restore is a Conversation's own
// (markSession). Nothing of Hermes is opened or changed: the Engine takes the days as any number of zero or more
// (hermes_state_maintenance.py archive_stale_sessions), so a fraction of a day stands for N days and no clock is moved.
// Every answer the record states is checked here, and one the Engine gives otherwise exits non-zero with its own answer.
import {engine,main,fail,makeProfile,startRun,waitRun,restartEngine,sleep} from '../engine-stack/engine.mjs';
import {randomUUID} from 'node:crypto';
import {readSavedConfig,writeConfig} from '../../../lib/engine/config.mjs';
import {markSession,readSessionList} from '../../../lib/engine/sessions.mjs';

const expect=(step,ok,answer)=>{ if(!ok) fail(step,typeof answer==='string'?answer:JSON.stringify(answer).slice(0,600)); console.log(`ok: ${step}`); };
const connectionOf=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const manageOf=profile=>({...connectionOf(profile),address:engine.manage});
// Five minutes, in days: the sweep compares the session's last activity with now minus this many days. It outlasts a
// restart's 180 seconds (restartEngine) and the 60 seconds the sweep is waited for, so the fresh session stays fresh.
const idleWindow=300;
const idleDays=idleWindow/86400;

// A session made as a Conversation's is: a Run on `gtmworks-<uuid>`, the person's message and the reply.
async function seed(profile,words) {
 const session=`gtmworks-${randomUUID()}`;
 const done=await waitRun(profile,(await startRun(profile,`${words}\nREPLY Done.`,{session_id:session})).run_id);
 if(done.status!=='completed') fail(`seed a session on ${profile}`,JSON.stringify(done).slice(0,400));
 return session;
}
async function marks(profile) {
 const read=await readSessionList(manageOf(profile));
 if(read.state!=='found') fail(`read ${profile}'s sessions`,read.state);
 return new Map(read.sessions.map(row=>[row.id,row.archived]));
}

main(async()=>{
 console.log(`engine: ${engine.image}`);
 await makeProfile('alpha'); await makeProfile('beta');

 // 1. The setting: two keys of the profile's own config, off and three days when unset.
 const before=await readSavedConfig(manageOf('alpha'));
 console.log(`alpha's saved sessions keys before: ${JSON.stringify(before.config?.sessions??null)}`);
 const written=await writeConfig(manageOf('alpha'),{sessions:{auto_archive:true,auto_archive_days:idleDays}});
 expect('the Engine takes both keys in one config body',written.state==='written',written.state);
 const after=await readSavedConfig(manageOf('alpha'));
 expect('and reads them back as the profile\'s own',after.config?.sessions?.auto_archive===true&&after.config.sessions.auto_archive_days===idleDays,after.config?.sessions);

 // 2. Two sessions idle past the limit (alpha's on, beta's left off), then a fresh one on alpha.
 const idle=await seed('alpha','An old plan.');
 const elsewhere=await seed('beta','An old plan on a profile that leaves it off.');
 await sleep((idleWindow+30)*1000);
 const fresh=await seed('alpha','A fresh brief.');
 const quiet=await marks('alpha');
 expect('nothing is archived before the Engine sweeps',quiet.get(idle)===false&&quiet.get(fresh)===false,[...quiet]);

 // 3. The sweep: the gateway runs it for every served profile at its start and on its housekeeping tick, each with the
 //    profile's own config (gateway/run.py _housekeeping_state_db_maintenance). A restart is its start.
 await restartEngine();
 let swept=await marks('alpha');
 for(let wait=0;wait<60&&swept.get(idle)!==true;wait++) { await sleep(1000); swept=await marks('alpha'); }
 console.log(`after the sweep: alpha ${JSON.stringify([...swept])}`);
 expect('the idle session carries the Engine\'s own archived mark',swept.get(idle)===true,[...swept]);
 expect('the fresh session is not archived',swept.get(fresh)===false,[...swept]);
 const other=await marks('beta');
 expect('a profile that leaves it off keeps its idle session',other.get(elsewhere)===false,[...other]);

 // 4. The restore is a Conversation's own: the mark cleared on the Run API, and it reads back as not archived.
 expect('the restore is taken',await markSession(connectionOf('alpha'),idle,false)==='marked','not marked');
 const restored=await marks('alpha');
 expect('the restored session reads as not archived',restored.get(idle)===false,[...restored]);

 // 5. The next sweep comes once sessions.min_interval_hours (24 by default) has passed: a restart now sweeps nothing.
 await restartEngine();
 await sleep(5000);
 const held=await marks('alpha');
 expect('a restart inside the interval leaves the restored session as it is',held.get(idle)===false,[...held]);
 // With no interval, the next sweep archives it again while it is still idle: a restore lasts until the next sweep
 // unless someone writes in it.
 expect('the interval is a key of the same profile',(await writeConfig(manageOf('alpha'),{sessions:{min_interval_hours:0}})).state==='written','not written');
 await restartEngine();
 let again=await marks('alpha');
 for(let wait=0;wait<60&&again.get(idle)!==true;wait++) { await sleep(1000); again=await marks('alpha'); }
 console.log(`after the next sweep: alpha ${JSON.stringify([...again])}`);
 expect('a restored session still idle is archived again at the next sweep',again.get(idle)===true,[...again]);
 console.log('verdict: the sweep is the Engine\'s own, per profile, from two keys of its config; its mark is the one a Conversation\'s Archive writes, and the restore clears it');
});
