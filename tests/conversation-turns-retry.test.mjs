import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { letRetryGo, openTurn, openTurns, scheduledRetry, sendTurn, stopTurn, turnEvents, turnRows } from '../lib/engine/turns.mjs';
import { fake, connection, until, read, ended, rows, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). A
// rate limit's reset (#1493): a Turn the Engine ended for its provider's rate limit is retried at the limit's reset, as
// Hermes Desktop's Retry does: the session cut before the person's message and its words sent again.

onTheFakeEngine();

// The Turn's own end among the events kept: a message's `sent` line (#1589) may follow it, as a Turn that ends in a moment
// can end before the send's answer reaches this process.
const endOf=conversation=>turnEvents(conversation,0).findLast(event=>event.kind==='end');

test('a Turn a rate limit ended is retried at the limit\'s reset as the same message, and says when',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY first'});
 await ended(conversation);
 const sent=await sendTurn({conversation,text:'LIMIT 1\nREPLY after the reset'});
 const endOfTurn=turn=>until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),`the end of ${turn}`);
 const failed=await endOfTurn(sent.turn);
 assert.equal(failed.outcome,'failed');
 assert.equal(failed.cause,'rateLimit');
 // The person's row, which the Engine's end names, and the reset it named: the retry is sent then, under a name of its
 // own, which is the Conversation's open Turn until it begins.
 const person=fake.settings.sessions.get(session).messages.find(each=>each.role==='user'&&each.content.endsWith('after the reset')).row_id;
 assert.equal(failed.row,person);
 assert.ok(failed.retry.at===failed.resetsAt&&failed.resetsAt>Date.now()-2000);
 assert.equal(openTurn(conversation),failed.retry.turn);
 assert.deepEqual(scheduledRetry(conversation),{turn:failed.retry.turn,at:failed.retry.at});
 await endOfTurn(failed.retry.turn);
 assert.deepEqual(read(conversation),['turn','end failed','turn','after ','the ','reset','end done']);
 assert.equal(scheduledRetry(conversation),null);
 assert.equal(openTurn(conversation),null);
 // The failed try is gone from the session, and the message is there once, answered.
 assert.deepEqual(rows(session),['user REPLY first','assistant first','user REPLY after the reset','assistant after the reset']);
});

test('a rate-limited first message is retried too, the session cut to nothing before it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 1\nREPLY first try'});
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','end failed','turn','first ','try','end done']);
 assert.deepEqual(rows(session),['user REPLY first try','assistant first try']);
});

// #1953: a Node timer counts on the process's monotonic clock and can fire before Date.now() reaches its target (a
// millisecond in one of twenty, more under load); the Engine reads the reset on the wall clock and refuses a retry sent
// before it. Here every timer of half a second or more fires after half its time, so the retry's fires well before the
// reset (the holder's short waits are left alone): the retry waits out what is left of the reset, and is not refused.
test('a retry whose timer fires before the reset waits for it, so the Engine does not refuse it again (#1953)',async t=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const original=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(run,ms,...rest)=>original(run,ms>=500?ms/2:ms,...rest));
 await sendTurn({conversation,text:'LIMIT 1\nREPLY not refused at the reset'});
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','end failed','turn','not ','refused ','at ','the ','reset','end done']);
 assert.deepEqual(rows(session),['user REPLY not refused at the reset','assistant not refused at the reset']);
});

test('a message staging an image lets the scheduled retry go first, so the retry never carries its image (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 60\nREPLY never retried'});
 await ended(conversation);
 const retry=endOf(conversation).retry.turn;
 assert.equal(await letRetryGo({conversation}),true);
 const let_=endOf(conversation);
 assert.deepEqual([let_.turn,let_.outcome,let_.cause],[retry,'stopped','rateLimit']);
 assert.equal(scheduledRetry(conversation),null);
 assert.equal(await letRetryGo({conversation}),false);
});

test('Cancel stops the retry before it is sent, and leaves the person\'s message to send again',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'LIMIT 60\nREPLY never retried'});
 await ended(conversation);
 const retry=endOf(conversation).retry.turn;
 // Stop names the retry as it names any open Turn; nothing reaches the Engine.
 assert.equal(await stopTurn({conversation,turn:retry}),'stopped');
 const cancelled=endOf(conversation);
 assert.equal(cancelled.turn,retry);
 assert.equal(cancelled.outcome,'stopped');
 assert.equal(cancelled.cause,'rateLimit');
 assert.equal(openTurn(conversation),null);
 assert.equal(scheduledRetry(conversation),null);
 assert.equal(await stopTurn({conversation,turn:retry}),'notRunning');
 assert.deepEqual(rows(session),['user REPLY never retried','assistant(failed_turn) Your request was not processed. Send it again if you still want me to carry it out.']);
 // The message is sent again by the person, as a new Turn, and only that one runs.
 const again=await sendTurn({conversation,text:'REPLY sent again'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===again.turn),'the message sent again to end');
 assert.deepEqual(read(conversation),['turn','end failed','end stopped','turn','sent ','again','end done']);
 assert.equal(turnEvents(conversation,0)[0].turn,sent.turn);
});

test('a message sent or a Cancel while the retry reads the session lets it go: it cuts nothing and sends nothing',async()=>{
 for(const act of ['send','cancel']) {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  // Each its own words: the fake model keeps a limit's reset by the message's text.
  await sendTurn({conversation,text:`LIMIT 1\nREPLY the retry of a ${act}`});
  await ended(conversation);
  const retry=endOf(conversation).retry.turn;
  // The reset comes and the retry reads the session's history; it is held there while the person acts.
  let release=()=>{}; let reading=false;
  fake.settings.chat.beforeHistory=()=>{ reading=true; return new Promise(resolve=>{ release=resolve; }); };
  await until(()=>reading,'the retry to read the session');
  const next=act==='send'?await sendTurn({conversation,text:'REPLY the next one'}):null;
  if(act==='cancel') assert.equal(await stopTurn({conversation,turn:retry}),'stopped');
  // The retry's end is read as it comes: the holder keeps the last two Turns' events.
  const letGo=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===retry);
  assert.equal(letGo?.outcome,'stopped',act);
  if(next) await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===next.turn),'the next message to end');
  // The held read is answered; a send after it reaches the holder's socket after that answer, so once its Turn has
  // ended the retry has gone on from the read: it cut and sent, or let go.
  const answered=fake.settings.chat.historiesAnswered;
  release();
  await until(()=>fake.settings.chat.historiesAnswered>answered,'the held read to be answered');
  const after=await sendTurn({conversation,text:'REPLY after the read'});
  await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===after.turn),'the send after the read to end');
  assert.equal(scheduledRetry(conversation),null);
  assert.deepEqual(rows(session),[`user REPLY the retry of a ${act}`,'assistant(failed_turn) Your request was not processed. Send it again if you still want me to carry it out.',
   ...(next?['user REPLY the next one','assistant the next one']:[]),'user REPLY after the read','assistant after the read'],act);
 }
});

test('a retry whose answer is lost is taken as sent, never sent again, and its Turn keeps its name',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 1\nDELAY 1\nREPLY taken at the reset'});
 await ended(conversation);
 const retry=endOf(conversation).retry.turn;
 // The socket drops as the retry's cut is sent: the Engine took it, and plays its Turn back once the socket is open again.
 // Its Turn is held until the holder has read its row, as a Turn that runs a while is.
 fake.settings.chat.dropOnSubmit=true;
 // The cut is sent at the reset, after the retry reads the session: its own wait, apart from the Turn's.
 await until(()=>!fake.settings.chat.dropOnSubmit,'the retry\'s cut to reach the Engine');
 const live=()=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===session);
 await until(()=>live()?.running&&openTurn(conversation)===retry,'the retry\'s Turn to begin');
 // The row the cut gave the person's words: the Turn's start reads it by them once the socket is back, and the Turn
 // open names it. Reads of the session's history the socket's return makes too are not counted for it.
 const person=fake.settings.sessions.get(session).messages.find(row=>row.role==='user').row_id;
 await until(()=>turnRows(conversation).includes(person),'the Turn\'s start to read its row');
 fake.settings.chat.release(live().live);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===retry),'the retry to end');
 const end=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===retry);
 assert.equal(end.outcome,'done');
 assert.deepEqual(rows(session),['user REPLY taken at the reset','assistant taken at the reset']);
 // Its Turn's start read the new row by its words, as a queued send's does: the row its answer would have named.
 assert.equal(end.row,person);
});

test('a retry the socket drops before its cut ends failed by the person\'s row, which is offered again',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 1\nREPLY never cut'});
 await ended(conversation);
 const first=endOf(conversation);
 fake.settings.chat.beforeHistory=ws=>{ ws.terminate(); };
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===first.retry.turn),'the retry to end');
 const end=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===first.retry.turn);
 assert.equal(end.outcome,'failed');
 assert.equal(end.cause,'rateLimit');
 assert.equal(end.row,first.row);
 assert.deepEqual(rows(session),['user REPLY never cut','assistant(failed_turn) Your request was not processed. Send it again if you still want me to carry it out.']);
});

test('a retry a rate limit ends again is not retried once more: the person sends it again, or not',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const text='LIMIT 1\nREPLY limited twice';
 await sendTurn({conversation,text});
 await ended(conversation);
 const retry=endOf(conversation).retry.turn;
 // The provider's limit holds past the first reset: the fake model refuses the retry too.
 fake.settings.chat.limits.set(text,Math.ceil(Date.now()/1000)+60);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===retry),'the retry to end');
 const end=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===retry);
 assert.equal(end.outcome,'failed');
 assert.equal(end.cause,'rateLimit');
 assert.equal(end.retry,undefined);
 assert.equal(scheduledRetry(conversation),null);
});

test('a retry whose message is no longer the session\'s last cuts nothing: it ends failed by the person\'s row',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 2\nREPLY not cut over'});
 await ended(conversation);
 const first=endOf(conversation);
 // A message the session gained another way while the retry waited (a Run on the same session, as the probe's 7.6 runs
 // one): the cut before the person's row would take it too.
 const live=[...fake.settings.chat.live.values()].find(chat=>chat.stored===session);
 fake.settings.chat.begin(live,'REPLY from elsewhere');
 await until(()=>rows(session).includes('assistant from elsewhere'),'the other message to be answered');
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===first.retry.turn),'the retry to end');
 const end=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===first.retry.turn);
 assert.equal(end.outcome,'failed');
 assert.equal(end.row,first.row);
 assert.deepEqual(rows(session).slice(-2),['user REPLY from elsewhere','assistant from elsewhere']);
});

test('a message sent while a retry waits lets the retry go: the new message is the Conversation\'s next Turn',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 60\nREPLY never retried'});
 await ended(conversation);
 const retry=endOf(conversation).retry.turn;
 const next=await sendTurn({conversation,text:'REPLY the next one'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===next.turn),'the next message to end');
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn===retry?'retry':event.turn===next.turn?'next':'failed',event.outcome]),
  [['failed','failed'],['retry','stopped'],['next','done']]);
 assert.equal(scheduledRetry(conversation),null);
});
