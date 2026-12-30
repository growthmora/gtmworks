import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { actOnGoal, followShelf, forgetTurns, openTurn, openTurns, readShelf, runCommand, sendTurn, stopProcess, stopSubagent, tasksDone, turnEvents, withShelf } from '../lib/engine/turns.mjs';
import { withoutGates } from '../lib/engine/turns/goal-gates.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { foldedLines } from '../lib/live-steps.mjs';
import { fake, connection, until, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). The
// shelf above the box (#1508; docs/engine-probes/conversation-socket.md section 13): the Agent's background processes,
// its goal and its to-do list, read from the Conversation's session and acted on as Hermes Desktop's status stack does.

onTheFakeEngine();

const opened=async()=>{ const conversation=randomUUID(); const open=await openTurns(connection,{conversation,session:null}); assert.equal(open.state,'open'); return {conversation,session:open.session}; };
const shelfOf=async conversation=>{ const read=await readShelf({conversation}); assert.equal(read.state,'shelf'); return read; };
const call=(tool,args)=>`CALL ${tool} ${JSON.stringify(args)}`;

test('a background process the Agent started reads running, then its exit code; Stop ends one; another session\'s is not this one\'s',async()=>{
 const {conversation}=await opened();
 assert.deepEqual(await readShelf({conversation:randomUUID()}),{state:'notOpen'});
 assert.deepEqual((await shelfOf(conversation)).shelf,{processes:[],goal:null,todos:null});
 await sendTurn({conversation,text:`${call('terminal',{command:'npm run build',background:true,notify_on_complete:true})}\n${call('terminal',{command:'npm run watch',background:true})}\nREPLY started`});
 await ended(conversation);
 const {shelf,seen}=await shelfOf(conversation);
 assert.deepEqual(shelf.processes.map(({id:_id,since:_since,...rest})=>rest),[
  {command:'npm run build',state:'running',exitCode:null,output:'',resumes:true},
  {command:'npm run watch',state:'running',exitCode:null,output:'',resumes:false}]);
 assert.ok(shelf.processes.every(each=>/^proc_/.test(each.id)&&typeof each.since==='number'));
 // The build ends failed: the Engine says so on the session and begins a Turn of its own (20.4), which a reader waiting
 // on the shelf is woken by.
 const woken=followShelf({conversation,seen,wait:5000,signal:new AbortController().signal});
 fake.settings.chat.endProcess('npm run build',2);
 await woken;
 await until(()=>turnEvents(conversation,0).filter(event=>event.kind==='end').length===2,'the Turn the Engine began');
 const after=(await shelfOf(conversation)).shelf.processes;
 assert.deepEqual(after.map(each=>[each.command,each.state,each.exitCode,each.resumes]),[['npm run build','failed',2,false],['npm run watch','running',null,false]]);
 const watch=after[1].id;
 assert.equal(await stopProcess({conversation,process:watch}),'stopped');
 assert.deepEqual((await shelfOf(conversation)).shelf.processes.map(each=>[each.state,each.exitCode]),[['failed',2],['stopped',-15]]);
 assert.equal(await stopProcess({conversation,process:watch}),'ended');
 const other=await opened();
 assert.equal(await stopProcess({conversation:other.conversation,process:watch}),'notFound');
 assert.deepEqual((await shelfOf(other.conversation)).shelf.processes,[]);
});

test('a goal set with /goal reads its state, turns and criteria; pause, resume and clear act on the Engine\'s own goal',async()=>{
 const {conversation}=await opened();
 const set=await runCommand({conversation,name:'/goal',arg:'Write three posts\nverify: three posts saved\nconstraints: no prices'});
 assert.equal(set.state,'send');
 assert.equal(set.message,'Write three posts');
 const goal=(await shelfOf(conversation)).shelf.goal;
 assert.deepEqual(goal,{title:'Write three posts',state:'active',turns:0,most:250,criteria:[{kind:'verification',text:'three posts saved'},{kind:'constraints',text:'no prices'}],subgoals:[],waiting:null,why:null});
 assert.deepEqual(await actOnGoal({conversation,act:'pause'}),{state:'done',goal:{...goal,state:'paused',why:'user-paused'}});
 assert.equal((await shelfOf(conversation)).shelf.goal.state,'paused');
 assert.equal((await actOnGoal({conversation,act:'resume'})).goal.state,'active');
 await ended(conversation);
 // The wait condition the Engine parks a goal on (20.14).
 await runCommand({conversation,name:'/goal',arg:'wait 4242 build running'});
 assert.deepEqual((await shelfOf(conversation)).shelf.goal.waiting,{kind:'process',reason:'build running',until:null});
 assert.equal((await shelfOf(conversation)).shelf.goal.state,'waiting');
 // An update the Engine sends marks the shelf changed, so a reader waiting is woken.
 const {seen}=await shelfOf(conversation);
 const woken=followShelf({conversation,seen,wait:5000,signal:new AbortController().signal});
 assert.deepEqual(await actOnGoal({conversation,act:'clear'}),{state:'done',goal:null});
 await woken;
 assert.equal((await shelfOf(conversation)).shelf.goal,null);
 assert.deepEqual(await actOnGoal({conversation:randomUUID(),act:'pause'}),{state:'notOpen'});
});

test('the to-do list updates as the Agent writes it, is read again after a reload, and says when every task is done',async()=>{
 const {conversation,session}=await opened();
 const todos=[{id:'1',content:'Draft the posts',status:'completed'},{id:'2',content:'Pick the images',status:'in_progress'},{id:'3',content:'Schedule them',status:'pending'}];
 await sendTurn({conversation,text:`${call('tool_call',{name:'todo_list',arguments:{todos}})}\nREPLY planned`});
 await ended(conversation);
 assert.deepEqual((await shelfOf(conversation)).shelf.todos,[{id:'1',text:'Draft the posts',state:'done',parent:null},{id:'2',text:'Pick the images',state:'now',parent:null},{id:'3',text:'Schedule them',state:'next',parent:null}]);
 assert.equal(tasksDone(conversation),false);
 const {seen}=await shelfOf(conversation);
 const woken=followShelf({conversation,seen,wait:5000,signal:new AbortController().signal});
 await sendTurn({conversation,text:`${call('tool_call',{name:'todo_list',arguments:{todos:todos.map(todo=>({...todo,status:todo.id==='3'?'cancelled':'completed'}))}})}\nREPLY all done`});
 await woken;
 await ended(conversation,2);
 assert.deepEqual((await shelfOf(conversation)).shelf.todos.map(todo=>todo.state),['done','done','dropped']);
 assert.equal(tasksDone(conversation),true);
 // Another process of gtmworks (or this one after a restart) reads the list from the session it resumes.
 forgetTurns();
 assert.equal(tasksDone(conversation),false);
 await openTurns(connection,{conversation,session,resumeOnly:true});
 assert.deepEqual((await shelfOf(conversation)).shelf.todos.map(todo=>todo.state),['done','done','dropped']);
 assert.equal(tasksDone(conversation),true);
});

test('a to-do list written while the socket was away, whose event the playback no longer holds, is read from the session the socket resumes',async()=>{
 const {conversation,session}=await opened();
 const todos=[{id:'1',content:'Draft the posts',status:'in_progress'}];
 await sendTurn({conversation,text:`${call('tool_call',{name:'todo_list',arguments:{todos}})}\nREPLY planned`});
 await ended(conversation);
 assert.deepEqual((await shelfOf(conversation)).shelf.todos.map(todo=>todo.state),['now']);
 // A Turn is followed when the socket drops, so the holder's socket comes back and resumes the session on its own.
 await sendTurn({conversation,text:'DELAY 1\nREPLY after the drop'});
 await until(()=>openTurn(conversation),'the Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 // The Engine's list moves on with no event left to play back, as when its ring passed the update.
 fake.settings.chat.todos.set(session,{todos:[{...todos[0],status:'completed'}],revision:5});
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 // The session's resume answer holds the list.
 await until(()=>tasksDone(conversation),'the resumed list');
 assert.deepEqual((await shelfOf(conversation)).shelf.todos.map(todo=>todo.state),['done']);
});

// #3925: a page that read no shelf yet (its Conversation had no session, or its first read had not answered) sends no
// number on the live read; the goal its first Turn set is told by that read, opened after it, before any line of its own.
test('a live read from a page that read no shelf yet tells it of the goal its first Turn set',async()=>{
 const {conversation}=await opened();
 const set=await runCommand({conversation,name:'/goal',arg:'Write three posts'});
 assert.equal(set.state,'send');
 const stop=new AbortController();
 const read=withShelf((async function*(){ yield 'own line'; })(),conversation,stop.signal);
 const first=await read.next();
 assert.ok(typeof first.value==='object'&&'shelf' in first.value,'the goal set before the opening is told first');
 assert.deepEqual(await read.next(),{done:false,value:'own line'});
 stop.abort();
});

// #3028: the page reads its shelf as a Turn begins and opens the Turn's live read beside it; a change heard between that read
// and the live read's opening is told by the live read's first line, or the page would show the shelf it read before.
test('a live read opened after the shelf changed tells the page to read it again before any line of its own',async()=>{
 const {conversation}=await opened();
 const {seen}=await shelfOf(conversation);
 await sendTurn({conversation,text:`${call('tool_call',{name:'todo_list',arguments:{todos:[{id:'1',content:'Draft the posts',status:'in_progress'}]}})}\nREPLY planned`});
 await ended(conversation);
 const stop=new AbortController();
 const read=withShelf((async function*(){ yield 'own line'; })(),conversation,stop.signal,seen);
 const first=await read.next();
 assert.ok(typeof first.value==='object'&&'shelf' in first.value,'the change before the opening is told first');
 assert.deepEqual(await read.next(),{done:false,value:'own line'});
 stop.abort();
});

// #3028: the shelf's read answers at once, and its changes ride the Turn's live read the page holds: a `{shelf}` line
// each time it changed, between the Turn's own lines, none of which is lost or asked twice.
test('the live read says when the shelf changed, between its own lines, and keeps the line it was waiting for',async()=>{
 const {conversation}=await opened();
 /** @type {(value:string)=>void} */ let give=()=>{};
 const lines=(async function*(){ yield await new Promise(resolve=>{ give=resolve; }); yield 'last'; })();
 const stop=new AbortController();
 const {seen}=await shelfOf(conversation);
 const read=withShelf(lines,conversation,stop.signal,seen);
 const first=read.next();
 await sendTurn({conversation,text:`${call('tool_call',{name:'todo_list',arguments:{todos:[{id:'1',content:'Draft the posts',status:'in_progress'}]}})}\nREPLY planned`});
 const told=await first;
 assert.equal(told.done,false);
 assert.ok(typeof told.value==='object'&&told.value.shelf>seen,'the shelf changed is told');
 await ended(conversation);
 give('own line');
 // Another change may be told first; the source's own line comes next, once.
 const after=[]; for(let next=await read.next();!next.done;next=await read.next()) { if(typeof next.value==='string') after.push(next.value); if(next.value==='last') break; }
 assert.deepEqual(after,['own line','last']);
 stop.abort();
});

// #3891: a Turn of several Steps that touches no shelf part sends no `{shelf}` line, so the page reads the shelf again
// only when the goal, its to-do list or a background process changed.
test('a Turn of several Steps that does not touch the shelf sends no shelf line',async()=>{
 const {conversation,session}=await opened();
 const {seen}=await shelfOf(conversation);
 const sent=await sendTurn({conversation,text:`HOLD\n${call('terminal',{command:'echo one'})}\n${call('terminal',{command:'echo two'})}\n${call('terminal',{command:'echo three'})}\nREPLY three steps`});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const stop=new AbortController();
 const read=withShelf(turnLines(conversation,stop.signal),conversation,stop.signal,seen);
 const lines=[];
 const reading=(async()=>{ for await(const line of read) { lines.push(line); if('end' in line) break; } })();
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 await reading;
 stop.abort();
 assert.deepEqual(lines.filter(line=>typeof line==='object'&&'shelf' in line),[]);
 const steps=Math.max(0,...foldedLines(lines.filter(line=>typeof line==='object')).flatMap(line=>'run' in line&&Array.isArray(line.steps)?[line.steps.length]:[]));
 assert.ok(steps>=3,`the Turn had ${steps} Steps`);
});

// The sub-agents working for the Conversation (#5412), on the same shelf: the Engine's `subagent.list` joined with the views
// their events keep (section 26).
const fanOut=async(conversation,tasks)=>{ await sendTurn({conversation,text:`${call('delegate_task',{tasks})}\nREPLY handed over`}); await ended(conversation); };
const subsOf=async conversation=>(await shelfOf(conversation)).shelf.subagents??[];
const release=id=>fake.settings.chat.release(id);

test('two sub-agents working are in the shelf with goal, start and count; one ends well, one fails, Stop ends one, and one that had ended is not told as stopped',async()=>{
 const {conversation}=await opened(); const before=Date.now()-1000;
 await fanOut(conversation,[{goal:'count the posts',context:'DELAY 1\nCALL skills_list {}\nDELAY 1\nREPLY counted'},{goal:'break it',context:'DELAY 1\nFAIL\nREPLY could not'},{goal:'أعدّ قائمة بالمنشورات',context:'DELAY 1\nREPLY listed'}]);
 const started=await subsOf(conversation);
 assert.deepEqual(started.map(each=>[each.goal,each.state,each.count,each.last,each.seconds]),['count the posts','break it','أعدّ قائمة بالمنشورات'].map(goal=>[goal,'working',0,null,null]));
 assert.ok(started.every(each=>each.since>=before&&each.since<=Date.now()+1000),'each says since when it works');
 const [counting,breaking,listing]=started.map(each=>each.id);
 // A Step moves the count and marks nothing (#3891): the page reads again by itself while one works.
 const {seen}=await shelfOf(conversation);
 release(counting);
 await until(async()=>(await subsOf(conversation))[0].count===1,'the Step to show');
 const stepped=await shelfOf(conversation);
 assert.equal(stepped.seen,seen,'a sub-agent\'s Step sends no shelf line');
 assert.deepEqual([stepped.shelf.subagents[0].last,stepped.shelf.subagents[0].lines.map(line=>line.tool)],['skills_list',['skills_list']]);
 // One that ends does mark it.
 const woken=followShelf({conversation,seen,wait:5000,signal:new AbortController().signal});
 release(counting); await woken;
 release(breaking);
 await until(async()=>(await subsOf(conversation)).filter(each=>each.state==='working').length===1,'two to end');
 assert.equal(await stopSubagent({conversation,subagent:listing}),'stopped');
 await until(async()=>(await subsOf(conversation)).every(each=>each.state!=='working'),'the stopped one to end');
 const ends=await subsOf(conversation);
 assert.deepEqual(ends.map(each=>each.state),['done','failed','stopped']);
 assert.ok(ends.every(each=>typeof each.seconds==='number'),'each says how long it ran');
 assert.equal(await stopSubagent({conversation,subagent:counting}),'ended','one that had ended is not told as stopped');
 assert.equal((await subsOf(conversation))[0].state,'done');
 assert.equal(await stopSubagent({conversation:randomUUID(),subagent:counting}),'notOpen');
});

test('a server that lost its views still lists the working ones, and a refused list leaves the rest of the shelf drawn',async()=>{
 const {conversation,session}=await opened();
 await fanOut(conversation,[{goal:'long one',context:'CALL skills_list {}\nDELAY 1\nREPLY done'}]);
 await until(async()=>(await subsOf(conversation))[0]?.count===1,'its first Step');
 forgetTurns();
 assert.equal((await openTurns(connection,{conversation,session})).state,'open');
 const [found]=await subsOf(conversation);
 assert.deepEqual([found.goal,found.state,found.count,found.last,found.lines],['long one','working',1,'skills_list',[]]);
 assert.equal(typeof found.since,'number');
 await sendTurn({conversation,text:`${call('terminal',{command:'npm run watch',background:true})}\nREPLY started`});
 await ended(conversation);
 fake.settings.chat.refuseSubagentList=true;
 try {
  const {shelf}=await shelfOf(conversation);
  assert.deepEqual([shelf.processes.map(each=>each.command),shelf.goal,shelf.todos],[['npm run watch'],null,null]);
 } finally { fake.settings.chat.refuseSubagentList=false; release(found.id); }
});

// The Engine begins nothing on a Resume by itself: it answers the goal's next message, which the client sends, hidden.
test('Resume, on the shelf and by /goal resume, sends the message it answered, hidden, so the goal goes on',async()=>{
 for(const resume of [conversation=>actOnGoal({conversation,act:'resume'}),conversation=>runCommand({conversation,name:'/goal',arg:'resume'})]) {
  const {conversation}=await opened();
  await runCommand({conversation,name:'/goal',arg:'Write three posts'});
  await actOnGoal({conversation,act:'pause'});
  const before=fake.settings.chat.submitted.length;
  const answer=await resume(conversation);
  assert.ok(answer.state==='done'||answer.state==='output'&&answer.output.startsWith('▶ Goal resumed'),JSON.stringify(answer));
  await ended(conversation);
  const [sent,...more]=fake.settings.chat.submitted.slice(before);
  assert.equal(more.length,0);
  assert.match(sent.text,/^\[Continuing toward your standing goal\]/);
  assert.deepEqual([sent.params.display_kind,typeof sent.params.goal_resume],['hidden','string']);
 }
});

test('a Resume with a Turn running sends nothing: the Engine goes on with the goal once that Turn ends',async()=>{
 const {conversation,session}=await opened();
 await runCommand({conversation,name:'/goal',arg:'Write three posts'});
 await actOnGoal({conversation,act:'pause'});
 await sendTurn({conversation,text:'DELAY 1\nREPLY busy'});
 const before=fake.settings.chat.submitted.length;
 assert.equal((await actOnGoal({conversation,act:'resume'})).goal.state,'active');
 assert.equal(fake.settings.chat.submitted.length,before);
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
});

// #5553: a gate is a command line the Engine runs after each Turn of a goal. Nobody adds one, and one a goal holds from before
// is removed by the server before the goal's next Turn; the goal whose gate stays is paused.
const gate={command:'npm test',timeout_seconds:300,max_retries:3,attempts:0,last_exit_code:null};
const goalOn=session=>fake.settings.chat.goals.get(session);
const goalWords=()=>fake.settings.chat.ran.filter(each=>each.name==='goal').map(each=>[each.method,each.arg]);
/** A Conversation whose goal holds `gates`, opened again by a process that knows nothing of it. */
const gatedGoal=async(gates,more={})=>{
 const {conversation,session}=await opened(); await runCommand({conversation,name:'/goal',arg:'Write three posts'});
 Object.assign(goalOn(session),{gates,...more}); forgetTurns(); fake.settings.chat.ran.length=0;
 assert.equal((await openTurns(connection,{conversation,session,resumeOnly:true})).state,'open');
 return {conversation,session};
};
test('a goal read with a gate has it removed before the next Turn begins, and goes on; one without is left alone',async()=>{
 const held=await gatedGoal([gate,gate]);
 // The goal's gates as the Engine takes the message.
 const {reply}=fake.settings; let atStart; fake.settings.reply=input=>{ atStart??=goalOn(held.session).gates.length; return reply(input); };
 try { await sendTurn({conversation:held.conversation,text:'REPLY one post'}); await until(()=>atStart!==undefined,'the Turn to begin'); } finally { fake.settings.reply=reply; }
 assert.equal(atStart,0); assert.deepEqual(goalWords().at(0)?.[1],'gate clear'); assert.equal(goalWords().length,1);
 assert.deepEqual([goalOn(held.session).status,goalOn(held.session).title],['active','Write three posts']);
 await ended(held.conversation);
 // One the Engine tells of while the Conversation is open.
 goalOn(held.session).gates=[gate];
 await shelfOf(held.conversation); await until(()=>goalOn(held.session).gates.length===0,'the gate to go');
 assert.equal(goalOn(held.session).status,'active');
 const free=await gatedGoal([]); await sendTurn({conversation:free.conversation,text:'REPLY ok'}); await ended(free.conversation);
 assert.deepEqual(goalWords(),[]); assert.equal(goalOn(free.session).status,'active');
});
test('a goal whose gate cannot be removed is paused before the next Turn, and no Resume sets it going until the gate goes',async()=>{
 fake.settings.noGateClear=true;
 try {
  const {conversation,session}=await gatedGoal([gate]);
  await sendTurn({conversation,text:'REPLY ok'});
  assert.deepEqual([goalOn(session).status,goalOn(session).gates.length],['paused',1]);
  await ended(conversation);
  assert.equal((await shelfOf(conversation)).shelf.goal.state,'paused');
  // No Resume sets it going while the gate stays, and each asks it to go once more first.
  const before=goalWords().length;
  assert.equal((await actOnGoal({conversation,act:'resume'})).state,'unreachable');
  assert.equal((await runCommand({conversation,name:'/goal',arg:'Resume'})).state,'unreachable');
  assert.deepEqual([goalOn(session).status,goalWords().slice(before).map(each=>each[1])],['paused',['gate clear','gate clear']]);
  // Nothing goes round: it is asked of the Engine once, and left while it stays paused.
  const asked=goalWords().length; await new Promise(resolve=>setTimeout(resolve,100)); assert.equal(goalWords().length,asked);
  fake.settings.noGateClear=false;
  assert.equal((await actOnGoal({conversation,act:'resume'})).goal.state,'active'); assert.equal(goalOn(session).gates.length,0);
 } finally { fake.settings.noGateClear=false; }
});
test('a gate told of while another is being removed is removed too, inside the same wait',async()=>{
 let gates=['one']; let clears=0; let reads=0; const held=/** @type {any} */({});
 const control=()=>({goal:{status:'active',created_at:1,gates:[...gates]}});
 const ask={clear:async()=>{ clears++; gates=[]; },pause:async()=>{ throw new Error('nothing to pause'); },
  // The second gate comes after the first look read that the first is gone.
  read:async()=>{ const now=control(); if(++reads===1) { gates=['two']; void withoutGates(held,control(),ask); } return now; }};
 await withoutGates(held,control(),ask);
 assert.deepEqual([gates,clears,held.gating],[[],2,null]);
});
test('a goal that takes the place of the one whose gate is being removed has its own removed, and is not paused',async()=>{
 let goal={status:'active',created_at:1,gates:['one']}; const held=/** @type {any} */({}); const cleared=[];
 const ask={clear:async()=>{ cleared.push(goal.created_at); goal=cleared.length===1?{status:'active',created_at:2,gates:['two']}:{...goal,gates:[]}; },read:async()=>({goal}),pause:async()=>{ throw new Error('nothing to pause'); }};
 await withoutGates(held,{goal},ask);
 assert.deepEqual([cleared,goal.gates,held.gateKept],[[1,2],[],undefined]);
});
