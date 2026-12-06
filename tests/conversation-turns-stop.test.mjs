import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurn, openTurns, sendTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, read, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). Stop
// (#1473): the Engine's own stop ends the running Turn and the messages queued behind it, and nothing more.

onTheFakeEngine();

test('Stop ends the running Turn with the Engine\'s own stop',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation),'the Turn to open');
 assert.equal(await stopTurn({conversation}),'stopped');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','end stopped']);
 assert.equal(await stopTurn({conversation}),'notRunning');
});

test('Stop ends the running Turn and the ones queued behind it, which the Engine lets go with it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'REPLY never run'});
 assert.equal(second.state,'queued');
 assert.equal(await stopTurn({conversation}),'stopped');
 await ended(conversation,2);
 // The queued Turn is told ended first, so the running Turn's end can name it (lib/conversation-live.mjs).
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn,event.outcome]),
  [[second.turn,'stopped'],[first.turn,'stopped']]);
 assert.equal(openTurn(conversation),null);
 assert.ok(!fake.settings.sessions.get(session).messages.some(row=>row.content==='never run'));
});

test('a message sent while Stop is on its way is not let go with the queued ones: it runs as its own Turn',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'REPLY never run'});
 // Stop goes out, and another tab sends before its answer comes back: the Engine takes that send after the stop.
 const stopping=stopTurn({conversation});
 const third=await sendTurn({conversation,text:'REPLY after the stop'});
 assert.equal(await stopping,'stopped');
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===third.turn&&event.outcome==='done'),'the third Turn to end done');
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn,event.outcome]),
  [[second.turn,'stopped'],[first.turn,'stopped'],[third.turn,'done']]);
});

test('a Stop that names a Turn which has ended stops nothing, and the queued Turn begun since runs on to its reply',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'DELAY 1\nREPLY second'});
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>openTurn(conversation)===second.turn,'the queued Turn to begin');
 // The page's Stop named the first Turn, which ended while the Engine was looked up.
 assert.equal(await stopTurn({conversation,turn:first.turn}),'notRunning');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn,event.outcome]),[[first.turn,'done'],[second.turn,'done']]);
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>row.role==='assistant').map(row=>row.content),['first','second']);
});
