import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurns, rerunTurn, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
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

test('a send while no switched-on provider serves any model is refused at once with a reason, and nothing is sent',async()=>{
 const credentials=fake.settings.defaultCredentials; const models=fake.settings.subscriptionModels;
 try {
  fake.settings.defaultCredentials={}; fake.settings.subscriptionModels={};
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  const before=fake.settings.chat.submitted.length;
  const sent=await sendTurn({conversation,text:'Plan the launch week'});
  assert.deepEqual(sent,{state:'modelGone',cause:'noModel'});
  assert.equal(fake.settings.chat.submitted.length,before,'no prompt.submit reached the Engine');
  assert.deepEqual(fake.settings.chat.modelSets,[],'nothing was moved');
  assert.ok(liveOf(session),'the session is still the Conversation\'s');
 } finally { fake.settings.defaultCredentials=credentials; fake.settings.subscriptionModels=models; }
});
