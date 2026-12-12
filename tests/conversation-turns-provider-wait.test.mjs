import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { armableRetry, armRetry, openTurn, openTurns, scheduledRetry, sendTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { chatOf } from '../lib/engine/turns/chats.mjs';
import { connection, until, ended, liveOf, fake, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// A provider's usage limit on the socket holder (#2520), on the Hermes wire fake: the Engine's explained wait reaches the
// page while the Turn waits, and a limit whose reset is a day or more away schedules no retry until the person presses Retry.

onTheFakeEngine();

const WAIT='⏳ rate limited — resets in ~3d 6h, retrying in 600s (attempt 1/3)';
const waits=conversation=>turnEvents(conversation,0).filter(event=>event.kind==='wait').map(event=>event.text);
const endOf=conversation=>turnEvents(conversation,0).findLast(event=>event.kind==='end');
const day=24*60*60;

test('the Engine\'s wait line is told while the Turn waits, without its marker, and ends with the Turn\'s next word',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:`WAIT ${WAIT}\nWAIT ⠋ thinking\nDELAY 1\nREPLY back at last`});
 // The spinner's rewrite is no wait: it ends the one before it, as Hermes Desktop's status row is cleared by it.
 await until(()=>waits(conversation).length>=2,'the wait line and its end');
 assert.deepEqual(waits(conversation),['rate limited — resets in ~3d 6h, retrying in 600s (attempt 1/3)','']);
 // A wait told again while the Turn goes on is told once more; the reply's first word ends it.
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(waits(conversation).at(-1),'');
});

test('the Turn\'s next word ends a wait no spinner frame ended before it (#2520)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:`WAIT ${WAIT}\nQUIET\nDELAY 1\nREPLY words end it`});
 await until(()=>waits(conversation).length>=1,'the wait line');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 // The empty wait comes before the reply's first word, which only the word itself can have caused.
 const kinds=turnEvents(conversation,0).filter(event=>event.kind==='wait'||event.kind==='delta').map(event=>event.kind==='wait'?`wait ${event.text===''?'ended':'told'}`:'delta');
 assert.deepEqual(kinds.slice(0,3),['wait told','wait ended','delta']);
});

test('a late reader of a Turn that waits reads the wait line, and an ended Turn leaves none (#2520)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:`WAIT ${WAIT}\nDELAY 1\nREPLY after the wait`});
 await until(()=>waits(conversation).length>=1,'the wait line');
 const lines=turnLines(conversation,new AbortController().signal);
 const heard=[]; for await(const line of lines) { heard.push(line); if('wait' in line) break; }
 assert.equal(heard.at(-1).wait,'rate limited — resets in ~3d 6h, retrying in 600s (attempt 1/3)');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
});

test('a reset today is retried by itself, and says so at its end (#1493, #2520)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 60\nREPLY near'});
 await ended(conversation);
 const end=endOf(conversation);
 assert.equal(end.cause,'rateLimit');
 assert.equal(end.armable,undefined);
 assert.equal(armableRetry(conversation),null);
 assert.ok(scheduledRetry(conversation));
 assert.equal(armRetry(conversation),null);
 await stopTurn({conversation});
});

test('a reset three days away schedules no retry: the person\'s press arms it for the reset, after a reload too (#2520)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:`LIMIT ${3*day}\nREPLY after three days`});
 await ended(conversation);
 const end=endOf(conversation);
 assert.equal(end.outcome,'failed');
 assert.equal(end.cause,'rateLimit');
 assert.equal(end.armable,true);
 assert.ok(end.resetsAt-Date.now()>2*day*1000);
 // The page that sent it is told at the end, in the live read, that the retry waits for its press.
 for await(const line of turnLines(conversation,new AbortController().signal,[],{mine:end.turn})) { assert.equal(line.armable,true); assert.equal(line.retry,undefined); assert.equal(line.cause,'rateLimit'); break; }
 // Nothing is scheduled and no Turn is open: the Engine is not asked again until the person presses Retry.
 assert.equal(scheduledRetry(conversation),null);
 assert.equal(openTurn(conversation),null);
 // A page opened later reads the limit still waiting for its press, which the Turn's own end no longer tells.
 assert.equal(armableRetry(conversation),end.resetsAt);
 // A press for a reset it was not shown is another limit's: it arms nothing, and the held limit stays armable (#2669).
 assert.equal(armRetry(conversation,end.resetsAt+1),null);
 assert.equal(scheduledRetry(conversation),null);
 assert.equal(armableRetry(conversation),end.resetsAt);
 const armed=armRetry(conversation,end.resetsAt);
 assert.equal(armed.at,end.resetsAt);
 assert.deepEqual(scheduledRetry(conversation),armed);
 assert.equal(openTurn(conversation),armed.turn);
 assert.equal(armableRetry(conversation),null);
 // A second press arms nothing more.
 assert.equal(armRetry(conversation),null);
 // Cancel lets it go, as a near retry's is, with the limit told again.
 assert.equal(await stopTurn({conversation,turn:armed.turn}),'stopped');
 const let_=endOf(conversation);
 assert.deepEqual([let_.turn,let_.outcome,let_.cause],[armed.turn,'stopped','rateLimit']);
 assert.equal(scheduledRetry(conversation),null);
 // The end read again once it was armed and let go offers no press: nothing is held to arm.
 for await(const line of turnLines(conversation,new AbortController().signal,[],{mine:end.turn})) { assert.equal(line.armable,undefined); assert.equal(line.cause,'rateLimit'); break; }
});

test('a message sent after a far limit lets it go: there is no retry left to arm (#2520)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:`LIMIT ${3*day}\nREPLY first`});
 await ended(conversation);
 assert.ok(armableRetry(conversation));
 await sendTurn({conversation,text:'REPLY a new message'});
 await ended(conversation,2);
 assert.equal(armableRetry(conversation),null);
 assert.equal(armRetry(conversation),null);
});

// A message being admitted may replace the held limit (#2669): another tab's press arms nothing while it is checked, nor
// while it waits behind a submit already on its way (its stray images cleared, the submit itself), and once it is sent
// there is no limit left to arm.
const endOfTurn=(conversation,turn)=>until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===turn),`the end of ${turn}`);
test('a press while a message is being checked or waits for its submit arms nothing, and the message lets the limit go (#2669)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await endOfTurn(conversation,(await sendTurn({conversation,text:`LIMIT ${3*day}\nREPLY first`})).turn);
 const reset=armableRetry(conversation);
 assert.ok(reset);
 // Checked: the press in the same moment as the send arms nothing.
 const checked=sendTurn({conversation,text:'REPLY a replacing message'});
 assert.equal(armRetry(conversation,reset),null);
 assert.equal(scheduledRetry(conversation),null);
 await endOfTurn(conversation,(await checked).turn);
 assert.equal(armableRetry(conversation),null);
 // A second far limit, and a message held behind a submit already on its way: the check is over, the submit not yet sent.
 await endOfTurn(conversation,(await sendTurn({conversation,text:`LIMIT ${3*day}\nREPLY again`})).turn);
 const later=armableRetry(conversation);
 assert.ok(later);
 const chat=chatOf(conversation);
 let free=()=>{}; const ahead=chat.submitting; chat.submitting=new Promise(resolve=>{ free=resolve; });
 const held=sendTurn({conversation,text:'REPLY held behind a submit'});
 for(let tick=0;tick<5;tick++) await new Promise(resolve=>setImmediate(resolve));
 assert.equal(armRetry(conversation,later),null,'no press arms the limit the waiting message may replace');
 assert.equal(scheduledRetry(conversation),null);
 free(); await ahead;
 await endOfTurn(conversation,(await held).turn);
 assert.equal(chat.checking,0,'the hold is let go once the message is admitted');
 assert.equal(armableRetry(conversation),null);
 assert.equal(scheduledRetry(conversation),null);
});
