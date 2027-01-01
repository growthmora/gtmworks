import { webRole } from './web-role.mjs';

// Which web process acts for what the install's web holds while Agents work (#4494, ADR 0081): the Turns on the Engines'
// sockets, the requests they wait on, the Screens' control. One process acts at a time. Another may follow the same
// sessions beside it, since the Engine sends every event to each socket that resumed a session
// (docs/engine-probes/conversation-socket.md, part 23), so a takeover moves the right to act and nothing else.
//
//   holder    follows and acts: the install's one web process, as it starts
//   draining  asked to give: what it began goes on acting, and no new write begins here
//   lent      gave its record and waits to hear it was taken: nobody acts. Not taken in time, it is the holder again
//   follower  gave: follows what it held, acts no more, and passes each request on to the process that holds (`peer`)
//   taking    about to hold: follows beside the holder, and passes requests on to it
//   claiming  asked for the record: writes wait here until it holds, or does not; the rest is still passed on
//   page      a page process (lib/web-role.mjs): neither follows nor acts; one that knows who holds (`peer`, lib/web-place.mjs)
//             passes on to it what is the holder's
//
// The state is the process's own, not a bundle's: the web server and each Next bundle load a copy of this module.
// It is also in the browser's bundle (lib/open-turns-read.mjs), so it imports nothing of Node's.

/** @typedef {'holder'|'draining'|'lent'|'follower'|'taking'|'claiming'|'page'} Phase */
/** @type {{phase:Phase|null,peer:string|null,acts:number,waiters:Set<()=>void>,later:(()=>void)[],moved:AbortController}} */
const state=/** @type {any} */(globalThis)[Symbol.for('gtmworks.holding')]??={phase:null,peer:null,acts:0,waiters:new Set(),later:[],moved:new AbortController()};

/** @returns {Phase} */
export const phase=()=>state.phase??(webRole()==='page'?'page':'holder');
/** Whether this process may act for a Turn now. */
export const holds=()=>{ const now=phase(); return now==='holder'||now==='draining'; };
/** Whether this process may keep an Engine's socket open: to act, or to follow. */
export const follows=()=>phase()!=='page';
/** The process that holds in this one's place, by its address on the install's network; null when none is known. */
export const holderAddress=()=>{ const now=phase(); return now==='follower'||now==='taking'||now==='claiming'||now==='page'?state.peer:null; };
/** Whether a write that begins now waits: who holds is being settled. */
export const settling=()=>{ const now=phase(); return now==='draining'||now==='lent'||now==='claiming'; };

const wake=()=>{ const waiting=[...state.waiters]; state.waiters.clear(); for(const each of waiting) each(); };
/** @param {Phase} next @param {string|null} [peer] */
export function enter(next,peer=null) {
 state.phase=next; state.peer=peer;
 // What was put off is the holder's to do. A process that gave has it done by the one that took.
 if(next==='holder') for(const act of state.later.splice(0)) act();
 if(next==='follower'||next==='page') state.later.length=0;
 // The live reads and sockets of people's pages here go to the process that took; those opened here
 // later are passed on, and are ended once the gateway's route is written (lib/passed-on.mjs).
 if(next==='follower') { const gone=state.moved; state.moved=new AbortController(); gone.abort(); }
 wake();
}
/** Resolves with the next change of the phase or of what is under way here, or after `ms`. @param {number} ms @returns {Promise<void>} */
export const changed=ms=>new Promise(resolve=>{
 const done=()=>{ clearTimeout(timer); state.waiters.delete(done); resolve(); };
 const timer=setTimeout(done,ms);
 state.waiters.add(done);
});
/** Resolves once who holds is settled. */
export async function settled() { while(settling()) await changed(1000); }

/** One act under way, which a takeover waits for: its end, called once. @returns {()=>void} */
export function begins() {
 let open=true; state.acts++;
 return ()=>{ if(!open) return; open=false; state.acts--; if(!state.acts) wake(); };
}
/** How many acts are under way here. */
export const underWay=()=>state.acts;
// Put off by a process that follows: an answer the Engine is owed (a request gtmworks does not take, a connection card, a
// stop's mark). The holder does it at once. More than this many are let go, the oldest first: the holder did them.
const laterMost=200;
/** Done now by the process that holds; put off by one that may yet hold, and done as it does. @param {()=>void} act */
export function asHolder(act) {
 if(holds()) { act(); return; }
 state.later.push(act);
 if(state.later.length>laterMost) state.later.shift();
}
/** Aborted as this process gives what it holds to another: what it serves people's pages ends, and they connect again. */
export const movedAway=()=>state.moved.signal;

/** The close code of a page's socket that another process takes from here on: the page opens it again at once. */
export const movedCode=1012;
/** The last line of a live read here once another process holds: the page reads again at once, and loses nothing.
 * @typedef {{moved:true}} LiveMoved */
/**
 * `source`'s values until this process gives what it holds, then `{moved:true}` and the end.
 * @template T @param {AsyncIterable<T>} source @param {AbortSignal} [moved] @returns {AsyncIterableIterator<T|LiveMoved>}
 */
export function untilMoved(source,moved=movedAway()) {
 const inner=source[Symbol.asyncIterator]();
 let tell=()=>{};
 const away=new Promise(resolve=>{ tell=()=>resolve('moved'); if(moved.aborted) tell(); else moved.addEventListener('abort',tell,{once:true}); });
 let over=false;
 const end=()=>{ over=true; moved.removeEventListener('abort',tell); };
 return {
  [Symbol.asyncIterator]() { return this; },
  async next() {
   if(over) return {done:true,value:undefined};
   const first=await Promise.race([inner.next(),away]);
   if(first!=='moved') { const value=/** @type {IteratorResult<T>} */(first); if(value.done) end(); return value; }
   end();
   return {done:false,value:/** @type {const} */({moved:true})};
  },
  async return(value) { end(); await inner.return?.(value); return {done:true,value}; },
 };
}
