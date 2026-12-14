import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE, MOVED, movedChat, startOn } from './conversation-turns-helpers.mjs';
import { watchTeamChat, followTeamChat, stopTeamChatTurn, answerTeamChatPrompt, teamChatKey, forgetWatches, turnEvents } from '../lib/engine/turns.mjs';
import { watchGrace, watchRetry } from '../lib/engine/turns/watch.mjs';
import { teamChatLines } from '../lib/team-chat-live.mjs';

// A Team chat's watch when its Agent moves to another profile or Engine (#2844, #2957), over the fake Engine's plugin
// route; the watch itself is conversation-turns-team-watch.test.mjs's.
onTheFakeEngine();

const agent=randomUUID();
const company=randomUUID();
let chat;
async function start(input) {
 const answer=await fetch(`${fake.address}/p/${PROFILE}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input,session_id:chat})});
 assert.equal(answer.status,202);
 return (await answer.json()).run_id;
}
const reading=()=>turnEvents(teamChatKey(agent),0);
const asks=()=>reading().filter(event=>event.kind==='asking').map(event=>event.ask);
const runState=async (run,profile=PROFILE)=>(await (await fetch(`${fake.address}/p/${profile}/v1/runs/${run}`,{headers:{authorization:`Bearer ${KEY}`}})).json()).status;
const settled=async check=>{ for(const ends=Date.now()+5000;Date.now()<ends;) { if(await check()) return true; await new Promise(resolve=>setTimeout(resolve,20)); } return false; };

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

// #2844: the watch is held on the profile the Agent had when its first reader came. An Agent moved to another profile or Engine
// while its chat is open has its watch opened again where it is now: its readers, a Stop and an answer follow it there.

test('an Agent moved while its chat is open has its watch opened again on its profile now, its readers kept, and a Stop reaches that chat, never the old one',async()=>{
 fake.settings.liveHold=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const old=await start('Message from Mona: a held one on the old profile.\nREPLY held');
 await until(()=>reading().some(event=>event.kind==='turn'),'the old chat\'s Turn to be followed');
 const now=await movedChat();
 const moved={...connection,profile:MOVED};
 // A Stop after the move asks the Agent's chat now, which is idle: the old chat's Turn is not the Agent's any more.
 assert.deepEqual(await stopTeamChatTurn(agent,moved),{state:'none'},'the chat the Agent has now runs no Turn');
 assert.deepEqual(fake.settings.teamCalls,[],'nothing reached the old chat');
 await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the old chat to be let go');
 assert.equal(fake.settings.chat.watch.watchers(now),1,'the chat the Agent has now is watched');
 assert.ok(reading().some(event=>event.kind==='end')||!reading().some(event=>event.kind==='turn'),'the old Turn is no longer followed');
 const run=await fetch(`${fake.address}/p/${MOVED}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input:'Message from Mona: a held one where it is now.\nREPLY held',session_id:now})});
 assert.equal(run.status,202);
 // The chat the Agent has now goes on from the old one's events (#2957): its Turn is the second begun.
 await until(()=>reading().filter(event=>event.kind==='turn').length===2,'the new chat\'s Turn to be followed');
 const generation=fake.settings.chat.watch.frames(now).at(-1).execution_generation;
 assert.deepEqual(await stopTeamChatTurn(agent,moved),{state:'stopped',generation,session:now});
 assert.deepEqual(fake.settings.teamCalls.map(call=>[call.profile,call.method]),[[MOVED,'interrupt']],'the Stop reached the chat the Agent has now');
 // The reader that came before the move holds the watch where it is now: it is let go when that reader leaves.
 reader.leave();
 await until(()=>fake.settings.chat.watch.watchers(now)===0,'the watch to be let go after its last reader');
 fake.settings.release(old);
});

// #2957, review findings of #2937: what a move leaves of the readers waiting on the old chat, of a Stop or an answer whose
// place read overlaps the watch's own (declined, #3156), and of a call already on its way to the old chat.

test('a page reading the chat when the Agent moves is told the old Turn\'s end, then the next Turn of the chat the Agent has now',async()=>{
 fake.settings.liveHold=true;
 const reader=watchTeamChat(connection,{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const old=await start('Message from Mona: a held one on the old profile.\nREPLY held');
 await until(()=>reading().some(event=>event.kind==='turn'),'the old chat\'s Turn to be followed');
 const stop=new AbortController(); const timer=setTimeout(()=>stop.abort(),8000);
 const lines=[];
 const page=(async()=>{ for await(const line of teamChatLines(agent,stop.signal)) { lines.push(line); if(lines.filter(each=>'end' in each).length===2) break; } })();
 await until(()=>lines.length>0,'the page to read the old Turn');
 // The page waits on the old chat for its next line when the Agent moves.
 await new Promise(resolve=>setTimeout(resolve,50));
 const now=await movedChat();
 followTeamChat({...connection,profile:MOVED},agent);
 await until(()=>lines.some(line=>'end' in line),'the old Turn\'s end to be told to the page');
 assert.equal(lines.find(line=>'end' in line).end,'ended','the old Turn is told ended: the page reads the session');
 await until(()=>fake.settings.chat.watch.watchers(now)===1,'the chat the Agent has now to be watched');
 const next=await startOn(MOVED,now,'Message from Mona: one where it is now.\nREPLY there');
 fake.settings.release(next);
 await page; clearTimeout(timer);
 assert.ok(!stop.signal.aborted,'the page read both ends before its wait ran out');
 const after=lines.slice(lines.findIndex(line=>'end' in line)+1);
 assert.ok(after.some(line=>'steps' in line),'the new chat\'s Turn is drawn from its first lines');
 assert.equal(after.at(-1).end,'ended','and its end is told');
 stop.abort(); reader.leave(); fake.settings.release(old);
});

test('a Stop whose read of the Agent\'s old place overlaps the watch\'s read of the new one is declined, never sent to either chat',async()=>{
 fake.settings.liveHold=true;
 // Each place carries when it was read (`readAt`): the Stop's read overlapped the read of the move the live route followed,
 // and asks after it.
 const reader=watchTeamChat({...connection,readAt:{from:1,to:2}},{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const old=await start('Message from Mona: a held one on the old profile.\nREPLY held');
 await until(()=>reading().some(event=>event.kind==='turn'),'the old chat\'s Turn to be followed');
 const now=await movedChat();
 followTeamChat({...connection,profile:MOVED,readAt:{from:5,to:9}},agent);
 await until(()=>fake.settings.chat.watch.watchers(now)===1,'the watch to follow the move');
 // #3156: the Stop's read of A began while the watch's read of B was in flight, so either may be the Agent's. It is declined,
 // never sent to a chat the Agent may have left, and the watch is not opened on A again.
 assert.deepEqual(await stopTeamChatTurn(agent,{...connection,readAt:{from:7,to:8}}),{state:'declined'});
 assert.deepEqual(fake.settings.teamCalls,[],'no chat\'s Turn is stopped');
 await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the old chat to stay let go');
 assert.equal(fake.settings.chat.watch.watchers(now),1,'the watch is still on the place the Agent has now');
 assert.equal(await runState(old),'running','the old chat\'s Turn runs on');
 reader.leave(); fake.settings.release(old);
});

// #3156: a place read that overlaps the watch's own latest read is not settled: either place may be the Agent's. A Stop and
// an answer are then declined, and neither reaches a chat the Agent may have left; the live route's next check moves it.
test('a Stop and an answer whose place read overlaps the watch\'s own, of another place, are declined and reach no chat',async()=>{
 fake.settings.questions=()=>[{question:'Which plan?',choices:['Starter','Team']}];
 const reader=watchTeamChat({...connection,readAt:{from:1,to:2}},{agent,company});
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
 const run=await start('Message from Mona: pick a plan.\nREPLY the plan is picked');
 await until(()=>asks().length===1,'the question to be asked');
 const [ask]=asks();
 const now=await movedChat();
 // The Stop and the answer read the Agent's place at B while the watch's own read of A was in flight: either may be the Agent's.
 const overlapping={...connection,profile:MOVED,readAt:{from:1.5,to:3}};
 assert.deepEqual(await stopTeamChatTurn(agent,overlapping),{state:'declined'});
 assert.deepEqual(await answerTeamChatPrompt(agent,{prompt:ask.id,answer:'Team',by:async()=> 'Nour'},overlapping),{state:'declined'});
 assert.deepEqual(fake.settings.teamCalls,[],'nothing reached either chat');
 assert.equal(fake.settings.chat.watch.watchers(chat),1,'the watch stays on A');
 assert.equal(fake.settings.chat.watch.watchers(now),0,'and is not opened on B');
 assert.equal(await runState(run),'running','the Turn runs on');
 // The live route's next check reads B after the watch's own read answered: the watch follows it, and the chat is settled.
 followTeamChat({...connection,profile:MOVED,readAt:{from:4,to:5}},agent);
 await until(()=>fake.settings.chat.watch.watchers(now)===1,'the watch to follow the move');
 assert.deepEqual(fake.settings.teamCalls,[],'still nothing reached a chat');
 // The Turn's question is answered where it waits, so the Run ends and no Turn is left waiting.
 const waiting=fake.settings.runs.find(each=>each.id===run).asked[0];
 waiting.settled='answered'; waiting.answer='Team';
 await until(async()=>(await runState(run))==='completed','the Run to end');
 reader.leave();
});

test('a Stop on its way to the Engine when the Agent moves is told stopped from the old chat\'s answer, and the watch then follows',async()=>{
 fake.settings.liveHold=true;
 let pass; fake.settings.teamCallGate=new Promise(resolve=>{ pass=resolve; });
 try {
  const reader=watchTeamChat(connection,{agent,company});
  await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
  const old=await start('Message from Mona: a held one on the old profile.\nREPLY held');
  await until(()=>reading().some(event=>event.kind==='turn'),'the old chat\'s Turn to be followed');
  const generation=fake.settings.chat.watch.frames(chat).at(-1).execution_generation;
  const stopping=stopTeamChatTurn(agent);
  await until(()=>fake.settings.teamCalls.length===1,'the Stop to reach the Engine');
  const now=await movedChat();
  followTeamChat({...connection,profile:MOVED},agent);
  await until(()=>fake.settings.chat.watch.watchers(now)===1,'the watch to follow the move');
  pass();
  assert.deepEqual(await stopping,{state:'stopped',generation,session:chat},'the Engine took the Stop in the old chat, so who stopped is kept against its generation and that chat\'s session');
  assert.ok(await settled(()=>runState(old).then(state=>state==='cancelled')),'the old chat\'s Turn was stopped');
  await until(()=>fake.settings.chat.watch.watchers(chat)===0,'the old connection to be let go once the Stop was answered');
  assert.equal(fake.settings.chat.watch.watchers(now),1);
  reader.leave();
 } finally { fake.settings.teamCallGate=null; }
});
