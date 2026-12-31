import { unsaved } from '@/lib/quiet-moment';

// Leaving the Device app for a page the server still draws (#5792). Between two of gtmworks's pages nothing a person did is lost: what
// a page has not saved as it goes is saved while the next is on screen. A page of the server's loads in this window's place and
// would take that with it, so it is loaded once all is saved.

// Longer than this the browser asks the person itself, as it does of any page left with unsaved work.
const patience=60_000;
// A write on its way has reached the server long before; its answer is waited for this long at most.
const moment=3000;

let out=0;
/** Counts the writes this page sends, for as long as it lives. */
export function countWrites() {
 const fetch=window.fetch;
 window.fetch=async(input,init)=>{
  if(['GET','HEAD'].includes((init?.method??(input instanceof Request?input.method:'GET')).toUpperCase())) return fetch.call(window,input,init);
  out++; try { return await fetch.call(window,input,init); } finally { out--; }
 };
}
/** Resolves once nothing here is unsaved, and the browser has its network. `gone` takes the page away, which hands over what it holds as it goes;
 * `unreached` tells the person that there is no network, as the pages do (lib/link.tsx). */
export async function allSaved(gone:()=>void,unreached:()=>void) {
 // Past the press that asked: a page is taken away at once, not once the next has come.
 await null;
 if(unsaved()) gone();
 const since=Date.now(), waits=()=>{ const waited=Date.now()-since; return waited<patience&&unsaved()||waited<moment&&out>0; };
 while(waits()) await new Promise(done=>setTimeout(done,50));
 if(navigator.onLine===false) { unreached(); await new Promise(back=>addEventListener('online',back,{once:true})); }
}
