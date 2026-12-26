import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fakeHermes } from './fake-hermes.mjs';
import { callLimit, engineDashboardRequest, engineRequest, EngineFailure, forgetListeners, listenerHealth } from '../lib/engine/transport.mjs';
import { hermesEngine } from '../lib/engine/contract.mjs';
import { startRun } from '../lib/engine/runs.mjs';
import { engineOf, enginePass } from '../lib/company-engine.mjs';

// The one transport to an Engine (ADR 0031, #781), driven against the Hermes wire fake as the driver drives it.
beforeEach(()=>forgetListeners());
const connection=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const failureOf=async call=>{ try { await call; } catch(error) { return error; } assert.fail('the call answered'); };
// A listener of our own that can stop and start again on the same port, counting the connections it took.
async function listener() {
 const state={connections:0};
 const server=createServer((request,response)=>{ state.connections++; response.end('{}'); });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=/** @type {any} */(server.address()).port;
 return {state,address:`http://127.0.0.1:${port}`,
  stop:()=>new Promise(resolve=>{ server.closeAllConnections(); server.close(resolve); }),
  start:()=>new Promise(resolve=>server.listen(port,'127.0.0.1',resolve))};
}

test('with twenty calls started at once, one listener never has more than the limit open', async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.answerDelay=80;
  const engine=hermesEngine(connection(fake));
  const reads=await Promise.all(Array.from({length:20},(_,at)=>engine.read(`run_missing_${at}`)));
  assert.equal(reads.length,20);
  assert.ok(fake.settings.openAtMost<=callLimit,`at most ${callLimit} open at once, saw ${fake.settings.openAtMost}`);
  assert.ok(fake.settings.openAtMost>1,'calls still run side by side');
  assert.equal(fake.settings.requests.length,20,'every call is made, in its turn');
 } finally { await fake.close(); }
});

// A listener of our own that answers after `delay`, noting when each request arrived.
async function slowListener() {
 const state={delay:0,arrivals:/** @type {number[]} */([])};
 const server=createServer((request,response)=>{ state.arrivals.push(Date.now()); setTimeout(()=>{ if(!response.destroyed) response.end('{}'); },state.delay); });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {state,address:`http://127.0.0.1:${/** @type {any} */(server.address()).port}`,close:()=>new Promise(resolve=>{ server.closeAllConnections(); server.close(resolve); })};
}
// Makes the slow listener time out one call that reached it, and returns that call's failure. The call's deadline,
// `reachesListener`, is long enough for the request to arrive on a busy runner: at 50 ms it could time out before the
// listener's handler saw it, and a test counting arrivals then counted none (#2907). The listener answers after 5 s,
// well past that deadline, so the call still times out; the listener stays slow until a test sets its delay again.
const reachesListener=400;
const timeOutOnce=(engine,at)=>{ engine.state.delay=5000; return failureOf(engineRequest(at,{path:'/health',deadline:reachesListener})); };
const stateLines=logged=>logged.mock.calls.map(call=>JSON.parse(String(call.arguments[0]))).filter(line=>line.event==='engine_state').map(({state,cause,listener})=>[state,cause,listener]);

test('a listener that timed out is asked less often by every caller until it answers, and one answer restores it', async()=>{
 const engine=await slowListener();
 const logged=mock.method(console,'log',()=>{});
 // Each wait is measured from the moment its call's deadline ended, noted by the first listener on that deadline, which
 // runs before the transport's own: the transport begins the wait after that, in the same turn. A time read once the
 // test's await resumed is late by however long a busy runner took, and one read before the call is early by however
 // late its deadline fired: either let a wrong wait pass or a right one fail (#3642).
 const timeout=AbortSignal.timeout;
 const deadlineEnded=/** @type {Record<number,number>} */({});
 const deadlines=mock.method(AbortSignal,'timeout',ms=>{ const signal=timeout.call(AbortSignal,ms); signal.addEventListener('abort',()=>{ deadlineEnded[ms]??=Date.now(); }); return signal; });
 try {
  const at={address:engine.address,key:'k'}; const other={address:engine.address,key:'another caller'};
  const late=await timeOutOnce(engine,at);
  assert.ok(late instanceof EngineFailure);
  assert.equal(late.cause,'timedOut');
  assert.equal(late.sent,true,'a request that timed out may have reached the Engine');
  assert.deepEqual(listenerHealth(at,'api'),{state:'slow',cause:'timedOut'});
  // Another caller whose deadline ends before the listener may be asked again fails at once, and sends nothing.
  const held=await failureOf(engineRequest(other,{path:'/health',deadline:100}));
  assert.equal(held.cause,'timedOut'); assert.equal(held.sent,false,'the request never left');
  assert.equal(deadlineEnded[100],undefined,'it did not wait out its deadline');
  assert.equal(engine.state.arrivals.length,1);
  // One whose deadline is longer is sent once the wait is over; it times out too, so the wait after it is longer.
  await failureOf(engineRequest(other,{path:'/health',deadline:700}));
  assert.equal(engine.state.arrivals.length,2);
  const firstWait=engine.state.arrivals[1]-deadlineEnded[reachesListener];
  assert.ok(firstWait>=250,`asked again after a wait, not at once (${firstWait} ms)`);
  // While slow, every caller's calls go one at a time, after the longer wait.
  engine.state.delay=200;
  const calls=Array.from({length:4},(_,n)=>engineRequest(n%2?at:other,{path:'/health',deadline:3000}));
  const answers=await Promise.all(calls);
  assert.ok(answers.every(answer=>answer.ok));
  const secondWait=engine.state.arrivals[2]-deadlineEnded[700];
  assert.ok(secondWait>=500,`the wait doubled (${secondWait} ms)`);
  // One answer restored it: the calls after the first went side by side, and the next call has no wait.
  assert.deepEqual(listenerHealth(at,'api'),{state:'answering',cause:null});
  assert.ok(engine.state.arrivals[5]-engine.state.arrivals[3]<200,'side by side once it answered, not each after the 200 ms the one before takes');
  const before=Date.now(); await engineRequest(at,{path:'/health',deadline:3000});
  assert.ok(engine.state.arrivals[6]-before<250,'no wait is held over once it answers: the shortest is 250 ms');
  assert.deepEqual(stateLines(logged),[['slow','timedOut','api'],['up',null,'api']],'one line for each change of state, from the transport alone');
 } finally { deadlines.mock.restore(); logged.mock.restore(); await engine.close(); }
});

test('a call that cannot wait out a slow listener fails at once, even behind a call that waits, and none is sent to time out', async()=>{
 const engine=await slowListener();
 const logged=mock.method(console,'log',()=>{});
 try {
  const at={address:engine.address,key:'k'};
  await timeOutOnce(engine,at);
  engine.state.delay=0;
  // One call waits out the 250 ms, holding the one turn a slow listener gives.
  const waiting=engineRequest(at,{path:'/health',deadline:3000});
  let waited=false; void waiting.then(()=>{ waited=true; });
  // Another, whose deadline would leave too little for the wire after that wait, does not queue behind it.
  const short=await failureOf(engineRequest(at,{path:'/health',deadline:400}));
  assert.equal(short.cause,'timedOut'); assert.equal(short.sent,false);
  assert.ok(!waited,'it failed at once, before the wait was over');
  assert.equal((await waiting).status,200);
  assert.equal(engine.state.arrivals.length,2,'the short call was never sent');
 } finally { logged.mock.restore(); await engine.close(); }
});

test('a Run\'s start and what a person tells a Run are sent at their turn without the slow wait, and a read still waits', async()=>{
 const engine=await slowListener();
 const logged=mock.method(console,'log',()=>{});
 try {
  const at={address:engine.address,key:'k'};
  await timeOutOnce(engine,at);
  engine.state.delay=0;
  // The Run lifecycle holds its claim on the turn while it starts, so a start is never held behind the wait.
  const began=Date.now();
  const started=await startRun({...at,profile:'default',input:'hi',sessionKey:'c',idempotencyKey:'i'});
  assert.equal(engine.state.arrivals.length,2,'it reached the Engine');
  assert.ok(engine.state.arrivals[1]-began<250,`the start went without the 250 ms wait (${engine.state.arrivals[1]-began} ms)`);
  assert.notDeepEqual(started,{state:'notReached'});
  // It answered, so the listener answers again and nothing waits.
  assert.deepEqual(listenerHealth(at,'api'),{state:'answering',cause:null});
  // Slow again: a read waits out the wait, as before.
  await timeOutOnce(engine,at);
  engine.state.delay=0;
  const read=Date.now(); await engineRequest(at,{path:'/health',deadline:3000});
  assert.ok(Date.now()-read>=200,`the read waited (${Date.now()-read} ms)`);
 } finally { logged.mock.restore(); await engine.close(); }
});

// #3266: an app's connection test waits on the app's own server (15 to 25 s on production), and the plugin's batch of
// read routes waits on the plugin's own gate: neither says the listener stopped answering. Asked `apart`, such a call
// holds none of the listener's places, waits on no slow wait, and its timeout leaves the listener answering, so a Settings
// part's reads beside it are never held to one at a time and never run out at their 5 s deadline waiting for a turn.
test('a call asked apart (an app\'s test, the batch of reads) that times out leaves the listener answering, and holds none of its places', async()=>{
 const engine=await slowListener();
 const logged=mock.method(console,'log',()=>{});
 try {
  const at={address:engine.address,key:'k'};
  engine.state.delay=5000;
  const test=await failureOf(engineRequest(at,{listener:'api',path:'/test',method:'POST',deadline:reachesListener,apart:true}));
  assert.equal(test.cause,'timedOut');
  assert.deepEqual(listenerHealth(at,'api'),{state:'answering',cause:null},'a test that ran out of time says nothing of the listener');
  assert.deepEqual(stateLines(logged),[],'no state line');
  // While callLimit calls apart are open and waiting on their apps, a read is still sent at once and answered.
  const arrived=engine.state.arrivals.length;
  const tests=Array.from({length:callLimit},()=>engineRequest(at,{path:'/test',method:'POST',deadline:1500,apart:true}).catch(error=>error));
  // The read is sent once every call apart has reached the Engine and is waiting there, so it is sent beside them all.
  for(const until=Date.now()+1000; engine.state.arrivals.length<arrived+callLimit;) {
   assert.ok(Date.now()<until,`every call apart reached the Engine (${engine.state.arrivals.length-arrived} of ${callLimit})`);
   await new Promise(resolve=>setTimeout(resolve,5));
  }
  const sentBefore=engine.state.arrivals.length;
  engine.state.delay=0;
  let ended=0; for(const one of tests) void one.then(()=>{ ended++; });
  const read=await engineRequest(at,{path:'/api/config',deadline:1000});
  assert.equal(read.status,200);
  assert.equal(ended,0,'the read waited on no test');
  assert.equal(engine.state.arrivals.length,sentBefore+1);
  await Promise.all(tests);
  assert.deepEqual(listenerHealth(at,'api'),{state:'answering',cause:null});
 } finally { logged.mock.restore(); await engine.close(); }
});

test('a listener nothing connects to is down, asked one call at a time by every caller, and back the moment it answers', async()=>{
 const engine=await listener();
 const logged=mock.method(console,'log',()=>{});
 try {
  const at={address:engine.address,key:'k',profile:'default'};
  await engine.stop();
  const refused=await failureOf(engineRequest(at,{path:'/health'}));
  assert.equal(refused.cause,'refused');
  assert.equal(refused.sent,false,'nothing connected, so nothing reached the Engine');
  assert.deepEqual(listenerHealth(at,'api'),{state:'down',cause:'refused'});
  assert.deepEqual(await startRun({...at,profile:'default',input:'hi',sessionKey:'c',idempotencyKey:'i'}),{state:'notReached'},'a Run start nothing connected to is not reached (#413)');
  assert.deepEqual(stateLines(logged),[['down','refused','api']],'one log line for the change, none for the same state again');
  // It comes back: the very next call reaches it, with no wait held over from the outage, and restores it.
  await engine.start();
  const answered=await engineRequest(at,{path:'/health'});
  assert.equal(answered.status,200);
  assert.equal(engine.state.connections,1);
  assert.deepEqual(listenerHealth(at,'api'),{state:'answering',cause:null});
  assert.deepEqual(stateLines(logged),[['down','refused','api'],['up',null,'api']]);
 } finally { logged.mock.restore(); await engine.stop(); }
 // An address gtmworks never calls is refused before anything is sent.
 const outside=await failureOf(engineRequest({address:'http://8.8.8.8:8642',key:'k'},{path:'/health'}));
 assert.equal(outside.cause,'notAllowed'); assert.equal(outside.sent,false);
});

// The build bundles the transport into more than one chunk, and one web process runs the copies side by side (#5292).
test('two copies of the transport in one process share a listener\'s call limit and its health', async()=>{
 const second='../lib/engine/transport.mjs?second-copy';
 const other=await import(second);
 assert.notEqual(other.engineRequest,engineRequest,'the two are copies of their own');
 const fake=await fakeHermes(); const engine=await listener();
 const logged=mock.method(console,'log',()=>{});
 try {
  fake.settings.answerDelay=80;
  const busy={address:fake.address,key:'test-only-key'};
  const answers=await Promise.all(Array.from({length:20},(_,at)=>(at%2?engineRequest:other.engineRequest)(busy,{path:'/health'})));
  assert.equal(answers.length,20,'a call one copy holds back is let through when the other\'s ends');
  assert.ok(fake.settings.openAtMost>1,'calls still run side by side');
  assert.ok(fake.settings.openAtMost<=callLimit,`at most ${callLimit} open at once from both copies, saw ${fake.settings.openAtMost}`);
  const at={address:engine.address,key:'k'};
  await engine.stop();
  await failureOf(engineRequest(at,{path:'/health'}));
  assert.deepEqual(other.listenerHealth(at,'api'),{state:'down',cause:'refused'},'down for the copy that made no call');
  await failureOf(other.engineRequest(at,{path:'/health'}));
  await engine.start();
  await other.engineRequest(at,{path:'/health'});
  assert.deepEqual(listenerHealth(at,'api'),{state:'answering',cause:null},'and back in both once one reached it');
  assert.deepEqual(stateLines(logged),[['down','refused','api'],['up',null,'api']],'one line for each change, whichever copy saw it');
 } finally { logged.mock.restore(); await engine.stop(); await fake.close(); }
});

test('an outcome that got no answer keeps its cause beside its state, without changing its shape', async()=>{
 const closed=await listener(); const address=closed.address; await closed.stop();
 const quiet=mock.method(console,'log',()=>{});
 try {
  const read=await hermesEngine({address,key:'k',profile:'default'}).read('run_1');
  assert.equal(read.state,'unreachable');
  const raw=await import('../lib/engine/runs.mjs').then(driver=>driver.readRun({address,key:'k',profile:'default',run:'run_1'}));
  assert.deepEqual(raw,{status:'unreachable',output:null,session:null,usage:null});
  assert.equal(/** @type {any} */(raw).cause,'refused');
 } finally { quiet.mock.restore(); }
});

// The build bundles the transport more than once, and one process runs the copies side by side (#5290).
test('a failure one copy of the transport throws keeps its cause in another copy', async()=>{
 const second='../lib/engine/transport.mjs?another-copy';
 const other=await import(second);
 assert.notEqual(other.engineRequest,engineRequest,'the two are copies of their own');
 const gone=createServer(); await new Promise(resolve=>gone.listen(0,'127.0.0.1',resolve));
 const address=`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */(gone.address()).port}`;
 await new Promise(resolve=>gone.close(resolve));
 const error=await engineRequest({address,key:'k'},{path:'/x'}).then(()=>null,failure=>failure);
 assert.ok(error instanceof other.EngineFailure,'the class every copy checks');
 assert.equal(other.failureCause(error),'refused');
 assert.equal(other.withCause({state:'unreachable'},error).cause,'refused');
});

test('one worker pass reads a Company\'s Engine record once, and the next pass reads it again', async()=>{
 let reads=0;
 const db={from:table=>({select:()=>({eq:()=>({maybeSingle:async()=>{ if(table==='companies') reads++; return {data:null,error:null}; }})})})};
 await enginePass(async()=>{ await engineOf('c1',db); await engineOf('c1',db); await new Promise(resolve=>setTimeout(resolve,10)); await engineOf('c1',db); });
 assert.equal(reads,1);
 await enginePass(async()=>{ await engineOf('c1',db); });
 assert.equal(reads,2);
});

test('no module outside the transport makes a request to an Engine', ()=>{
 // Every request to an Engine goes through lib/engine/transport.mjs: the driver's modules call no fetch and open no
 // socket of their own, and only the transport knows where the two listeners are.
 const files=[];
 const walk=dir=>{ for(const name of readdirSync(dir)) { const path=join(dir,name); if(statSync(path).isDirectory()) { if(name!=='node_modules') walk(path); } else if(/\.(mjs|ts|tsx)$/.test(name)&&!name.endsWith('.d.mts')) files.push(path); } };
 for(const dir of ['app','lib','worker','components']) walk(dir);
 files.push('proxy.ts','instrumentation.ts');
 const offenders=[];
 for(const path of files) {
  if(path===join('lib','engine','transport.mjs')) continue;
  const text=readFileSync(path,'utf8');
  // A request of its own is banned in the driver's modules and in a module named after them (lib/engine…, lib/hermes…);
  // naming a listener's port is banned everywhere except the driver's own folder, and the separator keeps a module merely
  // named lib/engine-targets.mjs or lib/hermes-targets.mjs outside it.
  const engineNamed=path.startsWith(join('lib','engine'))||/^lib[/\\]hermes/.test(path);
  const driver=path.startsWith(join('lib','engine')+sep);
  if(engineNamed&&/\bfetch\(|new WebSocket\(/.test(text)) offenders.push(`${path}: a request of its own`);
  if(/url\.port\s*=\s*'9119'|\b9119\b|\b8642\b|\/v1\/runs['`/]|managementRoot\(/.test(text)&&!driver) offenders.push(`${path}: an Engine listener's address`);
 }
 assert.deepEqual(offenders,[]);
});

test('nothing outside the handle imports the driver', ()=>{
 // The handle (lib/engine/handle.mjs) is the one way in (ADR 0009, #784): the app, the library and the worker import
 // it alone from lib/engine/; a type may be named from a driver module, since it makes no call. The install proof's
 // scripts are the other reader of the driver, as the ADR says.
 const files=[];
 const walk=dir=>{ for(const name of readdirSync(dir)) { const path=join(dir,name); if(statSync(path).isDirectory()) { if(name!=='node_modules') walk(path); } else if(/\.(mjs|ts|tsx|mts)$/.test(name)) files.push(path); } };
 for(const dir of ['app','lib','worker','components']) walk(dir);
 const offenders=[];
 for(const path of files) {
  if(path.startsWith(join('lib','engine')+'/')) continue;
  for(const [line] of readFileSync(path,'utf8').matchAll(/^import (?!type )[^\n]*from '[^']*engine\/(?!handle\.mjs')[a-z-]+\.mjs';$/gm)) offenders.push(`${path}: ${line}`);
 }
 assert.deepEqual(offenders,[]);
});

// #2499: the dashboard's request takes a connection of its own each time. A kept connection the Engine had just closed (it
// closes an idle one after a few seconds, and all of them when it restarts) failed the next request as a reset, which the
// gate answered with its 503 for a request the Engine would have answered.
test('each request of the dashboard opens its own connection, so one the Engine closed is never reused',async()=>{
 let connections=0;
 const server=createServer((request,response)=>{ response.end('{}'); });
 server.on('connection',()=>{ connections++; });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=`http://127.0.0.1:${/** @type {any} */(server.address()).port}`;
 try {
  const asked={connection:{address,managementAddress:address,key:'test-only-key'}};
  for(let again=0;again<3;again++) {
   const answer=await engineDashboardRequest(asked.connection,{method:'GET',path:'/api/status',headers:{}});
   answer.resume(); await new Promise(resolve=>answer.on('end',resolve));
   assert.equal(answer.statusCode,200);
  }
  assert.equal(connections,3,'a connection for each request, none kept to be found closed');
 } finally { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
});
