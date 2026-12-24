import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHermes } from './fake-hermes.mjs';
import { engineSocket, forgetListeners } from '../lib/engine/transport.mjs';

// The fake Engine's watch of a Bot Chat (#2079, spec #2076): a viewer attached with `session.resume` is sent a turn's
// frames in the order docs/engine-probes/team-chat-viewer.md recorded on the pinned Engine, joins a turn that is already
// running, stops it with `session.interrupt`, and answers the question or Permission request the turn waits on. The
// fake plays the viewer on its chat socket, where a test's client stands for gtmworks's plugin inside the Engine.

const PROFILE='alpha';
const KEY='test-only-key';
const record=readFileSync('docs/engine-probes/team-chat-viewer.md','utf8');
// Question 1's line of the record: the frames the viewer was sent, in order, as `type` names between backticks.
const recordedFrames=(()=>{
 const row=record.split('\n').find(line=>line.startsWith('| 1. Live Steps'));
 assert.ok(row,'the record has no row for question 1');
 const list=/The viewer's frames, in order: (.*?)\. `tool\.start` names/.exec(row)?.[1];
 assert.ok(list,'the record names no frames for question 1');
 return [...list.matchAll(/`([a-z.]+)`/g)].map(([,type])=>type);
})();
const stoppedLine='Your request was not processed. Send it again if you still want me to carry it out.';

let fake; let chat; let connection;
before(async()=>{
 fake=await fakeHermes();
 fake.settings.profiles.set(PROFILE,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 connection={address:fake.address,managementAddress:fake.managementAddress,key:KEY};
 const made=await fetch(`${fake.address}/p/${PROFILE}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 chat=(await made.json()).session.id;
});
after(()=>fake.close());
beforeEach(()=>{
 forgetListeners();
 // The fake model's own REPLY line is the Agent's words (docs/engine-probes/engine-stack/fake-model.mjs).
 Object.assign(fake.settings,{reply:input=>/^REPLY (.*)$/m.exec(input)?.[1]??'fake reply',liveHold:false,livePace:1,writingHold:false,ending:'completed',liveSteps:()=>[],questions:()=>[],approvals:()=>[]});
});

async function until(check,what) {
 const ends=Date.now()+5000;
 for(;;) { const got=check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
}

// A viewer on the chat socket, as the plugin is one: the frames it is sent, and calls answered by id.
function viewer() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:KEY}});
 const frames=[]; const waiting=new Map(); let id=0;
 const opened=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { if(frame.params?.type==='gateway.ready') resolve(frame.params); else frames.push(frame.params); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params)=>new Promise((resolve,reject)=>{
  const at=++id;
  const late=setTimeout(()=>{ waiting.delete(at); reject(new Error(`${method}: no answer`)); },5000);
  waiting.set(at,frame=>{ clearTimeout(late); resolve(frame); });
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 const types=()=>frames.map(frame=>frame.type);
 return {frames,types,call,opened,close:()=>ws.close(),
  // The viewer the probe's viewer.py is: attached to the Bot Chat by its stored id, omitting the messages.
  attach:async()=>{ await opened; const got=await call('session.resume',{session_id:chat,omit_messages:true}); assert.equal(got.error,undefined,JSON.stringify(got.error)); return got.result; }};
}

// A Run in the Bot Chat, started as gtmworks starts it: the Run API with the chat as its session.
async function startRun(input) {
 const answer=await fetch(`${fake.address}/p/${PROFILE}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input,session_id:chat})});
 assert.equal(answer.status,202);
 return (await answer.json()).run_id;
}
const readRun=async run=>(await fetch(`${fake.address}/p/${PROFILE}/v1/runs/${run}`,{headers:{authorization:`Bearer ${KEY}`}})).json();
async function waitRun(run) {
 const ends=Date.now()+5000;
 for(;;) { const read=await readRun(run); if(!['queued','started','running','waiting_for_approval'].includes(read.status)) return read; if(Date.now()>ends) assert.fail(`Run ${run} did not end`); await new Promise(resolve=>setTimeout(resolve,10)); }
}
// The names of the events a finished Run's own stream carries (the stream has ended, so the read returns).
const runEvents=async run=>[...(await (await fetch(`${fake.address}/p/${PROFILE}/v1/runs/${run}/events`,{headers:{authorization:`Bearer ${KEY}`}})).text()).matchAll(/^data: (.*)$/gm)].map(([,data])=>JSON.parse(data).event);
const stored=()=>fake.settings.sessions.get(chat).messages;
// The frames in a row of one type, once: `message.delta` as many times as the reply has pieces is one entry.
const kinds=types=>types.filter((type,at)=>type!==types[at-1]);

test('a viewer attached to a Bot Chat is sent a turn\'s frames in the order the probe recorded, and the Run carries only its end',async()=>{
 fake.settings.liveSteps=()=>[{tool:'skills_list',said:'Let me look.'}];
 const watching=viewer();
 const snapshot=await watching.attach();
 assert.deepEqual({running:snapshot.running,prompts:snapshot.prompts},{running:false,prompts:[]});
 const run=await startRun('Message from Mona: list the skills.\nREPLY the skills are listed');
 assert.equal((await waitRun(run)).status,'completed');
 await until(()=>watching.types().includes('message.complete'),'the turn\'s last frame');
 // The record's list leaves the idle `session.info` that closes the turn, which the Engine sends beside it (section 4 of
 // the record names it): the frames are compared as it lists them.
 const types=watching.types();
 assert.deepEqual(kinds(types.filter((type,at)=>type!=='session.info'||at===0)),recordedFrames);
 assert.equal(types.at(-1),'message.complete');
 // Every frame carries the turn's execution generation, its admission and a sequence number, one after another.
 const generation=watching.frames[0].execution_generation;
 assert.ok(Number.isInteger(generation)&&generation>=1);
 for(const [at,frame] of watching.frames.entries()) {
  assert.equal(frame.execution_generation,generation,`${frame.type}'s generation`);
  assert.equal(frame.admission_id,watching.frames[0].admission_id,`${frame.type}'s admission`);
  assert.equal(frame.seq,at+1,`${frame.type}'s sequence`);
 }
 const started=watching.frames.find(frame=>frame.type==='tool.start').payload;
 assert.deepEqual({name:started.name,args:started.args},{name:'skills_list',args:{}});
 assert.equal(watching.frames.find(frame=>frame.type==='tool.complete').payload.is_error,false);
 assert.deepEqual(watching.frames.filter(frame=>frame.type==='message.delta').map(frame=>frame.payload.text).join(''),'Let me look.the skills are listed');
 assert.deepEqual(watching.frames.at(-1).payload,{text:'the skills are listed',outcome:'completed'});
 // The Run's own stream carries its end and no Step or word (bot-mode.md, question 2).
 assert.deepEqual(await runEvents(run),['run.completed']);
 watching.close();
});

test('a viewer that attaches while a turn runs reads running true and is sent the rest, and none of what came before',async()=>{
 fake.settings.liveHold=true;
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const run=await startRun('Message from Mona: a slow list.\nREPLY listed late');
 await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='message.start'),'the turn to begin');
 const watching=viewer();
 const snapshot=await watching.attach();
 assert.equal(snapshot.running,true);
 assert.equal(snapshot.execution_generation,fake.settings.chat.watch.frames(chat)[0].execution_generation);
 const sent=fake.settings.chat.watch.frames(chat).length;
 assert.equal(snapshot.last_sequence,sent);
 assert.deepEqual(watching.types(),[]);
 fake.settings.release(run);
 assert.equal((await waitRun(run)).status,'completed');
 await until(()=>watching.types().includes('message.complete'),'the turn\'s last frame');
 assert.ok(!watching.types().includes('message.start'),'the frames before the join are the session\'s');
 assert.deepEqual(kinds(watching.types()).slice(0,3),['tool.generating','tool.start','tool.complete']);
 assert.equal(watching.frames[0].seq,sent+1,'the first frame it is sent follows the snapshot\'s last sequence');
 watching.close();
});

test('session.interrupt with the turn\'s generation ends it: the Run reads cancelled and the chat holds the Engine\'s own line',async()=>{
 fake.settings.liveHold=true;
 const before=stored().length;
 const watching=viewer();
 await watching.attach();
 const run=await startRun('Message from Mona: a long job.\nREPLY the long job is done');
 await until(()=>fake.settings.chat.watch.frames(chat).some(frame=>frame.type==='message.start'),'the turn to begin');
 const snapshot=(await watching.call('session.resume',{session_id:chat,omit_messages:true})).result;
 assert.equal(snapshot.running,true);
 // A generation that is not the turn's is refused, and the turn goes on.
 const stale=await watching.call('session.interrupt',{session_id:chat,execution_generation:snapshot.execution_generation+1});
 assert.equal(stale.error?.message,'stale_generation');
 assert.equal((await readRun(run)).status,'running');
 const stopped=await watching.call('session.interrupt',{session_id:chat,execution_generation:snapshot.execution_generation});
 assert.deepEqual(stopped.result,{execution_state:'running'});
 assert.equal((await waitRun(run)).status,'cancelled');
 await until(()=>watching.types().includes('message.complete'),'the turn\'s last frame');
 assert.ok(watching.types().includes('agent.print'));
 assert.equal(watching.frames.at(-1).payload.outcome,'cancelled');
 assert.deepEqual(stored().slice(before).map(row=>`${row.role}:${String(row.content).split('\n')[0]}`),
  ['user:Message from Mona: a long job.',`assistant:${stoppedLine}`],'the reply the model would have given never arrives');
 // With the turn over, an interrupt has nothing to stop.
 const late=await watching.call('session.interrupt',{session_id:chat,execution_generation:snapshot.execution_generation});
 assert.equal(late.error?.message,'stale_generation');
 watching.close();
});

test('a question and a Permission request wait on the session until a viewer answers; the first answer settles it',async()=>{
 fake.settings.questions=input=>input.includes('ASK')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 fake.settings.approvals=input=>input.includes('ASK')?[{description:'recursive delete',command:'rm -rf /work/x',keys:['recursive delete']}]:[];
 const watching=viewer();
 await watching.attach();
 const run=await startRun('Message from Mona: ASK.\nREPLY plan chosen');
 const asked=await until(()=>watching.frames.find(frame=>frame.type==='clarify.request'),'the question');
 assert.deepEqual({kind:asked.payload.kind,question:asked.payload.question,choices:asked.payload.choices},{kind:'clarify',question:'Which plan?',choices:['Starter','Team']});
 // A viewer that arrives now is told what the turn waits on.
 const late=viewer();
 const snapshot=await late.attach();
 assert.deepEqual(snapshot.prompts.map(prompt=>prompt.prompt_id),[asked.payload.prompt_id]);
 assert.deepEqual(await readRun(run).then(read=>[read.status,read.pending_controls]),['running',[]],'the question waits on the session, not on the Run');
 const answer=(who,text)=>who.call('clarify.respond',{session_id:chat,execution_generation:asked.execution_generation,prompt_id:asked.payload.prompt_id,answer:text});
 assert.deepEqual((await answer(watching,'Team')).result,{status:'resolved',prompt_id:asked.payload.prompt_id});
 assert.deepEqual((await answer(late,'Starter')).result,{status:'expired'},'the first answer settles it');
 const permission=await until(()=>watching.frames.find(frame=>frame.type==='approval.request'),'the Permission request');
 assert.equal(permission.payload.command,'rm -rf /work/x');
 assert.deepEqual(await readRun(run).then(read=>[read.status,read.pending_controls]),['running',[]],'the Permission request waits on the session, not on the Run');
 const choose=(who,choice)=>who.call('approval.respond',{session_id:chat,execution_generation:permission.execution_generation,prompt_id:permission.payload.prompt_id,choice});
 assert.deepEqual((await choose(late,'once')).result,{status:'resolved',prompt_id:permission.payload.prompt_id});
 assert.deepEqual((await choose(watching,'deny')).result,{status:'expired'});
 assert.equal((await waitRun(run)).status,'completed');
 assert.equal(fake.settings.runs.find(each=>each.id===run).asked[0].answer,'Team');
 assert.equal(fake.settings.runs.find(each=>each.id===run).approvals[0].choice,'once');
 watching.close(); late.close();
});

test('a turn runs with nobody attached and its reply is in the session',async()=>{
 fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const before=stored().length;
 const run=await startRun('Message from Mona: nobody watches.\nREPLY still answered');
 assert.equal((await waitRun(run)).status,'completed');
 assert.equal(stored().at(-1).content,'still answered');
 assert.ok(stored().length>before);
 // A viewer that comes back reads the chat idle, with the turn's frames kept by the Engine's stream, not sent again.
 const watching=viewer();
 const snapshot=await watching.attach();
 assert.equal(snapshot.running,false);
 assert.deepEqual(watching.types(),[]);
 watching.close();
});

test('a Run\'s own stop ends the Run and the turn finishes with its whole reply; a viewer sees the turn complete',async()=>{
 fake.settings.liveHold=true;
 const watching=viewer();
 await watching.attach();
 const run=await startRun('Message from Mona: stop the Run only.\nREPLY the whole reply');
 await until(()=>watching.types().includes('message.start'),'the turn to begin');
 const before=stored().length;
 const stopped=await fetch(`${fake.address}/p/${PROFILE}/v1/runs/${run}/stop`,{method:'POST',headers:{authorization:`Bearer ${KEY}`}});
 assert.equal(stopped.status,200);
 assert.equal((await readRun(run)).status,'cancelled');
 fake.settings.release(run);
 await until(()=>watching.types().includes('message.complete'),'the turn\'s last frame');
 assert.deepEqual(watching.frames.at(-1).payload,{text:'the whole reply',outcome:'completed'});
 assert.equal(stored().at(-1).content,'the whole reply','the turn stored its full reply');
 assert.ok(stored().length>before);
 assert.equal((await readRun(run)).status,'cancelled','the Run stays cancelled');
 assert.deepEqual(await runEvents(run),['run.cancelled']);
 watching.close();
});

test('a viewer\'s `always` keeps the command in the profile\'s allowlist, so the next turn does not ask; `once` keeps nothing',async()=>{
 fake.settings.approvals=input=>input.includes('ASK')?[{description:'recursive delete',command:'rm -rf /work/x',keys:['recursive delete']}]:[];
 const watching=viewer();
 await watching.attach();
 const answer=async choice=>{
  const run=await startRun(`Message from Mona: ASK ${choice}.\nREPLY done`);
  const asked=await until(()=>watching.frames.filter(frame=>frame.type==='approval.request').at(-1)?.payload.prompt_id!==answered.at(-1)&&watching.frames.filter(frame=>frame.type==='approval.request').at(-1),'the Permission request');
  answered.push(asked.payload.prompt_id);
  await watching.call('approval.respond',{session_id:chat,execution_generation:asked.execution_generation,prompt_id:asked.payload.prompt_id,choice});
  assert.equal((await waitRun(run)).status,'completed');
 };
 const answered=[];
 const standing=()=>fake.settings.profiles.get(PROFILE).config.command_allowlist??[];
 await answer('once');
 assert.deepEqual(standing(),[]);
 await answer('always');
 assert.deepEqual(standing(),['recursive delete']);
 // The same command no longer asks.
 const asks=watching.frames.filter(frame=>frame.type==='approval.request').length;
 const run=await startRun('Message from Mona: ASK again.\nREPLY done');
 assert.equal((await waitRun(run)).status,'completed');
 assert.equal(watching.frames.filter(frame=>frame.type==='approval.request').length,asks);
 fake.settings.profiles.get(PROFILE).config={};
 watching.close();
});

// The fake answers a Bot Chat's read with a call to itself (#4666): closed with that read on its way, as a spec's end closes
// it, it lets the read go, and no error is left outside every test to fail the run (#4567).
test('the fake closed while a Bot Chat is being read leaves no error behind',async()=>{
 const left=[]; const heard=error=>left.push(error); process.on('unhandledRejection',heard);
 try {
  for(let round=0;round<40;round++) {
   const fake=await fakeHermes(); const profile='co-x';
   fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
   fake.settings.botChats.set(profile,{id:'bot-1',title:'Bot Chat'}); fake.settings.sessions.set('bot-1',{profile,messages:[]});
   const read=fetch(`${fake.managementAddress}/api/plugins/gtmworks/bot-chat?profile=${profile}&limit=50`,{headers:{authorization:`Bearer ${fake.settings.key}`}}).catch(()=>null);
   while(!fake.settings.botChatReads.length) await new Promise(setImmediate);
   for(let turn=0;turn<round%8;turn++) await new Promise(setImmediate);
   await fake.close(); await read;
  }
  await new Promise(setImmediate);
 } finally { process.off('unhandledRejection',heard); }
 assert.deepEqual(left.map(String),[]);
});
