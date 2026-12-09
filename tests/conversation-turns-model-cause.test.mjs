import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurns, scheduledRetry, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, rows, onTheFakeEngine, PROFILE } from './conversation-turns-helpers.mjs';
import { noProviderError, creditExhaustedError, apiKeyRefusedError, modelMissingError, modelEntitlementError } from './fake-hermes.mjs';

// The socket holder (lib/engine/turns.mjs) on the Hermes wire fake: a Turn whose model call no retry can fix ends failed
// with that cause, read from the Engine's words as a Run's end was (#422, #457, #642), since every Company's
// Conversation runs on the socket (#1511); a provider's rate limit keeps its own cause and its retry at the reset (#1493).
// The fake's credential pool walk (tests/fake-hermes-socket/turns.mjs) ends a Turn on the same words a Run's did.

onTheFakeEngine();

const endOf=async(conversation,turn)=>until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),`the end of ${turn}`);
async function failedOn(text) {
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text});
 return {conversation,session,end:await endOf(conversation,sent.turn)};
}

test('a Turn the Engine ends for want of any provider ends failed, its cause noModel, and keeps the person\'s row',async()=>{
 fake.settings.chat.failWith=()=>({code:'auth',error:noProviderError,text:'⚠️ I couldn\'t connect to the AI model service, so this message wasn\'t processed.'});
 try {
  const {conversation,session,end}=await failedOn('Plan the launch week');
  assert.deepEqual([end.outcome,end.cause,end.resetsAt],['failed','noModel',undefined]);
  assert.equal(scheduledRetry(conversation),null);
  // The socket stores the person's row and the failed-turn boundary, as the pinned Engine does for any failed Turn.
  assert.deepEqual(rows(session),['user Plan the launch week','assistant(failed_turn) Your request was not processed. Send it again if you still want me to carry it out.']);
 } finally { fake.settings.chat.failWith=null; }
});

test('a Turn the provider refuses for its credit, key or model names that cause, and is not retried',async()=>{
 for(const [words,cause] of [[creditExhaustedError,'credit'],[apiKeyRefusedError,'key'],[modelMissingError,'model']]) {
  const {conversation,end}=await failedOn(`ERROR billing ${words}`);
  assert.deepEqual([end.outcome,end.cause],['failed',cause],cause);
  assert.equal(scheduledRetry(conversation),null);
 }
});

test('a Turn a ChatGPT account refuses as an entitlement names cause model, and is not retried',async()=>{
 const {conversation,end}=await failedOn(`ERROR model_entitlement ${modelEntitlementError}`);
 assert.deepEqual([end.outcome,end.cause],['failed','model']);
 assert.equal(scheduledRetry(conversation),null);
});

test('the Engine\'s model_entitlement code alone names cause model, without matching any error sentence',async()=>{
 const {end}=await failedOn('ERROR model_entitlement The model call failed.');
 assert.deepEqual([end.outcome,end.cause],['failed','model']);
});

test('a usage-limit end that is not a rate limit names access and the reset its words name',async()=>{
 const before=Date.now();
 const {conversation,end}=await failedOn('ERROR unknown The AI model service\'s usage limit is reached; it resets in ~2h. Use /retry after that.');
 assert.deepEqual([end.outcome,end.cause],['failed','access']);
 assert.ok(Math.abs(end.resetsAt-before-2*3600_000)<60_000,`resets about two hours on: ${end.resetsAt-before}`);
 assert.equal(scheduledRetry(conversation),null);
});

test('a rate-limit end keeps its cause rateLimit and its retry at the reset',async()=>{
 const {conversation,end}=await failedOn('LIMIT 60\nREPLY later');
 assert.deepEqual([end.outcome,end.cause],['failed','rateLimit']);
 assert.equal(scheduledRetry(conversation)?.at,end.resetsAt);
});

test('a Turn walks the profile\'s accounts, then its fallback chain, and with nothing left ends on the rate limit',async()=>{
 const profile=fake.settings.profiles.get(PROFILE);
 const kept={...profile};
 profile.provider='openai-codex'; profile.config={fallback_providers:[{provider:'anthropic',model:'claude-sonnet-4-6'}]};
 const account=(id,priority)=>({id,label:`${id}@example.com`,auth_type:/** @type {'oauth'} */('oauth'),source:'device_code',priority,access_token:`token-${id}`});
 fake.settings.defaultPool['openai-codex']=[account('one',0),account('two',1)];
 fake.settings.defaultPool.anthropic=[account('claude',0)];
 fake.settings.outOfQuota=new Set(['one','two']);
 try {
  // Both ChatGPT accounts are asked and run out; Claude answers through the fallback, and serves the Turn.
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  const sent=await sendTurn({conversation,text:'Write the teaser'});
  const done=await endOf(conversation,sent.turn);
  assert.equal(done.outcome,'done');
  const callsOf=stored=>fake.settings.modelCalls.filter(call=>call.run===stored).map(call=>`${call.provider}:${call.account}`);
  assert.deepEqual(callsOf(session),['openai-codex:one','openai-codex:two','anthropic:claude']);
  assert.deepEqual(fake.settings.fallbacks.filter(entry=>entry.run===session).map(entry=>entry.model),['claude-sonnet-4-6']);
  assert.deepEqual(fake.settings.switches.map(move=>[move.from,move.to]),[['one','two']]);
  const served=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='served'&&event.turn===sent.turn),'the served model');
  assert.deepEqual(served.served,{provider:'anthropic',model:'claude-sonnet-4-6'});
  // Claude runs out too: the next Turn asks it once, and ends on the rate limit with the reset the Engine named.
  fake.settings.outOfQuota.add('claude');
  const other=await failedOn('Plan the webinar');
  assert.deepEqual([other.end.outcome,other.end.cause],['failed','rateLimit']);
  assert.deepEqual(callsOf(other.session),['anthropic:claude']);
  assert.ok(Math.abs(other.end.resetsAt-Date.now()-(120*60+58)*60_000)<5*60_000);
  // With every account already exhausted, no model call is made and the usage-limit line names access and its reset.
  const last=await failedOn('Plan it again');
  assert.deepEqual([last.end.outcome,last.end.cause],['failed','access']);
  assert.deepEqual(callsOf(last.session),[]);
  assert.ok(Math.abs(last.end.resetsAt-Date.now()-121*3600_000)<5*60_000);
 } finally {
  fake.settings.profiles.set(PROFILE,kept); fake.settings.defaultPool={}; fake.settings.outOfQuota=new Set();
 }
});

test('a usage-limit end replayed after a reconnect tells no reset, since when it was said is not kept',async()=>{
 const {newChat,keep}=await import('../lib/engine/turns/chats.mjs');
 const {failed}=await import('../lib/engine/turns/retry.mjs');
 const conversation=randomUUID();
 const chat=newChat(conversation,{},PROFILE,null); keep(conversation,chat);
 chat.turn='t-replayed'; chat.replaying=true;
 failed(chat,{text:'The AI model service\'s usage limit is reached; it resets in ~2h.'});
 const end=turnEvents(conversation,0).find(event=>event.kind==='end');
 assert.deepEqual([end.outcome,end.cause,end.resetsAt],['failed','access',undefined]);
});

// #1511: a Turn that fails before its send is answered (a refusal with no model call) is told by its own end, read by its
// name, with the person's row, so the page offers Try again on that message.
test('a Turn that ended before its send was answered names the person\'s row in its end',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 fake.settings.chat.answerAfterTurn=true;
 try {
  const sent=await sendTurn({conversation,text:'ERROR server_error The model service failed.'});
  assert.ok(Number.isSafeInteger(sent.row),'the send names its row');
  const end=await endOf(conversation,sent.turn);
  assert.deepEqual([end.outcome,end.row],['failed',sent.row]);
 } finally { fake.settings.chat.answerAfterTurn=false; }
});
