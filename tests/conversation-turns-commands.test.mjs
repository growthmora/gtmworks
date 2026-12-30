import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { turnLines } from '../lib/conversation-live.mjs';
import { backgroundOf, commandsMoved, completeCommand, followTurns, openTurn, openTurns, readAgents, readCommands, runCommand, runSide, sendTurn, stoppableTurn, stopTurn, turnEvents } from '../lib/engine/turns.mjs';
import { chatOf } from '../lib/engine/turns/chats.mjs';
import { fake, connection, PROFILE, until, read, ended, liveOf, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). "/"
// (#1490) and Hermes's own side tasks and read-outs (#1502): the commands catalogue, a command run, /btw, /bg and
// /agents.

onTheFakeEngine();

// "/" (#1490): the Conversation's commands and Skills in gtmworks's words, and one run, as the probe ran them (section 5).
test('the commands and Skills of a Conversation are read from its session, a Skill added at once, before and after its session opens',async()=>{
 fake.settings.skills.set(PROFILE,new Map([['launch-report','---\nname: launch-report\ndescription: Write the launch report\n---\n\nWrite it.\n']]));
 const conversation=randomUUID();
 // A Conversation not sent to yet is read on its Agent's profile.
 const before=await readCommands(connection,{conversation});
 assert.equal(before.state,'read');
 assert.equal(before.catalogue.commands.length,86);
 assert.deepEqual(before.catalogue.commands.find(command=>command.name==='/steer'),{name:'/steer',category:'Session',description:before.catalogue.commands.find(command=>command.name==='/steer').description});
 assert.equal(before.catalogue.aliases['/reset'],'/new');
 assert.deepEqual(before.catalogue.skills,[{name:'/launch-report',description:'Write the launch report',usage:0}]);
 assert.deepEqual(before.catalogue.quick,[]);
 // The profile's own quick commands are kept apart from the built-ins, by name, to be refused (lib/engine-commands.mjs).
 fake.settings.chat.quick.set('Report','Run the weekly report');
 const quick=await readCommands(connection,{conversation}).finally(()=>fake.settings.chat.quick.clear());
 assert.deepEqual(quick.catalogue.quick,['/report']);
 assert.equal(quick.catalogue.commands.length,86);
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.skills.get(PROFILE).set('brand-voice-check','---\nname: brand-voice-check\ndescription: Check copy\n---\n');
 const after=await readCommands(connection,{conversation});
 assert.deepEqual(after.catalogue.skills.map(skill=>skill.name),['/launch-report','/brand-voice-check']);
});

// #5068: the Engine may answer the catalogue it had before a Skill was added and rebuild it behind that answer (line 5.4). A
// list still open waits for the Engine's word that it changed, and is read again then.
test('a list opened on the catalogue from before a Skill was added is told once the Engine has the new one, and once only',async()=>{
 fake.settings.skills.set(PROFILE,new Map([['launch-report','---\nname: launch-report\n---\n']]));
 const conversation=randomUUID(); const page=new AbortController();
 fake.settings.skills.get(PROFILE).set('brand-voice-check','---\nname: brand-voice-check\n---\n');
 fake.settings.chat.oldCatalog=['launch-report'];
 const opened=await readCommands(connection,{conversation});
 assert.deepEqual(opened.catalogue.skills.map(skill=>skill.name),['/launch-report']);
 assert.equal(await commandsMoved(connection,{since:opened.version,signal:page.signal,wait:5000}),true);
 const again=await readCommands(connection,{conversation});
 assert.deepEqual(again.catalogue.skills.map(skill=>skill.name),['/launch-report','/brand-voice-check']);
 // Asked late, a change already told is answered at once; the new list has none to tell.
 assert.equal(await commandsMoved(connection,{since:opened.version,signal:page.signal,wait:5000}),true);
 assert.equal(await commandsMoved(connection,{since:again.version,signal:page.signal,wait:50}),false);
 // A closed list ends its wait at once.
 const waiting=commandsMoved(connection,{since:again.version,signal:page.signal,wait:60000}); page.abort();
 assert.equal(await waiting,false);
});

test('a list open while the Engine\'s socket drops is read again, as a change may have gone unheard',async()=>{
 const {version}=await readCommands(connection,{conversation:null});
 const waiting=commandsMoved(connection,{since:version,signal:new AbortController().signal,wait:5000});
 await until(()=>fake.settings.chat.sockets.size,'the socket');
 for(const socket of fake.settings.chat.sockets) socket.terminate();
 assert.equal(await waiting,true);
});

test('a Skill run gives the message its Turn sends, a built-in its words, and the Engine\'s refusal its own words',async()=>{
 fake.settings.skills.set(PROFILE,new Map([['launch-report','---\nname: launch-report\n---\n\nWrite it.\n']]));
 const conversation=randomUUID();
 assert.deepEqual(await runCommand({conversation,name:'/whoami',arg:''}),{state:'notOpen'});
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const skill=await runCommand({conversation,name:'/launch-report',arg:'for week 2',dispatch:true});
 assert.equal(skill.state,'send');
 assert.equal(skill.display,'/launch-report for week 2');
 assert.ok(skill.message.includes('Write it.')&&skill.message.includes('for week 2'));
 const sent=await sendTurn({conversation,text:skill.message});
 assert.equal(sent.state,'started');
 await ended(conversation);
 fake.settings.chat.outputs.set('history','Your conversation so far');
 assert.deepEqual(await runCommand({conversation,name:'/history',arg:''}),{state:'output',output:'Your conversation so far'});
 assert.equal((await runCommand({conversation,name:'/plan',arg:'a launch week'})).state,'send');
 assert.deepEqual(await runCommand({conversation,name:'/queue',arg:'',dispatch:true}),{state:'refused',message:'usage: /queue <prompt>',code:4004});
 // A command whose answer is lost on the socket may have run: it is `unknown`, never `unreachable`, so it is not run again.
 fake.settings.chat.dropOnCommand=true;
 const ranBefore=fake.settings.chat.ran.length;
 assert.deepEqual(await runCommand({conversation,name:'/title',arg:'Launch week'}),{state:'unknown'});
 assert.equal(fake.settings.chat.ran.length,ranBefore+1);
});

// #1509: what can follow a typed command, as the Engine completes it (docs/engine-probes/conversation-socket.md
// section 20), on the profile before the Conversation's session opens and on its session after.
test('the words after a command complete as the Engine completes them, before and after the session opens',async()=>{
 const conversation=randomUUID();
 const before=await completeCommand(connection,{conversation,text:'/personality '});
 assert.equal(before.state,'read');
 assert.equal(before.from,13);
 assert.deepEqual(before.items.slice(0,2),[{text:'none',description:'clear personality overlay'},{text:'helpful',description:'You are a helpful, friendly AI assistant…'}]);
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const narrowed=await completeCommand(connection,{conversation,text:'/skills ap'});
 assert.deepEqual(narrowed,{state:'read',items:[{text:'approve',description:''},{text:'approval',description:''}],from:8});
 assert.deepEqual(await completeCommand(connection,{conversation,text:'/goal '}),{state:'read',items:[],from:6});
});

// #1509: /undo as the Engine runs it (21.10, 21.18, 21.26 to 21.30): refused while a Turn runs, with its code; else the
// session's last turns taken back, the message put back in the box, and the Engine's notice of what it took.
test('/undo takes back the last turns, puts the message back, and is refused with its code while a Turn runs',async()=>{
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 assert.deepEqual(await runCommand({conversation,name:'/undo',arg:''}),{state:'refused',message:'no user messages to undo',code:4018});
 await sendTurn({conversation,text:'REPLY first answer'});
 await ended(conversation);
 await sendTurn({conversation,text:'DELAY 4\nREPLY second answer'});
 const live=await until(()=>liveOf(opened.session),'the live session');
 await until(()=>fake.settings.chat.held.has(live.live),'the Turn to be held');
 const busy=await runCommand({conversation,name:'/undo',arg:''});
 assert.equal(busy.state,'refused');
 assert.equal(busy.code,4009);
 fake.settings.chat.release(live.live);
 await ended(conversation,2);
 assert.deepEqual(await runCommand({conversation,name:'/undo',arg:''}),{state:'prefill',text:'DELAY 4\nREPLY second answer',notice:'↶ Undid 1 turn (2 message(s)). Edit and resubmit, or send a new message.'});
 assert.deepEqual(await runCommand({conversation,name:'/undo',arg:'9'}),{state:'prefill',text:'REPLY first answer',notice:'↶ Undid 1 turn (2 message(s)). Edit and resubmit, or send a new message.'});
});

// #5574: the Engine spends /moa's model on the next Turn to end, so it is never asked for one while another runs or waits.
test('/moa is refused as busy while a Turn runs or waits to begin, with nothing asked of the Engine, and runs once none does',async()=>{
 const conversation=randomUUID(); const busy={state:'refused',message:'session busy',code:4009};
 fake.settings.skills.set(PROFILE,new Map([['launch-report','---\nname: launch-report\n---\n\nWrite it.\n']]));
 const {session}=await openTurns(connection,{conversation,session:null});
 let begin=()=>{}; fake.settings.chat.startLater=()=>new Promise(resolve=>{ begin=resolve; });
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY first'}); const ran=fake.settings.chat.ran.length;
 assert.equal(chatOf(conversation).turn,null,'sent, not begun yet');
 assert.deepEqual(await runCommand({conversation,name:'/moa',arg:'which headline is better'}),busy);
 begin(); await until(()=>chatOf(conversation).turn===first.turn,'the Turn to begin');
 assert.deepEqual(await runCommand({conversation,name:'/moa',arg:'which headline is better'}),busy);
 assert.equal(fake.settings.chat.ran.length,ran,'the Engine was asked nothing');
 // What asks for no model goes on while the Turn runs.
 for(const run of [{name:'/plan',arg:'a launch week'},{name:'/queue',arg:'and the next'},{name:'/launch-report',arg:'',dispatch:true,skill:true}]) assert.equal((await runCommand({conversation,...run})).state,'send',run.name);
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 const asked=await runCommand({conversation,name:'/moa',arg:'REPLY the second'});
 assert.deepEqual([asked.state,asked.message],['send','REPLY the second']); assert.match(asked.notice,/^MoA one-shot queued/);
 assert.equal((await sendTurn({conversation,text:asked.message})).state,'started');
 await ended(conversation,2);
});

// #5574, CodeRabbit on #5584: the Turn the Engine runs on is known only once the missed events are in.
test('/moa is refused as busy while the events missed over the Engine\'s restart are asked for, a failed ask leaves it no longer refused',async()=>{
 const conversation=randomUUID(); const asks=[];
 const {session}=await openTurns(connection,{conversation,session:null});
 const first=await sendTurn({conversation,text:'DELAY 1\nREPLY picked up'});
 await until(()=>chatOf(conversation).turn===first.turn&&liveOf(session)?.running,'the Turn to run');
 const ran=fake.settings.chat.ran.length;
 fake.settings.chat.beforeReplay=()=>{ asks.push({turn:chatOf(conversation).turn,answer:runCommand({conversation,name:'/moa',arg:'which headline is better'})}); };
 fake.settings.chat.failReplay=1;
 fake.settings.chat.restart();
 await until(()=>asks.length&&fake.settings.chat.failReplay===0&&liveOf(session)?.running,'the Engine to run it again past a failed ask');
 assert.equal(asks[0].turn,null,'the cut Turn is over, the one run again not known yet');
 assert.deepEqual(await asks[0].answer,{state:'refused',message:'session busy',code:4009});
 assert.equal(fake.settings.chat.ran.length,ran,'the Engine was asked nothing');
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 assert.equal((await runCommand({conversation,name:'/moa',arg:'REPLY the second'})).state,'send');
 const next=await sendTurn({conversation,text:'REPLY the second'});
 // By its own name: the log no longer holds the cut Turn's end once this one begins.
 await until(()=>turnEvents(conversation,0).some(event=>event.kind==='end'&&event.turn===next.turn),'its Turn to end');
});

// #1502: Hermes's own side tasks and read-outs, as Hermes Desktop runs them (docs/engine-probes/conversation-socket.md
// lines 17.x).
test('a /btw is answered beside a running Turn, which it neither stops nor adds to, and a /bg runs in a session of its own',async()=>{
 const conversation=randomUUID();
 assert.deepEqual(await runSide({conversation,kind:'btw',text:'What did you reply first?'}),{state:'notOpen'});
 const opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const sent=await sendTurn({conversation,text:'DELAY 8\nREPLY the main reply'});
 assert.equal(sent.state,'started');
 const live=await until(()=>liveOf(opened.session),'the live session');
 await until(()=>fake.settings.chat.held.has(live.live),'the Turn to be held');
 // Asked while the Turn runs: its answer comes back, and the Turn goes on to its own reply.
 assert.deepEqual(await runSide({conversation,kind:'btw',text:'What did you reply first?'}),{state:'answered',text:'fake reply'});
 assert.ok(openTurn(conversation),'the Turn still runs');
 fake.settings.chat.release(live.live);
 await ended(conversation);
 assert.deepEqual(read(conversation).slice(-2),['reply','end done'],'the Turn ended with its own reply');
 assert.deepEqual(fake.settings.sessions.get(opened.session).messages.filter(row=>row.role!=='session_meta').map(row=>`${row.role} ${row.content}`),
  ['user DELAY 8\nREPLY the main reply','assistant the main reply'],'the side question added no row');
 // An answer that does not come within the wait is not shown: none will be; one with no words is the Engine's refusal.
 fake.settings.chat.holdBtw=true;
 assert.deepEqual(await runSide({conversation,kind:'btw',text:'And later?',wait:10}),{state:'asking'});
 fake.settings.chat.holdBtw=false; fake.settings.chat.release('btw');
 assert.deepEqual(await runSide({conversation,kind:'btw',text:''}),{state:'refused',message:'text required'});
 // /bg: a stored session of its own in the same profile, which a Conversation opens and goes on in as any other.
 const background=await runSide({conversation,kind:'background',text:'REPLY done in the background'});
 assert.equal(background.state,'background');
 assert.match(background.session,/^bg_[0-9a-f]{6}$/);
 const own=fake.settings.sessions.get(background.session);
 assert.equal(own.profile,PROFILE);
 await until(()=>own.messages.length===2,'the background reply');
 assert.deepEqual(own.messages.map(row=>`${row.role} ${row.content}`),['user REPLY done in the background','assistant done in the background']);
 const other=randomUUID();
 const reopened=await openTurns(connection,{conversation:other,session:background.session});
 assert.deepEqual(reopened,{state:'open',session:background.session,made:false});
 await sendTurn({conversation:other,text:'REPLY the background session goes on'});
 await ended(other);
 assert.equal(read(other).slice(1,-1).join(''),'the background session goes on');
});

test('a /bg\'s own Conversation has its Turn open until the Engine says the task is done, whatever is run or sent there meanwhile, and nothing here stops it',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.holdBackground=true;
 try {
  const made=randomUUID();
  const background=await runSide({conversation,kind:'background',text:'REPLY written while away',follow:made});
  assert.equal(background.state,'background');
  // Its page follows it as any Turn: open, the Agent working, until the task's end, then it reads the session.
  assert.equal(openTurn(made),background.session);
  assert.deepEqual(turnEvents(made,0).map(event=>`${event.kind} ${event.turn}`),[`turn ${background.session}`]);
  assert.equal(openTurn(conversation),null,'the asking Conversation has no Turn of it');
  const follow=new AbortController(); const heard=[];
  const reading=(async()=>{ for await(const event of followTurns(made,0,follow.signal)) { heard.push(`${event.kind}${event.kind==='end'?` ${event.outcome}`:''}`); if(event.kind==='end') follow.abort(); } })();
  assert.ok(fake.settings.chat.release('bg'));
  await reading;
  assert.deepEqual(heard,['turn','end done']);
  assert.equal(openTurn(made),null);
  assert.deepEqual(fake.settings.sessions.get(background.session).messages.map(row=>row.content),['REPLY written while away','written while away']);
  // Opened meanwhile, to run a command or to send in, it is still followed: the task is no Turn of the session's own, and
 // its end, when it comes, ends it. Nothing stops it from here: the Engine has no stop for a side task on its socket.
 const second=randomUUID();
 const again=await runSide({conversation,kind:'background',text:'REPLY still writing',follow:second});
 assert.equal(openTurn(second),again.session);
 assert.equal(backgroundOf(second),again.session);
 assert.deepEqual(await openTurns(connection,{conversation:second,session:again.session}),{state:'open',session:again.session,made:false});
 assert.equal(openTurn(second),again.session,'still followed once opened');
 assert.equal(await stopTurn({conversation:second,turn:again.session}),'notRunning');
 // Archiving asks about and stops the Turn a stop reaches, which the task is not.
 assert.equal(stoppableTurn(second),null);
 assert.equal(openTurn(second),again.session,'not stopped');
 fake.settings.chat.holdBackground=false;
 const sent=await sendTurn({conversation:second,text:'REPLY my own turn'});
 assert.equal(sent.state,'started');
 await ended(second);
 assert.equal(backgroundOf(second),again.session,'the person\'s own Turn leaves the task followed');
 assert.ok(fake.settings.chat.release('bg'));
 await until(()=>!backgroundOf(second),'the task\'s end');
 assert.equal(openTurn(second),null);
 assert.deepEqual(turnEvents(second,0).filter(event=>event.turn===again.session).map(event=>`${event.kind}${event.kind==='end'?` ${event.outcome}`:''}`),['turn','end done']);
 } finally { fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

// #1757: the asking socket closes while its /bg task runs. The task's end comes on the session that asked it, and a new
// socket resumes that session (docs/engine-probes/conversation-socket.md, 17.35 to 17.39): the Turn stays open through
// the drop, ends with the event once the task is done, and its reply is in the stored session then.
test('a /bg\'s Turn is not ended by the asking socket\'s drop: it is followed through the resume, and its reply shows once stored',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.holdBackground=true;
 try {
  const made=randomUUID();
  const background=await runSide({conversation,kind:'background',text:'probe 00000001\nDELAY 8\nREPLY written while away',follow:made});
  const task=background.session;
  assert.equal(openTurn(made),task);
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  await until(()=>fake.settings.chat.sockets.size===0,'the asking socket to close');
  // The socket is gone, the task is not done, and its page is not told that it is.
  assert.equal(openTurn(made),task);
  assert.deepEqual(turnEvents(made,0).filter(event=>event.kind==='end'),[]);
  // The holder opens the socket again and resumes the session that asked; the task's end arrives there.
  await until(()=>fake.settings.chat.sockets.size>0,'the socket opened again');
  fake.settings.chat.release('bg');
  await ended(made);
  assert.deepEqual(turnEvents(made,0).map(event=>`${event.kind}${event.kind==='end'?` ${event.outcome}`:''}`),['turn','end done']);
  assert.deepEqual(fake.settings.sessions.get(task).messages.map(row=>row.content),['probe 00000001\nDELAY 8\nREPLY written while away','written while away']);
 } finally { fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

// #1757: the session that asked the task can no longer be resumed, so no event of its end can come: its Turn ends not
// known, and the page reads that rather than "done"; the task's reply is still read once the Engine has stored it.
test('a /bg whose asking session can no longer be resumed ends not known, and its reply shows once stored',async()=>{
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.holdBackground=true;
 try {
  const made=randomUUID();
  const background=await runSide({conversation,kind:'background',text:'probe 00000002\nREPLY written while away',follow:made});
  const task=background.session;
  const lines=[];
  const reading=(async()=>{ const stop=new AbortController(); for await(const line of turnLines(made,stop.signal,[])) { lines.push(line); if('end' in line) break; } stop.abort(); })();
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  await until(()=>fake.settings.chat.sockets.size===0,'the asking socket to close');
  fake.settings.sessions.delete(opened.session);
  await until(()=>turnEvents(made,0).some(event=>event.kind==='end'),'the task Turn to end');
  await reading;
  assert.deepEqual(turnEvents(made,0).filter(event=>event.kind==='end').map(event=>[event.outcome,event.cause]),[['unknown','unfollowed']]);
  assert.deepEqual(lines.at(-1),{end:'ended',run:task,outcome:'unknown',unfollowed:true});
  fake.settings.chat.release('bg');
  await until(()=>fake.settings.sessions.get(task)?.messages.some(row=>row.role==='assistant'),'the task reply stored');
  assert.deepEqual(fake.settings.sessions.get(task).messages.map(row=>row.content),['probe 00000002\nREPLY written while away','written while away']);
 } finally { fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

// #1757, CodeRabbit on the PR: the Engine's replay ring no longer holds the task's end, so nothing here can hear it.
test('a /bg whose replay is truncated ends not known, and its reply is read once stored',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.holdBackground=true;
 try {
  const made=randomUUID();
  const background=await runSide({conversation,kind:'background',text:'probe 00000003\nREPLY written while away',follow:made});
  const task=background.session;
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  await until(()=>fake.settings.chat.sockets.size===0,'the asking socket to close');
  fake.settings.chat.truncatedReplay=true;
  fake.settings.chat.release('bg');
  await until(()=>fake.settings.sessions.get(task)?.messages.some(row=>row.role==='assistant'),'the task reply stored');
  await until(()=>turnEvents(made,0).some(event=>event.kind==='end'),'the task Turn to end');
  assert.deepEqual(turnEvents(made,0).filter(event=>event.kind==='end').map(event=>[event.outcome,event.cause]),[['unknown','unfollowed']]);
  assert.deepEqual(fake.settings.sessions.get(task).messages.map(row=>row.content),['probe 00000003\nREPLY written while away','written while away']);
 } finally { fake.settings.chat.truncatedReplay=false; fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

// #1757, CodeRabbit on the PR: a replay that fails for the task's session alone ends that task not known, and leaves the
// socket for the Conversations beside it.
test('a /bg whose replay fails ends not known without closing the socket for other Conversations',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 fake.settings.chat.holdBackground=true;
 try {
  const made=randomUUID();
  await runSide({conversation,kind:'background',text:'probe 00000004\nREPLY written while away',follow:made});
  for(const ws of fake.settings.chat.sockets) ws.terminate();
  await until(()=>fake.settings.chat.sockets.size===0,'the asking socket to close');
  fake.settings.chat.failReplay=1;
  fake.settings.chat.release('bg');
  await until(()=>turnEvents(made,0).some(event=>event.kind==='end'),'the task Turn to end');
  assert.deepEqual(turnEvents(made,0).filter(event=>event.kind==='end').map(event=>[event.outcome,event.cause]),[['unknown','unfollowed']]);
  await until(()=>fake.settings.chat.sockets.size>0,'the socket opened again');
  assert.equal(fake.settings.chat.sockets.size,1,'the socket stays open for the other Conversations');
 } finally { fake.settings.chat.failReplay=0; fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

test('a /bg\'s end that comes before its task is named still ends its Turn, and a Turn its person sends meanwhile is read before the task again',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 // The Engine's end of the task read before its answer naming it.
 fake.settings.chat.backgroundFirst=true;
 const early=randomUUID();
 try {
  const ran=await runSide({conversation,kind:'background',text:'REPLY quick',follow:early});
  assert.equal(ran.state,'background');
  assert.equal(openTurn(early),null,'not left working');
  assert.deepEqual(turnEvents(early,0).map(event=>`${event.kind}${event.kind==='end'?` ${event.outcome}`:''}`),['turn','end done']);
 } finally { fake.settings.chat.backgroundFirst=false; }
 // Read while the task runs: the task's view, marked as one nothing here stops. A message its person sends there is read
 // in the same read, to its end; the next read is the task's again, to its end.
 fake.settings.chat.holdBackground=true;
 try {
  const made=randomUUID();
  const task=(await runSide({conversation,kind:'background',text:'REPLY the task\'s reply',follow:made})).session;
  await openTurns(connection,{conversation:made,session:task});
  const read=async(stop)=>{ const lines=[]; const done=new AbortController(); for await(const line of turnLines(made,done.signal,[])) { lines.push(line); if(stop?.(line,lines)) break; if('end' in line) break; } done.abort(); return lines; };
  const first=read((line,lines)=>{ if(lines.length===1) void sendTurn({conversation:made,text:'REPLY mine'}); return false; });
  const lines=await first;
  // Each view says how long the task has run (#1549).
  const untimed=({ran,began,...line})=>{ assert.equal(typeof ran,'number'); assert.equal(typeof began,'number'); return line; };
  assert.deepEqual(untimed(lines[0]),{run:task,steps:[],now:null,background:true});
  const mine=lines.find(line=>line.run&&line.run!==task&&!('end' in line));
  assert.ok(mine,'the person\'s Turn is followed');
  assert.equal(mine.background,undefined,'its Stop is offered');
  assert.equal(lines.filter(line=>'delta' in line).map(line=>line.delta).join(''),'mine');
  // A Turn that ended before its send was answered names the person's row once the answer comes (#1511).
  const {row,...ending}=lines.at(-1);
  assert.deepEqual(ending,{end:'ended',run:mine.run});
  assert.ok(row===undefined||Number.isSafeInteger(row),'a row, when named, is the Engine\'s');
  const next=read();
  assert.ok(fake.settings.chat.release('bg'));
  const [view,end]=await next;
  assert.deepEqual([untimed(view),end],[{run:task,steps:[],now:null,background:true},{end:'ended',run:task}]);
 } finally { fake.settings.chat.holdBackground=false; fake.settings.chat.release('bg'); }
});

test('/agents reads the sub-agents and the running background processes beside the session, and a slash worker\'s progress line is not shown',async()=>{
 const conversation=randomUUID();
 assert.deepEqual(await readAgents({conversation}),{state:'notOpen'});
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 assert.deepEqual(await readAgents({conversation}),{state:'agents',agents:[],processes:[]});
 fake.settings.chat.listedSubagents=[{subagent_id:'sa-1',goal:'Draft the launch posts',status:'running',tool_count:3,depth:1},{subagent_id:'sa-2',status:'completed',depth:2}];
 fake.settings.chat.processes=[{session_id:'p-1',command:'npm run build',status:'running'},{session_id:'p-2',command:'ls',status:'exited'}];
 try {
  assert.deepEqual(await readAgents({conversation}),{state:'agents',
   agents:[{goal:'Draft the launch posts',status:'running',tools:3,depth:1},{goal:'sa-2',status:'completed',tools:0,depth:2}],processes:[{command:'npm run build'}]});
 } finally { fake.settings.chat.listedSubagents=[]; fake.settings.chat.processes=[]; }
 assert.deepEqual(await runCommand({conversation,name:'/skills',arg:'pending'}),{state:'output',output:'No pending skills writes.'});
 assert.deepEqual(await runCommand({conversation,name:'/memory',arg:'pending'}),{state:'output',output:'No pending memory writes.'});
});
