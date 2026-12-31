import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { engineServing, modelAccess } from './engine-records.mjs';
import { chatOf } from '../lib/engine/turns/chats.mjs';
import { choose } from '../lib/engine/turns/choice.mjs';
import { listed } from '../lib/engine/turns/model.mjs';
import { retryOffer } from '../lib/engine/turns/retry.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { offerOf } from '../lib/conversation-start.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { serverAccessReader } from '../lib/provider-models.mjs';
import { openTurns, rerunTurn, scheduledRetry, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { noProviderError } from './fake-hermes.mjs';
import { fake, connection, until, onTheFakeEngine, KEY, PROFILE } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs) on the Hermes wire fake (#2103): a Turn's session keeps the model it was made
// with, so a provider that stopped serving it refuses every Turn. Before a Turn is sent, the session's model is checked
// against the models the switched-on providers offer; when none serves it and the Agent's current model is one of them,
// the Engine's own config.set moves the session there first. A session whose model is still served is never moved, and a
// send while no provider serves the session's or the Agent's model is refused at once with a reason, not left thinking.

onTheFakeEngine();
beforeEach(()=>{ fake.settings.chat.modelSets=[]; });

const endOf=async(conversation,turn)=>until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),`the end of ${turn}`);
const liveOf=stored=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===stored);

test('a Conversation on a model no switched-on provider serves is moved to the Agent\'s current model before Try again',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile};
 const models=fake.settings.subscriptionModels['openai-codex'];
 const failWith=fake.settings.chat.failWith;
 try {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  // Its first Turn fails for want of a provider, as the issue's did, and keeps the person's row.
  fake.settings.chat.failWith=()=>({code:'auth',error:noProviderError,text:'⚠️ This message wasn’t processed.'});
  const first=await sendTurn({conversation,text:'Plan the launch week'});
  assert.ok(first.row>0,'the failed Turn names the person\'s row');
  assert.deepEqual((await endOf(conversation,first.turn)).cause,'noModel');
  fake.settings.chat.failWith=null;
  // The Administrator connects a provider and makes fake-model-b the Agent's model; the session still holds fake-model.
  fake.settings.subscriptionModels['openai-codex']=['fake-model-b'];
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  const again=await rerunTurn({conversation,row:first.row,text:'Plan the launch week'});
  assert.equal(again.state,'started');
  const end=await endOf(conversation,again.turn);
  assert.deepEqual([end.outcome,end.cause],['done',undefined]);
  // The Engine's own config.set moved the same session, and the Turn ran on its new model.
  assert.deepEqual(fake.settings.chat.modelSets.map(set=>[set.live,set.model,set.confirmed]),[[liveOf(session).live,'fake-model-b',true]]);
  assert.equal(liveOf(session).model,'fake-model-b');
  assert.equal(fake.settings.sessions.get(session).messages.filter(row=>row.role==='user').length,1,'the same session holds the retried message once');
 } finally {
  fake.settings.chat.failWith=failWith;
  fake.settings.subscriptionModels['openai-codex']=models;
  Object.assign(profile,kept);
 }
});

test('a session whose model is still served is sent as before, with no config.set, even one moved to another served model',async()=>{
 const models=fake.settings.subscriptionModels['openai-codex'];
 try {
  fake.settings.subscriptionModels['openai-codex']=['fake-model','fake-model-b'];
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  // As a person's `/model` leaves it: another model the provider offers.
  liveOf(session).model='fake-model-b';
  const sent=await sendTurn({conversation,text:'REPLY still served'});
  assert.equal(sent.state,'started');
  assert.equal((await endOf(conversation,sent.turn)).outcome,'done');
  assert.deepEqual(fake.settings.chat.modelSets,[]);
  assert.equal(liveOf(session).model,'fake-model-b');
 } finally { fake.settings.subscriptionModels['openai-codex']=models; }
});

test('a message queued behind a Turn on the unserved model is switched before its own Turn begins',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile};
 const models=fake.settings.subscriptionModels['openai-codex'];
 try {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
  await until(()=>liveOf(session)?.running,'the first Turn to run');
  // The Administrator's change lands while the first Turn runs: its session keeps fake-model, and the queued message's
  // own Turn is the one the switch waits for (the Engine's pending switch).
  fake.settings.subscriptionModels['openai-codex']=['fake-model-b'];
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  const queued=await sendTurn({conversation,text:'REPLY queued after'});
  assert.equal(queued.state,'queued');
  assert.deepEqual(fake.settings.chat.modelSets.map(set=>[set.model,set.deferred]),[['fake-model-b',true]]);
  assert.equal(liveOf(session).model,'fake-model','the running Turn keeps its model');
  fake.settings.chat.release(liveOf(session).live);
  assert.equal((await endOf(conversation,first.turn)).outcome,'done');
  assert.equal((await endOf(conversation,queued.turn)).outcome,'done');
  assert.equal(liveOf(session).model,'fake-model-b');
 } finally {
  fake.settings.subscriptionModels['openai-codex']=models;
  Object.assign(profile,kept);
 }
});

test('only the switched-on providers\' list counts: a model a switched-off provider still lists is not kept',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile};
 const models=fake.settings.subscriptionModels['openai-codex'];
 try {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  // As lib/provider-models.mjs reads the Company's access: A is switched off, B serves fake-model-b.
  const sent=await sendTurn({conversation,text:'REPLY after the switch',offer:{off:async()=>false,offered:async()=>[{provider:'openai-codex',model:'fake-model-b'}]}});
  assert.equal(sent.state,'started');
  assert.equal((await endOf(conversation,sent.turn)).outcome,'done');
  assert.deepEqual(fake.settings.chat.modelSets.map(set=>set.model),['fake-model-b']);
  assert.equal(liveOf(session).model,'fake-model-b');
 } finally {
  fake.settings.subscriptionModels['openai-codex']=models;
  Object.assign(profile,kept);
 }
});

test('a session the Engine moved to the Fallback model is allowed while that model is still offered',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile};
 const models=fake.settings.subscriptionModels['openai-codex'];
 try {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  // The Engine answers the first Turn on the Fallback model B, and its settled session.info names B (#642, #2103).
  fake.settings.chat.fallbackFor=()=>({provider:'openai-codex',model:'fake-model-b'});
  const first=await sendTurn({conversation,text:'REPLY answered on the fallback'});
  assert.equal((await endOf(conversation,first.turn)).outcome,'done');
  await until(()=>turnEvents(conversation,0).find(event=>event.kind==='served'&&event.turn===first.turn),'the served model');
  fake.settings.chat.fallbackFor=null;
  // A is gone; the Agent still names A, but the session is on B, which is offered.
  fake.settings.subscriptionModels['openai-codex']=['fake-model-b'];
  const next=await sendTurn({conversation,text:'REPLY after the fallback'});
  assert.equal(next.state,'started');
  assert.equal((await endOf(conversation,next.turn)).outcome,'done');
  assert.deepEqual(fake.settings.chat.modelSets,[],'the session is not moved from a model that is offered');
  assert.equal(liveOf(session).model,'fake-model');
 } finally {
  fake.settings.chat.fallbackFor=null;
  fake.settings.subscriptionModels['openai-codex']=models;
  Object.assign(profile,kept);
 }
});

test('a send refused for no model keeps a scheduled rate-limit retry waiting at its reset',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile};
 const credentials=fake.settings.defaultCredentials; const models=fake.settings.subscriptionModels;
 try {
  const conversation=randomUUID();
  await openTurns(connection,{conversation,session:null});
  const limited=await sendTurn({conversation,text:'LIMIT 60\nREPLY later'});
  const end=await endOf(conversation,limited.turn);
  assert.equal(end.cause,'rateLimit');
  assert.ok(scheduledRetry(conversation),'the retry waits at its reset');
  // No switched-on provider serves the Agent's different model: the send is refused, and the retry it held is still
  // waiting at its reset.
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  fake.settings.defaultCredentials={}; fake.settings.subscriptionModels={};
  assert.deepEqual(await sendTurn({conversation,text:'Plan the launch week'}),{state:'modelGone',cause:'noModel'});
  assert.ok(scheduledRetry(conversation),'the refused send did not lose the retry');
 } finally {
  fake.settings.defaultCredentials=credentials; fake.settings.subscriptionModels=models;
  Object.assign(profile,kept);
 }
});

test('a session already on the Agent\'s current model is sent even when no Provider catalog lists it',async()=>{
 const credentials=fake.settings.defaultCredentials; const models=fake.settings.subscriptionModels;
 try {
  // The install proof's fake model: the profile's own custom endpoint, not a Company Provider.
  fake.settings.defaultCredentials={}; fake.settings.subscriptionModels={};
  const conversation=randomUUID();
  await openTurns(connection,{conversation,session:null});
  const sent=await sendTurn({conversation,text:'REPLY custom endpoint'});
  assert.equal(sent.state,'started');
  assert.equal((await endOf(conversation,sent.turn)).outcome,'done');
  assert.deepEqual(fake.settings.chat.modelSets,[],'nothing was moved');
 } finally { fake.settings.defaultCredentials=credentials; fake.settings.subscriptionModels=models; }
});

test('what the Providers offer is read only for a session that is not on its Agent\'s model, or whose Provider is switched off, never as a rate limit\'s retry is scheduled',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile};
 try {
  const conversation=randomUUID();
  await openTurns(connection,{conversation,session:null});
  let asked=0; let switches=0; const offer={off:async()=>{ switches++; return false; },offered:async()=>{ asked++; return [{provider:'openai-codex',model:'fake-model-b'}]; }};
  const lists=()=>fake.settings.managed.filter(call=>String(call.path).startsWith('/api/model/options')).length;
  const before=lists();
  const first=await sendTurn({conversation,text:'REPLY on the Agent\'s model',offer});
  assert.equal((await endOf(conversation,first.turn)).outcome,'done');
  assert.deepEqual([switches,asked,lists()-before],[1,0,0],'the switch is asked once (#5014), and neither the offer nor a model list is read');
  // A limit's retry asks at its reset, by the server's own read (#4988): nothing is read of this send's for it.
  const limited=await sendTurn({conversation,text:'LIMIT 60\nREPLY later',offer});
  assert.equal((await endOf(conversation,limited.turn)).cause,'rateLimit');
  assert.equal(asked,0,'not read as the retry is scheduled');
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  const moved=await sendTurn({conversation,text:'REPLY after the change',offer});
  assert.equal(moved.state,'started');
  assert.equal(asked,1,'read for a session its Agent\'s model has left behind');
 } finally { Object.assign(profile,kept); }
});

// #5633: a pick makes a session off its Agent's model ordinary, so its messages do not each wait for every Provider's list.
test('a session on another served model reads the list once for its messages, and again after its time, a pick or a failed Turn; a Provider switched off meanwhile still moves it first',async()=>{
 const at=await onPaid({lists:namesake}); const kept=listed.for;
 try {
  at.change({off:false});
  let lists=0; const counted=async()=>{ const offer=await offerNow(); return {off:offer.off,offered:()=>{ lists++; return offer.offered(); }}; };
  const engineLists=()=>at.engine.settings.managed.filter(call=>String(call.path).startsWith('/api/model/options')).length;
  const says=async text=>{ const {turn}=await sendTurn({conversation:at.conversation,text,offer:await counted()}); return (await endOf(at.conversation,turn)).outcome; };
  const connection={address:at.engine.address,managementAddress:at.engine.managementAddress,key:KEY,profile:companyProfile(company)};
  const picks=async()=>assert.equal((await choose(connection,{conversation:at.conversation,session:chatOf(at.conversation).stored,key:'model',value:`${paid.provider}/${paid.model}`,offered:rows=>rows})).state,'saved');
  await picks();
  assert.equal(await says('REPLY one'),'done');
  const read=engineLists();
  assert.deepEqual([await says('REPLY two'),await says('REPLY three'),lists,engineLists()-read],['done','done',1,0]);
  // Past its time.
  listed.for=0; await says('REPLY four'); assert.equal(lists,2);
  listed.for=kept; await says('REPLY five'); assert.equal(lists,2);
  // A Turn that failed on its model.
  const failWith=at.engine.settings.chat.failWith;
  at.engine.settings.chat.failWith=()=>({code:'auth',error:noProviderError,text:'⚠️ This message wasn’t processed.'});
  assert.equal(await says('REPLY six'),'failed');
  at.engine.settings.chat.failWith=failWith;
  await says('REPLY seven'); assert.equal(lists,3);
  // A pick.
  await picks();
  await says('REPLY eight'); assert.equal(lists,4);
  assert.deepEqual(at.engine.settings.chat.modelSets.map(set=>set.model),[paid.model,paid.model],'nothing but the picks moved it');
  at.change();
  assert.equal(await says('REPLY nine'),'done');
  assert.deepEqual([at.engine.settings.chat.modelSets.at(-1).model,at.live().model],[other.model,other.model],'moved before the next message');
 } finally { listed.for=kept; await at.engine.close(); }
});

// #4544: nobody is there at the reset to press again, so the Engine's own list, which names a switched-off provider too, does not do.
test('a limit\'s retry off its Agent\'s model goes at the reset when its Provider is still switched on, and waits for a press when that cannot be read',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile}; const models=fake.settings.subscriptionModels['openai-codex'];
 // Sent on the Agent's own model, which an Administrator changes while the retry waits.
 const retried=async(answer,off)=>{
  Object.assign(profile,kept); retryOffer.off=async()=>off;
  const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null});
  const limited=await endOf(conversation,(await sendTurn({conversation,text:`LIMIT 2\nREPLY ${answer}`})).turn);
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  const end=await endOf(conversation,limited.retry.turn);
  return [end.outcome,end.cause,fake.settings.sessions.get(session).messages.some(row=>row.role==='assistant'&&row.content===answer)];
 };
 try {
  fake.settings.subscriptionModels['openai-codex']=['fake-model','fake-model-b'];
  assert.deepEqual(await retried('its Provider is on',false),['done',undefined,true]);
  assert.deepEqual(await retried('its switch is not read',null),['failed','rateLimit',false]);
 } finally { fake.settings.subscriptionModels['openai-codex']=models; Object.assign(profile,kept); }
});

test('a send while no switched-on provider serves the Agent\'s different model is refused at once with a reason',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile};
 const credentials=fake.settings.defaultCredentials; const models=fake.settings.subscriptionModels;
 try {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  // The session keeps fake-model, the Agent's model is fake-model-b, and no Provider serves either.
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  fake.settings.defaultCredentials={}; fake.settings.subscriptionModels={};
  const before=fake.settings.chat.submitted.length;
  const sent=await sendTurn({conversation,text:'Plan the launch week'});
  assert.deepEqual(sent,{state:'modelGone',cause:'noModel'});
  assert.equal(fake.settings.chat.submitted.length,before,'no prompt.submit reached the Engine');
  assert.deepEqual(fake.settings.chat.modelSets,[],'nothing was moved');
  assert.ok(liveOf(session),'the session is still the Conversation\'s');
 } finally {
  fake.settings.defaultCredentials=credentials; fake.settings.subscriptionModels=models;
  Object.assign(profile,kept);
 }
});

// #4988: what the Providers offer is read at the limit's reset, not at the limit, by the server itself with no Member's session.
// The Company holds an OpenRouter key, a Claude subscription and an Anthropic key; its Agent is on OpenRouter as the limit comes.
const company='10000000-0000-0000-0000-000000004988';
const paid={provider:'openrouter',model:'openai/gpt-5.5'}, other={provider:'anthropic',model:'claude-opus-4-6'};
const asked={...retryOffer};
async function onPaid({moved=other,start=paid,lists=[moved.model]}={}) {
 // As the server asks it, of a database that answers company_model_access (tests/engine-records.mjs).
 Object.assign(retryOffer,asked);
 const engine=await engineServing(company); const space=`cs-${company.replaceAll('-','')}`, main=companyProfile(company);
 for(const name of [space,main]) engine.settings.profiles.set(name,{soul:'',...paid,key:KEY,config:{},credentials:{},
  env:{ANTHROPIC_API_KEY:'sk-ant-test-0123456789abcdef',OPENROUTER_API_KEY:'sk-or-v1-test-0123456789abcdef'}});
 engine.settings.defaultCredentials.anthropic='test-only-claude-oauth';
 engine.settings.defaultPool.anthropic=[{id:'c1aude',label:'',auth_type:'oauth',source:'manual:hermes_pkce',priority:0,access_token:'test-only-claude'}];
 engine.settings.subscriptionModels.anthropic=lists;
 modelAccess.set(company,{profile:main,profiles:[main],space,order:[]});
 Object.assign(engine.settings.profiles.get(main),start);
 const conversation=randomUUID();
 const {session}=await openTurns({address:engine.address,managementAddress:engine.managementAddress,key:KEY,profile:main},{conversation,session:null,of:{company,agent:randomUUID()}});
 return {engine,conversation,
  // An Administrator gives the Agent another model, and switches the OpenRouter key off.
  change:({off=true}={})=>{ Object.assign(engine.settings.profiles.get(main),moved); if(off) modelAccess.get(company).order=[{provider:'openrouter',account:'key',place:null,enabled:false}]; },
  live:()=>[...engine.settings.chat.live.values()].find(chat=>chat.stored===session),
  answered:answer=>engine.settings.sessions.get(session).messages.some(each=>each.role==='assistant'&&each.content===answer)};
}
async function limitedOnPaid(answer,moved=other,start=paid) {
 const at=await onPaid({moved,start});
 // What this send's sign-in reads of the Providers, with every one switched on.
 const sent=await sendTurn({conversation:at.conversation,text:`LIMIT 1\nREPLY ${answer}`,offer:{off:async()=>false,offered:async()=>[paid,other]}});
 const {retry,resetsAt,row}=await endOf(at.conversation,sent.turn);
 assert.ok(retry,'the retry is scheduled');
 return {...at,retry,resetsAt,row,answered:()=>at.answered(answer)};
}

test('a Provider switched off while a limit\'s retry waits is not paid for it: the session is moved to the Agent\'s model at the reset',async()=>{
 const at=await limitedOnPaid('on the other Provider');
 try {
  at.change();
  assert.equal((await endOf(at.conversation,at.retry.turn)).outcome,'done');
  assert.deepEqual(at.engine.settings.chat.modelSets.map(set=>set.model),[other.model],'moved before the message went');
  assert.deepEqual([at.live().model,at.answered()],[other.model,true]);
 } finally { await at.engine.close(); }
});

test('a Provider switched off with the Agent left on it is not paid for a retry; with the Agent\'s own still on, the Engine is asked for no list',async()=>{
 const off=await limitedOnPaid('never, its own is off',paid);
 try {
  off.change();
  const end=await endOf(off.conversation,off.retry.turn);
  assert.deepEqual([end.outcome,end.cause,off.answered()],['failed','model',false]);
 } finally { await off.engine.close(); }
 const on=await limitedOnPaid('its own is on');
 try {
  modelAccess.get(company).order=[{provider:'anthropic',account:'key',place:null,enabled:false}];
  const lists=()=>on.engine.settings.managed.filter(call=>String(call.path).startsWith('/api/model/options')).length; const before=lists();
  assert.equal((await endOf(on.conversation,on.retry.turn)).outcome,'done');
  assert.deepEqual([on.answered(),lists()-before],[true,0]);
 } finally { await on.engine.close(); }
});

test('another Provider\'s model of the same name does not stand in for the one switched off: the session is moved to that Provider',async()=>{
 const at=await limitedOnPaid('on the one of the same name',{provider:'anthropic',model:paid.model});
 try {
  at.change();
  assert.equal((await endOf(at.conversation,at.retry.turn)).outcome,'done');
  assert.deepEqual(at.engine.settings.chat.modelSets.map(set=>set.value),[`${paid.model} --provider anthropic --session`]);
  assert.equal(at.answered(),true);
 } finally { await at.engine.close(); }
});

test('a retry whose Provider is still switched on goes on it, though the Agent\'s model moved',async()=>{
 const at=await limitedOnPaid('still on it');
 try {
  at.change({off:false});
  assert.equal((await endOf(at.conversation,at.retry.turn)).outcome,'done');
  assert.deepEqual([at.engine.settings.chat.modelSets,at.live().model,at.answered()],[[],paid.model,true]);
 } finally { await at.engine.close(); }
});

test('with neither Provider switched on the retry ends with its cause; when what they offer cannot be read it keeps the limit with Try again. Nothing is sent',async()=>{
 const none=await limitedOnPaid('never, none is on');
 try {
  none.change();
  modelAccess.get(company).order.push({provider:'anthropic',account:'key',place:null,enabled:false},{provider:'anthropic',account:'c1aude',place:null,enabled:false});
  const before=none.engine.settings.chat.submitted.length;
  const end=await endOf(none.conversation,none.retry.turn);
  assert.deepEqual([end.outcome,end.cause,none.engine.settings.chat.submitted.length],['failed','noModel',before]);
 } finally { await none.engine.close(); }
 const unread=await limitedOnPaid('never, not read');
 try {
  unread.change(); modelAccess.set(company,null);
  const before=unread.engine.settings.chat.submitted.length;
  const end=await endOf(unread.conversation,unread.retry.turn);
  assert.deepEqual([end.outcome,end.cause,end.resetsAt,end.row,unread.engine.settings.chat.submitted.length],['failed','rateLimit',unread.resetsAt,unread.row,before]);
  assert.deepEqual([unread.engine.settings.chat.modelSets,unread.answered()],[[],false]);
 } finally { await unread.engine.close(); }
});

test('while the Company\'s keys cannot be read on the Engine, a retry goes on a Provider with nothing switched off, and not on one with a switch off',async()=>{
 const space=`cs-${company.replaceAll('-','')}`;
 const on=await limitedOnPaid('its Provider has no switch off');
 try {
  on.change({off:false}); on.engine.settings.profiles.delete(space);
  assert.equal((await endOf(on.conversation,on.retry.turn)).outcome,'done');
  assert.deepEqual([on.engine.settings.chat.modelSets,on.answered()],[[],true]);
 } finally { await on.engine.close(); }
 const off=await limitedOnPaid('never, a switch is off');
 try {
  off.change(); off.engine.settings.profiles.delete(space);
  const end=await endOf(off.conversation,off.retry.turn);
  assert.deepEqual([end.outcome,end.cause,off.answered()],['failed','rateLimit',false]);
 } finally { await off.engine.close(); }
});

test('a session that names its Provider and no model is retried while that Provider is on, and not once it is off',async()=>{
 const unnamed=async(answer,off)=>{
  const at=await limitedOnPaid(answer);
  try {
   chatOf(at.conversation).model=''; at.change({off});
   const end=await endOf(at.conversation,at.retry.turn);
   return [end.outcome,end.cause,at.answered()];
  } finally { await at.engine.close(); }
 };
 assert.deepEqual(await unnamed('it names no model',false),['done',undefined,true]);
 assert.deepEqual(await unnamed('never, it is off',true),['failed','rateLimit',false]);
});

test('a Provider with one account switched off is not taken to serve a model its others do not list, though the Agent is on it too',async()=>{
 const at=await limitedOnPaid('never, only the key served it',other,{provider:'anthropic',model:'claude-key-only'});
 try {
  modelAccess.get(company).order=[{provider:'anthropic',account:'key',place:null,enabled:false}];
  const end=await endOf(at.conversation,at.retry.turn);
  assert.deepEqual([end.outcome,end.cause,at.answered()],['failed','model',false]);
 } finally { await at.engine.close(); }
 const served=await limitedOnPaid('its subscription lists it',other,other);
 try {
  modelAccess.get(company).order=[{provider:'anthropic',account:'key',place:null,enabled:false}];
  assert.equal((await endOf(served.conversation,served.retry.turn)).outcome,'done');
  assert.equal(served.answered(),true);
 } finally { await served.engine.close(); }
});

test('while the Engine lists no models, a retry goes on a Provider with nothing switched off, and not on one with a switch off',async()=>{
 const unlisted=async(answer,off)=>{
  const at=await limitedOnPaid(answer);
  try {
   at.change({off}); at.engine.settings.modelOptionsFail=true;
   const end=await endOf(at.conversation,at.retry.turn);
   return [end.outcome,end.cause,at.answered()];
  } finally { await at.engine.close(); }
 };
 assert.deepEqual(await unlisted('no list, nothing off',false),['done',undefined,true]);
 assert.deepEqual(await unlisted('never, no list and off',true),['failed','rateLimit',false]);
});

test('a move the Engine did not take sends nothing on the Provider that is off: the limit keeps Try again',async()=>{
 const at=await limitedOnPaid('never, not moved');
 try {
  at.change(); at.engine.settings.chat.refuseModelSet=true;
  const end=await endOf(at.conversation,at.retry.turn);
  assert.deepEqual([end.outcome,end.cause,at.answered()],['failed','rateLimit',false]);
 } finally { await at.engine.close(); }
});

// #4996: a Provider switched off whole is not in the offer, so another one's model of the same name answered for it.
// `lists`: what the Claude subscription lists; `act` sends as the server does, asking what the Providers offer itself.
const namesake=[paid.model,other.model];
const offerNow=async()=>offerOf(await serverAccessReader(company),company,(await companyEngine(company)).on(companyProfile(company)));

test('a message, and its Try again, on a Provider switched off is not answered by another\'s model of the same name: the session moves to the Agent\'s model first',async()=>{
 const at=await onPaid({lists:namesake});
 try {
  const first=await sendTurn({conversation:at.conversation,text:'REPLY before the switch',offer:await offerNow()});
  assert.equal((await endOf(at.conversation,first.turn)).outcome,'done');
  at.change();
  const again=await rerunTurn({conversation:at.conversation,row:first.row,text:'REPLY run again',offer:await offerNow()});
  assert.equal((await endOf(at.conversation,again.turn)).outcome,'done');
  assert.deepEqual([at.engine.settings.chat.modelSets.map(set=>set.value),at.answered('run again')],[[`${other.model} --provider ${other.provider} --session`],true]);
 } finally { await at.engine.close(); }
 const sent=await onPaid({lists:namesake});
 try {
  sent.change();
  const {turn}=await sendTurn({conversation:sent.conversation,text:'REPLY on the Agent\'s',offer:await offerNow()});
  assert.equal((await endOf(sent.conversation,turn)).outcome,'done');
  assert.deepEqual([sent.engine.settings.chat.modelSets.map(set=>set.value),sent.answered('on the Agent\'s')],[[`${other.model} --provider ${other.provider} --session`],true]);
 } finally { await sent.engine.close(); }
});

test('a message on a Provider switched off, its Agent moved to another\'s model of the same name, moves there; while it is on, nothing is moved and no list is read',async()=>{
 const same={provider:'anthropic',model:paid.model};
 const sent=async off=>{
  const at=await onPaid({moved:same,lists:namesake});
  try {
   at.change({off});
   const offer=await offerNow(); let lists=0;
   const {turn}=await sendTurn({conversation:at.conversation,text:'REPLY the same name',offer:{off:offer.off,offered:()=>{ lists++; return offer.offered(); }}});
   assert.equal((await endOf(at.conversation,turn)).outcome,'done');
   return [at.engine.settings.chat.modelSets.map(set=>set.value),lists];
  } finally { await at.engine.close(); }
 };
 assert.deepEqual(await sent(true),[[`${paid.model} --provider anthropic --session`],1]);
 assert.deepEqual(await sent(false),[[],0]);
});

test('a message is refused with its cause when its Provider is off and the Agent is on another of its models',async()=>{
 const at=await onPaid({moved:{...paid,model:'openai/gpt-5.5-mini'},lists:namesake});
 try {
  at.change();
  const before=at.engine.settings.chat.submitted.length;
  assert.deepEqual(await sendTurn({conversation:at.conversation,text:'REPLY never',offer:await offerNow()}),{state:'modelGone',cause:'model'});
  assert.deepEqual([at.engine.settings.chat.modelSets,at.engine.settings.chat.submitted.length],[[],before]);
 } finally { await at.engine.close(); }
});

test('a session on a custom endpoint, or on a Provider whose switch cannot be read, stays where it is when another Provider lists a model of the same name',async()=>{
 const stays=async(start,unread=false)=>{
  const at=await onPaid({start,lists:namesake});
  try {
   at.change();
   const offer=await offerNow();
   const {turn}=await sendTurn({conversation:at.conversation,text:'REPLY where it was',offer:unread?{...offer,off:async()=>null}:offer});
   assert.equal((await endOf(at.conversation,turn)).outcome,'done');
   return at.engine.settings.chat.modelSets;
  } finally { await at.engine.close(); }
 };
 assert.deepEqual(await stays({provider:'custom',model:paid.model}),[]);
 assert.deepEqual(await stays(paid,true),[]);
});

// #5014: the same with the Agent left on that Provider: only the switch, kept in the database, says that a key is not paid for.
test('a message, and its Try again, in a chat whose Agent is still on a key switched off is refused with its cause, and nothing is sent',async()=>{
 const at=await onPaid({moved:paid});
 try {
  const first=await sendTurn({conversation:at.conversation,text:'REPLY before the switch',offer:await offerNow()});
  assert.equal((await endOf(at.conversation,first.turn)).outcome,'done');
  at.change();
  const before=at.engine.settings.chat.submitted.length;
  assert.deepEqual(await sendTurn({conversation:at.conversation,text:'REPLY never',offer:await offerNow()}),{state:'modelGone',cause:'model'});
  assert.deepEqual(await rerunTurn({conversation:at.conversation,row:first.row,text:'REPLY never again',offer:await offerNow()}),{state:'modelGone',cause:'model'});
  assert.deepEqual([at.engine.settings.chat.modelSets,at.engine.settings.chat.submitted.length],[[],before]);
 } finally { await at.engine.close(); }
});

test('a message on its Agent\'s own Provider and model goes while another account of that Provider lists the model, and when the switch or what is offered cannot be read',async()=>{
 const goes=async(start,off,offerAs=offer=>offer)=>{
  const at=await onPaid({start,moved:start,lists:[other.model]});
  try {
   modelAccess.get(company).order=[{provider:off,account:'key',place:null,enabled:false}];
   const {turn}=await sendTurn({conversation:at.conversation,text:'REPLY it goes',offer:offerAs(await offerNow())});
   assert.equal((await endOf(at.conversation,turn)).outcome,'done');
   return [at.engine.settings.chat.modelSets,at.answered('it goes')];
  } finally { await at.engine.close(); }
 };
 assert.deepEqual(await goes(other,'anthropic'),[[],true],'the subscription still lists it');
 assert.deepEqual(await goes(paid,'openrouter',offer=>({...offer,off:async()=>null})),[[],true],'the switch is not read');
 assert.deepEqual(await goes(paid,'openrouter',offer=>({...offer,offered:async()=>null})),[[],true],'what is offered is not read');
});
