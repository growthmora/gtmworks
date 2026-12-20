import { engineRequest } from './transport.mjs';
import { boundedJson, reachable } from './wire.mjs';
import { askedReads, keptKey, landRead, landedSince, readScope, readStats, writeCount } from './read-scope.mjs';
import { readSignal, sharedWork } from '../settings-part-kept.mjs';

// The Engine's own read routes for many profiles, asked in one call to gtmworks's plugin (#2478, ADR 0039:
// gtmworks-plugin/profile_reads.py), and kept for the Settings read that asked (read-scope.mjs). Hermes's dashboard answers
// one profile per request; a part that reads every Agent's profile took one call per profile and route, a few at a time,
// and a Company of 19 Agents waited 10 to 18 seconds. The plugin asks the dashboard's own routes inside the Engine, so
// each answer is the one the same request would have had.
//
// Nothing here is needed for a read to be right: a path not kept is asked of the Engine as ever. An Engine whose plugin
// lacks the route (404, an older release), a call that fails or one outside a scope keeps nothing, and the read goes on
// as it did before this route.
const route='/api/plugins/gtmworks/reads?profile=default';
// What the plugin accepts in one call (profile_reads.py MAX).
const most=600;
/**
 * How long the one call may take: a whole Company's routes answered inside the Engine. The plugin gives each route at most
 * `SECONDS` of its own (profile_reads.py), at most half of this, so a route that stalls comes back as a 504 beside the
 * healthy answers before this ends, and a part reads that one route again as an ordinary call (5 s, wire.mjs) with the
 * rest kept (#2521).
 */
export const deadline=20000;

/** @param {any} connection @param {string[]} paths @returns {Promise<{status:number,body:unknown,path:string}[]|'tooLarge'|null>} */
async function ask(connection,paths) {
 try {
  // Other reads join this call (askedReads): the request that asked it leaving does not end it for them (#3237).
  // Apart from the listener's places and health (#3266): the plugin holds its own routes to a few at a time, and a batch
  // waiting its turn there is not the listener failing to answer.
  const response=await sharedWork(()=>engineRequest(connection,{listener:'management',path:route,method:'POST',body:{paths},deadline,apart:true}));
  const result=await boundedJson(response);
  if(typeof result==='symbol') return 'tooLarge';
  if(!response.ok||!Array.isArray(result?.answers)) return null;
  return result.answers.filter((/** @type {any} */ one)=>typeof one?.path==='string'&&Number.isInteger(one.status));
 } catch { return null; }
}

/**
 * Asks the Engine for these read routes together and keeps each answer for the scope the caller is in. Answers false when
 * nothing is kept (no scope, nothing to ask, or the Engine did not answer the call), so the caller reads as before. An
 * answer too large for one reply is asked again in halves.
 * @param {{address:string,key?:string,managementAddress?:string}} connection @param {string[]} paths @returns {Promise<boolean>}
 */
export async function prefetchReads(connection,paths) {
 const scope=readScope();
 if(!scope||!reachable(connection)) return false;
 // A read whose browser already left asks nothing (#3784): the batch goes apart from the read's signal so other reads can
 // join it, which once let a read left before it asked send it anyway, and reach the Engine for a page that was gone.
 if(readSignal()?.aborted) return false;
 const stats=readStats();
 // A route asked of the Engine since this read's page was drawn is taken as it was answered (read-scope.mjs landedReads).
 const wanted=[...new Set(paths)].filter(path=>{
  const key=keptKey(connection.address,path);
  if(scope.has(key)) return false;
  const landed=landedSince(key,stats?.since??0);
  if(!landed) return true;
  scope.set(key,landed.answer); if(stats) { stats.landed++; stats.landedAt=stats.landedAt?Math.min(stats.landedAt,landed.asked):landed.asked; }
  return false;
 });
 if(!wanted.length) return true;
 const began=performance.now();
 // A route another read of this process is asking now is waited for, not asked again; the rest is this read's to ask.
 /** @type {string[]} */
 const mine=[]; /** @type {[string,Promise<import('./read-scope.mjs').KeptAnswer|null>][]} */ const theirs=[];
 /** @type {Map<string,{done:(answer:import('./read-scope.mjs').KeptAnswer|null)=>void,asking:Promise<import('./read-scope.mjs').KeptAnswer|null>}>} */
 const settle=new Map();
 for(const path of wanted) {
  const key=keptKey(connection.address,path);
  const asking=askedReads.get(key);
  if(asking) { theirs.push([key,asking]); continue; }
  mine.push(path);
  /** @type {(answer:import('./read-scope.mjs').KeptAnswer|null)=>void} */
  let done=()=>{};
  const own=new Promise(resolve=>{ done=resolve; });
  settle.set(key,{done,asking:own});
  askedReads.set(key,own);
 }
 if(stats) { stats.asked+=mine.length; stats.joined+=theirs.length; }
 // The writes counted when this read asks: an answer from a call that a write overlapped is dropped, so the part reads that
 // route as an ordinary call, after the write.
 const started=writeCount();
 const askedAt=Date.now();
 /** @param {string[]} list @returns {Promise<boolean>} */
 const fetchAll=async list=>{
  if(list.length>most) { const halves=await Promise.all([fetchAll(list.slice(0,most)),fetchAll(list.slice(most))]); return halves.every(Boolean); }
  const answers=await ask(connection,list);
  if(answers==='tooLarge'&&list.length>1) { const middle=Math.ceil(list.length/2); const halves=await Promise.all([fetchAll(list.slice(0,middle)),fetchAll(list.slice(middle))]); return halves.every(Boolean); }
  if(!Array.isArray(answers)) return false;
  if(writeCount()!==started) { if(stats) stats.dropped++; return false; }
  // A 502 or 504 is one route failing this once, not the Engine's answer: it is asked again, as an ordinary call.
  for(const one of answers) if(one.status<500) {
   const key=keptKey(connection.address,one.path); const answer={status:one.status,body:one.body??null,writes:started};
   // A revealed key never lands: it is a secret, and a provider's key and its address are read in the same call, so a
   // later read never pairs one with the other read anew (#3216).
   scope.set(key,answer); if(!one.path.startsWith('/api/env/reveal')) landRead(key,answer,askedAt);
  }
  return true;
 };
 /** @returns {Promise<boolean>} */
 const askMine=async()=>{
  if(!mine.length) return true;
  try { return await fetchAll(mine); }
  finally {
   for(const [key,{done,asking}] of settle) {
    done(scope.get(key)??null);
    // Only an entry still this read's is dropped: a write meanwhile has cleared the map, and another read may hold the key.
    if(askedReads.get(key)===asking) askedReads.delete(key);
   }
  }
 };
 const [asked,joined]=await Promise.all([askMine(),Promise.all(theirs.map(async([key,asking])=>{
  const answer=await asking;
  if(!answer||answer.writes!==writeCount()||answer.writes!==started) return false;
  scope.set(key,answer);
  return true;
 }))]);
 if(stats) stats.engineMs+=performance.now()-began;
 return asked&&joined.every(Boolean);
}
