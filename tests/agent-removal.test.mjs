import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { removeAgentForGood } from '../lib/agent-removal.mjs';

// #1099 (spec #1089): removing an Agent removes it for good. The Engine is asked first to delete the Agent's profile; once
// it answers that the profile is gone, or that it has none, the database removes the Agent's row and its Conversations in
// one call. Any other answer changes nothing and says why.
const company='10000000-0000-0000-0000-000000000001';
const agent='aaaaaaaa-0000-0000-0000-000000000001';
const profile='ag-aaaaaaaa000000000000000000000001';
const made=(fake,...names)=>{ for(const name of names) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:'test-only-key',config:{},credentials:{}}); };

// The Owner's own session: what the database answers for agent_to_remove and remove_agent_for_good, each call recorded with
// how many requests the Engine had been sent by then.
function owner(fake,{asked={data:profile,error:null},removal={data:null,error:null}}={}) {
 const calls=[];
 return {calls,rpc:async(name,args)=>{
  calls.push({name,args,engine:fake?fake.settings.managed.filter(one=>one.method==='DELETE').length:0});
  if(name==='agent_to_remove') return asked;
  if(name==='remove_agent_for_good') return removal;
  return {data:null,error:{message:'unexpected'}};
 }};
}
const names=db=>db.calls.map(call=>call.name);

test('the Engine deletes the profile first, then the row and its Conversations go in one call', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,profile,'ag-bbbbbbbb000000000000000000000002');
  const db=owner(fake);
  assert.deepEqual(await removeAgentForGood(db,{company,agent}),{state:'removed'});
  assert.equal(fake.settings.profiles.has(profile),false,'the profile is gone from the Engine');
  assert.equal(fake.settings.profiles.has('ag-bbbbbbbb000000000000000000000002'),true,'and no other');
  assert.deepEqual(db.calls.map(({name,args,engine})=>({name,args,engine})),[
   {name:'agent_to_remove',args:{c:company,a:agent},engine:0},
   {name:'remove_agent_for_good',args:{c:company,a:agent},engine:1}]);
 } finally { await fake.close(); }
});

test('an Agent whose profile the Engine has already lost is removed', async () => {
 const fake=await engineServing(company);
 try {
  const db=owner(fake);
  assert.deepEqual(await removeAgentForGood(db,{company,agent}),{state:'removed'});
  assert.deepEqual(names(db),['agent_to_remove','remove_agent_for_good']);
 } finally { await fake.close(); }
});

test('with the Engine refusing or failing, nothing is removed and the person is told why', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,profile);
  for(const [status,error,code] of [[403,'agentRemoveEngineRefused',502],[500,'agentRemoveEngineDown',503]]) {
   fake.settings.managedFail=(method,path)=>method==='DELETE'&&path.startsWith('/api/profiles/')?status:null;
   const db=owner(fake);
   assert.deepEqual(await removeAgentForGood(db,{company,agent}),{state:'failed',error,status:code},String(status));
   assert.deepEqual(names(db),['agent_to_remove'],'the row and its Conversations stay');
   assert.equal(fake.settings.profiles.has(profile),true);
  }
 } finally { await fake.close(); }
});

test('with the Engine down, or none, nothing is removed and the person is told why', async () => {
 const fake=await engineServing(company);
 made(fake,profile);
 await fake.close();
 const db=owner(null);
 assert.deepEqual(await removeAgentForGood(db,{company,agent}),{state:'failed',error:'agentRemoveEngineDown',status:503});
 assert.deepEqual(names(db),['agent_to_remove']);
 engineRecord(company,null);
 const none=owner(null);
 assert.deepEqual(await removeAgentForGood(none,{company,agent}),{state:'failed',error:'agentRemoveEngineDown',status:503});
 assert.deepEqual(names(none),['agent_to_remove']);
});

test('the database\'s refusals come before the Engine is asked anything', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,profile);
  for(const [message,code,status] of [['hermesMainAgent','P0001',409],['hermesAgentNotFound','P0002',404],['hermesNotAllowed','42501',403],['boom','XX000',400]]) {
   const db=owner(fake,{asked:{data:null,error:{message,code}}});
   assert.deepEqual(await removeAgentForGood(db,{company,agent}),{state:'failed',error:message==='boom'?'hermesAgentFailed':message,status},message);
   assert.deepEqual(names(db),['agent_to_remove']);
  }
  assert.equal(fake.settings.managed.some(one=>one.method==='DELETE'),false,'the Engine was never asked');
  assert.equal(fake.settings.profiles.has(profile),true);
 } finally { await fake.close(); }
});

test('an Agent that keeps no profile of its own deletes nothing in the Engine', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,profile);
  const db=owner(fake,{asked:{data:null,error:null}});
  assert.deepEqual(await removeAgentForGood(db,{company,agent}),{state:'removed'});
  assert.deepEqual(names(db),['agent_to_remove','remove_agent_for_good']);
  assert.equal(fake.settings.managed.some(one=>one.method==='DELETE'),false);
 } finally { await fake.close(); }
});

test('a removal the database then refuses says so; asked again, it finishes', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,profile);
  const failing=owner(fake,{removal:{data:null,error:{message:'down',code:'XX000'}}});
  assert.deepEqual(await removeAgentForGood(failing,{company,agent}),{state:'failed',error:'hermesAgentFailed',status:400});
  const again=owner(fake);
  assert.deepEqual(await removeAgentForGood(again,{company,agent}),{state:'removed'},'the Engine now answers it has no such profile');
 } finally { await fake.close(); }
});
