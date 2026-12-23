import { bodyLimit, engineRequest } from './transport.mjs';
import { boundedJson, reachable } from './wire.mjs';
import { askedReads, keptKey, landRead, landedSince, noteCall, noteLanded, readScope, readStats, writeCount } from './read-scope.mjs';
import { engineCalled, readSignal, sharedWork } from '../settings-part-kept.mjs';

// The Engine's own read routes for many profiles, asked in one call to gtmworks's plugin (#2478, ADR 0039:
// gtmworks-plugin/profile_reads.py), and kept for the Settings read that asked (read-scope.mjs). Hermes's dashboard answers
// one profile per request; a part that reads every Agent's profile took one call per profile and route, a few at a time,
// and a Company of 19 Agents waited 10 to 18 seconds. The plugin asks the dashboard's own routes inside the Engine, so
// each answer is the one the same request would have had.
//
// The plugin sends each route's answer as it lands, one JSON line each, and it is given at once to every read that waits
// for that route. The answers used to come together when the last route was done, so a read that wanted one route another
// read had asked waited for all of that read's: on the pinned image the sign-ins, 146 ms alone, took 912 ms beside the
// Models screen's other parts, and one route that stalled held every part for as long as it did. A call whose time ends
// keeps what came before it.
//
// Nothing here is needed for a read to be right: a path not kept is asked of the Engine as ever. An Engine whose plugin
// lacks the route (404, an older release), a call that fails or one outside a scope keeps nothing, and the read goes on
// as it did before this route.
const route='/api/plugins/gtmworks/reads?profile=default';
const lines='application/x-ndjson';
// What the plugin accepts in one call (profile_reads.py MAX).
const most=600;
// How many times a read asks again for the routes a write dropped, in one call each time, before it reads them one by one.
const rounds=3;
/** A path without its values: what the plugin's list tells one path from another by. @param {string} path */
const kindOf=path=>path.replace(/=[^&]*/g,'=');
/**
 * How long the one call may take: a whole Company's routes answered inside the Engine. The plugin gives each route at most
 * `SECONDS` of its own (profile_reads.py), at most half of this, so a route that stalls comes back as a 504 beside the
 * healthy answers before this ends (#2521). A route lost so is no answer for the read that asked: it is not asked again by
 * that read, whose ordinary call waited 5 s more on the same stall and marked the listener slow for the chats and every
 * other part, but by the browser's next one (app/settings-part-read.tsx).
 */
export const deadline=20000;
/** @typedef {import('./read-scope.mjs').KeptAnswer} KeptAnswer */
/** @typedef {{path:string,status:number,body:unknown}} Answer */

/** Each line of a body as it arrives; one past `bodyLimit` is passed over, so its route is read as an ordinary call.
 * @param {ReadableStream<Uint8Array>} body @returns {AsyncGenerator<string>} */
async function* linesOf(body) {
 const reader=body.getReader(); const text=new TextDecoder();
 let held=''; let over=false;
 try {
  for(;;) {
   const {done,value}=await reader.read();
   const parts=(done?text.decode():text.decode(value,{stream:true})).split('\n');
   for(const [at,part] of parts.entries()) {
    if(!over) held+=part;
    if(held.length>bodyLimit) { over=true; held=''; }
    if(at<parts.length-1||done) { if(!over&&held) yield held; held=''; over=false; }
   }
   if(done) return;
  }
 } finally { reader.cancel().catch(()=>{}); }
}

/** Asks the plugin for these paths and hands over each answer as it lands, until one is not wanted (`land` false: a write
 * overtook the call), which ends the call and the routes the Engine had not begun. Says how the call ended: `whole` (every route it
 * had is in), `late` (its time ended first), `unlisted` (the plugin does not answer one of these paths) or `failed` (no answer, or an Engine without the route).
 * @param {any} connection @param {string[]} paths @param {(answer:Answer)=>boolean} land @returns {Promise<'whole'|'late'|'failed'|'unlisted'>} */
async function ask(connection,paths,land) {
 const late=AbortSignal.timeout(deadline);
 const given=(/** @type {any} */ one)=>typeof one?.path!=='string'||!Number.isInteger(one.status)||land({path:one.path,status:one.status,body:one.body??null});
 try {
  // Other reads join this call (askedReads): the request that asked it leaving does not end it for them (#3237).
  // Apart from the listener's places and health (#3266): the plugin holds its own routes to a few at a time, and a batch
  // waiting its turn there is not the listener failing to answer.
  return await sharedWork(async()=>{
   const response=await engineRequest(connection,{listener:'management',path:route,method:'POST',headers:{Accept:lines},body:{paths},deadline,signal:late,stream:true,apart:true});
   if(!response.ok||!response.body) { await response.body?.cancel(); return response.status===422?'unlisted':'failed'; }
   if(response.headers.get('content-type')?.startsWith(lines)) { for await(const line of linesOf(response.body)) if(!given(JSON.parse(line))) break; }
   else {
    // The plugin of the release before the lines, which an update runs beside this one for a moment: every answer at once.
    const result=/** @type {any} */(await boundedJson(response));
    if(!Array.isArray(result?.answers)) return 'failed';
    result.answers.every(given);
   }
   return 'whole';
  });
 } catch { return late.aborted?'late':'failed'; }
}

/**
 * Asks the Engine for these read routes together and keeps each answer for the scope the caller is in. Answers false when
 * the call was not answered (no scope, no such route on this Engine, or writes kept overtaking it), so the caller reads as before.
 * @param {{address:string,key?:string,managementAddress?:string}} connection @param {string[]} paths @returns {Promise<boolean>}
 */
export async function prefetchReads(connection,paths) {
 const scope=readScope();
 if(!scope||!reachable(connection)) return false;
 // A read whose browser already left asks nothing (#3784): the batch goes apart from the read's signal so other reads can
 // join it, which once let a read left before it asked send it anyway, and reach the Engine for a page that was gone.
 if(readSignal()?.aborted) return false;
 const stats=readStats();
 const each=[...new Set(paths)];
 for(let round=0;round<rounds;round++) {
  // A route asked of the Engine since this read's page was drawn is taken as it was answered (read-scope.mjs landedReads).
  const wanted=each.filter(path=>{
   const key=keptKey(connection.address,path);
   const had=scope.get(key);
   if(had&&had.writes===writeCount()) return false;
   const landed=landedSince(key,stats?.since??0);
   if(!landed) return true;
   scope.set(key,landed.answer); if(stats) { stats.landed++; stats.landedAt=stats.landedAt?Math.min(stats.landedAt,landed.asked):landed.asked; }
   return false;
  });
  if(!wanted.length) return true;
  const asked=await askRound(connection,scope,stats,wanted);
  if(asked!=='overtaken') return asked==='kept';
  // A write overtook some of them, this read's or another's: they are asked again together. One by one, a few at a time, they
  // took a call for every profile and route, on the listener's own places.
  if(readSignal()?.aborted) return false;
 }
 return false;
}

/** One call for the wanted routes no other read is asking, and a wait for those another is.
 * @param {any} connection @param {Map<string,KeptAnswer>} scope @param {import('./read-scope.mjs').ScopeStats|undefined} stats @param {string[]} wanted
 * @returns {Promise<'kept'|'overtaken'|'unanswered'>} */
async function askRound(connection,scope,stats,wanted) {
 const began=performance.now(); const askedAt=Date.now();
 // The writes counted when this read asks: an answer a write overlapped is dropped, so the part reads that route after it.
 const started=writeCount();
 /** @type {string[]} */
 const mine=[];
 /** @type {Map<string,(answer:KeptAnswer|null)=>void>} */
 const settle=new Map();
 // A route another read of this process is asking now is waited for, not asked again; the rest is this read's to ask.
 const waits=wanted.map(path=>{
  const key=keptKey(connection.address,path);
  const asking=askedReads.get(key);
  if(asking) return {path,key,mine:false,answer:asking};
  mine.push(path);
  /** @type {(answer:KeptAnswer|null)=>void} */
  let done=()=>{};
  const own=/** @type {Promise<KeptAnswer|null>} */(new Promise(resolve=>{ done=resolve; }));
  askedReads.set(key,own);
  settle.set(path,answer=>{
   settle.delete(path);
   // Only an entry still this read's is dropped: a write meanwhile has cleared the map, and another read may hold the key.
   if(askedReads.get(key)===own) askedReads.delete(key);
   done(answer);
  });
  return {path,key,mine:true,answer:own};
 });
 if(stats) { stats.asked+=mine.length; stats.joined+=waits.length-mine.length; }
 let ownEnded=began; let unanswered=false; let overtaken=false;
 /** @returns {KeptAnswer} */
 const lost=()=>({status:504,body:null,writes:started,lost:true});
 /** @param {Answer} one @returns {KeptAnswer|null} */
 const answerOf=({path,status,body})=>{
  // A 504 is a route that had not answered in the plugin's time. A 502 is one failing this once, not the Engine's answer:
  // it is asked again, as an ordinary call.
  if(status===504) return lost();
  if(status>=500) return null;
  const answer={status,body,writes:started};
  // A revealed key never lands: it is a secret, and a provider's key and its address are read in the same call, so a
  // later read never pairs one with the other read anew (#3216).
  if(!path.startsWith('/api/env/reveal')) landRead(keptKey(connection.address,path),answer,askedAt);
  return answer;
 };
 async function askMine() {
  /** @type {string[][]} */
  const calls=[]; for(let at=0;at<mine.length;at+=most) calls.push(mine.slice(at,at+most));
  const askList=async(/** @type {string[]} */ list)=>{
   const callBegan=performance.now();
   const ended=await ask(connection,list,one=>{
    if(writeCount()!==started) return false;
    settle.get(one.path)?.(answerOf(one));
    return true;
   });
   noteCall(route,performance.now()-callBegan);
   // The plugin of an earlier release does not know a path this one asks (#4491), and refuses the whole call for it: each
   // kind of path is asked in a call of its own, so only the one it does not know is read as an ordinary call.
   const kinds=ended==='unlisted'?[...Map.groupBy(list,kindOf).values()]:[];
   if(kinds.length>1) { await Promise.all(kinds.map(askList)); return; }
   if(ended==='failed'||ended==='unlisted') unanswered=true;
   // What had not come when the call's time ended has had that time: no answer, for every read that waited for it.
   for(const path of list) settle.get(path)?.(ended==='late'&&writeCount()===started?lost():null);
  };
  await Promise.all(calls.map(askList));
 }
 const asking=mine.length?askMine().finally(()=>{ ownEnded=performance.now(); }):Promise.resolve();
 await Promise.all([asking,...waits.map(async({path,key,mine:own,answer:coming})=>{
  const answer=await coming;
  noteLanded(path,performance.now()-began);
  if(writeCount()!==started||answer&&answer.writes!==started) { overtaken=true; return; }
  if(!answer) { if(!own) unanswered=true; return; }
  if(answer.lost) {
   if(stats) stats.lost++;
   // No answer: the read is not one to keep over a good one (lib/settings-part-kept.mjs), and the browser reads it again.
   engineCalled(connection,{listener:'management',path,status:0});
  }
  scope.set(key,answer);
 })]);
 if(stats) {
  const ended=performance.now();
  stats.engineMs+=ended-began;
  if(mine.length<wanted.length) stats.joinMs+=ended-ownEnded;
 }
 if(overtaken) { if(stats) stats.dropped++; return 'overtaken'; }
 return unanswered?'unanswered':'kept';
}
