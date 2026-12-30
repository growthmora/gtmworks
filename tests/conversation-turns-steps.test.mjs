import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chooseTurn, openTurns, sendTurn, thoughtTimes, turnEvents } from '../lib/engine/turns.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { add } from '../lib/engine/turns/events.mjs';
import { fake, connection, until, read, ended, liveOf, onTheFakeEngine, asking, guarded } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). What
// a Turn's Steps and thinking say: Hermes's own labels (#1329), what a Step opens to (#1475) and the model's reasoning
// as the Turn's thinking (#1487).

onTheFakeEngine();

test('the model\'s reasoning is the Turn\'s thinking, timed from the Turn\'s start to its last words of thought, and its time is kept with the Turn\'s end',async t=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 // The clock is the test's: the Turn begins and starts thinking at 1000, thinks on until 13000, then runs a Step and
 // writes its reply.
 t.mock.timers.enable({apis:['Date'],now:1000});
 await sendTurn({conversation,text:'THINK Totals by channel\nDELAY 1\nTHINK first.\nCALL skills_list {}\nREPLY Here it is.'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='thought'&&event.text.includes('channel')),'the thinking to stream');
 assert.equal(turnEvents(conversation,0).filter(event=>event.kind==='thought').at(-1).ms,0,'how long it has thought so far');
 t.mock.timers.setTime(13000);
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='step'),'the Step to start');
 t.mock.timers.setTime(20000);
 await ended(conversation);
 const thoughts=turnEvents(conversation,0).filter(event=>event.kind==='thought');
 assert.equal(thoughts.map(event=>event.text).join(''),'Totals by channel\nfirst.\n');
 assert.equal(thoughts.at(-1).ms,12000,'from the Turn\'s start to its last words of thought');
 assert.deepEqual(read(conversation).filter(line=>!line.startsWith('thought')),['turn','skills_list started','skills_list done','Here ','it ','is.','end done']);
 const end=turnEvents(conversation,0).find(event=>event.kind==='end');
 // Writing the reply after the thinking is no thinking: its time is the thinking's alone.
 assert.deepEqual(end.thoughts,[12000]);
 assert.deepEqual(thoughtTimes(conversation,{row:end.row}),[12000],'read back by the row of the message the Turn answered');
 assert.equal(thoughtTimes(conversation,{row:end.row+1000}),null);
 // The Engine keeps the reasoning in its session; gtmworks keeps none of it.
 assert.equal(fake.settings.sessions.get(session).messages.find(row=>row.role==='assistant').reasoning,'Totals by channel\nfirst.');
});

test('a Turn with no reasoning has no thinking, and no time is kept for it',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'REPLY plain'});
 await ended(conversation);
 const end=turnEvents(conversation,0).find(event=>event.kind==='end');
 assert.equal(turnEvents(conversation,0).some(event=>event.kind==='thought'),false);
 assert.equal('thoughts' in end,false);
 assert.equal(thoughtTimes(conversation,{row:end.row}),null);
});

test('thinking played back after the socket dropped keeps its words but no time, which this process cannot know',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nTHINK Thought while nobody listened.\nREPLY after the drop'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='turn'),'the Turn to begin');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 const thoughts=turnEvents(conversation,0).filter(event=>event.kind==='thought');
 assert.equal(thoughts.map(event=>event.text).join(''),'Thought while nobody listened.\n');
 assert.ok(thoughts.every(event=>!('ms' in event)));
 const end=turnEvents(conversation,0).find(event=>event.kind==='end');
 assert.equal('thoughts' in end,false);
 assert.equal(thoughtTimes(conversation,{row:end.row}),null);
});

// #1329: the socket's Step events carry Hermes's own labels (v0.23.0 tui_gateway/tool_progress.py, `labels`): a connected
// app's call is its label, a built-in tool called directly has none and keeps its name, and the bridge's tool_call is one
// Step for each call it carries, each with its own label and its own raw preview, as the session's read draws them.
test('a Step reads Hermes\'s label from the socket, a call with none keeps its name, and a bridge call is each call it carries, each ending as its own answer',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.tools.set('connectors__gmail__send_email',{run:args=>args.text==='Hello Karim'?{error:'no such address'}:{id:'m-1'}});
 const calls=[
  'CALL connectors__gmail__send_email {"context":"to mona@example.com","text":"Hello Mona"}',
  'CALL skills_list {}',
  'CALL tool_call {"calls":[{"name":"connectors__gmail__send_email","arguments":{"text":"Hello Karim"}},{"name":"connectors__gmail__send_email","arguments":{"text":"Hello Hoda"}}]}'];
 await sendTurn({conversation,text:`${calls.join('\n')}\nREPLY Sent.`});
 await ended(conversation);
 const steps=turnEvents(conversation,0).filter(event=>event.kind==='step').map(event=>event.step);
 assert.deepEqual(steps.filter(step=>step.state==='started').map(step=>[step.tool,step.label??null,step.preview]),[
  ['connectors__gmail__send_email','Gmail · send email','to mona@example.com'],
  ['skills_list',null,null],
  ['connectors__gmail__send_email','Gmail · send email','Hello Karim'],
  ['connectors__gmail__send_email','Gmail · send email','Hello Hoda']]);
 // Each call the bridge carried ends with it, by its own name and with its own answer, as the session's read draws it.
 const bridged=steps.filter(step=>step.state==='started').slice(2).map(step=>step.call);
 assert.deepEqual(steps.filter(step=>step.state!=='started'&&bridged.includes(step.call)).map(step=>[step.call,step.state]),[[bridged[0],'failed'],[bridged[1],'done']]);
 assert.equal(new Set(steps.map(step=>step.call)).size,4);
});

// #1329: a bridge call refused as a whole, with no answer of each call, fails every call it carried, as the merge base's
// one bridge Step did; one the bridge refuses runs none of them.
test('a bridge call refused as a whole fails each call it carried, and runs none of them',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 let ran=0;
 fake.settings.chat.tools.set('cronjob_manage',{run:()=>{ ran++; return {success:true}; }});
 fake.settings.chat.tools.set('kanban_create',{run:()=>{ ran++; return {ok:true}; }});
 await sendTurn({conversation,text:'CALL tool_call {"calls":[{"name":"cronjob_manage","arguments":{"name":"a"}},{"name":"kanban_create","arguments":{"title":"b"}}]}\nREPLY Tried.'});
 await ended(conversation);
 const steps=turnEvents(conversation,0).filter(event=>event.kind==='step').map(event=>event.step);
 assert.deepEqual(steps.filter(step=>step.state!=='started').map(step=>[step.tool,step.state]),[['cronjob_manage','failed'],['kanban_create','failed']]);
 assert.equal(ran,0);
 // A call that answers only success:false, with no error and no answer of each call, reads failed too.
 fake.settings.chat.tools.set('cronjob_manage',{run:()=>({success:false})});
 await sendTurn({conversation,text:'CALL tool_call {"calls":[{"name":"cronjob_manage","arguments":{"name":"a"}}]}\nREPLY Tried again.'});
 await ended(conversation,2);
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='step'&&event.step.state!=='started').at(-1).step.state,'failed');
});

test('a live file Step opens to its file by the name in the Agent\'s own folder, though the call ran on the whole path',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.tools.set('read_file',{run:()=>({content:'# Plan'})});
 await sendTurn({conversation,text:`CALL read_file {"path":"/work/${connection.profile}/plan.md"}\nREPLY Read.`});
 await ended(conversation);
 const paths=turnEvents(conversation,0).filter(event=>event.kind==='step').map(event=>event.step.detail.fields.find(field=>field.name==='path')?.text);
 assert.deepEqual(paths,['plan.md','plan.md']);
});

// #1640: a failed Step carries the first line of the Engine's error under its row, and a failed call with no error text
// carries none.
test('a failed Step carries the first line of the Engine\'s error, and a failed call with no error text carries none',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.tools.set('vision_analyze',{run:()=>({success:false,error:"sandbox returned non-image data for '/opt/data/work/plan.png'\nthe second line is not the row's"})});
 fake.settings.chat.tools.set('read_file',{run:()=>({success:false})});
 await sendTurn({conversation,text:'CALL vision_analyze {"prompt":"Read the plan"}\nCALL read_file {"path":"gone.md"}\nREPLY Tried.'});
 await ended(conversation);
 const steps=turnEvents(conversation,0).filter(event=>event.kind==='step'&&event.step.state==='failed').map(event=>event.step);
 assert.deepEqual(steps.map(step=>[step.tool,step.error??null]),[
  ['vision_analyze',"sandbox returned non-image data for '/opt/data/work/plan.png'"],
  ['read_file',null]]);
 assert.equal('error' in steps[1],false,'no empty line for a call with no error text');
});

// #1475: what a Step opens to, live: its arguments as it starts, then its answer and how long it took as it ends, and for a
// bridge call each call's own; a key it holds is left out of both.
test('a Step opens to its arguments as it starts and to its answer as it ends, a bridge call\'s each to its own',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.tools.set('terminal',{run:args=>({output:`ran ${args.command}\nAPI_KEY=abcd1234efgh`,exit_code:0})});
 fake.settings.chat.tools.set('connectors__gmail__send_email',{run:args=>args.text==='Hello Karim'?{error:'no such address'}:{id:'m-1'}});
 await sendTurn({conversation,text:'CALL terminal {"command":"ls /work","token":"t0ps3cr3t"}\nCALL tool_call {"calls":[{"name":"connectors__gmail__send_email","arguments":{"text":"Hello Karim"}},{"name":"connectors__gmail__send_email","arguments":{"text":"Hello Hoda"}}]}\nREPLY Done.'});
 await ended(conversation);
 const steps=turnEvents(conversation,0).filter(event=>event.kind==='step').map(event=>event.step);
 const [start,end]=steps.filter(step=>step.tool==='terminal');
 assert.deepEqual(start.detail.fields,[{name:'command',text:'ls /work'}]);
 assert.equal(start.detail.answer,null);
 assert.deepEqual(end.detail.fields,[{name:'command',text:'ls /work'},{name:'output',text:'ran ls /work'}]);
 assert.equal(typeof end.detail.seconds,'number');
 assert.ok(!JSON.stringify(steps).includes('t0ps3cr3t')&&!JSON.stringify(steps).includes('abcd1234efgh'),'a key is left out');
 const bridged=steps.filter(step=>step.tool==='connectors__gmail__send_email'&&step.state!=='started');
 assert.deepEqual(bridged.map(step=>[step.state,step.detail.error,JSON.parse(step.detail.args).text]),[['failed','no such address','Hello Karim'],['done',null,'Hello Hoda']]);
});

test('what a live Turn\'s Steps open to is held up to its budget; past it a Step opens once the reply is in',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.tools.set('read_file',{run:args=>({content:`${args.path}\n${'x'.repeat(63000)}`})});
 const calls=Array.from({length:40},(_,index)=>`CALL read_file {"path":"/work/f${index}.md"}`).join('\n');
 await sendTurn({conversation,text:`${calls}\nREPLY Done.`});
 await ended(conversation);
 const ends=turnEvents(conversation,0).filter(event=>event.kind==='step'&&event.step.state==='done').map(event=>event.step);
 assert.equal(ends.length,40);
 assert.ok(ends[0].detail,'the first Steps open live');
 assert.equal(ends.at(-1).detail,undefined,'the last are left to the session');
 const held=ends.reduce((sum,step)=>sum+(step.detail?.answer?.length??0)+(step.detail?.fields.reduce((one,field)=>one+field.text.length,0)??0),0);
 assert.ok(held<=2_000_000,`${held} letters held`);
});

// #1549: a Turn's start and each Step's start are kept with its events, so a page that opens late counts how long each
// has run from when it began, not from when the page opened.
test('a Turn played keeps when it began and when each Step started, and a reader joining mid-way is told how long each has run',async t=>{
 fake.settings.chat.tools.set('publish',guarded(`publish:${randomUUID()}`));
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 t.mock.timers.enable({apis:['Date'],now:1000});
 const sent=await sendTurn({conversation,text:'DELAY 1\nCALL publish {}\nREPLY Published.'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='turn'),'the Turn to begin');
 t.mock.timers.setTime(5000);
 fake.settings.chat.release(liveOf(session).live);
 const {ask}=await asking(conversation,'permission');
 assert.equal(turnEvents(conversation,0).find(event=>event.kind==='turn').at,1000,'the Turn began at 1000');
 assert.deepEqual(turnEvents(conversation,0).filter(event=>event.kind==='step').map(event=>[event.step.tool,event.step.state,event.step.at]),[['publish','started',5000]]);
 // A page opened 40 seconds into the Turn: its first view says the Turn has run 40 seconds and its Step 36.
 t.mock.timers.setTime(41000);
 const stop=new AbortController(); const views=[];
 for await(const line of turnLines(conversation,stop.signal)) { if('run' in line&&'steps' in line) views.push(line); if(line.now) break; }
 stop.abort();
 assert.equal(views[0].ran,40000,'the view a reader opens on');
 assert.deepEqual([views.at(-1).ran,views.at(-1).now.tool,views.at(-1).now.ran],[40000,'publish',36000]);
 assert.equal(await chooseTurn({conversation,turn:sent.turn,request:ask.id,choice:'once'}),'answered');
 await ended(conversation);
 // A Step's end carries no start: the page stops counting it.
 assert.ok(turnEvents(conversation,0).filter(event=>event.kind==='step'&&event.step.state!=='started').every(event=>!('at' in event.step)));
});

// #1549: a Turn of more Steps than the holder keeps loses its oldest Steps, never its start, so a reader joining late is
// still told how long it has run.
test('a long Turn whose oldest events are let go keeps its start while it is open',()=>{
 const chat={events:[],n:0,readers:new Set(),listeners:new Set(),askers:new Map(),turn:'t-long'};
 add(chat,{turn:'t-long',kind:'turn',at:1000});
 for(let i=0;i<2100;i++) add(chat,{turn:'t-long',kind:'step',step:{call:`c${i}`,tool:'terminal',preview:null,state:'started',at:2000+i}});
 assert.ok(chat.events.length<=2001,`${chat.events.length} kept`);
 assert.deepEqual([chat.events[0].kind,chat.events[0].at],['turn',1000]);
 assert.equal(chat.events[1].step.call,'c100','the oldest Steps are let go');
});

// #1549: a reader that opened before its Turn began is sent a view with the Turn's time as it begins, so a Turn of
// words alone counts its time too.
test('a reader that opens before its Turn begins is told how long it has run once it begins, with no Step',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const stop=new AbortController();
 await sendTurn({conversation,text:'DELAY 1\nREPLY words only'});
 const views=[];
 for await(const line of turnLines(conversation,stop.signal)) { if('run' in line&&'steps' in line) views.push(line); if(views.at(-1)?.ran!==undefined) break; }
 stop.abort();
 assert.equal(views.at(-1).steps.length+(views.at(-1).now?1:0),0,'no Step');
 assert.equal(typeof views.at(-1).began,'number','the start it names');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
});

// CodeRabbit (#2026): a Turn the Engine begins while a socket that came back asks what it missed is heard live on that
// socket, held until the missed events are in: it keeps when it was heard, though the playback names it too.
test('a Turn begun live while the missed events are asked for keeps its start',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY gone'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='turn'&&event.turn===first.turn),'the first Turn to open');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>!liveOf(session).running,'the first Turn to end');
 fake.settings.chat.beforeReplay=chat=>fake.settings.chat.begin(chat,'DELAY 1\nREPLY still here');
 await until(()=>turnEvents(conversation,0).filter(event=>event.kind==='turn').length===2,'the second Turn to begin');
 const second=turnEvents(conversation,0).filter(event=>event.kind==='turn')[1];
 assert.equal(typeof second.at,'number','the time it was heard');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
});

test('a Turn and Steps heard only in a playback after the socket dropped keep no start, which this process cannot know',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nCALL skills_list {}\nREPLY after the drop'});
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='turn'),'the Turn to begin');
 for(const ws of fake.settings.chat.sockets) ws.terminate();
 await until(()=>fake.settings.chat.sockets.size===0,'the socket to close');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 // The Turn began while this process listened, so its start is kept; its Step was heard in the playback only.
 assert.equal(typeof turnEvents(conversation,0).find(event=>event.kind==='turn').at,'number');
 const started=turnEvents(conversation,0).filter(event=>event.kind==='step'&&event.step.state==='started');
 assert.equal(started.length,1);
 assert.equal('at' in started[0].step,false);
});

// #2050: the lists date a Conversation's row by the last act this process heard in its Turn, so the unread dot needs no
// session read again. Only a live act counts: a playback with no time of its own, and the model a finished Turn was
// served by, are not new work.
test('the row is dated by the last act heard live, never by a playback with no time or the served model',()=>{
 const chat={n:0,events:[],listeners:new Set(),readers:new Set(),askers:new Map(),detailed:0};
 add(chat,{turn:'t1',kind:'turn',at:1});
 assert.ok(chat.lastAt>0,'a Turn heard live dates the row');
 const live=chat.lastAt;
 add(chat,{turn:'t1',kind:'served',served:{provider:'custom',model:'m'}});
 assert.equal(chat.lastAt,live,'the model a finished Turn was served by is not activity');
 chat.replaying=true;
 add(chat,{turn:'t1',kind:'delta',text:'heard in the playback only'});
 assert.equal(chat.lastAt,live,'a playback with no time of its own is not activity');
 chat.heardAt=live-5000;
 add(chat,{turn:'t1',kind:'delta',text:'heard live while the missed events were asked for'});
 assert.equal(chat.lastAt,live,'a live event heard while catching up never moves the row back');
 chat.heardAt=live+5000;
 add(chat,{turn:'t1',kind:'delta',text:'heard live later'});
 assert.equal(chat.lastAt,live+5000,'a live event heard while catching up dates the row by when it was heard');
});
