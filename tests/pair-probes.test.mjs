// The pair proof's probes on a thread of their own (#3687): the proof's own work (a browser, a log read, its evidence)
// can hold its event loop, and a probe sharing that loop was sent late and its answer read late, so the proof counted
// its own pause as the install's wait. These probe a local server while the test's own thread is held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { probeThread } from '../scripts/pair-probes.mjs';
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

/** A server in a process of its own, which answers while the test's thread is held. */
const serveApart=async(/** @type {import('node:test').TestContext} */ t)=>{
 const child=spawn(process.execPath,['-e',`const s=require('node:http').createServer((q,a)=>a.end('{}')).listen(0,'127.0.0.1',()=>console.log(s.address().port))`],{stdio:['ignore','pipe','inherit']});
 t.after(()=>{ child.kill(); });
 const [port]=await once(child.stdout,'data');
 return `http://127.0.0.1:${String(port).trim()}`;
};
// The thread starts when the runner lets it, so a test waits for what the thread sent, never for a fixed time (#4106).
const until=async(/** @type {() => boolean} */ check,/** @type {string} */ what)=>{
 const end=Date.now()+10_000;
 while(!check()) { if(Date.now()>end) assert.fail(`timed out waiting until ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
};

test('a probe goes on being sent and read on time while the proof\'s own thread is held', async t => {
 const origin=await serveApart(t);
 const started=performance.now();
 const now=()=>Math.round((performance.now()-started)*10)/10;
 const journeys={};
 const load=[];
 const probes=probing(t,{origin,cadence:50,clockBase:performance.timeOrigin+started,journeys,builds:{A:'build-a',B:null},load},[{name:'health',path:'/api/health',check:'ok'}]);
 await until(()=>journeys.health.length>=1,'the probe thread answered its first probe');
 const heldFrom=now();
 for(const end=performance.now()+700;performance.now()<end;) { /* the proof's thread busy */ }
 const heldTo=now();
 await until(()=>load.length>=1,'the probe thread reported its own loop');
 await probes.stop();
 const samples=journeys.health;
 const during=samples.filter(sample=>sample.at>heldFrom&&sample.end<heldTo);
 assert.ok(during.length>=8,`the probe was sent while the thread was held (${during.length} samples inside ${heldTo-heldFrom} ms)`);
 const gaps=samples.slice(1).map((sample,i)=>sample.at-Math.max(samples[i].at+50,samples[i].end));
 assert.ok(Math.max(...gaps)<40,`each send is on time: the latest was ${Math.max(...gaps)} ms late`);
 assert.ok(samples.every(sample=>sample.ok),'every probe is answered');
 // The first probe, before the hold, carries the thread's own start (its first fetch), so it is not timed.
 assert.ok(samples.every(sample=>sample.at<=heldFrom||sample.end-sample.at<100),'no answer is read late');
 // #3755: the thread reports its own loop every second, [at, interval, most, p99, mean delay ms, busy], and the main
 // thread's hold never reaches it.
 assert.ok(load.length>=1,'the probe thread reported its own loop');
 for(const [at,interval,most,,,busy] of load) { assert.ok(at>0&&interval>=900&&interval<1500,`a second's interval: ${interval}`); assert.ok(most===null||most<300,`the probe thread was not held: ${most} ms`); assert.ok(busy>=0&&busy<=1); }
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

// #3652: a page drawn in about 320 ms was sampled every 320 ms by a probe that waited for each answer before the next
// (#3527). The probe sends on time whatever an answer takes, each request judged on its own wait, at most `inFlight` of
// one journey at once; its broken twin, one request at a time, samples at the render's pace.
test('a journey slower than the cadence is sampled on time by requests in flight at once, each with its own wait', async t => {
  const {origin}=await serve(t,(request,response)=>{ setTimeout(()=>response.end('{}'),request.url==='/slow'?300:5); });
  const run=async(/** @type {number} */ inFlight,/** @type {number} */ answers)=>{
    const journeys={};
    const probes=probing(t,{origin,cadence:50,clockBase:performance.timeOrigin,journeys,builds:{A:'a',B:null},inFlight},[{name:'slow page',path:'/slow',check:'ok'},{name:'quick page',path:'/quick',check:'ok'}]);
    await until(()=>journeys['slow page'].length>=answers,`the slow page answered ${answers} times`);
    await probes.stop();
    return journeys;
  };
  const overlapping=await run(8,20);
  const slow=overlapping['slow page'];
  assert.ok(slow.every((sample,index)=>index===0||sample.at>=slow[index-1].at),'the samples are kept in the order they were sent');
  const window={from:slow[0].at,to:slow.at(-1).end};
  assert.ok(blindness(slow,window).cadence<=60,`sent every ${blindness(slow,window).cadence} ms, not at the answers' pace`);
  assert.ok(overlapIn(slow,window)>=5&&overlapIn(slow,window)<=8,`${overlapIn(slow,window)} in flight at once, never over the limit`);
  assert.ok(slow.every(sample=>sample.ok&&sample.end-sample.at>=290),'each request is judged on its own wait');
  assert.equal(probedAtCadence(slow,[{name:'all',...window}],{cadence:50}).verdict,'pass');
  // The journeys' sends are staggered, never at the same moment.
  const quickFirst=overlapping['quick page'][0].at, slowFirst=slow[0].at;
  assert.ok(Math.abs(quickFirst-slowFirst)>=15,`the second journey's first send is ${Math.abs(quickFirst-slowFirst)} ms after the first's`);
  // Broken twin: one request at a time.
  const single=(await run(1,4))['slow page'];
  const alone={from:single[0].at,to:single.at(-1).end};
  assert.equal(overlapIn(single,alone),1);
  assert.ok(blindness(single,alone).cadence>=290);
  const judged=probedAtCadence(single,[{name:'all',...alone}],{cadence:50});
  assert.equal(judged.verdict,'fail');
  assert.match(judged.reason,/the probe ran every \d+(\.\d+)? ms in all, over 1.5 x the 50 ms asked/);
});
