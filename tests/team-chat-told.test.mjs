import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { engineServing } from './engine-records.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { enter } from '../lib/holding.mjs';
import { followTeamRun, following, giveTeamRuns, takeTeamRuns, tellWith } from '../lib/team-chat-told.mjs';

// #5081: in a Team chat only the Member whose message it is is told, once, when it is answered, could not finish or waits. On the
// Hermes wire fake; what is sent and to which browsers is proved by tests/agent-answer-push.test.mjs, and how the pinned Engine
// says which message waits by docs/engine-probes/waiting-prompts.md.
const company='10000000-0000-4000-8000-000000005081', agent=randomUUID(), sara=randomUUID(), omar=randomUUID(), profile='ag-told';
/** @type {Awaited<ReturnType<typeof engineServing>>} */
let fake; let session='';
/** @type {any} */
let engine;
const heard=/** @type {any[]} */([]);
following.every=10;
before(async()=>{
 fake=await engineServing(company);
 fake.settings.profiles.set(profile,{soul:'',provider:'custom',model:'fake-model',key:fake.settings.key,config:{},credentials:{}});
 engine=/** @type {any} */((await companyEngine(company))?.on(profile));
 session=(await engine.botChat.open({name:'Lead'})).session;
});
after(()=>fake.close());
beforeEach(()=>{ enter('holder'); heard.length=0; takeTeamRuns(undefined); fake.settings.waitingGone=false; tellWith(async what=>{ heard.push(what); return 1; }); });
async function until(/** @type {()=>any} */ check,/** @type {string} */ what) { for(const ends=Date.now()+5000;;) { const got=await check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); } }
const looks=()=>new Promise(resolve=>setTimeout(resolve,120));
const send=async(/** @type {string} */ words,/** @type {string} */ person,more={})=>{ const run=await engine.botChat.send({session,input:`Message from someone: ${randomUUID()} ${words}`,idempotencyKey:`team-chat:${randomUUID()}`}); assert.equal(typeof run,'string'); followTeamRun({run,company,agent,profile,person,...more}); return run; };
const said=()=>heard.map(({person,what})=>`${person===sara?'sara':person===omar?'omar':person} ${what}`);
const runOf=(/** @type {string} */ id)=>fake.settings.runs.find((/** @type {any} */ run)=>run.id===id);

test('a message answered is told once, to the Member who sent it, and nothing of what was said goes with it',async()=>{
 const run=await send('hello',sara);
 await until(()=>heard.length,'the answer');
 // The same send again, by a page that lost its answer.
 followTeamRun({run,company,agent,profile,person:sara});
 await looks();
 assert.deepEqual(heard,[{company,agent,person:sara,what:'answered'}]);
 assert.equal(giveTeamRuns().runs.size,0,'nothing is read once nothing is awaited');
});

test('a question or a Permission request is told once to the Member whose message waits, not to the one whose message is behind it',async()=>{
 const {questions,approvals}=fake.settings;
 fake.settings.questions=(/** @type {string} */ text)=>text.includes('ask me')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 fake.settings.approvals=(/** @type {string} */ text)=>text.includes('ask me')?[{command:'publish',description:'Publish'}]:[];
 try {
  const first=await send('ask me',sara); await send('behind',omar);
  await until(()=>heard.length,'the question');
  await looks();
  assert.deepEqual(said(),['sara waits']);
  Object.assign(runOf(first).asked[0],{settled:'answered',answer:'Team'});
  await until(()=>heard.length===2,'the Permission request');
  Object.assign(runOf(first).approvals[0],{settled:'answered',choice:'once'});
  await until(()=>heard.length===4,'both answers');
  await looks();
  assert.deepEqual(said(),['sara waits','sara waits','sara answered','omar answered']);
  assert.ok(!/plan|publish/i.test(JSON.stringify(heard)));
 } finally { Object.assign(fake.settings,{questions,approvals}); }
});

test('a Turn stopped, or one the Engine forgot as it started again, is told to nobody; one that failed says so',async()=>{
 const {failure,ending}=fake.settings;
 const stopped=await send('hello',sara); runOf(stopped).cancelled=true;
 followTeamRun({run:'run_of_before',company,agent,profile,person:sara});
 await until(()=>giveTeamRuns().runs.size===0,'both to be let go');
 assert.deepEqual(said(),[]);
 try {
  fake.settings.ending='failed'; fake.settings.failure='HTTP 500: the provider failed';
  await send('hello',sara);
  await until(()=>heard.length,'the failure');
  assert.deepEqual(said(),['sara failed']);
 } finally { Object.assign(fake.settings,{failure,ending}); }
});

test('an Engine that does not answer, or has a plugin from before, delays or drops only what it cannot say',async()=>{
 const {questions,status}=fake.settings;
 fake.settings.questions=(/** @type {string} */ text)=>text.includes('ask me')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 fake.settings.waitingGone=true;
 try {
  const run=await send('ask me',sara);
  await looks();
  assert.deepEqual(said(),[]);
  fake.settings.status=503; Object.assign(runOf(run).asked[0],{settled:'answered',answer:'Team'});
  await looks();
  assert.deepEqual(said(),[]);
  fake.settings.status=status;
  await until(()=>heard.length,'the answer');
  assert.deepEqual(said(),['sara answered']);
 } finally { Object.assign(fake.settings,{questions,status}); }
});

test('a process that gave its Turns tells nothing more, and the one that took tells once, a question told before never again',async()=>{
 const {questions}=fake.settings;
 fake.settings.questions=(/** @type {string} */ text)=>text.includes('ask me')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 try {
  const run=await send('ask me',sara);
  await until(()=>heard.length,'the question');
  enter('lent'); const given=structuredClone(giveTeamRuns());
  Object.assign(runOf(run).asked[0],{settled:'answered',answer:'Team'});
  await looks();
  assert.deepEqual(said(),['sara waits'],'nobody tells while who holds is settled');
  enter('follower');
  await until(()=>giveTeamRuns().runs.size===0,'the one that gave to follow no more');
  takeTeamRuns(given); enter('holder');
  await until(()=>heard.length===2,'the answer');
  followTeamRun({run,company,agent,profile,person:sara});
  await looks();
  assert.deepEqual(said(),['sara waits','sara answered']);
 } finally { fake.settings.questions=questions; }
});
