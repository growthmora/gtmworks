// The pair handoff proof's probes (scripts/check-install-pair-handoff.mjs) on a thread of their own (#3687). Each
// journey is asked one request at a time every `cadence` ms, through the gateway, and judged against a blind limit of a
// second. The proof's own work runs on its main thread: a browser's events and bodies, the gateway's log, the evidence it
// keeps. When a probe shared that thread, a pause of it (a parse, a garbage collection) sent the probe late and read its
// answer late, and the proof counted its own pause as the install's wait (a probe sent 924 ms late, on the switch's
// last read, failed every warm-up-to-recovery line of one run). Here the probes keep their own event loop and their own
// heap: a sample's `at` is when its request was sent and `end` when its answer was read, on the run's clock (`clockBase`,
// the main thread's start as `performance.timeOrigin + started`), and the samples reach the main thread's `journeys` in
// order. A journey is data, not a function, so it crosses to the thread: what it asks and how its answer is judged
// (`check`). A page's generation is the build it names among those the proof knows (`builds`, sent again once B's is
// read).
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';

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

/** Starts the probes on their own thread; each sample is pushed onto `journeys[name]` as it arrives. `builds(next)` names
 * the builds again; `stop()` ends every journey and resolves once its last sample is in `journeys` (again: at once), or
 * rejects when the thread itself failed, so a run whose probes stopped early is never judged go.
 * @param {{origin:string,cadence:number,clockBase:number,journeys:Record<string,any[]>,builds:Builds}} options
 * @param {Journey[]} list */
export function probeThread({origin,cadence,clockBase,journeys,builds},list) {
 for(const journey of list) journeys[journey.name]=[];
 const worker=new Worker(new URL(import.meta.url),{workerData:{pairProbes:true,origin,cadence,clockBase,builds,list}});
 /** @type {Promise<void>|null} */ let stopped=null;
 /** @type {unknown} */ let failed=null;
 const ended=new Promise(resolve=>{
  worker.on('message',message=>{ if(message.sample) journeys[message.name].push(message.sample); else if(message.stopped) resolve(null); });
  worker.on('error',error=>{ failed=error; resolve(null); });
  worker.on('exit',()=>resolve(null));
 });
 return {
  builds:(/** @type {Builds} */ next)=>{ if(!stopped) worker.postMessage({builds:next}); },
  stop:()=>stopped??=(async()=>{
   worker.postMessage({stop:true}); await ended; await worker.terminate();
   if(failed) throw new Error(`the probe thread stopped early: ${String(/** @type {Error} */ (failed)?.message??failed).slice(0,200)}`);
  })(),
 };
}

if(!isMainThread&&workerData?.pairProbes) {
 const {origin,cadence,clockBase,list}=workerData;
 let builds=workerData.builds, running=true;
 const now=()=>Math.round((performance.timeOrigin+performance.now()-clockBase)*10)/10;
 const sleep=(/** @type {number} */ ms)=>new Promise(resolve=>setTimeout(resolve,ms));
 const ask=async(/** @type {Journey} */ journey)=>{
  const answer=await fetch(`${origin}${journey.path}`,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{...(journey.cookie?{cookie:journey.cookie}:{}),origin}});
  return judged(journey,answer.status,await answer.text(),builds,answer.headers.get('x-pair-request'));
 };
 const loops=list.map(async(/** @type {Journey} */ journey)=>{
  while(running) {
   const at=now();
   let sample;
   try { sample={at,...await ask(journey),end:now()}; }
   catch(error) { const message=String(error?.cause?.code??error?.message??error); sample={at,end:now(),ok:false,error:message.slice(0,120),closed:/RESET|SOCKET|closed|terminated/i.test(message)}; }
   parentPort?.postMessage({name:journey.name,sample});
   const wait=cadence-(now()-at);
   if(wait>0&&running) await sleep(wait);
  }
 });
 parentPort?.on('message',message=>{
  if(message.builds) builds=message.builds;
  if(message.stop) { running=false; Promise.all(loops).then(()=>parentPort?.postMessage({stopped:true})); }
 });
}
