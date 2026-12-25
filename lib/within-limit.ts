// A read that is never answered (a phone changes network, a computer sleeps in the middle of it) is over at its limit and
// counts as one that failed, its answer's body included, so its screen asks again or says so (#5015, #5016, #5021). `read`
// does the whole of it, the body too, with the signal it is given: the order of reads letting it go (`signal`,
// lib/read-order.ts) or the limit ends it. Without one of its own a read has as long as the install's proxy waits for the
// server (nginx's default, scripts/install-nginx.conf), so a slow answer is still read. An act goes through `sendAct`.
export async function withinLimit<T>(signal:AbortSignal|null,read:(signal:AbortSignal)=>Promise<T>,limit=60_000):Promise<T> {
 // One controller for both ends: `AbortSignal.any` came in Firefox 124, after the oldest this app is built for (package.json).
 const over=new AbortController();
 const ended=new Promise<never>((_,late)=>over.signal.addEventListener('abort',()=>late(over.signal.reason),{once:true}));
 const timer=setTimeout(()=>over.abort(),limit); signal?.addEventListener('abort',()=>over.abort(),{once:true});
 try { return await Promise.race([read(over.signal),ended]); } finally { clearTimeout(timer); }
}

/** One act sent and its whole answer: whether it was accepted, and its body. It throws when no answer of the app's came, so the
 * act may have been done (#5072): none within `limit`, one that stopped before its end, or the proxy's own page for a server
 * still at work past the proxy's minute. No signal: leaving the screen does not call an act back. */
export async function sendAct<T extends object>(url:string,init:RequestInit,limit?:number):Promise<{ok:boolean,body:Partial<T>}> {
 return withinLimit(null,async signal=>{
  const response=await fetch(url,{...init,cache:'no-store',signal});
  const body=await response.json().catch(cut=>{ if(response.ok||response.status>=500) throw cut; return null; }) as Partial<T>|null;
  return {ok:response.ok,body:body??{}};
 },limit);
}
