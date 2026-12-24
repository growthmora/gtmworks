import { AsyncLocalStorage } from 'node:async_hooks';

// The Engine's answers one Settings read fetched together beforehand (#2478). A Settings part reads every Agent's
// profile, which is many of the Engine's read routes; gtmworks's plugin answers them in one call (read-batch.mjs) and
// the answers are kept here for the length of that one read, under the Engine and the path asked. The part's own code
// is unchanged: when it asks the Engine for one of those paths it is handed the kept answer instead of making the call.
//
// A scope lasts one read of one request and is never shared between requests, so no answer outlives the read it was made
// for (keeping the last good read across requests is the web process's own, ADR 0030 point 4). Any write the read's code
// makes drops every kept answer, so a read after a write is a fresh one.
// A `lost` answer is no answer: the route had not answered in the plugin's time, or the call's. It reads as the 504 it is.
/** @typedef {{status:number,body:unknown,writes:number,lost?:boolean}} KeptAnswer */
// The scope running now, and what it spent, are on `globalThis` as the answers below are: a page's bundle runs this module more
// than once in one process, and the copy that calls the Engine (wire.mjs) saw no scope where another had begun one, so the
// Skills page asked the Engine again, call by call, for what it had just been given in one.
/** @type {AsyncLocalStorage<Map<string,KeptAnswer>>} */
const scopes=/** @type {any} */(globalThis)[Symbol.for('gtmworks.engineReadScopes')]??=new AsyncLocalStorage();

// What one scope spent on the Engine's answers (#3216), for the read's Server-Timing and its settings_part_read line: how
// long it waited on the plugin's calls (its own, or another read's it joined), and how many routes it asked, joined while
// another read was asking them, or took from an answer that landed since its page was drawn. `since` is when the page
// the read is for was drawn (the server's own clock), 0 for a read that may take no landed answer. `landedAt` is when the
// oldest landed answer it took was asked of the Engine, 0 when it took none: the read is only as new as that answer, so its
// `readAt` says so (app/api/settings-parts/route.ts), and a saved value is never shown as read later than it was.
// `calls` is how many calls of its own it made of the Engine (the plugin's batch, and each route it read one by one), and
// `slowest` the route of the longest of them with its `slowestMs` (#3266): its path alone, no profile, query or other id,
// so a slow part's line names the call it waited on. `dropped` counts its batches a write overlapped (a write in another
// request, or one the read made), whose answers were dropped and asked again.
// The rest says where a read's time went when no call of its own was slow (a keys read took 21 s while its slowest call is
// logged as 0 ms): `joinMs`, of `engineMs`, is the time every route it asked itself had landed and it waited only for a route
// another read had asked; `last` is the route that landed last of a batch's, with `lastMs` from when the read asked for it;
// `lost` counts the routes the Engine gave no answer for in the batch's time; `callsMs` is the time at least one call of its
// own outside the batch was open, each call's wait for a turn on the listener included; and `queueMs` is its wait behind the
// Company's other key reads and changes (lib/provider-keys.mjs).
/** @typedef {{since:number,engineMs:number,asked:number,joined:number,landed:number,landedAt:number,calls:number,slowest:string,slowestMs:number,dropped:number,joinMs:number,last:string,lastMs:number,lost:number,callsMs:number,open:number,openedAt:number,queueMs:number}} ScopeStats */
/** @type {WeakMap<Map<string,KeptAnswer>,ScopeStats>} */
const stats=/** @type {any} */(globalThis)[Symbol.for('gtmworks.engineReadStats')]??=new WeakMap();
/** Runs `work` with an empty scope of kept answers. `since` lets it take the answers of routes asked of the Engine since then
 * (`landedReads`). @template T @param {()=>Promise<T>} work @param {{since?:number}} [options] @returns {Promise<T>} */
export const inReadScope=(work,{since=0}={})=>{
 const scope=new Map();
 stats.set(scope,{since:Number.isFinite(since)&&since>0?since:0,engineMs:0,asked:0,joined:0,landed:0,landedAt:0,calls:0,slowest:'',slowestMs:0,dropped:0,
  joinMs:0,last:'',lastMs:0,lost:0,callsMs:0,open:0,openedAt:0,queueMs:0});
 return scopes.run(scope,work);
};
/** The scope the code running now is in, or undefined. */
export const readScope=()=>scopes.getStore();
/** What the scope running now spent on the Engine's answers so far, or undefined outside a scope. @returns {ScopeStats|undefined} */
export const readStats=()=>{ const scope=scopes.getStore(); return scope?stats.get(scope):undefined; };
// A call's route as a log line may hold it: its path without the query, and every segment that could name something of a
// Company's (a profile, an app, a session, a Skill, a job) or carry an id put as `:name`. Only a segment of plain lowercase
// words that follows no such collection stays, so a profile name, which can be any such word, never passes.
const naming=new Set(['p','profiles','servers','sessions','skills','runs','jobs','tasks','plugins']);
/** @param {string} path */
const routeOf=path=>String(path).split('?')[0].split('/').map((part,at,parts)=>
 at===0?part:naming.has(parts[at-1]??'')&&!(parts[at-1]==='plugins'&&part==='gtmworks')||!/^[a-z_][a-z0-9_-]{0,23}$/.test(part)||/^(?:ag|co)-/.test(part)?':name':part).join('/');
/** One call the scope running now made of the Engine, and how long it took. @param {string} path @param {number} ms */
export const noteCall=(path,ms)=>{
 const spent=readStats(); if(!spent) return;
 spent.calls++;
 if(ms>=spent.slowestMs) { spent.slowestMs=ms; spent.slowest=routeOf(path); }
};
/** A call of its own the scope running now began (not a batch, which `engineMs` holds): run what it returns once it has ended.
 * @param {string} path @returns {()=>void} */
export const callBegan=path=>{
 const spent=readStats(); const began=performance.now();
 if(spent&&spent.open++===0) spent.openedAt=began;
 return ()=>{
  noteCall(path,performance.now()-began);
  if(spent&&--spent.open===0) spent.callsMs+=performance.now()-spent.openedAt;
 };
};
/** A route of a batch the scope running now waited for landed. @param {string} path @param {number} ms from when it was asked for */
export const noteLanded=(path,ms)=>{
 const spent=readStats();
 if(spent&&ms>=spent.lastMs) { spent.lastMs=ms; spent.last=routeOf(path); }
};
/**
 * The path a reveal of one variable is asked under in a batch and kept under (#2499): the reveal route takes a POST with the
 * profile and the variable in its body, which has no path of its own. gtmworks's plugin answers this form
 * (gtmworks-plugin/profile_reads.py) with the Engine's own reveal route. Spelled here, not in read-paths.mjs, which imports
 * wire.mjs, which asks for it.
 * @param {string} profile @param {string} key
 */
export const revealRead=(profile,key)=>`/api/env/reveal?profile=${encodeURIComponent(profile)}&key=${encodeURIComponent(key)}`;
/** @param {string} address @param {string} path */
export const keptKey=(address,path)=>`${address}\u0000${path}`;

// What every read of this process shares, held on `globalThis` (#3216): the web process runs the routes and the pages bundled
// apart, and a server module can be loaded outside both, so one Engine module can have several copies in one process; a write
// made through any copy must drop what every copy holds, as lib/settings-part-kept.mjs keeps one store for the same reason.
/** @type {{asked:Map<string,Promise<KeptAnswer|null>>,writes:number,landed:Map<string,{answer:KeptAnswer,asked:number}>,sweep:ReturnType<typeof setTimeout>|null,sweepAt:number}} */
const shared=(/** @type {any} */ (globalThis))[Symbol.for('gtmworks.engineReadScope')]??={asked:new Map(),writes:0,landed:new Map(),sweep:null,sweepAt:Infinity};

// The routes being asked of the Engine now, by every read of this process: a part that wants a route another part has
// already asked for waits for that answer instead of asking again (#2478). The Models section's parts are read together
// and several want the same model lists, sign-ins and variables; an entry lives only while its call is in flight, so no
// answer is kept past the reads that were asking at the time, and any write drops them all (wire.mjs manage).
export const askedReads=shared.asked;
// How many writes this process has made to the Engine, counted at the start and at the end of each (wire.mjs manage). An
// answer is kept with the count it was asked under and is used only while the count is the same: a read that overlaps a
// write, in this request or another, never hands the answer from before the write to a part that reads after it.
export const writeCount=()=>shared.writes;
/** A write to the Engine began or ended: no answer asked before now is current, and none in flight is joined. */
export const noteWrite=()=>{ shared.writes++; askedReads.clear(); landedReads.clear(); };

// The answers of routes this process asked of the Engine lately, each with when it was asked (#3216). The parts of one
// Settings page are read one after another (the browser asks a few at once, and holds the reads behind what is shown until
// the parts with nothing to show are read), and most want the same routes: the Providers screen's five parts asked 205
// routes for a Company of 20 Agents, 113 of them different, and the plugin answers them two at a time. A read takes an answer
// asked of the Engine at or after the moment its page was drawn (its scope's `since`), so every part of that page is still
// read from the Engine after the page was drawn, and no route is asked twice for it. A read asked again after a failed or
// waiting one names no `since` (app/settings-part-read.tsx), so it asks the Engine itself. An answer is held `landedFor` at
// most, `mostLanded` answers at most, and any write through this process drops them all, as it drops those in flight. An
// answer is the Engine's for its route, whoever's read asked it (as a joined one in flight always was): each read checks
// its reader's Role and section before it asks, and takes only the routes it asks itself. A read that took one is only as
// new as the oldest it took (`landedAt`), so a change the Engine got another way shows as the age it really has.
export const landedFor=30000;
const mostLanded=5000;
const landedReads=shared.landed;
/** Holds the answer of a route asked of the Engine at `asked`. @param {string} key @param {KeptAnswer} answer @param {number} asked */
export const landRead=(key,answer,asked)=>{
 landedReads.delete(key); landedReads.set(key,{answer,asked});
 while(landedReads.size>mostLanded) landedReads.delete(/** @type {string} */ (landedReads.keys().next().value));
 sweepLanded(asked+landedFor);
};
// The answers past `landedFor` are let go once reads stop, not only when their route is asked again, each at its own time:
// one sweep at a time, set for the earliest answer's end and never keeping the process alive, drops each one past its time
// (a newer answer of its route replaced it in place, with its own time) and sets the next for the earliest left.
/** @param {number} at the earliest end of an answer held */
const sweepLanded=at=>{
 if(at===Infinity||shared.sweep&&shared.sweepAt<=at) return;
 if(shared.sweep) clearTimeout(shared.sweep);
 const timer=setTimeout(()=>{
  shared.sweep=null; shared.sweepAt=Infinity;
  const now=Date.now(); let next=Infinity;
  for(const [key,held] of landedReads) if(now-held.asked>=landedFor) landedReads.delete(key); else next=Math.min(next,held.asked+landedFor);
  sweepLanded(next);
 },Math.max(0,at-Date.now()));
 timer.unref?.();
 shared.sweep=timer; shared.sweepAt=at;
};
/** The answer of a route asked of the Engine at or after `since` and still current, with when it was asked, or undefined.
 * @param {string} key @param {number} since @returns {{answer:KeptAnswer,asked:number}|undefined} */
export const landedSince=(key,since)=>{
 const held=landedReads.get(key);
 if(!held) return undefined;
 if(Date.now()-held.asked>=landedFor||held.answer.writes!==shared.writes) { landedReads.delete(key); return undefined; }
 return since>0&&held.asked>=since?held:undefined;
};
