import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { agentProfiles, awaited, engineServing, modelAccess, rpcsAsked } from './engine-records.mjs';
import { ownerKey, ownerKeyHeader, privateHeader } from '../lib/open-turns-read.mjs';
import { carried, later, notCarried, packRecord, underWay, unpackRecord } from '../lib/engine/turns/handover.mjs';
import { newChat } from '../lib/engine/turns/chats.mjs';

// A running reply passes from one web process to another (#4494, ADR 0081). Two processes of the machine
// (tests/takeover-web.mjs: the app's own door, takeover, Turns' holder and streams) and one fake Engine, which sends every
// event to each socket attached to a session and asks a request of those attached at that moment, as the pinned one was
// seen to (docs/engine-probes/conversation-socket.md, part 23). A person's page is read here as the browser reads it: a
// stream that says it moved is asked for again at once.
const company='10000000-0000-0000-0000-000000004494', agent='e1000000-0000-0000-0000-000000004494', profile='takes-over';
/** @type {Awaited<ReturnType<typeof engineServing>>} */
let fake;
let key='';
before(async()=>{
 fake=await engineServing(company);
 fake.settings.profiles.set(profile,{soul:'',provider:'custom',model:'fake-model',key:fake.settings.key,config:{},credentials:{}});
 key=await ownerKey()??'';
});

/** @typedef {{at:string,stop:(signal?:NodeJS.Signals)=>Promise<void>,said:string[]}} Web */
/** @type {Set<import('node:child_process').ChildProcess>} */
const running=new Set();
/** What a test left open: its processes and its pages. @type {Set<()=>void>} */
const open=new Set();
afterEach(()=>{ for(const close of open) close(); open.clear(); for(const child of running) child.kill('SIGKILL'); });
after(()=>fake.close());
/** @param {'owner'|'page'} role @param {object} [limits] @param {Record<string,string>} [env] @returns {Promise<Web>} */
async function web(role,limits={},env={}) {
 const child=spawn(process.execPath,['tests/takeover-web.mjs'],{env:{...process.env,GTMWORKS_WEB_ROLE:role,TAKEOVER_LIMITS:JSON.stringify(limits),...env},stdio:['ignore','pipe','pipe']});
 running.add(child);
 const said=/** @type {string[]} */([]); const gone=new Promise(resolve=>child.once('exit',()=>{ running.delete(child); resolve(undefined); }));
 child.stderr.on('data',chunk=>said.push(String(chunk)));
 const port=await new Promise((resolve,reject)=>{ child.stdout.on('data',chunk=>{ said.push(String(chunk)); const found=/listening (\d+)/.exec(String(chunk)); if(found) resolve(found[1]); }); child.once('exit',()=>reject(new Error(said.join('')))); });
 return {at:`http://127.0.0.1:${port}`,said,stop:async(signal='SIGTERM')=>{ child.kill(signal); await gone; }};
}
const ask=async(/** @type {Web} */ to,/** @type {object} */ body,/** @type {string} */ using=key)=>{
 const answer=await fetch(`${to.at}/api/holding`,{method:'POST',headers:{[ownerKeyHeader]:using,'content-type':'application/json',connection:'close'},body:JSON.stringify(body)});
 return {status:answer.status,body:unpackRecord(await answer.text())};
};
const takeOver=async(/** @type {Web} */ to,/** @type {Web} */ from)=>(await ask(to,{ask:'take',from:from.at,me:to.at})).body.outcome;
const seen=async(/** @type {Web} */ of,conversation='')=>(await fetch(`${of.at}/seen?conversation=${conversation}`)).json();
const act=async(/** @type {Web} */ on,/** @type {string} */ name,/** @type {object} */ body,query='')=>(await fetch(`${on.at}/api/conversation-${name}${query}`,{method:'POST',body:JSON.stringify(body)})).json();
async function until(/** @type {()=>any} */ check,/** @type {string} */ what,ms=8000) {
 for(const ends=Date.now()+ms;;) { const got=await check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
}
/** A page on a Conversation: what it draws, and the longest it waited for a stream after one ended or was cut.
 * `stored`: the reply the session holds, which the page reads when the Turn it drew is over by the time it reads again.
 * @param {()=>string} at where the page's requests arrive @param {string} path @param {()=>string} [stored] */
function page(at,path,stored=()=>'') {
 const drawn={reply:'',ends:/** @type {any[]} */([]),asked:/** @type {any[]} */([]),settled:/** @type {any[]} */([]),runs:/** @type {string[]} */([]),lines:/** @type {any[]} */([]),moves:0,longest:0};
 const stopped=new AbortController(); let wait=0; open.add(()=>stopped.abort());
 void (async()=>{
  for(let following=false;!stopped.signal.aborted;) {
   let moved=false; let said='';
   try {
    const response=await fetch(`${at()}${path}${following?'&following=1':''}`,{signal:stopped.signal});
    let rest='';
    for await(const chunk of /** @type {any} */(response.body?.pipeThrough(new TextDecoderStream()))) {
     if(wait) { drawn.longest=Math.max(drawn.longest,performance.now()-wait); wait=0; }
     rest+=chunk;
     for(let end=rest.indexOf('\n');end>=0;end=rest.indexOf('\n')) {
      const line=JSON.parse(rest.slice(0,end)); rest=rest.slice(end+1);
      if('beat' in line) continue;
      drawn.lines.push(line);
      if('moved' in line) { moved=true; drawn.moves++; }
      if('delta' in line) { said+=line.delta; drawn.reply=said; }
      if('steps' in line&&drawn.runs.at(-1)!==line.run) drawn.runs.push(line.run);
      if('asking' in line) drawn.asked.push(line.asking);
      if('settled' in line) drawn.settled.push(line.settled);
      if('end' in line&&(line.end!=='none'||drawn.runs.length)) { if(line.end==='none') drawn.reply=stored(); drawn.ends.push({run:drawn.runs.at(-1),...line}); }
     }
    }
   } catch { if(stopped.signal.aborted) return; }
   if(drawn.ends.length) return;
   following=true; wait||=performance.now();
   if(!moved) await new Promise(resolve=>setTimeout(resolve,20));
  }
 })();
 return {drawn,close:()=>stopped.abort()};
}
/** The page of a Conversation whose Turn runs, reached through `at`. @param {()=>string} at @param {{conversation:string,session:string}} on */
const pageOn=(at,{conversation,session})=>page(at,`/api/conversation-live?${new URLSearchParams({company,agent,profile,conversation,session})}`,
 ()=>fake.settings.sessions.get(session).messages.findLast((/** @type {any} */ row)=>row.role==='assistant')?.content??'');
/** Waits until each page has all the words written so far, and gives the wait for them to have those again after the process
 * changes. A Turn let go before that ends with no page on it: the page then draws the row the fake Engine keeps, which lacks
 * the words before its HOLD (#5931). @param {string} words @param {...ReturnType<typeof page>} pages */
async function drawnSoFar(words,...pages) {
 await until(()=>pages.every(({drawn})=>drawn.reply===words),'all the first words');
 const at=pages.map(({drawn})=>drawn.lines.length);
 return ()=>until(()=>pages.every(({drawn},of)=>drawn.reply===words&&drawn.lines.slice(at[of]).some(line=>line.delta)),'the page to have them again');
}
/** A message sent as the page sends it. @param {Web} on @param {string} text @param {object} [more] */
async function sends(on,text,more={}) {
 const conversation=randomUUID();
 const sent=await act(on,'send',{company,agent,profile,conversation,text,key:randomUUID(),...more});
 assert.equal(sent.state,'started');
 return {conversation,session:sent.session,turn:sent.turn};
}
const chatOf=(/** @type {string} */ session)=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===session);
const release=(/** @type {string} */ session)=>until(()=>fake.settings.chat.release(chatOf(session).live),'the held Turn to go on');
const promptsOf=(/** @type {string} */ session)=>fake.settings.sessions.get(session).messages.filter((/** @type {any} */ row)=>row.role==='user').map((/** @type {any} */ row)=>row.content);

const reads=new Set(['client.capabilities','session.active_list','session.resume','session.events.since','session.history']);
/** Fails when two processes act for one Turn: what each socket did on a session, in the Engine's own order, changes hands at
 * most `moves` times, and no two sockets answer one thing. @param {string} session @param {number} moves */
function oneActor(session,moves) {
 const {live}=chatOf(session); const hands=/** @type {number[]} */([]); const once=new Map();
 for(const {socket,method,params} of fake.settings.chat.heard) {
  if(reads.has(method)||(params.session_id??params.owner?.session_id)!==live) continue;
  if(hands.at(-1)!==socket) hands.push(socket);
  const named=params.op_id??params.request_id;
  if(named) { assert.ok(!once.has(named)||once.get(named)===socket,`two processes answered ${method} ${named}`); once.set(named,socket); }
 }
 assert.ok(hands.length-1<=moves,`the Turn changed hands ${hands.length-1} times, not ${moves}: sockets ${hands.join(', ')}`);
}

test('every field of a Conversation is on one side: carried to the process that takes over, or that process\'s own',async()=>{
 const made=Object.keys(newChat('c',{},'p')).sort();
 assert.deepEqual([...carried,...notCarried].sort(),made);
 const kept={a:new Map([['x',{b:new Set([1,'two'])}]]),c:null};
 assert.deepEqual(unpackRecord(packRecord(kept)),kept);
 // What a send and a rerun add to it is on a side too (#4494).
 const a=await web('owner'); const on=await sends(a,'REPLY once');
 await until(async()=>(await seen(a,on.conversation)).turn===null,'the Turn to end');
 const row=fake.settings.sessions.get(on.session).messages.find((/** @type {any} */ message)=>message.role==='user').id;
 assert.equal((await act(a,'rerun',{conversation:on.conversation,row,text:'REPLY again'})).state,'started');
 const {fields}=await seen(a,on.conversation); assert.ok(fields.length>made.length,'a Turn adds some');
 assert.deepEqual(fields.filter((/** @type {string} */ field)=>![...carried,...notCarried,...later,...underWay].includes(field)),[]);
});

test('a reply being written goes on in the new process: whole, once and in order, past what the Engine still keeps, on a page that never reloads',async t=>{
 const a=await web('owner'), b=await web('page');
 let front=a.at;
 const on=await sends(a,'PARTIAL The plan is \nHOLD\nREPLY ready to read.');
 const reading=pageOn(()=>front,on), late=pageOn(()=>a.at,on);
 const again=await drawnSoFar('The plan is ',reading,late);
 // The Engine keeps a session's last 512 events: the Turn's start is gone from it.
 chatOf(on.session).ring.splice(0);
 assert.equal(await takeOver(b,a),'took');
 front=b.at;
 assert.deepEqual([(await seen(a)).phase,(await seen(b)).phase],['follower','holder']);
 await until(()=>reading.drawn.moves===1&&late.drawn.moves===1,'both pages to be told');
 // Its words so far are told together to a page that comes back (#5220).
 await again();
 await release(on.session);
 for(const each of [reading,late]) {
  await until(()=>each.drawn.ends.length,'the end');
  assert.equal(each.drawn.reply,'The plan is ready to read.');
  assert.deepEqual(each.drawn.runs,[on.turn],'the Turn keeps its name');
  assert.equal(each.drawn.ends[0].run,on.turn);
  // The message is known by the Engine's own uid of it, before and after (#4477).
  const uids=each.drawn.lines.flatMap(line=>line.sent?.uid?[line.sent.uid]:[]); assert.ok(uids.length>1,JSON.stringify(each.drawn.lines)); assert.equal(new Set(uids).size,1);
  assert.ok(each.drawn.longest<2000,`a page waited ${each.drawn.longest} ms`);
 }
 t.diagnostic(`reading a reply: the page waited ${Math.round(reading.drawn.longest)} ms for its stream`);
 assert.deepEqual(promptsOf(on.session).length,1);
 oneActor(on.session,1);
});

test('a permission request open during the takeover is still on the page, is answered once, and its tool runs once',async t=>{
 let ran=0;
 fake.settings.chat.tools.set('guarded',{approval:()=>({command:'publish the post',description:'Publish to the page',pattern_key:'guarded'}),run:()=>{ ran++; return {published:true}; }});
 const a=await web('owner'), b=await web('page');
 let front=a.at;
 const on=await sends(a,'CALL guarded {}\nREPLY published');
 const reading=pageOn(()=>front,on);
 await until(()=>reading.drawn.asked.length,'the request on the page');
 const began=performance.now();
 assert.equal(await takeOver(b,a),'took'); front=b.at;
 // The page reads the same request from the new process, and nothing says it was withdrawn.
 await until(()=>reading.drawn.asked.length===2,'the request on the page again');
 assert.deepEqual(reading.drawn.asked[1],reading.drawn.asked[0]);
 assert.deepEqual(reading.drawn.settled,[]);
 const answer={conversation:on.conversation,turn:on.turn,request:reading.drawn.asked[0].id,choice:'once'};
 // Two tabs answer at once, one through the address of the process before.
 const answers=await Promise.all([act(b,'choose',answer),act(a,'choose',answer)]);
 assert.equal(answers.filter(each=>each==='answered').length,1);
 assert.ok(answers.some(each=>each==='taken'||each==='gone'),'the other tab is told it was answered');
 t.diagnostic(`answering a permission request: answered ${Math.round(performance.now()-began)} ms after the takeover began`);
 assert.ok(performance.now()-began<2000);
 await until(()=>reading.drawn.ends.length,'the end');
 assert.equal(reading.drawn.reply,'published'); assert.equal(ran,1);
 assert.equal(fake.settings.chat.heard.filter(({method,params})=>method==='approval.respond'&&params.session_id===chatOf(on.session).live).length,1);
 oneActor(on.session,1);
});

test('steer and stop work on a Turn that began under the process before, and a stop let a queued message go with it',async t=>{
 const a=await web('owner'), b=await web('page');
 const steered=await sends(a,'DELAY 1\nCALL skills_list {}\nREPLY as planned'), stopped=await sends(a,'DELAY 1\nREPLY never');
 const queued=await act(a,'send',{company,agent,profile,conversation:stopped.conversation,session:stopped.session,text:'REPLY queued behind it',key:randomUUID()});
 assert.equal(queued.state,'queued');
 const began=performance.now();
 assert.equal(await takeOver(b,a),'took');
 const reading=pageOn(()=>b.at,steered);
 assert.equal((await act(b,'steer',{conversation:steered.conversation,turn:steered.turn,text:'REPLY steered',key:'one'})).state,'steered');
 // The old address still reaches the Turn: the stop is passed on.
 assert.equal(await act(a,'stop',{conversation:stopped.conversation,turn:stopped.turn}),'stopped');
 t.diagnostic(`steering and stopping: both done ${Math.round(performance.now()-began)} ms after the takeover began`);
 assert.ok(performance.now()-began<2000);
 await until(async()=>(await seen(b,stopped.conversation)).turn===null,'the Turn to stop, and the queued message with it');
 await release(steered.session);
 await until(()=>reading.drawn.ends.length,'the steered Turn to end');
 assert.equal(reading.drawn.reply,'steered');
 assert.deepEqual(fake.settings.sessions.get(stopped.session).messages.filter(row=>row.role==='assistant'&&/queued/.test(row.content)),[]);
 oneActor(steered.session,1); oneActor(stopped.session,1);
 // An act of a page's own build runs in the old process: it is asked of the one that holds, for a Turn begun there too.
 const later=await sends(b,'DELAY 1\nREPLY never either');
 assert.equal(await (await fetch(`${a.at}/action-stop?conversation=${later.conversation}`)).json(),'stopped');
 await until(async()=>(await seen(b,later.conversation)).turn===null,'the later Turn to stop');
 oneActor(later.session,0);
});

test('messages sent all through the takeover each start one Turn, and one sent again after its answer was lost starts no second',async t=>{
 const a=await web('owner'), b=await web('page');
 // One whose answer the page lost before the takeover, and a Conversation with a message queued behind its Turn.
 const lost={company,agent,profile,conversation:randomUUID(),text:'lost before\nREPLY once',key:randomUUID()};
 await assert.rejects(act(a,'send',lost,'?lose=1'));
 const busy=await sends(a,'DELAY 1\nREPLY first');
 const behind=await act(a,'send',{company,agent,profile,conversation:busy.conversation,session:busy.session,text:'REPLY second',key:'behind'});
 assert.equal(behind.state,'queued');
 const sent=/** @type {{conversation:string,text:string,took:number,answer:any}[]} */([]); let over=false; let n=0; let taking=false;
 const sender=async()=>{ while(!over) {
  const at=n++; const conversation=randomUUID(); const text=`message ${at}\nREPLY answer ${at}`; const from=performance.now();
  // From the takeover's start, every other one arrives at the process that is about to hold.
  const answer=await act(at%2||!taking?a:b,'send',{company,agent,profile,conversation,text,key:`send-${at}`});
  sent.push({conversation,text,took:performance.now()-from,answer});
 } };
 const senders=[sender(),sender(),sender()];
 await until(()=>sent.length>5,'messages on their way');
 const taken=takeOver(b,a);
 await until(async()=>(await seen(b)).phase!=='page','the takeover to begin'); taking=true;
 assert.equal(await taken,'took');
 const before=sent.length; await until(()=>sent.length>before+5,'messages after it'); over=true; await Promise.all(senders);
 const again=await act(b,'send',lost);
 assert.equal(again.again,true,'the new process knows the send the old one took');
 const prompts=()=>[...fake.settings.sessions.values()].flatMap(session=>session.messages).filter(row=>row.role==='user').map(row=>row.content);
 assert.equal(prompts().filter(text=>text===lost.text).length,1);
 for(const {text,answer} of sent) { assert.equal(answer.state,'started',text); assert.equal(prompts().filter(each=>each===text).length,1,text); }
 // The queued message keeps its name and runs once, after the Turn it waited behind.
 const reading=pageOn(()=>b.at,{conversation:busy.conversation,session:busy.session});
 await until(()=>reading.drawn.runs.length,'the first Turn on the page');
 await release(busy.session);
 await until(()=>reading.drawn.ends.length,'the first Turn to end');
 const next=pageOn(()=>b.at,{conversation:busy.conversation,session:busy.session});
 await until(async()=>(await seen(b,busy.conversation)).turn===null,'both to end'); next.close();
 assert.deepEqual(promptsOf(busy.session).map(text=>text.split('REPLY ')[1]),['first','second']);
 // Who wrote it is told to the database once its row is known, by the process that then holds.
 const kept=()=>rpcsAsked.filter(({name,args})=>name==='record_conversation_writer'&&args.send_key==='behind'&&args.message_row).map(({args})=>args);
 await until(()=>kept().some(({message_uid})=>message_uid),'its writer to be kept');
 // Once with the row, and once with the message's own uid beside it (#4482).
 assert.equal(kept().length,2); assert.equal(kept()[0].message_uid,null); assert.equal(kept()[1].message_row,kept()[0].message_row);
 const slowest=Math.max(...sent.map(({took})=>took));
 t.diagnostic(`sending a message: ${sent.length} sent, the slowest answered in ${Math.round(slowest)} ms`);
 assert.ok(slowest<2000,`a send waited ${slowest} ms`);
});

test('a retry scheduled for a rate limit is sent once, by the process that holds then',async()=>{
 const a=await web('owner'), b=await web('page');
 const on=await sends(a,'LIMIT 2\nREPLY after the reset');
 await until(async()=>(await seen(a,on.conversation)).memory?.includes('end'),'the limit to end the Turn');
 assert.equal(await takeOver(b,a),'took');
 await until(()=>fake.settings.sessions.get(on.session).messages.some(row=>row.role==='assistant'&&row.content==='after the reset'),'the retry');
 const cuts=fake.settings.chat.heard.filter(({method,params})=>method==='prompt.submit'&&params.truncate_before_row_id&&params.session_id===chatOf(on.session).live);
 assert.equal(cuts.length,1); oneActor(on.session,1);
});

// #4494, #4988: the process that takes over asks the database itself which providers are switched on. When it does not answer,
// the Engine's own list does not do: it names a provider switched off there too.
test('a retry the new process holds is not sent on a model it cannot tell is still switched on: the limit keeps Try again',async()=>{
 const agents=fake.settings.profiles.get(profile), kept={...agents}, signedIn={...fake.settings.defaultCredentials}, models=fake.settings.subscriptionModels['openai-codex'];
 const a=await web('owner'), b=await web('page');
 try {
  const on=await sends(a,'LIMIT 2\nREPLY on a provider switched off');
  await until(async()=>(await seen(a,on.conversation)).memory?.includes('end'),'the limit to end the Turn');
  // The Administrator moves the Agent to another provider's model, and the database does not answer which are switched on.
  modelAccess.set(company,null);
  Object.assign(agents,{provider:'openai-codex',model:'fake-model-b'}); fake.settings.defaultCredentials['openai-codex']='test-only-codex-token'; fake.settings.subscriptionModels['openai-codex']=['fake-model','fake-model-b'];
  assert.equal(await takeOver(b,a),'took');
  await until(async()=>(await seen(b,on.conversation)).ends.length>1,'the retry to end');
  const {ends}=await seen(b,on.conversation), [limited,retried]=ends;
  assert.deepEqual([retried.turn,retried.outcome,retried.cause,retried.row],[limited.retry.turn,'failed','rateLimit',limited.row]);
  assert.equal(promptsOf(on.session).length,1);
  assert.equal(fake.settings.chat.heard.filter(({method,params})=>method==='prompt.submit'&&params.session_id===chatOf(on.session).live).length,1,'nothing is sent again');
  assert.equal((await seen(b,on.conversation)).turn,null);
 } finally { Object.assign(agents,kept); fake.settings.defaultCredentials=signedIn; fake.settings.subscriptionModels['openai-codex']=models; modelAccess.delete(company); }
});

// #4482: who wrote a message sent again goes with it, also when the process changes before the message's uid is known.
test('a message sent again at a limit\'s reset just before the takeover has its writer moved by the process that holds then',async()=>{
 const a=await web('owner'), b=await web('page');
 const on=await sends(a,'LIMIT 2\nDELAY 1\nREPLY written after');
 await until(async()=>(await seen(a,on.conversation)).memory?.includes('end'),'the limit to end the Turn');
 const moves=()=>rpcsAsked.filter(({name,args})=>name==='move_conversation_writer'&&args.conversation===on.conversation).map(({args})=>args);
 try {
  // The plugin says nothing of a message's uid until the new process holds.
  fake.settings.pluginRowsGone=true;
  await until(()=>moves().length,'the row of the message sent again to be told');
  assert.equal(await takeOver(b,a),'took');
  assert.ok(moves().every(({to_uid})=>to_uid===null));
 } finally { fake.settings.pluginRowsGone=false; }
 await until(()=>moves().some(({to_uid})=>to_uid),'its uid to be told');
 const first=moves()[0], last=moves().at(-1); const row=fake.settings.sessions.get(on.session).messages.findLast((/** @type {any} */ message)=>message.role==='user');
 assert.deepEqual([last.from_row,last.to_row,last.to_uid],[first.from_row,row.id,row.message_uid]);
 assert.notEqual(last.from_row,last.to_row);
 await release(on.session);
});

/** What was told by these processes, whichever told it (#5081). @param {Web[]} webs @returns {any[]} */
const toldBy=(...webs)=>webs.flatMap(({said})=>[...said.join('').matchAll(/^told (.*)$/gm)].map(([,what])=>JSON.parse(what)));
test('a Turn that changes hands is told once to the person whose message it answers, in a private Conversation and in a Team chat (#5081)',async()=>{
 const a=await web('owner'), b=await web('page'); const person=randomUUID(), other=randomUUID();
 const {approvals}=fake.settings; fake.settings.approvals=(/** @type {string} */ text)=>text.includes('asks first')?[{command:'publish',description:'Publish'}]:[];
 try {
  const on=await sends(a,'DELAY 1\nREPLY over there',{person}), seenThere=await sends(a,'DELAY 1\nREPLY read as it came',{person});
  // The chat a page shows as the Turn changes hands is still shown: its next word comes only later.
  await act(a,'looking',{person,chat:seenThere.conversation,tab:'t',at:1,looking:true});
  // On a profile of its own, so no other test's Bot Chat is here before it.
  const theirs=`ag-${randomUUID().replaceAll('-','')}`; fake.settings.profiles.set(theirs,{...fake.settings.profiles.get(profile)}); agentProfiles.set(agent,theirs);
  const team=await act(a,'team',{company,agent,profile:theirs,person:other,text:'asks first',key:randomUUID()});
  await until(()=>toldBy(a).length===1,'the Team chat to be told that it waits');
  assert.equal(await takeOver(b,a),'took');
  await release(on.session); await release(seenThere.session);
  Object.assign(fake.settings.runs.find((/** @type {any} */ run)=>run.id===team.run).approvals[0],{settled:'answered',choice:'once'});
  await until(()=>toldBy(b).length===2,'both to be told');
  // One Turn begun and ended under the new process, and one given back to the first.
  const back=await sends(b,'DELAY 1\nREPLY back again',{person});
  const gone=b.stop(); await gone;
  assert.equal((await seen(a)).phase,'holder');
  await release(back.session);
  await until(()=>toldBy(a).length===2,'the Turn given back to be told');
  await new Promise(resolve=>setTimeout(resolve,400));
  assert.deepEqual(toldBy(a),[{company,agent,person:other,what:'waits'},{company,agent,person,conversation:back.conversation,what:'answered'}]);
  const there=toldBy(b); assert.equal(there.length,2);
  assert.deepEqual(there.find(one=>one.conversation),{company,agent,person,conversation:on.conversation,what:'answered'});
  assert.deepEqual(there.find(one=>!one.conversation),{company,agent,person:other,what:'answered'});
 } finally { fake.settings.approvals=approvals; }
});

test('a Team chat\'s message on its way as the process that took over dies is told once, by the one that holds again (#5132)',async()=>{
 const a=await web('owner'), b=await web('page'); const person=randomUUID();
 const {approvals}=fake.settings; fake.settings.approvals=(/** @type {string} */ text)=>text.includes('asks first')?[{command:'publish',description:'Publish'}]:[];
 try {
  const theirs=`ag-${randomUUID().replaceAll('-','')}`; fake.settings.profiles.set(theirs,{...fake.settings.profiles.get(profile)}); agentProfiles.set(agent,theirs);
  assert.equal(await takeOver(b,a),'took');
  const team=await act(b,'team',{company,agent,profile:theirs,person,text:'asks first',key:randomUUID()});
  await until(()=>toldBy(b).length===1,'the person to be told that it waits');
  await fetch(`${b.at}/kill`).catch(()=>{});
  await until(async()=>(await seen(a)).phase==='holder','the first process to hold again');
  Object.assign(fake.settings.runs.find((/** @type {any} */ run)=>run.id===team.run).approvals[0],{settled:'answered',choice:'once'});
  await until(()=>toldBy(a).length,'the answer to be told');
  await until(()=>!awaited.rows.length,'nobody left to tell');
  assert.deepEqual([...toldBy(b),...toldBy(a)],['waits','answered'].map(what=>({company,agent,person,what})));
 } finally { fake.settings.approvals=approvals; }
});

test('a new process that dies before it said it has the record changes nothing: the old one holds again, and what waited is done there',async()=>{
 const a=await web('owner');
 const on=await sends(a,'DELAY 1\nREPLY still here');
 const nobody='http://127.0.0.1:1';
 const {status,body}=await ask(a,{ask:'give',id:'half',to:nobody});
 assert.equal(status,200); assert.equal(body.turns.chats.some(each=>each.conversation===on.conversation),true);
 assert.equal((await seen(a)).phase,'lent');
 // Nothing in the record is a key or an address of an Engine's.
 assert.ok(!packRecord(body).includes(fake.settings.key)&&!packRecord(body).includes(new URL(fake.address).hostname+':'+new URL(fake.address).port+'"'));
 // A message that comes meanwhile waits, and starts one Turn once it is settled.
 const from=performance.now(); const waited=await sends(a,'waited\nREPLY done');
 assert.ok(performance.now()-from<2000);
 assert.equal((await seen(a)).phase,'holder');
 assert.deepEqual(promptsOf(waited.session).length,1);
 const late=await ask(a,{ask:'took',id:'half'});
 assert.deepEqual([late.status,(await seen(a)).phase],[409,'holder'],'told too late, it says no');
 assert.equal(await act(a,'stop',{conversation:on.conversation,turn:on.turn}),'stopped');
 oneActor(on.session,0);
});

test('a new process that dies after it took: the old one takes back what it gave, and the reply goes on',async t=>{
 const a=await web('owner'), b=await web('page');
 const on=await sends(a,'PARTIAL Half of it, \nHOLD\nREPLY then the rest.');
 const reading=pageOn(()=>a.at,on);
 const through=await drawnSoFar('Half of it, ',reading);
 assert.equal(await takeOver(b,a),'took');
 await until(()=>reading.drawn.moves===1,'the page to be told'); await through();
 const back=await drawnSoFar('Half of it, ',reading);
 const died=performance.now(); await b.stop('SIGKILL');
 // Sent while nobody holds yet: it waits for the one that takes back.
 const waited=await sends(a,'sent as it died\nREPLY done');
 t.diagnostic(`the new process gone: a message was answered ${Math.round(performance.now()-died)} ms after it died`);
 assert.ok(performance.now()-died<2000); assert.equal(promptsOf(waited.session).length,1);
 assert.equal((await seen(a)).phase,'holder');
 await back();
 await release(on.session);
 await until(()=>reading.drawn.ends.length,'the end');
 assert.equal(reading.drawn.reply,'Half of it, then the rest.'); assert.ok(reading.drawn.longest<2000);
});

test('a new process told to stop gives back first, with what began under it, and the one before goes on',async()=>{
 const a=await web('owner'), b=await web('page');
 assert.equal(await takeOver(b,a),'took');
 const on=await sends(b,'PARTIAL Begun there, \nHOLD\nREPLY ended here.');
 const reading=pageOn(()=>a.at,on);
 const again=await drawnSoFar('Begun there, ',reading);
 await b.stop('SIGTERM');
 assert.equal((await seen(a)).phase,'holder');
 await until(()=>reading.drawn.moves===1,'the page to be told'); await again();
 await release(on.session);
 await until(()=>reading.drawn.ends.length,'the end');
 assert.equal(reading.drawn.reply,'Begun there, ended here.');
 assert.deepEqual(new Set(reading.drawn.runs),new Set([on.turn]),'the Turn keeps the name its send was given');
});

// The controlled example: without the takeover, a second process started as the holder acts for the same Turn, and the
// check above says so.
test('two processes that both hold are caught: each answers the same connection card',async()=>{
 let shown=0;
 fake.settings.chat.tools.set('manage_connections',{card:()=>{ shown++; return {targets:[{name:'check-app'}]}; },run:()=>({connected:true})});
 const card=async(/** @type {boolean} */ taken)=>{
  const a=await web('owner'), b=await web(taken?'page':'owner');
  const on=await sends(a,'DELAY 1\nCALL manage_connections {}\nREPLY asked');
  if(taken) assert.equal(await takeOver(b,a),'took');
  else { const reading=pageOn(()=>b.at,on); await until(()=>reading.drawn.runs.length,'the second process to follow the Turn'); reading.close(); }
  await release(on.session);
  await until(()=>fake.settings.sessions.get(on.session).messages.some(row=>row.role==='assistant'&&row.content==='asked'),'the Turn to end');
  await until(()=>fake.settings.chat.heard.filter(({method,params})=>method==='connection.respond'&&params.owner.session_id===chatOf(on.session).live).length>=(taken?1:2),'the card to be answered');
  await Promise.all([a.stop('SIGKILL'),b.stop('SIGKILL')]);
  return on.session;
 };
 oneActor(await card(true),1);
 const two=await card(false);
 assert.throws(()=>oneActor(two,1),/two processes answered connection.respond/);
 assert.equal(shown,2);
});

test('only another web process of the install is answered, and one that cannot take says so and changes nothing',async()=>{
 const a=await web('owner'), b=await web('page');
 for(const body of [{ask:'state'},{ask:'warm'},{ask:'give',id:'x',to:b.at},{ask:'take',from:a.at,me:b.at}]) assert.deepEqual(await ask(a,body,'0'.repeat(64)),{status:403,body:{error:'Not allowed'}});
 assert.equal((await ask(b,{ask:'warm'})).status,409,'a process that does not hold gives nothing');
 const stopped=await web('page'); await stopped.stop('SIGKILL');
 assert.equal((await ask(b,{ask:'take',from:stopped.at,me:b.at})).body.outcome,'gone');
 assert.equal((await ask(a,{ask:'take',from:b.at,me:a.at})).body.outcome,'holds');
 assert.deepEqual([(await seen(a)).phase,(await seen(b)).phase],['holder','page']);
});

test('a Conversation with nothing under way is heard in the new process: a Turn the Engine begins there itself, and a /bg task\'s end',async()=>{
 const a=await web('owner'), b=await web('page');
 const quiet=await sends(a,'REPLY done'); await until(async()=>(await seen(a,quiet.conversation)).turn===null,'the Turn to end');
 // A /bg task asked from it runs on, followed as a Conversation of its own.
 const task=randomUUID(); fake.settings.chat.holdBackground=true;
 const side=await act(a,'side',{conversation:quiet.conversation,kind:'background',text:'REPLY from the background',follow:task});
 assert.equal(side.state,'background');
 assert.equal(await takeOver(b,a),'took');
 assert.equal((await seen(b,task)).turn,side.session,'the task still runs');
 fake.settings.chat.begin(chatOf(quiet.session),'REPLY begun by the Engine');
 await until(async()=>(await seen(b,quiet.conversation)).memory?.join('').includes('begun by the Engine'),'the Engine\'s own Turn to be heard');
 assert.equal((await seen(b,task)).turn,side.session);
 fake.settings.chat.holdBackground=false; await until(()=>fake.settings.chat.release('bg'),'the task to go on');
 await until(async()=>(await seen(b,task)).turn===null,'the task\'s end');
});

test('control of a Screen given back in the new process stays given back when the old one takes over again',async()=>{
 fake.settings.screens.set(profile,{running:true});
 const a=await web('owner'), b=await web('page'); let front=a.at;
 const screen=(/** @type {string} */ person)=>socketOf(()=>front,again=>`/api/display/ws?${new URLSearchParams({company,profile,person,...(again?{resume:'1'}:{})})}`);
 const mona=screen('Mona'); await until(()=>mona.said.some(line=>line.stream==='open'),'the Screen');
 mona.send({take:true}); await until(()=>mona.said.some(line=>line.control==='mine'),'control');
 assert.equal(await takeOver(b,a),'took'); front=b.at;
 await until(()=>mona.said.filter(line=>line.control==='mine').length===2,'control in the new process');
 mona.send({giveBack:true}); await until(()=>mona.said.some(line=>line.given),'control to go back'); mona.close();
 assert.equal(await takeOver(a,b),'took'); front=a.at;
 const omar=screen('Omar'); await until(()=>omar.said.some(line=>line.control),'who controls it');
 assert.equal(omar.said.find(line=>line.control).control,'agent','nobody is waited for');
 omar.send({take:true}); await until(()=>omar.said.some(line=>line.control==='mine'),'the next person to take it');
});

test('a third process takes over from the second: when it dies one process holds, never two',async()=>{
 const a=await web('owner'), b=await web('page'), c=await web('page');
 const on=await sends(a,'DELAY 1\nREPLY still one');
 assert.equal(await takeOver(b,a),'took'); assert.equal(await takeOver(c,b),'took');
 // The first still reaches the holder, through the second.
 const through=await sends(a,'through two\nREPLY yes'); assert.equal(promptsOf(through.session).length,1);
 assert.equal((await seen(c,through.conversation)).phase,'holder');
 await c.stop('SIGKILL');
 await until(async()=>(await seen(b)).phase==='holder','the second to take back');
 // Longer than the first would take to look, had it still been waiting.
 await new Promise(resolve=>setTimeout(resolve,700));
 assert.equal((await seen(a)).phase,'follower');
 assert.equal(await act(a,'stop',{conversation:on.conversation,turn:on.turn}),'stopped');
});

test('a record that is never taken in time leaves both as they were, with what came due meanwhile done once',async()=>{
 const slow=await web('owner',{lease:1}), b=await web('page',{tries:2,pause:20});
 const on=await sends(slow,'DELAY 1\nREPLY here');
 assert.equal((await ask(b,{ask:'take',from:slow.at,me:b.at})).body.outcome,'busy');
 assert.deepEqual([(await seen(slow)).phase,(await seen(b)).phase],['holder','page']);
 assert.equal(await act(slow,'stop',{conversation:on.conversation,turn:on.turn}),'stopped');
 oneActor(on.session,0);
 // A retry whose time comes while nobody acts is sent once the promise ran out.
 const a=await web('owner',{lease:2600});
 const limited=await sends(a,'LIMIT 1\nREPLY after the wait');
 await until(async()=>(await seen(a,limited.conversation)).memory?.includes('end'),'the limit');
 assert.equal((await ask(a,{ask:'give',id:'never',to:b.at})).status,200);
 await until(()=>fake.settings.sessions.get(limited.session).messages.some(row=>row.role==='assistant'&&row.content==='after the wait'),'the retry');
 oneActor(limited.session,0);
});

test('a write whose page left while it waited holds up no later takeover, and a socket\'s path names no other host',async()=>{
 const a=await web('owner',{lease:300}), b=await web('page');
 assert.equal((await ask(a,{ask:'give',id:'x',to:b.at})).status,200);
 const left=new AbortController(); const waiting=fetch(`${a.at}/api/conversation-send`,{method:'POST',body:'{}',signal:left.signal}).catch(()=>null);
 await new Promise(resolve=>setTimeout(resolve,50)); left.abort(); await waiting;
 await until(async()=>(await seen(a)).phase==='holder','it to hold again');
 assert.equal(await takeOver(b,a),'took');
 // Another server of the machine, as an install's network has: never reached by what a client writes in a path.
 let reached=0; const {createServer}=await import('node:http'); const other=createServer(); other.on('upgrade',(_request,socket)=>{ reached++; socket.destroy(); });
 await new Promise(resolve=>other.listen(0,'127.0.0.1',()=>resolve(undefined)));
 const {connect}=await import('node:net'); const target=`127.0.0.1:${/** @type {any} */(other.address()).port}`;
 for(const path of [`//${target}/x`,`/\\${target}/x`,`http://${target}/x`]) await new Promise(resolve=>{
  const socket=connect(Number(new URL(a.at).port),'127.0.0.1',()=>socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`));
  socket.on('error',()=>{}); socket.on('data',()=>{}); socket.on('close',()=>resolve(undefined)); setTimeout(()=>socket.destroy(),1500);
 });
 other.close(); assert.equal(reached,0);
});

/** A page's socket, opened again at once when it is told that another process holds.
 * @param {()=>string} at @param {(again:boolean)=>string} path */
function socketOf(at,path) {
 const said=/** @type {any[]} */([]); const closes=/** @type {number[]} */([]); let ws=/** @type {WebSocket|null} */(null); let over=false; let cut=0; let longest=0;
 const connect=(again=false)=>{
  const mine=ws=new WebSocket(`${at().replace('http','ws')}${path(again)}`);
  mine.on('message',(data,binary)=>{ if(cut) { longest=Math.max(longest,performance.now()-cut); cut=0; } if(!binary) said.push(JSON.parse(String(data))); });
  mine.on('error',()=>{});
  mine.on('close',code=>{ if(over) return; closes.push(code); cut=performance.now(); connect(true); });
 };
 connect(); open.add(()=>{ over=true; ws?.terminate(); });
 return {said,closes,longest:()=>longest,send:(/** @type {object} */ message)=>ws?.send(JSON.stringify(message)),close:()=>{ over=true; ws?.terminate(); }};
}
test('a Screen, a board and a Team chat go on in the new process, each with one owner, and control of a Screen stays the person\'s',async t=>{
 fake.settings.screens.set(profile,{running:true});
 const a=await web('owner'), b=await web('page');
 let front=a.at;
 const screen=(/** @type {string} */ person)=>socketOf(()=>front,again=>`/api/display/ws?${new URLSearchParams({company,profile,person,...(again?{resume:'1'}:{})})}`);
 const mona=screen('Mona'); await until(()=>mona.said.some(line=>line.stream==='open'),'the Screen');
 mona.send({take:true}); await until(()=>mona.said.some(line=>line.control==='mine'),'control');
 const omar=screen('Omar'); await until(()=>omar.said.some(line=>line.control==='other'),'the other person to be told');
 const board=socketOf(()=>front,()=>`/api/board/events?company=${company}`); await until(()=>board.said.some(line=>line.stream==='open'),'the board');
 // The Team chat's Turn, with its Steps, watched by one page.
 const made=await fetch(`${fake.address}/p/${profile}/api/sessions`,{method:'POST',headers:{authorization:`Bearer ${fake.settings.key}`,'content-type':'application/json'},body:JSON.stringify({title:'Bot Chat'})});
 const chat=(await made.json()).session.id; fake.settings.botChats.set(profile,{id:chat,title:'Bot Chat'}); fake.settings.chat.watch.trim(chat,false); fake.settings.chat.watch.keep(chat,false);
 fake.settings.liveHold=true; fake.settings.liveSteps=()=>[{tool:'skills_list'}];
 const team=page(()=>front,`/api/team-chat-live?${new URLSearchParams({company,agent,profile})}`);
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'the watch');
 const started=await (await fetch(`${fake.address}/p/${profile}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${fake.settings.key}`,'content-type':'application/json'},body:JSON.stringify({input:'Message from Mona: list.\nREPLY listed by the team',session_id:chat})})).json();
 await until(()=>team.drawn.runs.length,'the Team chat\'s Turn');

 const heard=[mona,omar,board].map(each=>each.said.length);
 assert.equal(await takeOver(b,a),'took'); front=b.at;
 await until(()=>mona.said.slice(heard[0]).some(line=>line.stream==='open'),'the Screen again');
 await until(()=>omar.said.slice(heard[1]).length,'the other person to be told again');
 await until(()=>board.said.slice(heard[2]).some(line=>line.stream==='open'),'the board again');
 assert.deepEqual([mona.closes,omar.closes,board.closes],[[1012],[1012],[1012]]);
 assert.deepEqual(mona.said.slice(heard[0]).filter(line=>'control' in line).map(line=>line.control),['mine'],'control was the person\'s all along');
 assert.deepEqual([...new Set(omar.said.slice(heard[1]).filter(line=>'control' in line).map(line=>`${line.control} ${line.by}`))],['other Mona']);
 // Neither process wrote that control was given back or taken again.
 assert.deepEqual([a,b].map(each=>each.said.join('').match(/log \w+/g)??[]),[['log taken'],[]]);
 await until(()=>fake.settings.chat.watch.watchers(chat)===1,'one watch on the Team chat');
 await until(async()=>(await seen(a)).watches===0&&(await seen(b)).watches===1,'the watch in the new process alone');
 fake.settings.liveHold=false; fake.settings.release(started.run_id);
 await until(()=>team.drawn.ends.length,'the Team chat\'s Turn to end');
 assert.ok(team.drawn.reply.endsWith('listed by the team')&&team.drawn.reply.split('listed').length===2,team.drawn.reply); assert.equal(new Set(team.drawn.runs).size,1); assert.equal(team.drawn.ends[0].outcome,undefined,'it ended well');
 const waits={'watching a Screen':mona.longest(),'following a board':board.longest(),'reading a Team chat':team.drawn.longest};
 for(const [journey,ms] of Object.entries(waits)) { t.diagnostic(`${journey}: back after ${Math.round(ms)} ms`); assert.ok(ms>0&&ms<2000,`${journey} waited ${ms} ms`); }
});

test('what a process that gave passes on is opened again at the one that serves once the route is written, whichever way the pages went (#5906)',async()=>{
 const {request}=await import('node:http');
 // One connection for each request, as the gateway opens them: what stays open is what is counted.
 const asked=(/** @type {Web} */ of,/** @type {string} */ path,method='GET')=>{
  const got={text:'',over:false,cut:false}; const out=request(`${of.at}${path}`,{method,agent:false});
  const answered=new Promise(resolve=>out.once('response',answer=>{ answer.setEncoding('utf8'); answer.on('data',part=>{ got.text+=part; }); answer.once('end',()=>{ got.over=true; }); answer.once('aborted',()=>{ got.cut=true; }); resolve(answer.statusCode); }));
  out.on('error',()=>{ got.cut=true; }); open.add(()=>out.destroy());
  return {got,out,answered};
 };
 const held=async(/** @type {Web} */ of)=>{ const one=asked(of,'/open'); one.out.end(); await until(()=>one.got.over,'the count'); return JSON.parse(one.got.text).open; };
 const a=await web('owner'), b=await web('page');
 const on=await sends(a,'PARTIAL Begun, \nHOLD\nREPLY ended.');
 const live=`/api/conversation-live?${new URLSearchParams({company,agent,profile,...on})}`;
 // Forward, the version before gave; then back, the new one did.
 for(const [gave,serves] of [[a,b],[b,a]]) {
  assert.equal(await takeOver(serves,gave),'took');
  // Between the takeover and the route the gateway still sends people to the one that gave.
  const read=asked(gave,live); read.out.end(); assert.equal(await read.answered,200);
  let front=gave.at; const board=socketOf(()=>front,()=>`/api/board/events?company=${company}`); await until(()=>board.said.some(line=>line.stream==='open'),'the board');
  const page=new WebSocket(`${gave.at.replace('http','ws')}/api/page-open?dpl=g1`); open.add(()=>page.terminate()); await new Promise(resolve=>page.once('open',resolve));
  const write=asked(gave,'/api/conversation-looking','POST'); write.out.write('{"person":"p",');
  await until(async()=>await held(gave)===4,'all four to be held');
  front=serves.at; assert.deepEqual(await ask(gave,{ask:'routed'}),{status:200,body:{ended:2}});
  await until(()=>read.got.over,'the live read to end'); assert.ok(read.got.text.endsWith('\n{"moved":true}\n')||read.got.text==='{"moved":true}\n',read.got.text);
  await until(()=>board.said.filter(line=>line.stream==='open').length===2,'the board at the serving one'); assert.deepEqual(board.closes,[1012]);
  write.out.end('"at":"x"}'); assert.equal(await write.answered,200); await until(()=>write.got.over,'the write to be answered'); assert.deepEqual([write.got.text,write.got.cut],['{}',false]);
  await until(async()=>await held(gave)===1,'the page\'s own socket alone',3000); assert.equal(page.readyState,WebSocket.OPEN);
  // Said again each minute, it finds nothing; a caller without the key ends nothing.
  assert.deepEqual((await ask(gave,{ask:'routed'})).body,{ended:0}); assert.equal((await ask(gave,{ask:'routed'},'x')).status,403);
  page.close(); board.close();
 }
 await release(on.session);
});

// Two versions of gtmworks beside each other (#4495, ADR 0088): each process in a container of its own, which Docker starts
// again when it dies, with a file that says what it is (lib/web-place.mjs).
/** @param {import('node:test').TestContext} t */
function containers(t) {
 const folder=mkdtempSync(join(tmpdir(),'web-place-')); t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const file=(/** @type {string} */ name)=>join(folder,name);
 return {
  place:(/** @type {string} */ name)=>{ try { return readFileSync(file(name),'utf8'); } catch { return ''; } },
  put:(/** @type {string} */ name,/** @type {string} */ text)=>writeFileSync(file(name),text),
  /** Its first start on a port Docker gives, or a later one on the port it had. @param {string} name @param {Web} [before] */
  start:(name,before)=>web('owner',{},{GTMWORKS_WEB_PLACE:file(name),PLAN_BOARD_ADDRESS:'http://plan-board:8080',PLAN_BOARD_KEY:'a'.repeat(64),...before?{TAKEOVER_PORT:new URL(before.at).port}:{}}),
 };
}
const phases=async(/** @type {Web[]} */ ...webs)=>Promise.all(webs.map(async one=>(await ask(one,{ask:'state'})).body.phase));

test('a new version checked in private passes on what is the holder\'s, and each version reaches its own Plan board (#4495)',async t=>{
 const at=containers(t);
 const a=await at.start('a');
 assert.deepEqual((await ask(a,{ask:'place',planBoard:'http://board-1:8080'})).body.place,{planBoard:'http://board-1:8080'});
 at.put('b',`role=page\nholder=${a.at}\nplan-board=http://board-2:8080\n`);
 const b=await at.start('b');
 assert.deepEqual(await phases(a,b),['holder','page']);
 // An Engine that asks for the app by its name may reach either: the holder answers.
 const on=await sends(b,'REPLY through the new one');
 await until(async()=>(await seen(a,on.conversation)).turn===null,'the Turn to end where it is held');
 assert.equal((await seen(b,on.conversation)).memory,null,'the new one held nothing');
 const board=async(/** @type {Web} */ of,path='api/boards')=>(await fetch(`${of.at}/c/acme/plan/addon/${path}`)).json();
 assert.deepEqual([await board(a),await board(b)],[{by:'holder',addon:'http://board-1:8080'},{by:'page',addon:'http://board-2:8080'}]);
 // The host's private check, which has the install's key, is answered by the new one itself, and only until it holds.
 const who=async(/** @type {Web} */ of,/** @type {string|null} */ key)=>(await (await fetch(`${of.at}/api/who`,{headers:key?{[privateHeader]:key}:{}})).json()).by;
 const key=String(await ownerKey());
 assert.deepEqual([await who(b,null),await who(b,'x'),await who(b,key)],['holder','holder','page']);
 // Once the old one gave, its pages' boards are read and written where every live change is; its files stay its own.
 assert.equal(await takeOver(b,a),'took');
 assert.deepEqual([await who(a,key),await who(b,key)],['holder','holder'],'one that gave answers nothing of the holder\'s, whoever asks');
 assert.deepEqual([await board(a),await board(a,'assets/0123456789abcdef/page/x.js')],[{by:'holder',addon:'http://board-2:8080'},{by:'follower',addon:'http://board-1:8080'}]);
 // A screen's read and an action of the Device app stay with the process whose files asked, as its pages do (#5783).
 for(const path of ['screens/conversations','actions/archiveConversations']) assert.deepEqual(await (await fetch(`${a.at}/api/${path}`)).json(),{by:'follower'},path);
 // The old one gone for good, the new one forgets it and calls the Plan board by the install's own name again.
 await ask(b,{ask:'settled'});
 assert.deepEqual([at.place('b'),await board(b)],['role=owner\n',{by:'holder',addon:'http://plan-board:8080'}]);
 assert.equal((await ask(b,{ask:'place',planBoard:'http://evil.example/x?y'})).body.place.planBoard,undefined,'only an address of the install\'s network');
});

test('a web process Docker starts again is never a second holder (#4495)',async t=>{
 const at=containers(t);
 const a=await at.start('a');
 at.put('b',`role=page\nholder=${a.at}\n`);
 let b=await at.start('b');
 assert.equal(await takeOver(b,a),'took');
 assert.deepEqual([at.place('a'),at.place('b')],[`role=page\nholder=${b.at}\n`,`role=owner\nfrom=${a.at}\n`]);
 // The new one dies and is started again at once: the old one takes back, and only one holds at any look.
 await b.stop('SIGKILL');
 b=await at.start('b',b);
 let held=0;
 await until(async()=>{ const now=await phases(a,b); assert.ok(now.filter(one=>one==='holder').length<2,now.join()); held+=Number(now[0]==='holder'); return held>5; },'the old one to hold again');
 assert.deepEqual(await phases(a,b),['holder','page']);
 // It takes over again, and the old one is started again: it follows nothing and holds nothing.
 assert.equal(await takeOver(b,a),'took');
 await a.stop('SIGKILL');
 const again=await at.start('a',a);
 assert.deepEqual(await phases(again,b),['page','holder']);
 // Both at once, as a server that restarts: the one that took over holds.
 await Promise.all([again.stop('SIGKILL'),b.stop('SIGKILL')]);
 const [first,second]=await Promise.all([at.start('a',a),at.start('b',b)]);
 assert.deepEqual(await phases(first,second),['page','holder']);
});
