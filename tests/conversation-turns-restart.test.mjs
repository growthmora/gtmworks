import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { turnLines } from '../lib/conversation-live.mjs';
import { askedTurn, chooseTurn, heldSession, openTurn, openTurns, recoverTurns, runningSessions, sendTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, KEY, until, read, ended, liveOf, asking, restartHolder, guardedStep, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs).
// #1486: a Turn lives on the Engine, not in gtmworks's process: gtmworks or the Engine restarted mid-Turn, and the Turn
// followed again.

onTheFakeEngine();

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

test('the Engine restarted mid-Turn: the Turn and the message queued behind it end as not finished, the queued one lost, the first one stays, and the next one runs',async()=>{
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
  const held=fake.settings.sessions.get(session).messages;
  // A page follows the Turn open as the Engine restarts.
  const told=[]; const reading=(async()=>{ for await(const line of turnLines(conversation,AbortSignal.timeout(20000))) told.push(line); })();
  fake.settings.chat.restart();
  await ended(conversation,2);
  const ends=turnEvents(conversation,0).filter(event=>event.kind==='end');
  // The queued one went with the Engine's queue: it never began, and ends lost, so its page offers to send it again.
  assert.deepEqual(ends.map(event=>[event.turn,event.outcome,event.cause]),[[queued.turn,'failed','lost'],[first.turn,'failed','restarted']]);
  await reading;
  const end=told.at(-1);
  assert.deepEqual([end.run,end.restarted,end.dropped,end.unsent],[first.turn,true,[queued.turn],[queued.turn]]);
  assert.equal(openTurn(conversation),null,'no Turn is left open');
  // The person's message and the Step the Turn made are the session's, as the Engine kept them.
  const rows=fake.settings.sessions.get(session).messages;
  assert.ok(rows.some(row=>row.role==='user'&&row.content.includes('REPLY never')));
  assert.ok(rows.some(row=>row.role==='tool'&&row.tool_name==='skills_list'));
  // The resume retired the queued one's row, so no read draws it as waiting beside its "Not sent".
  assert.ok(!rows.some(row=>row.content==='REPLY queued'));
  assert.equal(rows,held,'the session keeps its one list, so a row a test adds to it later is read (#5722)');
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
