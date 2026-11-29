import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { findBotChat, listedBotChat } from '../lib/engine/bot-chat.mjs';
import { readSessionList } from '../lib/engine/sessions.mjs';
import { teamChatNews } from '../lib/team-chat-news.mjs';

// #1028 (spec #1017): the sidebar marks an Agent's team chat when its last message is newer than the moment the reader
// last opened it. The time of the last message is the Bot Chat's own row in the profile's session list, the read the
// sidebar already makes; only the Bot Chat's module knows which row that is.
const profile='ag-news';
const connection=(/** @type {Awaited<ReturnType<typeof fakeHermes>>} */ fake)=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key});

test('the Bot Chat is found in its profile\'s session list, with its last activity and how many messages it holds',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set('private',{profile,messages:[{role:'user',content:'A private hello',timestamp:1000}]});
  const listed=async()=>{ const read=await readSessionList(connection(fake)); assert.equal(read.state,'found'); return read.state==='found'?read.sessions:[]; };
  assert.equal(listedBotChat(await listed()),null,'a profile with no Bot Chat has none in its list');
  const made=await findBotChat(connection(fake));
  assert.equal(made.state,'found');
  const empty=listedBotChat(await listed());
  assert.equal(empty?.id,made.session);
  assert.equal(empty?.messages,0,'a chat just made holds no message');
  const later=Math.floor(Date.now()/1000)+60;
  fake.settings.sessions.get(String(made.session)).messages.push({role:'user',content:'Message from Omar: Hello',timestamp:later},{role:'assistant',content:'Hi.',timestamp:later+2});
  const held=listedBotChat(await listed());
  assert.equal(held?.at,new Date((later+2)*1000).toISOString(),'its last activity is its last message');
  assert.equal(held?.messages,2);
  assert.equal(listedBotChat([{id:'private',title:'Bot Chat?',preview:'',at:null,archived:false,messages:1}]),null,'a title that is not exactly the Bot Chat\'s is another session');
 } finally { await fake.close(); }
});

test('a team chat is new for a reader when its last message is newer than their last open, or they never opened it',()=>{
 const chats=new Map([
  ['seen',{at:'2026-11-29T10:00:00.000Z',messages:3}],
  ['newer',{at:'2026-11-29T12:00:00.000Z',messages:3}],
  ['never',{at:'2026-11-29T09:00:00.000Z',messages:1}],
  ['empty',{at:'2026-11-29T12:00:00.000Z',messages:0}],
  ['unknown',{at:null,messages:2}],
  ['uncounted',{at:'2026-11-29T12:00:00.000Z',messages:null}],
 ]);
 const opened=new Map([['seen','2026-11-29T10:00:00.000Z'],['newer','2026-11-29T11:00:00.000Z'],['uncounted','2026-11-29T11:00:00.000Z']]);
 assert.deepEqual(teamChatNews({chats,opened}),{newer:'2026-11-29T12:00:00.000Z',never:'2026-11-29T09:00:00.000Z',uncounted:'2026-11-29T12:00:00.000Z'});
 assert.deepEqual(teamChatNews({chats:new Map(),opened}),{},'an Agent whose chat the read does not hold is never marked');
});
