import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { followTurns, openTurn, openTurns, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, read, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). Who
// reads a Turn (#1473): a reader who comes in mid-Turn or away while it ends, a reply longer than the events kept, and
// a socket that drops and comes back to play back what it missed.

onTheFakeEngine();

test('a reader who comes in mid-Turn reads the Steps so far, then the rest as it happens; a second reader reads the same',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nREPLY the rest'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 assert.deepEqual(read(conversation),['turn']);
 const stop=new AbortController(); const first=[]; const second=[];
 const reading=async(into)=>{ for await(const event of followTurns(conversation,0,stop.signal)) { if(event.kind!=='sent') into.push(event.kind); if(event.kind==='end') return; } };
 const reads=[reading(first),reading(second)];
 fake.settings.chat.release(liveOf(session).live);
 await Promise.all(reads);
 stop.abort();
 assert.deepEqual(first,['turn','step','step','delta','delta','end']);
 assert.deepEqual(second,first);
});

test('the Turn goes on when the socket drops: the holder opens it again and plays back what it missed, once',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY after the drop'});
 await until(()=>openTurn(conversation),'the Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 // The Turn runs on with no socket bound; the holder's socket comes back on its own and resumes the session.
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','after ','the ','drop','end done']);
});

test('a Turn that ended while the socket was away is ended, and one the Engine began meanwhile runs on to its reply',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY gone'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 // The first Turn ends with no socket bound, so the session is resumed not running; the next one begins while the
 // holder asks what it missed.
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>!liveOf(session).running,'the first Turn to end');
 fake.settings.chat.beforeReplay=chat=>fake.settings.chat.begin(chat,'DELAY 1\nREPLY still here');
 await until(()=>turnEvents(conversation,0).filter(event=>event.kind==='turn').length===2,'the second Turn to begin');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','gone','end done','turn','still ','here','end done']);
 assert.equal(openTurn(conversation),null);
});

test('a Turn that ended while the socket was away is ended when a reaction opens its session before the reconnect does',async()=>{
 // CodeRabbit (#1492): an act on a message opens the session as a send does, and may come before the holder's own
 // attach; it reconciles the Turn left open as that attach would, so the reconnect that passes it over loses nothing.
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY gone'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>!liveOf(session).running,'the first Turn to end');
 assert.equal((await openTurns(connection,{conversation,session,resumeOnly:true})).state,'open');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','gone','end done']);
 assert.equal(openTurn(conversation),null);
});

test('a catch-up the Engine fails takes none of the events held meanwhile, and the next one plays the missed ones in order',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY gone'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>!liveOf(session).running,'the first Turn to end');
 // The next Turn begins while the holder asks what it missed, and that ask fails: its start is held, not taken.
 fake.settings.chat.failReplay=1;
 fake.settings.chat.beforeReplay=chat=>fake.settings.chat.begin(chat,'DELAY 1\nREPLY still here');
 await until(()=>turnEvents(conversation,0).filter(event=>event.kind==='turn').length===2,'the second Turn to begin');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','gone','end done','turn','still ','here','end done']);
 assert.equal(openTurn(conversation),null);
});

test('a message sent while the socket comes back shares the session\'s one attach, and runs after the Turn still open',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY one'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 // The holder's own new socket: it opens one only once it has heard the old one close. Sent before that, the message
 // would go on the closed socket, its answer lost, and be answered started (sendTurn).
 await until(()=>fake.settings.chat.sockets.size===1,'the holder to open its socket again');
 const again=await openTurns(connection,{conversation,session});
 assert.equal(again.state,'open');
 const second=await sendTurn({conversation,text:'REPLY two'});
 assert.equal(second.state,'queued');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','one','end done','turn','two','end done']);
});

test('a Turn whose session the Engine no longer holds when the socket comes back ends failed, and the other Conversations go on',async()=>{
 const lost=randomUUID();
 const {session}=await openTurns(connection,{conversation:lost,session:null});
 const gone=await sendTurn({conversation:lost,text:'DELAY 1\nREPLY never'});
 await until(()=>openTurn(lost)===gone.turn,'the Turn to open');
 // The Engine forgets the session (deleted, or its profile removed) while the socket is away.
 const live=liveOf(session).live;
 fake.settings.chat.live.delete(live); fake.settings.sessions.delete(session);
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 await until(()=>turnEvents(lost,0).some(event=>event.kind==='end'),'the lost Turn to end');
 assert.deepEqual(turnEvents(lost,0).filter(event=>event.kind==='end').map(event=>[event.turn,event.outcome]),[[gone.turn,'failed']]);
 // Another Conversation on the same Engine opens and runs at once.
 const other=randomUUID();
 assert.equal((await openTurns(connection,{conversation:other,session:null})).state,'open');
 const sent=await sendTurn({conversation:other,text:'REPLY still here'});
 assert.equal(sent.state,'started');
 await ended(other);
 assert.deepEqual(read(other),['turn','still ','here','end done']);
});

test('a reader away while the Turn ends reads its end at once, with no new event to wake it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY late'});
 await until(()=>openTurn(conversation),'the Turn to open');
 const stop=new AbortController(); const reader=followTurns(conversation,0,stop.signal);
 assert.equal((await reader.next()).value.kind,'turn');
 // The rest of the Turn comes while the reader is away, at its yield.
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 const kinds=[];
 for(;;) {
  const next=await Promise.race([reader.next(),new Promise(resolve=>setTimeout(()=>resolve({late:true}),2000))]);
  assert.ok(!next.late,'the events were waiting and were not read');
  if(next.value.kind!=='sent') kinds.push(next.value.kind); if(next.value.kind==='end') break;
 }
 stop.abort();
 assert.deepEqual(kinds,['delta','end']);
});

test('a reply longer than the events kept is read back whole, from its Turn\'s start',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const words=Array.from({length:2500},(_,at)=>`w${at}`);
 await sendTurn({conversation,text:`CALL skills_list {}\nREPLY ${words.join(' ')}`});
 await ended(conversation);
 await until(()=>turnEvents(conversation,0).at(-1).kind==='served','the model that served it');
 const events=turnEvents(conversation,0);
 assert.ok(events.length<=2000);
 assert.deepEqual(events.slice(0,3).map(event=>event.kind==='step'?`${event.step.tool} ${event.step.state}`:event.kind),['turn','skills_list started','skills_list done']);
 assert.equal(events.filter(event=>event.kind==='delta').map(event=>event.text).join(''),words.join(' '));
 // The Turn's end, and after it the model that served it.
 assert.deepEqual(events.slice(-2).map(event=>event.kind),['end','served']);
});

test('a reader behind while a long reply is kept shorter is told each word once',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const words=Array.from({length:2500},(_,at)=>`w${at}`);
 await sendTurn({conversation,text:`REPLY ${words.join(' ')}`});
 await until(()=>openTurn(conversation),'the Turn to open');
 const stop=new AbortController(); const reader=followTurns(conversation,0,stop.signal);
 // The reader takes the start and the first 100 words, then falls behind while the rest arrive and are kept shorter.
 const told=[];
 for(let read=0;read<101;read++) { const {value}=await reader.next(); if(value.kind==='delta') told.push(value.text); }
 await ended(conversation);
 assert.ok(turnEvents(conversation,0).length<=2000);
 for(;;) { const {value}=await reader.next(); if(value.kind==='delta') told.push(value.text); if(value.kind==='end') break; }
 stop.abort();
 assert.equal(told.join(''),words.join(' '));
});

test('a reader away while its Turn ends and two more begin still reads its Turn\'s end',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY one'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const stop=new AbortController(); const reader=followTurns(conversation,0,stop.signal);
 // The reader takes the first Turn's start, then is away while that Turn ends and two more begin and end.
 const {value:start}=await reader.next();
 assert.equal(start.turn,first.turn);
 await sendTurn({conversation,text:'REPLY two'});
 const third=await sendTurn({conversation,text:'REPLY three'});
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===third.turn),'the third Turn to end');
 let end;
 for(;;) { const {value}=await reader.next(); if(value.kind==='end') { end=value; break; } }
 stop.abort();
 assert.equal(end.turn,first.turn);
});

// #4182: the fake Engine dated every seeded session "now" when it was first opened, as the pinned Engine does a Run's alone
// (probe 7.6), so a chat a panel had only counted turned unread in whichever browser test read its list just after.
test('opening a Conversation leaves its session\'s last activity as it was; only one a Run made gets the Engine\'s own row',async()=>{
 const rowsAfterOpening=async(more={})=>{
  const session=`seeded-${randomUUID()}`;
  fake.settings.sessions.set(session,{profile:connection.profile,messages:[{role:'user',content:'Two hours ago',timestamp:1000},{role:'assistant',content:'Done.',timestamp:1001}],...more});
  assert.equal((await openTurns(connection,{conversation:randomUUID(),session,resumeOnly:true})).state,'open');
  return fake.settings.sessions.get(session).messages.map(message=>message.role);
 };
 assert.deepEqual(await rowsAfterOpening(),['user','assistant']);
 assert.deepEqual(await rowsAfterOpening({byRun:true}),['user','assistant','session_meta']);
});
