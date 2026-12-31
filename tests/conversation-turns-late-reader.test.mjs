import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTurn, openTurns, sendTurn, steerTurn, turnEvents } from '../lib/engine/turns.mjs';
import { turnLines } from '../lib/conversation-live.mjs';
import { foldedLines, viewFolder, withThought } from '../lib/live-steps.mjs';
import { workRows } from '../lib/conversation-work.mjs';
import { fake, connection, until, liveOf, ended, asking, onTheFakeEngine } from './conversation-turns-helpers.mjs';

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs).
// A reader who opens a Conversation in the middle of a Turn (#5220): it is told where the Turn stands, not the Turn again.

onTheFakeEngine();

/** Follows a Conversation as a page does, keeping every line until it is stopped. */
function reader(conversation) {
 const stop=new AbortController(); const lines=[];
 const done=(async()=>{ for await(const line of turnLines(conversation,stop.signal,[],{sends:true})) lines.push(line); })();
 return {lines,stop:()=>{ stop.abort(); return done; }};
}
/** What a page holds once it read the lines, by the page's own rules (app/conversation/engine-run.ts). Times are left out. */
function stands(lines) {
 const page={sends:[],view:null,details:{},reply:'',thoughts:[],thinking:false,wait:'',steers:{},cards:{},settled:{},end:null};
 const fold=viewFolder();
 for(const rawLine of lines) {
  const line=fold(rawLine); if(!line) continue;
  if('sent' in line) { const {ago:_ago,...sent}=line.sent; page.sends=[...page.sends.filter(each=>each.turn!==sent.turn),sent]; }
  else if('detail' in line) { const {call,...detail}=line.detail; page.details[call]=detail; }
  else if('thought' in line) { page.thoughts=withThought(page.thoughts,line); page.thinking=!line.over; page.wait=''; }
  else if('delta' in line) { page.reply+=line.delta; page.thinking=false; page.wait=''; }
  else if('wait' in line) page.wait=line.wait;
  else if('steer' in line) page.steers[line.steer.id]=line.steer;
  else if('asking' in line) page.cards[line.asking.id]=line.asking;
  else if('settled' in line) page.settled[line.settled.id]=line.settled;
  else if('steps' in line) { const {ran:_ran,idle:_idle,now,...view}=line; page.view={...view,now:now?{...now,ran:undefined}:now}; page.wait=''; if(line.steps.length||now) page.thinking=false; }
  else if('end' in line) page.end=line;
 }
 return JSON.parse(JSON.stringify(page));
}

test('a reader who joins after 122 finished calls is told one view that names them all, and stands where a reader from the start does',async()=>{
 fake.settings.chat.tools.set('read_file',{run:args=>({content:`the words of ${args.path}`})});
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const calls=Array.from({length:121},(_,n)=>`CALL read_file {"path":"/work/${n}.md"}`).join('\n');
 const question='{"question":"Which plan?","choices":["Starter","Team"]}';
 const sent=await sendTurn({conversation,text:`THINK First the files.\nDELAY 1\nCALL read_file {"path":"/work/first.md"}\nREPLY never seen`});
 await until(()=>openTurn(conversation)===sent.turn,'the Turn to open');
 const first=reader(conversation);
 await steerTurn({conversation,turn:sent.turn,text:`Read these too.\n${calls}\nCALL clarify ${question}\nREPLY noted`});
 fake.settings.chat.release(liveOf(session).live);
 await asking(conversation,'question');
 // The message's uid is asked for beside the Turn: both are compared once it is known.
 await until(()=>first.lines.some(line=>line.asking)&&first.lines.some(line=>line.sent?.uid),'the first reader to be asked');
 const late=reader(conversation);
 await until(()=>late.lines.some(line=>line.asking),'the late reader to be asked');
 const [from,joined]=[stands(first.lines),stands(late.lines)];
 assert.ok(first.lines.filter(line=>line.change).length>200,'the first reader was told each call as it came');
 const views=late.lines.filter(line=>line.steps);
 assert.equal(views.length,1,'one view');
 assert.equal(views[0].steps.length,122); assert.equal(new Set(views[0].steps.map(step=>step.call)).size,122);
 assert.equal(views[0].now.tool,'clarify','and the call still running');
 assert.equal(late.lines.filter(line=>line.thought).length,1); assert.ok(late.lines.filter(line=>line.delta).length<=1);
 assert.deepEqual(Object.values(joined.steers).map(steer=>[steer.state,steer.after]),[['landed',1]]);
 assert.equal(Object.keys(joined.cards).length,1);
 assert.deepEqual(joined,from);
 // What comes next is told as it comes, to both.
 const ask=turnEvents(conversation,0).findLast(event=>event.kind==='asking').ask;
 assert.equal(ask.id,Object.keys(joined.cards)[0]);
 await Promise.all([first.stop(),late.stop()]);
});

test('the words so far come as one line, each new one as it comes, and a thought the Turn went past says so',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendTurn({conversation,text:'THINK Weigh it.\nPARTIAL The plan is \nHOLD\nREPLY ready to read.'});
 await until(()=>turnEvents(conversation,0).filter(event=>event.kind==='delta').map(event=>event.text).join('')==='The plan is ','the first words');
 const late=reader(conversation);
 await until(()=>late.lines.some(line=>line.delta),'the late reader to be told');
 assert.deepEqual(late.lines.filter(line=>line.delta).map(line=>line.delta),['The plan is ']);
 assert.equal(late.lines.find(line=>line.thought).over,true);
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 await until(()=>late.lines.some(line=>line.end),'the end');
 const page=stands(late.lines);
 assert.equal(page.reply,'The plan is ready to read.'); assert.equal(page.end.run,sent.turn);
 await late.stop();
});

// #5523: the order in which the Agent thought and made its calls.
test('a reader who joins in the middle is told the thinking and the calls in the order they happened, as one who followed from the start',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'THINK Look first.\nDELAY 1\nCALL skills_list {}\nCALL skills_list {}\nTHINK Now the totals.\nCALL skills_list {}\nTHINK Enough.\nHOLD\nREPLY done'});
 const first=reader(conversation);
 await until(()=>first.lines.some(line=>line.thought),'the first thinking');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>first.lines.some(line=>line.thought?.includes('Enough')),'the last thinking');
 const late=reader(conversation);
 await until(()=>late.lines.some(line=>line.thought?.includes('Enough')),'the late reader to be told');
 const order=lines=>{ const page=stands(lines); return workRows(page.view.steps,page.thoughts).map(row=>row.thought?row.thought.text.trim():row.step.tool); };
 assert.deepEqual(order(first.lines),['Look first.','skills_list','skills_list','Now the totals.','skills_list','Enough.']);
 assert.deepEqual(order(late.lines),order(first.lines));
 const pieces=late.lines.filter(line=>line.thought);
 assert.deepEqual(pieces.map(line=>[line.after,line.over??false]),[[0,true],[2,true],[3,false]],'one line for each piece, the last still being written');
 assert.deepEqual(stands(late.lines),stands(first.lines));
 // The Engine kept each piece on the row of the call it led to, which is where the stored reply reads them.
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 assert.deepEqual(fake.settings.sessions.get(session).messages.filter(row=>row.role==='assistant').map(row=>row.reasoning??null),['Look first.',null,'Now the totals.','Enough.']);
 await Promise.all([first.stop(),late.stop()]);
});

// #5542: a live read used to name a Turn's first 200 calls only, and to send every one of them again with each call.
// #5660: the line over the reply says what the Agent does now, so a reader who comes later is told whether the words are the last thing it wrote.
test('a reader who comes after a call the Agent made since its words is told they are over, and when that call ended',async()=>{
 const conversation=randomUUID(); const {session}=await openTurns(connection,{conversation,session:null});
 const at=Date.now();
 await sendTurn({conversation,text:'DELAY 1\nSAY Let me check.\nCALL skills_list {}\nHOLD\nREPLY done'});
 await until(()=>fake.settings.chat.release(liveOf(session)?.live??''),'the first hold');
 const first=reader(conversation);
 await until(()=>stands(first.lines).view?.steps.length===1,'the call to end');
 await new Promise(resolve=>setTimeout(resolve,60));
 const late=reader(conversation);
 await until(()=>late.lines.some(line=>'delta' in line),'the late reader to be told the words');
 assert.deepEqual(late.lines.filter(line=>'delta' in line),[{delta:'Let me check.',over:true}]);
 const {idle}=late.lines.find(line=>'steps' in line); assert.ok(idle>=50&&idle<=Date.now()-at,String(idle));
 await Promise.all([first.stop(),late.stop()]);
});

test('a Turn of 250 calls with thinking between them is told whole, in its order, to a reader from the start and to one who joins at the end',async()=>{
 const conversation=randomUUID(); const count=250;
 const {session}=await openTurns(connection,{conversation,session:null});
 const work=Array.from({length:count},(_,n)=>`THINK Piece ${n}.\nCALL skills_list {}`).join('\n');
 await sendTurn({conversation,text:`DELAY 1\n${work}\nTHINK Enough.\nHOLD\nREPLY done`});
 const first=reader(conversation);
 await until(()=>first.lines.some(line=>line.steps),'the first view');
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>first.lines.some(line=>line.thought?.includes('Enough')),'the last thinking');
 const late=reader(conversation);
 await until(()=>late.lines.some(line=>line.thought?.includes('Enough')),'the late reader to be told');
 const order=[...Array.from({length:count},(_,n)=>[n,`Piece ${n}.`]),[count,'Enough.']];
 for(const {lines} of [first,late]) {
  const page=stands(lines);
  assert.equal(page.view.steps.length,count); assert.equal(new Set(page.view.steps.map(step=>step.call)).size,count);
  assert.equal(page.view.now,null);
  assert.deepEqual(page.thoughts.map(thought=>[thought.after,thought.text.trim()]),order);
 }
 assert.deepEqual(stands(late.lines),stands(first.lines));
 // One whole view opens a read (another says when the Turn began); after it each line tells one call, however many came before.
 assert.ok(first.lines.filter(line=>line.steps).every(line=>line.steps.length===0),'no call is sent again with a later one');
 const changes=first.lines.filter(line=>line.change).map(line=>JSON.stringify(line).length);
 assert.equal(changes.length,count*2); assert.ok(Math.max(...changes)<500,`${Math.max(...changes)} letters`);
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation);
 await Promise.all([first.stop(),late.stop()]);
});

test('a message is told with how long ago it was sent, so a page opened later draws its own time',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY done'});
 const event=turnEvents(conversation,0).find(each=>each.kind==='sent');
 assert.ok(Math.abs(Date.now()-event.at)<5000,'the event keeps when it was sent');
 event.at-=26*60_000;
 const late=reader(conversation);
 await until(()=>late.lines.some(line=>line.sent),'the message');
 const {ago}=late.lines.find(line=>line.sent).sent;
 assert.ok(ago>=26*60_000&&ago<27*60_000,`${ago} ms`);
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation); await late.stop();
});

test('folding keeps the Turn that is open, the last word on a wait, and every card, and drops what an earlier Turn did',()=>{
 const view=(run,steps,now=null)=>({run,steps,now});
 const step={call:'a',tool:'terminal',preview:null,state:'done'};
 assert.deepEqual(foldedLines([{retry:{run:'t1',in:5}},view('t1',[]),{delta:'old'},view('t2',[]),{wait:'Busy'},{thought:'Hm',ms:1},{thought:'m',ms:3},view('t2',[step]),{wait:'Busy again'}]),
  [view('t2',[step]),{thought:'Hmm',ms:3,over:true},{wait:'Busy again'}]);
 assert.deepEqual(foldedLines([{retry:{run:'t1',in:5}}]),[{retry:{run:'t1',in:5}}],'a retry still waiting is the Turn');
 const cards=[{asking:{id:'q1'}},{settled:{id:'q1',answers:['x']}},{asking:{id:'q2'}}];
 assert.deepEqual(foldedLines([view('t1',[]),...cards,{end:'ended',run:'t1'}]),[view('t1',[]),...cards,{end:'ended',run:'t1'}]);
});
