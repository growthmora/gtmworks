import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurns, sendTurn, turnEvents, teamChatKey, watchTeamChat, forgetWatches } from '../lib/engine/turns.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { heard } from '../lib/engine/turns/events.mjs';
import { packRecord, unpackRecord } from '../lib/engine/turns/handover.mjs';
import { fake, connection, until, read, ended, liveOf, onTheFakeEngine, KEY, PROFILE } from './conversation-turns-helpers.mjs';

// #4679: an Agent whose reaction is the whole answer ends its Turn with `NO_REPLY`. The live read of either chat never tells it:
// what could still become the marker is held until it cannot. The rule: lib/silent-reply.mjs, tests/silent-reply.test.mjs.
onTheFakeEngine();

const words=key=>turnEvents(key,0).flatMap(event=>event.kind==='delta'?[event.text]:[]);
const reacts=()=>fake.settings.chat.tools.set('gtmworks_react',{run:()=>({success:true,reaction:'❤️'})});
const open=async()=>{ const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null}); return {conversation,session}; };

test('a Turn that only reacts tells its Step and its end, and no words',async()=>{
 reacts(); const {conversation,session}=await open();
 await sendTurn({conversation,text:'Thanks!\nCALL gtmworks_react {"emoji":"❤️"}\nREPLY NO_REPLY'});
 const lines=[]; for await(const line of turnLines(conversation,new AbortController().signal)) { lines.push(line); if('end' in line) break; }
 await ended(conversation);
 assert.deepEqual(turnEvents(conversation,0).flatMap(event=>event.kind==='step'?[event.step.state]:['turn','reacted','delta','end'].includes(event.kind)?[event.kind]:[]),['turn','started','reacted','done','end']);
 assert.ok(!JSON.stringify(lines).includes('REPLY'),JSON.stringify(lines));
 assert.equal(fake.settings.sessions.get(session).messages.at(-1).content,'NO_REPLY','the Engine\'s row is as the Agent wrote it');
});

test('a normal reply streams as it did, and one that begins like the marker is told whole once it cannot be one',async()=>{
 const {conversation}=await open();
 await sendTurn({conversation,text:'REPLY Here it is.'});
 await ended(conversation);
 assert.deepEqual(words(conversation),['Here ','it ','is.']);
 const other=await open();
 await sendTurn({conversation:other.conversation,text:'REPLY No problem at all.'});
 await ended(other.conversation);
 assert.deepEqual(words(other.conversation),['No problem ','at ','all.']);
 const short=await open();
 await sendTurn({conversation:short.conversation,text:'REPLY No'});
 await ended(short.conversation);
 assert.deepEqual(read(short.conversation),['turn','No','end done'],'held to the end, then told before it');
});

// The Engine's own frames, one by one, on a Conversation this process holds.
const frames=(chat,...events)=>{ for(const [type,payload] of events) heard(chat,{type,payload}); };
const delta=text=>['message.delta',{text}];

test('words written before a call are told before it, and the marker beside one or closing an answer is told nowhere',async()=>{
 const {conversation,session}=await open(); const {held}=await import('../lib/open-turns.mjs'); const chat=held.chats.get(conversation);
 assert.ok(liveOf(session));
 frames(chat,['message.start',{}],delta('No'),['tool.start',{tool_id:'c1',name:'skills_list'}],['tool.complete',{tool_id:'c1',name:'skills_list',result:{}}],
  delta('NO_'),delta('REPLY'),['tool.start',{tool_id:'c2',name:'skills_list'}],['tool.complete',{tool_id:'c2',name:'skills_list',result:{}}],
  delta('Done.\n'),delta('\nNO_REP'),delta('LY'),['message.complete',{status:'complete'}]);
 assert.deepEqual(read(conversation),['turn','No','skills_list started','skills_list done','skills_list started','skills_list done','Done.\n','end done']);
});

test('a Turn that changes process while its words are held goes on holding them there',async()=>{
 const {conversation}=await open(); const {held}=await import('../lib/open-turns.mjs'); const chat=held.chats.get(conversation);
 frames(chat,['message.start',{}],delta('NO_'));
 chat.unsaid=unpackRecord(packRecord(chat.unsaid));
 frames(chat,delta('REPLY'),['message.complete',{status:'complete'}]);
 assert.deepEqual(words(conversation),[]);
});

test('a Team chat\'s watch tells a reaction and the end, and no marker',async()=>{
 forgetWatches(); const agent=randomUUID(); const key=teamChatKey(agent);
 const made=await fetch(`${fake.address}/p/${PROFILE}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 const chat=(await made.json()).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'}); fake.settings.chat.watch.trim(chat,false); fake.settings.chat.watch.keep(chat,false);
 Object.assign(fake.settings,{reply:()=>'NO_REPLY',liveSteps:()=>[{tool:'gtmworks_react',args:{emoji:'❤️'}}]});
 const reader=watchTeamChat(connection,{agent,company:randomUUID()});
 try {
  await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
  await fetch(`${fake.address}/p/${PROFILE}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input:'Message from Mona: Thanks!',session_id:chat})});
  await ended(key);
  assert.deepEqual(words(key),[]);
  assert.ok(turnEvents(key,0).some(event=>event.kind==='reacted'));
 } finally { reader.leave(); forgetWatches(); }
});
