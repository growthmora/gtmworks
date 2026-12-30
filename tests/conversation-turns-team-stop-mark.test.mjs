import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE } from './conversation-turns-helpers.mjs';
import { watchTeamChat, stopTeamChatTurn, teamChatKey, forgetWatches, turnEvents } from '../lib/engine/turns.mjs';
import { askedRowWait } from '../lib/engine/turns/asked-row.mjs';
import { markAgain } from '../lib/engine/plugin.mjs';

// #5280: a stop's mark lost on its way is asked for again. A row the Engine was slow to read (#4595) may be a later Member's
// message, safe to name only while that Turn has not begun: once one has, the mark is not asked for again.
onTheFakeEngine();
test.after(()=>forgetWatches());

const headers={authorization:`Bearer ${KEY}`,'content-type':'application/json'};
const post=async(path,body)=>(await fetch(`${fake.address}/p/${PROFILE}${path}`,{method:'POST',headers,body:JSON.stringify(body)})).json();

async function markCutWithRowLate(meanwhile) {
 forgetWatches(); fake.settings.botChats.clear();
 const agent=randomUUID(); const chat=(await post('/api/sessions',{title:'Bot Chat'})).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 const turns=()=>turnEvents(teamChatKey(agent),0).filter(event=>event.kind==='turn').length;
 const start=input=>post('/v1/runs',{input,session_id:chat});
 let answer; const held=new Promise(resolve=>{ answer=resolve; });
 Object.assign(fake.settings,{liveHold:true,turnStopCuts:1,managedDelay:(method,url)=>method==='GET'&&url.includes(chat)&&/messages/.test(url)?held:0});
 askedRowWait.ms=50; markAgain.ms=300;
 const reader=watchTeamChat(connection,{agent,company:randomUUID()});
 try {
  await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
  await start('Message from Mona: a slow one.');
  await until(()=>turns()===1,'the Turn to begin');
  assert.equal((await stopTeamChatTurn(agent)).state,'stopped');
  await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='end'),'the Turn to end');
  answer();
  await until(()=>fake.settings.turnStopCuts===0,'the first ask to be cut');
  if(meanwhile) { await start(meanwhile); await until(()=>turns()===2,'the later Turn to begin'); }
  await new Promise(resolve=>setTimeout(resolve,markAgain.ms*2));
  return fake.settings.turnStops.filter(call=>call.session===chat).length;
 } finally {
  Object.assign(fake.settings,{liveHold:false,turnStopCuts:0,managedDelay:undefined}); askedRowWait.ms=2000; markAgain.ms=200;
  reader.leave();
 }
}

test('a lost mark whose row was read late is asked for again while no later Turn began',async()=>{
 assert.equal(await markCutWithRowLate(),1);
});

test('once a later Member\'s Turn began, the lost mark is not asked for again, so that Turn is never marked stopped',async()=>{
 assert.equal(await markCutWithRowLate('Message from Nour: a later one.'),0);
});
