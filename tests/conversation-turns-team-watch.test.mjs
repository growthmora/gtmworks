import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE, MOVED, movedChat, startOn } from './conversation-turns-helpers.mjs';
import { watchTeamChat, watchingTeamChat, followTeamChat, stopTeamChatTurn, teamChatKey, forgetWatches, turnEvents, openTurnsOf } from '../lib/engine/turns.mjs';
import { askedRowWait } from '../lib/engine/turns/asked-row.mjs';
import { watchGrace, watchRetry } from '../lib/engine/turns/watch.mjs';
import { requestTime } from '../lib/engine/wire.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { teamChatLines } from '../lib/team-chat-live.mjs';
import { chatOf } from '../lib/engine/turns/chats.mjs';
import { begin, ended as endTurn } from '../lib/engine/turns/events.mjs';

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
const runState=async (run,profile=PROFILE)=>(await (await fetch(`${fake.address}/p/${profile}/v1/runs/${run}`,{headers:{authorization:`Bearer ${KEY}`}})).json()).status;

test.beforeEach(async()=>{
 forgetWatches();
 watchGrace.ms=30; watchRetry.most=40;
 Object.assign(fake.settings,{reply:input=>/^REPLY (.*)$/m.exec(input)?.[1]??'fake reply',liveHold:false,livePace:1,writingHold:false,chatRefused:false,watchFailure:undefined,ending:'completed',liveSteps:()=>[],questions:()=>[],approvals:()=>[]});
 fake.settings.botChats.clear(); fake.settings.teamWatches.length=0; fake.settings.teamCalls.length=0; fake.settings.teamCallDelay=0; fake.settings.interruptIdle=false;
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

// #4607: a busy server takes every frame of a short Turn in one go, so the Turn is over before its reader wakes on its start.
test('a page waiting for the next Turn is told the end of each one that was over before it looked, then follows the one after',async()=>{
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const stop=new AbortController(); const lines=[];
 const page=(async()=>{ for await(const line of teamChatLines(agent,stop.signal)) lines.push(line); })();
 try {
  await new Promise(resolve=>setTimeout(resolve,20));
  const held=chatOf(teamChatKey(agent));
  begin(held); const first=held.turn; endTurn(held,'done');
  begin(held); const second=held.turn; endTurn(held,'done');
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.deepEqual(lines,[{end:'ended',run:first},{end:'ended',run:second}],'neither Turn is skipped, and neither is told twice');
  begin(held); const third=held.turn;
  await until(()=>lines.length===3,'the open Turn to be followed');
  assert.equal(lines[2].run,third);
  endTurn(held,'done');
  await until(()=>lines.length===4,'its end');
  assert.deepEqual(lines[3],{end:'ended',run:third});
 } finally { stop.abort(); await page; reader.leave(); }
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
 // `ran` is a time since a Turn or a Step began, read when each page asks, so it differs by the moments between the two
 // reads, on a line and inside its Steps: the lines are compared without it.
 const timeless=lines=>JSON.parse(JSON.stringify(lines,(key,value)=>key==='ran'?undefined:value));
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

// Review findings of #2679 (#2691): what a watch does with a Turn it followed when its connection comes back.
const outcomes=()=>reading().filter(event=>event.kind==='turn'||event.kind==='end').map(event=>event.kind==='turn'?'turn':event.outcome);

// Node's WebSocket tells a refused handshake (the Engine down, restarting or answering 503) by an error alone, with no close
// after it: the watch must ask again then, as it does after a close.
test('a watch whose attach the Engine refused asks again and attaches once it answers',async()=>{
 fake.settings.chatRefused=true;
 const reader=watchTeamChat(connection,{agent,company});
 await new Promise(resolve=>setTimeout(resolve,200));
 assert.equal(fake.settings.teamWatches.length,0,'nothing attached while the Engine refuses');
 fake.settings.chatRefused=false;
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach once the Engine answers');
 await start('Message from Mona: back.\nREPLY here');
 await until(ended,'the Turn to end');
 reader.leave();
});

test('a watch that attaches again to a Turn that replaced the one it followed tells the first ended and follows the second',async()=>{
 fake.settings.liveHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const first=await start('Message from Mona: first.\nREPLY one');
 await until(()=>reading().some(event=>event.kind==='turn'),'the first Turn to begin');
 // The connection is gone while the first Turn ends and the second begins, and only the second is replayed on return.
 fake.settings.chatRefused=true;
 fake.settings.teamWatches[0].socket.close();
 await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the connection to be gone');
 fake.settings.release(first);
 await until(async()=>(await runState(first))==='completed','the first Run to end');
 const second=await start('Message from Mona: second.\nREPLY two');
 await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='message.start'&&frame.execution_generation===2),'the second Turn to run');
 const attached=fake.settings.teamWatches.length;
 fake.settings.chatRefused=false;
 await until(()=>fake.settings.teamWatches.length>attached,'the watch to attach again');
 await until(()=>outcomes().length>=3,'the second Turn to be followed');
 assert.deepEqual(outcomes(),['turn','failed','turn'],'the first told ended before the second began');
 assert.equal(reading().find(event=>event.kind==='end').cause,'unfollowed');
 fake.settings.release(second);
 await until(()=>outcomes().length===4,'the second Turn to end');
 assert.deepEqual(outcomes(),['turn','failed','turn','done']);
 reader.leave();
});

test('a Turn that replaced the one followed, whose start the stream no longer holds, is followed from the attach',async()=>{
 fake.settings.liveHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const first=await start('Message from Mona: first.\nREPLY one');
 await until(()=>reading().some(event=>event.kind==='turn'),'the first Turn to begin');
 fake.settings.chatRefused=true;
 fake.settings.teamWatches[0].socket.close();
 await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the connection to be gone');
 fake.settings.release(first);
 await until(async()=>(await runState(first))==='completed','the first Run to end');
 const second=await start('Message from Mona: second.\nREPLY two');
 await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='message.start'&&frame.execution_generation===2),'the second Turn to run');
 fake.settings.chat.watch.trim(chat);
 const attached=fake.settings.teamWatches.length;
 fake.settings.chatRefused=false;
 await until(()=>fake.settings.teamWatches.length>attached,'the watch to attach again');
 await until(()=>outcomes().length>=3,'the second Turn to be followed');
 fake.settings.release(second);
 await until(()=>outcomes().length===4,'the second Turn to end');
 assert.deepEqual(outcomes(),['turn','failed','turn','done'],'the second Turn is followed to its end though its start was not replayed');
 reader.leave();
});

test('a Turn followed from an attach whose start was not replayed is known by its generation, so a second replacement is told too',async()=>{
 fake.settings.liveHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const runs=[await start('Message from Mona: one.\nREPLY one')];
 await until(()=>reading().some(event=>event.kind==='turn'),'the first Turn to begin');
 fake.settings.chat.watch.trim(chat);
 const followed=()=>reading().findLast(event=>event.kind==='turn')?.turn;
 // Twice the connection is gone while the Turn ends and the next begins, and no start is replayed on return.
 let before=followed();
 for(const generation of [2,3]) {
  fake.settings.chatRefused=true;
  fake.settings.teamWatches.at(-1).socket.close();
  await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the connection to be gone');
  fake.settings.release(runs.at(-1));
  await until(async()=>(await runState(runs.at(-1)))==='completed','the Run to end');
  runs.push(await start(`Message from Mona: next ${generation}.\nREPLY more`));
  await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='message.start'&&frame.execution_generation===generation),'the next Turn to run');
  const attached=fake.settings.teamWatches.length;
  fake.settings.chatRefused=false;
  await until(()=>fake.settings.teamWatches.length>attached,'the watch to attach again');
  await until(()=>followed()!==before,`the Turn of generation ${generation} to be followed as a Turn of its own`);
  assert.ok(reading().some(event=>event.kind==='end'&&event.turn===before&&event.outcome==='failed'),`the Turn before generation ${generation} was told ended`);
  before=followed();
 }
 fake.settings.release(runs.at(-1));
 await until(()=>reading().some(event=>event.kind==='end'&&event.outcome==='done'),'the last Turn to end');
 reader.leave();
});

test('a Turn the reconnect limit let go is followed again when the same Turn is replayed, from its start',async()=>{
 fake.settings.liveHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: long.\nREPLY done long');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 fake.settings.chatRefused=true;
 fake.settings.teamWatches[0].socket.close();
 await until(()=>outcomes().includes('failed'),'the Turn to be told ended after the tries');
 // The Engine is reachable again with the same Turn still running: it is replayed and followed as a Turn of its own.
 fake.settings.chatRefused=false;
 await until(()=>outcomes().filter(each=>each==='turn').length===2,'the running Turn to be followed again');
 fake.settings.release(run);
 await until(()=>outcomes().includes('done'),'the Turn to end');
 assert.deepEqual(outcomes(),['turn','failed','turn','done']);
 reader.leave();
});

test('a watched Turn that ends on a provider rate limit is told failed with its limit and schedules no retry',async()=>{
 fake.settings.ending='failed';
 fake.settings.watchFailure={error_surface:{code:'rate_limit',resets_at:Date.now()/1000+30},persisted_turn:{user_row_id:7}};
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: limited.\nREPLY never');
 await until(ended,'the Turn to end');
 const end=reading().find(event=>event.kind==='end');
 assert.equal(end.outcome,'failed');
 assert.equal(end.cause,'rateLimit');
 assert.ok(end.resetsAt>Date.now(),'its reset is told');
 assert.equal('retry' in end,false,'no retry is scheduled on the watch\'s link');
 assert.equal('armable' in end,false,'none is held for a press either');
 reader.leave();
});

// A check that is asked again until it is true, awaited each time: a Run that never reads cancelled fails the test.
const settled=async check=>{ for(const ends=Date.now()+5000;Date.now()<ends;) { if(await check()) return true; await new Promise(resolve=>setTimeout(resolve,20)); } return false; };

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
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'stopped',generation,session:chat});
 assert.deepEqual(fake.settings.teamCalls.map(({method,params})=>[method,params]),[['interrupt',{execution_generation:generation}]],'one call, naming the Turn\'s generation and no session');
 await until(ended,'the Turn to end');
 assert.deepEqual(reading().filter(event=>event.kind==='end').map(event=>event.outcome),['stopped']);
 assert.ok(await settled(()=>runState(run).then(state=>state==='cancelled')),'the Run to read cancelled');
 assert.ok(!stored().some(message=>message.role==='assistant'&&String(message.content).includes('this reply never comes')),'the reply the model would have given never arrives');
 // #3225: the stop's mark is bound to the stopped Turn's own message, its row read as the Stop was sent, so a later Turn's
 // boundary is never taken for it.
 const asked=stored().findLast(message=>message.role==='user').id;
 await until(()=>fake.settings.turnStops.some(call=>call.session===chat),'the mark to be asked for');
 assert.deepEqual(fake.settings.turnStops.filter(call=>call.session===chat),[{profile:PROFILE,session:chat,after:asked}]);
 await until(()=>stored().at(-1)?.display_metadata?.interrupted===true,'the stopped Turn\'s boundary to carry the stop\'s mark');
 reader.leave();
});

// #3225: the Stop reads the stopped Turn's own row before it is sent. A Turn that ends while that row is read is over: nothing
// is sent and nothing is marked, so the Stop record of a Turn that began meanwhile is never replaced by this one's.
test('a Stop whose Turn ends while its row is read is told as over: the Engine is asked nothing and nothing is marked',async()=>{
 fake.settings.liveHold=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: a held one.\nREPLY held');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 fake.settings.sessionDelay=1000;
 try {
  const stopping=stopTeamChatTurn(agent);
  fake.settings.release(run);
  await until(ended,'the Turn to end');
  assert.deepEqual(await stopping,{state:'over'});
 } finally { fake.settings.sessionDelay=0; }
 assert.deepEqual(fake.settings.teamCalls,[],'nothing reached the route');
 assert.ok(!fake.settings.turnStops.some(call=>call.session===chat),'nothing is marked');
 assert.deepEqual(reading().filter(event=>event.kind==='end').map(event=>event.outcome),['done']);
 reader.leave();
});

// #4595: the Engine is slow to answer that read. The Stop is not held for it and its row is not lost: the mark waits for it.
async function stoppedWithRowHeld() {
 fake.settings.liveHold=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: a slow one.\nREPLY this reply never comes');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 const asked=stored().findLast(message=>message.role==='user').id;
 let answer; let reads=0; const held=new Promise(resolve=>{ answer=resolve; });
 fake.settings.managedDelay=(method,url)=>method==='GET'&&url.includes(chat)&&/messages/.test(url)?(reads++,held):0;
 askedRowWait.ms=50;
 assert.equal((await stopTeamChatTurn(agent)).state,'stopped','the Stop is sent without the row');
 assert.equal(reads,1,'the row is read once, its answer held');
 await until(ended,'the Turn to end');
 return {reader,asked,answer};
}
const rowReadAsBefore=()=>{ fake.settings.managedDelay=undefined; askedRowWait.ms=2000; };

test('a Stop whose row the Engine is slow to read is sent at once, and its Turn is marked once the row lands, its last reader gone',async()=>{
 try {
  const {reader,asked,answer}=await stoppedWithRowHeld();
  reader.leave();
  // Longer than any other read of the Engine may take, and than the watch outlives its last reader.
  await new Promise(resolve=>setTimeout(resolve,requestTime+300));
  answer();
  await until(()=>stored().at(-1)?.display_metadata?.interrupted===true,'the stopped Turn\'s boundary to carry the stop\'s mark');
  assert.deepEqual(fake.settings.turnStops.filter(call=>call.session===chat),[{profile:PROFILE,session:chat,after:asked}]);
  await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the watch to be let go once the row landed');
 } finally { rowReadAsBefore(); }
});

test('a row that lands once a later Member\'s Turn began marks nothing: that Turn\'s own boundary stays bare',async()=>{
 try {
  const {reader,answer}=await stoppedWithRowHeld();
  await start('Message from Nour: a later one.\nREPLY held');
  await until(()=>reading().filter(event=>event.kind==='turn').length===2,'the later Turn to begin');
  // The row the Engine closes a Turn it could not finish with: a mark on it would say a Member stopped it.
  stored().push({role:'assistant',content:'Your request was not processed.',display_kind:'failed_turn',display_metadata:null});
  answer();
  await new Promise(resolve=>setTimeout(resolve,300));
  assert.ok(!fake.settings.turnStops.some(call=>call.session===chat),'nothing is marked');
  assert.equal(stored().at(-1).display_metadata,null);
  reader.leave();
 } finally { rowReadAsBefore(); }
});

test('a Stop with no Turn open or after the Turn ended asks the Engine nothing, and with no watch attached it is told unreachable',async()=>{
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'unreachable'},'no watch is held, so nothing says the chat is idle');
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

// #2725: the Engine answers a Stop for the last Turn's generation, once that Turn ended on its way, with the session idle and
// nothing stopped: nobody stopped it, so no one is named.
test('a Stop that reaches the Engine after the Turn ended, which answers the session idle, is told as over',async()=>{
 fake.settings.liveHold=true;
 fake.settings.teamCallDelay=200; fake.settings.interruptIdle=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: a held one.\nREPLY held');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 const stopping=stopTeamChatTurn(agent);
 // The Turn ends once the Stop is on its way (one that ends while its row is read sends nothing, #3225).
 await until(()=>fake.settings.teamCalls.length===1,'the Stop to be sent');
 fake.settings.release(run);
 await until(ended,'the Turn to end');
 assert.deepEqual(await stopping,{state:'over'});
 assert.equal(fake.settings.teamCalls.length,1);
 reader.leave();
});

// #2725: a Stop waits on the watch for the Engine's answer, though the last reader leaves while it does.
test('a Stop still waiting for the Engine keeps the watch past the last reader, which lets it go once it is answered',async()=>{
 fake.settings.liveHold=true;
 fake.settings.teamCallDelay=300;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 await start('Message from Mona: a held one.\nREPLY held');
 await until(()=>reading().some(event=>event.kind==='turn'),'the Turn to begin');
 const generation=fake.settings.chat.watch.frames(chat).at(-1).execution_generation;
 const stopping=stopTeamChatTurn(agent);
 reader.leave();
 assert.deepEqual(await stopping,{state:'stopped',generation,session:chat},'the answer came after the grace, to a watch still held');
 await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the watch to be let go once the Stop was answered');
});

// #2745: a Turn that replaced the one followed, whose start the stream no longer holds, is one a Stop reaches.
test('a Stop reaches a Turn that replaced the one followed and was followed from the attach without its start',async()=>{
 fake.settings.liveHold=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const first=await start('Message from Mona: first.\nREPLY one');
 await until(()=>reading().some(event=>event.kind==='turn'),'the first Turn to begin');
 fake.settings.chatRefused=true;
 fake.settings.teamWatches[0].socket.close();
 await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the connection to be gone');
 fake.settings.release(first);
 await until(async()=>(await runState(first))==='completed','the first Run to end');
 await start('Message from Mona: second.\nREPLY two');
 await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='message.start'&&frame.execution_generation===2),'the second Turn to run');
 fake.settings.chat.watch.trim(chat);
 const attached=fake.settings.teamWatches.length;
 fake.settings.chatRefused=false;
 await until(()=>fake.settings.teamWatches.length>attached,'the watch to attach again');
 await until(()=>outcomes().length>=3,'the second Turn to be followed');
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'stopped',generation:2,session:chat},'the replacement Turn is the one stopped');
 await until(ended,'the Turn to end');
 reader.leave();
});

// #2838: the Engine counts the watch's viewer before the watch has read the state it attached with. A Stop asked then waits for
// that attach, the one that says whether a Turn runs, rather than telling a chat it cannot ask yet as unreachable.
test('a Stop asked while the watch is still attaching waits for the attach and is told the chat is idle',async()=>{
 const reader=watchTeamChat(connection,{agent,company});
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'none'},'asked at once, before the route answered the attach');
 assert.deepEqual(fake.settings.teamCalls,[],'nothing reached the route');
 reader.leave();
});

test('a Stop asked while the watch cannot attach is told unreachable once the attach fails, never left waiting',async()=>{
 fake.settings.chatRefused=true;
 const reader=watchTeamChat(connection,{agent,company});
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'unreachable'});
 reader.leave();
});

// #3122 (finding of #3118): a read that only confirms the watch's place is recorded, so a Stop whose place was read between a
// move and a move back is older than the confirmation and never moves the watch to the place the Agent left.
test('a Stop that read the place the Agent left between a move and a move back never moves the watch there, nor stops its Turn',async()=>{
 fake.settings.liveHold=true;
 const reader=watchTeamChat({...connection,readAt:{from:1,to:2}},{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach on A');
 const there=await movedChat();
 followTeamChat({...connection,profile:MOVED,readAt:{from:3,to:4}},agent);
 await until(()=>fake.settings.chat.watch.watchers(there)===1,'the watch to follow the move to B');
 const held=await startOn(MOVED,there,'Message from Mona: a held one on B.\nREPLY held');
 await until(()=>reading().some(event=>event.kind==='turn'),'B\'s Turn to be followed');
 followTeamChat({...connection,readAt:{from:5,to:6}},agent);
 await until(()=>fake.settings.chat.watch.watchers(chat)===1&&fake.settings.chat.watch.watchers(there)===0,'the watch to follow the move back to A');
 // A live check confirms A again; the Stop read B in between (after the move back's read answered, before this one did).
 followTeamChat({...connection,readAt:{from:9,to:10}},agent);
 assert.deepEqual(await stopTeamChatTurn(agent,{...connection,profile:MOVED,readAt:{from:7,to:8}}),{state:'none'},'the Stop asks A, which runs no Turn');
 assert.deepEqual(fake.settings.teamCalls,[],'nothing reached B');
 assert.equal(fake.settings.chat.watch.watchers(chat),1,'the watch stays on A');
 assert.equal(fake.settings.chat.watch.watchers(there),0,'and is not opened on B again');
 assert.equal(await runState(held,MOVED),'running','B\'s Turn runs on');
 reader.leave(); fake.settings.release(held);
});

// #3156 (finding of #3375's review): a slow read of the watch's own place that began before an answered one never widens the
// watch's read back, so a Stop older than the answered read asks the watch's chat instead of being declined.
test('a slow read of the watch\'s place never widens it back over a Stop older than the read that answered first',async()=>{
 const reader=watchTeamChat({...connection,readAt:{from:5,to:6}},{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach on A');
 const there=await movedChat();
 // The live route confirms A at [10,11], then a read that began at 1 answers at 12.
 followTeamChat({...connection,readAt:{from:10,to:11}},agent);
 followTeamChat({...connection,readAt:{from:1,to:12}},agent);
 // The Stop read B at [7,8], before the answered read began: A is the Agent's place now, so it asks A, never declined.
 assert.deepEqual(await stopTeamChatTurn(agent,{...connection,profile:MOVED,readAt:{from:7,to:8}}),{state:'none'});
 assert.deepEqual(fake.settings.teamCalls,[],'nothing reached B');
 assert.equal(fake.settings.chat.watch.watchers(chat),1,'the watch stays on A');
 assert.equal(fake.settings.chat.watch.watchers(there),0,'and is not opened on B');
 reader.leave();
});
