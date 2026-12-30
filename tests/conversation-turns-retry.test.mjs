import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readRowsBack } from '../lib/engine/sessions.mjs';
import { retryWriter } from '../lib/engine/turns/retry.mjs';
import { linkOf } from '../lib/engine/turns/socket.mjs';
import { actOnGoal, cancelScheduledRetry, runCommand, letRetryGo, openTurn, openTurns, rerunTurn, scheduledRetry, sendTurn, stopTurn, turnEvents, turnRows } from '../lib/engine/turns.mjs';
import { fake, connection, until, read, ended, rows, liveOf, writerRecords, onTheFakeEngine, KEY, PROFILE } from './conversation-turns-helpers.mjs';
import { recordConversationWriter } from '../lib/conversation-writers.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { fakeHermes } from './fake-hermes.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). A
// rate limit's reset (#1493): a Turn the Engine ended for its provider's rate limit is retried at the limit's reset, as
// Hermes Desktop's Retry does: the session cut before the person's message and its words sent again.

onTheFakeEngine();

// The Turn's own end among the events kept: a message's `sent` line (#1589) may follow it, as a Turn that ends in a moment
// can end before the send's answer reaches this process.
const endOf=conversation=>turnEvents(conversation,0).findLast(event=>event.kind==='end');

// The socket drops while the session is read, which is read apart from it (#5444): the read is answered once the drop is heard.
const dropped=ws=>{ const link=linkOf(connection); ws.terminate(); return until(()=>link.socket===null,'the drop to be heard'); };
// The retry's read has been answered, and this process has gone on from it: two reads of its own, asked after it, are too.
const wentOn=async session=>{ for(let read=0;read<2;read++) assert.equal((await readRowsBack({...connection,profile:PROFILE},session,()=>true)).state,'found'); };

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

test('a rate limit\'s end line carries its own Turn\'s send key, not the scheduled retry\'s (#2755)',async()=>{
 const conversation=randomUUID(); const key=`send-${randomUUID()}`;
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY first'});
 await ended(conversation);
 const sent=await sendTurn({conversation,text:'LIMIT 1\nREPLY keyed after the reset',key});
 await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn&&event.retry),'the limited end, its retry scheduled');
 const lines=[]; for await(const line of turnLines(conversation,AbortSignal.timeout(10000),[],{mine:sent.turn})) { lines.push(line); if(line.end==='ended'&&line.run===sent.turn) break; }
 const end=lines.find(line=>line.end==='ended'&&line.run===sent.turn);
 assert.ok(end?.retry,'the end names the retry');
 assert.equal(end.key,key);
 await ended(conversation,2);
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
  fake.settings.chat.beforeRows=()=>{ reading=true; return new Promise(resolve=>{ release=resolve; }); };
  await until(()=>reading,'the retry to read the session');
  const next=act==='send'?await sendTurn({conversation,text:'REPLY the next one'}):null;
  if(act==='cancel') assert.equal(await stopTurn({conversation,turn:retry}),'stopped');
  // The retry's end is read as it comes: the holder keeps the last two Turns' events.
  const letGo=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===retry);
  assert.equal(letGo?.outcome,'stopped',act);
  if(next) await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===next.turn),'the next message to end');
  // The held read is answered; the retry goes on from it, and cuts and sends, or lets go, on the holder's
  // socket before a send after it, so once that one's Turn has ended nothing of the retry is to come.
  const answered=fake.settings.chat.rowsAnswered;
  release();
  await until(()=>fake.settings.chat.rowsAnswered>answered,'the held read to be answered');
  await wentOn(session);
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
 fake.settings.chat.beforeRows=dropped;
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

// Regenerate and its typed /retry (#1504, #1509) while a retry waits for its reset (#1931): the retry is held while the
// Regenerate reads the session and sends its cut, let go only once the Engine has taken the cut.
const userRowOf=(session,text)=>fake.settings.sessions.get(session).messages.find(each=>each.role==='user'&&each.content===text).row_id;
const endsOf=(conversation,turn)=>turnEvents(conversation,0).filter(event=>event.kind==='end'&&event.turn===turn);

// #4197: the message that would replace the retry never went, so the person's earlier one is still retried as they were told.
test('a message the Engine refuses, or that never reaches it, leaves the retry scheduled, and the retry goes at its reset',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'LIMIT 2\nREPLY after the reset'});
 const failed=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn),'the limited end');
 // The Engine refuses the next message: it does not know the live session for a moment.
 const live=[...fake.settings.chat.live.values()].find(chat=>chat.stored===session);
 fake.settings.chat.live.delete(live.live);
 assert.deepEqual(await sendTurn({conversation,text:'REPLY refused'}),{state:'unreachable'});
 fake.settings.chat.live.set(live.live,live);
 assert.deepEqual(scheduledRetry(conversation),{turn:failed.retry.turn,at:failed.retry.at});
 assert.equal(openTurn(conversation),failed.retry.turn);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===failed.retry.turn&&event.outcome==='done'),'the retry to end done');
 assert.deepEqual(rows(session),['user REPLY after the reset','assistant after the reset']);
});

test('a deleted Conversation\'s retry is let go: nothing is sent at the reset (#4197)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'LIMIT 1\nREPLY never'});
 await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn&&event.retry),'the retry scheduled');
 const submitted=fake.settings.chat.submitted.length;
 cancelScheduledRetry(conversation);
 assert.equal(scheduledRetry(conversation),null); assert.equal(openTurn(conversation),null);
 await new Promise(resolve=>setTimeout(resolve,2300));
 assert.equal(fake.settings.chat.submitted.length,submitted);
});

test('a Regenerate that starts no Turn leaves the retry scheduled, and the retry fires once at its reset (#1931)',async()=>{
 for(const answer of ['missing','unreachable','refused']) {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  await sendTurn({conversation,text:`REPLY one ${answer}`});
  await ended(conversation);
  await sendTurn({conversation,text:`LIMIT 1\nREPLY limited ${answer}`});
  await ended(conversation,2);
  const scheduled=scheduledRetry(conversation);
  assert.ok(scheduled,answer);
  // missing: Regenerate on a message that is no longer the last; unreachable: the socket drops under its read of the
  // session; refused: the Engine refuses its cut.
  if(answer==='unreachable') fake.settings.chat.beforeRows=dropped;
  if(answer==='refused') fake.settings.chat.refuseCut=-32603;
  const row=answer==='missing'?userRowOf(session,`REPLY one ${answer}`):userRowOf(session,`LIMIT 1\nREPLY limited ${answer}`);
  const rerun=await rerunTurn({conversation,row,text:`REPLY regenerated ${answer}`,latest:true});
  assert.equal(rerun.state,answer==='missing'?'missing':'unreachable',answer);
  assert.deepEqual(scheduledRetry(conversation),scheduled,answer);
  assert.equal(openTurn(conversation),scheduled?.turn,answer);
  await until(()=>endsOf(conversation,scheduled?.turn).length,'the retry to end');
  assert.deepEqual(endsOf(conversation,scheduled?.turn).map(event=>event.outcome),['done'],answer);
  assert.equal(turnEvents(conversation,0).filter(event=>event.kind==='turn'&&event.turn===scheduled?.turn).length,1,answer);
  assert.deepEqual(rows(session),[`user REPLY one ${answer}`,`assistant one ${answer}`,`user REPLY limited ${answer}`,`assistant limited ${answer}`],answer);
 }
});

test('a Regenerate that starts its Turn ends the retry stopped, and the retry never fires (#1931)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 1\nREPLY limited'});
 await ended(conversation);
 const {turn:retry,at}=endOf(conversation).retry;
 const rerun=await rerunTurn({conversation,row:userRowOf(session,'LIMIT 1\nREPLY limited'),text:'REPLY regenerated',latest:true});
 assert.equal(rerun.state,'started');
 assert.equal(scheduledRetry(conversation),null);
 if(rerun.state==='started') await until(()=>endsOf(conversation,rerun.turn).length,'the Regenerate to end');
 assert.deepEqual(endsOf(conversation,retry).map(event=>[event.outcome,event.cause]),[['stopped','rateLimit']]);
 // Past the reset, and the second the Engine is given to settle it (#1953): the retry never ran.
 await until(()=>Date.now()>at+1300,'the retry\'s reset to pass');
 assert.equal(turnEvents(conversation,0).some(event=>event.kind==='turn'&&event.turn===retry),false);
 assert.deepEqual(rows(session),['user REPLY regenerated','assistant regenerated']);
});

test('the retry cannot fire while a Regenerate reads the session, and fires at once after it when its reset passed (#1931)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY one'});
 await ended(conversation);
 await sendTurn({conversation,text:'LIMIT 1\nREPLY limited, held'});
 await ended(conversation,2);
 const scheduled=scheduledRetry(conversation);
 assert.ok(scheduled);
 // The Regenerate's read of the session is held past the retry's reset.
 let release=()=>{}; let reading=false;
 fake.settings.chat.beforeRows=()=>{ reading=true; return new Promise(resolve=>{ release=resolve; }); };
 const rerun=rerunTurn({conversation,row:userRowOf(session,'REPLY one'),text:'REPLY regenerated',latest:true});
 await until(()=>reading,'the Regenerate to read the session');
 const submitted=fake.settings.chat.submitted.length;
 await until(()=>Date.now()>(scheduled?.at??0)+1300,'the retry\'s reset to pass');
 assert.equal(fake.settings.chat.submitted.length,submitted);
 assert.deepEqual(scheduledRetry(conversation),scheduled);
 assert.equal(endsOf(conversation,scheduled?.turn).length,0);
 release();
 assert.equal((await rerun).state,'missing');
 await until(()=>endsOf(conversation,scheduled?.turn).length,'the retry to end');
 assert.deepEqual(endsOf(conversation,scheduled?.turn).map(event=>event.outcome),['done']);
 assert.deepEqual(rows(session),['user REPLY one','assistant one','user REPLY limited, held','assistant limited, held']);
});

test('a fire already reading the session when a Regenerate begins goes no further: the retry runs once, after it (#1931)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY one, in flight'});
 await ended(conversation);
 await sendTurn({conversation,text:'LIMIT 1\nREPLY limited, in flight'});
 await ended(conversation,2);
 const scheduled=scheduledRetry(conversation);
 assert.ok(scheduled);
 // The reset comes and the retry's read of the session is held there while the Regenerate checks and starts nothing.
 let release=()=>{}; let reading=false;
 fake.settings.chat.beforeRows=()=>{ reading=true; return new Promise(resolve=>{ release=resolve; }); };
 await until(()=>reading,'the retry to read the session');
 assert.equal((await rerunTurn({conversation,row:userRowOf(session,'REPLY one, in flight'),text:'REPLY regenerated',latest:true})).state,'missing');
 await until(()=>endsOf(conversation,scheduled?.turn).length,'the retry to end');
 const answered=fake.settings.chat.rowsAnswered;
 release();
 await until(()=>fake.settings.chat.rowsAnswered>answered,'the held read to be answered');
 await wentOn(session);
 const after=await sendTurn({conversation,text:'REPLY after the read, in flight'});
 await until(()=>endsOf(conversation,after.state==='started'?after.turn:'').length,'the send after the read to end');
 assert.deepEqual(endsOf(conversation,scheduled?.turn).map(event=>event.outcome),['done']);
 assert.equal(fake.settings.chat.submitted.filter(each=>each.text==='LIMIT 1\nREPLY limited, in flight').length,2);
 assert.deepEqual(rows(session),['user REPLY one, in flight','assistant one, in flight','user REPLY limited, in flight','assistant limited, in flight','user REPLY after the read, in flight','assistant after the read, in flight']);
});

test('a fire begun before a hold whose read then fails lets go of nothing: the retry sent since runs on (#1931, CodeRabbit)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY one, stale'});
 await ended(conversation);
 await sendTurn({conversation,text:'LIMIT 1\nREPLY limited, stale'});
 await ended(conversation,2);
 const scheduled=scheduledRetry(conversation);
 assert.ok(scheduled);
 // The first fire's read is held, and refused right after the retry's next fire has sent its cut, before its Turn begins.
 // Refused as the cut reaches the Engine, which answers the cut a little later: the refusal reaches the holder first.
 let refuse=()=>{}; let reading=false;
 fake.settings.chat.beforeRows=(_ws,fail)=>{ reading=true; return new Promise(resolve=>{ refuse=()=>{ fail(-32603,'rows refused'); resolve('answered'); }; }); };
 await until(()=>reading,'the retry to read the session');
 fake.settings.chat.beforeSubmit=()=>{ refuse(); return new Promise(resolve=>setTimeout(resolve,50)); };
 assert.equal((await rerunTurn({conversation,row:userRowOf(session,'REPLY one, stale'),text:'REPLY regenerated',latest:true})).state,'missing');
 await until(()=>endsOf(conversation,scheduled?.turn).length,'the retry to end');
 await wentOn(session);
 assert.deepEqual(endsOf(conversation,scheduled?.turn).map(event=>event.outcome),['done']);
 assert.deepEqual(rows(session),['user REPLY one, stale','assistant one, stale','user REPLY limited, stale','assistant limited, stale']);
});

test('a retry held while the Conversation opens on another link is ended on the chat that holds it now (#1931, CodeRabbit)',async t=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 1\nREPLY limited, reopened'});
 await ended(conversation);
 const scheduled=scheduledRetry(conversation);
 assert.ok(scheduled);
 // The Regenerate reads the session on this link and holds the retry there; the Conversation is opened on another link
 // meanwhile, and its new chat carries the held retry.
 let release=()=>{}; let reading=false;
 fake.settings.chat.beforeRows=()=>{ reading=true; return new Promise(resolve=>{ release=resolve; }); };
 const rerun=rerunTurn({conversation,row:userRowOf(session,'LIMIT 1\nREPLY limited, reopened'),text:'REPLY regenerated',latest:true});
 await until(()=>reading,'the Regenerate to read the session');
 const other=await fakeHermes();
 t.after(()=>other.close());
 other.settings.profiles.set(PROFILE,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 const reopened=await openTurns({address:other.address,managementAddress:other.managementAddress,key:KEY,profile:PROFILE},{conversation,session:null});
 assert.equal(reopened.state,'open');
 assert.deepEqual(scheduledRetry(conversation),scheduled);
 release();
 assert.equal((await rerun).state,'started');
 // The retry ended once the Engine took the cut is the new chat's: it is no longer scheduled, and its Turn ended stopped.
 assert.equal(scheduledRetry(conversation),null);
 assert.deepEqual(endsOf(conversation,scheduled?.turn).map(event=>[event.outcome,event.cause]),[['stopped','rateLimit']]);
});

// #4324: the wait can outlast the writer's right to send. The database answers whether they still may, by the rule a send
// passes (supabase/tests/retry_writer.sql); here it is a Company of one Member, asked as the retry asks it.
const company=()=>{
 const member={role:'contributor',removed:false,sees:true}; const asked=[];
 retryWriter.maySend=async at=>{ asked.push(at); return member.role!=='viewer'&&!member.removed&&member.sees; };
 return {member,asked};
};
const limited=async words=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:`LIMIT 1\nREPLY ${words}`});
 const {retry,row,resetsAt}=await until(()=>endsOf(conversation,sent.turn).find(event=>event.retry),'the retry scheduled');
 return {conversation,session,retry,row,resetsAt,submitted:fake.settings.chat.submitted.length};
};

for(const [who,change] of /** @type {[string,object][]} */([['became a Viewer',{role:'viewer'}],['was removed from the Company',{removed:true}],['no longer sees the Agent',{sees:false}]])) {
 test(`a retry whose writer ${who} while it waited is not sent: it ends stopped, as Cancel ends it (#4324)`,async()=>{
  const {member,asked}=company();
  const {conversation,session,retry,row,submitted}=await limited(`never, ${who}`);
  Object.assign(member,change);
  const end=await until(()=>endsOf(conversation,retry.turn)[0],'the retry to end');
  assert.deepEqual([end.outcome,end.cause,end.row],['stopped','rateLimit',row]);
  // Asked by the message's row and its own uid (#4482), which finds its writer when the Engine wrote it on another row since.
  assert.deepEqual(asked,[{conversation,row,uid:fake.settings.sessions.get(session).messages.find(each=>each.id===row).message_uid}]);
  assert.equal(fake.settings.chat.submitted.length,submitted,'no prompt.submit is made');
  assert.equal(scheduledRetry(conversation),null); assert.equal(openTurn(conversation),null);
  assert.equal(rows(session)[0],`user REPLY never, ${who}`);
 });
}

test('a retry whose writer may still send is answered; one whose right cannot be read is not sent and keeps its limit (#4324)',async()=>{
 company();
 const same=await limited('as today');
 assert.equal((await until(()=>endsOf(same.conversation,same.retry.turn)[0],'the retry to end')).outcome,'done');
 assert.deepEqual(rows(same.session),['user REPLY as today','assistant as today']);
 retryWriter.maySend=async()=>null;
 const unread=await limited('not read');
 const end=await until(()=>endsOf(unread.conversation,unread.retry.turn)[0],'the retry to end');
 assert.deepEqual([end.outcome,end.cause,end.resetsAt,end.row],['failed','rateLimit',unread.resetsAt,unread.row]);
 assert.equal(fake.settings.chat.submitted.length,unread.submitted);
});

test('a message sent while the retry asks about its writer lets the retry go: only the message is sent (#4324)',async()=>{
 /** @type {(may:boolean)=>void} */ let answer; let asking=false;
 retryWriter.maySend=()=>{ asking=true; return new Promise(resolve=>{ answer=resolve; }); };
 const {conversation,session,retry}=await limited('replaced');
 await until(()=>asking,'the retry to ask');
 const next=await sendTurn({conversation,text:'REPLY the next one'});
 await until(()=>endsOf(conversation,next.state==='started'?next.turn:'').length,'the next message to end');
 // Read as it comes: the holder keeps the last two Turns' events.
 assert.deepEqual(endsOf(conversation,retry.turn).map(event=>event.outcome),['stopped']);
 answer(true);
 await sendTurn({conversation,text:'REPLY after the answer'});
 await until(()=>rows(session).at(-1)==='assistant after the answer','the message after it to be answered');
 assert.deepEqual(fake.settings.chat.submitted.slice(-2).map(each=>each.text),['REPLY the next one','REPLY after the answer']);
});

// #4482: a retry sends the message again as a new one, on a new row. Who wrote it was recorded on the row the limit's Turn
// had, so the record goes with the message, or an Administrator's reads as the Conversation's owner's.
for(const lost of [false,true]) {
 test(`a message sent again at a limit's reset is still its writer's${lost?', when the retry\'s answer is lost':''} (#4482)`,async()=>{
  const writers=writerRecords(); retryWriter.moved=writers.moved;
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  const record=(person,sendKey)=>(row,uid)=>recordConversationWriter(writers.service,{company:'c',conversation,sendKey,person,row,uid});
  const first=record('the owner',randomUUID()); const before=await sendTurn({conversation,text:'REPLY hello',onRow:first}); await first(before.row);
  await until(()=>endsOf(conversation,before.turn).length,'the first Turn to end');
  const second=record('an Administrator',randomUUID()); const sent=await sendTurn({conversation,text:`LIMIT 1\nDELAY 1\nREPLY sent again${lost?', unanswered':''}`,onRow:second}); await second(sent.row);
  const {retry}=await until(()=>endsOf(conversation,sent.turn).find(event=>event.retry),'the retry scheduled');
  if(lost) { fake.settings.chat.dropOnSubmit=true; await until(()=>!fake.settings.chat.dropOnSubmit,'the retry\'s cut to reach the Engine'); }
  const people=()=>fake.settings.sessions.get(session).messages.filter(row=>row.role==='user').map(row=>[row.id,row.message_uid]);
  await until(()=>people()[1]?.[0]!==sent.row&&turnRows(conversation).includes(people()[1]?.[0]),'the retry\'s Turn to begin on its new row');
  await until(()=>writers.of(conversation)[1][2]===people()[1][1],'the record to be told the new message\'s uid');
  assert.deepEqual(writers.of(conversation),[['the owner',...people()[0]],['an Administrator',...people()[1]]]);
  fake.settings.chat.release(liveOf(session).live);
  await until(()=>endsOf(conversation,retry.turn).length,'the retry to end');
 });
}

test('a record that could not be moved leaves the retried message going (#4482)',async()=>{
 retryWriter.moved=async()=>{ throw new Error('no database'); };
 const {conversation,session,retry}=await limited('sent all the same');
 assert.equal((await until(()=>endsOf(conversation,retry.turn)[0],'the retry to end')).outcome,'done');
 assert.deepEqual(rows(session),['user REPLY sent all the same','assistant sent all the same']);
});

// A Turn the Engine began by itself is no person's message to send again: only a goal's next is, while its goal is active.
const goalNext=()=>`[Continuing toward your standing goal]\nGoal: ${randomUUID()}\nLIMIT 2\nREPLY went on`;
const liveChatOf=session=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===session);

test('a goal\'s next step a rate limit ended is retried while the goal is active, and not once the goal was cleared',async()=>{
 for(const cleared of [false,true]) {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  await runCommand({conversation,name:'/goal',arg:'write the notes'});
  await sendTurn({conversation,text:'write the notes'});
  await ended(conversation);
  const words=goalNext();
  fake.settings.chat.begin(liveChatOf(session),words);
  await until(()=>endOf(conversation)?.cause==='rateLimit','the goal\'s step to end on the limit');
  const {retry}=endOf(conversation);
  assert.ok(retry,'the retry is scheduled');
  if(cleared) assert.equal((await actOnGoal({conversation,act:'clear'})).state,'done');
  await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===retry.turn),'the retry to end');
  const end=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===retry.turn);
  assert.equal(end.outcome,cleared?'stopped':'done');
  assert.equal(rows(session).filter(row=>row.startsWith('assistant went on')).length,cleared?0:1);
 }
});

test('a Turn the Engine began with no goal active, a loop\'s run or a process\'s end, is not sent again on a limit',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY first'});
 await ended(conversation);
 fake.settings.chat.begin(liveChatOf(session),`[/loop wakeup #1, every 5m]\nRecurring task: ${randomUUID()}\nLIMIT 2`);
 await until(()=>endOf(conversation)?.cause==='rateLimit','the loop\'s run to end on the limit');
 assert.equal(endOf(conversation).retry,undefined);
 assert.equal(scheduledRetry(conversation),null);
});
