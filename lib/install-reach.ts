'use client';
import { useSyncExternalStore } from 'react';

// Whether the install answers (#5796, ADR 0115): the one place of a page that knows, and the one rule by which every live part of it
// is opened again. A part that could not reach the install says so (`doubtReach`), and the install is then asked itself, again and
// again with growing waits, until it answers. Two misses in a row, or a browser off its network, and the page is cut off: since the
// first miss, which the page says in one line (app/reach-line.tsx). Parts that wait go on together at the word `onReach`: the
// install answers again, or the browser found its network or the computer woke with the install in reach.
const waits=[1000,3000,10_000,30_000];
const waitFor=(tries:number)=>waits[Math.min(tries,waits.length-1)];
// A server that is there but takes this long answers nobody.
const answerWithin=5000;
// A page on screen whose clock went on this far between two beats was asleep with its computer.
const beat=5000, slept=20_000;

const state:{since:number|null,missed:number,cut:boolean,asking:AbortController|null,timer?:ReturnType<typeof setTimeout>}={since:null,missed:0,cut:false,asking:null};
const drawn=new Set<()=>void>(), parts=new Set<()=>void>(), cuts=new Set<()=>void>();
const all=(told:Set<()=>void>)=>{ for(const each of [...told]) each(); };
const asks=new Set<(answers:boolean)=>void>();
const settle=(answers:boolean)=>{ for(const each of [...asks]) { asks.delete(each); each(answers); } };

/** Whether an answer is a gateway's that found no server behind it: it speaks its own words, and the install JSON, a read it failed included. */
export const noInstall=({status,headers}:Response)=>status>=502&&status<=504&&!headers.get('content-type')?.includes('json');

/** When the page lost the install, in ms, or null while it answers. */
export const cutOffSince=()=>state.cut?state.since:null;
const watch=(changed:()=>void)=>{ drawn.add(changed); return ()=>{ drawn.delete(changed); }; };
export const useCutOffSince=()=>useSyncExternalStore(watch,cutOffSince,()=>null);

function missed(now=false) {
 state.since??=Date.now(); state.missed+=1;
 if(!state.cut&&(now||state.missed>1)) { state.cut=true; all(cuts); all(drawn); settle(false); }
}
/** Asks the install now. Parts are told to go on where it had not answered before. */
async function ask() {
 clearTimeout(state.timer); state.timer=undefined; state.asking?.abort();
 const mine=state.asking=new AbortController(), late=setTimeout(()=>mine.abort(),answerWithin);
 const answers=await fetch('/api/health',{cache:'no-store',signal:mine.signal}).then(answer=>{ void answer.body?.cancel(); return !noInstall(answer); },()=>false);
 clearTimeout(late);
 if(state.asking!==mine) return;
 state.asking=null;
 if(!answers) { missed(); askLater(); return; }
 const was=state.cut||state.missed>0; Object.assign(state,{since:null,missed:0,cut:false});
 all(drawn); if(was) all(parts); settle(true);
}
const askLater=()=>{ clearTimeout(state.timer); state.timer=setTimeout(()=>void ask(),waitFor(state.missed-1)); };
/** Said by a part that could not reach the install. */
export function doubtReach() { listen(); if(!state.asking&&state.timer===undefined) void ask(); }
/** Said by a part that could not reach the install and has something else to show: whether the install is there after all. */
export const reaches=()=>state.cut?Promise.resolve(false):new Promise<boolean>(resolve=>{ asks.add(resolve); doubtReach(); });

let listening=false;
function listen() {
 if(listening||typeof window==='undefined') return;
 listening=true;
 // The network is back, or the computer: the install is asked at once. A page that was cut off goes on as it answers; one that was not
 // goes on now, since what it holds open may have died unnoticed.
 const goOn=()=>{ state.missed=0; if(!state.cut) { state.since=null; all(parts); } void ask(); };
 addEventListener('online',goOn);
 // An install on the computer itself still answers with no network, so it is asked all the same, a moment later.
 addEventListener('offline',()=>{ state.asking?.abort(); state.asking=null; missed(true); askLater(); });
 if(navigator.onLine===false) { missed(true); askLater(); }
 // Found awake while out of sight, it is tried as it is seen again.
 let last=Date.now(), owed=false;
 const woke=()=>{ const now=Date.now(); owed||=now-last>slept; last=now; if(owed&&document.visibilityState==='visible') { owed=false; goOn(); } };
 setInterval(woke,beat); document.addEventListener('visibilitychange',woke);
}
/** `goOn` is called at each moment it is worth trying again at once; `cut`, as the page is cut off, or at once on one that is. Answers how to end it. */
export function onReach(goOn:()=>void,cut?:()=>void):()=>void {
 listen(); parts.add(goOn); if(cut) { cuts.add(cut); if(state.cut) cut(); }
 return ()=>{ parts.delete(goOn); if(cut) cuts.delete(cut); };
}

/** The rule of a part that stays open (a socket): `open` is called again after it closed (`closed`), after a growing wait while the
 * install answers, and as soon as it does once it did not. `atOnce`: another process of the server takes it from here on
 * (lib/holding.mjs). `opened`: it works, so nothing is waited for and the next wait is the first again. `end`: it is not wanted any more. */
export function reopens(open:()=>void) {
 let tries=0, waiting=false, timer:ReturnType<typeof setTimeout>|undefined;
 const go=()=>{ if(!waiting) return; waiting=false; clearTimeout(timer); open(); };
 const off=onReach(()=>{ tries=0; go(); });
 return {
  /** Whether it is closed and will be opened by this rule. */
  waits:()=>waiting,
  opened() { tries=0; waiting=false; clearTimeout(timer); },
  closed(atOnce=false) {
   waiting=true; clearTimeout(timer);
   if(atOnce) { go(); return; }
   doubtReach();
   // A miss meanwhile, and it waits for the word instead.
   timer=setTimeout(()=>{ if(!state.cut&&!state.missed) go(); },waitFor(tries++));
  },
  end() { waiting=false; clearTimeout(timer); off(); },
 };
}
