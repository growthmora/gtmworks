// The Plan board Add-on's disorderly test mode (#3082, ADR 0064, after the fake Engine's of #2756): from a seed, it holds
// each answer of the board's API a moment, so two reads in flight are answered in either order and a write's answer may
// come after the change it made reached the page on the live socket, and it has the page that wrote read its board again after each
// write, so a page's controls and its writes' answers meet a board made of new objects. A race in the page then fails with
// a seed that replays it, before it reaches the merge queue as a flake. It is off unless `PLAN_BOARD_DISORDER` holds a
// seed (the test stack alone sets it: `./ci.sh disorder <seed>`, scripts/disorder.mjs), and it changes nothing the store
// writes: only when answers and reads come.
//
// It never does what a real network cannot. An answer is held whole: what it writes and its end go out at one moment, in
// their order. The socket's frames keep their order (one stream carries them). A read again is the page's own: the socket
// tells the page a card it shows changed (`{kind:'mirror'}`, live.mjs) as the write arrives, and the page reads the board
// as it does for a mirror (public/page/board.js refresh) once every write it is waiting on is answered, while the regions
// those writes hold busy are still held (#3068), so a test that waits for them waits for it. It asks for a read; it does
// not make one land between two writes queued together. Only the page whose write it was (the write's
// `X-Plan-Board-Page`, its socket's `page`) is told: a write made by a test's own request, or another person's page,
// reads nothing again, so what a spec counts of another page's reads and frames stays as it is.
//
// The same seed gives the same delays: each is drawn from the seed, what is held (a request's method and path with its
// ids taken out) and how many of those came before in the same spec file, never from the clock, so a failure replays with
// its seed. The Add-on runs for a lane's whole run, through many spec files: the count starts again with each file, which
// the test stack names in `PLAN_BOARD_DISORDER_SPEC` (the lane's seed marker, tests/fresh-seed.ts, written as a file's first
// test restores the lane's seed), so `npx playwright test <one file>` draws the delays that file drew in the run, as the
// fake Engine started for each file does.

import { readFileSync } from 'node:fs';

/** The longest an answer is held, in milliseconds: inside a test's own waits, as a slow network's jitter is. */
export const MOST = 250;

// FNV-1a over the text: a seed or a name as 32 bits.
function hash(text) {
 let value=0x811c9dc5;
 for(let at=0;at<text.length;at++) { value^=text.charCodeAt(at); value=Math.imul(value,0x01000193)>>>0; }
 return value;
}
// One draw of mulberry32 from a 32-bit state: a number in [0, 1).
function draw(state) {
 let t=(state+0x6d2b79f5)>>>0;
 t=Math.imul(t^(t>>>15),t|1);
 t^=t+Math.imul(t^(t>>>7),t|61);
 return ((t^(t>>>14))>>>0)/4294967296;
}

/** The seed a value holds, as a number, or null when the mode is off (unset or empty). @param {unknown} value */
export function seedOf(value) {
 const text=String(value??'').trim();
 return text?hash(text):null;
}

/** A request's path with what changes from run to run taken out (ids, numbers), so the same request draws the same delay. @param {unknown} path */
export const kindOfPath=path=>String(path??'').split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi,'#').replace(/[0-9a-f]{12,}/gi,'#').replace(/\d+/g,'#');

/**
 * @typedef {{watch:(board:string,on:{mirror?:()=>void,page?:string}&Record<string,any>)=>()=>void}} Watching
 * @typedef {{seed:number,delay:(kind:string)=>number,watched:<S extends Watching>(store:S)=>S,hold:(request:import('node:http').IncomingMessage,response:import('node:http').ServerResponse)=>void}} Disorder
 */
/**
 * The mode for one seed, or null when the seed is null. `watched(store)` is the store the live socket watches boards
 * through, so a page's write can have that page read its board again; `hold(request, response)` holds one answer of the API.
 * `spec` names the spec file running now: the counts start again when it changes.
 * @param {number|null} seed @param {{most?:number,timer?:(run:()=>void,ms:number)=>unknown,spec?:()=>string}} [options] @returns {Disorder|null}
 */
export function disorder(seed,{most=MOST,timer=setTimeout,spec=()=>''}={}) {
 if(seed===null) return null;
 const seen=new Map();
 let counting=spec();
 /** The delay of the next of `kind`: none half the time, otherwise up to `most` milliseconds. @param {string} kind */
 function delay(kind) {
  const now=spec();
  if(now!==counting) { counting=now; seen.clear(); }
  const n=seen.get(kind)??0; seen.set(kind,n+1);
  const value=draw((seed^hash(`${kind}#${n}`))>>>0);
  return value<0.5?0:Math.round((value-0.5)*2*most);
 }
 /** @type {Map<string,Set<()=>void>>} Each open board socket's way to have its page read the board again, by the page's name. */
 const readers=new Map();
 /** @type {Disorder['watched']} */
 const watched=store=>Object.assign(Object.create(store),{
  watch:(/** @type {string} */ board,/** @type {{mirror?:()=>void,page?:string}&Record<string,any>} */ on)=>{
   const unwatch=store.watch(board,on);
   const page=on.page;
   if(!page) return unwatch;
   const reread=()=>on.mirror?.();
   const ofPage=readers.get(page)??new Set();
   readers.set(page,ofPage.add(reread));
   return ()=>{ ofPage.delete(reread); if(!ofPage.size&&readers.get(page)===ofPage) readers.delete(page); unwatch(); };
  },
 });
 /** The page that wrote told to read its board again, as its write arrives. @param {string} page */
 const readAgain=page=>{ for(const reread of [...readers.get(page)??[]]) reread(); };
 /** @type {Disorder['hold']} */
 function hold(request,response) {
  const path=String(request.url??'');
  if(!path.startsWith('/api/')) return;
  const method=request.method??'GET';
  const wrote=method!=='GET'&&method!=='HEAD';
  const page=request.headers?.['x-plan-board-page'];
  if(wrote&&typeof page==='string') readAgain(page);
  const wait=delay(`${method} ${kindOfPath(path)}`);
  const end=response.end.bind(response), write=response.write.bind(response);
  if(wait===0) return;
  let due=false; const held=/** @type {['write'|'end',any[]][]} */([]);
  timer(()=>{ due=true; for(const [what,args] of held.splice(0)) (what==='end'?end:write)(...args); },wait);
  response.write=/** @type {any} */((/** @type {any[]} */ ...args)=>{ if(due) return write(...args); held.push(['write',args]); return true; });
  response.end=/** @type {any} */((/** @type {any[]} */ ...args)=>{ if(due) return end(...args); held.push(['end',args]); return response; });
 }
 return {seed,delay,watched,hold};
}

/** The spec file a marker names (its first line), or '' while there is none. @param {string|undefined} marker */
export const specIn=marker=>()=>{ if(!marker) return ''; try { return readFileSync(marker,'utf8').split('\n')[0]; } catch { return ''; } };

/** The mode the environment asks for: `PLAN_BOARD_DISORDER` holds the seed, or it is off; `PLAN_BOARD_DISORDER_SPEC` the marker. */
export const disorderFromEnvironment=()=>disorder(seedOf(process.env.PLAN_BOARD_DISORDER),{spec:specIn(process.env.PLAN_BOARD_DISORDER_SPEC)});
