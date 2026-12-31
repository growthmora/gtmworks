import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { readCompanyRoutines, refreshCompanyRoutines } from '../lib/routine-runs.mjs';
import { beginRoutinesRead, endRoutinesRead, forgetRunningRoutines, heldCompanies, heldRoutines, longestRun } from '../lib/running-routines.mjs';
import { createRoutine, readRunningRoutines } from '../lib/engine/routines.mjs';

// A running Routine is its Agent's work (#699, #1035): the Engine runs it and gtmworks keeps no copy, so the web server
// reads which Routines each Agent's profile of a Company runs now, through the read the worker's loop used until #1035
// (routine_agents, then the Engine's own list per profile), and holds the answer in memory; the sidebar's poll answers
// with what is held and asks for a read behind it.
const company='10000000-0000-0000-0000-000000000001';
const other='10000000-0000-0000-0000-000000000002';
const [lead,ads,twin,stranger]=['3a000000-0000-0000-0000-000000000001','3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000012','3a000000-0000-0000-0000-000000000021'];
const hex=id=>id.replaceAll('-','');
const leadProfile=`ag-${hex(lead)}`, adsProfile=`ag-${hex(ads)}`, otherProfile=`ag-${hex(stranger)}`;
const install=fake=>({address:fake.address,profile:'default',key:'test-only-key'});
const at=(fake,profile)=>({...install(fake),profile});
const profileOn=(fake,name)=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
// The Company's Engine, as its record names it.
async function engine() { const fake=await engineServing(company); profileOn(fake,leadProfile); profileOn(fake,adsProfile); return fake; }
// A run of the Routine the Engine is still running: a cron session with no end, listed as active.
const running=(fake,profile,routine,startedAt)=>fake.settings.sessions.set(`cron_${routine.id}_${startedAt.getTime()}`,{profile,started_at:startedAt.getTime()/1000,active:true,messages:[]});
const ended=(fake,profile,routine,startedAt)=>fake.settings.sessions.set(`cron_${routine.id}_${startedAt.getTime()}`,{profile,started_at:startedAt.getTime()/1000,ended_at:startedAt.getTime()/1000+1,messages:[]});

// The web server's database: the Agent list as the database filters it for one Company, read a page at a time.
function service({agents=[
 {company_id:company,agent_id:lead,profile:leadProfile},
 {company_id:company,agent_id:ads,profile:adsProfile},
 {company_id:company,agent_id:twin,profile:adsProfile},
 {company_id:other,agent_id:stranger,profile:otherProfile},
]}={}) {
 const db={pages:[],filters:[],rpc:(name)=>{
  if(name!=='routine_agents') throw new Error(`unexpected ${name}`);
  /** @type {any} */ const builder={
   eq:(/** @type {string} */ column,/** @type {unknown} */ value)=>{ db.filters.push([column,value]); return builder; },
   range:async(/** @type {number} */ from,/** @type {number} */ to)=>{
    db.pages.push([from,to]);
    if(db.agentsFail) return {data:null,error:{message:'agents refused'}};
    const rows=(db.many??agents).filter(row=>db.filters.every(([column,value])=>row[column]===value));
    return {data:rows.slice(from,to+1),error:null};
   }};
  return builder;
 }};
 return db;
}

test('the Engine names each Routine of a profile it runs now, with its run\'s start, and none it has finished', async () => {
 const fake=await engine();
 try {
  const {routine:busy}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  const {routine:done}=await createRoutine(at(fake,adsProfile),{name:'Report',prompt:'Write the report',schedule:'0 9 * * *'});
  const startedAt=new Date(Date.now()-60_000);
  ended(fake,adsProfile,busy,new Date(Date.now()-3_600_000));
  running(fake,adsProfile,busy,startedAt);
  ended(fake,adsProfile,done,new Date(Date.now()-120_000));
  assert.deepEqual(await readRunningRoutines(at(fake,adsProfile)),{state:'found',running:[{id:busy.id,startedAt:startedAt.toISOString()}]});
  assert.deepEqual(await readRunningRoutines(at(fake,leadProfile)),{state:'found',running:[]},'another profile runs none of them');
 } finally { await fake.close(); }
});

test('a Task an Agent works on is its work too, on any board, however long it has run', async () => {
 const fake=await engine();
 try {
  const kanban=fake.settings.kanban;
  kanban.makeBoard({slug:'ads'});
  const long=Math.floor((Date.now()-7*3_600_000)/1000);
  const busy=kanban.on('ads').task({title:'December ads',status:'running',assignee:adsProfile}).id;
  kanban.on('ads').run(busy,{profile:adsProfile,started_at:long});
  // Handed in: its Run is over, and it is no work of its Agent's.
  const done=kanban.task({title:'Weekly report',status:'done',assignee:leadProfile}).id;
  kanban.run(done,{profile:leadProfile,ended_at:long,outcome:'completed'});
  const read=await readCompanyRoutines(company,{db:service()});
  assert.deepEqual(read[adsProfile].runs,[{task_id:busy,started_at:new Date(long*1000).toISOString()}]);
  assert.deepEqual(read[leadProfile].runs,[]);
  forgetRunningRoutines(); beginRoutinesRead(company); endRoutinesRead(company,read);
  assert.deepEqual(Object.keys(heldRoutines(company)),[ads],'a Task is not dropped as a lost Routine run is after six hours');
 } finally { await fake.close(); forgetRunningRoutines(); }
});

test('the web read names what each Agent\'s own profile runs now, once for a profile two Agents share, and nothing another Company runs', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  const startedAt=new Date(Date.now()-60_000);
  running(fake,adsProfile,routine,startedAt);
  const db=service();
  const read=await readCompanyRoutines(company,{db});
  assert.deepEqual(db.filters,[['company_id',company]],'the Company is the database\'s own filter, not a pass over every Company');
  assert.equal(read[adsProfile].agent,ads,'one Agent on the profile, though two share it');
  assert.equal(typeof read[adsProfile].at,'number','the answer is dated when its own read returned');
  assert.deepEqual(read[adsProfile].runs,[{routine_id:routine.id,started_at:startedAt.toISOString()}]);
  assert.equal(read[leadProfile].agent,lead);
  assert.deepEqual(read[leadProfile].runs,[],'a profile that runs none is answered as none');
  assert.equal(read[otherProfile],undefined,'another Company\'s Agent is not read');
  assert.deepEqual((await readCompanyRoutines(company.toUpperCase(),{db}))[adsProfile].runs,
   [{routine_id:routine.id,started_at:startedAt.toISOString()}],'the Company id matches however its letters are cased');
  // The run ends: the next read answers the profile with no Routine.
  fake.settings.sessions.get(`cron_${routine.id}_${startedAt.getTime()}`).active=false;
  assert.deepEqual((await readCompanyRoutines(company,{db}))[adsProfile].runs,[]);

  // Each profile's answer is dated when its own read returned, not when the last one did: the first answer is older.
  const {routine:leadRoutine}=await createRoutine(at(fake,leadProfile),{name:'Brief',prompt:'Write the brief',schedule:'0 9 * * *'});
  running(fake,leadProfile,leadRoutine,new Date(Date.now()-60_000));
  running(fake,adsProfile,routine,new Date(Date.now()-60_000));
  let clock=Date.now();
  const dated=await readCompanyRoutines(company,{db,now:()=>new Date(clock+=1000)});
  assert.ok(dated[leadProfile].at<dated[adsProfile].at,'the first profile answered first and is dated first');
 } finally { await fake.close(); }
});

test('a run the Engine still lists as active hours after it started is not counted, so a run it lost never holds its Agent working', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,adsProfile,routine,new Date(Date.now()-7*3_600_000));
  assert.deepEqual((await readCompanyRoutines(company,{db:service()}))[adsProfile].runs,[]);
 } finally { await fake.close(); }
});

test('a profile or Company the Engine did not answer for is left out, and a list the database did not give fails the read', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,adsProfile,routine,new Date(Date.now()-60_000));
  fake.settings.managedFail=(method,path)=>path.startsWith('/api/plugins/gtmworks/routine-week')&&path.includes(adsProfile)?500:null;
  const refused=await readCompanyRoutines(company,{db:service()});
  assert.equal(refused[adsProfile],undefined,'a profile the Engine refused is left out, so its last answer is kept');
  assert.deepEqual(refused[leadProfile].runs,[],'and the rest answer');
  fake.settings.managedFail=null;
  engineRecord(company,null);
  assert.equal(await readCompanyRoutines(company,{db:service()}),null,'a Company with no Engine cannot be read at all');
  engineRecord(company,fake);
  const db=service(); db.agentsFail=true;
  await assert.rejects(readCompanyRoutines(company,{db}),/agents refused/,'a list the database did not give fails the read');
 } finally { await fake.close(); }
});

// #4510: this read is made every 15 seconds while a page is open. It was a call for each Agent's list and one for each Routine.
test('what every Agent runs now is one call to the Engine, and an Engine whose plugin is of an earlier release answers the same',async()=>{
 const fake=await engine();
 try {
  for(const profile of [leadProfile,adsProfile]) for(const name of ['One','Two']) {
   const {routine}=await createRoutine(at(fake,profile),{name,prompt:'Work',schedule:'0 9 * * *'});
   if(name==='Two') running(fake,profile,routine,new Date(Date.now()-60_000));
  }
  const when=()=>new Date('2026-12-23T10:00:00Z');
  fake.settings.managed.length=0;
  const read=await readCompanyRoutines(company,{db:service(),now:when});
  assert.deepEqual(Object.values(read).map(({runs})=>runs.length),[1,1]);
  assert.deepEqual([fake.settings.batches.length,fake.settings.managed.length],[1,2],'the Routines in one call, the batch, however many Agents');
  assert.equal(fake.settings.managed.filter(request=>request.path==='/api/plugins/kanban/boards').length,1,'and the Kanban boards once, for the Tasks that run');
  fake.settings.pluginRouteGone=true;
  assert.deepEqual(await readCompanyRoutines(company,{db:service(),now:when}),read);
 } finally { await fake.close(); }
});

test('a Company with more than 1,000 Agents is read a page at a time, so no Agent is left out', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,adsProfile,routine,new Date(Date.now()-60_000));
  const db=service();
  // 1,000 rows of this Company the read leaves out (no profile of an Agent's own), then the two it reads: the second page.
  db.many=[...Array.from({length:1000},(_,n)=>({company_id:company,agent_id:lead,profile:`shared-${String(n).padStart(25,'0')}`})),
   {company_id:company,agent_id:lead,profile:leadProfile},{company_id:company,agent_id:ads,profile:adsProfile}];
  const read=await readCompanyRoutines(company,{db});
  assert.deepEqual(db.pages,[[0,999],[1000,1999]]);
  assert.equal(read[adsProfile]?.runs.length,1,'the Agent behind the first page is read');
 } finally { await fake.close(); }
});

test('a poll\'s read is held, and a second poll within 15 seconds asks the Engine nothing', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,adsProfile,routine,new Date(Date.now()-60_000));
  forgetRunningRoutines();
  await refreshCompanyRoutines(company,{db:service()});
  assert.deepEqual(Object.keys(heldRoutines(company)),[ads],'the read is held for the poll that asked for it');
  const reads=fake.settings.managed.filter(request=>String(request.path).startsWith('/api/cron/jobs')).length;
  await refreshCompanyRoutines(company,{db:service()});
  assert.equal(fake.settings.managed.filter(request=>String(request.path).startsWith('/api/cron/jobs')).length,reads,'no second read while the answer is fresh');
 } finally { await fake.close(); }
});

test('an answer is published as its own profile returns, while a later profile is still being read', async () => {
 const fake=await engine();
 try {
  const {routine:leadRoutine}=await createRoutine(at(fake,leadProfile),{name:'Brief',prompt:'Write the brief',schedule:'0 9 * * *'});
  const {routine:adsRoutine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,leadProfile,leadRoutine,new Date(Date.now()-60_000));
  running(fake,adsProfile,adsRoutine,new Date(Date.now()-60_000));
  // The first profile (lead) answers at once; the second's Engine read is held, as a slow Engine does.
  fake.settings.batchedDelay=path=>path.includes(adsProfile)?600:null;
  forgetRunningRoutines();
  const refresh=refreshCompanyRoutines(company,{db:service()});
  const end=Date.now()+2000;
  while(!heldRoutines(company)[lead]&&Date.now()<end) await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(heldRoutines(company)[lead]?.length,1,'the first answer is held while the second is still read');
  assert.equal(heldRoutines(company)[ads],undefined);
  await refresh;
  assert.deepEqual(Object.keys(heldRoutines(company)).sort(),[lead,ads].sort(),'and the second arrives when it answers');
 } finally { await fake.close(); }
});

test('an answered profile replaces its runs at once, and one the Engine did not answer for keeps its last runs to age out', () => {
 forgetRunningRoutines();
 const now=Date.now();
 const run=id=>({routine_id:id,started_at:new Date(now-60_000).toISOString()});
 assert.equal(beginRoutinesRead('co-keep',now),true);
 endRoutinesRead('co-keep',{p1:{agent:'a1',at:now,runs:[run('one')]},p2:{agent:'a2',at:now,runs:[run('two')]}},now);
 assert.deepEqual(heldRoutines('co-keep',now),{a1:[run('one')],a2:[run('two')]});
 // The next attempt: p1 answered with nothing (its run ended), p2 not answered at all (its Engine refused).
 assert.equal(beginRoutinesRead('co-keep',now+15_000),true);
 endRoutinesRead('co-keep',{p1:{agent:'a1',at:now+15_000,runs:[]}},now+15_000);
 assert.deepEqual(heldRoutines('co-keep',now+15_000),{a2:[run('two')]},'an ended run clears at once; a failed profile keeps its own');
 assert.deepEqual(heldRoutines('co-keep',now+119_999),{a2:[run('two')]},'the kept answer counts until two minutes after it was read');
 assert.deepEqual(heldRoutines('co-keep',now+120_000),{},'then it counts as no Routine running');
});

test('each profile is dated when its own read answered, so one slow read does not keep another profile working longer', () => {
 forgetRunningRoutines();
 const now=Date.now();
 const runs=[{routine_id:'abc123',started_at:new Date(now-60_000).toISOString()}];
 endRoutinesRead('co-dated',{p1:{agent:'a1',at:now,runs},p2:{agent:'a2',at:now+30_000,runs}},now+30_000);
 assert.deepEqual(heldRoutines('co-dated',now+119_999),{a1:runs,a2:runs},'both count while each is younger than two minutes');
 assert.deepEqual(heldRoutines('co-dated',now+120_000),{a2:runs},'the first, read 30 seconds earlier, ages out first');
 assert.deepEqual(heldRoutines('co-dated',now+150_000),{},'and the second two minutes after its own answer');
});

test('a cached run is left out once it is six hours old, though its answer is younger than two minutes', () => {
 forgetRunningRoutines();
 const now=Date.now();
 const crossing={routine_id:'cross',started_at:new Date(now-(longestRun-60_000)).toISOString()};
 const young={routine_id:'young',started_at:new Date(now-60_000).toISOString()};
 endRoutinesRead('co-cross',{p:{agent:'a1',at:now,runs:[crossing,young]}},now);
 assert.deepEqual(heldRoutines('co-cross',now+30_000),{a1:[crossing,young]});
 assert.deepEqual(heldRoutines('co-cross',now+61_000),{a1:[young]},'the run that crossed six hours is left out');
 assert.deepEqual(heldRoutines('co-cross',now+120_000),{},'and the answer itself ages out two minutes after it was read');
});

test('a Company id is held however its letters are cased', () => {
 forgetRunningRoutines();
 const now=Date.now();
 const runs=[{routine_id:'abc123',started_at:new Date(now-60_000).toISOString()}];
 endRoutinesRead('AB-CD',{p:{agent:'a1',at:now,runs}},now);
 assert.deepEqual(heldRoutines('ab-cd',now),{a1:runs});
 assert.deepEqual(heldCompanies(),['ab-cd']);
});

test('a Company that stops polling is dropped from the held answer, and one still polling keeps its own', () => {
 forgetRunningRoutines();
 const now=Date.now();
 const runs=[{routine_id:'abc123',started_at:new Date(now-60_000).toISOString()}];
 endRoutinesRead('co-old',{p:{agent:'a1',at:now,runs}},now);
 endRoutinesRead('co-live',{p:{agent:'a2',at:now+119_999,runs}},now+119_999);
 assert.deepEqual(heldRoutines('co-live',now+120_000),{a2:runs},'the live Company still answers');
 assert.deepEqual(heldCompanies(),['co-live'],'the Company that stopped polling is evicted as it aged out');
});

test('a read is attempted once per 15 seconds and one at a time, and one that failed keeps every answer to age out', () => {
 forgetRunningRoutines();
 const now=Date.now();
 const runs=[{routine_id:'abc123',started_at:new Date(now-60_000).toISOString()}];
 endRoutinesRead('co-fail',{p:{agent:'a1',at:now,runs}},now);
 assert.equal(beginRoutinesRead('co-fail',now+1),false,'one read at a time');
 assert.equal(beginRoutinesRead('co-fail',now+5_000),false,'not again on the next poll');
 assert.equal(beginRoutinesRead('co-fail',now+15_000),true,'an attempt 15 seconds old is made again');
 endRoutinesRead('co-fail',null,now+15_000);
 assert.deepEqual(heldRoutines('co-fail',now+15_000),{a1:runs},'a read that could not be made keeps the last answer');
 assert.equal(beginRoutinesRead('co-fail',now+20_000),false,'a failed attempt is throttled the same way');
 assert.deepEqual(heldRoutines('co-fail',now+119_999),{a1:runs},'and the kept answer still ages out two minutes after it was read');
 assert.deepEqual(heldRoutines('co-fail',now+120_000),{});
});
