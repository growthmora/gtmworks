// The held write of the isolated pair handoff proof's slow cases (#3694, scripts/check-install-pair-handoff.mjs
// `faultNow`): a POST to a page whose body is streamed in two halves, the fault landing between them, so the write is in
// flight on the candidate when it fails. Just after a commit's reload an old nginx worker can still take a new
// connection the old way, to A (runs 564d698 and 6 of 73ce4fc): the write then never reached the candidate, and its line
// "a write in flight on the candidate at the fault" judged a case the run never arranged.
// The gateway writes a request's line only once the request ends, so before the fault where the write went is read from
// the candidate's own sockets (`socketWatcher`), and a write that did not reach it is dropped and sent again on a new
// connection.

/**
 * The candidate's connection that took the write's first part, or null: one of the gateway's connections (`gateway`, its
 * addresses) that no sample taken before `since` (the write's start, on the watcher's wall clock) shows, which had
 * received at least `firstPart` bytes (the body's first half, so its head makes it more) in a sample from `since` on.
 * Each page part reaches the candidate on a connection of its own (the gateway keeps none open to it), so one open
 * before the write began is another request's. A probe's GET, at most a few kB with its cookie, is under the first part.
 * @param {{samples:{at:number,connections:{peer:string,rx?:number,received?:number|null}[]}[],gateway:string|string[]|null,since:number,firstPart:number}} watched
 */
export function reachedCandidate({samples,gateway,since,firstPart}) {
 const gateways=[gateway??[]].flat().filter(Boolean);
 const ours=(/** @type {{peer:string}} */ found)=>gateways.some(address=>String(found.peer).startsWith(`${address}:`));
 const earlier=new Set((samples??[]).filter(sample=>sample.at<since).flatMap(sample=>(sample.connections??[]).filter(ours).map(found=>found.peer)));
 for(const sample of samples??[]) {
  if(sample.at<since) continue;
  const found=(sample.connections??[]).find(found=>ours(found)&&!earlier.has(found.peer)&&typeof found.received==='number'&&found.received>=firstPart);
  if(found) return found.peer;
 }
 return null;
}

/**
 * Sends the held write until its first part reaches the candidate, at most `tries` times, each a new write on a new
 * connection. `attempt(n)` sends one write's first part and answers whether it reached the candidate (`reached`), with
 * `go` (send the rest: the fault lands first) and `drop` (close its connection before the rest, so it is never answered
 * nor stored). A write that did not reach the candidate is dropped and another sent; the last one is kept wherever it
 * went, so the case's fault still lands, and the case is recorded not arranged (`arranged` false): its line is then not
 * observed, never failed by a write the gateway's routing sent to A.
 * @template {{pair:string,reached:boolean,go:()=>void,drop:()=>void}} T
 * @param {(n:number)=>Promise<T>} attempt
 * @param {{tries?:number}} [options]
 * @returns {Promise<T&{arranged:boolean,tries:number,abandoned:string[]}>}
 */
export async function arrangeHeld(attempt,{tries=3}={}) {
 /** @type {string[]} */
 const abandoned=[];
 for(let n=1;;n++) {
  const sent=await attempt(n);
  if(sent.reached||n>=tries) { sent.go(); return {...sent,arranged:sent.reached,tries:n,abandoned}; }
  sent.drop();
  abandoned.push(sent.pair);
 }
}

/**
 * The held write's fault as one injection shared by every path that lands it (#3710): the kept write's own, between its
 * halves, and the fallback once its answer settles. The first call starts `fault()`; every later call, also one made
 * while it is still pending, gets that same promise, so the candidate is never paused twice, and a rejected injection
 * reaches each caller once and is never retried.
 * @template T
 * @param {()=>Promise<T>} fault
 * @returns {()=>Promise<T>}
 */
export function faultOnce(fault) {
 /** @type {Promise<T>|null} */
 let injected=null;
 return ()=>injected??=fault();
}
