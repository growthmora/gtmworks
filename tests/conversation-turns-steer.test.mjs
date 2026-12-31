import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { turnLines } from '../lib/conversation-live.mjs';
import { openTurn, openTurns, sendTurn, steeredBefore, steerTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, until, read, ended, liveOf, rows, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs) on the Hermes wire fake. Steer (#1499, the probe's section 2): a person's
// words sent into the running Turn land after its current Step and the Turn answers them; with no Step left to follow they
// are the Conversation's next Turn, as the Engine runs them. A reader reads where each steer is: waiting, landed, the next
// Turn, or let go with a stopped Turn.

onTheFakeEngine();

const sentUnder=(conversation,turn)=>turnEvents(conversation,0).filter(event=>event.kind==='sent'&&event.turn===turn).map(event=>event.text);
const steers=conversation=>turnEvents(conversation,0).filter(event=>event.kind==='steer').map(event=>`${event.steer.state} ${event.steer.text}`);

test('a steer during a Turn that calls a tool lands after the current Step, and the Turn ends answering it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nCALL skills_list {}\nREPLY never seen'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const steered=await steerTurn({conversation,turn:sent.turn,text:'Make it shorter.\nREPLY steered'});
 assert.equal(steered.state,'steered');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 // It waits, then lands after the first Step, before the Turn's words: the Turn named is the same one.
 assert.deepEqual(read(conversation),['turn','steer waiting','skills_list started','skills_list done','steer landed','steered','end done']);
 assert.ok(turnEvents(conversation,0).filter(event=>event.kind==='steer').every(event=>event.turn===sent.turn&&event.steer.id===steered.steer));
 assert.deepEqual(steers(conversation),['waiting Make it shorter.\nREPLY steered','landed Make it shorter.\nREPLY steered']);
 // The Engine keeps it as the person's own row after the Step, and the reply after it.
 assert.deepEqual(rows(session),['user REPLY never seen','assistant ','user(steer) REPLY steered','assistant steered']);
});

test('a steer during a Turn with no tool call is answered as the next Turn, named by the steer',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY answered first'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const steered=await steerTurn({conversation,turn:sent.turn,text:'A steer with no tool to follow.\nREPLY steered late'});
 assert.equal(steered.state,'steered');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','steer waiting','answered ','first','steer next','end done','turn','steered ','late','end done']);
 const begun=turnEvents(conversation,0).filter(event=>event.kind==='turn').map(event=>event.turn);
 assert.deepEqual(begun,[sent.turn,steered.steer]);
 assert.deepEqual(rows(session),['user REPLY answered first','assistant answered first','user REPLY steered late','assistant steered late']);
});

// The Engine keeps a steer it has no Step for as one more message, behind those already waiting, and runs them as one
// Turn (v1.1.0 prompt_turn.py): a Turn named for the steer too would never begin, and the Conversation would read busy for
// good, the next message answered under its name.
test('a steer with no Step to follow is answered with the message queued behind the Turn, as one Turn, and none is left waiting',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const queued=await sendTurn({conversation,text:'DELAY 1\nREPLY queued'});
 assert.equal(queued.state,'queued');
 const steered=await steerTurn({conversation,turn:sent.turn,text:'and be short'});
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>openTurn(conversation)===queued.turn,'the queued Turn to open');
 // The page that follows it is told the steer began with the message before it, with the Engine's row, so the message it
 // drew for it gives way to the session's own.
 const stop=new AbortController(); const lines=[];
 void (async()=>{ for await(const line of turnLines(conversation,stop.signal,undefined,{sends:true})) lines.push(line); })().catch(()=>{});
 await until(()=>lines.some(line=>'sent' in line&&line.sent.turn===steered.steer&&line.sent.row!==null),'the page to be told');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===steered.steer),'the joined steer to end');
 assert.equal(openTurn(conversation),null);
 assert.deepEqual(rows(session),['user REPLY first','assistant first','user and be short','assistant queued']);
 const row=fake.settings.sessions.get(session).messages.find(each=>each.content.endsWith('REPLY queued\n\nand be short')).row_id;
 assert.ok(lines.some(line=>'sent' in line&&line.sent.turn===steered.steer&&line.sent.row===row));
 assert.ok(turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===queued.turn&&event.row===row));
 stop.abort();
 // A message sent after it is a Turn of its own, under its own name.
 const next=await sendTurn({conversation,text:'REPLY after'});
 assert.equal(next.state,'started');
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===next.turn),'the next Turn to end');
 assert.equal(openTurn(conversation),null);
});

test('steers sent into one Turn are one to the Engine: they land together after its Step',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nREPLY never seen'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 await steerTurn({conversation,turn:sent.turn,text:'be short'});
 await steerTurn({conversation,turn:sent.turn,text:'in Arabic\nREPLY steered'});
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(steers(conversation),['waiting be short','waiting in Arabic\nREPLY steered','landed be short','landed in Arabic\nREPLY steered']);
 assert.equal(openTurn(conversation),null);
 assert.ok(fake.settings.sessions.get(session).messages.some(row=>row.display_kind==='steer'&&row.display_content==='be short\nin Arabic\nREPLY steered'));
});

test('steers with no Step to follow are one Turn, told with the words the Engine holds',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const one=await steerTurn({conversation,turn:sent.turn,text:'be short'});
 const two=await steerTurn({conversation,turn:sent.turn,text:'REPLY both'});
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.equal(openTurn(conversation),null);
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='turn').map(event=>event.turn),[sent.turn,one.steer]);
 assert.deepEqual(steers(conversation).slice(2),['merged REPLY both','next be short\nREPLY both']);
 assert.equal(turnEvents(conversation,0).find(event=>event.kind==='steer'&&event.steer.state==='merged').steer.id,two.steer);
 assert.ok(fake.settings.sessions.get(session).messages.some(row=>row.role==='user'&&row.content==='be short\nREPLY both'));
});

test('Steer is refused when no Turn runs, or when it names a Turn that is not the running one',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 assert.deepEqual(await steerTurn({conversation,turn:'t-none',text:'Anyone?'}),{state:'notRunning'});
 const sent=await sendTurn({conversation,text:'REPLY done'});
 await ended(conversation);
 assert.deepEqual(await steerTurn({conversation,turn:sent.turn,text:'Too late.'}),{state:'notRunning'});
 assert.deepEqual(steers(conversation),[]);
 assert.deepEqual(await steerTurn({conversation:randomUUID(),turn:sent.turn,text:'Not held.'}),{state:'notRunning'});
});

test('a steer sent while the Turn\'s Agent is still starting waits for the Turn to begin, and one whose Turn is stopped first is refused (#4455)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 /** @type {(value?:unknown)=>void} */ let begin=()=>{};
 fake.settings.chat.startLater=()=>new Promise(resolve=>{ begin=resolve; });
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nREPLY never seen'});
 // Open for the person, who is offered Steer, though the Engine has not begun it.
 assert.equal(openTurn(conversation),sent.turn);
 assert.ok(!turnEvents(conversation,0).some(event=>event.kind==='turn'));
 const steering=steerTurn({conversation,turn:sent.turn,text:'Make it shorter.\nREPLY steered'});
 begin();
 assert.equal((await steering).state,'steered');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(rows(session),['user REPLY never seen','assistant ','user(steer) REPLY steered','assistant steered']);
 // Stopped before it began: there is no Turn to steer.
 fake.settings.chat.startLater=()=>new Promise(resolve=>{ begin=resolve; });
 const next=await sendTurn({conversation,text:'REPLY never begun'});
 const late=steerTurn({conversation,turn:next.turn,text:'Too late.'});
 assert.equal(await stopTurn({conversation}),'stopped');
 assert.deepEqual(await late,{state:'notRunning'});
 begin();
});

test('a steer that has not landed when its Turn is stopped is let go with it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nREPLY never seen'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 await steerTurn({conversation,turn:sent.turn,text:'REPLY never steered'});
 assert.equal(await stopTurn({conversation}),'stopped');
 await ended(conversation);
 assert.deepEqual(steers(conversation),['waiting REPLY never steered','dropped REPLY never steered']);
 assert.equal(openTurn(conversation),null);
 assert.ok(!fake.settings.sessions.get(session).messages.some(row=>row.content==='REPLY never steered'));
});

test('a reader of the Turn reads each steer, and the Steps it landed after',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nREPLY never seen'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const steered=await steerTurn({conversation,turn:sent.turn,text:'REPLY steered'});
 // Read from the Turn's start, as a page that opens mid-Turn reads it.
 const stop=new AbortController(); const seen=[];
 const reading=(async()=>{ for await(const line of turnLines(conversation,stop.signal)) { if('steer' in line) seen.push(line.steer); if('end' in line) break; } })();
 fake.settings.chat.release(liveOf(session).live);
 await reading; stop.abort();
 assert.deepEqual(seen,[{id:steered.steer,text:'REPLY steered',state:'waiting'},{id:steered.steer,text:'REPLY steered',state:'landed',after:1}]);
});

test('a steer the Engine refuses after its Turn ended names no Turn that never begins (#1837)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 // The Engine answers the steer only after the Turn ended: by then the holder carried it to the next Turn.
 let answer=()=>{}; fake.settings.chat.steerLater=later=>{ answer=later; };
 const steering=steerTurn({conversation,turn:sent.turn,text:'REPLY refused'});
 await until(()=>fake.settings.chat.steerLater===null,'the steer to reach the Engine');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>steers(conversation).includes('next REPLY refused')&&!liveOf(session).running,'the Turn to end, the steer carried on');
 // The steer's Turn is named next, and a page that opens now follows it.
 const carried=turnEvents(conversation,0).find(event=>event.kind==='steer'&&event.steer.state==='next').steer.id;
 assert.equal(openTurn(conversation),carried);
 const read=[]; const reading=(async()=>{ for await(const line of turnLines(conversation,new AbortController().signal)) { read.push(line); if('end' in line) break; } })();
 await until(()=>read.length>0,'the read to begin');
 answer();
 const answered=await steering;
 // That read gets the carried Turn's end (#1847), and is not left open.
 await reading;
 // It says the steer's Turn was refused, so a page draws no failure for a Turn that never began.
 assert.equal(read.at(-1).end,'ended'); assert.equal(read.at(-1).outcome,'failed'); assert.equal(read.at(-1).refused,true);
 assert.deepEqual(answered,{state:'notRunning'});
 // The refusal takes it back: no `waiting` was told, as the steer was never taken, and the next Turn it named ends failed,
 // as a queued send the Engine never began does (#1847).
 assert.deepEqual(steers(conversation),['next REPLY refused']);
 assert.ok(turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===carried&&event.outcome==='failed'&&event.cause==='refused'));
 assert.equal(openTurn(conversation),null);
 // Never told as a message sent, so no page draws one that failed (#5646).
 assert.deepEqual(sentUnder(conversation,carried),[]);
 // A read that opens now, with no Turn open, is told it was refused (#1855): a page that drew it but read again before its
 // end was told lets its message go.
 const later=[]; for await(const line of turnLines(conversation,new AbortController().signal)) later.push(line);
 assert.deepEqual(later,[{steer:{id:carried,text:'REPLY refused',state:'refused'}},{end:'none'}]);
 // A message sent after it is a Turn of its own, never named by the refused steer.
 const next=await sendTurn({conversation,text:'REPLY after'});
 await ended(conversation);
 assert.notEqual(next.turn,carried);
 assert.ok(turnEvents(conversation,0).filter(event=>event.kind==='turn').every(event=>!event.turn.startsWith('s-')));
});

test('a steer whose answer comes after its Turn ended is told as a sent message once the Engine took it (#5646)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 let answer=()=>{}; fake.settings.chat.steerTakenLate=later=>{ answer=later; };
 const steering=steerTurn({conversation,turn:sent.turn,text:'DELAY 1\nREPLY taken'});
 await until(()=>fake.settings.chat.steerTakenLate===null,'the steer to reach the Engine');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>steers(conversation).some(each=>each.startsWith('next')),'the steer carried on');
 const carried=turnEvents(conversation,0).find(event=>event.kind==='steer'&&event.steer.state==='next').steer.id;
 assert.deepEqual(sentUnder(conversation,carried),[]);
 answer();
 assert.deepEqual(await steering,{state:'steered',steer:carried});
 assert.deepEqual(sentUnder(conversation,carried),['DELAY 1\nREPLY taken']);
 await until(()=>openTurn(conversation)===carried&&liveOf(session).running,'the steer\'s Turn to open');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===carried&&event.outcome==='done'),'the steer\'s Turn to end');
 assert.deepEqual(sentUnder(conversation,carried),['DELAY 1\nREPLY taken']);
});

test('a steer that joined the message queued before it, answered only then, is told as sent and joined, also once that Turn ended (#5646)',async()=>{
 for(const over of [false,true]) {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
  await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
  const queued=await sendTurn({conversation,text:'DELAY 1\nREPLY queued'});
  let answer=()=>{}; fake.settings.chat.steerTakenLate=later=>{ answer=later; };
  const steering=steerTurn({conversation,turn:sent.turn,text:'and be short'});
  await until(()=>fake.settings.chat.steerTakenLate===null,'the steer to reach the Engine');
  fake.settings.chat.release(liveOf(session).live);
  await until(()=>turnEvents(conversation,0).some(event=>event.kind==='joined'),'the steer to join the queued Turn');
  const carried=turnEvents(conversation,0).find(event=>event.kind==='joined').turn;
  if(over) { fake.settings.chat.release(liveOf(session).live); await until(()=>openTurn(conversation)===null,'the queued Turn to end'); }
  answer();
  assert.equal((await steering).steer,carried);
  assert.deepEqual(sentUnder(conversation,carried),['and be short']);
  const own=turnEvents(conversation,0).filter(event=>event.turn===carried).map(event=>event.kind);
  if(!over) assert.deepEqual(own.slice(-2),['sent','joined']);
  if(!over) { fake.settings.chat.release(liveOf(session).live); await until(()=>openTurn(conversation)===null,'the queued Turn to end'); }
  assert.ok(turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===queued.turn));
 }
});

test('a steer whose answer is lost after its Turn ended is told as sent, and one a stop let go before that is not (#5646)',async()=>{
 for(const stopped of [false,true]) {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
  await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
  fake.settings.chat.steerLater=()=>{};
  const steering=steerTurn({conversation,turn:sent.turn,text:'REPLY unanswered'});
  await until(()=>fake.settings.chat.steerLater===null,'the steer to reach the Engine');
  fake.settings.chat.release(liveOf(session).live);
  await until(()=>steers(conversation).includes('next REPLY unanswered')&&!liveOf(session).running,'the steer carried on');
  if(stopped) {
   await stopTurn({conversation});
   await until(()=>openTurn(conversation)===null,'the stop to let it go');
  }
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  const answered=await steering;
  assert.equal(answered.state,'steered');
  assert.deepEqual(sentUnder(conversation,answered.steer),stopped?[]:['REPLY unanswered']);
 }
});

test('a read that finds no Turn open is told the steers let go with the last one (#1837)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nREPLY never seen'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const steered=await steerTurn({conversation,turn:sent.turn,text:'REPLY never steered'});
 assert.equal(await stopTurn({conversation}),'stopped');
 await ended(conversation);
 const lines=[]; for await(const line of turnLines(conversation,new AbortController().signal)) lines.push(line);
 assert.deepEqual(lines,[{steer:{id:steered.steer,text:'REPLY never steered',state:'dropped'}},{end:'none'}]);
});

// #2136 (ADR 0051): a steer an Outside assistant sends heads the Engine's text with the assistant's mark (#2135) and keeps
// the words the person said beside it, so the readers' lines draw the words and the Engine's own row of the steer is read
// back with the mark taken off by the thread.
const rawRows=session=>fake.settings.sessions.get(session).messages.filter(row=>row.display_kind==='steer'||row.role==='user').map(row=>row.display_content??row.content);
test('a steer with an assistant\'s mark tells readers its words and the Engine its marked text, landed after a Step',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nCALL skills_list {}\nREPLY never seen'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const steered=await steerTurn({conversation,turn:sent.turn,text:'[from Claude]\nMake it shorter.\nREPLY steered',words:'Make it shorter.\nREPLY steered'});
 assert.equal(steered.state,'steered');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(steers(conversation),['waiting Make it shorter.\nREPLY steered','landed Make it shorter.\nREPLY steered']);
 assert.ok(rawRows(session).includes('[from Claude]\nMake it shorter.\nREPLY steered'));
});

test('a steer with an assistant\'s mark that becomes the next Turn is read as its marked text, and told with its words',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY answered first'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const steered=await steerTurn({conversation,turn:sent.turn,text:'[from Claude]\nREPLY steered late',words:'REPLY steered late'});
 assert.equal(steered.state,'steered');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(steers(conversation),['waiting REPLY steered late','next REPLY steered late']);
 assert.ok(rawRows(session).includes('[from Claude]\nREPLY steered late'));
});

test('a steer asked again under its key is the steer it was, also after its Turn ended; other words, or no key, steer again (#4235)',async()=>{
 const conversation=randomUUID(); const key=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const steer={conversation,turn:sent.turn,text:'REPLY steered once',key};
 // The page's answer was lost, and it asks again while the first is still on its way and once it was taken.
 const [first,beside]=await Promise.all([steerTurn(steer),steerTurn(steer)]);
 assert.equal(first.state,'steered');
 assert.deepEqual(beside,first);
 assert.deepEqual(await steerTurn(steer),first);
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.deepEqual(await steerTurn(steer),first);
 assert.equal(steeredBefore(conversation,key),true);
 assert.deepEqual(rows(session).filter(row=>row.startsWith('user')),['user REPLY first','user REPLY steered once']);
 // One that was not taken leaves its key free.
 const late=randomUUID();
 assert.deepEqual(await steerTurn({conversation,turn:sent.turn,text:'too late',key:late}),{state:'notRunning'});
 assert.equal(steeredBefore(conversation,late),false);
});

test('a steer the Turn read after its last tool, before the model was asked again, lands there: no next Turn is waited for',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 let goOn; const held=new Promise(resolve=>{ fake.settings.chat.beforeAsking=()=>new Promise(release=>{ goOn=release; resolve(); }); });
 const sent=await sendTurn({conversation,text:'CALL skills_list {}\nREPLY never seen'});
 await held;
 await until(()=>read(conversation).includes('skills_list done'),'the Step to end');
 assert.equal((await steerTurn({conversation,turn:sent.turn,text:'REPLY steered'})).state,'steered');
 goOn();
 await ended(conversation);
 assert.deepEqual(steers(conversation),['waiting REPLY steered','landed REPLY steered']);
 assert.deepEqual(rows(session),['user REPLY never seen','assistant ','user(steer) REPLY steered','assistant steered']);
 // The next message is its own Turn, under its own name.
 const next=await sendTurn({conversation,text:'REPLY the next one'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===next.turn),'its own Turn to end');
 assert.equal(openTurn(conversation),null);
});
