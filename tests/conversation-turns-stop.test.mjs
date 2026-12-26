import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurn, openTurns, sendTurn, stopMarked, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, read, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';
import { markAgain } from '../lib/engine/plugin.mjs';
import { isCutRow, isStopRow } from '../lib/stopped-turn.ts';
import { turnLines } from '../lib/conversation-live.mjs';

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

// #3194: the pinned Engine closes a Turn stopped before any step, and one it could not finish, with the same bare boundary.
// A Stop this process sent is its person's: once the Turn has ended, gtmworks's plugin marks that boundary as a stop. An
// Engine restart under a Turn waiting in a rate limit's backoff leaves the bare one, which the page draws as a Turn that
// did not finish, with Try again.
// How the page reads the Turn's closing row (lib/stopped-turn.ts; tests/conversation-stopped-boundary.test.mjs draws it).
const closing=(session)=>{ const row=fake.settings.sessions.get(session).messages.at(-1); return isCutRow(row)?'did not finish':isStopRow(row)?'stopped':'other'; };

test('a Stop before any step leaves the boundary marked as the person\'s stop, drawn stopped (#3194)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation),'the Turn to open');
 const before=fake.settings.turnStops.length;
 assert.equal(await stopTurn({conversation}),'stopped');
 await ended(conversation);
 const tail=()=>fake.settings.sessions.get(session).messages.at(-1);
 // A read of the session once the end is told waits for the mark, so it reads the Turn stopped (lib/conversation-messages.ts).
 await stopMarked(conversation);
 assert.equal(tail()?.display_metadata?.interrupted,true,'the boundary carries the stop\'s mark');
 assert.equal(tail().display_kind,'failed_turn');
 // Bound to the Turn's own message row, so a later Turn's boundary is never taken for it.
 const asked=fake.settings.sessions.get(session).messages.findLast(row=>row.role==='user').id;
 assert.deepEqual(fake.settings.turnStops.slice(before),[{profile:'chat',session,after:asked}]);
 assert.equal(closing(session),'stopped');
});

test('an Engine restart under a waiting Turn leaves the bare boundary, drawn as a Turn that did not finish (#3194)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 5\nREPLY never seen'});
 await until(()=>openTurn(conversation),'the Turn to open');
 const asked=fake.settings.turnStops.length;
 // The Engine closes the Turn it could not finish with its bare boundary as it goes down (_close_durable_failed_turn).
 fake.settings.sessions.get(session).messages.push({role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',timestamp:Date.now()/1000});
 fake.settings.chat.restart();
 await new Promise(resolve=>setTimeout(resolve,200));
 assert.equal(fake.settings.turnStops.length,asked,'nobody pressed Stop: nothing is marked');
 assert.equal(fake.settings.sessions.get(session).messages.at(-1).display_metadata,undefined);
 assert.equal(closing(session),'did not finish');
});

// #3233: a mark slower than the read's wait leaves the read at the Turn's end drawing it as one that did not finish; the
// live read with no Turn open waits for the mark, so the page's next read draws the Turn stopped.
test('a Stop whose mark lands after the read stopped waiting is drawn stopped on the page\'s next read (#3233)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation),'the Turn to open');
 let release; fake.settings.turnStopHold=new Promise(resolve=>{ release=resolve; });
 try {
  assert.equal(await stopTurn({conversation}),'stopped');
  await ended(conversation);
  await until(()=>fake.settings.turnStops.at(-1)?.session===session,'the mark to be asked for');
  // The read at the Turn's end waits a while, then reads the Turn as it is: not marked yet.
  await stopMarked(conversation,20);
  assert.equal(closing(session),'did not finish');
  // The live read the page opens after that end says no Turn is open only once the mark has landed.
  const live=new AbortController();
  const first=turnLines(conversation,live.signal).next();
  const early=await Promise.race([first.then(()=>'told'),new Promise(resolve=>setTimeout(()=>resolve('waiting'),100))]);
  assert.equal(early,'waiting','no line before the mark lands');
  release();
  assert.deepEqual((await first).value,{end:'none'});
  live.abort();
  assert.equal(closing(session),'stopped','the page\'s read after it draws the Turn stopped');
 } finally { fake.settings.turnStopHold=null; release?.(); }
});

// #5280: the mark is the one record that a person stopped the Turn, a Team chat's too, and a write cut on its way is sent
// again by nothing under it: asked once, the chat said "Your request was not processed" for good, with nobody named.
async function stoppedWithMarkCut(cuts) {
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation),'the Turn to open');
 markAgain.ms=1; fake.settings.turnStopCuts=cuts;
 try {
  assert.equal(await stopTurn({conversation}),'stopped');
  await ended(conversation);
  await stopMarked(conversation);
  return {session,left:fake.settings.turnStopCuts};
 } finally { markAgain.ms=200; fake.settings.turnStopCuts=0; }
}

test('a stop\'s mark cut on its way to the Engine is asked for again, so the Turn is drawn stopped (#5280)',async()=>{
 const {session}=await stoppedWithMarkCut(2);
 assert.equal(closing(session),'stopped');
 assert.equal(fake.settings.turnStops.filter(call=>call.session===session).length,1,'one ask reached the Engine');
});

test('a stop\'s mark that never reaches the Engine is asked for three times, then logged (#5280)',async t=>{
 const lines=[]; t.mock.method(console,'error',line=>{ lines.push(String(line)); });
 const {session,left}=await stoppedWithMarkCut(9);
 assert.equal(left,6,'three asks, no more');
 assert.equal(closing(session),'did not finish');
 assert.equal(lines.filter(line=>line.includes("a stop's mark not kept: unreachable")).length,1,'the log names what was lost');
});
