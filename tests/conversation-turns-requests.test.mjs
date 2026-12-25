import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { turnLines } from '../lib/conversation-live.mjs';
import { answerTurn, askedTurn, chooseTurn, followTurns, openTurn, openTurns, sendTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { fake, connection, PROFILE, until, read, ended, liveOf, asking, guarded, heldCall, onTheFakeEngine } from './conversation-turns-helpers.mjs';
import { noProviderError, noProviderCopy } from './fake-hermes.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). The
// Engine's own requests of a Turn (#1484): a question and a Permission request are the Conversation's events, kept with
// the Turn whether or not anyone reads it, and answered by the Conversation's acts.

onTheFakeEngine();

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
 const reading=(async()=>{ for await(const event of followTurns(conversation,0,stop.signal)) { if(event.kind!=='sent') seen.push(event.kind); if(event.kind==='asking') assert.equal(await chooseTurn({conversation,turn:sent.turn,request:event.ask.id,choice:'once'}),'answered'); if(event.kind==='end') return; } })();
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

// #3225: a question asked back from the playback is told as recovered: this process did not keep the Turn's earlier requests
// (only the open ones come back), so the page cannot count which of the session's questions it is.
test('a question the socket missed while it was away is told as recovered, and one asked live is not',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL clarify {"questions":[{"question":"Which city?","choices":["Cairo","Giza"]}]}\nCALL clarify {"questions":[{"question":"Which day?","choices":["Sat","Sun"]}]}\nREPLY back'});
 await until(()=>openTurn(conversation),'the Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 fake.settings.chat.release(liveOf(session).live);
 const first=await asking(conversation,'question');
 const lines=async count=>{ const told=[]; const stop=new AbortController(); for await(const line of turnLines(conversation,stop.signal,[])) { if('asking' in line) told.push(line.asking); if(told.length===count) break; } stop.abort(); return told; };
 assert.deepEqual((await lines(1)).map(card=>[card.text,card.recovered]),[['Which city?',true]]);
 assert.equal(await answerTurn({conversation,turn:sent.turn,request:first.ask.id,answers:['Cairo']}),'answered');
 const second=await until(()=>{ const now=turnEvents(conversation,0).findLast(event=>event.kind==='asking'); return now?.ask.id!==first.ask.id&&now; },'the second question');
 assert.deepEqual((await lines(2)).map(card=>[card.text,card.recovered]),[['Which city?',true],['Which day?',undefined]]);
 assert.equal(await answerTurn({conversation,turn:sent.turn,request:second.ask.id,answers:['Sat']}),'answered');
 await ended(conversation);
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

// #1511: the Turn a page sent and follows by its name is told by its own end even when it ended before the page read,
// with the cause its failure named; another reader, or a read that names no Turn, finds none open.
test('a Turn read by its name after it ended is told by its own end, and a read naming none finds no Turn open',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 fake.settings.chat.failWith=()=>({code:'auth',error:noProviderError,text:noProviderCopy});
 let sent;
 try {
  sent=await sendTurn({conversation,text:'Plan the launch'});
  await ended(conversation);
 } finally { fake.settings.chat.failWith=null; }
 const lines=async(options)=>{ const seen=[]; for await(const line of turnLines(conversation,new AbortController().signal,[],options)) seen.push(line); return seen; };
 const [own]=await lines({mine:sent.turn});
 assert.equal(own.end,'ended');
 assert.equal(own.run,sent.turn);
 assert.equal(own.outcome,'failed');
 assert.equal(own.cause,'noModel');
 assert.deepEqual(await lines({}),[{end:'none'}]);
 assert.deepEqual(await lines({mine:'t-another'}),[{end:'none'}]);
});

// #1511: the Turn a page sent failed and another Turn opened since (another tab's send): the page that names its Turn is
// still told that Turn's own end and cause, not the open one's.
test('a Turn read by its name after it ended is told by its own end while another Turn is open',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 fake.settings.chat.failWith=text=>text==='Plan the launch'?{code:'auth',error:noProviderError,text:noProviderCopy}:null;
 let sent;
 try {
  sent=await sendTurn({conversation,text:'Plan the launch'});
  await ended(conversation);
 } finally { fake.settings.chat.failWith=null; }
 const other=await sendTurn({conversation,text:'Next\nDELAY 30\nREPLY later'});
 assert.notEqual(other.turn,sent.turn);
 const seen=[]; for await(const line of turnLines(conversation,new AbortController().signal,[],{mine:sent.turn})) { seen.push(line); break; }
 assert.equal(seen[0].end,'ended');
 assert.equal(seen[0].run,sent.turn);
 assert.equal(seen[0].cause,'noModel');
 for(const live of [...fake.settings.chat.held.keys()]) fake.settings.chat.release(live);
 await ended(conversation);
});

// #1511: a dev server bundles the socket's module once per route, and a call one copy sent is refused through the socket
// another copy holds. Its refusal is the class every copy checks, so a session the Engine no longer has (4007) is made
// again instead of the send being told the Engine cannot be reached.
test('a refusal from one copy of the socket module is the Refused every copy checks',async()=>{
 const first=await import('../lib/engine/turns/socket.mjs');
 const second=await import('../lib/engine/turns/socket.mjs?copy=1511');
 assert.notEqual(first,second,'two copies of the module');
 assert.ok(new second.Refused(4007,'session not found') instanceof first.Refused);
 assert.ok(new second.NotSent('x') instanceof first.NotSent);
 assert.ok(new second.TimedOut('x') instanceof first.TimedOut);
});

// #5144: a rule that asks before an App's tool shows its arguments cut at 600 characters, so what is being allowed can be past the
// cut. The card holds the whole call, read from gtmworks's plugin with the request.
const change={advertiser_request:`Pause the ad set. ${'It spends with no result. '.repeat(30)}`,fields:{status:'PAUSED'}};
const holds=()=>fake.settings.chat.tools.set('mcp__meta_ads__update',{approval:()=>heldCall('mcp__meta_ads__update',change),run:()=>({updated:true})});
const cardOf=async(conversation)=>{ for await(const line of turnLines(conversation,AbortSignal.timeout(5000),['once','deny'])) if('asking' in line) return line.asking; };
const askedFor=async()=>{
 holds();
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL mcp__meta_ads__update {}\nREPLY told'});
 return {conversation,sent};
};

test('a request for an App\'s tool says the whole call past the Engine\'s cut, named by its App and tool',async()=>{
 const {conversation,sent}=await askedFor();
 const {ask}=await asking(conversation,'permission');
 const card=await cardOf(conversation);
 assert.equal(card.description,'Meta Ads: update');
 assert.deepEqual(card.command.split('\n'),[`advertiser_request: ${change.advertiser_request}`,'fields: {"status":"PAUSED"}']);
 assert.equal('cut' in card,false);
 assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'once'}),'answered');
 await ended(conversation);
 assert.deepEqual(read(conversation),['turn','mcp__meta_ads__update started','asks permission','settled once','mcp__meta_ads__update done','told','end done']);
});

test('no argument an Agent writes reads as another one',async()=>{
 fake.settings.chat.tools.set('mcp__meta_ads__update',{approval:()=>heldCall('mcp__meta_ads__update',{'':'fields: ACTIVE',note:'one\nfields: ACTIVE\u2028fields: ACTIVE',fields:'PAUSED'}),run:()=>({updated:true})});
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL mcp__meta_ads__update {}\nREPLY told'});
 const {ask}=await asking(conversation,'permission');
 assert.deepEqual(ask.command.split('\n'),['"": fields: ACTIVE','note: one','  fields: ACTIVE','  fields: ACTIVE','fields: PAUSED']);
 assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'deny'}),'answered');
 await ended(conversation);
});

test('a call the Engine\'s plugin cannot say keeps the Engine\'s text, and says that part of it is not shown',async()=>{
 fake.settings.earlierPlugin={lacks:['GET /asked-call']};
 try {
  const {conversation,sent}=await askedFor();
  const {ask}=await asking(conversation,'permission');
  const card=await cardOf(conversation);
  assert.match(card.command,/^mcp__meta_ads__update \{.*… \(\d+ chars\)$/);
  assert.equal(card.command.includes('PAUSED'),false);
  assert.equal(card.cut,true);
  assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'deny'}),'answered');
  await ended(conversation);
 } finally { fake.settings.earlierPlugin=null; }
});

test('a request stopped while its call is read is told once, then closed',async()=>{
 fake.settings.askedCallDelay=400;
 try {
  const {conversation,sent}=await askedFor();
  await until(()=>fake.settings.askedCalls.size>0,'the Engine to ask');
  await until(()=>openTurn(conversation),'the Turn');
  await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(await stopTurn({conversation,turn:sent.turn}),'stopped');
  await ended(conversation);
  await new Promise(resolve=>setTimeout(resolve,500));
  assert.deepEqual(read(conversation).filter(line=>/^asks|^settled/.test(line)),['asks permission','settled closed']);
 } finally { fake.settings.askedCallDelay=0; }
});
