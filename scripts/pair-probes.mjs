// The pair handoff proof's probes (scripts/check-install-pair-handoff.mjs) on a thread of their own (#3687). Each
// journey is asked every `cadence` ms through the gateway, whatever its answers take (#3652): a new request is sent on
// time while earlier ones are still in flight, each judged on its own wait against a blind limit of two seconds. A probe
// that waited for each answer first sampled a page drawn in about 320 ms every 320 ms, not every 100 (#3527). The
// journeys' sends are staggered across the cadence, so they never all leave at once, and at most `inFlight` requests of
// one journey are in flight: a journey with that many waiting has one waiting past the blind limit already, which fails
// its window whatever is sent next. The proof's own work runs on its main thread: a browser's events and bodies, the
// gateway's log, the evidence it keeps. When a probe shared that thread, a pause of it (a parse, a garbage collection)
// sent the probe late and read its answer late, and the proof counted its own pause as the install's wait (a probe sent
// 924 ms late, on the switch's last read, failed every warm-up-to-recovery line of one run). Here the probes keep their
// own event loop and their own heap: a sample's `at` is when its request was sent and `end` when its answer was read, on
// the run's clock (`clockBase`, the main thread's start as `performance.timeOrigin + started`), and the samples reach the
// main thread's `journeys` as they are answered, each journey's put in the order they were sent once the probes stop.
// A journey is data, not a function, so it crosses to the thread: what it asks and how its answer is judged (`check`). A
// page's generation is the build it names among those the proof knows (`builds`, sent again once B's is read).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

/** @typedef {{name:string,path:string,cookie?:string,check:'visit'|'member'|'ok'|'board',board?:string}} Journey */
/** @typedef {{A:string|null,B:string|null}} Builds */

/** The generation a page names by its build's identity: `mixed` when it names both, null when none. */
export const generationIn=(/** @type {string} */ text,/** @type {Builds} */ builds)=>{
 const a=Boolean(builds.A&&text.includes(builds.A)), b=Boolean(builds.B&&text.includes(builds.B));
 return a&&b?'mixed':a?'A':b?'B':null;
};

/** What a journey's answer says, by its check. A visit keeps the gateway's id of its request (`X-Pair-Request`), so its
 * own line names where it went and how long each destination took (#3672), and how much of the page came and whether it
 * came to its end. */
function judged(/** @type {Journey} */ journey,/** @type {number} */ status,/** @type {string} */ text,/** @type {Builds} */ builds,/** @type {string|null} */ request) {
 if(journey.check==='visit') { const identity=generationIn(text,builds); return {ok:status===200&&identity!==null,status,identity,request,bytes:Buffer.byteLength(text),whole:/<\/html>\s*$/i.test(text)}; }
 if(journey.check==='member') { let role=null; try { role=JSON.parse(text)?.role??null; } catch { /* not JSON */ } return {ok:status===200&&role==='contributor',status}; }
 if(journey.check==='board') return {ok:status===200&&text.includes(`data-board="${journey.board}"`),status,addon:text.match(/data-plan-board-version="([^"]*)"/)?.[1]??null};
 return {ok:status===200,status};
}

/** Sends each journey's requests on its cadence until `running` says no, and resolves once the last is answered. A
 * journey's sends start a share of the cadence after the one before it, and keep that place. `clock` is what it paces by,
 * the thread's own (tests/pair-probes.test.mjs gives it one that moves by hand, so its pace is judged and not the
 * machine's).
 * @param {Journey[]} list @param {{cadence:number,inFlight:number}} pace
 * @param {{now:()=>number,sleep:(ms:number)=>Promise<unknown>}} clock @param {()=>boolean} running
 * @param {(journey:Journey)=>Promise<void>} send */
export async function paced(list,{cadence,inFlight},{now,sleep},running,send) {
 await Promise.all(list.map(async(journey,index)=>{
  /** @type {Set<Promise<void>>} */ const pending=new Set();
  let next=now()+cadence*index/list.length;
  while(running()) {
   const wait=next-now();
   if(wait>0) await sleep(wait);
   if(!running()) break;
   if(pending.size<inFlight) { const sent=send(journey).finally(()=>pending.delete(sent)); pending.add(sent); }
   else if(inFlight===1) await Promise.race(pending);
   // A send the thread was too late for is never made up for by a burst: the next is a cadence from now.
   next=Math.max(next+cadence,now());
  }
  await Promise.all(pending);
 }));
}

/** Starts the probes on their own thread; each sample is pushed onto `journeys[name]` as it arrives, in the order its
 * answer came. `builds(next)` names the builds again; `stop()` ends every journey and resolves once its last sample is
 * in `journeys`, each journey's samples then in the order they were sent (again: at once), or rejects when the thread
 * itself failed, so a run whose probes stopped early is never judged go. `inFlight` is the most requests of one journey
 * in flight at once (one: a request at a time). `load`, when given, gets the thread's own event loop every second (#3755):
 * [at, interval ms, most delay ms, p99 delay ms, mean delay ms, busy 0..1], so a slow answer the thread itself read late
 * shows beside it (scripts/pair-load.mjs loopIn). An answer that took longer than `slowOver` ms keeps the gateway's id of
 * its request whatever its journey, so its own line can be found (#5355, scripts/pair-load.mjs slowRequests).
 * @param {{origin:string,cadence:number,clockBase:number,journeys:Record<string,any[]>,builds:Builds,inFlight?:number,load?:number[][],slowOver?:number}} options
 * @param {Journey[]} list */
export function probeThread({origin,cadence,clockBase,journeys,builds,inFlight=1,load,slowOver=Infinity},list) {
 for(const journey of list) journeys[journey.name]=[];
 const worker=new Worker(new URL(import.meta.url),{workerData:{pairProbes:true,origin,cadence,clockBase,builds,list,inFlight,slowOver}});
 /** @type {Promise<void>|null} */ let stopped=null;
 /** @type {unknown} */ let failed=null;
 const ended=new Promise(resolve=>{
  worker.on('message',message=>{ if(message.sample) journeys[message.name].push(message.sample); else if(message.load) load?.push(message.load); else if(message.stopped) resolve(null); });
  worker.on('error',error=>{ failed=error; resolve(null); });
  worker.on('exit',()=>resolve(null));
 });
 return {
  builds:(/** @type {Builds} */ next)=>{ if(!stopped) worker.postMessage({builds:next}); },
  stop:()=>stopped??=(async()=>{
   worker.postMessage({stop:true}); await ended; await worker.terminate();
   for(const journey of list) journeys[journey.name].sort((a,b)=>a.at-b.at);
   if(failed) throw new Error(`the probe thread stopped early: ${String(/** @type {Error} */ (failed)?.message??failed).slice(0,200)}`);
  })(),
 };
}

if(!isMainThread&&workerData?.pairProbes) {
 const {origin,cadence,clockBase,list,inFlight,slowOver}=workerData;
 let builds=workerData.builds, running=true;
 const now=()=>Math.round((performance.timeOrigin+performance.now()-clockBase)*10)/10;
 const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));
 /** `named` is told the gateway's id of the request once its head came, so an answer cut after it still has one. */
 const ask=async(/** @type {Journey} */ journey,/** @type {(request:string|null)=>void} */ named)=>{
  const answer=await fetch(`${origin}${journey.path}`,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{...(journey.cookie?{cookie:journey.cookie}:{}),origin}});
  const request=answer.headers.get('x-pair-request'); named(request);
  return judged(journey,answer.status,await answer.text(),builds,request);
 };
 /** One request of a journey, judged on its own wait, its sample sent to the main thread once answered. */
 const once=async(/** @type {Journey} */ journey)=>{
  const at=now();
  let sample, request=/** @type {string|null} */ (null);
  try { sample={at,...await ask(journey,id=>{ request=id; }),end:now()}; }
  catch(error) { const message=String(error?.cause?.code??error?.message??error); sample={at,end:now(),ok:false,error:message.slice(0,120),closed:/RESET|SOCKET|closed|terminated/i.test(message)}; }
  if(sample.end-at>slowOver) sample={...sample,request};
  parentPort?.postMessage({name:journey.name,sample});
 };
 const loops=paced(list,{cadence,inFlight},{now,sleep},()=>running,once);
 // The thread's own loop, every second (#3755): how late it ran its timers and read its answers, and how busy it was.
 const delay=monitorEventLoopDelay({resolution:10}); delay.enable();
 let busySince=performance.eventLoopUtilization(), since=performance.now();
 const ms=(/** @type {number} */ nanoseconds)=>Math.round(nanoseconds/1e5)/10;
 const watch=setInterval(()=>{
  const busy=performance.eventLoopUtilization(busySince);
  parentPort?.postMessage({load:[Math.round(now()),Math.round(performance.now()-since),delay.count?ms(delay.max):null,delay.count?ms(delay.percentile(99)):null,delay.count?ms(delay.mean):null,Math.round(busy.utilization*1000)/1000]});
  delay.reset(); busySince=performance.eventLoopUtilization(); since=performance.now();
 },1000);
 parentPort?.on('message',message=>{
  if(message.builds) builds=message.builds;
  if(message.stop) { running=false; clearInterval(watch); delay.disable(); loops.then(()=>parentPort?.postMessage({stopped:true})); }
 });
}
