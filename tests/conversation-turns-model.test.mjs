import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurns, rerunTurn, scheduledRetry, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { noProviderError } from './fake-hermes.mjs';
import { fake, connection, until, onTheFakeEngine, PROFILE } from './conversation-turns-helpers.mjs';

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
  const sent=await sendTurn({conversation,text:'REPLY after the switch',offered:async()=>[{provider:'openai-codex',model:'fake-model-b'}]});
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

test('what the Providers offer is asked only for a session that is not on its Agent\'s model, and kept for the retry a rate limit leaves',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile};
 try {
  const conversation=randomUUID();
  await openTurns(connection,{conversation,session:null});
  let asked=0; const offered=async()=>{ asked++; return [{provider:'openai-codex',model:'fake-model-b'}]; };
  const lists=()=>fake.settings.managed.filter(call=>String(call.path).startsWith('/api/model/options')).length;
  const before=lists();
  const first=await sendTurn({conversation,text:'REPLY on the Agent\'s model',offered});
  assert.equal((await endOf(conversation,first.turn)).outcome,'done');
  assert.deepEqual([asked,lists()-before],[0,0],'neither the offer nor a model list is read');
  // A limit's retry checks the model again at its reset, when the request that sent the message is long gone.
  const limited=await sendTurn({conversation,text:'LIMIT 60\nREPLY later',offered});
  assert.equal((await endOf(conversation,limited.turn)).cause,'rateLimit');
  assert.equal(asked,1,'read as the retry is scheduled');
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  const moved=await sendTurn({conversation,text:'REPLY after the change',offered});
  assert.equal(moved.state,'started');
  assert.equal(asked,2,'and for a session its Agent\'s model has left behind');
 } finally { Object.assign(profile,kept); }
});

// #4544: nobody is there at the reset to press again, so the Engine's own list, which names a switched-off provider too, does not do.
test('a limit\'s retry off its Agent\'s model goes at the reset when the offer names its model, and waits for a press when the offer cannot be read',async()=>{
 const profile=fake.settings.profiles.get(PROFILE); const kept={...profile}; const models=fake.settings.subscriptionModels['openai-codex'];
 const pairs=['fake-model','fake-model-b'].map(model=>({provider:'openai-codex',model}));
 // Sent on the Agent's own model, which an Administrator changes while the retry waits.
 const retried=async(answer,offered)=>{
  Object.assign(profile,kept);
  const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null});
  const limited=await endOf(conversation,(await sendTurn({conversation,text:`LIMIT 2\nREPLY ${answer}`,offered})).turn);
  Object.assign(profile,{provider:'openai-codex',model:'fake-model-b'});
  const end=await endOf(conversation,limited.retry.turn);
  return [end.outcome,end.cause,fake.settings.sessions.get(session).messages.some(row=>row.role==='assistant'&&row.content===answer)];
 };
 try {
  fake.settings.subscriptionModels['openai-codex']=['fake-model','fake-model-b'];
  assert.deepEqual(await retried('its model is offered',async()=>pairs),['done',undefined,true]);
  assert.deepEqual(await retried('the offer is not read',async()=>null),['failed','rateLimit',false]);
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
