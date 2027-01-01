import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { heldSession, followTurns, lostAnswer, openTurn, openTurns, sendOpening, sendTurn, stopTurn, turnEvents, turnKey, turnRow, turnRows } from '../lib/engine/turns.mjs';
import { chatOf } from '../lib/engine/turns/chats.mjs';
import { askedRowWait } from '../lib/engine/turns/asked-row.mjs';
import { watchQueued } from '../lib/engine/turns/dropped.mjs';
import { giveTurns } from '../lib/engine/turns/handover.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { fake, connection, PROFILE, until, read, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). A
// message is a Turn on the socket (#1473): its session opened, made or resumed, its message sent, queued behind the
// Turn that runs, or lost on its way, and the Engine's row each Turn names.

onTheFakeEngine();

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

test('a Turn sent through an Outside assistant tells every reading page which assistant sent it, with no mark in the words (#2135)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const stop=new AbortController(); const heard=[];
 const reading=(async()=>{ for await(const event of followTurns(conversation,0,stop.signal)) { heard.push(event); if(event.kind==='end') break; } })();
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY Got it.',words:'Write the launch post.',via:'Claude'});
 await until(()=>heard.some(event=>event.kind==='sent'),'the sent line to reach the other reader');
 const line=heard.find(event=>event.kind==='sent');
 assert.deepEqual([line.turn,line.text,line.via],[sent.turn,'Write the launch post.','Claude'],'the words stay unmarked and the assistant rides beside them');
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the Turn\'s hold');
 await reading; stop.abort();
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

test('a send is held as opening from before its row names a session, and the session it made as made while the send or its Turn is under way (#1921)',async()=>{
 const conversation=randomUUID();
 // The send writes its row on the id gtmworks chose and reads its Agent's Engine before it opens the session: a read
 // then finds a session the Engine does not hold, which is the one being made.
 let checked=()=>{}; const checking=new Promise(resolve=>{ checked=()=>resolve(undefined); });
 let opened; let made;
 const sending=sendOpening(conversation,async()=>{
  await checking;
  opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
  // Made here: the Engine may answer a read of it as missing until its first Turn is stored.
  made=heldSession(conversation);
  return sendTurn({conversation,text:'DELAY 1\nREPLY stored'});
 });
 assert.deepEqual(heldSession(conversation),{opening:true});
 checked();
 assert.equal((await sending).state,'started');
 assert.equal(opened.state,'open');
 assert.deepEqual(made,{session:opened.session,made:true});
 // Its Turn runs: still made.
 assert.deepEqual(heldSession(conversation),{session:opened.session,made:true});
 fake.settings.chat.release(liveOf(opened.session).live);
 await ended(conversation);
 assert.deepEqual(heldSession(conversation),{session:opened.session});
 // A send refused after the open made a session starts no Turn: the session is the Engine's to answer, not made for good.
 const refused=randomUUID();
 const kept=await sendOpening(refused,async()=>{ const open=await openTurns(connection,{conversation:refused,session:null}); return open; });
 assert.deepEqual(heldSession(refused),{session:kept.session});
 // A send that throws lets the Conversation go all the same.
 const other=randomUUID();
 await assert.rejects(sendOpening(other,async()=>{ throw new Error('refused'); }));
 assert.equal(heldSession(other),null);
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

test('a message from the queue above the box (`idle`) is refused while a Turn runs, never queued by the Engine, and goes once it ended (#1500)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 // Sent, not begun yet: a Turn waiting to begin holds it back too.
 assert.deepEqual(await sendTurn({conversation,text:'REPLY too soon',idle:true}),{state:'busy'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 assert.deepEqual(await sendTurn({conversation,text:'REPLY too soon',idle:true}),{state:'busy'});
 assert.equal(liveOf(session).queue.length,0,'the Engine queued nothing');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 const second=await sendTurn({conversation,text:'REPLY second',idle:true});
 assert.equal(second.state,'started');
 await ended(conversation,2);
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>row.role==='user').map(row=>row.content),['DELAY 1\nREPLY first','REPLY second']);
});

test('two Conversations run at once on the Engine\'s one socket',async()=>{
 const a=randomUUID(); const b=randomUUID();
 // An earlier case's socket leaves the fake only once its close event arrives, which under load is after this case
 // starts: wait for those before opening this case's Conversations, so the count below is this case's own (#2107).
 await until(()=>fake.settings.chat.sockets.size===0,'the earlier cases\' sockets to close');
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

// #1589: a message handed to the Engine is a line of the Conversation's events from that moment, with the person's words,
// so a page that did not send it draws it before the reply begins; a person's other Conversation of the same Agent is
// told nothing of it.
test('a message sent from one page is read by the other before the reply, and another Conversation of the Agent is told nothing (#1589)',async()=>{
 const conversation=randomUUID(); const theirs=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await openTurns(connection,{conversation:theirs,session:null});
 const stop=new AbortController(); const heard=[];
 const reading=(async()=>{ for await(const event of followTurns(conversation,0,stop.signal)) { heard.push(event); if(event.kind==='end') break; } })();
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY read from both pages'});
 await until(()=>heard.some(event=>event.kind==='sent'),'the sent line to reach the other reader');
 assert.deepEqual(heard.filter(event=>event.kind==='sent').map(event=>[event.turn,event.text]),[[sent.turn,'DELAY 1\nREPLY read from both pages']]);
 assert.ok(!heard.some(event=>event.kind==='delta'),'before the reply begins');
 assert.deepEqual(turnEvents(theirs,0),[],'another person\'s Conversation of the same Agent is told nothing');
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the Turn\'s hold');
 await reading; stop.abort();
 assert.equal(heard.at(-1).outcome,'done');
});

// #1589: a message sent while a Turn runs is a line of its own at once, named by its Turn, as waiting; its row is the
// Engine's once its own Turn begins, which is how the page's copy makes way for the session's message.
test('a message queued behind a Turn is read at once as waiting, and its own Turn then names the Engine\'s row (#1589)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'DELAY 1\nREPLY second'});
 assert.equal(second.state,'queued');
 const stop=new AbortController(); const lines=turnLines(conversation,stop.signal,[],{sends:true});
 /** @type {{turn:string,text:string,row?:number|null}|null} */
 let told=null;
 for await(const line of lines) if(line.sent?.turn===second.turn) { told=line.sent; break; }
 stop.abort();
 assert.equal(told?.text,'DELAY 1\nREPLY second');
 assert.equal(told?.row,null,'no row until the message\'s own Turn begins');
 const waiting=fake.settings.sessions.get(session).messages.find(message=>message.role==='user'&&message.content.startsWith('DELAY 1\nREPLY second'));
 assert.equal(waiting?.display_metadata?._queued_prompt,true,'the Engine marks its row while it waits');
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the first Turn\'s hold');
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='turn'&&event.turn===second.turn),'the queued Turn to begin');
 const row=fake.settings.sessions.get(session).messages.find(message=>message.role==='user'&&message.content.startsWith('DELAY 1\nREPLY second'))?.id;
 assert.notEqual(row,waiting?.id,'its own Turn writes it again');
 await until(()=>turnRow(conversation,second.turn)===row,'the Engine\'s row of the queued message');
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the queued Turn\'s hold');
 await ended(conversation,2);
});

// #5168: the Engine runs every message that waits as one Turn, written as one row (probe line 24.9). The Turn is the first
// one's; the second begins with it, so no page draws it as waiting any more, and ends with it.
test('two messages queued behind a Turn begin and end together, as the Engine\'s one row holds them',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text:'DELAY 1\nREPLY second'});
 const third=await sendTurn({conversation,text:'and this'});
 const stop=new AbortController(); const lines=[]; const reading=(async()=>{ for await(const line of turnLines(conversation,stop.signal,[],{sends:true})) lines.push(line); })();
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the first Turn\'s hold');
 await reading;
 const after=[]; const next=(async()=>{ for await(const line of turnLines(conversation,stop.signal,[],{sends:true})) after.push(line); })();
 await until(()=>after.some(line=>line.sent?.joined),'the third message to be told as begun');
 const row=fake.settings.sessions.get(session).messages.findLast(message=>message.role==='user');
 assert.equal(row.content,'DELAY 1\nREPLY second\n\nand this');
 assert.equal(openTurn(conversation),second.turn);
 assert.deepEqual([turnRow(conversation,second.turn),turnRow(conversation,third.turn)],[row.id,row.id]);
 assert.deepEqual(after.find(line=>line.sent?.joined).sent.turn,third.turn);
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the queued Turn\'s hold');
 await next;
 assert.deepEqual(after.at(-1).dropped,[third.turn],'its send ends with the Turn that answered it');
 assert.equal(openTurn(conversation),null);
 stop.abort();
});

// #5190: the Engine writes what it read of each reference into the row as the Turn begins, after every message's words.
test('messages queued with files and links begin together too, whatever the Engine wrote of them in their row',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 fake.settings.chat.pages.set('https://example.com/read','The brief.');
 const second=await sendTurn({conversation,text:'@url:https://example.com/read\n\nDELAY 1\nREPLY second'});
 const third=await sendTurn({conversation,text:'@url:https://example.com/unread\n\nand this'});
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the first Turn\'s hold');
 await until(()=>turnRow(conversation,third.turn),'the row of the message that began beside the second');
 const row=fake.settings.sessions.get(session).messages.findLast(message=>message.role==='user');
 assert.match(row.content,/and this\n\n--- Context Warnings ---\n[^]*--- Attached Context ---/);
 assert.deepEqual([turnRow(conversation,second.turn),turnRow(conversation,third.turn)],[row.id,row.id]);
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the queued Turn\'s hold');
 await ended(conversation,3);
 assert.equal(openTurn(conversation),null);
});

// #1589: a queued message's Turn can end before the read of its row is answered. Its end then names the Engine's row once
// that answer comes, so another page learns the row and draws the message once with the session's.
test('a queued message whose Turn ends before its row is answered still names the Engine\'s row (#1589)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 let release=()=>{};
 fake.settings.chat.beforeRows=()=>new Promise(resolve=>{ release=resolve; });
 const second=await sendTurn({conversation,text:'REPLY second'});
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the first Turn\'s hold');
 await ended(conversation,2);
 // The row its start read is answered only now, after its Turn ended.
 const row=fake.settings.sessions.get(session).messages.find(message=>message.role==='user'&&message.content==='REPLY second')?.id;
 assert.equal(turnRow(conversation,second.turn),null,'not named before the answer');
 // The Turn can end before the read reaches the Engine: there is an answer to let go only once it did.
 await until(()=>!fake.settings.chat.beforeRows,'the read to reach the Engine'); release();
 await until(()=>turnRow(conversation,second.turn)===row,'the row its end names once the read answers');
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

// #4542: who wrote a message is kept beside its row and uid, which a lost answer never told: read as its Turn begins, or, where
// the Turn had begun before the socket dropped, once the socket is open again.
for(const begun of [false,true]) {
 test(`a message whose answer is lost ${begun?'after':'before'} its Turn began tells its row and then its uid to the one that keeps who wrote it (#4542)`,async()=>{
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  const text='DELAY 1\nREPLY taken'; const told=[];
  fake.settings.chat[begun?'answerAfterTurn':'dropOnSubmit']=true;
  const sending=sendTurn({conversation,text,onRow:(row,uid)=>told.push([row,uid])});
  if(begun) { await until(()=>chatOf(conversation).turn,'the Turn to begin');
   // The socket opened again drops too, and the first read of the row fails.
   fake.settings.chat.beforeRows=(ws,fail)=>{ ws.terminate(); fail(); return 'answered'; }; liveOf(session).socket.terminate(); }
  const sent=await sending;
  assert.equal(sent.state,'started'); assert.equal(sent.row,undefined,'the answer was lost');
  await until(()=>told.some(([,uid])=>uid),'the uid to be told');
  const kept=fake.settings.sessions.get(session).messages.find(row=>row.role==='user');
  assert.deepEqual(told,[[kept.id,undefined],[kept.id,kept.message_uid]]);
  assert.equal(turnRow(conversation,sent.turn),kept.id);
  assert.equal(chatOf(conversation).rowHooks.size,0);
  await until(()=>fake.settings.chat.release(liveOf(session).live),'the Turn\'s hold');
  await ended(conversation);
 });
}

// The Engine never took it, and a Turn of the Engine's own takes its name: an older message of the same words is not it (#4542).
for(const latest of [false,true]) {
 test(`a message lost on its way is never told as an older one of the same words${latest?', the newest there':''} (#4542)`,async()=>{
  const conversation=randomUUID(); const told=[];
  const {session}=await openTurns(connection,{conversation,session:null});
  await sendTurn({conversation,text:'REPLY yes'}); await ended(conversation);
  fake.settings.chat.loseOnSubmit=true;
  const sent=await sendTurn({conversation,text:'REPLY yes',onRow:(row,uid)=>told.push([row,uid])});
  await until(()=>chatOf(conversation).attached,'the session to be attached again');
  const read=fake.settings.chat.rowsAnswered;
  fake.settings.chat.notify(session,'a notice of the Engine');
  // A Turn the Engine begins with no row of its own leaves the older message the newest there.
  const kept=fake.settings.sessions.get(session); if(latest) kept.messages=kept.messages.filter(row=>row.content!=='a notice of the Engine');
  await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn),'the Engine\'s Turn to end');
  await until(()=>fake.settings.chat.rowsAnswered>read&&!chatOf(conversation).rowHooks.size,'the rows to be read');
  assert.deepEqual(told,[]); assert.equal(turnRow(conversation,sent.turn),null);
 });
}

// A message lost on its way (#1940): the Engine never took it, so no Turn begins and the session holds no row of it. Its
// Turn ends with its own cause, which the live read tells the page, never sent again by the holder.
test('a message whose answer is lost and that the Engine never took ends lost, and is not sent again',async t=>{
 const wait=lostAnswer.wait; lostAnswer.wait=300; t.after(()=>{ lostAnswer.wait=wait; });
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const submits=fake.settings.chat.submitted.length;
 fake.settings.chat.loseOnSubmit=true;
 const sent=await sendTurn({conversation,text:'REPLY never taken',onRow:()=>assert.fail('told of a message the Engine never took')});
 assert.equal(sent.state,'started');
 assert.equal(openTurn(conversation),sent.turn,'followed while its start is uncertain');
 const lines=[]; const reading=(async()=>{ for await(const line of turnLines(conversation,AbortSignal.timeout(10000))) lines.push(line); })();
 await ended(conversation);
 await reading;
 const end=turnEvents(conversation,0).find(event=>event.kind==='end');
 assert.deepEqual({turn:end.turn,outcome:end.outcome,cause:end.cause},{turn:sent.turn,outcome:'failed',cause:'lost'});
 assert.deepEqual(lines.at(-1),{end:'ended',run:sent.turn,outcome:'failed',lost:true});
 assert.equal(chatOf(conversation).rowHooks.size,0,'let go with its Turn');
 assert.equal(openTurn(conversation),null);
 assert.equal(fake.settings.chat.submitted.length,submits,'nothing was sent again');
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>row.role==='user'),[]);
});

// The same words sent again while their own Turn runs (#5897): the Engine answers `queued` and drops them, writing no row.
const shortWait=(t,ms=300)=>{ const wait=lostAnswer.wait; lostAnswer.wait=ms; t.after(()=>{ lostAnswer.wait=wait; }); };
const runningTurn=async text=>{
 const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text}); await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 return {conversation,session,first,release:()=>fake.settings.chat.release(liveOf(session).live)};
};
const endOfTurn=(conversation,turn)=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn);
const personRows=session=>fake.settings.sessions.get(session).messages.filter(row=>row.role==='user').map(row=>row.content);

test('the same words sent again while their Turn runs end lost, the live read says so, and the next message has its own Turn',async()=>{
 const text='DELAY 1\nREPLY once'; const {conversation,session,first,release}=await runningTurn(text);
 const lines=[]; const reading=(async()=>{ for await(const line of turnLines(conversation,AbortSignal.timeout(10000))) lines.push(line); })();
 const copy=await sendTurn({conversation,text,onRow:()=>assert.fail('told a row of a message the Engine dropped')}); assert.equal(copy.state,'queued');
 const after=await sendTurn({conversation,text:'REPLY after'}); assert.equal(after.state,'queued');
 await until(()=>endOfTurn(conversation,copy.turn),'the dropped message to end');
 assert.equal(openTurn(conversation),first.turn,'the Turn that runs goes on');
 release(); await reading; await ended(conversation,3);
 assert.deepEqual([endOfTurn(conversation,copy.turn).outcome,endOfTurn(conversation,copy.turn).cause],['failed','lost']);
 assert.deepEqual(lines.at(-1).unsent,[copy.turn]);
 assert.equal(endOfTurn(conversation,after.turn).outcome,'done'); assert.deepEqual(personRows(session),[text,'REPLY after']);
 assert.equal(openTurn(conversation),null); assert.equal((await sendTurn({conversation,text:'REPLY from the queue',idle:true})).state,'started');
});

test('a queued message the Engine dropped ends lost once no Turn has run for the limit, though its session could not be read',async t=>{
 shortWait(t); const text='DELAY 1\nREPLY once'; const {conversation,release}=await runningTurn(text);
 fake.settings.chat.beforeRows=(_ws,fail)=>{ fail(); return Promise.resolve('answered'); };
 const copy=await sendTurn({conversation,text});
 await new Promise(resolve=>setTimeout(resolve,700)); assert.equal(endOfTurn(conversation,copy.turn),undefined,'a Turn runs, so it may wait');
 release(); await until(()=>endOfTurn(conversation,copy.turn),'its name to be let go');
 assert.equal(endOfTurn(conversation,copy.turn).cause,'lost'); assert.equal(openTurn(conversation),null);
});

test('a message sent after one the Engine dropped, before its name was let go, has its own Turn',async()=>{
 const text='DELAY 1\nREPLY once'; const {conversation,release}=await runningTurn(text);
 fake.settings.chat.beforeRows=(_ws,fail)=>{ fail(); return Promise.resolve('answered'); };
 const copy=await sendTurn({conversation,text}); await until(()=>!fake.settings.chat.beforeRows,'the read that fails'); release(); await ended(conversation);
 const next=await sendTurn({conversation,text:'REPLY next',idle:true}); assert.equal(next.state,'started');
 await until(()=>endOfTurn(conversation,next.turn),'its own Turn to end'); assert.equal(endOfTurn(conversation,next.turn).outcome,'done');
 assert.equal(endOfTurn(conversation,copy.turn).cause,'lost'); assert.equal(openTurn(conversation),null);
});

test('the same words sent twice before the first\'s Turn is heard to begin end lost once it runs',async()=>{
 const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null}); const text='DELAY 1\nREPLY once';
 let start; fake.settings.chat.startLater=()=>new Promise(resolve=>{ start=resolve; });
 const first=await sendTurn({conversation,text}); liveOf(session).prompt=text;
 const copy=await sendTurn({conversation,text}); assert.equal(copy.state,'queued'); assert.equal(chatOf(conversation).turn,null);
 start(); await until(()=>endOfTurn(conversation,copy.turn),'the copy to end'); assert.equal(endOfTurn(conversation,copy.turn).cause,'lost');
 assert.equal(openTurn(conversation),first.turn); fake.settings.chat.release(liveOf(session).live); await ended(conversation,2);
});

test('a dropped message whose session is read only after the next Turn began leaves that Turn its own name',async()=>{
 const text='DELAY 1\nREPLY once'; const {conversation,session,release}=await runningTurn(text);
 let read=()=>{}; fake.settings.chat.beforeRows=()=>new Promise(resolve=>{ read=()=>resolve(undefined); });
 const copy=await sendTurn({conversation,text}); await until(()=>!fake.settings.chat.beforeRows,'the read to be asked');
 const after=await sendTurn({conversation,text:'REPLY after'}); release();
 await until(()=>endOfTurn(conversation,after.turn),'the next message\'s own Turn to end'); read();
 assert.equal(endOfTurn(conversation,after.turn).outcome,'done'); assert.equal(endOfTurn(conversation,copy.turn).cause,'lost');
 assert.deepEqual(personRows(session),[text,'REPLY after']); assert.equal(openTurn(conversation),null);
});

test('messages the Engine dropped end together once no Turn has run for the limit, none waiting it out again after another',async t=>{
 shortWait(t,200); const {conversation,release}=await runningTurn('DELAY 1\nREPLY once'); const chat=chatOf(conversation); const names=['t-one','t-two','t-three'];
 for(const name of names) { chat.waiting.push(name); void watchQueued(chat,name); }
 release(); await until(()=>names.some(name=>endOfTurn(conversation,name)),'the first to end');
 assert.deepEqual(names.map(name=>endOfTurn(conversation,name)?.cause),['lost','lost','lost']);
});

test('other words wait past the limit while a Turn runs, and run after it; so does a message sent behind the gateway\'s own Turn',async t=>{
 shortWait(t,200); const {conversation,release}=await runningTurn('DELAY 1\nREPLY first');
 const other=await sendTurn({conversation,text:'REPLY second'});
 await new Promise(resolve=>setTimeout(resolve,700)); release();
 await ended(conversation,2); assert.equal(endOfTurn(conversation,other.turn).outcome,'done');
 // The gateway's own Turn is one this socket is not told of, so nothing says how long its queue holds the message.
 const waits=chatOf(conversation); waits.waiting.push('t-behind'); waits.forwarded.add('t-behind'); watchQueued(waits,'t-behind');
 await new Promise(resolve=>setTimeout(resolve,700)); assert.deepEqual(waits.waiting,['t-behind']);
});

test('Try again on a message whose Turn runs starts nothing and names that Turn, two presses at once as well',async()=>{
 const text='DELAY 1\nREPLY once'; const {conversation,first,release}=await runningTurn(text); const submits=fake.settings.chat.submitted.length;
 assert.deepEqual(await sendTurn({conversation,text,rerun:true}),{state:'running',turn:first.turn});
 assert.equal(fake.settings.chat.submitted.length,submits); release(); await ended(conversation);
 const pressed=await Promise.all([sendTurn({conversation,text,rerun:true}),sendTurn({conversation,text,rerun:true})]);
 assert.deepEqual(pressed.map(each=>each.state),['started','running']); assert.equal(pressed[1].turn,pressed[0].turn);
 assert.equal(fake.settings.chat.submitted.length,submits+1); await until(()=>openTurn(conversation)===pressed[0].turn,'it to open'); release(); await ended(conversation,2);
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

// A queued message whose Turn has begun, the read of its row held until `release`.
const rowHeld=async text=>{
 const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const second=await sendTurn({conversation,text});
 let release=()=>{}; let reading=false;
 fake.settings.chat.beforeRows=()=>{ reading=true; return new Promise(resolve=>{ release=resolve; }); };
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>reading,'the row to be read');
 return {conversation,session,turn:second.turn,release:()=>release(),row:()=>fake.settings.sessions.get(session).messages.find(row=>row.role==='user'&&row.content===text).id};
};

test('a Stop whose message\'s row is read later than it waits is marked by that row once it lands (#5444)',async t=>{
 const waits=askedRowWait.ms; askedRowWait.ms=50; t.after(()=>{ askedRowWait.ms=waits; });
 const {conversation,session,turn,release,row}=await rowHeld('DELAY 1\nREPLY stopped before its row');
 assert.equal(await stopTurn({conversation,turn}),'stopped');
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===turn),'the stopped Turn to end');
 const marks=()=>fake.settings.turnStops.filter(each=>each.session===session);
 assert.deepEqual(marks(),[],'nothing is marked with no row');
 release();
 await until(()=>marks().length,'the stop to be marked');
 assert.deepEqual(marks().map(each=>each.after),[row()]);
});

test('a process that gives its Turns while a message\'s row is read gives the row with them (#5444)',async()=>{
 const {conversation,turn,release,row}=await rowHeld('DELAY 1\nREPLY given with its row');
 setTimeout(release,50);
 const given=(await giveTurns()).chats.find(each=>each.conversation===conversation);
 assert.equal(given.chat.rows.get(turn),row());
});

// The row is read apart from the socket its Turn's end comes on (#5444), so a Stop waits for the read: the stopped Turn's end is
// told with the row, never before it (#1739).
test('a queued message\'s Turn stopped while its row is read still names the Engine\'s row of its message (#1739)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===first.turn,'the first Turn to open');
 const text='DELAY 1\nREPLY stopped as it was read';
 const second=await sendTurn({conversation,text});
 assert.equal(second.state,'queued');
 let release=()=>{}; let reading=false;
 fake.settings.chat.beforeRows=()=>{ reading=true; return new Promise(resolve=>{ release=resolve; }); };
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>reading,'the row to be read');
 const interrupts=fake.settings.chat.interrupts;
 const stopping=stopTurn({conversation,turn:second.turn});
 await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(fake.settings.chat.interrupts,interrupts,'the Stop waits for the row');
 release();
 assert.equal(await stopping,'stopped');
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

test('an Engine that cannot be reached is answered unreachable, and nothing is sent',async()=>{
 const conversation=randomUUID();
 const gone={...connection,managementAddress:'http://127.0.0.1:9'};
 assert.deepEqual(await openTurns(gone,{conversation,session:null}),{state:'unreachable'});
 assert.deepEqual(await sendTurn({conversation,text:'hello'}),{state:'notOpen'});
});

test('every line of a Turn the server relays carries the key of the send that started it, and the key never reaches the Engine (#2755)',async()=>{
 const conversation=randomUUID(); const key=`send-${randomUUID()}`;
 const opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 assert.equal(opened.state,'open');
 const sent=await sendTurn({conversation,text:'CALL skills_list {}\nREPLY Hi from the socket.',key});
 assert.equal(sent.state,'started');
 await ended(conversation);
 // The events the holder keeps for readers who come back carry it, and so does each line a reader is told.
 const events=turnEvents(conversation,0);
 assert.ok(events.length>2);
 assert.deepEqual([...new Set(events.map(event=>event.key))],[key]);
 const lines=[]; for await(const line of turnLines(conversation,new AbortController().signal,[],{mine:sent.turn})) lines.push(line);
 assert.ok(lines.some(line=>line.end==='ended'),'the Turn ended in the read');
 assert.deepEqual(lines.filter(line=>line.key!==key),[],'every line');
 // Nothing of the key is sent to the Engine: its session holds the message and no key.
 assert.equal(JSON.stringify([...fake.settings.sessions.get(opened.session).messages]).includes(key),false);
 // Nor in the prompt.submit the Engine was given: its parameters hold the words and no key.
 assert.ok(fake.settings.chat.submitted.length>0);
 assert.equal(JSON.stringify(fake.settings.chat.submitted.map(each=>each.params)).includes(key),false);
});

test('a Turn sent with no key tells none, and a key is let go of with its Turn\'s end (#2755)',async()=>{
 const conversation=randomUUID(); const key=`send-${randomUUID()}`;
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 await sendTurn({conversation,text:'REPLY Without a key.'});
 await ended(conversation);
 assert.equal(turnEvents(conversation,0).some(event=>'key' in event),false);
 const sent=await sendTurn({conversation,text:'REPLY With a key.',key});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===sent.turn),'its end');
 assert.equal(turnKey(conversation,sent.turn),key,'the key of a Turn whose events are kept is read from them');
 assert.equal(chatOf(conversation).keys.size,0,'the holder keeps no key of an ended Turn beside its events');
});
