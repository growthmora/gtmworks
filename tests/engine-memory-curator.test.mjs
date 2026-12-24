import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { chooseMemoryProvider, readMemoryProviderFields, readMemoryStatus, saveMemoryProvider } from '../lib/engine/memory.mjs';
import { pauseCurator, readCurator, runCurator } from '../lib/engine/curator.mjs';
import { readLearningJourney } from '../lib/engine/skills.mjs';
import { validProviderValues } from '../lib/agent-memory-settings.mjs';

// #3707 slice 2: an Agent's long-term memory provider and the curator that tidies its Skills are the Engine's own, read and
// changed on the Agent's own profile alone (docs/engine-probes/memory-learning.md). The fake answers as the pinned Engine
// did: ByteRover is never ready, RetainDB is once its key is set, and a pause takes only what gtmworks sends.
const company='10000000-0000-0000-0000-000000000001';
const profile='ag-3a000000000000000000000000000011';
const other='ag-3a000000000000000000000000000021';
const at=(fake,name=profile)=>({address:fake.address,managementAddress:fake.managementAddress,profile:name,key:'test-only-key'});
async function engine() {
 const fake=await engineServing(company);
 for(const name of [profile,other]) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 return fake;
}

test('the memory status names the provider in use and each one the Engine finds, with its readiness', async () => {
 const fake=await engine();
 try {
 assert.deepEqual(await readMemoryStatus(at(fake)),{state:'found',active:'',providers:[
  {name:'byterover',description:'ByteRover — persistent knowledge tree with tiered retrieval via the brv CLI.',status:'unavailable'},
  {name:'retaindb',description:'RetainDB — cloud memory API with hybrid search and 7 memory types.',status:'needs_config'}]});
 // The install's own profile is never an Agent's, so it is not asked.
 assert.deepEqual(await readMemoryStatus(at(fake,'default')),{state:'failed'});
 } finally { await fake.close(); }
});

test('a provider that is not ready is refused with the Engine\'s words, and a ready one is used on that profile alone', async () => {
 const fake=await engine();
 try {
 assert.deepEqual(await chooseMemoryProvider(at(fake),'retaindb'),{state:'refused'});
 assert.deepEqual(await chooseMemoryProvider(at(fake),'nosuch'),{state:'refused'});
 fake.settings.memoryKeysSet.add('retaindb');
 assert.deepEqual(await chooseMemoryProvider(at(fake),'retaindb'),{state:'chosen',active:'retaindb'});
 assert.equal((await readMemoryStatus(at(fake))).active,'retaindb');
 assert.equal((await readMemoryStatus(at(fake,other))).active,'','the other Agent keeps its built-in notes');
 assert.deepEqual(await chooseMemoryProvider(at(fake),''),{state:'chosen',active:''});
 // A name the Engine would not take is never sent.
 assert.deepEqual(await chooseMemoryProvider(at(fake),'../x'),{state:'failed',unsent:true});
 } finally { await fake.close(); }
});

test('a provider\'s fields show a secret only as set or not, and saving them uses the provider once it is ready', async () => {
 const fake=await engine();
 try {
 const read=await readMemoryProviderFields(at(fake),'retaindb');
 assert.equal(read.state,'found');
 assert.deepEqual(read.state==='found'&&read.fields.map(field=>[field.key,field.kind,field.required,field.value,field.set]),
  [['api_key','secret',true,'',false],['base_url','text',false,'https://api.retaindb.com',false],['project','text',false,'',false]]);
 assert.deepEqual((await readMemoryProviderFields(at(fake),'byterover')).fields?.[1]?.options,['true','false'],'a choice is its value');
 // Saved, then refused while the key is missing: the values stay, the provider is not used.
 assert.deepEqual(await saveMemoryProvider(at(fake),'retaindb',{project:'acme'}),{state:'refused'});
 assert.equal((await readMemoryStatus(at(fake))).active,'');
 fake.settings.memoryKeysSet.add('retaindb');
 assert.deepEqual(await saveMemoryProvider(at(fake),'retaindb',{project:'acme'}),{state:'chosen',active:'retaindb'});
 assert.equal((await readMemoryProviderFields(at(fake),'retaindb')).fields?.[2]?.value,'acme');
 } finally { await fake.close(); }
});

test('a provider\'s values are text, numbers or yes/no under field names, never an object', () => {
 assert.equal(validProviderValues(undefined),true);
 assert.equal(validProviderValues({project:'acme',auto_extract:'false',limit:3,on:true}),true);
 for(const bad of [null,[],'x',{project:{}},{'API-KEY':'x'},{project:'x'.repeat(2001)},Object.fromEntries(Array.from({length:21},(_,at)=>[`k${at}`,'v']))])
  assert.equal(validProviderValues(bad),false,JSON.stringify(bad)?.slice(0,40));
});

test('the curator reads its own profile\'s state, pauses and resumes with a yes or no only, and runs on that profile', async () => {
 const fake=await engine();
 try {
 assert.deepEqual(await readCurator(at(fake)),{state:'found',enabled:true,paused:false,intervalHours:168,lastRunAt:null,minIdleHours:2,staleAfterDays:14,archiveAfterDays:30});
 assert.deepEqual(await pauseCurator(at(fake),true),{state:'paused'});
 assert.equal((await readCurator(at(fake))).paused,true);
 assert.equal((await readCurator(at(fake,other))).paused,false,'each profile keeps its own');
 // The Engine would read any value as yes or no ("yes" pauses it), so nothing but a boolean is sent.
 const before=fake.settings.managementRequests.length;
 assert.deepEqual(await pauseCurator(at(fake),/** @type {any} */('no')),{state:'failed',unsent:true});
 assert.equal(fake.settings.managementRequests.length,before);
 assert.deepEqual(await pauseCurator(at(fake),false),{state:'resumed'});
 assert.deepEqual(await runCurator(at(fake)),{state:'started'});
 const after=await readCurator(at(fake));
 assert.ok(after.state==='found'&&typeof after.lastRunAt==='string','the run left its time');
 assert.ok(fake.settings.managementRequests.some(request=>request.method==='POST'&&request.path===`/api/curator/run?profile=${profile}`),'the run names the profile');
 } finally { await fake.close(); }
});

test('what an Agent learned is its learning graph in time order, newest first, a step with no time last', async () => {
 const fake=await engine();
 try {
 fake.settings.learnedSkills.set(profile,new Set(['weekly-report']));
 fake.settings.workedSkills.set(profile,new Set(['brand-voice']));
 fake.settings.memory.set(profile,{memory:['Drafts go to Mona by 4 PM.'],profile:['Karim prefers short replies.']});
 fake.settings.learnedAt.set(`${profile}:weekly-report`,1797600000);
 fake.settings.learnedAt.set(`${profile}:brand-voice`,1797700000);
 fake.settings.learnedAt.set(`${profile}:memory:memory:0`,1797650000);
 const read=await readLearningJourney(at(fake));
 assert.equal(read.state,'found');
 assert.deepEqual(read.steps.map(step=>[step.kind,step.label,step.at,step.by]),[
  ['skill','brand-voice',1797700000000,'learn'],
  ['note','Drafts go to Mona by 4 PM.',1797650000000,null],
  ['skill','weekly-report',1797600000000,'agent'],
  ['person','Karim prefers short replies.',null,null]]);
 // Every step, however many: a year's Skills and notes are not cut at some number the tab never says.
 fake.settings.learnedSkills.set(profile,new Set(Array.from({length:240},(_,at)=>`skill-${at}`)));
 const year=await readLearningJourney(at(fake));
 assert.equal(year.steps?.length,243);
 // The install's own profile is never an Agent's.
 assert.deepEqual(await readLearningJourney(at(fake,'default')),{state:'failed',steps:null});
 } finally { await fake.close(); }
});
