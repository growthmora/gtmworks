import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, heldCall, connection, KEY, PROFILE } from './conversation-turns-helpers.mjs';
import { watchTeamChat, followTeamChat, answerTeamChatPrompt, teamChatAsk, teamChatAnswered, teamChatKey, forgetWatches, turnEvents } from '../lib/engine/turns.mjs';
import { watchGrace, watchRetry } from '../lib/engine/turns/watch.mjs';
import { turnLines } from '../lib/conversation-live.mjs';

// #2083, ADR 0041 items 6 and 7: a question or a Permission request a Team chat Turn waits on, read by the watch this process
// holds on the chat (lib/engine/turns/watch.mjs) and answered through the plugin's route with the session's own reply methods,
// over the fake Engine, which plays the Bot Chat's prompts as docs/engine-probes/bot-mode.md (question 7) recorded them. The
// first answer settles a prompt; a later one is told it was taken. Each reader of the chat is told the card and who answered.
onTheFakeEngine();

const agent=randomUUID();
const company=randomUUID();
let chat;
const stored=()=>fake.settings.sessions.get(chat).messages;
async function start(input) {
 const answer=await fetch(`${fake.address}/p/${PROFILE}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input,session_id:chat})});
 assert.equal(answer.status,202);
 return (await answer.json()).run_id;
}
const reading=()=>turnEvents(teamChatKey(agent),0);
const ended=()=>reading().some(event=>event.kind==='end');
const asks=()=>reading().filter(event=>event.kind==='asking').map(event=>event.ask);
const settles=()=>reading().filter(event=>event.kind==='settled').map(event=>event.settled);
// The lines a page is told of the open Turn, as the live route sends them, until `enough` holds or the Turn ends.
async function told(enough,may=['once','session','deny']) {
 const lines=[]; const stop=new AbortController();
 const timer=setTimeout(()=>stop.abort(),5000);
 try { for await(const line of turnLines(teamChatKey(agent),stop.signal,may)) { lines.push(line); if('end' in line||enough(lines)) break; } }
 finally { clearTimeout(timer); }
 return lines;
}
const named=name=>async()=>name;

test.beforeEach(async()=>{
 forgetWatches();
 watchGrace.ms=30; watchRetry.most=40;
 Object.assign(fake.settings,{reply:(input,answers,choices)=>`answered ${JSON.stringify(answers)} ${JSON.stringify(choices)}`,liveHold:false,livePace:1,writingHold:false,chatRefused:false,ending:'completed',liveSteps:()=>[],questions:()=>[],approvals:()=>[]});
 fake.settings.botChats.clear(); fake.settings.teamWatches.length=0; fake.settings.teamCalls.length=0; fake.settings.teamCallDelay=0;
 const made=await fetch(`${fake.address}/p/${PROFILE}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 chat=(await made.json()).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 fake.settings.chat.watch.trim(chat,false); fake.settings.chat.watch.keep(chat,false);
});
test.after(()=>forgetWatches());

test('a question the Turn waits on is told to the chat\'s readers as a card, the first answer goes to the Engine with the prompt\'s id and generation, and the Turn goes on with it',async()=>{
 fake.settings.questions=()=>[{question:'Which plan?',choices:['Starter','Team']}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: pick a plan.');
 await until(()=>asks().length===1,'the question to be asked');
 const [ask]=asks();
 assert.equal(ask.kind,'question');
 assert.deepEqual(ask.parts.map(part=>[part.text,part.choices,part.multiple]),[['Which plan?',['Starter','Team'],false]]);
 assert.equal(teamChatAsk(agent,ask.id)?.kind,'question','the server reads the question by the Engine\'s id, never from a page');
 const lines=await told(seen=>seen.some(line=>'asking' in line));
 assert.deepEqual(lines.find(line=>'asking' in line)?.asking,{kind:'question',run:reading()[0].turn,id:ask.id,text:'Which plan?',choices:['Starter','Team'],multiple:false},'the card a private Conversation draws');
 const generation=fake.settings.chat.watch.frames(chat).find(frame=>frame.type==='clarify.request').execution_generation;
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,answer:'Team',by:named('Nour')}),{state:'answered',name:'Nour'});
 assert.deepEqual(fake.settings.teamCalls.map(({method,params})=>[method,params]),[['clarify',{prompt_id:ask.id,execution_generation:generation,answer:'Team'}]],'one call, naming the prompt and its Turn, no session');
 await until(ended,'the Turn to go on and end');
 assert.deepEqual(settles(),[{id:ask.id,kind:'question',answers:['Team']},{id:ask.id,kind:'question',answers:['Team'],by:'Nour'}],'settled with the answer, then told again with who gave it');
 assert.deepEqual(reading().filter(event=>event.kind==='end').map(event=>event.outcome),['done']);
 assert.ok(stored().some(message=>message.role==='assistant'&&String(message.content).includes('answered ["Team"]')),'the Agent read the answer');
 reader.leave();
});

test('two Members answer at once: the first counts, the second is told it was taken, and a later one is told who answered',async()=>{
 fake.settings.questions=()=>[{question:'Which plan?',choices:['Starter','Team']}];
 fake.settings.teamCallDelay=50;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: pick a plan.');
 await until(()=>asks().length===1,'the question to be asked');
 const [ask]=asks();
 const [first,second]=await Promise.all([answerTeamChatPrompt(agent,{prompt:ask.id,answer:'Team',by:named('Nour')}),answerTeamChatPrompt(agent,{prompt:ask.id,answer:'Starter',by:named('Omar')})]);
 assert.deepEqual(first,{state:'answered',name:'Nour'});
 assert.deepEqual(second,{state:'taken',name:null},'the second, while the first was on its way');
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,answer:'Starter',by:named('Omar')}),{state:'taken',name:'Nour'},'a later answer is told who answered');
 assert.equal(fake.settings.teamCalls.length,1,'only the first reached the Engine');
 await until(ended,'the Turn to end');
 assert.ok(stored().some(message=>message.role==='assistant'&&String(message.content).includes('answered ["Team"]')),'the first answer is the one the Agent read');
 reader.leave();
});

test('an answer the Engine did not resolve, another surface having answered first, is told taken and the card closes',async()=>{
 fake.settings.questions=()=>[{question:'Which plan?',choices:['Starter','Team']}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: pick a plan.');
 await until(()=>asks().length===1,'the question to be asked');
 const [ask]=asks();
 // Another viewer of the Engine (the Desktop) answers it first: the Engine tells the next answer `expired`.
 const asked=fake.settings.runs.find(each=>each.id===run).asked[0];
 asked.settled='answered'; asked.answer='Starter';
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,answer:'Team',by:named('Nour')}),{state:'taken',name:null});
 assert.deepEqual(settles(),[{id:ask.id,kind:'question',closed:true}]);
 await until(ended,'the Turn to end');
 reader.leave();
});

test('a Permission request is told with the choices the reader may send, answered with one the request offered, and a choice it did not offer reaches nothing',async()=>{
 fake.settings.approvals=()=>[{description:'recursive delete',command:'rm -rf /work/old'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: clean up.');
 await until(()=>asks().length===1,'the request to be asked');
 const [ask]=asks();
 assert.equal(ask.kind,'permission');
 const card=(await told(seen=>seen.some(line=>'asking' in line))).find(line=>'asking' in line).asking;
 assert.deepEqual([card.kind,card.command,card.choices],['permission','rm -rf /work/old',['once','session','deny']],'only the choices the reader may send, never Always allow here');
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,choice:/** @type {any} */('sometimes'),by:named('Nour')}),{state:'gone'});
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,answer:'yes',by:named('Nour')}),{state:'gone'},'a question\'s answer is no Permission request\'s');
 assert.equal(fake.settings.teamCalls.length,0);
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,choice:'once',by:named('Nour')}),{state:'answered',name:'Nour'});
 assert.deepEqual(fake.settings.teamCalls.map(({method,params})=>[method,params.prompt_id,params.choice]),[['approve',ask.id,'once']]);
 await until(ended,'the Turn to go on and end');
 assert.deepEqual(settles(),[{id:ask.id,kind:'permission',choice:'once'},{id:ask.id,kind:'permission',choice:'once',by:'Nour'}]);
 assert.ok(stored().some(message=>message.role==='assistant'&&String(message.content).includes('["once"]')),'the Agent was given the choice');
 reader.leave();
});

test('an answer the Engine took is settled before who answered is kept: a Turn that ends while the name is written leaves it answered, never closed',async()=>{
 fake.settings.approvals=()=>[{description:'recursive delete',command:'rm -rf /work/old'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: clean up.');
 await until(()=>asks().length===1,'the request to be asked');
 const [ask]=asks();
 // Keeping the name is slow (a loaded database): the Turn goes on and ends before it is kept.
 let keep; const kept=new Promise(resolve=>{ keep=resolve; });
 const answering=answerTeamChatPrompt(agent,{prompt:ask.id,choice:'once',by:()=>kept});
 await until(ended,'the Turn to end');
 assert.deepEqual(settles(),[{id:ask.id,kind:'permission',choice:'once'}],'answered as the Engine took it, not closed by the end');
 keep('Nour');
 assert.deepEqual(await answering,{state:'answered',name:'Nour'});
 assert.deepEqual(settles().at(-1),{id:ask.id,kind:'permission',choice:'once',by:'Nour'});
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,choice:'deny',by:named('Omar')}),{state:'taken',name:'Nour'});
 // The server reads who answered without answering again (lib/team-chat.ts, a later answer told taken); a prompt never answered here is none.
 assert.deepEqual(teamChatAnswered(agent,ask.id),{name:'Nour'});
 assert.equal(teamChatAnswered(agent,'never-asked'),null);
 reader.leave();
});

test('a Member who opens the chat while a question waits is told its card, from the attach when the stream no longer holds the Turn\'s start',async()=>{
 fake.settings.questions=()=>[{question:'Which plan?',choices:['Starter','Team']}];
 await start('Message from Mona: pick a plan.');
 await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='clarify.request'),'the question to wait');
 fake.settings.chat.watch.trim(chat);
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>asks().length===1,'the card to come with the attach');
 assert.deepEqual(asks()[0].parts.map(part=>part.text),['Which plan?']);
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:asks()[0].id,answer:'Starter',by:named('Omar')}),{state:'answered',name:'Omar'});
 await until(ended,'the Turn to end');
 reader.leave();
});

test('with no watch attached an answer is told unreachable, and one for no prompt waiting is told gone',async()=>{
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:'abc123',answer:'x',by:named('Nour')}),{state:'unreachable'});
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await until(()=>watchTeamChat!==undefined&&fake.settings.teamWatches.length===1,'the route to be held');
 await new Promise(resolve=>setTimeout(resolve,50));
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:'abc123',answer:'x',by:named('Nour')}),{state:'gone'});
 assert.equal(fake.settings.teamCalls.length,0);
 reader.leave();
});

// #2844: an answer after the Agent moved is told the Turn is gone, never sent to the old chat.
test('an answer to a prompt the old chat asked, after the Agent moved, is told gone and reaches nothing',async()=>{
 fake.settings.questions=()=>[{question:'Which plan?',choices:['Starter','Team']}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: pick a plan.');
 await until(()=>asks().length===1,'the question to be asked');
 const [ask]=asks();
 fake.settings.profiles.set('moved',{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 const made=await fetch(`${fake.address}/p/moved/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 fake.settings.botChats.set('moved',{id:(await made.json()).session.id,title:'Bot Chat'});
 const moved={...connection,profile:'moved'};
 // The live route's check moved the watch first: the answer waits for it to attach where the Agent is now, and is told gone.
 followTeamChat(moved,agent);
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,answer:'Team',by:named('Mona')},moved),{state:'gone'});
 assert.equal(teamChatAsk(agent,ask.id,moved),null,'the old chat\'s prompt is not read as the Agent\'s');
 assert.deepEqual(fake.settings.teamCalls,[],'nothing reached the old chat');
 // Moved back, the watch is opened on that chat again and its waiting prompt is the Agent's once more.
 const back=watchTeamChat(connection,{agent,company});
 await until(()=>teamChatAsk(agent,ask.id,connection)!==null,'the prompt to be read again on the chat the Agent is back on');
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,answer:'Team',by:named('Mona')},connection),{state:'answered',name:'Mona'});
 assert.deepEqual(fake.settings.teamCalls.map(call=>[call.profile,call.method]),[[PROFILE,'clarify']]);
 await until(ended,'the Turn to end');
 back.leave(); reader.leave();
});

// #2957: an answer on its way to the Engine when the Agent moves is told as the Engine took it, and who answered is kept; the
// old connection is held only for that answer.
test('an answer on its way when the Agent moves is told answered from the old chat\'s reply, with who answered kept',async()=>{
 fake.settings.approvals=()=>[{description:'recursive delete',command:'rm -rf /work/old'}];
 let pass; fake.settings.teamCallGate=new Promise(resolve=>{ pass=resolve; });
 try {
  const reader=watchTeamChat(connection,{agent,company});
  await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
  await start('Message from Mona: clean up.');
  await until(()=>asks().length===1,'the request to be asked');
  const [ask]=asks();
  let keptName=null; let keptIn;
  const answering=answerTeamChatPrompt(agent,{prompt:ask.id,choice:'once',by:async session=>{ keptIn=session; return (keptName='Nour'); }});
  await until(()=>fake.settings.teamCalls.length===1,'the answer to reach the Engine');
  fake.settings.profiles.set('moved',{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
  const made=await fetch(`${fake.address}/p/moved/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
  const now=(await made.json()).session.id;
  fake.settings.botChats.set('moved',{id:now,title:'Bot Chat'});
  followTeamChat({...connection,profile:'moved'},agent);
  await until(()=>fake.settings.chat.watch.watchers(now)===1,'the watch to follow the move');
  pass();
  assert.deepEqual(await answering,{state:'answered',name:'Nour'},'the Engine took it: told answered, never unreachable');
  assert.equal(keptName,'Nour','who answered is kept');
  assert.equal(keptIn,chat,'with the session the Engine took it in, the old chat\'s, never the one the Agent has now (#3122)');
  assert.deepEqual(fake.settings.teamCalls.map(call=>[call.profile,call.method,call.params.choice]),[[PROFILE,'approve','once']]);
  await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the old connection to be let go once the answer came');
  assert.equal(fake.settings.chat.watch.watchers(now),1);
  reader.leave();
 } finally { fake.settings.teamCallGate=null; }
});

// #3244: the route's frames of a Turn and its prompt reach the watch in either order, and after a stopped Turn: the question
// is drawn as one card of the Turn that asked it, whichever came first, keyed by the prompt's id. The frames are the route's
// own, sent down the watch's connection here in each order, so no timing of the fake decides which comes first.
const routeSocket=()=>fake.settings.teamWatches.at(-1).socket;
const frameTo=(type,generation,seq,payload={})=>routeSocket().send(JSON.stringify({method:'event',params:{type,session_id:chat,payload,seq,execution_generation:generation}}));
const questionOf=(generation,id)=>({kind:'clarify',prompt_id:id,execution_generation:generation,question:'Which plan?',choices:['Starter','Team'],multi_select:false,timeout_s:3600});
const turnsBegun=()=>reading().filter(event=>event.kind==='turn').map(event=>event.turn);
// A Turn of `generation` begun by the route, its question `id` sent before or after its start.
function turnAsking(generation,id,order) {
 if(order==='before') { frameTo('clarify.request',generation,1,questionOf(generation,id)); frameTo('message.start',generation,2); }
 else { frameTo('message.start',generation,1); frameTo('clarify.request',generation,2,questionOf(generation,id)); }
}
async function attachedReader() {
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.teamWatches.some(watch=>watch.socket.readyState===1),'the watch to attach');
 await new Promise(resolve=>setTimeout(resolve,30));
 return reader;
}
// The chat holds one card, `id`, of the Turn open now, the open Turn's reader is told it, and it can be answered.
async function oneCardOfOpenTurn(id) {
 await until(()=>asks().some(ask=>ask.id===id),'the question to be asked');
 const lines=await told(seen=>seen.some(line=>'asking' in line));
 assert.deepEqual(asks().map(ask=>ask.id),[id],'one card');
 assert.deepEqual(lines.filter(line=>'asking' in line).map(line=>line.asking.id),[id],'told to the reader of the Turn open now');
 assert.deepEqual(reading().filter(event=>event.kind==='asking').map(event=>event.turn),[turnsBegun().at(-1)],'of the Turn open now');
 assert.equal(teamChatAsk(agent,id)?.kind,'question','and it can be answered');
}

for(const order of ['before','after']) test(`a Team chat question is one card of its Turn with the prompt ${order} the Turn's start`,async()=>{
 const reader=await attachedReader();
 turnAsking(1,`p3244a${order}`,order);
 await oneCardOfOpenTurn(`p3244a${order}`);
 reader.leave();
});

for(const order of ['before','after']) test(`after a stopped Turn, the next Turn's question is one card of that Turn with the prompt ${order} its start`,async()=>{
 const reader=await attachedReader();
 frameTo('message.start',1,1); frameTo('message.complete',1,2,{text:'Operation interrupted.',outcome:'cancelled'});
 await until(ended,'the stopped Turn to end');
 turnAsking(2,`p3244s${order}`,order);
 await oneCardOfOpenTurn(`p3244s${order}`);
 assert.equal(turnsBegun().length,2);
 reader.leave();
});

for(const order of ['before','after']) test(`a Turn the watch never read the end of is over once the next Turn's frames come: its question, ${order} its start, is one card of the new Turn`,async()=>{
 const reader=await attachedReader();
 // The first Turn's end is not read (it came while the watch was away, or was dropped): the next generation's frames say it is over.
 frameTo('message.start',1,1); frameTo('agent.step',1,2,{step:1});
 await until(()=>turnsBegun().length===1,'the first Turn to begin');
 turnAsking(2,`p3244u${order}`,order);
 await oneCardOfOpenTurn(`p3244u${order}`);
 assert.deepEqual(reading().filter(event=>event.kind==='end').map(event=>event.turn),[turnsBegun()[0]],'the Turn before is told ended');
 reader.leave();
});

test('a prompt or an end of an older Turn than the one followed is read into no part of it',async()=>{
 const reader=await attachedReader();
 frameTo('message.start',2,1);
 await until(()=>turnsBegun().length===1,'the Turn to begin');
 frameTo('clarify.request',1,2,questionOf(1,'p3244old'));
 frameTo('message.complete',1,3,{text:'late',outcome:'completed'});
 frameTo('clarify.request',2,4,questionOf(2,'p3244new'));
 await oneCardOfOpenTurn('p3244new');
 assert.equal(ended(),false,'the open Turn goes on');
 reader.leave();
});

// #5144: a Team chat's Turn runs in the gateway, whose own route says the call.
test('a Team chat\'s request for an App\'s tool says the whole call past the Engine\'s cut',async()=>{
 fake.settings.approvals=()=>[heldCall('mcp__meta_ads__update',{note:'It spends with no result. '.repeat(40),fields:{status:'PAUSED'}})];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: pause the ad set.');
 await until(()=>asks().length===1,'the request to be asked');
 const card=(await told(seen=>seen.some(line=>'asking' in line))).find(line=>'asking' in line).asking;
 assert.equal(card.description,'Meta Ads: update');
 assert.equal(card.command.split('\n').at(-1),'fields: {"status":"PAUSED"}');
 assert.equal((await answerTeamChatPrompt(agent,{prompt:asks()[0].id,choice:'deny',by:named('Nour')})).state,'answered');
 await until(ended,'the Turn to go on and end');
 reader.leave();
});
