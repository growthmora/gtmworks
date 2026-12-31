import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTheFakeEngine, until, fake, connection, KEY, PROFILE, MOVED } from './conversation-turns-helpers.mjs';
import { beforeTeamMessage, runTeamChatCommand, watchTeamChat, followTeamChat, controlTeamChat, stopTeamChatTurn, stopTeamSubagent, teamChatKey, forgetWatches, turnEvents } from '../lib/engine/turns.mjs';
import { watchGrace, watchRetry } from '../lib/engine/turns/watch.mjs';
import { teamShelf } from '../lib/engine/turns/team-shelf.mjs';

// #5069 (ADR 0097): the shelf of an Agent's Team chat on the server, over the fake Engine's plugin route: what stands there told to
// every reader of the watch, an act on it, and a Stop no Turn of a goal or a loop begins behind. The fake plays a goal and a loop
// on a Bot Chat as docs/engine-probes/team-chat-viewer.md question 7 recorded them on the pinned Engine.
onTheFakeEngine();
const agent=randomUUID(); const company=randomUUID(); const at={agent,company};
let chat; const readers=[];
const team=()=>fake.settings.chat.team;
const stored=()=>fake.settings.sessions.get(chat).messages;
// This chat's own: the last Turn of an earlier test's goal may still come, on its own chat, after the list is cleared.
const turns=()=>fake.settings.engineTurns.filter(turn=>turn.sessionId===chat);
const begun=()=>turns().length;
/** A Member's page on the chat: every shelf it was told. */
const onChat=()=>{ const told=[]; readers.push(watchTeamChat(connection,at,undefined,shelf=>told.push(shelf))); return told; };
const attached=()=>until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch to attach');
const act=what=>controlTeamChat(connection,{...at,act:what});
const goal=(more={})=>({title:'Draft the launch plan',status:'active',turns_used:3,max_turns:250,contract:{},subgoals:[],gates:[],created_at:1,...more});
const loop=(more={})=>({prompt:'Check the inbox',status:'active',mode:'interval',interval_seconds:300,times:0,until:'',max_ticks:100,ticks_fired:2,created_at:1,last_fired_at:1,next_due_at:Date.now()/1000+300,awaiting_response:false,...more});
/** The watch follows its nth Turn of the chat, so a Stop finds it. */
const followed=turns=>until(()=>turnEvents(teamChatKey(agent),0).filter(event=>event.kind==='turn').length>=turns,'the Turn to be followed');
const quiet=()=>new Promise(resolve=>setTimeout(resolve,250));
async function say(input) {
 const answer=await fetch(`${fake.address}/p/${PROFILE}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input,session_id:chat})});
 return (await answer.json()).run_id;
}

test.beforeEach(async()=>{
 for(const reader of readers.splice(0)) reader.leave();
 forgetWatches(); watchGrace.ms=30; watchRetry.most=40;
 Object.assign(fake.settings,{reply:input=>/^REPLY (.*)$/m.exec(input)?.[1]??'fake reply',liveHold:false,livePace:1,writingHold:false,goalPause:20,noTeamControl:false,noTeamCommands:false,noTeamSubagents:false,teamCallDelay:0,liveSteps:()=>[],questions:()=>[],approvals:()=>[]});
 fake.settings.botChats.clear();
 for(const calls of [fake.settings.teamWatches,fake.settings.teamCalls,fake.settings.teamControls,fake.settings.teamSubagentCalls,fake.settings.engineTurns]) calls.length=0;
 const made=await fetch(`${fake.address}/p/${PROFILE}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 chat=(await made.json()).session.id;
 fake.settings.botChats.set(PROFILE,{id:chat,title:'Bot Chat'});
});
test.afterEach(()=>{ team().clear(chat); fake.settings.liveHold=false; for(const turn of fake.settings.engineTurns) turn.release?.(); });
test.after(()=>{ for(const reader of readers) reader.leave(); forgetWatches(); });

test('a loop in the shelf\'s words: how often, its runs of the most it may do, when the next is due, its state and why it ended',()=>{
 const due=1_900_000_000; const shown=more=>teamShelf({goal:null,loop:{...loop({next_due_at:due}),...more}}).loop;
 assert.deepEqual(shown({}),{title:'Check the inbox',state:'active',every:300,runs:2,most:100,next:due*1000,until:null,why:null,setAt:1});
 assert.deepEqual([shown({times:5}).most,shown({mode:'self_paced',interval_seconds:0}).every,shown({until:' the page is up '}).until],[5,null,'the page is up']);
 assert.equal(shown({awaiting_response:true}).next,null,'a run it is on now is not due');
 assert.deepEqual([shown({deferred_by_goal:true}).state,shown({deferred_by_goal:true}).next],['waiting',null],'one behind an active goal waits for it');
 assert.deepEqual([shown({status:'paused',paused_reason:'user-paused',deferred_by_goal:true}).state,shown({status:'paused',paused_reason:'user-paused'}).why],['paused','user-paused']);
 assert.deepEqual([shown({status:'done',last_stop_reason:'completed the requested 5 runs'}).state,shown({status:'done',last_stop_reason:'completed the requested 5 runs'}).why],['done','completed the requested 5 runs']);
 assert.equal(shown({ticks_fired:undefined}).runs,null,'a count the Engine does not say is not a zero');
 for(const nothing of [null,{},{goal:null,loop:null},{loop:{...loop(),prompt:' '}},{loop:{...loop(),status:'cleared'}}]) assert.equal(teamShelf(nothing),null);
});

test('every reader is told what stands as they come and each change after, with nobody asking, and an act by one is told to the other',async()=>{
 const first=onChat(); await attached();
 await until(()=>first.length===1,'the first read'); assert.deepEqual(first,[null],'nothing stands: no shelf');
 team().set(chat,{goal:goal({status:'paused',paused_reason:'user-paused'}),loop:loop()});
 await until(()=>first.at(-1)?.loop,'the change to be told');
 assert.deepEqual([first.at(-1).goal.title,first.at(-1).goal.state,first.at(-1).loop.state],['Draft the launch plan','paused','active']);
 const second=onChat(); assert.deepEqual(second,[first.at(-1)],'a Member who comes later is told it at once');
 const done=await act('loop.pause');
 assert.deepEqual([done.state,done.shelf.loop.state],['done','paused']);
 await until(()=>second.at(-1).loop.state==='paused'&&first.at(-1).loop.state==='paused','both to be told');
 assert.equal((await act('loop.resume')).shelf.loop.state,'active');
 assert.equal((await act('loop.stop')).shelf.loop,null);
 assert.equal((await act('goal.clear')).shelf,null,'with neither there is no shelf');
 await until(()=>second.at(-1)===null,'the shelf to go');
 assert.deepEqual(fake.settings.teamControls.filter(call=>call.params.action).map(call=>[call.profile,call.params]),['loop.pause','loop.resume','loop.stop','goal.clear'].map(action=>[PROFILE,{action}]),'an act names itself and nothing else');
});

test('a goal goes on by itself, a Stop ends its Turn and holds it, a Resume sets it going, and a Member\'s message in between is answered',async()=>{
 const told=onChat(); await attached(); fake.settings.liveHold=true;
 team().set(chat,{goal:goal({turns_used:0})}); await say('Draft the launch plan');
 await until(()=>fake.settings.runs.at(-1).release,'the first Turn'); fake.settings.release(fake.settings.runs.at(-1).id);
 await until(()=>turns()[0]?.release,'the goal\'s next Turn');
 assert.match(String(stored().at(-1).content),/^\[Continuing toward your standing goal\]/); await followed(2);
 assert.equal((await stopTeamChatTurn(agent)).state,'stopped');
 await until(()=>told.at(-1).goal.state==='paused','the pause to be told');
 fake.settings.liveHold=false; const held=begun(); await quiet();
 assert.equal(begun(),held,'no Turn began behind the Stop'); assert.equal(team().goOn(chat),false);
 fake.settings.liveHold=true; assert.equal((await act('goal.resume')).shelf.goal.state,'active');
 await until(()=>turns()[held]?.release,'the Turn after the Resume');
 assert.equal(stored().at(-1).display_kind,'hidden');
 // A Member writes while it works: their message waits its turn, is answered, and the goal goes on after it.
 const asked=await say('REPLY the budget is 300'); fake.settings.release(turns()[held].id);
 await until(()=>fake.settings.runs.find(run=>run.id===asked)?.release,'the Member\'s Turn'); fake.settings.liveHold=false; fake.settings.release(asked);
 await until(()=>stored().some(row=>row.role==='assistant'&&row.content==='the budget is 300'),'the answer');
 const after=begun(); await until(()=>begun()>after,'the goal to go on');
 await act('goal.clear');
});

test('a Stop during a loop\'s run holds the loop until it is resumed, and one with a goal behind it holds both',async()=>{
 const told=onChat(); await attached(); fake.settings.liveHold=true;
 team().set(chat,{loop:loop({ticks_fired:0})}); team().run(chat);
 await until(()=>turns()[0]?.release,'the run');
 assert.match(String(stored().at(-1).content),/^\[\/loop wakeup #1, every 5m\]/); await followed(1);
 team().set(chat,{goal:goal()});
 assert.equal((await stopTeamChatTurn(agent)).state,'stopped');
 await until(()=>told.at(-1).loop.state==='paused'&&told.at(-1).goal.state==='paused','both to be held');
 const held=begun(); await quiet(); assert.equal(begun(),held); assert.equal(team().run(chat),false,'a run that falls due begins nothing');
 await act('goal.clear'); await act('loop.resume');
 await until(()=>begun()>held,'the loop to run again');
});

test('a Stop that finds no Turn left still holds the goal and the loop, so nothing begins behind it',async()=>{
 const told=onChat(); await attached(); fake.settings.goalPause=400;
 team().set(chat,{goal:goal({turns_used:0}),loop:loop()}); await until(()=>told.at(-1)?.goal,'the shelf');
 // Between two Turns of the goal: the last ended and the next has not begun.
 assert.equal(team().goOn(chat),true);
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'none'});
 assert.deepEqual([told.at(-1).goal.state,told.at(-1).loop.state],['paused','paused']);
 const rows=stored().length; await until(()=>begun()===1,'the Turn that was due'); await quiet();
 assert.equal(stored().length,rows,'the Engine drops it: nothing was written and nobody was answered'); assert.equal(team().goOn(chat),false);
});

test('a Stop with no Turn left asks the Engine what stands, never what the page last heard, and is not told as done when it does not answer',async()=>{
 onChat(); await attached(); await until(()=>fake.settings.teamControls.length===1,'the first read');
 // A goal set where the watch heard nothing of it.
 const publish=fake.settings.chat.watch.publish; fake.settings.chat.watch.publish=()=>{};
 try { team().set(chat,{goal:goal()}); } finally { fake.settings.chat.watch.publish=publish; }
 assert.deepEqual(await stopTeamChatTurn(agent),{state:'none'}); assert.equal(team().control(chat).goal.status,'paused');
 team().set(chat,{goal:goal()}); fake.settings.teamCallGate=new Promise(()=>{});
 const stopping=stopTeamChatTurn(agent); await until(()=>fake.settings.teamControls.length===4,'the Stop to ask');
 for(const socket of fake.settings.chat.sockets) socket.terminate?.(); fake.settings.teamCallGate=null;
 assert.deepEqual(await stopping,{state:'unreachable'});
 fake.settings.noTeamControl=true; await attached();
});

test('an act for a goal another took the place of is refused and leaves the new one, and an answer older than a change told since is told to nobody',async()=>{
 const told=onChat(); await attached(); team().set(chat,{goal:goal({status:'paused',created_at:7})});
 assert.deepEqual(await controlTeamChat(connection,{...at,act:'goal.clear',setAt:3}),{state:'replaced'}); assert.equal(team().control(chat).goal.created_at,7);
 await until(()=>told.at(-1)?.goal,'the goal to be told'); assert.equal(told.at(-1).goal.setAt,7);
 // The act is done, and the goal ends before its answer comes.
 let answerIt=()=>{}; fake.settings.teamAnswerGate=new Promise(resolve=>{ answerIt=resolve; });
 const asking=act('goal.pause'); await until(()=>fake.settings.teamControls.length===3,'the act to be asked'); await quiet();
 team().set(chat,{goal:goal({status:'done',created_at:7})}); await until(()=>told.at(-1).goal.state==='done','the end to be told');
 const lines=told.length; answerIt(); fake.settings.teamAnswerGate=null;
 assert.equal((await asking).shelf.goal.state,'done'); assert.equal(told.length,lines);
 assert.equal((await controlTeamChat(connection,{...at,act:'goal.clear',setAt:7})).shelf,null);
});

test('an Agent moved to another profile shows nothing of the goal of the chat it left, though its new chat is not there to read',async()=>{
 const told=onChat(); await attached(); team().set(chat,{goal:goal()}); await until(()=>told.at(-1)?.goal,'the shelf');
 followTeamChat({...connection,profile:MOVED},agent);
 assert.equal(told.at(-1),null);
});

test('a plugin of an earlier release, an Engine out of reach and an act the Engine refuses are told apart, and the chat goes on',async()=>{
 fake.settings.noTeamControl=true; const told=onChat(); await attached();
 assert.equal((await act('goal.pause')).state,'older'); assert.equal((await controlTeamChat(connection,at)).state,'older');
 assert.deepEqual(told,[],'no shelf is told of');
 const run=await say('REPLY still here'); await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='end'),`the Turn of ${run} to be followed`);
 fake.settings.noTeamControl=false; for(const reader of readers.splice(0)) reader.leave(); forgetWatches();
 fake.settings.chatRefused=true;
 assert.equal((await act('goal.pause')).state,'unreachable');
 fake.settings.chatRefused=false; forgetWatches();
 assert.equal((await act('goal.not-an-act')).state,'failed','an act the route does not name is refused there');
});

// The sub-agents working on the chat (#5412), on the same shelf: the watch reads the Engine's list as it attaches and hears
// their events, so nobody's page asks the Engine.
const handOut=tasks=>{ fake.settings.liveSteps=()=>[{tool:'delegate_task',args:{tasks}}]; return say('REPLY handed out'); };
const rows=told=>told.at(-1)?.subagents??[];
const release=id=>fake.settings.chat.release(id);
const two=[{goal:'count the posts',context:'DELAY 1\nCALL skills_list {}\nDELAY 1\nREPLY counted'},{goal:'make a list',context:'DELAY 1\nREPLY listed'}];

test('the sub-agents of a Bot Chat are told with their Steps and how each ended, a Member who opens mid-work sees them, and one is stopped alone',async()=>{
 const first=onChat(); await attached();
 await handOut(two);
 await until(()=>rows(first).length===2,'both rows');
 assert.deepEqual(rows(first).map(each=>[each.goal,each.state,each.count]),[['count the posts','working',0],['make a list','working',0]]);
 await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='end'),'the Turn that sent them to end');
 const [counting,listing]=rows(first).map(each=>each.id);
 release(counting);
 await until(()=>rows(first)[0].count===1,'the Step made after the Turn ended');
 assert.deepEqual(rows(first)[0].lines.map(line=>line.tool),['skills_list']);
 // A watch that attaches mid-work, as after a restart of gtmworks, reads the list.
 for(const reader of readers.splice(0)) reader.leave(); forgetWatches();
 const later=onChat(); await until(()=>rows(later).length===2,'the list read at the attach');
 assert.deepEqual(rows(later).map(each=>[each.id,each.state]),[[counting,'working'],[listing,'working']]);
 assert.equal(rows(later)[0].count,1);
 const stopped=await stopTeamSubagent(connection,{...at,subagent:listing});
 assert.equal(stopped.state,'stopped');
 await until(()=>rows(later)[1].state==='stopped','the stopped one to end');
 assert.equal(rows(later)[0].state,'working','the other goes on');
 assert.equal((await stopTeamSubagent(connection,{...at,subagent:listing})).state,'ended','one that had ended is not told as stopped');
 release(counting);
 await until(()=>rows(later)[0].state==='done','the other to end');
});

test('a plugin of an earlier release draws the shelf as before, and its Stop is told apart',async()=>{
 fake.settings.noTeamSubagents=true; const told=onChat(); await attached();
 await handOut(two.slice(1));
 await until(()=>turnEvents(teamChatKey(agent),0).some(event=>event.kind==='end'),'the Turn to end'); await quiet();
 assert.deepEqual(told.filter(Boolean),[]);
 assert.equal((await stopTeamSubagent(connection,{...at,subagent:'sa-0-ab'})).state,'older');
});

// #5553: a gate a goal of the Team chat holds from before, as a private Conversation's (conversation-turns-shelf.test.mjs).
const gate={command:'npm test',timeout_seconds:300,max_retries:3,attempts:0,last_exit_code:null};
test('a Team chat\'s goal with a gate has it removed as the watch reads it or is told of it, by the server; one without is left alone',async()=>{
 team().set(chat,{goal:goal({status:'paused'})}); onChat(); await attached(); await until(()=>fake.settings.teamControls.length===1,'the read'); await quiet();
 assert.deepEqual(fake.settings.teamCalls,[]);
 for(const reader of readers.splice(0)) reader.leave(); forgetWatches();
 team().set(chat,{goal:goal({status:'paused',gates:[gate]})}); const told=onChat();
 await until(()=>team().control(chat).goal.gates.length===0,'the gate to go');
 assert.deepEqual(fake.settings.teamCalls.map(call=>[call.method,call.params]),[['command',{name:'goal',arg:'gate clear'}]]);
 team().set(chat,{goal:goal({gates:[gate],created_at:2})});
 await until(()=>team().control(chat).goal.gates.length===0,'the second gate to go');
 assert.equal(team().control(chat).goal.status,'active'); await until(()=>told.at(-1)?.goal?.state==='active','the goal to be told');
});
test('a Team chat\'s goal whose gate cannot be removed is paused, and no Resume sets it going until the gate goes',async()=>{
 fake.settings.noGateClear=true;
 try {
  team().set(chat,{goal:goal({gates:[gate]})});
  // A Member's act reads the chat first, and is answered once the goal is held.
  assert.equal((await controlTeamChat(connection,at)).shelf.goal.state,'paused'); assert.equal(begun(),0);
  // Resumed, its gate is asked to go once more, before the Resume, which is not sent while the gate stays.
  assert.equal((await act('goal.resume')).state,'failed');
  assert.equal((await runTeamChatCommand(connection,{...at,name:'/goal',arg:'continue 5'})).state,'failed');
  const calls=fake.settings.teamControls.length; await quiet(); assert.equal(fake.settings.teamControls.length,calls);
  assert.deepEqual(fake.settings.teamCalls.map(call=>call.params.arg),['gate clear','gate clear','gate clear']);
  assert.deepEqual([team().control(chat).goal.status,begun(),fake.settings.teamControls.some(call=>call.params.action==='goal.resume')],['paused',0,false]);
  // Once it can go, the Resume removes it first.
  fake.settings.noGateClear=false; assert.equal((await act('goal.resume')).shelf.goal.state,'active'); assert.equal(team().control(chat).goal.gates.length,0);
 } finally { fake.settings.noGateClear=false; }
});
test('a gate is gone before a message to the Team chat begins a Turn, with no page on it, and before a Resume or `/goal resume` does',async()=>{
 team().set(chat,{goal:goal({gates:[gate]})});
 await beforeTeamMessage(connection,at); assert.deepEqual([team().control(chat).goal.gates.length,team().control(chat).goal.status],[0,'active']);
 for(const resume of [()=>act('goal.resume'),()=>runTeamChatCommand(connection,{...at,name:'/goal',arg:'resume'})]) {
  team().clear(chat); team().set(chat,{goal:goal({status:'paused'})}); await quiet();
  // Put on with nobody told, so only a read made before the Resume finds it.
  team().unseen(chat,{gates:[gate]}); fake.settings.teamCalls.length=0;
  await resume(); assert.deepEqual(fake.settings.teamCalls.map(call=>call.params.arg)[0],'gate clear'); assert.equal(team().control(chat).goal.gates.length,0);
 }
});
test('a message to the Team chat goes on when the goal cannot be read',async()=>{
 fake.settings.noTeamControl=true; await beforeTeamMessage(connection,at); assert.deepEqual(fake.settings.teamCalls,[]);
});
