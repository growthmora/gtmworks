import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { askedTurn, forgetWatches, giveSignIn, giveTeamSignIn, openTurns, sendTurn, stopTurn, teamChatKey, teamSignIn, turnEvents, watchTeamChat } from '../lib/engine/turns.mjs';
import { connection, fake, KEY, onTheFakeEngine, PROFILE, until } from './conversation-turns-helpers.mjs';
import { newVault } from './fake-hermes-socket/vault.mjs';

// #5402 (ADR 0098): the box for a sign-in and for a one-time code, Hermes's own two requests, held by the Turn's holder in a private
// Conversation and by the watch in a Team chat, and what a person types handed to the Engine alone.
onTheFakeEngine();
const site='https://shop.example'; const login=JSON.stringify({identifier:'owner@example.com',password:'typed-password'});
const agent=randomUUID(); const company=randomUUID(); let bot='';
test.beforeEach(()=>{ Object.assign(fake.settings.chat.vault,newVault()); });
test.after(()=>forgetWatches());

/** Each chat: a Turn whose Agent calls the tool, and what its reader is told. */
const chats={
 async private(calls) {
  const conversation=randomUUID();
  await openTurns(connection,{conversation,session:null});
  const {turn}=await sendTurn({conversation,text:[...calls.map(action=>`CALL browser_vault {"action":"${action}"}`),'REPLY done'].join('\n')});
  return {turn,events:()=>turnEvents(conversation,0),give:(request,value)=>giveSignIn({conversation,turn,request,value}),leave:()=>{},
   ask:request=>askedTurn({conversation,turn,request}),stop:()=>stopTurn({conversation,turn})};
 },
 async team([action]) {
  forgetWatches(); fake.settings.botChats.clear(); fake.settings.boxes=()=>[`vault:${action}`]; fake.settings.reply=()=>'done';
  const post=async(path,body)=>(await fetch(`${fake.address}/p/${PROFILE}${path}`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify(body)})).json();
  bot=(await post('/api/sessions',{title:'Bot Chat'})).session.id; fake.settings.botChats.set(PROFILE,{id:bot,title:'Bot Chat'});
  const reader=watchTeamChat(connection,{agent,company});
  await until(()=>fake.settings.chat.watch.watchers(bot)===1,'the watch');
  await post('/v1/runs',{input:'Message from Mona: sign in',session_id:bot});
  return {turn:'',events:()=>turnEvents(teamChatKey(agent),0),give:(request,value)=>giveTeamSignIn(agent,{request,value},connection),leave:()=>reader.leave(),
   ask:request=>teamSignIn(agent,request,connection)?.ask??null,session:bot};
 },
};
const box=(chat,at=0)=>until(()=>chat.events().filter(event=>event.kind==='asking')[at],'the box');
const settled=chat=>chat.events().filter(event=>event.kind==='settled').map(({settled:{id:_id,...how}})=>how);
const over=chat=>until(()=>chat.events().find(event=>event.kind==='end'),'the Turn\'s end');

for(const [kind,open] of Object.entries(chats)) {
 test(`${kind}: a sign-in typed in the box reaches the Engine, the same Turn carries on, and nothing here keeps it`,async()=>{
  const chat=await open(['save_login']);
  const {ask}=await box(chat);
  assert.deepEqual({...ask,id:''},{id:'',kind:'signIn',want:'login',site,origin:site});
  assert.deepEqual(chat.ask(ask.id),ask);
  assert.deepEqual(await chat.give(ask.id,login),{state:'given'});
  assert.equal((await over(chat)).outcome,'done');
  assert.deepEqual(fake.settings.chat.vault.items.map(({origin,name,password})=>[origin,name,password]),[[site,'owner@example.com','typed-password']]);
  assert.deepEqual(settled(chat),[{kind:'signIn',given:true}]);
  assert.doesNotMatch(JSON.stringify(chat.events()),/typed-password|owner@example/);
  assert.deepEqual(await chat.give(ask.id,login),{state:'gone'},'a second press sends nothing'); assert.equal(chat.ask(ask.id),null);
  chat.leave();
 });

 test(`${kind}: a code reaches the page once`,async()=>{
  const chat=await open(['enter_code']); const {ask}=await box(chat);
  assert.deepEqual({...ask,id:''},{id:'',kind:'signIn',want:'code',site:'shop.example',origin:''});
  const [one,two]=await Promise.all([chat.give(ask.id,'428193'),chat.give(ask.id,'428193')]);
  assert.deepEqual([one.state,two.state].sort(),['given','taken']);
  await over(chat); assert.deepEqual(fake.settings.chat.vault.codes,['428193']);
  assert.doesNotMatch(JSON.stringify(chat.events()),/428193/); chat.leave();
 });

 test(`${kind}: "Not now" lets the Turn go on, and the reader is told so`,async()=>{
  const chat=await open(['save_login','save_login','enter_code']); const {ask}=await box(chat);
  assert.deepEqual(await chat.give(ask.id,''),{state:'given'});
  assert.equal((await over(chat)).outcome,'done');
  assert.deepEqual(settled(chat),[{kind:'signIn',declined:true}]);
  assert.equal(chat.events().filter(event=>event.kind==='asking').length,1,'the Agent asks once in a Turn'); chat.leave();
 });

 test(`${kind}: a box whose time ended says so, and a press on it sends nothing`,async()=>{
  fake.settings.chat.vault.timeout=60;
  const chat=await open(['save_login']); const {ask}=await box(chat);
  assert.equal((await over(chat)).outcome,'done');
  assert.deepEqual(settled(chat),[{kind:'signIn',late:true}]);
  assert.deepEqual(await chat.give(ask.id,login),{state:'gone'}); assert.deepEqual(fake.settings.chat.vault.items,[]); chat.leave();
 });
}

test('a request of another Turn, another Conversation or another kind is gone, and a stop closes the box',async()=>{
 const chat=await chats.private(['save_login']); const {ask}=await box(chat);
 for(const wrong of [{conversation:randomUUID(),turn:chat.turn,request:ask.id}]) assert.deepEqual(await giveSignIn({...wrong,value:login}),{state:'gone'});
 assert.deepEqual(await chat.give('srq-000000000000',login),{state:'gone'});
 await chat.stop(); await over(chat);
 assert.deepEqual(settled(chat),[{kind:'signIn',closed:true}]); assert.deepEqual(await chat.give(ask.id,login),{state:'gone'});
 assert.deepEqual(fake.settings.chat.vault.items,[]);
});

test('a socket that dropped while the box waits: a press is told it was not sent, and the box is still there once it is back',async()=>{
 const chat=await chats.private(['save_login']); const {ask}=await box(chat);
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(async()=>(await chat.give(ask.id,login)).state==='given','the press to land');
 assert.equal((await over(chat)).outcome,'done'); assert.equal(fake.settings.chat.vault.items.length,1);
});

test('an Engine that starts again while the box waits ends it, and the Turn does not wait on it',async()=>{
 const chat=await chats.private(['save_login']); const {ask}=await box(chat);
 fake.settings.chat.restart();
 await until(()=>settled(chat).length,'the box to close');
 assert.deepEqual(settled(chat),[{kind:'signIn',closed:true}]); assert.deepEqual(await chat.give(ask.id,login),{state:'gone'});
});

test('a Team chat opened while the box waits draws it, though the page that asked is closed',async()=>{
 const chat=await chats.team(['save_login']); const {ask}=await box(chat);
 chat.leave(); forgetWatches();
 const reader=watchTeamChat(connection,{agent,company});
 const again={...chat,events:()=>turnEvents(teamChatKey(agent),0)};
 assert.deepEqual((await box(again)).ask,ask);
 assert.deepEqual(await chat.give(ask.id,login),{state:'given'}); await over(again); reader.leave();
 assert.equal(teamSignIn(agent,ask.id,connection),null);
});
