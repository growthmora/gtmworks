import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { forgetListeners } from '../lib/engine/transport.mjs';
import { downloadAgentFile, listAgentFiles } from '../lib/engine/files.mjs';
import { prepareReferences } from '../lib/conversation-references.mjs';
import { sendStaged } from '../lib/conversation-start.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { answerTurn, askedTurn, attachReference, backgroundOf, branchTurns, chooseTurn, detachImage, followSubagents, followTurns, forgetTurns, heldSession, importSession, letRetryGo, openTurn, openTurns, openTurnsOf, reactTurn, readAgents, readCommands, readToolsets, recoverTurns, runCommand, runningSessions, runSide, scheduledRetry, sendTurn, stoppableTurn, stopTurn, subagents, thoughtTime, turnEvents, turnRows, turnSettled, turnWaits } from '../lib/engine/turns.mjs';

// The socket holder (#1473, ADR 0046 items 1 and 2): a private Conversation's Turns on the Engine's own chat socket,
// driven through the Hermes wire fake as the probe recorded the pinned Engine (tests/fake-hermes-socket.mjs). Each case
// acts as gtmworks does (open the Conversation's session, send, stop) and reads what a person's page reads: the
// Conversation's events since a number. None names a socket method or a frame.

const KEY='test-only-key';
const PROFILE='chat';
let fake; let connection;
before(async()=>{
 fake=await fakeHermes();
 fake.settings.profiles.set(PROFILE,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 connection={address:fake.address,managementAddress:fake.managementAddress,key:KEY,profile:PROFILE};
});
after(()=>{ forgetTurns(); return fake.close(); });
beforeEach(()=>{ forgetTurns(); forgetListeners(); });

// Polled, never a fixed wait.
async function until(check,what) {
 const ends=Date.now()+5000;
 for(;;) { const got=check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
}
// What a reader sees of a Conversation: each event in its own words, without its number.
const read=(conversation,since=0)=>turnEvents(conversation,since).filter(event=>event.kind!=='served').map(event=>event.kind==='turn'?'turn':event.kind==='delta'?event.text:event.kind==='thought'?`thought ${event.text}`:event.kind==='end'?`end ${event.outcome}`
 :event.kind==='asking'?`asks ${event.ask.kind}`:event.kind==='settled'?`settled ${'answers' in event.settled?JSON.stringify(event.settled.answers):'choice' in event.settled?event.settled.choice:'expired' in event.settled?'expired':'closed'}`
 :`${event.step.tool} ${event.step.state}`);
const ended=(conversation,count=1)=>until(()=>turnEvents(conversation,0).filter(event=>event.kind==='end').length>=count,'the Turn to end');
// The live session the fake holds for a stored one, to hold or release its Turn as the probe's slow model did.
const liveOf=stored=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===stored);

test('a message is a Turn on the socket: its Steps and its reply are the Conversation\'s events, and the session holds it',async()=>{
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 assert.equal(opened.state,'open');
 // The Engine holds no session by gtmworks's own id, so one was made, whose stored id gtmworks keeps from here.
 assert.equal(opened.made,true);
 const sent=await sendTurn({conversation,text:'CALL skills_list {}\nREPLY Hi from the socket.'});
 assert.equal(sent.state,'started');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','skills_list started','skills_list done','Hi ','from ','the ','socket.','end done']);
 assert.equal(turnEvents(conversation,0)[0].turn,sent.turn);
 assert.equal(openTurn(conversation),null);
 // The Engine keeps the record: no Run was started, and the session the Engine's routes read holds the turn.
 assert.deepEqual(fake.settings.sessions.get(opened.session).messages.filter(row=>row.role!=='tool').map(row=>`${row.role} ${row.content}`),
  ['user CALL skills_list {}\nREPLY Hi from the socket.','assistant ','assistant Hi from the socket.']);
 assert.equal(fake.settings.runs.filter(run=>run.session===opened.session).length,0);
});

test('while the Engine makes a Conversation\'s session it is held as opening, then by the Engine\'s own id',async()=>{
 const conversation=randomUUID();
 assert.equal(heldSession(conversation),null,'none before it is opened');
 let made=()=>{}; fake.settings.chat.beforeCreate=new Promise(resolve=>{ made=()=>resolve(undefined); });
 const opening=openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 await until(()=>heldSession(conversation),'the open to begin');
 assert.deepEqual(heldSession(conversation),{opening:true});
 made();
 const opened=await opening;
 assert.equal(opened.state,'open');
 assert.deepEqual(heldSession(conversation),{session:opened.session});
});

test('a session a Run made is resumed, not made again, and takes its next Turn on the socket',async()=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 fake.settings.sessions.set(session,{profile:PROFILE,messages:[{role:'user',content:'by a Run',timestamp:1},{role:'assistant',content:'the Run answered',timestamp:2}]});
 const opened=await openTurns(connection,{conversation,session});
 assert.deepEqual(opened,{state:'open',session,made:false});
 await sendTurn({conversation,text:'REPLY by the socket'});
 await ended(conversation);
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>['user','assistant'].includes(row.role)).map(row=>row.content),['by a Run','the Run answered','REPLY by the socket','by the socket']);
});

test('a reader who comes in mid-Turn reads the Steps so far, then the rest as it happens; a second reader reads the same',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nREPLY the rest'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 assert.deepEqual(read(conversation),['turn']);
 const stop=new AbortController(); const first=[]; const second=[];
 const reading=async(into)=>{ for await(const event of followTurns(conversation,0,stop.signal)) { into.push(event.kind); if(event.kind==='end') return; } };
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

test('a message sent while a Turn runs is queued by the Engine and runs after it, as its own Turn',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'REPLY second'});
 assert.equal(second.state,'queued');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>event.turn),[first.turn,second.turn]);
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>row.role==='assistant').map(row=>row.content),['first','second']);
});

test('Stop ends the running Turn with the Engine\'s own stop',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation),'the Turn to open');
 assert.equal(await stopTurn({conversation}),'stopped');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','end stopped']);
 assert.equal(await stopTurn({conversation}),'notRunning');
});

test('two Conversations run at once on the Engine\'s one socket',async()=>{
 const a=randomUUID(); const b=randomUUID();
 await openTurns(connection,{conversation:a,session:null});
 await openTurns(connection,{conversation:b,session:null});
 await Promise.all([sendTurn({conversation:a,text:'REPLY for a'}),sendTurn({conversation:b,text:'REPLY for b'})]);
 await ended(a); await ended(b);
 assert.deepEqual(read(a),['turn','for ','a','end done']);
 assert.deepEqual(read(b),['turn','for ','b','end done']);
 assert.equal(fake.settings.chat.sockets.size,1);
});

test('two tabs opening one Conversation at once share its one session and one record of its events',async()=>{
 const conversation=randomUUID();
 const [first,second]=await Promise.all([openTurns(connection,{conversation,session:null}),openTurns(connection,{conversation,session:null})]);
 assert.equal(first.state,'open'); assert.equal(second.session,first.session);
 const sent=await sendTurn({conversation,text:'REPLY once'});
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','once','end done']);
 assert.equal(turnEvents(conversation,0)[0].turn,sent.turn);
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
  kinds.push(next.value.kind); if(next.value.kind==='end') break;
 }
 stop.abort();
 assert.deepEqual(kinds,['delta','end']);
});

test('a message whose answer is lost is taken as started, never sent again, and its Turn keeps its name',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.dropOnSubmit=true;
 const sent=await sendTurn({conversation,text:'REPLY taken once'});
 assert.equal(sent.state,'started');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','taken ','once','end done']);
 assert.equal(turnEvents(conversation,0)[0].turn,sent.turn);
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>row.role==='user').map(row=>row.content),['REPLY taken once']);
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

test('Stop ends the running Turn and the ones queued behind it, which the Engine lets go with it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'REPLY never run'});
 assert.equal(second.state,'queued');
 assert.equal(await stopTurn({conversation}),'stopped');
 await ended(conversation,2);
 // The queued Turn is told ended first, so the running Turn's end can name it (lib/conversation-live.mjs).
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn,event.outcome]),
  [[second.turn,'stopped'],[first.turn,'stopped']]);
 assert.equal(openTurn(conversation),null);
 assert.ok(!fake.settings.sessions.get(session).messages.some(row=>row.content==='never run'));
});

test('a message sent while Stop is on its way is not let go with the queued ones: it runs as its own Turn',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'REPLY never run'});
 // Stop goes out, and another tab sends before its answer comes back: the Engine takes that send after the stop.
 const stopping=stopTurn({conversation});
 const third=await sendTurn({conversation,text:'REPLY after the stop'});
 assert.equal(await stopping,'stopped');
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===third.turn&&event.outcome==='done'),'the third Turn to end done');
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn,event.outcome]),
  [[second.turn,'stopped'],[first.turn,'stopped'],[third.turn,'done']]);
});

test('a queued message\'s Turn, once it begins and is stopped, names the Engine\'s row of its message',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const text='DELAY 1\nREPLY never';
 const second=await sendTurn({conversation,text});
 assert.equal(second.state,'queued');
 assert.equal(second.row,undefined);
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>openTurn(conversation)===second.turn,'the queued Turn to begin');
 assert.equal(await stopTurn({conversation}),'stopped');
 await ended(conversation,2);
 const end=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===second.turn);
 assert.equal(end.outcome,'stopped');
 assert.equal(end.row,fake.settings.sessions.get(session).messages.find(row=>row.role==='user'&&row.content===text).id);
});

// The history read's answer and the Turn's stopped end can come in one read of the socket, handled one after the other
// with nothing run between them: the row is the Turn's as its answer is taken, not after (#1739).
test('a queued message\'s Turn stopped as its history is answered still names the Engine\'s row of its message (#1739)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const text='DELAY 1\nREPLY stopped as it was read';
 const second=await sendTurn({conversation,text});
 assert.equal(second.state,'queued');
 fake.settings.chat.afterHistory=chat=>{ chat.interrupted=true; chat.unhold?.(); };
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===second.turn),'the queued Turn to end');
 const end=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===second.turn);
 assert.equal(end.outcome,'stopped');
 assert.equal(end.row,fake.settings.sessions.get(session).messages.find(row=>row.role==='user'&&row.content===text).id);
});

test('each Turn names the Engine\'s row of its message, a queued one\'s too, so what each Turn did is read from its own',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const rowOf=text=>fake.settings.sessions.get(session).messages.find(row=>row.role==='user'&&row.content===text).id;
 assert.deepEqual(turnRows(conversation),[rowOf('DELAY 1\nREPLY first')],'the open Turn\'s row');
 const second=await sendTurn({conversation,text:'DELAY 1\nREPLY second'});
 assert.equal(second.state,'queued');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>openTurn(conversation)===second.turn,'the queued Turn to begin');
 await until(()=>turnRows(conversation).length===2,'the queued Turn\'s row');
 assert.deepEqual(turnRows(conversation),[rowOf('DELAY 1\nREPLY first'),rowOf('DELAY 1\nREPLY second')],'the ended Turn\'s and the one running now');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(turnRows(conversation),[rowOf('DELAY 1\nREPLY first'),rowOf('DELAY 1\nREPLY second')]);
});

test('a Stop that names a Turn which has ended stops nothing, and the queued Turn begun since runs on to its reply',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'DELAY 1\nREPLY second'});
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>openTurn(conversation)===second.turn,'the queued Turn to begin');
 // The page's Stop named the first Turn, which ended while the Engine was looked up.
 assert.equal(await stopTurn({conversation,turn:first.turn}),'notRunning');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn,event.outcome]),[[first.turn,'done'],[second.turn,'done']]);
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>row.role==='assistant').map(row=>row.content),['first','second']);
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

test('an Engine that cannot be reached is answered unreachable, and nothing is sent',async()=>{
 const conversation=randomUUID();
 const gone={...connection,managementAddress:'http://127.0.0.1:9'};
 assert.deepEqual(await openTurns(gone,{conversation,session:null}),{state:'unreachable'});
 assert.deepEqual(await sendTurn({conversation,text:'hello'}),{state:'notOpen'});
});

// Attachments (#1494, the probe's section 18): what a person attached reaches the Engine its own way, staged as "@"
// stages its references (lib/conversation-start.mjs sendStaged), and the Agent's Turn reads it. Every file is given as
// the route gives it, its own bytes.
const fileOf=(name,type,text)=>({name,type,body:Buffer.from(text)});
const pixel=fileOf('shot.png','image/png','\x89PNG\r\n\x1a\nimage');
const tooLarge={name:'huge.png',type:'image/png',body:Buffer.alloc(25*1024*1024+1,1)};
const staging={files:{list:folder=>listAgentFiles(connection,folder),download:file=>downloadAgentFile(connection,file)},
 turns:{send:sendTurn,attach:attachReference,detach:detachImage,letRetryGo}};
const sendWith=(conversation,{text,files=[],links=[],refs=[]})=>sendStaged(/** @type {any} */(staging),{conversation,message:text,files,links,refs});
const userRows=session=>fake.settings.sessions.get(session).messages.filter(each=>each.role==='user').map(each=>each.content);
const filesOn=session=>fake.settings.chat.attached.filter(each=>each.live===liveOf(session).live&&each.kind==='file').map(each=>each.name);
const stagedAt=`/opt/data/profiles/${PROFILE}/attachments`;

test('a message\'s files and link go with its Turn: any file named by its reference, the link by its own, an image staged',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 // The sheet's own words tell the fake Agent what to reply, as the Engine puts a CSV's words in the model's call (18.8).
 const sheet=fileOf('week1.csv','text/csv','Shop,Cans\nREPLY Harbour Deli sold 41 cans\n');
 const sent=await sendWith(conversation,{text:'What sold best?',files:[pixel,sheet,fileOf('brief.pdf','application/pdf','%PDF-1.4 brief')],links:['https://tidewater.example/launch']});
 assert.equal(sent.state,'started');
 await ended(conversation);
 assert.deepEqual(read(conversation).filter(each=>!each.startsWith('end')&&each!=='turn').join(''),'Harbour Deli sold 41 cans');
 // A PDF is not inlined: the model is told where it is, for its tools (18.6).
 assert.match(fake.settings.chat.prompts.at(-1),/brief(-\d+)?\.pdf — binary file, not inlined as text/);
 // The row keeps the message as it was sent: the references at its head, the words, then the image the Engine took.
 const [sheetName,briefName]=filesOn(session);
 assert.deepEqual(userRows(session),[`@file:${stagedAt}/${sheetName}\n@file:${stagedAt}/${briefName}\n@url:https://tidewater.example/launch\n\nWhat sold best?\n${userRows(session)[0].split('\n').at(-1)}`]);
 assert.match(userRows(session)[0].split('\n').at(-1),new RegExp(`^@image:/opt/data/profiles/${PROFILE}/images/upload_\\w+\\.png$`));
 assert.match(sheetName,/^week1(-\d+)?\.csv$/); assert.match(briefName,/^brief(-\d+)?\.pdf$/);
 assert.deepEqual(fake.settings.chat.attached.filter(each=>each.live===liveOf(session).live).map(each=>each.kind),['file','file','image']);
});

test('images alone go with the Engine\'s own words for them, and a file alone with its reference',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendWith(conversation,{text:'',files:[pixel]});
 await ended(conversation);
 await sendWith(conversation,{text:'',files:[fileOf('plan.txt','text/plain','REPLY read the plan')]});
 await ended(conversation,2);
 assert.deepEqual(userRows(session).map(row=>row.replace(/upload_\w+/,'upload')),[`What do you see in this image?\n@image:/opt/data/profiles/${PROFILE}/images/upload.png`,`@file:${stagedAt}/${filesOn(session)[0]}`]);
});

test('a file the Engine refuses sends nothing, and the images staged for that message are let go',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendWith(conversation,{text:'two images',files:[pixel,tooLarge]});
 assert.deepEqual(sent,{state:'refused',error:'attachFileNotTaken',status:422});
 assert.deepEqual(liveOf(session).images,[],'the first image is no longer staged');
 assert.equal(fake.settings.sessions.get(session).messages.length,0);
 // The next message goes alone.
 await sendWith(conversation,{text:'REPLY words alone'});
 await ended(conversation);
 assert.deepEqual(userRows(session),['REPLY words alone']);
});

// #1696 review: the pinned Engine cannot take back a file file.attach wrote (it has no file.detach), so a message that was
// not sent and is sent again names the copy already written, rather than writing a second.
test('a file written for a message that was not sent is named again when that message is sent again, not written twice',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sheet=fileOf('week1.csv','text/csv','Shop,Cans\nREPLY read it once\n');
 assert.equal((await sendWith(conversation,{text:'the sheet',files:[sheet,tooLarge]})).state,'refused');
 await sendWith(conversation,{text:'the sheet',files:[sheet]});
 await ended(conversation);
 const [written]=filesOn(session);
 assert.equal(filesOn(session).length,1);
 assert.deepEqual(userRows(session),[`@file:${stagedAt}/${written}\n\nthe sheet`]);
 // Once sent, the same file in a later message is that message's own copy.
 await sendWith(conversation,{text:'again',files:[sheet]});
 await ended(conversation,2);
 assert.equal(filesOn(session).length,2);
 assert.notEqual(filesOn(session)[1],written);
});

// #1696 review: an image the Engine staged but whose answer came after the wait is let go when it comes, before the send
// is refused, and a message sent meanwhile waits for that, so it goes without the image.
test('an image whose answer comes too late is let go when it comes, and the next message goes without it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.attachLate=16000;
 const [sent,after]=await Promise.all([sendWith(conversation,{text:'one image',files:[pixel]}),sendWith(conversation,{text:'REPLY words alone'})]);
 assert.deepEqual(sent,{state:'refused',error:'conversationHermesFailed',status:502});
 assert.equal(after.state,'started');
 await ended(conversation);
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
 assert.deepEqual(liveOf(session).images,[]);
 assert.deepEqual(userRows(session),['REPLY words alone']);
});

test('a message sent while a Turn runs keeps its own images: the Engine takes them with it when it is queued',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation),'the first Turn to open');
 const [queued,after]=await Promise.all([sendWith(conversation,{text:'DELAY 1\nREPLY second',files:[pixel]}),sendWith(conversation,{text:'REPLY third'})]);
 assert.equal(queued.state,'queued'); assert.equal(after.state,'queued');
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the first Turn\'s hold');
 // Its row is found though the Engine wrote it with the image's line after the words (#1696 review).
 await until(()=>openTurn(conversation)===queued.turn,'the queued image message\'s Turn to begin');
 await until(()=>turnRows(conversation).length===2,'the queued image message\'s row');
 const imageRow=fake.settings.sessions.get(session).messages.find(each=>each.role==='user'&&each.content.startsWith('DELAY 1\nREPLY second\n@image:')).id;
 assert.equal(turnRows(conversation)[1],imageRow);
 fake.settings.chat.release(liveOf(session).live);
 // The reader's events hold the newest Turns; the session holds all three replies once the last has ended.
 await until(()=>fake.settings.sessions.get(session).messages.filter(each=>each.role==='assistant').length===3,'the three replies');
 assert.deepEqual(userRows(session).map(row=>row.replace(/upload_\w+/,'upload')),['DELAY 1\nREPLY first',`DELAY 1\nREPLY second\n@image:/opt/data/profiles/${PROFILE}/images/upload.png`,'REPLY third']);
});

// The Engine's own requests of a Turn (#1484): a question and a Permission request are the Conversation's events, kept
// with the Turn whether or not anyone reads it, and answered by the Conversation's acts.
const asking=(conversation,kind)=>until(()=>turnEvents(conversation,0).findLast(event=>event.kind==='asking'&&event.ask.kind===kind),`the ${kind} to be asked`);
const guarded=(key)=>({approval:()=>({command:'publish the post',description:'Publish to the page',pattern_key:key}),run:()=>({published:true})});

test('a question of three parts is asked as one, answered with one skipped, and the Turn carries on with the answers',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL clarify {"questions":[{"question":"Which plan?","choices":["Starter","Team"]},{"question":"Which channels?","choices":["Ads","Email","SEO"],"multi_select":true},{"question":"Anything else?"}]}\nREPLY noted'});
 const {ask}=await asking(conversation,'question');
 assert.deepEqual(ask.parts.map(part=>[part.text,part.choices,part.multiple]),[['Which plan?',['Starter','Team'],false],['Which channels?',['Ads','Email','SEO'],true],['Anything else?',[],false]]);
 assert.deepEqual(askedTurn({conversation,turn:sent.turn,request:ask.id}),ask);
 assert.equal(await answerTurn({conversation,turn:sent.turn,request:ask.id,answers:['Team',['Ads','SEO']]}),'gone','one answer per part');
 assert.equal(await answerTurn({conversation,turn:sent.turn,request:ask.id,answers:['Team',['Ads','SEO'],null]}),'answered');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','clarify started','asks question','settled ["Team",["Ads","SEO"],null]','clarify done','noted','end done']);
 assert.equal(await answerTurn({conversation,turn:sent.turn,request:ask.id,answers:['Team',['Ads'],null]}),'gone','answered once');
 // The session keeps each part with what was given, a skipped one as skipped (tools/clarify_tool.py).
 const result=JSON.parse(fake.settings.sessions.get(session).messages.find(row=>row.role==='tool').content);
 assert.deepEqual(result.responses.map(each=>[each.status,each.user_response]),[['answered','Team'],['answered',['Ads','SEO']],['skipped',null]]);
});

test('a Permission request allowed for the rest of the Conversation is not asked again in it, and is asked in another',async()=>{
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL publish {}\nREPLY first'});
 const {ask}=await asking(conversation,'permission');
 assert.deepEqual([ask.description,ask.command,ask.choices],['Publish to the page','publish the post',['once','session','always','deny']]);
 assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'session'}),'answered');
 await ended(conversation);
 await sendTurn({conversation,text:'CALL publish {}\nREPLY second'});
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','publish started','asks permission','settled session','publish done','first','end done','turn','publish started','publish done','second','end done']);
 const other=randomUUID();
 await openTurns(connection,{conversation:other,session:null});
 const there=await sendTurn({conversation:other,text:'CALL publish {}\nREPLY third'});
 const again=await asking(other,'permission');
 assert.equal(await chooseTurn({conversation:other,turn:there.turn,request:again.ask.id,choice:'deny'}),'answered');
 await ended(other);
 assert.deepEqual(read(other),['turn','publish started','asks permission','settled deny','publish failed','third','end done']);
});

test('Always allow is kept on the Agent\'s own profile, so no Conversation of it asks again',async()=>{
 const key=`publish:${randomUUID()}`; fake.settings.chat.tools.set('publish',guarded(key));
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL publish {}\nREPLY kept'});
 const {ask}=await asking(conversation,'permission');
 assert.deepEqual(ask.keys,[key]);
 assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'always'}),'answered');
 await ended(conversation);
 assert.ok(fake.settings.profiles.get(PROFILE).config.command_allowlist.includes(key));
 const other=randomUUID();
 await openTurns(connection,{conversation:other,session:null});
 await sendTurn({conversation:other,text:'CALL publish {}\nREPLY not asked'});
 await ended(other);
 assert.deepEqual(read(other),['turn','publish started','publish done','not ','asked','end done']);
});

test('a request raised while nobody reads is kept, read by the reader who comes, and answered from there',async()=>{
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL publish {}\nREPLY later'});
 await asking(conversation,'permission');
 const stop=new AbortController(); const seen=[];
 const reading=(async()=>{ for await(const event of followTurns(conversation,0,stop.signal)) { seen.push(event.kind); if(event.kind==='asking') assert.equal(await chooseTurn({conversation,turn:sent.turn,request:event.ask.id,choice:'once'}),'answered'); if(event.kind==='end') return; } })();
 await reading; stop.abort();
 assert.deepEqual(seen,['turn','step','asking','settled','step','delta','end']);
});

test('a request the socket missed while it was away is asked when it comes back',async()=>{
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL publish {}\nREPLY back'});
 await until(()=>openTurn(conversation),'the Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 // The Engine asks while no socket is attached: its request waits in open_requests.
 fake.settings.chat.release(liveOf(session).live);
 const {ask}=await asking(conversation,'permission');
 assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'once'}),'answered');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','publish started','asks permission','settled once','publish done','back','end done']);
});

test('a request nobody answers within the Engine\'s limit is settled as expired, and its tool does not run',async()=>{
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 fake.settings.chat.approvalTimeout=50;
 try {
  const conversation=randomUUID();
  const opened=await openTurns(connection,{conversation,session:null});
  const sent=await sendTurn({conversation,text:'CALL publish {}\nREPLY too late'});
  const {ask}=await asking(conversation,'permission');
  await ended(conversation);
  assert.deepEqual(read(conversation),['turn','publish started','asks permission','settled expired','publish failed','too ','late','end done']);
  assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'once'}),'gone');
  assert.match(fake.settings.sessions.get(opened.session).messages.find(row=>row.role==='tool').content,/timed out without user response/);
 } finally { fake.settings.chat.approvalTimeout=300000; }
});

test('a choice whose answer is lost is settled with that choice once the Engine says it was taken',async()=>{
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL publish {}\nREPLY published'});
 const {ask}=await asking(conversation,'permission');
 fake.settings.chat.dropOnAnswer=true;
 assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'once'}),'unreachable');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','publish started','asks permission','settled once','publish done','published','end done']);
});

test('a request asked and withdrawn while the missed events are read is never shown',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'HOLD\nREPLY after'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 fake.settings.chat.beforeReplay=chat=>{
  const id=fake.settings.chat.raise(chat,'approval',{request_id:'gone-by',command:'publish the post',description:'Publish to the page',choices:['once','deny']});
  fake.settings.chat.withdraw(chat,id,'timeout');
 };
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.beforeReplay===null,'the missed events to be asked for');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','after','end done']);
});

test('Stop while a question waits closes it with the Turn',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL clarify {"question":"Which plan?","choices":["Starter","Team"]}\nREPLY never'});
 const {ask}=await asking(conversation,'question');
 assert.equal(await stopTurn({conversation,turn:sent.turn}),'stopped');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','clarify started','asks question','settled closed','end stopped']);
 assert.equal(await answerTurn({conversation,turn:sent.turn,request:ask.id,answers:['Team']}),'gone');
});

test('Stop while a Permission request waits closes it with the Turn, and its tool does not run',async()=>{
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL publish {}\nREPLY never'});
 const {ask}=await asking(conversation,'permission');
 assert.equal(await stopTurn({conversation,turn:sent.turn}),'stopped');
 await ended(conversation);
 assert.deepEqual(read(conversation).slice(0,4),['turn','publish started','asks permission','settled closed']);
 assert.equal(read(conversation).at(-1),'end stopped');
 assert.ok(!read(conversation).includes('publish done'));
 assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'once'}),'gone');
});

test('the page reads a Permission request a stop closed as closed, and one past the Engine\'s limit as not allowed',async()=>{
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 const settledLines=async(conversation,act)=>{
  const stop=new AbortController(); const seen=[];
  for await(const line of turnLines(conversation,stop.signal,['once','deny'])) {
   if(line.settled) seen.push(line.settled);
   if(line.asking) await act();
   if(line.end) break;
  }
  stop.abort();
  return seen.map(({id,...rest})=>rest);
 };
 const stopped=randomUUID();
 await openTurns(connection,{conversation:stopped,session:null});
 const sent=await sendTurn({conversation:stopped,text:'CALL publish {}\nREPLY never'});
 assert.deepEqual(await settledLines(stopped,async()=>{ assert.equal(await stopTurn({conversation:stopped,turn:sent.turn}),'stopped'); }),[{kind:'permission',closed:true}]);
 fake.settings.chat.approvalTimeout=50;
 try {
  const late=randomUUID();
  await openTurns(connection,{conversation:late,session:null});
  await sendTurn({conversation:late,text:'CALL publish {}\nREPLY too late'});
  assert.deepEqual(await settledLines(late,async()=>{}),[{kind:'permission',choice:'deny',expired:true}]);
 } finally { fake.settings.chat.approvalTimeout=300000; }
});

// A sub-agent a Turn hands work to (#1488, the probe's section 8, lines 16.1 to 16.5): delegate_task answers at once, and the sub-agent's
// events come on the Conversation's session after the Turn ended; the holder keeps each one's view by its id.
const handOver=goal=>`CALL delegate_task ${JSON.stringify({goal,context:''})}\nREPLY handed over`;
const subOf=(conversation,id)=>subagents(conversation).find(sub=>sub.id===id);

test('a sub-agent is followed after the Turn that handed it work ends: its Steps as they come, then how it ended',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const goal='Draft three ideas\nDELAY 1\nCALL skills_list {"category":"ideas"}\nCALL web_search {"query":"/etc/passwd"}\nREPLY Three ideas are in ideas.md.';
 await sendTurn({conversation,text:handOver(goal)});
 await ended(conversation);
 const [sub]=subagents(conversation);
 assert.deepEqual(sub,{id:sub.id,goal,state:'working',lines:[],count:0},'known as working from the Turn that handed it over');
 fake.settings.chat.release(sub.id);
 const done=await until(()=>subOf(conversation,sub.id)?.state==='done'&&subOf(conversation,sub.id),'the sub-agent to end');
 // A preview that names a path is not drawn, as a Step's is not.
 assert.deepEqual(done.lines,[{tool:'skills_list',preview:'ideas'},{tool:'web_search',preview:null}]);
 assert.equal(done.count,2);
 assert.equal(done.summary,'Three ideas are in ideas.md.');
 assert.equal(typeof done.seconds,'number');
 // Then the Engine begins a Turn of its own that answers the result.
 await ended(conversation,2);
});

test('a reader of the sub-agents reads each change as it comes, and its read ends once none works',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('one\nDELAY 1\nCALL skills_list {}\nREPLY done one')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 const seen=[];
 const reading=(async()=>{ for await(const views of followSubagents(conversation,new AbortController().signal)) seen.push(views.map(view=>`${view.state} ${view.count}`).join()); })();
 await until(()=>seen.length,'the first view');
 fake.settings.chat.release(id);
 await reading;
 assert.equal(seen[0],'working 0');
 assert.equal(seen.at(-1),'done 1');
 // The read ends once the Engine's own Turn that answers the result began, so a page that reads on finds it open.
 assert.equal(turnEvents(conversation,0).filter(event=>event.kind==='turn').length,2);
});

test('a sub-agent that ends while its person\'s next Turn is open: the read waits for the Engine\'s Turn that answers the result',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('slow\nDELAY 1\nREPLY late')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 const seen=[]; let lastAtEnd=null;
 const reading=(async()=>{
  for await(const views of followSubagents(conversation,new AbortController().signal)) seen.push(views.map(view=>view.state).join());
  lastAtEnd=turnEvents(conversation,0).filter(event=>event.kind==='turn').at(-1)?.turn;
 })();
 await until(()=>seen.length,'the first view');
 // The person's next Turn, held open while the sub-agent ends.
 const {turn:mine}=await sendTurn({conversation,text:'DELAY 1\nREPLY mine'});
 const live=liveOf(session).live;
 await until(()=>fake.settings.chat.held.has(live),'the person\'s Turn to be held');
 fake.settings.chat.release(id);
 await until(()=>seen.at(-1)==='done','the sub-agent to end');
 fake.settings.chat.release(live);
 await reading;
 assert.ok(lastAtEnd&&lastAtEnd!==mine,'the read ended once the Engine\'s own Turn began, after the person\'s');
});

test('a read that comes back after the Engine\'s answering Turn began and ended ends at once',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('quick\nDELAY 1\nREPLY soon')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 const views=followSubagents(conversation,new AbortController().signal);
 assert.equal((await views.next()).value[0].state,'working');
 fake.settings.chat.release(id);
 assert.equal((await views.next()).value[0].state,'done');
 // Away while the Engine's Turn begins and ends: the read still knows it began.
 await ended(conversation,2);
 const at=Date.now();
 assert.equal((await views.next()).done,true);
 assert.ok(Date.now()-at<5000,'not held for the wait meant for a Turn yet to begin');
});

test('a sub-agent still working when the Conversation moves to another session is let go, and its reader told',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('slow\nDELAY 1\nREPLY late')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 const seen=[];
 const reading=(async()=>{ for await(const views of followSubagents(conversation,new AbortController().signal)) seen.push(views.length); })();
 await until(()=>seen.length,'the first view');
 const other=randomUUID();
 const opened=await openTurns(connection,{conversation:other,session:null});
 assert.equal((await openTurns(connection,{conversation,session:opened.session})).state,'open');
 await reading;
 assert.deepEqual(seen,[1,0]);
 assert.deepEqual(subagents(conversation),[]);
 fake.settings.chat.release(id);
});

test('a sub-agent still working when the Engine restarts is let go, and its reader told',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('slow\nDELAY 1\nREPLY late')});
 await ended(conversation);
 const seen=[];
 const reading=(async()=>{ for await(const views of followSubagents(conversation,new AbortController().signal)) seen.push(views.length); })();
 await until(()=>seen.length,'the first view');
 fake.settings.chat.restart();
 await reading;
 assert.deepEqual(seen,[1,0]);
 assert.deepEqual(subagents(conversation),[]);
});

test('a sub-agent that fails is told as failed, and a reader of a Conversation with none ends at once',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('broken\nFAIL\nREPLY could not')});
 await ended(conversation);
 await until(()=>subagents(conversation)[0]?.state==='failed','the sub-agent to fail');
 const none=[];
 for await(const views of followSubagents(randomUUID(),new AbortController().signal)) none.push(views);
 assert.deepEqual(none,[[]]);
});

test('a sub-agent working when the socket drops is followed again once it comes back, with no Turn open',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:handOver('slow\nDELAY 1\nCALL skills_list {}\nREPLY back')});
 await ended(conversation);
 const id=subagents(conversation)[0].id;
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 await until(()=>fake.settings.chat.sockets.size===1,'the holder to open it again');
 fake.settings.chat.release(id);
 const done=await until(()=>subOf(conversation,id)?.state==='done'&&subOf(conversation,id),'the sub-agent to end');
 assert.deepEqual(done.lines,[{tool:'skills_list',preview:null}]);
});

// A rate limit's reset (#1493): the Engine ends a Turn whose model calls the provider refused for its rate limit with the
// moment the limit lifts (section 15 of the probe). The holder retries it then, as Hermes Desktop's Retry does: the
// session cut before the person's message and its words sent again, so the Conversation holds it once.
const rows=session=>fake.settings.sessions.get(session).messages.filter(row=>['user','assistant'].includes(row.role)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''} ${row.content.split('\n').at(-1)}`);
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

test('a rate-limited first message is retried too, the session cut to nothing before it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 1\nREPLY first try'});
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','end failed','turn','first ','try','end done']);
 assert.deepEqual(rows(session),['user REPLY first try','assistant first try']);
});

test('a message staging an image lets the scheduled retry go first, so the retry never carries its image (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'LIMIT 60\nREPLY never retried'});
 await ended(conversation);
 const retry=turnEvents(conversation,0).at(-1).retry.turn;
 assert.equal(letRetryGo({conversation}),true);
 const let_=turnEvents(conversation,0).at(-1);
 assert.deepEqual([let_.turn,let_.outcome,let_.cause],[retry,'stopped','rateLimit']);
 assert.equal(scheduledRetry(conversation),null);
 assert.equal(letRetryGo({conversation}),false);
});

test('Cancel stops the retry before it is sent, and leaves the person\'s message to send again',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'LIMIT 60\nREPLY never retried'});
 await ended(conversation);
 const retry=turnEvents(conversation,0).at(-1).retry.turn;
 // Stop names the retry as it names any open Turn; nothing reaches the Engine.
 assert.equal(await stopTurn({conversation,turn:retry}),'stopped');
 const cancelled=turnEvents(conversation,0).at(-1);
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
  const retry=turnEvents(conversation,0).at(-1).retry.turn;
  // The reset comes and the retry reads the session's history; it is held there while the person acts.
  let release=()=>{}; let reading=false;
  fake.settings.chat.beforeHistory=()=>{ reading=true; return new Promise(resolve=>{ release=resolve; }); };
  await until(()=>reading,'the retry to read the session');
  const next=act==='send'?await sendTurn({conversation,text:'REPLY the next one'}):null;
  if(act==='cancel') assert.equal(await stopTurn({conversation,turn:retry}),'stopped');
  // The retry's end is read as it comes: the holder keeps the last two Turns' events.
  const letGo=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===retry);
  assert.equal(letGo?.outcome,'stopped',act);
  if(next) await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===next.turn),'the next message to end');
  // The held read is answered; a send after it reaches the holder's socket after that answer, so once its Turn has
  // ended the retry has gone on from the read: it cut and sent, or let go.
  const answered=fake.settings.chat.historiesAnswered;
  release();
  await until(()=>fake.settings.chat.historiesAnswered>answered,'the held read to be answered');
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
 const retry=turnEvents(conversation,0).at(-1).retry.turn;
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
 const first=turnEvents(conversation,0).at(-1);
 fake.settings.chat.beforeHistory=ws=>{ ws.terminate(); };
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
 const retry=turnEvents(conversation,0).at(-1).retry.turn;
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
 const first=turnEvents(conversation,0).at(-1);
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
 const retry=turnEvents(conversation,0).at(-1).retry.turn;
 const next=await sendTurn({conversation,text:'REPLY the next one'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===next.turn),'the next message to end');
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='end').map(event=>[event.turn===retry?'retry':event.turn===next.turn?'next':'failed',event.outcome]),
  [['failed','failed'],['retry','stopped'],['next','done']]);
 assert.equal(scheduledRetry(conversation),null);
});

// #1492: a person's reaction on a message of their Conversation, kept by the Engine on the message's own row.
test('a reaction on a reply is kept on its row of the session, replaced by another, taken off, and starts no Turn',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY Here are the three subject lines.'});
 await ended(conversation);
 const rows=fake.settings.sessions.get(session).messages;
 const reply=rows.findLast(row=>row.role==='assistant'&&row.content);
 const turns=turnEvents(conversation,0).length;
 assert.deepEqual(await reactTurn({conversation,row:reply.id,emoji:'👍'}),{state:'reacted',reactions:[{emoji:'👍',author:'user'}]});
 assert.deepEqual(reply.display_metadata.reactions.map(({emoji,author})=>({emoji,author})),[{emoji:'👍',author:'user'}]);
 assert.deepEqual(await reactTurn({conversation,row:reply.id,emoji:'❤️'}),{state:'reacted',reactions:[{emoji:'❤️',author:'user'}]});
 assert.deepEqual(await reactTurn({conversation,row:reply.id,emoji:null}),{state:'reacted',reactions:[]});
 assert.equal(reply.display_metadata,undefined,'nothing is left on the row');
 assert.equal(turnEvents(conversation,0).length,turns,'no Turn began');
 assert.equal(openTurn(conversation),null);
});

test('a reaction on a row that is not the Conversation\'s session is refused, and one on a Conversation not open is not sent',async()=>{
 const conversation=randomUUID(); const other=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const {session:theirs}=await openTurns(connection,{conversation:other,session:null});
 await sendTurn({conversation:other,text:'REPLY theirs'});
 await ended(other);
 const row=fake.settings.sessions.get(theirs).messages.findLast(each=>each.role==='assistant').id;
 assert.deepEqual(await reactTurn({conversation,row,emoji:'👍'}),{state:'missing'});
 assert.equal(fake.settings.sessions.get(theirs).messages.find(each=>each.id===row).display_metadata,undefined);
 assert.deepEqual(await reactTurn({conversation:randomUUID(),row,emoji:'👍'}),{state:'notOpen'});
});

test('opened only to react, a session the Engine does not hold is missing, and none is made for it',async()=>{
 const conversation=randomUUID(); const sessions=fake.settings.sessions.size;
 assert.deepEqual(await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`,resumeOnly:true}),{state:'missing'});
 assert.equal(fake.settings.sessions.size,sessions);
 assert.equal(heldSession(conversation),null);
});

test('the model\'s reasoning is the Turn\'s thinking, timed from the Turn\'s start to its last words of thought, and its time is kept with the Turn\'s end',async t=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 // The clock is the test's: the Turn begins and starts thinking at 1000, thinks on until 13000, then runs a Step and
 // writes its reply.
 t.mock.timers.enable({apis:['Date'],now:1000});
 await sendTurn({conversation,text:'THINK Totals by channel\nDELAY 1\nTHINK first.\nCALL skills_list {}\nREPLY Here it is.'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='thought'&&event.text.includes('channel')),'the thinking to stream');
 assert.equal(turnEvents(conversation,0).filter(event=>event.kind==='thought').at(-1).ms,0,'how long it has thought so far');
 t.mock.timers.setTime(13000);
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='step'),'the Step to start');
 t.mock.timers.setTime(20000);
 await ended(conversation);
 const thoughts=turnEvents(conversation,0).filter(event=>event.kind==='thought');
 assert.equal(thoughts.map(event=>event.text).join(''),'Totals by channel\nfirst.\n');
 assert.equal(thoughts.at(-1).ms,12000,'from the Turn\'s start to its last words of thought');
 assert.deepEqual(read(conversation).filter(line=>!line.startsWith('thought')),['turn','skills_list started','skills_list done','Here ','it ','is.','end done']);
 const end=turnEvents(conversation,0).find(event=>event.kind==='end');
 // Writing the reply after the thinking is no thinking: its time is the thinking's alone.
 assert.equal(end.thought,12000);
 assert.equal(thoughtTime(conversation,end.row),12000,'read back by the row of the message the Turn answered');
 assert.equal(thoughtTime(conversation,end.row+1000),null);
 // The Engine keeps the reasoning in its session; gtmworks keeps none of it.
 assert.equal(fake.settings.sessions.get(session).messages.find(row=>row.role==='assistant').reasoning,'Totals by channel\nfirst.');
});

test('a Turn with no reasoning has no thinking, and no time is kept for it',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY plain'});
 await ended(conversation);
 const end=turnEvents(conversation,0).find(event=>event.kind==='end');
 assert.equal(turnEvents(conversation,0).some(event=>event.kind==='thought'),false);
 assert.equal('thought' in end,false);
 assert.equal(thoughtTime(conversation,end.row),null);
});

test('thinking played back after the socket dropped keeps its words but no time, which this process cannot know',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nTHINK Thought while nobody listened.\nREPLY after the drop'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='turn'),'the Turn to begin');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 const thoughts=turnEvents(conversation,0).filter(event=>event.kind==='thought');
 assert.equal(thoughts.map(event=>event.text).join(''),'Thought while nobody listened.\n');
 assert.ok(thoughts.every(event=>!('ms' in event)));
 const end=turnEvents(conversation,0).find(event=>event.kind==='end');
 assert.equal('thought' in end,false);
 assert.equal(thoughtTime(conversation,end.row),null);
});

// #1486: a Turn lives on the Engine, not in gtmworks's process. forgetTurns() is that process starting again: every
// socket is closed and nothing it held is kept, while the fake Engine runs on.
const restartHolder=()=>forgetTurns();
// A Step that asks the Engine's approval first, as a plugin's hook does (the probe's line 4.1): a new rule key each call.
const guardedStep=()=>fake.settings.chat.tools.set('guarded',{approval:()=>({command:'guarded',description:'a guarded act',pattern_key:`guarded:${randomUUID()}`}),run:()=>({ran:true})});


test('gtmworks restarted mid-Turn: the Engine names the session it runs, and the Turn is followed whole from its start, once',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'CALL skills_list {}\nDELAY 1\nREPLY all of it'});
 await until(()=>liveOf(session)?.running,'the Turn to run');
 restartHolder();
 assert.equal(openTurn(conversation),null,'the new process holds nothing of it');
 assert.deepEqual([...await runningSessions(connection)],[session]);
 assert.equal(await recoverTurns(connection,{conversation,session}),true);
 assert.ok(openTurn(conversation),'its Turn is open again');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','skills_list started','skills_list done','all ','of ','it','end done']);
 // A Conversation whose session runs nothing is not resumed.
 const idle=randomUUID();
 const other=await openTurns(connection,{conversation:idle,session:null});
 await sendTurn({conversation:idle,text:'REPLY done'});
 await ended(idle);
 restartHolder();
 assert.equal(await recoverTurns(connection,{conversation:idle,session:other.session}),false);
 assert.equal(openTurn(idle),null);
});

test('the Engine restarted mid-Turn: the Turn and the message queued behind it end as not finished, the message stays, and the next one runs',async()=>{
 fake.settings.chat.autoContinue=false;
 guardedStep();
 try {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  // Its first Step is done and its second waits on the Engine's approval when the Engine restarts.
  const first=await sendTurn({conversation,text:'CALL skills_list {}\nCALL guarded {}\nREPLY never'});
  await until(()=>openTurn(conversation)===first.turn&&liveOf(session)?.pending.size===1,'the Turn to wait mid-way');
  const queued=await sendTurn({conversation,text:'REPLY queued'});
  assert.equal(queued.state,'queued');
  fake.settings.chat.restart();
  await ended(conversation,2);
  const ends=turnEvents(conversation,0).filter(event=>event.kind==='end');
  assert.deepEqual(ends.map(event=>[event.turn,event.outcome,event.cause]),[[queued.turn,'failed','restarted'],[first.turn,'failed','restarted']]);
  assert.equal(openTurn(conversation),null,'no Turn is left open');
  // The person's message and the Step the Turn made are the session's, as the Engine kept them.
  const rows=fake.settings.sessions.get(session).messages;
  assert.ok(rows.some(row=>row.role==='user'&&row.content.includes('REPLY never')));
  assert.ok(rows.some(row=>row.role==='tool'&&row.tool_name==='skills_list'));
  const next=await sendTurn({conversation,text:'REPLY after the restart'});
  assert.equal(next.state,'started');
  await ended(conversation,3);
  assert.deepEqual(read(conversation).slice(-4),['after ','the ','restart','end done']);
 } finally { fake.settings.chat.autoContinue=true; }
});

test('the Engine restarted mid-Turn runs the cut turn again on its own: the cut one ends as not finished, and the Engine\'s is followed to its reply',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY picked up'});
 await until(()=>openTurn(conversation)===first.turn&&liveOf(session)?.running,'the Turn to run');
 fake.settings.chat.restart();
 // The holder's socket comes back, resumes the session, and the Engine runs the cut turn again with its note.
 await until(()=>liveOf(session)?.running,'the Engine to run it again');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 const events=turnEvents(conversation,0);
 const ends=events.filter(event=>event.kind==='end');
 assert.deepEqual(ends.map(event=>[event.turn===first.turn,event.outcome,event.cause]),[[true,'failed','restarted'],[false,'done',undefined]]);
 assert.deepEqual(read(conversation).slice(-3),['picked ','up','end done']);
 assert.ok(fake.settings.sessions.get(session).messages.some(row=>row.role==='user'&&row.display_kind==='auto_continue'));
});

test('an approval waiting when gtmworks restarted is still open in the new process, and its answer lets the Step run',async()=>{
 guardedStep();
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'CALL guarded {}\nREPLY allowed'});
 await until(()=>liveOf(session)?.pending.size===1,'the approval to be asked');
 restartHolder();
 assert.equal(await recoverTurns(connection,{conversation,session}),true);
 const {ask}=await asking(conversation,'permission');
 assert.equal(await chooseTurn({conversation,turn:openTurn(conversation),request:ask.id,choice:'once'}),'answered');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','guarded started','asks permission','settled once','guarded done','allowed','end done']);
 assert.ok(fake.settings.sessions.get(session).messages.some(row=>row.role==='tool'&&row.content.includes('"ran": true')));
});

test('an approval the Engine withdrew while gtmworks restarted is never asked and takes no answer; the one asked after is',async()=>{
 guardedStep();
 const before=fake.settings.chat.approvalTimeout;
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'CALL guarded {}\nCALL guarded {}\nREPLY after both'});
 await until(()=>liveOf(session)?.pending.size===1,'the first approval to be asked');
 restartHolder();
 // The first is withdrawn by the Engine's own time limit while no socket is there; the second is then asked.
 const [[withdrawn,first]]=[...liveOf(session).pending.entries()];
 first.settle({timedOut:true},'timeout');
 await until(()=>liveOf(session).pending.size===1&&[...liveOf(session).pending.values()][0]!==first,'the second approval to be asked');
 assert.equal(await recoverTurns(connection,{conversation,session}),true);
 const turn=openTurn(conversation);
 const {ask}=await asking(conversation,'permission');
 assert.notEqual(ask.id,withdrawn);
 assert.equal(askedTurn({conversation,turn,request:withdrawn}),null);
 assert.equal(await chooseTurn({conversation,turn,request:withdrawn,choice:'once'}),'gone');
 assert.equal(await chooseTurn({conversation,turn,request:ask.id,choice:'deny'}),'answered');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','guarded started','guarded failed','guarded started','asks permission','settled deny','guarded failed','after ','both','end done']);
 fake.settings.chat.approvalTimeout=before;
});

test('the Engine restarted mid-Turn and the first ask for what was missed failed: the Engine\'s run again is still followed to its reply',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY picked up'});
 await until(()=>openTurn(conversation)===first.turn&&liveOf(session)?.running,'the Turn to run');
 // The socket comes back and resumes the session, which ends the cut Turn; its first catch-up then fails.
 fake.settings.chat.failReplay=1;
 fake.settings.chat.restart();
 await until(()=>fake.settings.chat.failReplay===0&&liveOf(session)?.running,'the Engine to run it again past a failed catch-up');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(read(conversation).slice(-3),['picked ','up','end done']);
});

test('a Turn whose start the Engine no longer keeps is still followed after gtmworks restarted: its approval is answered and it ends',async()=>{
 guardedStep();
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'CALL guarded {}\nREPLY allowed'});
 await until(()=>liveOf(session)?.pending.size===1,'the approval to be asked');
 restartHolder();
 // The Engine's ring has moved past the Turn's start (it keeps a session's last 512 events).
 const live=liveOf(session);
 const start=live.ring.findIndex(event=>event.type==='message.start');
 live.ring.splice(0,start+1);
 assert.equal(await recoverTurns(connection,{conversation,session}),true);
 assert.ok(openTurn(conversation),'its Turn is open');
 const {ask}=await asking(conversation,'permission');
 assert.equal(await chooseTurn({conversation,turn:openTurn(conversation),request:ask.id,choice:'once'}),'answered');
 await ended(conversation);
 assert.deepEqual(read(conversation).slice(-2),['allowed','end done']);
});

test('two reads recovering one Conversation at once both find its Turn: the second waits for the first one\'s resume',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY both'});
 await until(()=>liveOf(session)?.running,'the Turn to run');
 restartHolder();
 let resume=()=>{}; fake.settings.chat.beforeResume=new Promise(resolve=>{ resume=()=>resolve(undefined); });
 const first=recoverTurns(connection,{conversation,session});
 await until(()=>heldSession(conversation),'the first read to begin its resume');
 const second=recoverTurns(connection,{conversation,session});
 resume();
 assert.deepEqual(await Promise.all([first,second]),[true,true]);
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
});

test('a session the Engine refuses to resume is not recovered, and no session is made in its place',async()=>{
 const other='chat-other';
 fake.settings.profiles.set(other,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY mine'});
 await until(()=>liveOf(session)?.running,'the Turn to run');
 restartHolder();
 const sessions=fake.settings.sessions.size;
 // Asked on a profile the session is not of, the Engine refuses its resume.
 assert.equal(await recoverTurns({...connection,profile:other},{conversation,session}),false);
 assert.equal(fake.settings.sessions.size,sessions);
 assert.equal(heldSession(conversation),null);
 fake.settings.chat.release(liveOf(session).live);
});

// "/" (#1490): the Conversation's commands and Skills in gtmworks's words, and one run, as the probe ran them (section 5).
test('the commands and Skills of a Conversation are read from its session, a Skill added at once, before and after its session opens',async()=>{
 fake.settings.skills.set(PROFILE,new Map([['launch-report','---\nname: launch-report\ndescription: Write the launch report\n---\n\nWrite it.\n']]));
 const conversation=randomUUID();
 // A Conversation not sent to yet is read on its Agent's profile.
 const before=await readCommands(connection,{conversation});
 assert.equal(before.state,'read');
 assert.equal(before.catalogue.commands.length,98);
 assert.deepEqual(before.catalogue.commands.find(command=>command.name==='/steer'),{name:'/steer',category:'Session',description:before.catalogue.commands.find(command=>command.name==='/steer').description});
 assert.equal(before.catalogue.aliases['/snap'],'/snapshot');
 assert.deepEqual(before.catalogue.skills,[{name:'/launch-report',description:'Write the launch report',usage:0}]);
 assert.deepEqual(before.catalogue.quick,[]);
 // The profile's own quick commands are kept apart from the built-ins, by name, to be refused (lib/engine-commands.mjs).
 fake.settings.chat.quick.set('Report','Run the weekly report');
 const quick=await readCommands(connection,{conversation}).finally(()=>fake.settings.chat.quick.clear());
 assert.deepEqual(quick.catalogue.quick,['/report']);
 assert.equal(quick.catalogue.commands.length,98);
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.skills.get(PROFILE).set('brand-voice-check','---\nname: brand-voice-check\ndescription: Check copy\n---\n');
 const after=await readCommands(connection,{conversation});
 assert.deepEqual(after.catalogue.skills.map(skill=>skill.name),['/launch-report','/brand-voice-check']);
});

test('a Skill run gives the message its Turn sends, a built-in its words, and the Engine\'s refusal its own words',async()=>{
 fake.settings.skills.set(PROFILE,new Map([['launch-report','---\nname: launch-report\n---\n\nWrite it.\n']]));
 const conversation=randomUUID();
 assert.deepEqual(await runCommand({conversation,name:'/whoami',arg:''}),{state:'notOpen'});
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const skill=await runCommand({conversation,name:'/launch-report',arg:'for week 2',dispatch:true});
 assert.equal(skill.state,'send');
 assert.equal(skill.display,'/launch-report for week 2');
 assert.ok(skill.message.includes('Write it.')&&skill.message.includes('for week 2'));
 const sent=await sendTurn({conversation,text:skill.message});
 assert.equal(sent.state,'started');
 await ended(conversation);
 fake.settings.chat.outputs.set('history','Your conversation so far');
 assert.deepEqual(await runCommand({conversation,name:'/history',arg:''}),{state:'output',output:'Your conversation so far'});
 assert.equal((await runCommand({conversation,name:'/plan',arg:'a launch week'})).state,'send');
 assert.deepEqual(await runCommand({conversation,name:'/queue',arg:'',dispatch:true}),{state:'refused',message:'usage: /queue <prompt>'});
 // A command whose answer is lost on the socket may have run: it is `unknown`, never `unreachable`, so it is not run again.
 fake.settings.chat.dropOnCommand=true;
 const ranBefore=fake.settings.chat.ran.length;
 assert.deepEqual(await runCommand({conversation,name:'/title',arg:'Launch week'}),{state:'unknown'});
 assert.equal(fake.settings.chat.ran.length,ranBefore+1);
});

// #1502: Hermes's own side tasks and read-outs, as Hermes Desktop runs them (docs/engine-probes/conversation-socket.md
// lines 17.x).
test('a /btw is answered beside a running Turn, which it neither stops nor adds to, and a /bg runs in a session of its own',async()=>{
 const conversation=randomUUID();
 assert.deepEqual(await runSide({conversation,kind:'btw',text:'What did you reply first?'}),{state:'notOpen'});
 const opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const sent=await sendTurn({conversation,text:'DELAY 8\nREPLY the main reply'});
 assert.equal(sent.state,'started');
 const live=await until(()=>liveOf(opened.session),'the live session');
 await until(()=>fake.settings.chat.held.has(live.live),'the Turn to be held');
 // Asked while the Turn runs: its answer comes back, and the Turn goes on to its own reply.
 assert.deepEqual(await runSide({conversation,kind:'btw',text:'What did you reply first?'}),{state:'answered',text:'fake reply'});
 assert.ok(openTurn(conversation),'the Turn still runs');
 fake.settings.chat.release(live.live);
 await ended(conversation);
 assert.deepEqual(read(conversation).slice(-2),['reply','end done'],'the Turn ended with its own reply');
 assert.deepEqual(fake.settings.sessions.get(opened.session).messages.filter(row=>row.role!=='session_meta').map(row=>`${row.role} ${row.content}`),
  ['user DELAY 8\nREPLY the main reply','assistant the main reply'],'the side question added no row');
 // An answer that does not come within the wait is not shown: none will be; one with no words is the Engine's refusal.
 fake.settings.chat.holdBtw=true;
 assert.deepEqual(await runSide({conversation,kind:'btw',text:'And later?',wait:10}),{state:'asking'});
 fake.settings.chat.holdBtw=false; fake.settings.chat.release('btw');
 assert.deepEqual(await runSide({conversation,kind:'btw',text:''}),{state:'refused',message:'text required'});
 // /bg: a stored session of its own in the same profile, which a Conversation opens and goes on in as any other.
 const background=await runSide({conversation,kind:'background',text:'REPLY done in the background'});
 assert.equal(background.state,'background');
 assert.match(background.session,/^bg_[0-9a-f]{6}$/);
 const own=fake.settings.sessions.get(background.session);
 assert.equal(own.profile,PROFILE);
 await until(()=>own.messages.length===2,'the background reply');
 assert.deepEqual(own.messages.map(row=>`${row.role} ${row.content}`),['user REPLY done in the background','assistant done in the background']);
 const other=randomUUID();
 const reopened=await openTurns(connection,{conversation:other,session:background.session});
 assert.deepEqual(reopened,{state:'open',session:background.session,made:false});
 await sendTurn({conversation:other,text:'REPLY the background session goes on'});
 await ended(other);
 assert.equal(read(other).slice(1,-1).join(''),'the background session goes on');
});

test('a /bg\'s own Conversation has its Turn open until the Engine says the task is done, whatever is run or sent there meanwhile, and nothing here stops it',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.holdBackground=true;
 try {
  const made=randomUUID();
  const background=await runSide({conversation,kind:'background',text:'REPLY written while away',follow:made});
  assert.equal(background.state,'background');
  // Its page follows it as any Turn: open, the Agent working, until the task's end, then it reads the session.
  assert.equal(openTurn(made),background.session);
  assert.deepEqual(turnEvents(made,0).map(event=>`${event.kind} ${event.turn}`),[`turn ${background.session}`]);
  assert.equal(openTurn(conversation),null,'the asking Conversation has no Turn of it');
  const follow=new AbortController(); const heard=[];
  const reading=(async()=>{ for await(const event of followTurns(made,0,follow.signal)) { heard.push(`${event.kind}${event.kind==='end'?` ${event.outcome}`:''}`); if(event.kind==='end') follow.abort(); } })();
  assert.ok(fake.settings.chat.release('bg'));
  await reading;
  assert.deepEqual(heard,['turn','end done']);
  assert.equal(openTurn(made),null);
  assert.deepEqual(fake.settings.sessions.get(background.session).messages.map(row=>row.content),['REPLY written while away','written while away']);
  // Opened meanwhile, to run a command or to send in, it is still followed: the task is no Turn of the session's own, and
 // its end, when it comes, ends it. Nothing stops it from here: the Engine has no stop for a side task on its socket.
 const second=randomUUID();
 const again=await runSide({conversation,kind:'background',text:'REPLY still writing',follow:second});
 assert.equal(openTurn(second),again.session);
 assert.equal(backgroundOf(second),again.session);
 assert.deepEqual(await openTurns(connection,{conversation:second,session:again.session}),{state:'open',session:again.session,made:false});
 assert.equal(openTurn(second),again.session,'still followed once opened');
 assert.equal(await stopTurn({conversation:second,turn:again.session}),'notRunning');
 // Archiving asks about and stops the Turn a stop reaches, which the task is not.
 assert.equal(stoppableTurn(second),null);
 assert.equal(openTurn(second),again.session,'not stopped');
 fake.settings.chat.holdBackground=false;
 const sent=await sendTurn({conversation:second,text:'REPLY my own turn'});
 assert.equal(sent.state,'started');
 await ended(second);
 assert.equal(backgroundOf(second),again.session,'the person\'s own Turn leaves the task followed');
 assert.ok(fake.settings.chat.release('bg'));
 await until(()=>!backgroundOf(second),'the task\'s end');
 assert.equal(openTurn(second),null);
 assert.deepEqual(turnEvents(second,0).filter(event=>event.turn===again.session).map(event=>`${event.kind}${event.kind==='end'?` ${event.outcome}`:''}`),['turn','end done']);
 } finally { fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

test('a /bg\'s end that comes before its task is named still ends its Turn, and a Turn its person sends meanwhile is read before the task again',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 // The Engine's end of the task read before its answer naming it.
 fake.settings.chat.backgroundFirst=true;
 const early=randomUUID();
 try {
  const ran=await runSide({conversation,kind:'background',text:'REPLY quick',follow:early});
  assert.equal(ran.state,'background');
  assert.equal(openTurn(early),null,'not left working');
  assert.deepEqual(turnEvents(early,0).map(event=>`${event.kind}${event.kind==='end'?` ${event.outcome}`:''}`),['turn','end done']);
 } finally { fake.settings.chat.backgroundFirst=false; }
 // Read while the task runs: the task's view, marked as one nothing here stops. A message its person sends there is read
 // in the same read, to its end; the next read is the task's again, to its end.
 fake.settings.chat.holdBackground=true;
 try {
  const made=randomUUID();
  const task=(await runSide({conversation,kind:'background',text:'REPLY the task\'s reply',follow:made})).session;
  await openTurns(connection,{conversation:made,session:task});
  const read=async(stop)=>{ const lines=[]; const done=new AbortController(); for await(const line of turnLines(made,done.signal)) { lines.push(line); if(stop?.(line,lines)) break; if('end' in line) break; } done.abort(); return lines; };
  const first=read((line,lines)=>{ if(lines.length===1) void sendTurn({conversation:made,text:'REPLY mine'}); return false; });
  const lines=await first;
  assert.deepEqual(lines[0],{run:task,steps:[],now:null,background:true});
  const mine=lines.find(line=>line.run&&line.run!==task&&!('end' in line));
  assert.ok(mine,'the person\'s Turn is followed');
  assert.equal(mine.background,undefined,'its Stop is offered');
  assert.equal(lines.filter(line=>'delta' in line).map(line=>line.delta).join(''),'mine');
  assert.deepEqual(lines.at(-1),{end:'ended',run:mine.run});
  const next=read();
  assert.ok(fake.settings.chat.release('bg'));
  assert.deepEqual(await next,[{run:task,steps:[],now:null,background:true},{end:'ended',run:task}]);
 } finally { fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

test('/agents reads the sub-agents and the running background processes beside the session, and a slash worker\'s progress line is not shown',async()=>{
 const conversation=randomUUID();
 assert.deepEqual(await readAgents({conversation}),{state:'notOpen'});
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 assert.deepEqual(await readAgents({conversation}),{state:'agents',agents:[],processes:[]});
 fake.settings.chat.listedSubagents=[{subagent_id:'sa-1',goal:'Draft the launch posts',status:'running',tool_count:3,depth:1},{subagent_id:'sa-2',status:'completed',depth:2}];
 fake.settings.chat.processes=[{session_id:'p-1',command:'npm run build',status:'running'},{session_id:'p-2',command:'ls',status:'exited'}];
 try {
  assert.deepEqual(await readAgents({conversation}),{state:'agents',
   agents:[{goal:'Draft the launch posts',status:'running',tools:3,depth:1},{goal:'sa-2',status:'completed',tools:0,depth:2}],processes:[{command:'npm run build'}]});
 } finally { fake.settings.chat.listedSubagents=[]; fake.settings.chat.processes=[]; }
 assert.deepEqual(await runCommand({conversation,name:'/skills',arg:'pending'}),{state:'output',output:'No pending skills writes.'});
 assert.deepEqual(await runCommand({conversation,name:'/memory',arg:'pending'}),{state:'output',output:'No pending memory writes.'});
});

test('a branch is a new session with the messages up to the reply; its own Turn leaves the original as it was, and a branch asked again is the same',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY the first reply'}); await ended(conversation);
 await sendTurn({conversation,text:'REPLY the second reply'}); await ended(conversation,2);
 const person=randomUUID(), branch=randomUUID();
 // Up to the first reply: the person's message and the reply, the two rows a person reads.
 const branched=await branchTurns({conversation,person,branch,count:2,name:'First · branch'});
 assert.equal(branched.state,'branched');
 assert.notEqual(branched.session,session);
 const copied=fake.settings.sessions.get(branched.session);
 assert.deepEqual(copied.messages.map(row=>`${row.role} ${row.content}`),['user REPLY the first reply','assistant the first reply']);
 assert.equal(copied.parent_session_id,session);
 assert.equal((await branchTurns({conversation,person,branch,count:2,name:'First · branch'})).session,branched.session,'the same branch asked again is the same');
 // The branch's own Conversation takes its Turn on its own session; the original's holds none of it.
 const child=randomUUID();
 assert.equal((await openTurns(connection,{conversation:child,session:branched.session})).made,false);
 await sendTurn({conversation:child,text:'REPLY only in the branch'}); await ended(child);
 assert.ok(!fake.settings.sessions.get(session).messages.some(row=>String(row.content).includes('only in the branch')));
 assert.equal(fake.settings.sessions.get(branched.session).messages.at(-1).content,'only in the branch');
});

// The fake Engine answers a key asked again with its branch whatever session asks (the widest the Engine could key them):
// the same branch id from another Conversation, or from another person, is still a branch of its own (#1678).
test('the same branch id asked of another Conversation or by another person never answers the first branch',async()=>{
 const person=randomUUID(), branch=randomUUID();
 const sessions=[];
 for(const asker of [person,person,randomUUID()]) {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  await sendTurn({conversation,text:'REPLY a reply'}); await ended(conversation);
  const made=await branchTurns({conversation,person:asker,branch,count:2});
  assert.equal(made.state,'branched');
  assert.equal(fake.settings.sessions.get(made.session).parent_session_id,session,'the branch is of the Conversation that asked');
  sessions.push(made.session);
 }
 assert.equal(new Set(sessions).size,3);
});

test('a branch of a Conversation not open, or with nothing to carry, makes nothing',async()=>{
 assert.equal((await branchTurns({conversation:randomUUID(),person:randomUUID(),branch:randomUUID(),count:1})).state,'notOpen');
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 assert.equal((await branchTurns({conversation,person:randomUUID(),branch:randomUUID(),count:1})).state,'empty');
});

// #1329: the socket's Step events carry Hermes's own labels (v0.23.0 tui_gateway/tool_progress.py, `labels`): a connected
// app's call is its label, a built-in tool called directly has none and keeps its name, and the bridge's tool_call is one
// Step for each call it carries, each with its own label and its own raw preview, as the session's read draws them.
test('a Step reads Hermes\'s label from the socket, a call with none keeps its name, and a bridge call is each call it carries, each ending as its own answer',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.tools.set('connectors__gmail__send_email',{run:args=>args.text==='Hello Karim'?{error:'no such address'}:{id:'m-1'}});
 const calls=[
  'CALL connectors__gmail__send_email {"context":"to mona@example.com","text":"Hello Mona"}',
  'CALL skills_list {}',
  'CALL tool_call {"calls":[{"name":"connectors__gmail__send_email","arguments":{"text":"Hello Karim"}},{"name":"connectors__gmail__send_email","arguments":{"text":"Hello Hoda"}}]}'];
 await sendTurn({conversation,text:`${calls.join('\n')}\nREPLY Sent.`});
 await ended(conversation);
 const steps=turnEvents(conversation,0).filter(event=>event.kind==='step').map(event=>event.step);
 assert.deepEqual(steps.filter(step=>step.state==='started').map(step=>[step.tool,step.label??null,step.preview]),[
  ['connectors__gmail__send_email','Gmail · send email','to mona@example.com'],
  ['skills_list',null,null],
  ['connectors__gmail__send_email','Gmail · send email','Hello Karim'],
  ['connectors__gmail__send_email','Gmail · send email','Hello Hoda']]);
 // Each call the bridge carried ends with it, by its own name and with its own answer, as the session's read draws it.
 const bridged=steps.filter(step=>step.state==='started').slice(2).map(step=>step.call);
 assert.deepEqual(steps.filter(step=>step.state!=='started'&&bridged.includes(step.call)).map(step=>[step.call,step.state]),[[bridged[0],'failed'],[bridged[1],'done']]);
 assert.equal(new Set(steps.map(step=>step.call)).size,4);
});

// #1329: a bridge call refused as a whole, with no answer of each call, fails every call it carried, as the merge base's
// one bridge Step did; one the bridge refuses runs none of them.
test('a bridge call refused as a whole fails each call it carried, and runs none of them',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 let ran=0;
 fake.settings.chat.tools.set('cronjob_manage',{run:()=>{ ran++; return {success:true}; }});
 fake.settings.chat.tools.set('kanban_create',{run:()=>{ ran++; return {ok:true}; }});
 await sendTurn({conversation,text:'CALL tool_call {"calls":[{"name":"cronjob_manage","arguments":{"name":"a"}},{"name":"kanban_create","arguments":{"title":"b"}}]}\nREPLY Tried.'});
 await ended(conversation);
 const steps=turnEvents(conversation,0).filter(event=>event.kind==='step').map(event=>event.step);
 assert.deepEqual(steps.filter(step=>step.state!=='started').map(step=>[step.tool,step.state]),[['cronjob_manage','failed'],['kanban_create','failed']]);
 assert.equal(ran,0);
 // A call that answers only success:false, with no error and no answer of each call, reads failed too.
 fake.settings.chat.tools.set('cronjob_manage',{run:()=>({success:false})});
 await sendTurn({conversation,text:'CALL tool_call {"calls":[{"name":"cronjob_manage","arguments":{"name":"a"}}]}\nREPLY Tried again.'});
 await ended(conversation,2);
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='step'&&event.step.state!=='started').at(-1).step.state,'failed');
});

// #1485: what leans on a Conversation's work reads its Turns from the holder: an Agent's face and the list's status.
test('a Turn open is its Agent\'s work, waiting on its person while the Engine asks an approval, and none once it ends',async()=>{
 const conversation=randomUUID(); const company=randomUUID(); const agent=randomUUID();
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
 try {
  const opened=await openTurns(connection,{conversation,session:null,of:{company,agent}});
  assert.equal(opened.state,'open');
  assert.deepEqual(openTurnsOf(company),[]);
  await sendTurn({conversation,text:'CALL web_search {"query":"courses"}\nREPLY found'});
  const live=await until(()=>liveOf(opened.session),'the live session');
  await until(()=>live.pending.size&&turnWaits(conversation),'the approval');
  assert.deepEqual(openTurnsOf(company),[{conversation,agent}]);
  assert.deepEqual(openTurnsOf(randomUUID()),[],'another Company\'s Agents do no work of it');
  for(const pending of [...live.pending.values()]) pending.settle({choice:'once'},'resolved');
  await ended(conversation);
  assert.equal(turnWaits(conversation),false);
  assert.deepEqual(openTurnsOf(company),[]);
 } finally { fake.settings.chat.tools.delete('web_search'); }
});

test('a Turn the Engine moved to the Fallback model settles naming the provider and model that served it; a stopped one names none',async()=>{
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'REPLY on the chosen model'});
 assert.deepEqual(await turnSettled(conversation,first.turn),{outcome:'done',served:{provider:'custom',model:'fake-model'}});
 fake.settings.chat.fallbackFor=profile=>profile===PROFILE?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  const moved=await sendTurn({conversation,text:'REPLY on the fallback'});
  assert.deepEqual(await turnSettled(conversation,moved.turn),{outcome:'done',served:{provider:'anthropic',model:'claude-sonnet-4-6'}});
  const held=await sendTurn({conversation,text:'DELAY 30\nREPLY never'});
  await until(()=>openTurn(conversation)===held.turn&&liveOf(opened.session)?.running,'the held Turn');
  const settling=turnSettled(conversation,held.turn);
  assert.equal(await stopTurn({conversation}),'stopped');
  assert.deepEqual(await settling,{outcome:'stopped',served:null});
 } finally { fake.settings.chat.fallbackFor=null; }
 assert.deepEqual(read(conversation).filter(line=>line.startsWith('end')),['end done','end stopped']);
});

test('a Turn whose socket dropped after its end, before the Engine said what served it, names that model once the session is resumed',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.fallbackFor=profile=>profile===PROFILE?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  fake.settings.chat.dropSettled=true;
  const sent=await sendTurn({conversation,text:'REPLY dropped after'});
  assert.deepEqual(await turnSettled(conversation,sent.turn),{outcome:'done',served:{provider:'anthropic',model:'claude-sonnet-4-6'}});
  assert.deepEqual(read(conversation),['turn','dropped ','after','end done'],'the Turn ends once');
  assert.equal(liveOf(session).running,false);
 } finally { fake.settings.chat.fallbackFor=null; fake.settings.chat.dropSettled=false; }
});

test('a resumed session\'s model is not given to a Turn that ended while the socket came back',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.fallbackFor=profile=>profile===PROFILE?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  fake.settings.chat.dropSettled=true;
  // The next Turn begins and ends while the holder asks what it missed, and its settled session.info is lost too.
  fake.settings.chat.beforeReplay=chat=>{
   const socket=chat.socket; chat.socket=null;
   fake.settings.chat.dropSettled=true; fake.settings.chat.begin(chat,'REPLY later');
   chat.socket=socket;
  };
  const first=await sendTurn({conversation,text:'REPLY dropped after'});
  await ended(conversation,2);
  const later=turnEvents(conversation,0).filter(event=>event.kind==='turn').at(-1);
  assert.notEqual(later.turn,first.turn);
  // The resumed info was read before the later Turn ran: it names neither Turn for certain, so neither takes it.
  assert.deepEqual(await turnSettled(conversation,later.turn,{wait:300}),{outcome:'done',served:null},'the resumed model is not taken for the later Turn');
  assert.deepEqual(await turnSettled(conversation,first.turn,{wait:300}),{outcome:'done',served:null});
  assert.equal(liveOf(session).running,false);
 } finally { fake.settings.chat.fallbackFor=null; fake.settings.chat.dropSettled=false; fake.settings.chat.beforeReplay=null; }
});

test('a session attached again only for its ended Turn\'s model, whose playback fails, holds up no Turn open on the socket',async()=>{
 const settlingOne=randomUUID(); const working=randomUUID();
 const settlingOpened=await openTurns(connection,{conversation:settlingOne,session:null});
 const workingOpened=await openTurns(connection,{conversation:working,session:null});
 const held=await sendTurn({conversation:working,text:'DELAY 30\nREPLY still working'});
 await until(()=>openTurn(working)===held.turn&&liveOf(workingOpened.session)?.running,'the working Turn');
 // Every playback of the settling session fails; the working session's is answered.
 const failSettling=chat=>{ if(chat.stored===settlingOpened.session) fake.settings.chat.failReplay=1; fake.settings.chat.beforeReplay=failSettling; };
 fake.settings.chat.beforeReplay=failSettling;
 try {
  fake.settings.chat.dropSettled=true;
  const sent=await sendTurn({conversation:settlingOne,text:'REPLY dropped after'});
  assert.deepEqual(await turnSettled(settlingOne,sent.turn,{wait:3000}),{outcome:'done',served:null});
  await until(()=>liveOf(workingOpened.session)?.socket,'the working session attached again');
  fake.settings.chat.release(liveOf(workingOpened.session).live);
  await ended(working);
  assert.deepEqual(read(working),['turn','still ','working','end done']);
 } finally { fake.settings.chat.dropSettled=false; fake.settings.chat.beforeReplay=null; fake.settings.chat.failReplay=0; }
});

test('an approval the Engine asked while the socket was away waits on its person once the socket is back',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null,of:{company:randomUUID(),agent:randomUUID()}});
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
 try {
  const sent=await sendTurn({conversation,text:'DELAY 1\nCALL web_search {"query":"courses"}\nREPLY found'});
  await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
  fake.settings.chat.release(liveOf(session).live);
  const live=await until(()=>liveOf(session).pending.size&&liveOf(session),'the approval, asked with no socket');
  await until(()=>turnWaits(conversation),'the Turn to wait on its person');
  for(const pending of [...live.pending.values()]) pending.settle({choice:'once'},'resolved');
  await ended(conversation);
  assert.equal(turnWaits(conversation),false);
 } finally { fake.settings.chat.tools.delete('web_search'); }
});

test('a turnSettled whose signal has already aborted answers at once',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'REPLY quick'});
 assert.equal(await turnSettled(conversation,sent.turn,{signal:AbortSignal.abort()}),null);
 await ended(conversation);
});

test('a Turn that ended while the socket was away, past what the Engine plays back, names the model that served it from the resumed session',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.fallbackFor=profile=>profile===PROFILE?{provider:'anthropic',model:'claude-sonnet-4-6'}:null;
 try {
  const away=await sendTurn({conversation,text:'DELAY 1\nREPLY gone'});
  await until(()=>openTurn(conversation)===away.turn,'the Turn to open');
  const settling=turnSettled(conversation,away.turn);
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
  fake.settings.chat.release(liveOf(session).live);
  await until(()=>!liveOf(session).running,'the Turn to end');
  // The Engine's ring moved past the Turn's end: the socket that comes back reads none of its events.
  liveOf(session).ring.length=0;
  assert.deepEqual(await settling,{outcome:'done',served:{provider:'anthropic',model:'claude-sonnet-4-6'}});
 } finally { fake.settings.chat.fallbackFor=null; }
});

test('a file, a folder and an image referenced with "@" are read in the sandbox and staged for the Turn; a link the Engine fetches; the reply reads them',async()=>{
 const conversation=randomUUID();
 const work=`/opt/data/work/${PROFILE}`;
 fake.settings.files.set(work,[{name:'plans',isFolder:true}]);
 fake.settings.files.set(`${work}/plans`,[{name:'brief.md',size:40,mtime:1},{name:'shot.png',size:8,mtime:1}]);
 fake.settings.fileBytes.set(`${work}/plans/brief.md`,{body:'The brief.\nREPLY The brief asks for spring.',type:'text/markdown'});
 fake.settings.fileBytes.set(`${work}/plans/shot.png`,{body:new Uint8Array([137,80,78,71,13,10,26,10]),type:'image/png'});
 fake.settings.chat.pages.set('https://example.com/launch','The launch page.');
 const opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 assert.equal(opened.state,'open');
 const engine={files:{list:folder=>listAgentFiles(connection,folder),download:file=>downloadAgentFile(connection,file)},attach:staged=>attachReference({conversation,...staged}),detach:path=>detachImage({conversation,path})};
 const ready=await prepareReferences(engine,'@file:plans/brief.md @folder:plans @image:plans/shot.png @url:https://example.com/launch what is asked?');
 assert.equal(ready.state,'ready');
 const text=ready.state==='ready'?ready.text:'';
 assert.equal(text,`@file:/opt/data/profiles/${PROFILE}/attachments/brief.md @file:/opt/data/profiles/${PROFILE}/attachments/plans-folder.txt @image:plans/shot.png @url:https://example.com/launch what is asked?`);
 const mine=fake.settings.chat.attachedImages.filter(image=>image.live===liveOf(opened.session).live);
 assert.deepEqual(mine.map(image=>[image.filename,image.bytes]),[['shot.png',8]]);
 const shot=mine[0].path;
 assert.deepEqual(ready.state==='ready'&&ready.images,[shot]);
 await sendTurn({conversation,text});
 await ended(conversation);
 // The model read the file's words, the folder's list and the page, and its reply comes from the file.
 const prompt=fake.settings.chat.prompts.at(-1);
 assert.match(prompt,/--- Attached Context ---/);
 assert.match(prompt,/The brief\./);
 assert.match(prompt,/The folder plans\/ of your work folder holds:\n- brief\.md \(40 B\)\n- shot\.png \(8 B\)/);
 assert.match(prompt,/🌐 @url:https:\/\/example\.com\/launch .*\nThe launch page\./);
 assert.deepEqual(fake.settings.chat.fetched.slice(-1),['https://example.com/launch']);
 // The image went with this Turn.
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[shot]);
 assert.equal(read(conversation).filter(word=>!['turn','end done'].includes(word)).join(''),'The brief asks for spring.');
 // The session keeps the message as it was sent, the references in it, and the line the Engine writes for the image it
 // took (probe line 18.18).
 assert.equal(fake.settings.sessions.get(opened.session)?.messages.find(row=>row.role==='user')?.content,`${text}\n@image:${shot}`);
 // The toolsets "@" offers are the session's own.
 const toolsets=await readToolsets({conversation});
 assert.equal(toolsets.state,'read');
 assert.deepEqual(toolsets.state==='read'&&toolsets.rows.map(row=>row.name),['web','memory','image_gen','browser','tts']);
 // An image staged for a message that did not go is let go, and the next Turn goes without it.
 const again=await prepareReferences(engine,'@image:plans/shot.png look');
 assert.equal(again.state,'ready');
 for(const path of again.state==='ready'?again.images:[]) assert.equal((await detachImage({conversation,path})).state,'detached');
 const turns=fake.settings.chat.turnImages.length;
 await sendTurn({conversation,text:'REPLY Nothing to see.'});
 await until(()=>fake.settings.chat.turnImages.length===turns+1,'the next Turn to begin');
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
 // An image whose answer comes late on an open socket is staged all the same: it is waited for and let go, so the next
 // Turn does not take it.
 fake.settings.chat.attachLate=300;
 const slow=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true,wait:50});
 assert.equal(slow.state,'unreachable');
 const next=fake.settings.chat.turnImages.length;
 await sendTurn({conversation,text:'REPLY Still nothing.'});
 await until(()=>fake.settings.chat.turnImages.length===next+1,'the Turn after it to begin');
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
});

test('a rate-limited Turn that carried an image is retried with the same image staged again (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const staged=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
 assert.equal(staged.state,'attached');
 const shot=staged.state==='attached'?staged.ref:'';
 const turns=fake.settings.chat.turnImages.length;
 await sendTurn({conversation,text:'LIMIT 1\nREPLY seen'});
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','end failed','turn','seen','end done']);
 // The first try and its retry each went with the image.
 assert.deepEqual(fake.settings.chat.turnImages.slice(turns),[[shot],[shot]]);
});

test('a retry whose submit is refused after it staged its images again lets them go, so the next message goes without them (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const staged=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
 assert.equal(staged.state,'attached');
 // The person's row leaves the session between the retry's read and its submit: the Engine refuses the cut.
 fake.settings.chat.onImageAttach=()=>{ const rows=fake.settings.sessions.get(session).messages; rows.splice(rows.findIndex(row=>row.role==='user')); };
 const sent=await sendTurn({conversation,text:'LIMIT 1\nREPLY refused retry'});
 const failed=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn),'the first try to end');
 await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===failed.retry.turn),'the retry to end');
 const turns=fake.settings.chat.turnImages.length;
 await sendTurn({conversation,text:'REPLY plain'});
 await until(()=>fake.settings.chat.turnImages.length===turns+1,'the next Turn to begin');
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
});

test('a message sent while the retry stages its images again lets the retry go and waits for it to let them go, so it goes without them (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const staged=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
 assert.equal(staged.state,'attached');
 const sent=await sendTurn({conversation,text:'LIMIT 1\nREPLY raced retry'});
 const failed=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn),'the first try to end');
 // The person sends a new message the moment the Engine stages the retry's image again, before it answers.
 /** @type {Promise<any>|null} */
 let racing=null;
 fake.settings.chat.onImageAttach=()=>{ racing=sendTurn({conversation,text:'REPLY the new one'}); };
 await until(()=>racing,'the new message to be sent');
 const raced=await racing;
 await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===raced.turn),'the new message to reply');
 // The retry was let go, and the new message went without its image.
 const letGo=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===failed.retry.turn);
 assert.equal(letGo?.outcome,'stopped');
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
});

test('images staged while a queued Turn begins stay the later message\'s, and its retry goes with them (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation),'the first Turn to open');
 const queued=await sendTurn({conversation,text:'REPLY second'});
 assert.equal(queued.state,'queued');
 const staged=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
 const shot=staged.state==='attached'?staged.ref:'';
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 await sendTurn({conversation,text:'LIMIT 1\nREPLY third'});
 await until(()=>read(conversation).join(' ').endsWith('third end done'),'the retry to reply');
 // The retry of the message the image was staged for stages it again.
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[shot]);
});

// A session from another app (#1498): the person's uploaded log is put on the Engine's disk, imported by the Engine into
// the Agent's profile, its folder removed, and the imported session then takes the Conversation's next Turn.
const logOf=rows=>new TextEncoder().encode(rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
const claudeLog=(id='claude-1')=>logOf([{type:'summary',summary:'Pricing page review'},
 {type:'user',sessionId:id,message:{role:'user',content:'Review the pricing page copy'}},
 {type:'assistant',sessionId:id,message:{role:'assistant',content:'Shorten the headline.'}}]);
const codexLog=()=>logOf([{type:'session_meta',payload:{id:'codex-1'}},
 {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Draft a launch email'}]}},
 {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Subject: We are live'}]}}]);
const leftOnDisk=()=>[...fake.settings.fileBytes.keys()].filter(path=>/^\/opt\/data\/\.(claude|codex)\//.test(path));

test('a Claude Code or Codex log is imported into the Agent\'s profile by the Engine, and its Conversation goes on as a Turn',async()=>{
 const imported=await importSession(connection,{source:'claude',data:claudeLog(`c-${randomUUID()}`)});
 assert.equal(imported.state,'imported');
 assert.equal(imported.again,false);
 const stored=fake.settings.sessions.get(imported.session);
 assert.equal(stored.profile,PROFILE,'into the Agent\'s own profile');
 assert.deepEqual(stored.messages.map(row=>`${row.role} ${row.content}`),['user Review the pricing page copy','assistant Shorten the headline.']);
 assert.deepEqual(leftOnDisk(),[],'the uploaded log is not left where the Engine lists it');
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:imported.session});
 assert.deepEqual(opened,{state:'open',session:imported.session,made:false});
 await sendTurn({conversation,text:'REPLY Carried on.'});
 await ended(conversation);
 assert.deepEqual(read(conversation).at(-1),'end done');
 assert.equal(fake.settings.sessions.get(imported.session).messages.at(-1).content,'Carried on.');
 const codex=await importSession(connection,{source:'codex',data:codexLog()});
 assert.equal(codex.state,'imported');
 assert.equal(fake.settings.sessions.get(codex.session).source,'codex-cli');
});

test('the same foreign session imported again is the profile\'s first import, said as again',async()=>{
 const id=`c-${randomUUID()}`;
 const first=await importSession(connection,{source:'claude',data:claudeLog(id)});
 const second=await importSession(connection,{source:'claude',data:claudeLog(id)});
 assert.deepEqual(second,{state:'imported',session:first.state==='imported'?first.session:'',again:true});
});

test('an import whose answer comes back unreadable is unknown, not unreachable, and the same log again is the import it made',async()=>{
 const id=`c-${randomUUID()}`;
 fake.settings.foreignAnswerLost=true;
 assert.deepEqual(await importSession(connection,{source:'claude',data:claudeLog(id)}),{state:'unknown'});
 const again=await importSession(connection,{source:'claude',data:claudeLog(id)});
 assert.equal(again.state==='imported'&&again.again,true,'the retry is given the import the lost answer made');
 assert.deepEqual(leftOnDisk(),[]);
});

test('a file that is not a session is refused as such, and nothing is left on the Engine\'s disk',async()=>{
 assert.deepEqual(await importSession(connection,{source:'claude',data:new TextEncoder().encode('just some notes\n')}),{state:'notSession'});
 assert.deepEqual(await importSession(connection,{source:'claude',data:codexLog()}),{state:'notSession'},'a Codex log said to be Claude Code\'s');
 assert.deepEqual(await importSession(connection,{source:'codex',data:new Uint8Array()}),{state:'notSession'});
 assert.deepEqual(leftOnDisk(),[]);
 assert.deepEqual(await importSession({...connection,managementAddress:'http://127.0.0.1:9'},{source:'claude',data:claudeLog()}),{state:'unreachable'});
});

// #1475: what a Step opens to, live: its arguments as it starts, then its answer and how long it took as it ends, and for a
// bridge call each call's own; a key it holds is left out of both.
test('a Step opens to its arguments as it starts and to its answer as it ends, a bridge call\'s each to its own',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.tools.set('terminal',{run:args=>({output:`ran ${args.command}\nAPI_KEY=abcd1234efgh`,exit_code:0})});
 fake.settings.chat.tools.set('connectors__gmail__send_email',{run:args=>args.text==='Hello Karim'?{error:'no such address'}:{id:'m-1'}});
 await sendTurn({conversation,text:'CALL terminal {"command":"ls /work","token":"t0ps3cr3t"}\nCALL tool_call {"calls":[{"name":"connectors__gmail__send_email","arguments":{"text":"Hello Karim"}},{"name":"connectors__gmail__send_email","arguments":{"text":"Hello Hoda"}}]}\nREPLY Done.'});
 await ended(conversation);
 const steps=turnEvents(conversation,0).filter(event=>event.kind==='step').map(event=>event.step);
 const [start,end]=steps.filter(step=>step.tool==='terminal');
 assert.deepEqual(start.detail.fields,[{name:'command',text:'ls /work'}]);
 assert.equal(start.detail.answer,null);
 assert.deepEqual(end.detail.fields,[{name:'command',text:'ls /work'},{name:'output',text:'ran ls /work'}]);
 assert.equal(typeof end.detail.seconds,'number');
 assert.ok(!JSON.stringify(steps).includes('t0ps3cr3t')&&!JSON.stringify(steps).includes('abcd1234efgh'),'a key is left out');
 const bridged=steps.filter(step=>step.tool==='connectors__gmail__send_email'&&step.state!=='started');
 assert.deepEqual(bridged.map(step=>[step.state,step.detail.error,JSON.parse(step.detail.args).text]),[['failed','no such address','Hello Karim'],['done',null,'Hello Hoda']]);
});

test('what a live Turn\'s Steps open to is held up to its budget; past it a Step opens once the reply is in',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.tools.set('read_file',{run:args=>({content:`${args.path}\n${'x'.repeat(63000)}`})});
 const calls=Array.from({length:40},(_,index)=>`CALL read_file {"path":"/work/f${index}.md"}`).join('\n');
 await sendTurn({conversation,text:`${calls}\nREPLY Done.`});
 await ended(conversation);
 const ends=turnEvents(conversation,0).filter(event=>event.kind==='step'&&event.step.state==='done').map(event=>event.step);
 assert.equal(ends.length,40);
 assert.ok(ends[0].detail,'the first Steps open live');
 assert.equal(ends.at(-1).detail,undefined,'the last are left to the session');
 const held=ends.reduce((sum,step)=>sum+(step.detail?.answer?.length??0)+(step.detail?.fields.reduce((one,field)=>one+field.text.length,0)??0),0);
 assert.ok(held<=2_000_000,`${held} letters held`);
});
