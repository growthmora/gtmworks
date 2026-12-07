import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurn, openTurns, openTurnsOf, sendTurn, stopTurn, turnEvents, turnSettled, turnWaits } from '../lib/engine/turns.mjs';
import { fake, connection, PROFILE, until, read, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs).
// #1485: what leans on a Conversation's work reads its Turns from the holder: an Agent's face, the list's status, and
// the provider and model that served each Turn.

onTheFakeEngine();

// #1485: what leans on a Conversation's work reads its Turns from the holder: an Agent's face and the list's status.
test('a Turn open is its Agent\'s work, waiting on its person while the Engine asks an approval, and none once it ends',async()=>{
 const conversation=randomUUID(); const company=randomUUID(); const agent=randomUUID();
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
 try {
  const opened=await openTurns(connection,{conversation,session:null,of:{company,agent}});
  assert.equal(opened.state,'open');
  assert.deepEqual(openTurnsOf(company),[]);
  await sendTurn({conversation,text:'CALL web_search {"query":"courses"}\nREPLY found'});
  const live=await until(()=>liveOf(opened.session),'the live session');
  await until(()=>live.pending.size&&turnWaits(conversation),'the approval');
  const [open]=openTurnsOf(company);
  assert.deepEqual(openTurnsOf(company).map(({conversation,agent})=>({conversation,agent})),[{conversation,agent}]);
  assert.ok(Number.isFinite(open.since)&&open.since<=Date.now(),'the open Turn names when it began (#1606)');
  assert.deepEqual(openTurnsOf(randomUUID()),[],'another Company\'s Agents do no work of it');
  for(const pending of [...live.pending.values()]) pending.settle({choice:'once'},'resolved');
  await ended(conversation);
  assert.equal(turnWaits(conversation),false);
  assert.deepEqual(openTurnsOf(company),[]);
 } finally { fake.settings.chat.tools.delete('web_search'); }
});

test('a Turn the Engine moved to the Fallback model settles naming the provider and model that served it; a stopped one names none',async()=>{
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'REPLY on the chosen model'});
 assert.deepEqual(await turnSettled(conversation,first.turn),{outcome:'done',served:{provider:'custom',model:'fake-model'}});
 fake.settings.chat.fallbackFor=profile=>profile===PROFILE?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  const moved=await sendTurn({conversation,text:'REPLY on the fallback'});
  assert.deepEqual(await turnSettled(conversation,moved.turn),{outcome:'done',served:{provider:'anthropic',model:'claude-sonnet-4-6'}});
  const held=await sendTurn({conversation,text:'DELAY 30\nREPLY never'});
  await until(()=>openTurn(conversation)===held.turn&&liveOf(opened.session)?.running,'the held Turn');
  const settling=turnSettled(conversation,held.turn);
  assert.equal(await stopTurn({conversation}),'stopped');
  assert.deepEqual(await settling,{outcome:'stopped',served:null});
 } finally { fake.settings.chat.fallbackFor=null; }
 assert.deepEqual(read(conversation).filter(line=>line.startsWith('end')),['end done','end stopped']);
});

test('a Turn whose socket dropped after its end, before the Engine said what served it, names that model once the session is resumed',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.fallbackFor=profile=>profile===PROFILE?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  fake.settings.chat.dropSettled=true;
  const sent=await sendTurn({conversation,text:'REPLY dropped after'});
  assert.deepEqual(await turnSettled(conversation,sent.turn),{outcome:'done',served:{provider:'anthropic',model:'claude-sonnet-4-6'}});
  assert.deepEqual(read(conversation),['turn','dropped ','after','end done'],'the Turn ends once');
  assert.equal(liveOf(session).running,false);
 } finally { fake.settings.chat.fallbackFor=null; fake.settings.chat.dropSettled=false; }
});

test('a resumed session\'s model is not given to a Turn that ended while the socket came back',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.fallbackFor=profile=>profile===PROFILE?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  fake.settings.chat.dropSettled=true;
  // The next Turn begins and ends while the holder asks what it missed, and its settled session.info is lost too.
  fake.settings.chat.beforeReplay=chat=>{
   const socket=chat.socket; chat.socket=null;
   fake.settings.chat.dropSettled=true; fake.settings.chat.begin(chat,'REPLY later');
   chat.socket=socket;
  };
  const first=await sendTurn({conversation,text:'REPLY dropped after'});
  await ended(conversation,2);
  const later=turnEvents(conversation,0).filter(event=>event.kind==='turn').at(-1);
  assert.notEqual(later.turn,first.turn);
  // The resumed info was read before the later Turn ran: it names neither Turn for certain, so neither takes it.
  assert.deepEqual(await turnSettled(conversation,later.turn,{wait:300}),{outcome:'done',served:null},'the resumed model is not taken for the later Turn');
  assert.deepEqual(await turnSettled(conversation,first.turn,{wait:300}),{outcome:'done',served:null});
  assert.equal(liveOf(session).running,false);
 } finally { fake.settings.chat.fallbackFor=null; fake.settings.chat.dropSettled=false; fake.settings.chat.beforeReplay=null; }
});

test('a session attached again only for its ended Turn\'s model, whose playback fails, holds up no Turn open on the socket',async()=>{
 const settlingOne=randomUUID(); const working=randomUUID();
 const settlingOpened=await openTurns(connection,{conversation:settlingOne,session:null});
 const workingOpened=await openTurns(connection,{conversation:working,session:null});
 const held=await sendTurn({conversation:working,text:'DELAY 30\nREPLY still working'});
 await until(()=>openTurn(working)===held.turn&&liveOf(workingOpened.session)?.running,'the working Turn');
 // Every playback of the settling session fails; the working session's is answered.
 const failSettling=chat=>{ if(chat.stored===settlingOpened.session) fake.settings.chat.failReplay=1; fake.settings.chat.beforeReplay=failSettling; };
 fake.settings.chat.beforeReplay=failSettling;
 try {
  fake.settings.chat.dropSettled=true;
  const sent=await sendTurn({conversation:settlingOne,text:'REPLY dropped after'});
  assert.deepEqual(await turnSettled(settlingOne,sent.turn,{wait:3000}),{outcome:'done',served:null});
  await until(()=>liveOf(workingOpened.session)?.socket,'the working session attached again');
  fake.settings.chat.release(liveOf(workingOpened.session).live);
  await ended(working);
  assert.deepEqual(read(working),['turn','still ','working','end done']);
 } finally { fake.settings.chat.dropSettled=false; fake.settings.chat.beforeReplay=null; fake.settings.chat.failReplay=0; }
});

test('an approval the Engine asked while the socket was away waits on its person once the socket is back',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null,of:{company:randomUUID(),agent:randomUUID()}});
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
 try {
  const sent=await sendTurn({conversation,text:'DELAY 1\nCALL web_search {"query":"courses"}\nREPLY found'});
  await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
  fake.settings.chat.release(liveOf(session).live);
  const live=await until(()=>liveOf(session).pending.size&&liveOf(session),'the approval, asked with no socket');
  await until(()=>turnWaits(conversation),'the Turn to wait on its person');
  for(const pending of [...live.pending.values()]) pending.settle({choice:'once'},'resolved');
  await ended(conversation);
  assert.equal(turnWaits(conversation),false);
 } finally { fake.settings.chat.tools.delete('web_search'); }
});

test('a turnSettled whose signal has already aborted answers at once',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'REPLY quick'});
 assert.equal(await turnSettled(conversation,sent.turn,{signal:AbortSignal.abort()}),null);
 await ended(conversation);
});

test('a Turn that ended while the socket was away, past what the Engine plays back, names the model that served it from the resumed session',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.fallbackFor=profile=>profile===PROFILE?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  const away=await sendTurn({conversation,text:'DELAY 1\nREPLY gone'});
  await until(()=>openTurn(conversation)===away.turn,'the Turn to open');
  const settling=turnSettled(conversation,away.turn);
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
  fake.settings.chat.release(liveOf(session).live);
  await until(()=>!liveOf(session).running,'the Turn to end');
  // The Engine's ring moved past the Turn's end: the socket that comes back reads none of its events.
  liveOf(session).ring.length=0;
  assert.deepEqual(await settling,{outcome:'done',served:{provider:'anthropic',model:'claude-sonnet-4-6'}});
 } finally { fake.settings.chat.fallbackFor=null; }
});
