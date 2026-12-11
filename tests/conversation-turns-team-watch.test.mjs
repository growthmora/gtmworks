import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE } from './conversation-turns-helpers.mjs';
import { watchTeamChat, watchingTeamChat, stopTeamChatTurn, teamChatKey, forgetWatches, turnEvents, openTurnsOf } from '../lib/engine/turns.mjs';
import { watchGrace, watchRetry } from '../lib/engine/turns/watch.mjs';
import { turnLines } from '../lib/conversation-live.mjs';

// #2081, ADR 0041 items 4 and 8: the watch of a Team chat held in this process, over the fake Engine's plugin route. A
// Member's page is a reader of it; the chat's Turn is read as a Conversation's is, by its key. The fake plays the Bot
// Chat's frames as the probe recorded them (docs/engine-probes/team-chat-viewer.md).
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
const steps=()=>reading().filter(event=>event.kind==='step').map(event=>`${event.step.tool} ${event.step.state}`);
const ended=()=>reading().some(event=>event.kind==='end');
// The lines a page is told of the Turn, as the live route sends them (`turnLines`): read until the Turn's end.
async function told() {
 const lines=[];
 for await(const line of turnLines(teamChatKey(agent),new AbortController().signal)) { lines.push(line); if('end' in line) break; }
 return lines;
}
const runState=async run=>(await (await fetch(`${fake.address}/p/${PROFILE}/v1/runs/${run}`,{headers:{authorization:`Bearer ${KEY}`}})).json()).status;

test.beforeEach(async()=>{
 forgetWatches();
 watchGrace.ms=30; watchRetry.most=40;
 Object.assign(fake.settings,{reply:input=>/^REPLY (.*)$/m.exec(input)?.[1]??'fake reply',liveHold:false,livePace:1,writingHold:false,ending:'completed',liveSteps:()=>[],questions:()=>[],approvals:()=>[]});
 fake.settings.botChats.clear(); fake.settings.teamWatches.length=0; fake.settings.teamCalls.length=0;
 const made=await fetch(`${fake.address}/p/${PROFILE}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 chat=(await made.json()).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 fake.settings.chat.watch.trim(chat,false); fake.settings.chat.watch.keep(chat,false);
});
test.after(()=>forgetWatches());

test('a reader on the chat is told a Turn\'s Steps as they happen, with Hermes\'s own label, and its reply and end',async()=>{
 fake.settings.liveSteps=()=>[{tool:'skills_list'},{tool:'connectors__hubspot__create_contact'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: list them.\nREPLY the skills are listed');
 await until(ended,'the Turn to end');
 assert.deepEqual(steps(),['skills_list started','skills_list done','connectors__hubspot__create_contact started','connectors__hubspot__create_contact done']);
 assert.equal(reading().find(event=>event.kind==='step'&&event.step.tool.startsWith('connectors__')).step.label,'Hubspot · create contact','Hermes\'s own label rides along');
 assert.equal(reading().filter(event=>event.kind==='delta').map(event=>event.text).join('').trim(),'the skills are listed');
 assert.deepEqual(reading().filter(event=>event.kind==='end').map(event=>event.outcome),['done']);
 // A Turn that ended leaves no live line: the page reads its reply from the session.
 assert.deepEqual(await told(),[{end:'none'}],'a Turn that ended is the session\'s to read');
 reader.leave();
});

test('a Step that failed reads as failed',async()=>{
 fake.settings.liveSteps=()=>[{tool:'skills_list',failed:true}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: it fails.\nREPLY sorry');
 await until(ended,'the Turn to end');
 assert.deepEqual(steps(),['skills_list started','skills_list failed']);
 reader.leave();
});

test('two Members on one chat read the same Steps from one watch, and it ends a moment after the last of them leaves',async()=>{
 fake.settings.liveHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const first=watchTeamChat(connection,{agent,company});
 const second=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 assert.equal(fake.settings.teamWatches.length,1,'one connection to the Engine for both Members');
 const run=await start('Message from Mona: a slow list.\nREPLY listed late');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 // Both read the Turn from the same record, as two pages do.
 const both=Promise.all([told(),told()]);
 fake.settings.release(run);
 const [one,two]=await both;
 // `ran` is the time since the Turn began, read when each page asks, so it differs by the moments between them.
 const timeless=lines=>lines.map(line=>({...line,ran:undefined}));
 assert.deepEqual(timeless(one),timeless(two),'the same lines for both');
 assert.ok(one.some(line=>'steps' in line&&line.steps.some(step=>step.tool==='skills_list'&&step.state==='done')),'the Steps are in the view');
 assert.equal(one.at(-1).end,'ended');
 first.leave();
 await new Promise(resolve=>setTimeout(resolve,150));
 assert.equal(fake.settings.chat.watch.watchers(chat),1,'a Member leaving drops nothing while another is on the chat');
 assert.equal(watchingTeamChat(agent),true);
 second.leave();
 await until(()=>fake.settings.chat.watch.watchers(chat)===0&&!watchingTeamChat(agent),'the watch to end with the last Member');
});

test('with nobody on the chat no watch is held, and a Turn runs on and its reply is the session\'s',async()=>{
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 assert.equal(watchingTeamChat(agent),false);
 const run=await start('Message from Mona: nobody watches.\nREPLY done alone');
 await until(async()=>(await runState(run))==='completed','the Run to end').catch(()=>null);
 await until(()=>stored().some(message=>message.role==='assistant'&&String(message.content).includes('done alone')),'the reply');
 assert.equal(fake.settings.chat.watch.watchers(chat),0);
 assert.equal(fake.settings.teamWatches.length,0,'nothing was attached to the Engine');
 assert.equal(watchingTeamChat(agent),false);
 assert.deepEqual(reading(),[],'no Turn was followed');
 // A Member who leaves leaves no watch behind either.
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 reader.leave();
 await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the watch to end');
 assert.equal(watchingTeamChat(agent),false);
});

// The fake holds a Turn after its Steps and the reply's first word (`writingHold`): a Member who comes now arrives with the
// Steps behind them and the rest of the reply still to come.
test('a Member who opens the chat mid-Turn is told the Steps before they arrived and the words still to come',async()=>{
 fake.settings.writingHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'},{tool:'web_search'}];
 const run=await start('Message from Mona: a long job.\nREPLY the job is done now');
 await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='message.delta'&&frame.payload.text.startsWith('the')),'the Turn to be writing');
 assert.equal(watchingTeamChat(agent),false);
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>steps().includes('web_search done'),'the Steps before the attach');
 assert.ok(reading().some(event=>event.kind==='turn'),'the Turn is followed from its start');
 assert.deepEqual(steps(),['skills_list started','skills_list done','web_search started','web_search done']);
 fake.settings.releaseWriting(run);
 await until(ended,'the Turn to end');
 assert.deepEqual(steps(),['skills_list started','skills_list done','web_search started','web_search done'],'each Step once');
 assert.equal(reading().filter(event=>event.kind==='delta').map(event=>event.text).join('').trim(),'the job is done now','the words before and after the attach, once');
 reader.leave();
});

test('a Turn whose start the Engine\'s stream no longer holds is followed from the attach, and its end is told',async()=>{
 fake.settings.writingHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 fake.settings.chat.watch.trim(chat);
 const run=await start('Message from Mona: a long job.\nREPLY the job is done now');
 await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='message.delta'&&frame.payload.text.startsWith('the')),'the Turn to be writing');
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to be followed');
 assert.deepEqual(steps(),[],'the Steps before the attach are left to the session');
 fake.settings.releaseWriting(run);
 await until(ended,'the Turn to end');
 assert.deepEqual(reading().filter(event=>event.kind==='end').map(event=>event.outcome),['done']);
 reader.leave();
});

test('a watch that dropped attaches again and reads the Turn on, each Step once; one the Engine ended meanwhile is told so',async()=>{
 fake.settings.liveHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: a long job.\nREPLY the job is done');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 // The route's connection drops while the Turn is held; it attaches again and is sent the Turn from its start.
 fake.settings.teamWatches[0].socket.close();
 await until(()=>fake.settings.teamWatches.length===2,'the watch to attach again');
 fake.settings.release(run);
 await until(ended,'the Turn to end');
 assert.deepEqual(steps(),['skills_list started','skills_list done'],'each Step once');
 assert.equal(reading().filter(event=>event.kind==='turn').length,1,'one Turn');
 // A Turn that ends while the connection is gone is told as one the watch could not follow to its end.
 const before=reading().length;
 const second=await start('Message from Mona: another.\nREPLY again');
 await until(()=>reading().slice(before).some(event=>event.kind==='turn'),'the next Turn to begin');
 fake.settings.teamWatches.at(-1).socket.close();
 fake.settings.release(second);
 await until(()=>reading().slice(before).some(event=>event.kind==='end'),'the Turn to be told ended');
 reader.leave();
});

test('a profile with no Bot Chat is refused by the route and nothing is followed, and the route is asked again once the chat is made',async()=>{
 fake.settings.botChats.clear();
 const reader=watchTeamChat(connection,{agent,company});
 await new Promise(resolve=>setTimeout(resolve,150));
 assert.equal(fake.settings.teamWatches.length,0,'the route attached to nothing');
 assert.deepEqual(reading(),[]);
 // The chat is made while the reader is still on the page: the next try attaches, and a Turn is followed.
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach once the chat exists');
 await start('Message from Mona: now.\nREPLY there');
 await until(ended,'the Turn to end');
 reader.leave();
});

// The Agent's face reads the Turns open on this server by Company and Agent (`openTurnsOf`): a Team chat's Turn makes the
// Agent work like any other, and is marked as the chat's, because its key is no Conversation's id and the Agent's details
// look the rest up among the rows a Member started (they would fail on it as a uuid).
test('a Turn of the watched Team chat is an open Turn of its Agent and marked as the chat\'s, with a key that is no uuid',async()=>{
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 fake.settings.writingHold=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: busy.\nREPLY done');
 await until(()=>openTurnsOf(company).length===1,'the Turn to be open');
 assert.deepEqual(openTurnsOf(company).map(({conversation,agent:of,team})=>({conversation,agent:of,team})),[{conversation:teamChatKey(agent),agent,team:true}]);
 assert.deepEqual(openTurnsOf(randomUUID()),[],'another Company reads none');
 fake.settings.writingHold=false; fake.settings.releaseWriting(run);
 await until(ended,'the Turn to end');
 assert.deepEqual(openTurnsOf(company),[],'nothing open once the Turn ended');
 reader.leave();
});

// The Engine numbers a session's stream on across its Turns, so a Member who comes mid-Turn is sent the stream from its start
// by `session.events.since`: only the running Turn's own frames are told, never an earlier Turn's as a Turn of its own.
test('a Member who comes mid-Turn on a stream that holds an earlier Turn is told the running Turn only',async()=>{
 fake.settings.chat.watch.keep(chat,true);
 fake.settings.liveSteps=()=>[{tool:'web_search'}];
 const first=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: earlier.\nREPLY done earlier');
 await until(ended,'the earlier Turn to end');
 first.leave();
 await until(()=>!watchingTeamChat(agent),'the watch to end');
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 fake.settings.writingHold=true;
 const run=await start('Message from Mona: now.\nREPLY done now');
 await until(()=>fake.settings.chat.watch.watchers(chat)===0&&fake.settings.runs.some(each=>each.id===run),'the Turn to run with nobody on the chat');
 const second=watchTeamChat(connection,{agent,company});
 await until(()=>steps().includes('skills_list done'),'the running Turn\'s Step to be told');
 assert.deepEqual(steps(),['skills_list started','skills_list done'],'no Step of the earlier Turn');
 assert.equal(reading().filter(event=>event.kind==='turn').length,1,'one Turn');
 fake.settings.writingHold=false; fake.settings.releaseWriting(run);
 await until(ended,'the Turn to end');
 second.leave();
});

// #2082, ADR 0041 item 5: a Stop is the watch's `interrupt` on the plugin's route with the generation of the Turn it follows;
// the Run's own stop is not used, so the Run is told it was cancelled only because the Engine's turn ended.
test('a Stop on a Turn whose model is slow goes through the watch with the Turn\'s generation: the Turn ends stopped and the reply never comes',async()=>{
 fake.settings.liveHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: a slow one.\nREPLY this reply never comes');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 const generation=fake.settings.chat.watch.frames(chat).at(-1).execution_generation;
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'stopped',generation});
 assert.deepEqual(fake.settings.teamCalls.map(({method,params})=>[method,params]),[['interrupt',{execution_generation:generation}]],'one call, naming the Turn\'s generation and no session');
 await until(ended,'the Turn to end');
 assert.deepEqual(reading().filter(event=>event.kind==='end').map(event=>event.outcome),['stopped']);
 await until(async()=>(await runState(run))==='cancelled','the Run to read cancelled');
 assert.ok(!stored().some(message=>message.role==='assistant'&&String(message.content).includes('this reply never comes')),'the reply the model would have given never arrives');
 reader.leave();
});

test('a Stop with no Turn open, with no watch held, or after the Turn ended asks the Engine nothing',async()=>{
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'none'},'no watch is held');
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'none'},'the chat is idle');
 await start('Message from Mona: a quick one.\nREPLY quick');
 await until(ended,'the Turn to end');
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'none'},'the Turn is over');
 assert.deepEqual(fake.settings.teamCalls,[],'nothing reached the route');
 reader.leave();
});

test('a Stop that the Engine refuses as stale, the Turn having moved on while it was on its way, is told as over',async()=>{
 fake.settings.liveHold=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: a held one.\nREPLY held');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 fake.settings.chat.watch.moveOn(chat);
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'over'});
 assert.equal(fake.settings.teamCalls.length,1,'the Engine was asked once and said it was stale');
 fake.settings.release(run);
 await until(ended,'the Turn to end');
 reader.leave();
});
