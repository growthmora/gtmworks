import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { agentProfiles, awaited, engineServing } from './engine-records.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { enter } from '../lib/holding.mjs';
import { openTurnsOf, teamRunsOf, teamWaitsOf } from '../lib/open-turns.mjs';
import { followTeamRun, following, giveTeamRuns, mentionWith, takeKeptRuns, takeTeamRuns, tellWith } from '../lib/team-chat-told.mjs';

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
 agentProfiles.set(agent,profile);
 fake=await engineServing(company);
 fake.settings.profiles.set(profile,{soul:'',provider:'custom',model:'fake-model',key:fake.settings.key,config:{},credentials:{}});
 engine=/** @type {any} */((await companyEngine(company))?.on(profile));
 session=(await engine.botChat.open({name:'Lead'})).session;
});
// A process that holds nothing reads nothing more, so this one ends.
after(()=>{ enter('page'); return fake.close(); });
beforeEach(()=>{ enter('holder'); heard.length=0; awaited.rows=[]; awaited.away=0; takeTeamRuns(undefined); fake.settings.waitingGone=false; tellWith(async what=>{ heard.push(what); return 1; }); });
async function until(/** @type {()=>any} */ check,/** @type {string} */ what) { for(const ends=Date.now()+5000;;) { const got=await check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); } }
const looks=()=>new Promise(resolve=>setTimeout(resolve,120));
const send=async(/** @type {string} */ words,/** @type {string} */ person,more={})=>{ const run=await engine.botChat.send({session,input:`Message from someone: ${randomUUID()} ${words}`,idempotencyKey:`team-chat:${randomUUID()}`}); assert.equal(typeof run,'string'); await followTeamRun({run,company,agent,profile,person,...more}); return run; };
const said=()=>heard.map(({person,what})=>`${person===sara?'sara':person===omar?'omar':person} ${what}`);
/** gtmworks stopped and started: all this process held is gone, and it reads the rows. */
const restarts=()=>takeTeamRuns(undefined);
const runOf=(/** @type {string} */ id)=>fake.settings.runs.find((/** @type {any} */ run)=>run.id===id);

test('a message answered is told once, to the Member who sent it, and nothing of what was said goes with it',async()=>{
 const run=await send('hello',sara);
 await until(()=>heard.length,'the answer');
 // The same send again, by a page that lost its answer.
 followTeamRun({run,company,agent,profile,person:sara});
 await looks();
 assert.deepEqual(heard,[{company,agent,person:sara,what:'answered'}]);
 assert.deepEqual([awaited.rows,giveTeamRuns().runs.size],[[],0],'nothing is kept once nothing is awaited');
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

test('an Agent whose Team chat asks is said to wait, with no page on the chat, until a read says it is answered',async()=>{
 const {questions}=fake.settings;
 fake.settings.questions=(/** @type {string} */ text)=>text.includes('ask me')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 const {status}=fake.settings;
 const waits=()=>teamWaitsOf(company);
 let run='';
 try {
  run=await send('ask me',sara);
  await until(()=>waits().length,'the wait');
  assert.deepEqual(waits(),[agent]);
  assert.deepEqual(teamWaitsOf(randomUUID()),[],'no other Company is told');
  assert.deepEqual(openTurnsOf(company),[],'a wait is no Turn: nothing that stops or counts Turns sees one');
  // The Engine does not say what waits for a moment: what it said stands.
  fake.settings.waitingGone=true; await looks();
  assert.equal(waits().length,1);
  fake.settings.waitingGone=false;
  // Nor does a Run that cannot be read: nobody has answered it.
  fake.settings.status=503; await looks();
  assert.equal(waits().length,1,'a Run that could not be read keeps its wait');
  fake.settings.status=status;
  Object.assign(runOf(run).asked[0],{settled:'answered',answer:'Team'});
  await until(()=>!waits().length,'the wait gone');
  await until(()=>heard.length===2,'the answer');
 } finally {
  Object.assign(fake.settings,{questions,status,waitingGone:false});
  // A check that failed leaves no Turn asking in the chat the next tests send to.
  if(run) runOf(run).cancelled=true;
 }
});

test('an Agent whose Team chat runs a message sent from here is said to work, with no page on the chat, until a read says it ended',async()=>{
 const {approvals}=fake.settings;
 fake.settings.questions=(/** @type {string} */ text)=>text.includes('ask me')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 const works=()=>teamRunsOf(company);
 const {status,questions}=fake.settings;
 let run='';
 try {
  run=await send('ask me',sara);
  await until(()=>works().length,'the work');
  assert.deepEqual(works(),[agent]);
  assert.deepEqual(teamRunsOf(randomUUID()),[],'no other Company is told');
  assert.deepEqual(openTurnsOf(company),[],'it is no Turn held open here: nothing that counts Turns sees one');
  // A Run that cannot be read says nothing: what was said stands.
  fake.settings.status=503; await looks();
  assert.equal(works().length,1);
  fake.settings.status=status;
  Object.assign(runOf(run).asked[0],{settled:'answered',answer:'Team'});
  await until(()=>!works().length,'the work gone');
  await until(()=>heard.length===2,'the answer');
 } finally {
  Object.assign(fake.settings,{questions:()=>[],approvals,status});
  if(run) runOf(run).cancelled=true;
 }
});

test('a Turn stopped, or one the Engine forgot as it started again, is told to nobody; one that failed says so',async()=>{
 const {failure,ending}=fake.settings;
 const stopped=await send('hello',sara); runOf(stopped).cancelled=true;
 await followTeamRun({run:'run_of_before',company,agent,profile,person:sara});
 await until(()=>awaited.rows.length===0,'both to be let go');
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

test('a message on its way as gtmworks stops is told once, to its writer, by the one that starts, and a question told before never again (#5132)',async()=>{
 const {questions}=fake.settings;
 fake.settings.questions=(/** @type {string} */ text)=>text.includes('ask me')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 try {
  const run=await send('ask me',sara); await send('behind',omar);
  assert.ok(!/ask me|behind/.test(JSON.stringify(awaited.rows)),'no word of the chat is kept');
  await until(()=>heard.length,'the question');
  restarts();
  await looks();
  assert.deepEqual(said(),['sara waits']);
  Object.assign(runOf(run).asked[0],{settled:'answered',answer:'Team'});
  await until(()=>heard.length===3,'both answers');
  restarts(); await looks();
  assert.deepEqual(said(),['sara waits','sara answered','omar answered']);
  assert.deepEqual(awaited.rows,[]);
 } finally { fake.settings.questions=questions; }
});

test('the Members a message mentions are told after a start too, when its answer was told before (#5132)',async()=>{
 const asked=/** @type {any[]} */([]); let there=false;
 mentionWith(async(_engine,sent)=>{ asked.push(sent); return there; });
 await send('hello',sara,{mentions:[omar]});
 await until(()=>awaited.rows[0]?.told_at&&asked.length,'the answer to be told');
 restarts(); const before=asked.length; there=true;
 await until(()=>awaited.rows.length===0,'the mention');
 const {delivery,...sent}=asked.at(-1);
 assert.deepEqual(sent,{company,agent,person:sara,mentions:[omar]}); assert.equal(typeof delivery,'string');
 assert.ok(asked.length>before); assert.deepEqual(said(),['sara answered'],'its writer once');
});

test('a row that cannot be written stops no send: its Run is told from memory, or by the process that takes over (#5132)',async()=>{
 const {error}=console; console.error=()=>{};
 const {questions}=fake.settings;
 fake.settings.questions=(/** @type {string} */ text)=>text.includes('ask me')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 try {
  awaited.away=Infinity;
  const run=await send('ask me',sara);
  await until(()=>heard.length,'the question');
  enter('lent'); const given=structuredClone(giveTeamRuns()); assert.equal(given.runs.size,1);
  enter('follower'); takeTeamRuns(given); awaited.away=0; enter('holder');
  await until(()=>awaited.rows.length===1,'its row, written as soon as it can be');
  Object.assign(runOf(run).asked[0],{settled:'answered',answer:'Team'});
  await until(()=>heard.length===2,'the answer');
  await looks();
  assert.deepEqual(said(),['sara waits','sara answered']); assert.deepEqual(awaited.rows,[]);
 } finally { console.error=error; fake.settings.questions=questions; }
});

test('a Run another process told is told by nobody else, one a day old is let go, and rows that cannot be read are read again (#5132)',async()=>{
 const {error}=console; console.error=()=>{};
 try {
  enter('lent'); await send('hello',sara); awaited.rows=[];
  enter('holder'); await looks();
  assert.deepEqual(said(),[],'its row was gone: it was told');
  enter('lent'); await send('hello',omar); await send('long ago',sara);
  awaited.rows[1].since=new Date(Date.now()-following.most-1000).toISOString();
  awaited.away=2; takeKeptRuns(); enter('holder');
  await until(()=>heard.length&&awaited.rows.length===0,'the answer'); await looks();
  assert.deepEqual(said(),['omar answered']);
 } finally { console.error=error; }
});

test('a release from before the rows is given every Run, and what it told as it held is told by nobody after it (#5132)',async()=>{
 enter('lent'); const first=await send('hello',sara), second=await send('hello',omar);
 const given=structuredClone(giveTeamRuns());
 assert.deepEqual([...given.runs.values()].map(one=>[one.run,one.company,one.agent,one.profile,one.person]),[[first,company,agent,profile,sara],[second,company,agent,profile,omar]]);
 // It told the first, and gives back what it follows, as it knows it. Both rows are there still.
 const {kept:_kept,keeping:_keeping,...older}=/** @type {any} */(given.runs.get(second));
 assert.equal(awaited.rows.length,2);
 takeTeamRuns({runs:new Map([[second,older]]),over:new Set([first])}); enter('holder');
 await until(()=>heard.length&&!awaited.rows.length,'the other to be told'); await looks();
 assert.deepEqual(said(),['omar answered']);
});
