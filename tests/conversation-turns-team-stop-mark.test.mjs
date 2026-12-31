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

// The Agent's page Stop reaches a chat no page is on (#3997): it holds a watch for the Stop alone, which is told the chat
// runs before the running Turn's frames come.
test('a Stop asked of a running chat as its watch attaches waits for the Turn\'s frames, and stops it',async()=>{
 forgetWatches(); fake.settings.botChats.clear(); fake.settings.teamCalls.length=0;
 const agent=randomUUID(); const chat=(await post('/api/sessions',{title:'Bot Chat'})).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 Object.assign(fake.settings,{liveHold:true,teamReplayDelay:100});
 let reader;
 try {
  await post('/v1/runs',{input:'Message from Mona: a slow one, nobody on it.',session_id:chat});
  await until(()=>fake.settings.chat.watch.frames(chat).length>0,'the Turn to run');
  reader=watchTeamChat(connection,{agent,company:randomUUID()});
  assert.equal((await stopTeamChatTurn(agent)).state,'stopped');
  assert.deepEqual(fake.settings.teamCalls.map(call=>call.method),['interrupt']);
 } finally {
  Object.assign(fake.settings,{liveHold:false,teamReplayDelay:0});
  reader?.leave();
 }
});

// #5807: the watch's connection drops as the Stop reaches the Engine, so whether the Engine took it is not told. The stop is kept
// until the watch attaches again, which says what became of its Turn.
/** @param {{drops:('taken'|'missed')[],restarted?:boolean,leaves?:boolean,rowLate?:boolean,pressedAgain?:boolean}} how */
async function stopCut({drops,restarted=false,leaves=false,rowLate=false,pressedAgain=false}) {
 forgetWatches(); fake.settings.botChats.clear(); fake.settings.teamCalls.length=0;
 const agent=randomUUID(); const chat=(await post('/api/sessions',{title:'Bot Chat'})).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 Object.assign(fake.settings,{liveHold:true,teamStopDrops:[...drops]});
 const reader=watchTeamChat(connection,{agent,company:randomUUID()});
 const closing=()=>fake.settings.sessions.get(chat).messages.findLast(row=>row.display_kind==='failed_turn');
 try {
  await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
  await post('/v1/runs',{input:'Message from Mona: a slow one.',session_id:chat});
  await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='turn'),'the Turn to begin');
  const generation=fake.settings.chat.watch.frames(chat).at(-1).execution_generation;
  let answer; const held=new Promise(resolve=>{ answer=resolve; });
  if(rowLate) { askedRowWait.ms=50; fake.settings.managedDelay=(method,url)=>method==='GET'&&url.includes(chat)&&/messages/.test(url)?held:0; }
  const stopped=await stopTeamChatTurn(agent);
  answer();
  assert.equal(stopped.state,'unreachable','what became of the Stop is not known yet');
  if(leaves) reader.leave();
  if(restarted) fake.settings.chat.watch.restart();
  let again;
  if(pressedAgain) {
   fake.settings.teamCallDelay=100;
   await until(()=>fake.settings.teamCalls.length===2,'the lost Stop to be asked again');
   again=await stopTeamChatTurn(agent);
  }
  const later=await stopped.later;
  await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='end')||leaves,'the Turn to end');
  await until(closing,'the Turn\'s closing row');
  if(later) await until(()=>closing().display_metadata,'the closing row to be marked');
  else await new Promise(resolve=>setTimeout(resolve,100));
  return {chat,generation,later,again,closing:closing(),asked:fake.settings.teamCalls.filter(call=>call.method==='interrupt').map(call=>call.params.execution_generation)};
 } finally {
  Object.assign(fake.settings,{liveHold:false,teamStopDrops:[],teamCallDelay:0,managedDelay:undefined}); askedRowWait.ms=2000;
  reader.leave();
 }
}

test('a Stop the Engine took as the connection dropped marks its Turn once the watch is attached again, and names who stopped it',async()=>{
 const {chat,generation,later,closing,asked}=await stopCut({drops:['taken']});
 assert.deepEqual(closing.display_metadata,{interrupted:true});
 assert.deepEqual(later,{generation,session:chat});
 assert.deepEqual(asked,[generation],'a Turn that is over is not asked to stop again');
});

test('a Turn an Engine restart may have cut stays unmarked, and names nobody',async()=>{
 const {later,closing}=await stopCut({drops:['taken'],restarted:true});
 assert.equal(closing.display_metadata,undefined);
 assert.equal(later,null);
});

test('a Stop that never reached the Engine is asked again of the same Turn, still running, as often as the connection drops',async()=>{
 const {chat,generation,later,closing,asked}=await stopCut({drops:['missed','missed']});
 assert.deepEqual(closing.display_metadata,{interrupted:true});
 assert.deepEqual(later,{generation,session:chat});
 assert.deepEqual(asked,[generation,generation,generation]);
});

test('a lost Stop is settled though its last reader left',async()=>{
 const {closing,later}=await stopCut({drops:['taken'],leaves:true});
 assert.deepEqual(closing.display_metadata,{interrupted:true});
 assert.ok(later);
});

test('a lost Stop whose message row had not landed reads it again, and marks its Turn',async()=>{
 const {closing,later}=await stopCut({drops:['taken'],rowLate:true});
 assert.deepEqual(closing.display_metadata,{interrupted:true});
 assert.ok(later);
});

test('a second Stop pressed while the lost one is asked again waits for it: the first who pressed is named',async()=>{
 const {closing,later,again,asked}=await stopCut({drops:['missed'],pressedAgain:true});
 assert.deepEqual(closing.display_metadata,{interrupted:true});
 assert.ok(later);
 assert.notEqual(again.state,'stopped','the Turn was the first press\'s to stop');
 assert.equal(asked.length,2,'the Engine is not asked a third time');
});
