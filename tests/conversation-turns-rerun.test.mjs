import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurn, openTurns, rerunTurn, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, rows, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs).
// Regenerate and edit (#1504): the Conversation run again from one of the person's messages, the session cut before its
// row and the words sent as the next Turn, as Hermes Desktop does it on the pinned Engine (the probe's lines 19.x).

onTheFakeEngine();

// The Engine's row of each of the person's messages in the session, in order.
const userRowIds=session=>fake.settings.sessions.get(session).messages.filter(row=>row.role==='user').map(row=>row.row_id);
// The holder keeps the events of the last two Turns: each is waited for by its own name.
const endOf=(conversation,turn)=>until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),'the Turn to end');
async function said(conversation,text) {
 const sent=await sendTurn({conversation,text});
 await endOf(conversation,sent.turn);
 return sent;
}
async function rerun(conversation,row,text) {
 const done=await rerunTurn({conversation,row,text});
 assert.equal(done.state,'started');
 if(done.state==='started') await endOf(conversation,done.turn);
 return done;
}

test('Regenerate cuts the last reply and asks again: the session holds one reply to the message',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'first\nREPLY first answer');
 await said(conversation,'second\nREPLY second answer');
 const row=userRowIds(session).at(-1);
 const again=await rerun(conversation,row,'second\nREPLY second answer again');
 // The Engine wrote the message on a row of its own, which the page offers its actions by.
 assert.ok(again.state==='started'&&again.row!==undefined&&again.row!==row);
 assert.equal(userRowIds(session).at(-1),again.state==='started'?again.row:-1);
 assert.deepEqual(rows(session),['user REPLY first answer','assistant first answer','user REPLY second answer again','assistant second answer again']);
});

test('an edit of an earlier message goes on from the new words: what came after it is gone from the session',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 for(const words of ['one','two','three']) await said(conversation,`${words}\nREPLY reply ${words}`);
 await rerun(conversation,userRowIds(session)[1],'two, edited\nREPLY reply to the edit');
 assert.deepEqual(rows(session),['user REPLY reply one','assistant reply one','user REPLY reply to the edit','assistant reply to the edit']);
 // The model was asked with the edited words and nothing that came after them.
 assert.equal(fake.settings.sessions.get(session).messages.filter(row=>row.role==='user').some(row=>/three/.test(row.content)),false);
});

test('an edit of the first message cuts the session to nothing with the Engine\'s own consent, and goes on',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'one\nREPLY reply one');
 await said(conversation,'two\nREPLY reply two');
 await rerun(conversation,userRowIds(session)[0],'one, edited\nREPLY a new start');
 assert.deepEqual(rows(session),['user REPLY a new start','assistant a new start']);
});

test('an edit while a Turn runs stops it first, waits for its end as the Engine requires, then sends the cut: the change is kept',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'before\nREPLY done before');
 const slow=await sendTurn({conversation,text:'slow\nDELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation)===slow.turn&&userRowIds(session).length===2,'the slow Turn to run');
 await rerun(conversation,userRowIds(session)[1],'slow, edited\nREPLY after the stop');
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>event.outcome),['stopped','done']);
 assert.deepEqual(rows(session),['user REPLY done before','assistant done before','user REPLY after the stop','assistant after the stop']);
});

test('a row the session no longer holds is missing, and nothing is sent',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'one\nREPLY reply one');
 await said(conversation,'two\nREPLY reply two');
 const row=userRowIds(session)[1];
 await rerun(conversation,row,'two\nREPLY again');
 // Another tab pressed Regenerate on the same reply: its row is gone.
 assert.equal((await rerunTurn({conversation,row,text:'two\nREPLY once more'})).state,'missing');
 assert.equal(openTurn(conversation),null);
 assert.deepEqual(rows(session),['user REPLY reply one','assistant reply one','user REPLY again','assistant again']);
});

test('a row already gone stops nothing: the Turn another tab\'s rerun started runs on',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'one\nREPLY reply one');
 const row=userRowIds(session)[0];
 const first=await rerunTurn({conversation,row,text:'one\nDELAY 1\nREPLY the first rerun'});
 assert.equal(first.state,'started');
 await until(()=>openTurn(conversation)===(first.state==='started'?first.turn:''),'the first rerun to run');
 assert.equal((await rerunTurn({conversation,row,text:'one\nREPLY a stale rerun'})).state,'missing');
 assert.equal(openTurn(conversation),first.state==='started'?first.turn:'','the first rerun was not stopped');
 fake.settings.chat.release([...fake.settings.chat.live.entries()].find(([,chat])=>chat.stored===session)[0]);
 if(first.state==='started') assert.equal((await endOf(conversation,first.turn)).outcome,'done');
});

test('Regenerate never cuts a message sent after it from another tab: the row is missing, and nothing is sent',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'one\nREPLY reply one');
 const row=userRowIds(session)[0];
 await said(conversation,'two\nREPLY reply two');
 assert.equal((await rerunTurn({conversation,row,text:'one\nREPLY again',latest:true})).state,'missing');
 assert.deepEqual(rows(session),['user REPLY reply one','assistant reply one','user REPLY reply two','assistant reply two']);
});

test('a cut refused busy is sent again only after the session is read again: a message written meanwhile is never cut by Regenerate',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'one\nREPLY reply one');
 const row=userRowIds(session)[0];
 const held=fake.settings.sessions.get(session).messages;
 fake.settings.chat.busyCut=()=>{ held.push({role:'user',content:'written meanwhile',row_id:Math.max(...held.map(each=>each.row_id??0))+1}); };
 assert.equal((await rerunTurn({conversation,row,text:'one\nREPLY again',latest:true})).state,'missing');
 assert.equal(held.filter(each=>each.role==='user').map(each=>each.content.split('\n').at(-1)).join('|'),'REPLY reply one|written meanwhile');
});

test('a busy retry whose row is gone stops nothing: another client\'s Turn runs on',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'one\nREPLY reply one');
 const row=userRowIds(session)[0];
 const live=liveOf(session);
 const held=fake.settings.sessions.get(session).messages;
 fake.settings.chat.busyCut=chat=>{
  fake.settings.chat.begin(chat,'meanwhile\nDELAY 1\nREPLY meanwhile');
  held.splice(held.findIndex(each=>each.role==='user'&&each.row_id===row),1);
 };
 const interrupts=fake.settings.chat.interrupts;
 assert.equal((await rerunTurn({conversation,row,text:'one\nREPLY again'})).state,'missing');
 assert.equal(live.running,true,'the Turn another client began runs on');
 assert.notEqual(openTurn(conversation),null,'the Turn is still the Conversation\'s');
 assert.equal(fake.settings.chat.interrupts,interrupts,'no stop was sent');
 fake.settings.chat.release(live.live);
 await until(()=>!live.running,'the Turn to end');
});

test('an edit refused busy is sent again once the session is read again, and goes on from its words',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await said(conversation,'one\nREPLY reply one');
 await said(conversation,'two\nREPLY reply two');
 fake.settings.chat.busyCut=()=>{};
 await rerun(conversation,userRowIds(session)[0],'one, edited\nREPLY after the busy');
 assert.deepEqual(rows(session),['user REPLY after the busy','assistant after the busy']);
});

test('a Conversation this process has not opened is not open',async()=>{
 assert.deepEqual(await rerunTurn({conversation:randomUUID(),row:1,text:'words'}),{state:'notOpen'});
});

// #4482: who wrote the message is kept beside its new row and uid, which a cut's answer may not come to tell.
for(const lost of [false,true]) {
 test(`a message run again tells its row and then its uid to the one that keeps who wrote it${lost?', when its answer is lost':''} (#4482)`,async()=>{
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  await said(conversation,'one\nREPLY reply one');
  const told=[]; fake.settings.chat.dropOnSubmit=lost;
  const done=await rerunTurn({conversation,row:userRowIds(session)[0],text:'one, edited\nDELAY 1\nREPLY again',onRow:(row,uid)=>told.push([row,uid])});
  assert.equal(done.state,'started'); assert.equal(done.row===undefined,lost);
  const now=()=>fake.settings.sessions.get(session).messages.find(row=>row.role==='user');
  await until(()=>told.some(([,uid])=>uid),'the uid to be told');
  assert.deepEqual(told.at(0),[now().id,undefined]); assert.deepEqual(told.at(-1),[now().id,now().message_uid]);
  await until(()=>fake.settings.chat.release(liveOf(session).live),'the Turn\'s hold');
  await endOf(conversation,done.turn);
 });
}
