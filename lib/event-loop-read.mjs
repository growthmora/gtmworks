import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { ownerKeyMatches } from './open-turns-read.mjs';

// How long this web process kept its requests waiting on its own event loop (#3755): the pair handoff proof
// (scripts/check-install-pair-handoff.mjs) reads it every second from A, straight at A's address, to tell a Member's slow
// answer that A's own work held up (an Agent Turn's stream, a server render) from one held up anywhere else on the host.
// Each read answers what happened since the read before it and starts a new interval: the loop's delay (Node's
// histogram, in ms: its most, its 99th percentile and its mean) and how busy the loop was (its utilization, 0 to 1). A
// read the loop answers late still reports the delay that made it late. It answers this install's web processes and its
// proof alone, by the key they derive from the service key (lib/open-turns-read.mjs ownerKey), never a browser.

export const eventLoopPath='/api/event-loop';
// 10 ms is the histogram's finest step Node keeps cheap; a wait that matters here is hundreds of ms.
const resolution=10;
/** @type {ReturnType<typeof monitorEventLoopDelay>|null} */ let histogram=null;
/** @type {ReturnType<typeof performance.eventLoopUtilization>|null} */ let busySince=null;
let since=0;

/** Starts watching the loop the first time it is asked; the first read says only that it began. */
function watching() {
 if(histogram) return false;
 histogram=monitorEventLoopDelay({resolution});
 histogram.enable();
 busySince=performance.eventLoopUtilization();
 since=performance.now();
 return true;
}

const ms=(/** @type {number} */ nanoseconds)=>Number.isFinite(nanoseconds)?Math.round(nanoseconds/1e5)/10:null;

/** What the loop did since the last read, and a new interval begun. @returns {{began:boolean,ms:number,max:number|null,p99:number|null,mean:number|null,busy:number|null}} */
export function eventLoopSince() {
 const began=watching();
 const live=/** @type {NonNullable<typeof histogram>} */ (histogram);
 const busy=performance.eventLoopUtilization(busySince??undefined);
 const read={began,ms:Math.round(performance.now()-since),max:live.count?ms(live.max):null,p99:live.count?ms(live.percentile(99)):null,mean:live.count?ms(live.mean):null,busy:began?null:Math.round(busy.utilization*1000)/1000};
 live.reset(); busySince=performance.eventLoopUtilization(); since=performance.now();
 return read;
}

/** The answer to a read: the loop's interval for this install's web processes and its proof alone.
 * @param {string|null} key @param {Record<string,string|undefined>} [env] */
export async function eventLoopAnswer(key,env=process.env) {
 if(!await ownerKeyMatches(key,env)) return {status:403,body:{error:'Not allowed'}};
 return {status:200,body:eventLoopSince()};
}
