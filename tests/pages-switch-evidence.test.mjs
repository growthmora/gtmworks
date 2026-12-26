import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { totals } from '../scripts/pages-switch-evidence.mjs';

// #5322: what the pages' switch proof (./ci.sh install pages-switch) prints is read from the evidence file it keeps, and
// from nothing else, so another person can judge a run again. One small fixed file here: a control of 30 seconds, then a
// switch of three phases, one journey asked every 500 ms and answered in 40 ms, and one act done once in each part.
const phases=[{name:'control',at:0},{name:'taking',at:30000},{name:'routing',at:34000},{name:'kept',at:40000}];
const phaseAt=(/** @type {number} */ at)=>/** @type {{name:string}} */ (phases.findLast(phase=>phase.at<=at)).name;
const asked=(/** @type {number} */ at,/** @type {number} */ took=40,/** @type {number|string} */ status=200)=>({at,end:at+took,status,phase:phaseAt(at)});
const file=()=>({
 revision:'0'.repeat(40),builds:{before:'a',after:'b'},to:50000,judged:true,phases:structuredClone(phases),
 journeys:{
  'opening a page':{every:/** @type {number|null} */ (500),samples:Array.from({length:100},(_,index)=>asked(index*500))},
  'sending a message':{every:null,samples:[asked(1000,300),asked(34500,900)]},
 },
 sockets:[{tab:'the board',opened:10,closed:/** @type {number|null} */ (null),phase:/** @type {string|null} */ (null)}],
 faults:/** @type {string[]} */ ([]),
});

test('a whole file passes, with the totals of each journey, of each phase and of the control apart',()=>{
 const read=totals(file());
 assert.deepEqual([read.verdict,read.faults,read.missing],['passed',[],[]]);
 assert.deepEqual(read.journeys['opening a page'].control,{asked:60,failed:0,longestMs:40,longestBetweenAnswersMs:500});
 assert.deepEqual(read.journeys['opening a page'].switch,{asked:40,failed:0,longestMs:40,longestBetweenAnswersMs:500});
 assert.deepEqual(Object.entries(read.journeys['opening a page'].phases).map(([name,{asked:count}])=>`${name} ${count}`),['taking 8','routing 12','kept 20']);
 // An act has no cadence, so no time between its answers is told.
 assert.deepEqual(read.journeys['sending a message'].switch,{asked:1,failed:0,longestMs:900,longestBetweenAnswersMs:null});
 assert.deepEqual(read.closures,{control:0,switch:0,phases:{taking:0,routing:0,kept:0}});
});

test('a gap, a failed request and a closed socket are told in their own phase and in no other',()=>{
 const evidence=file(), samples=evidence.journeys['opening a page'].samples;
 // From 35.0 s to 36.5 s nothing is answered well: one waits 1.5 s and the two after it fail.
 samples[70]=asked(35000,1500); samples[71]=asked(35500,20,502); samples[72]=asked(36000,20,'ECONNRESET');
 Object.assign(evidence.sockets[0],{closed:35200,phase:'routing'});
 const read=totals(evidence), page=read.journeys['opening a page'];
 assert.deepEqual(page.phases.routing,{asked:12,failed:2,longestMs:1500,longestBetweenAnswersMs:1960});
 for(const other of [page.control,page.phases.taking,page.phases.kept]) assert.deepEqual([other.failed,other.longestMs,other.longestBetweenAnswersMs],[0,40,500]);
 assert.deepEqual(read.closures,{control:0,switch:1,phases:{taking:0,routing:1,kept:0}});
 assert.equal(read.verdict,'failed'); assert.deepEqual(read.faults,['opening a page: 502 in routing, ECONNRESET in routing']);
});

test('silence up to the end of the run is a gap too, and an answer of 2 seconds is a fault',()=>{
 const evidence=file(), page=evidence.journeys['opening a page'];
 page.samples=page.samples.map(sample=>sample.at>=45000?{...sample,status:503}:sample);
 assert.equal(totals(evidence).journeys['opening a page'].phases.kept.longestBetweenAnswersMs,5460);
 const slow=file(); slow.journeys['sending a message'].samples[1]=asked(34500,2000);
 assert.deepEqual(totals(slow).faults,['sending a message: waited 2000 ms in routing']);
});

test('a file that cannot show it is inconclusive, never passed',()=>{
 const said=(/** @type {(evidence:ReturnType<typeof file>)=>void} */ change)=>{ const evidence=file(); change(evidence); const read=totals(evidence); assert.equal(read.verdict,'inconclusive'); return read.missing.join('; '); };
 assert.match(said(evidence=>{ evidence.phases.shift(); for(const one of Object.values(evidence.journeys)) one.samples=one.samples.filter(sample=>sample.phase!=='control'); }),/no control/);
 assert.match(said(evidence=>{ evidence.phases[0].at=1000; }),/the control lasted 29\.0 s of 30 s/);
 assert.match(said(evidence=>{ evidence.phases.length=1; }),/no switch/);
 // Half of what the cadence asks, in the control or in one phase of the switch.
 for(const phase of ['control','routing']) assert.match(said(evidence=>{ const one=evidence.journeys['opening a page']; one.samples=one.samples.filter((sample,index)=>sample.phase!==phase||index%2); }),new RegExp(`opening a page: asked \\d+ times in ${phase}, too few`));
 assert.match(said(evidence=>{ evidence.journeys['sending a message'].samples.shift(); }),/sending a message: never asked in the control/);
 assert.match(said(evidence=>{ Object.assign(evidence,{journeys:{}}); }),/no journey/);
 assert.match(said(evidence=>{ Object.assign(evidence.journeys['opening a page'].samples[99],{end:null,status:null}); }),/opening a page: 1 not answered when the file was written/);
 assert.match(said(evidence=>{ evidence.judged=false; }),/the run was not judged/);
});

test('the area\'s own faults are added to the file, those of its later scenarios apart',t=>{
 const folder=mkdtempSync(join(tmpdir(),'switch-evidence-')); t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const at=join(folder,'evidence.json'), wrong=join(folder,'wrong'), later=join(folder,'later');
 const run=(/** @type {string[]} */ ...rest)=>spawnSync(process.execPath,['scripts/pages-switch-evidence.mjs',at,...rest],{encoding:'utf8'});
 writeFileSync(at,JSON.stringify(file())); assert.equal(run().status,0);
 // What went wrong in a scenario after this switch is told, and is no fault of the switch.
 writeFileSync(wrong,''); writeFileSync(later,'it says why it went back\n');
 assert.deepEqual([run('faults',wrong,later).status,JSON.parse(readFileSync(at,'utf8')).later],[0,['it says why it went back']]);
 writeFileSync(wrong,'there was never more than one worker\n');
 const read=run('faults',wrong,later); assert.equal(read.status,1);
 assert.deepEqual(JSON.parse(readFileSync(at,'utf8')).faults,['there was never more than one worker']);
 // What it prints is what the function reads from the file it left.
 assert.deepEqual(JSON.parse(read.stdout),totals(JSON.parse(readFileSync(at,'utf8'))));
});
