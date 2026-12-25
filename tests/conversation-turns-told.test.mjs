import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { teller } from '../lib/engine/turns/told.mjs';
import { answerTurn, chooseTurn, openTurn, openTurns, recoverTurns, rerunTurn, runSide, sendTurn, steerTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, ended, liveOf, asking, guarded, onTheFakeEngine, restartHolder } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs) on the Hermes wire fake. #5081: a person is told once when the Turn their message
// started ends or waits for them, and never of one no person started here. What is sent, and to whom, is proved by
// tests/agent-answer-push.test.mjs; here the push's place hears what it is asked to tell.

onTheFakeEngine();
const company=randomUUID(), agent=randomUUID(), sara=randomUUID(), omar=randomUUID(), of={company,agent};
/** @type {any[]} */
const heard=[];
beforeEach(()=>{ heard.length=0; teller.tell=async what=>{ heard.push(what); return 1; }; });
const said=conversation=>heard.filter(one=>one.conversation===conversation).map(one=>`${one.person===sara?'sara':one.person===omar?'omar':one.person} ${one.what}`);
const opened=async()=>{ const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null,of}); return {conversation,session}; };

test('a reply that ended is told once to the person whose message it answers, with the Agent and the Conversation and nothing of what was said',async()=>{
 const {conversation}=await opened();
 await sendTurn({conversation,person:sara,text:'REPLY the plan is ready'});
 await ended(conversation);
 assert.deepEqual(heard,[{company,agent,person:sara,conversation,what:'answered'}]);
});

test('each of two people who wrote is told of their own, a message queued behind the other\'s Turn too',async()=>{
 const {conversation,session}=await opened();
 const first=await sendTurn({conversation,person:sara,text:'DELAY 1\nREPLY one'});
 await until(()=>openTurn(conversation)===first.turn,'the Turn to open');
 assert.equal((await sendTurn({conversation,person:omar,text:'REPLY two'})).state,'queued');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(said(conversation),['sara answered','omar answered']);
});

test('a question and a permission request are told once each, however they are answered, and then the reply',async()=>{
 const {conversation}=await opened();
 const asks=await sendTurn({conversation,person:sara,text:'CALL clarify {"questions":[{"question":"Which plan?","choices":["Starter","Team"]}]}\nREPLY noted'});
 const {ask}=await asking(conversation,'question');
 assert.deepEqual(said(conversation),['sara waits']);
 assert.equal(await answerTurn({conversation,turn:asks.turn,request:ask.id,answers:['Team']}),'answered');
 await ended(conversation);
 assert.deepEqual(said(conversation),['sara waits','sara answered']);
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 const guards=await sendTurn({conversation,person:sara,text:'CALL publish {}\nREPLY published'});
 const permission=await asking(conversation,'permission');
 assert.deepEqual(said(conversation).slice(2),['sara waits']);
 assert.equal(await chooseTurn({conversation,turn:guards.turn,request:permission.ask.id,choice:'once'}),'answered');
 await ended(conversation,2);
 assert.deepEqual(said(conversation).slice(2),['sara waits','sara answered']);
});

test('a request asked back after the socket dropped is told once',async()=>{
 const {conversation}=await opened();
 await sendTurn({conversation,person:sara,text:'CALL clarify {"questions":[{"question":"Which plan?"}]}\nREPLY noted'});
 await asking(conversation,'question');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to drop');
 await until(()=>fake.settings.chat.sockets.size>0,'the socket opened again');
 const {ask}=await asking(conversation,'question');
 await until(async()=>await answerTurn({conversation,turn:openTurn(conversation),request:ask.id,answers:['Team']})==='answered','the answer to be taken');
 await ended(conversation);
 assert.deepEqual(said(conversation),['sara waits','sara answered']);
});

test('a Turn the person stopped is told to nobody, a message queued behind it neither; one that failed says it could not finish',async()=>{
 const {conversation}=await opened();
 const first=await sendTurn({conversation,person:sara,text:'DELAY 1\nREPLY never'});
 await until(()=>openTurn(conversation)===first.turn,'the Turn to open');
 await sendTurn({conversation,person:sara,text:'REPLY queued'});
 await stopTurn({conversation});
 await ended(conversation,2);
 assert.deepEqual(said(conversation),[]);
 await sendTurn({conversation,person:sara,text:'ERROR 401 no key'});
 await ended(conversation,3);
 assert.deepEqual(said(conversation),['sara failed']);
});

test('a Turn a rate limit ended says it could not finish, and its retry at the reset that it answered',async()=>{
 const {conversation}=await opened();
 await sendTurn({conversation,person:sara,text:'LIMIT 1\nREPLY after the reset'});
 await until(()=>said(conversation).length===2,'the retry to end');
 assert.deepEqual(said(conversation),['sara failed','sara answered']);
});

test('a Turn run again, a steer that became the next Turn and a background task are told to the person who asked',async()=>{
 const {conversation,session}=await opened();
 await sendTurn({conversation,person:sara,text:'REPLY once'});
 await ended(conversation);
 const row=fake.settings.sessions.get(session).messages.find(each=>each.role==='user').id;
 assert.equal((await rerunTurn({conversation,person:omar,row,text:'REPLY again'})).state,'started');
 await ended(conversation,2);
 assert.deepEqual(said(conversation),['sara answered','omar answered']);
 const running=await sendTurn({conversation,person:sara,text:'DELAY 1\nREPLY answered first'});
 await until(()=>openTurn(conversation)===running.turn,'the Turn to open');
 await steerTurn({conversation,person:omar,turn:running.turn,text:'REPLY steered late'});
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>said(conversation).length===4,'both ends');
 assert.deepEqual(said(conversation).slice(2),['sara answered','omar answered']);
 const follow=randomUUID();
 assert.equal((await runSide({conversation,kind:'background',text:'REPLY in the background',follow,person:sara})).state,'background');
 await until(()=>said(follow).length,'the task to end');
 assert.deepEqual(said(follow),['sara answered']);
});

test('a Turn no person started, and one that ran while gtmworks started again, are told to nobody',async()=>{
 const {conversation,session}=await opened();
 // No writer named: what the Engine or a Routine began has none.
 await sendTurn({conversation,text:'REPLY by itself'});
 await ended(conversation);
 await sendTurn({conversation,person:sara,text:'DELAY 1\nREPLY over a restart'});
 await until(()=>liveOf(session)?.running,'the Turn to run');
 restartHolder();
 assert.equal(await recoverTurns(connection,{conversation,session,of}),true);
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.equal(turnEvents(conversation,0).findLast(event=>event.kind==='end').outcome,'done');
 assert.deepEqual(heard,[]);
});

test('a Turn the Engine cut as it restarted and runs again on its own is told once, as it ends; one it lets go says it could not finish',async()=>{
 const {conversation,session}=await opened();
 const first=await sendTurn({conversation,person:sara,text:'DELAY 1\nREPLY picked up'});
 await until(()=>openTurn(conversation)===first.turn&&liveOf(session)?.running,'the Turn to run');
 fake.settings.chat.restart();
 await until(()=>liveOf(session)?.running,'the Engine to run it again');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(said(conversation),['sara answered']);
 fake.settings.chat.autoContinue=false;
 try {
  const next=await opened();
  const cut=await sendTurn({conversation:next.conversation,person:sara,text:'DELAY 1\nREPLY never'});
  await until(()=>openTurn(next.conversation)===cut.turn&&liveOf(next.session)?.running,'the Turn to run');
  fake.settings.chat.restart();
  await ended(next.conversation);
  assert.deepEqual(said(next.conversation),['sara failed']);
 } finally { fake.settings.chat.autoContinue=true; }
});
