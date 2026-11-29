import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { createRoutine, deliverRoutine } from '../lib/engine/routines.mjs';
import { switchGoodMornings } from '../lib/good-morning-switch.mjs';

// #1030 (spec #1017): Good morning is a Routine of the main Agent with "send the result to the team chat" on. The first
// start after the update turns that switch on, once, for each Company's existing Good morning job, made by the release
// before with its marker at the head of its prompt: the main Agent's team chat is made, the job's own delivery setting
// names it, and its time and its profile stay. A second start changes nothing, also once a person turned the switch off.
const company='10000000-0000-0000-0000-000000000001';
const lead='3b000000-0000-0000-0000-000000000001';
const leadProfile=`ag-${lead.replaceAll('-','')}`;
const marker='[gtmworks: good morning]';
const at=fake=>({address:fake.address,profile:leadProfile,key:'test-only-key'});
async function engine() {
 const fake=await engineServing(company);
 fake.settings.profiles.set(leadProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 return fake;
}
// The worker's database: the Companies still to switch (good_morning_switch_work) and each switch recorded.
function service({failRecord=false}={}) {
 const db={pending:new Set([company]),recorded:[],rpc:(name,args)=>{
  if(name==='good_morning_switch_work') return {range:async(from,to)=>({data:[...db.pending].map(c=>({company_id:c,agent_id:lead,profile:leadProfile,name:'Lead',speciality:' General '})).slice(from,to+1),error:null})};
  if(name==='record_good_morning_switch') {
   if(failRecord) return {data:null,error:{message:'refused'}};
   db.recorded.push(args.c); return {data:db.pending.delete(args.c),error:null};
  }
  throw new Error(`unexpected ${name}`);
 }};
 return db;
}
const jobs=fake=>fake.settings.cron.get(leadProfile)??[];

test('the first start turns the switch on for the Company\'s Good morning job, which keeps its time, and a second start changes nothing', async () => {
 const fake=await engine();
 try {
  await createRoutine(at(fake),{name:'Leads',prompt:'Check the leads',schedule:'0 * * * *'});
  const {routine}=await createRoutine(at(fake),{name:'Good morning',prompt:`${marker}\nWrite the morning summary.`,schedule:'30 8 * * *',timezone:'Africa/Cairo'});
  const db=service();
  assert.deepEqual(await switchGoodMornings(db),{switched:1,kept:0,none:0,pending:0});
  const job=jobs(fake).find(each=>each.id===routine.id);
  assert.deepEqual([job.deliver,job.schedule.expr,job.timezone,job.state],['bot-chat','30 8 * * *','Africa/Cairo','scheduled']);
  assert.equal(jobs(fake).find(each=>each.name==='Leads').deliver,'local','no other Routine is switched');
  // The main Agent's team chat is made for the job to deliver into, marked with the Agent's name.
  assert.equal(fake.settings.botChats.get(leadProfile)?.title,'Bot Chat');
  assert.deepEqual(db.recorded,[company]);
  // A person turns the switch off afterwards; the next start lists no Company and changes nothing.
  assert.equal((await deliverRoutine(at(fake),{id:routine.id,toTeamChat:false})).state,'done');
  const before=JSON.stringify(jobs(fake));
  assert.deepEqual(await switchGoodMornings(db),{switched:0,kept:0,none:0,pending:0});
  assert.equal(JSON.stringify(jobs(fake)),before);
 } finally { await fake.close(); }
});

test('a Company with no Good morning job, or one already sent to the team chat, is recorded and nothing is changed', async () => {
 const fake=await engine();
 try {
  const db=service();
  assert.deepEqual(await switchGoodMornings(db),{switched:0,kept:0,none:1,pending:0});
  assert.equal(fake.settings.botChats.has(leadProfile),false,'no team chat is made for a Company with no job');
  assert.deepEqual(jobs(fake),[],'and no job is made');
  // A Routine merely named Good morning is no Good morning job.
  db.pending.add(company);
  await createRoutine(at(fake),{name:'Good morning',prompt:'Say hello',schedule:'0 9 * * *'});
  assert.deepEqual(await switchGoodMornings(db),{switched:0,kept:0,none:1,pending:0});
  assert.equal(jobs(fake)[0].deliver,'local');
 } finally { await fake.close(); }
});

test('an Engine that does not answer, or a record the database refuses, leaves the Company to switch on a later try', async () => {
 const fake=await engine();
 try {
  await createRoutine(at(fake),{name:'Good morning',prompt:`${marker}\nWrite the morning summary.`,schedule:'0 9 * * *'});
  engineRecord(company,null);
  const db=service();
  assert.deepEqual(await switchGoodMornings(db),{switched:0,kept:0,none:0,pending:1});
  assert.deepEqual(db.recorded,[]);
  engineRecord(company,fake);
  fake.settings.managedFail=(method,path)=>method==='PUT'&&path.startsWith('/api/cron/jobs')?500:null;
  assert.deepEqual(await switchGoodMornings(db),{switched:0,kept:0,none:0,pending:1},'a switch the Engine refused');
  fake.settings.managedFail=null;
  assert.deepEqual(await switchGoodMornings(service({failRecord:true})),{switched:0,kept:0,none:0,pending:1},'switched, but not recorded');
  // Tried again: the switch is on already, so it is only recorded.
  assert.deepEqual(await switchGoodMornings(db),{switched:0,kept:1,none:0,pending:0});
  assert.equal(jobs(fake)[0].deliver,'bot-chat');
 } finally { await fake.close(); }
});

test('the worker starts with no Good morning loop: it switches once at its start, and no longer keeps the running Routines', async () => {
 const { readFileSync } = await import('node:fs');
 const { workerLoops } = await import('../scripts/register.mjs');
 const worker=readFileSync('worker/index.mjs','utf8');
 const loops=workerLoops(worker);
 assert.ok(!loops.includes('Good morning'),loops.join(', '));
 assert.ok(!loops.includes('Running Routines'),'#1035: the web server reads them when a screen asks');
 assert.match(worker,/switchGoodMornings\(db\)/);
});

test('more than 1,000 Companies to switch are read a page at a time, so the ones behind a page that cannot switch yet are reached', async () => {
 const fake=await engine();
 try {
  await createRoutine(at(fake),{name:'Good morning',prompt:`${marker}\nWrite the morning summary.`,schedule:'0 9 * * *'});
  // 1,000 Companies whose Engines do not answer, then the one that does.
  const stuck=Array.from({length:1000},(_,n)=>({company_id:`20000000-0000-4000-8000-${String(n).padStart(12,'0')}`,agent_id:lead,profile:leadProfile,name:'Lead',speciality:''}));
  const rows=[...stuck,{company_id:company,agent_id:lead,profile:leadProfile,name:'Lead',speciality:''}];
  const pages=[]; const recorded=[];
  const db={rpc:name=>name==='good_morning_switch_work'?{range:async(from,to)=>{ pages.push([from,to]); return {data:rows.slice(from,to+1),error:null}; }}
   :(()=>{ throw new Error(name); })()};
  db.rpc=new Proxy(db.rpc,{apply:(target,self,[name,args])=>name==='record_good_morning_switch'?(recorded.push(args.c),Promise.resolve({data:true,error:null})):target(name,args)});
  const done=await switchGoodMornings(db);
  assert.deepEqual(pages,[[0,999],[1000,1999]]);
  assert.deepEqual(recorded,[company],'the Company behind the first page is switched');
  assert.equal(done.switched,1);
  assert.equal(done.pending,1000);
 } finally { await fake.close(); }
});
