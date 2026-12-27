// Where the time goes while the pair handoff proof runs (#3755): the host's work beside each slow answer. The proof
// (scripts/check-install-pair-handoff.mjs) samples, every second from the baseline to its end:
// - each container's CPU and memory, from Docker's own one-shot stats (A, B and every candidate, the worker, the Engine,
//   the database, the gateway, the Add-on, the fake model, any sandbox): `containers`, by the container's name;
// - the runner's own processes, from its /proc: its Chromium and its Node (the proof's main thread and its probe thread
//   together): `runner`;
// - A's own event loop, read from A (lib/event-loop-read.mjs, `/api/event-loop`): how long it kept requests waiting and
//   how busy it was, per read interval: `loops`, by the web process's name (A). A candidate's is not read: the read is a
//   connection its start audit would count as an effect;
// - the probe thread's own event loop (scripts/pair-probes.mjs): `probes`.
// Each is kept as rows of numbers so a run's evidence stays small: a CPU row is [at, cumulative CPU ms, memory MiB], a
// loop row is [at, interval ms, most delay ms, p99 delay ms, mean delay ms, busy 0..1]. `loadIn` reads one window from
// them, so the report (scripts/pair-handoff-report.mjs) can print beside each failing continuity window what was busy.
// Beside them, once the probes have stopped, `slowRequests` keeps the gateway's own lines of each slow request (#5355).
import { readdirSync, readFileSync } from 'node:fs';
import { openTurnsPath } from '../lib/open-turns-read.mjs';

/** The rows of a window: a CPU row pair counts when its interval overlaps the window. @param {number[][]} rows
 * @param {{from:number,to:number}} window @returns {{share:number|null,most:number|null,memory:number|null}} the mean
 * share of one CPU over the window (1 is one whole CPU), the most of any one interval, and the most memory (MiB). */
export function cpuIn(rows,window) {
 let spent=0, elapsed=0, most=null, memory=null;
 for(let index=1;index<(rows?.length??0);index++) {
  const [from,before]=rows[index-1], [to,after,mib]=rows[index];
  if(to<=window.from||from>=window.to||to<=from) continue;
  // A counter that went back (a container restarted under the same name) starts again from nothing.
  const used=after>=before?after-before:after;
  spent+=used; elapsed+=to-from;
  const share=used/(to-from);
  most=most===null?share:Math.max(most,share);
  if(typeof mib==='number') memory=memory===null?mib:Math.max(memory,mib);
 }
 return {share:elapsed?Math.round(spent/elapsed*100)/100:null,most:most===null?null:Math.round(most*100)/100,memory};
}

/** A loop's reads over a window: each read covers the interval it reports, ending when it was answered.
 * @param {number[][]} rows @param {{from:number,to:number}} window
 * @returns {{reads:number,most:number|null,p99:number|null,busy:number|null}} the most delay, the most p99, and the
 * mean busy share weighted by each interval. */
export function loopIn(rows,window) {
 let reads=0, most=null, p99=null, busyTime=0, time=0;
 for(const [at,interval,max,high,,busy] of rows??[]) {
  if(at<=window.from||at-interval>=window.to) continue;
  reads++;
  if(typeof max==='number') most=most===null?max:Math.max(most,max);
  if(typeof high==='number') p99=p99===null?high:Math.max(p99,high);
  if(typeof busy==='number'&&interval>0) { busyTime+=busy*interval; time+=interval; }
 }
 return {reads,most,p99,busy:time?Math.round(busyTime/time*100)/100:null};
}

/** Everything the run sampled over one window: each container's and the runner's CPU, busiest first, and each loop.
 * @param {any} load evidence.load @param {{from:number,to:number}} window */
export function loadIn(load,window) {
 const cpu=[...Object.entries(load?.containers??{}).map(([name,rows])=>({name,...cpuIn(rows,window)})),
  ...Object.entries(load?.runner??{}).map(([name,rows])=>({name:`runner ${name}`,...cpuIn(rows,window)}))]
  .filter(found=>found.share!==null).sort((a,b)=>/** @type {number} */ (b.share)-/** @type {number} */ (a.share));
 const loops=Object.fromEntries(Object.entries(load?.loops??{}).map(([name,rows])=>[name,loopIn(rows,window)]));
 return {cpu,loops,probes:loopIn(load?.probes??[],window)};
}

/** Where each slow request's time went (#5355): every journey request that waited longer than `over` ms, with its own
 * gateway line, found by the request id its sample kept, and the owner reads its render made (the open Turns read that
 * carries the same id). `gateway` is the line's whole time less its upstreams', so the time the gateway held it itself;
 * what `waited` has beyond `took` passed outside the gateway. A read's `after` is how long after its page's line began it
 * began. A slow request whose line cannot be found stays, `missing` saying why. What is kept is times, status, the
 * upstream's name and the build: never an address (one the run has no name for is `unnamed`), a cookie, a query or an id.
 * @param {Record<string,any[]>} journeys the probes' samples @param {any[]} lines scripts/pair-routing.mjs parseGatewayLog
 * @param {{over:number}} limit */
export function slowRequests(journeys,lines,{over}) {
 const rounded=(/** @type {number} */ value)=>Math.round(value*10)/10;
 const accountOf=(/** @type {any} */ line)=>{
  const upstreams=(line.to??[]).map((/** @type {string} */ to,/** @type {number} */ index)=>({to:/^[a-z][\w -]*$/i.test(to)?to:'unnamed',
   connect:line.times?.connect?.[index]??null,head:line.times?.head?.[index]??null,answered:line.times?.answered?.[index]??null}));
  const took=line.start===null?null:line.at-line.start;
  return {status:line.status,took,gateway:took===null?null:Math.max(0,took-upstreams.reduce((/** @type {number} */ sum,/** @type {any} */ one)=>sum+(one.answered??0),0)),upstreams};
 };
 const own=new Map(lines.filter(line=>line.request).map(line=>[line.request,line]));
 const reads=Map.groupBy(lines.filter(line=>line.render&&line.uri===openTurnsPath),line=>line.render);
 return Object.entries(journeys).flatMap(([journey,samples])=>samples.filter(sample=>typeof sample.end==='number'&&sample.end-sample.at>over).map(sample=>{
  const line=sample.request?own.get(sample.request):null;
  return {journey,at:sample.at,waited:rounded(sample.end-sample.at),status:sample.status??null,build:sample.identity??null,
   ...(line?accountOf(line):{missing:sample.request?'no line in the gateway\'s log':'no answer named its request'}),
   ownerReads:(sample.request&&reads.get(sample.request)||[]).map((/** @type {any} */ read)=>({after:line&&line.start!==null&&read.start!==null?read.start-line.start:null,...accountOf(read)}))};
 })).sort((a,b)=>a.at-b.at);
}

/** The runner's processes' CPU so far, by kind, from its own /proc: Chromium's (every process of the browser) and Node's
 * (this proof, both its threads). A process is counted from the first time it is seen, and its CPU stays counted once it
 * exits, so each kind's total only grows. `ticks` is the kernel's clock rate (USER_HZ, 100 on Linux).
 * @param {{proc?:string,ticks?:number}} [options] */
export function runnerReader({proc='/proc',ticks=100}={}) {
 /** @type {Map<string,{kind:string,ticks:number}>} */ const seen=new Map();
 const totals={chromium:0,node:0};
 const kindOf=(/** @type {string} */ name)=>/chrom|headless_shell/i.test(name)?'chromium':/^node/.test(name)?'node':null;
 return ()=>{
  const alive=new Set();
  for(const pid of readdirSync(proc).filter(entry=>/^\d+$/.test(entry))) {
   let stat; try { stat=readFileSync(`${proc}/${pid}/stat`,'utf8'); } catch { continue; }
   // The name sits in parentheses and may hold spaces; the fields after it are space-separated (utime 14th, stime 15th).
   const open=stat.indexOf('('), close=stat.lastIndexOf(')');
   const kind=kindOf(stat.slice(open+1,close)); if(!kind) continue;
   const fields=stat.slice(close+2).split(' ');
   const used=Number(fields[11])+Number(fields[12]);
   const key=`${pid}:${fields[19]}`; alive.add(key);
   const before=seen.get(key)?.ticks??0;
   totals[/** @type {'chromium'|'node'} */ (kind)]+=Math.max(0,used-before);
   seen.set(key,{kind,ticks:used});
  }
  for(const key of seen.keys()) if(!alive.has(key)) seen.delete(key);
  return {chromium:Math.round(totals.chromium*1000/ticks),node:Math.round(totals.node*1000/ticks)};
 };
}

/** One container's cumulative CPU (ms) and memory (MiB) from Docker's stats answer, or null. @param {any} stats */
export function containerRow(stats) {
 const used=stats?.cpu_stats?.cpu_usage?.total_usage;
 if(typeof used!=='number') return null;
 const memory=stats?.memory_stats?.usage;
 return {cpu:Math.round(used/1e6),memory:typeof memory==='number'?Math.round(memory/1048576):null};
}

/** Samples the host every `every` ms until stopped, into `load` (evidence.load). `containers()` names the running
 * containers ([name, id]), `stats(id)` is Docker's one-shot stats of one, `runner()` the runner's CPU by kind, and
 * `loops` the web processes whose loop to read (name to a function that reads it, or null when it has none now). A
 * sample that fails is skipped, never made up; the failures are counted (`load.unread`).
 * @param {{load:any,now:()=>number,every?:number,containers:()=>Promise<[string,string][]>,stats:(id:string)=>Promise<any>,runner:()=>Record<string,number>,loops:Record<string,()=>(Promise<any>|null)>}} options */
export function startSampler({load,now,every=1000,containers,stats,runner,loops}) {
 Object.assign(load,{every,containers:load.containers??{},runner:load.runner??{},loops:load.loops??{},probes:load.probes??[],unread:load.unread??0});
 let running=true;
 const push=(/** @type {Record<string,any[]>} */ into,/** @type {string} */ name,/** @type {any[]} */ row)=>{ (into[name]??=[]).push(row); };
 const tick=async()=>{
  const at=now();
  const listed=await containers().catch(()=>{ load.unread++; return []; });
  await Promise.all(listed.map(async([name,id])=>{
   const row=containerRow(await stats(id).catch(()=>null));
   if(row) push(load.containers,name,[Math.round(now()),row.cpu,row.memory]); else load.unread++;
  }));
  try { for(const [kind,used] of Object.entries(runner())) push(load.runner,kind,[Math.round(at),used,null]); } catch { load.unread++; }
 };
 // Each loop is read on its own, one read at a time: a loop that answers late must not hold up the host's samples.
 const readLoop=async(/** @type {string} */ name,/** @type {()=>(Promise<any>|null)} */ read)=>{
  while(running) {
   const asked=now();
   const answer=await (read()??Promise.resolve(undefined))?.catch(()=>null);
   if(answer===null) load.unread++;
   else if(answer&&!answer.began) push(load.loops,name,[Math.round(now()),answer.ms,answer.max,answer.p99,answer.mean,answer.busy]);
   await new Promise(resolve=>setTimeout(resolve,Math.max(0,every-(now()-asked))));
  }
 };
 const host=(async()=>{ while(running) { const asked=now(); await tick(); await new Promise(resolve=>setTimeout(resolve,Math.max(0,every-(now()-asked)))); } })();
 const reading=Object.entries(loops).map(([name,read])=>readLoop(name,read));
 return {stop:async()=>{ running=false; await Promise.all([host,...reading]); }};
}

/** What the database did between two of its snapshots (#3755): the new sessions and commits a second, and its busiest
 * statements by the time they took there (each as a share of one CPU, its calls and ms a call). Null when either
 * snapshot is missing or unread. @param {any[]} snapshots evidence.load.database @param {string} from @param {string} to */
export function databaseBetween(snapshots,from,to) {
 const first=snapshots?.find(found=>found.label===from), last=snapshots?.find(found=>found.label===to);
 if(!first?.database||!last?.database||!(last.at>first.at)) return null;
 const seconds=(last.at-first.at)/1000;
 const before=new Map((first.statements??[]).map((/** @type {any} */ found)=>[`${found.id} ${found.who}`,found]));
 const statements=last.statements?(last.statements).map((/** @type {any} */ found)=>{ const old=before.get(`${found.id} ${found.who}`); return {who:found.who,query:found.query,calls:found.calls-(old?.calls??0),ms:Math.round((found.ms-(old?.ms??0))*10)/10}; })
  .filter((/** @type {any} */ found)=>found.ms>0).sort((/** @type {any} */ a,/** @type {any} */ b)=>b.ms-a.ms):null;
 const rate=(/** @type {string} */ key)=>Math.round((last.database[key]-first.database[key])/seconds*10)/10;
 return {from,to,seconds:Math.round(seconds*10)/10,sessions:rate('sessions'),commits:rate('commits'),statements};
}
