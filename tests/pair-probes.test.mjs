// The pair proof's probes on a thread of their own (#3687): the proof's own work (a browser, a log read, its evidence)
// can hold its event loop, and a probe sharing that loop was sent late and its answer read late, so the proof counted
// its own pause as the install's wait. These probe a local server while the test's own thread is held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import { paced, probeThread } from '../scripts/pair-probes.mjs';
import { blindness, overlapIn, probedAtCadence } from '../scripts/pair-handoff-verdict.mjs';

// A failed test's thread or server would keep this file running, so each is ended with its test.
const probing=(/** @type {import('node:test').TestContext} */ t,/** @type {Parameters<typeof probeThread>} */ ...asked)=>{ const probes=probeThread(...asked); t.after(()=>probes.stop()); return probes; };
const serve=async(/** @type {import('node:test').TestContext} */ t,/** @type {import('node:http').RequestListener} */ handler)=>{ const server=createServer(handler); t.after(()=>{ server.close(); }); await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(null))); return {server,origin:`http://127.0.0.1:${server.address().port}`}; };
const page=(request,response)=>{
 const url=new URL(request.url,'http://x');
 if(url.pathname==='/sign-in') { response.setHeader('x-pair-request','r-1'); response.end(`<html data-dpl-id="${request.headers.cookie?'none':'build-b'}"></html>\n`); return; }
 if(url.pathname==='/cut') { response.end('<html data-dpl-id="build-a"><main>'); return; }
 if(url.pathname==='/api/health') { response.end('{}'); return; }
 if(url.pathname==='/api/me') { response.setHeader('content-type','application/json'); response.end(JSON.stringify({role:request.headers.cookie==='m=1'?'contributor':'viewer'})); return; }
 if(url.pathname==='/b/7') { response.end('<main data-board="7" data-plan-board-version="1.2.0">'); return; }
 response.statusCode=404; response.end();
};

/** A server on a thread of its own, which answers while the test's thread is held; `asked[0]` counts its requests. */
const serveApart=async(/** @type {import('node:test').TestContext} */ t)=>{
 const asked=new Int32Array(new SharedArrayBuffer(4));
 const worker=new Worker(`const {parentPort,workerData}=require('node:worker_threads');
  const server=require('node:http').createServer((q,a)=>{ Atomics.add(workerData,0,1); Atomics.notify(workerData,0); a.end('{}'); }).listen(0,'127.0.0.1',()=>parentPort.postMessage(server.address().port));`,{eval:true,workerData:asked});
 t.after(()=>worker.terminate());
 const port=await new Promise((resolve,reject)=>{ worker.once('message',resolve); worker.once('error',reject); });
 return {origin:`http://127.0.0.1:${port}`,asked};
};
// The thread starts when the runner lets it, so a test waits for what the thread sent, never for a fixed time (#4106).
const until=async(/** @type {() => boolean} */ check,/** @type {string} */ what)=>{
 const end=Date.now()+10_000;
 while(!check()) { if(Date.now()>end) assert.fail(`timed out waiting until ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
};

// What is proved is that the hold never reaches the probe, so the thread is held until the server has been asked twenty
// more times, not for a time, and nothing here is judged in milliseconds: how soon a busy machine runs a thread is the
// machine's, and a limit on it failed good pull requests in the merge queue (40.0 and 41.1 ms against 40). A probe that
// needed the held thread would never be sent; one whose answer waited for it would end after the hold. The pace itself is
// judged on a clock of its own, below.
test('a probe goes on being sent and read while the proof\'s own thread is held', async t => {
 const {origin,asked}=await serveApart(t);
 const started=performance.now();
 const now=()=>Math.round((performance.now()-started)*10)/10;
 const journeys={};
 const load=[];
 const probes=probing(t,{origin,cadence:50,clockBase:performance.timeOrigin+started,journeys,builds:{A:'build-a',B:null},load},[{name:'health',path:'/api/health',check:'ok'}]);
 await until(()=>journeys.health.length>=1,'the probe thread answered its first probe');
 const heldFrom=now(), wanted=Atomics.load(asked,0)+20;
 // The proof's thread held: `Atomics.wait` blocks it, so none of its timers, messages or answers are read.
 for(const end=performance.now()+10_000;Atomics.load(asked,0)<wanted;) { if(performance.now()>end) break; Atomics.wait(asked,0,Atomics.load(asked,0),1000); }
 const heldTo=now();
 assert.ok(Atomics.load(asked,0)>=wanted,`the probe was sent while the thread was held (${20-(wanted-Atomics.load(asked,0))} of 20 in ${heldTo-heldFrom} ms)`);
 await until(()=>load.length>=1,'the probe thread reported its own loop');
 await probes.stop();
 const samples=journeys.health;
 // One request at a time: the first of the twenty may have been sent before the hold, and the last answered after it.
 const during=samples.filter(sample=>sample.at>heldFrom&&sample.end<heldTo);
 assert.ok(during.length>=18,`each answer was read while the thread was held (${during.length} samples inside it)`);
 assert.ok(samples.every(sample=>sample.ok),'every probe is answered');
 // #3755: the thread reports its own loop every second, [at, interval, most, p99, mean delay ms, busy], and the main
 // thread's hold never reaches it: its longest delay is shorter than the hold.
 for(const [at,interval,most,,,busy] of load) { assert.ok(at>0&&interval>0,`since the report before it: ${interval}`); assert.ok(most===null||most<heldTo-heldFrom,`the probe thread was not held: ${most} ms of a hold of ${heldTo-heldFrom} ms`); assert.ok(busy>=0&&busy<=1); }
});

test('each journey keeps its own check, and the generation of a page by the builds the proof names, B named later', async t => {
 let signInAnswered=0;
 const {origin}=await serve(t,(request,response)=>{ page(request,response); if(new URL(request.url,'http://x').pathname==='/sign-in') signInAnswered++; });
 const journeys={};
 const probes=probing(t,{origin,cadence:20,clockBase:performance.timeOrigin,journeys,builds:{A:'build-a',B:null}},[
  {name:'signed-out page',path:'/sign-in',cookie:'',check:'visit'},
  {name:'stale cookie page',path:'/sign-in',cookie:'s=1',check:'visit'},
  {name:'cut page',path:'/cut',cookie:'',check:'visit'},
  {name:'Add-on API',path:'/api/me',cookie:'m=1',check:'member'},
  {name:'viewer API',path:'/api/me',cookie:'v=1',check:'member'},
  {name:'Plan board through the gate',path:'/b/7',cookie:'m=1',check:'board',board:'7'},
  {name:'missing board',path:'/b/8',cookie:'m=1',check:'board',board:'8'},
 ]);
 await until(()=>signInAnswered>=1&&journeys['signed-out page'].length>=1,'the server answered a sign-in visit before B is named');
 const answeredBefore=signInAnswered;
 probes.builds({A:'build-a',B:'build-b'});
 await until(()=>signInAnswered>answeredBefore&&journeys['signed-out page'].some(sample=>sample.ok&&sample.identity==='B'),'the server answered a sign-in visit after B is named');
 await probes.stop();
 await probes.stop();
 const visits=journeys['signed-out page'];
 assert.ok(visits.some(sample=>!sample.ok&&sample.identity===null),'a page naming no build the proof knows is no generation');
 assert.ok(visits.at(-1).ok&&visits.at(-1).identity==='B','once B is named its page is B\'s');
 // A visit keeps the gateway's id of its request, how much of the page came and whether it came to its end (#3672).
 assert.deepEqual([visits.at(-1).request,visits.at(-1).bytes,visits.at(-1).whole],['r-1',36,true]);
 assert.ok(journeys['cut page'].every(sample=>sample.identity==='A'&&sample.whole===false&&sample.request===null));
 assert.ok(journeys['stale cookie page'].every(sample=>!sample.ok&&sample.status===200));
 assert.ok(journeys['Add-on API'].every(sample=>sample.ok&&sample.status===200));
 assert.ok(journeys['Add-on API'].every(sample=>!('request' in sample)),'an answer in time keeps no id but a visit\'s');
 assert.ok(journeys['viewer API'].every(sample=>!sample.ok));
 assert.ok(journeys['Plan board through the gate'].every(sample=>sample.ok&&sample.addon==='1.2.0'));
 assert.ok(journeys['missing board'].every(sample=>!sample.ok&&sample.status===404));
 const count=visits.length;
 await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(visits.length,count,'a stopped probe sends nothing more');
});

test('a refused connection is a failed sample marked closed, and the probe goes on', async t => {
 const {server,origin}=await serve(t,page);
 await new Promise(resolve=>server.close(resolve));
 const journeys={};
 const probes=probing(t,{origin,cadence:30,clockBase:performance.timeOrigin,journeys,builds:{A:'a',B:null}},[{name:'health',path:'/api/health',check:'ok'}]);
 await until(()=>journeys.health.length>=3,'the probe went on to a third sample after its refused connections');
 await probes.stop();
 const samples=journeys.health;
 assert.ok(samples.every(sample=>sample.ok===false&&typeof sample.error==='string'&&typeof sample.closed==='boolean'));
 assert.match(samples[0].error,/ECONNREFUSED/);
});

/** A clock that moves only when nothing is left to run: each sleep ends at its own moment, or `late(at)` ms after it. */
function handClock(/** @type {(at:number)=>number} */ late=()=>0) {
 let time=0;
 /** @type {{at:number,wake:(value?:unknown)=>void}[]} */ let asleep=[];
 return {
  now:()=>time,
  sleep:(/** @type {number} */ ms)=>new Promise(wake=>asleep.push({at:time+ms+late(time+ms),wake})),
  until:async(/** @type {() => boolean} */ done)=>{
   for(;;) {
    await new Promise(resolve=>setImmediate(resolve));
    if(done()) return;
    asleep.sort((a,b)=>a.at-b.at);
    const next=asleep.shift();
    assert.ok(next,'something is asleep on the clock'); time=Math.max(time,next.at); next.wake();
   }
  },
 };
}
/** The probes' pace on that clock, their answers taking what `answers` says, until `enough`. */
const pacing=async(/** @type {number} */ inFlight,/** @type {Record<string,number>} */ answers,/** @type {(journeys:Record<string,any[]>)=>boolean} */ enough,/** @type {(at:number)=>number} */ late=()=>0)=>{
 const clock=handClock(late);
 /** @type {Record<string,any[]>} */ const journeys=Object.fromEntries(Object.keys(answers).map(name=>[name,[]]));
 let running=true, ended=false;
 const sent=paced(Object.keys(answers).map(name=>({name,path:'/',check:/** @type {const} */ ('ok')})),{cadence:50,inFlight},clock,()=>running,async journey=>{
  const sample={at:clock.now(),ok:true}; journeys[journey.name].push(sample);
  await clock.sleep(answers[journey.name]); Object.assign(sample,{end:clock.now()});
 }).then(()=>{ ended=true; });
 await clock.until(()=>enough(journeys)); running=false;
 await clock.until(()=>ended); await sent;
 return journeys;
};

// #3652: a page drawn in about 320 ms was sampled every 320 ms by a probe that waited for each answer before the next
// (#3527). The probe sends on time whatever an answer takes, each request judged on its own wait, at most `inFlight` of
// one journey at once; its broken twin, one request at a time, samples at the render's pace. Judged on a clock moved by
// hand, so "on time" is exact: on the machine's own, sends 64 ms apart on a busy one failed the 60 ms allowed.
test('a journey slower than the cadence is sampled on time by requests in flight at once, each with its own wait', async () => {
  const answers={'slow page':300,'quick page':5};
  const overlapping=await pacing(8,answers,journeys=>journeys['slow page'].length>=20);
  const slow=overlapping['slow page'];
  assert.deepEqual(slow.map(sample=>sample.at),slow.map((_,index)=>index*50),'each send is on its cadence, not at the answers\' pace');
  const window={from:slow[0].at,to:slow.at(-1).end};
  assert.equal(blindness(slow,window).cadence,50);
  assert.equal(overlapIn(slow,window),6,'a 300 ms answer asked every 50 ms has six in flight');
  assert.ok(slow.every(sample=>sample.end-sample.at===300),'each request is judged on its own wait');
  assert.equal(probedAtCadence(slow,[{name:'all',...window}],{cadence:50}).verdict,'pass');
  // The journeys' sends are staggered, never at the same moment.
  assert.deepEqual(overlapping['quick page'].slice(0,3).map(sample=>sample.at),[25,75,125],'the second journey keeps half a cadence after the first');
  // A page slower still never has more than the limit in flight, whatever is due.
  const stuck=(await pacing(8,{'stuck page':1000},journeys=>journeys['stuck page'].length>=20))['stuck page'];
  assert.equal(overlapIn(stuck,{from:0,to:stuck.at(-1).end}),8);
  // Broken twin: one request at a time.
  const single=(await pacing(1,answers,journeys=>journeys['slow page'].length>=4))['slow page'];
  const alone={from:single[0].at,to:single.at(-1).end};
  assert.equal(overlapIn(single,alone),1);
  assert.equal(blindness(single,alone).cadence,300);
  const judged=probedAtCadence(single,[{name:'all',...alone}],{cadence:50});
  assert.equal(judged.verdict,'fail');
  assert.match(judged.reason,/the probe ran every \d+(\.\d+)? ms in all, over 1.5 x the 50 ms asked/);
});

test('sends a held thread was too late for are not made up for by a burst', async () => {
  // The machine gives the thread back 1000 ms after the sleep that was to end at 200: twenty sends were due meanwhile.
  const quick=(await pacing(8,{'quick page':5},journeys=>journeys['quick page'].some(sample=>sample.at>1400),at=>at===200?1000:0))['quick page'];
  const back=quick.filter(sample=>sample.at>=1200&&sample.at<1250);
  assert.ok(back.length<=2,`${back.length} sent the moment the thread was back`);
  const after=quick.filter(sample=>sample.at>=1200).map(sample=>sample.at);
  assert.deepEqual([...new Set(after)].slice(0,4),[1200,1250,1300,1350],'then on the cadence again');
});

// The same limit on the real thread: a server that answers no slow page until eight wait for it is asked eight at once.
test('the probe thread sends as many requests of one journey at once as it is told, and no more', async t => {
  let open=0, most=0;
  /** @type {(() => void)[]} */ let waiting=[];
  const {origin}=await serve(t,(request,response)=>{ open++; most=Math.max(most,open); waiting.push(()=>{ open--; response.end('{}'); }); if(open===release) { for(const answer of waiting) answer(); waiting=[]; } });
  let release=8;
  const run=async(/** @type {number} */ inFlight,/** @type {number} */ answers)=>{
    const journeys={}; release=inFlight; most=0;
    const probes=probing(t,{origin,cadence:20,clockBase:performance.timeOrigin,journeys,builds:{A:'a',B:null},inFlight},[{name:'slow page',path:'/slow',check:'ok'}]);
    await until(()=>journeys['slow page'].length>=answers,`the slow page answered ${answers} times`);
    // The last requests are fewer than the server waits for: each is answered as it comes.
    release=0; const stopped=probes.stop(); const drain=setInterval(()=>{ for(const answer of waiting) answer(); waiting=[]; },5);
    await stopped; clearInterval(drain);
    assert.ok(journeys['slow page'].every(sample=>sample.ok),'every request is answered');
    return most;
  };
  assert.equal(await run(8,16),8);
  assert.equal(await run(1,4),1);
});

test('an answer slower than the limit it is given keeps the gateway\'s id of its request, whatever its journey (#5355)', async t => {
 const {origin}=await serve(t,(request,response)=>{ response.setHeader('x-pair-request','r-9'); if(request.url!=='/torn') { response.end('{}'); return; } response.setHeader('content-length','99'); response.write('{'); setTimeout(()=>response.destroy(),5); });
 const journeys={};
 // Every answer takes longer than a limit below zero, so nothing here rests on how fast the machine is.
 const probes=probing(t,{origin,cadence:20,clockBase:performance.timeOrigin,journeys,builds:{A:null,B:null},slowOver:-1},[{name:'health',path:'/api/health',cookie:'',check:'ok'},{name:'torn',path:'/torn',cookie:'',check:'ok'}]);
 await until(()=>journeys.health.length>=1&&journeys.torn.length>=1,'the probes were answered');
 await probes.stop();
 assert.ok(journeys.health.every(sample=>sample.ok&&sample.request==='r-9'));
 // An answer cut after its head came still names its request, so its line is never said to be missing.
 assert.ok(journeys.torn.every(sample=>!sample.ok&&sample.error&&sample.request==='r-9'));
});
