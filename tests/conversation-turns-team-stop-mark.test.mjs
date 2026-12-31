import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE } from './conversation-turns-helpers.mjs';
import { watchTeamChat, stopTeamChatTurn, teamChatKey, forgetWatches, turnEvents } from '../lib/engine/turns.mjs';
import { askedRowAgain, askedRowWait } from '../lib/engine/turns/asked-row.mjs';
import { markAgain } from '../lib/engine/plugin.mjs';
import { lostStopMost, lostStopOnAttach } from '../lib/engine/turns/team-stop.mjs';
import { watchGrace } from '../lib/engine/turns/watch.mjs';
import { engineRequest } from '../lib/engine/transport.mjs';
import { measuredRead } from '../lib/settings-part-kept.mjs';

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

// #5280: with no row the mark names nothing, so the one read that tells it is asked again when it fails, as the mark is. The Turn
// still runs meanwhile, and the Stop waits no longer than it does for a slow row.
async function stopWithReadsFailing(fails) {
 forgetWatches(); fake.settings.botChats.clear();
 const agent=randomUUID(); const chat=(await post('/api/sessions',{title:'Bot Chat'})).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 const rows=()=>fake.settings.sessions.get(chat).messages;
 fake.settings.liveHold=true; askedRowAgain.ms=5;
 const reader=watchTeamChat(connection,{agent,company:randomUUID()});
 try {
  await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
  await post('/v1/runs',{input:'Message from Mona: a slow one.',session_id:chat});
  await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='turn'),'the Turn to begin');
  let left=fails; fake.settings.messagesFail=()=>left-->0;
  assert.equal((await stopTeamChatTurn(agent)).state,'stopped');
  await until(()=>rows().at(-1).display_kind==='failed_turn','the Engine to close the Turn');
  await until(()=>fake.settings.turnStops.some(call=>call.session===chat),'the mark to be asked for');
  return rows().at(-1).display_metadata;
 } finally {
  Object.assign(fake.settings,{liveHold:false,messagesFail:()=>false}); askedRowAgain.ms=200;
  reader.leave();
 }
}

test('a Stop whose message\'s row could not be read reads it again, so the Turn is marked stopped',async()=>{
 assert.deepEqual(await stopWithReadsFailing(1),{interrupted:true});
 assert.deepEqual(await stopWithReadsFailing(2),{interrupted:true});
});

test('a row that is never read is given up after three reads, and the Turn is stopped all the same with no mark',async()=>{
 assert.equal(await stopWithReadsFailing(3),undefined);
});

// #5280: Node opens a WebSocket on a connection a finished `fetch` kept open, and its frames then come in that fetch's async
// context. The first read here is one its browser left, on an address no other case asked, so the watch takes its connection.
test('a Stop keeps its mark though its watch opened on the connection of a read its browser left',async()=>{
 forgetWatches(); fake.settings.botChats.clear();
 const apart={...connection,managementAddress:fake.managementAddress.replace('127.0.0.1','localhost')};
 assert.notEqual(apart.managementAddress,fake.managementAddress);
 const left=new AbortController();
 await measuredRead(()=>engineRequest(apart,{listener:'management',path:'/api/status'}),{signal:left.signal});
 left.abort();
 const agent=randomUUID(); const chat=(await post('/api/sessions',{title:'Bot Chat'})).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 fake.settings.liveHold=true; markAgain.ms=1;
 const reader=watchTeamChat(apart,{agent,company:randomUUID()});
 try {
  await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
  await post('/v1/runs',{input:'Message from Mona: a slow one.',session_id:chat});
  await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='turn'),'the Turn to begin');
  assert.equal((await stopTeamChatTurn(agent)).state,'stopped');
  await until(()=>fake.settings.sessions.get(chat).messages.at(-1).display_metadata?.interrupted===true,'the closing row to be marked');
 } finally { fake.settings.liveHold=false; markAgain.ms=200; reader.leave(); }
});

// #5807: the watch's connection drops as the Stop reaches the Engine, so whether the Engine took it is not told. The stop is kept
// until the watch attaches again, which says what became of its Turn.
/** @param {{drops:('taken'|'missed')[],restarted?:boolean,leaves?:boolean,rowLate?:boolean,readSlow?:boolean,pressedAgain?:boolean,ends?:boolean}} how */
async function stopCut({drops,restarted=false,leaves=false,rowLate=false,readSlow=false,pressedAgain=false,ends=false}) {
 forgetWatches(); fake.settings.botChats.clear(); fake.settings.teamCalls.length=0;
 const agent=randomUUID(); const chat=(await post('/api/sessions',{title:'Bot Chat'})).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 Object.assign(fake.settings,{liveHold:true,teamStopDrops:[...drops]});
 const reader=watchTeamChat(connection,{agent,company:randomUUID()});
 const closing=()=>fake.settings.sessions.get(chat).messages.findLast(row=>row.display_kind==='failed_turn');
 try {
  await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
  const run=await post('/v1/runs',{input:'Message from Mona: a slow one.',session_id:chat});
  await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='turn'),'the Turn to begin');
  const generation=fake.settings.chat.watch.frames(chat).at(-1).execution_generation;
  let answer; const held=new Promise(resolve=>{ answer=resolve; });
  if(rowLate) { askedRowWait.ms=50; fake.settings.managedDelay=(method,url)=>method==='GET'&&url.includes(chat)&&/messages/.test(url)?held:0; }
  const pressed=performance.now(); const stopped=await stopTeamChatTurn(agent); const told=performance.now();
  answer();
  // The row's next read outlasts the time a watch is kept past its last reader.
  if(readSlow) { watchGrace.ms=30; fake.settings.managedDelay=(method,url)=>method==='GET'&&url.includes(chat)&&/messages/.test(url)?300:0; }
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
  const asked=()=>fake.settings.teamCalls.filter(call=>call.method==='interrupt').map(call=>call.params.execution_generation);
  if(ends) { fake.settings.release(run.run_id); return {later,asked:asked()}; }
  await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='end')||leaves,'the Turn to end');
  await until(closing,'the Turn\'s closing row');
  if(later) await until(()=>closing().display_metadata,'the closing row to be marked');
  else await new Promise(resolve=>setTimeout(resolve,100));
  return {chat,generation,later,again,closing:closing(),asked:asked(),pressed,told};
 } finally {
  Object.assign(fake.settings,{liveHold:false,teamStopDrops:[],teamCallDelay:0,managedDelay:undefined}); askedRowWait.ms=2000; watchGrace.ms=1500;
  reader.leave();
 }
}

test('a Stop the Engine took as the connection dropped marks its Turn once the watch is attached again, and names who stopped it',async()=>{
 const {chat,generation,later,closing,asked,pressed,told}=await stopCut({drops:['taken']});
 assert.deepEqual(closing.display_metadata,{interrupted:true});
 assert.deepEqual(later,{generation,session:chat,at:later.at});
 assert.ok(later.at>=pressed&&later.at<=told,'with the moment the Stop was sent, not when it was settled (#5828)');
 assert.deepEqual(asked,[generation],'a Turn that is over is not asked to stop again');
});

test('a Turn an Engine restart may have cut stays unmarked, and names nobody',async()=>{
 const {later,closing}=await stopCut({drops:['taken'],restarted:true});
 assert.equal(closing.display_metadata,undefined);
 assert.equal(later,null);
});

test('a Stop that never reached the Engine is asked again of the same Turn, still running, as often as the connection drops',async()=>{
 const {chat,generation,later,closing,asked,told}=await stopCut({drops:['missed','missed']});
 assert.deepEqual(closing.display_metadata,{interrupted:true});
 assert.deepEqual(later,{generation,session:chat,at:later.at});
 assert.ok(later.at>=told,'with a moment past the asks that never arrived (#5828)');
 assert.deepEqual(asked,[generation,generation,generation]);
});

// #5828: the Turn ends by itself between what the Engine said as the watch attached and the ask sent then. A later Turn, stopped
// soon after, must not be nearer to the moment kept than the end of this one is.
for(const [ends,answered] of [['the ask is refused as stale',{error:{message:'stale_generation'}}],['its end is heard as stopped first',{result:{}}]])
 test(`a lost Stop asked again of a Turn that ended on its way keeps a moment before that end: ${ends}`,async()=>{
  const sent=[]; const stopping=ends.includes('heard')?{heard:'stopped'}:{};
  const openedAt=performance.now(); await new Promise(resolve=>setTimeout(resolve,20)); const ended=performance.now();
  const watch={openedAt,asked:0,calls:new Map(),holds:1,gone:false,readers:new Set([1]),chat:{stopping},socket:{readyState:WebSocket.OPEN,send:frame=>sent.push(JSON.parse(frame))},lostStop:null};
  const settled=new Promise(settle=>{ watch.lostStop={stopping,generation:7,session:'chat-a',epoch:'e',at:0,since:Date.now(),settle}; });
  lostStopOnAttach(watch,{replay_epoch:'e',session:'chat-a',execution_generation:7,running:true});
  assert.deepEqual(sent.map(({method,params})=>[method,params]),[['interrupt',{execution_generation:7}]]);
  const [call]=watch.calls.values(); clearTimeout(call.timer); call.settle(answered);
  const later=await settled;
  assert.deepEqual(later,{generation:7,session:'chat-a',at:openedAt}); assert.ok(later.at<ended);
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

test('the watch is kept for a lost Stop\'s row still being read, though its last reader left',async()=>{
 const {closing}=await stopCut({drops:['taken'],rowLate:true,readSlow:true,leaves:true});
 assert.deepEqual(closing.display_metadata,{interrupted:true});
});

test('a Stop whose connection drops at every ask is given up on after a while, and names nobody',async()=>{
 lostStopMost.ms=700;
 try {
  const {later,asked}=await stopCut({drops:Array(8).fill('missed'),ends:true});
  assert.equal(later,null);
  assert.ok(asked.length<=3,`asked ${asked.length} times`);
 } finally { lostStopMost.ms=60000; }
});
