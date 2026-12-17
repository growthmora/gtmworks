// How gtmworks's web server stops (#3651). Told to stop (SIGTERM, SIGINT), it takes no new connection, so the gateway
// sends the next request to the other generation at once (a refused connection is one nginx tries elsewhere), closes
// the connections that wait idle, and finishes every request it was already answering, for at most `drainMs`; only
// then does it end what is left. Ending them all at once cut a page a candidate was half-way through rendering, and the
// gateway asked A for it again from the start: over a second for the visitor (#3651, run 662c179). A stream that stays
// open by design (the Conversation's live read) is what the bound is for: it ends there, and its page opens it again.
//   const stopping=drainOnClose(server)   once, as the server is made
//   await stopping.close()                resolves with how many requests were still open at the bound

/** Five seconds: a page renders in well under one, and Docker's own wait before it kills a container is ten. */
export const drainMs=5000;

/**
 * @param {import('node:http').Server} server
 * @param {{bound?:number}} [options]
 */
export function drainOnClose(server,{bound=drainMs}={}) {
 /** @type {Set<import('node:http').ServerResponse>} */
 const open=new Set();
 /** @type {(() => void)|null} */
 let settle=null;
 server.on('request',(_request,response)=>{
  open.add(response);
  response.once('close',()=>{ open.delete(response); if(!open.size) settle?.(); });
 });
 /** @type {Promise<number>|null} */
 let closing=null;
 return {
  /** The requests being answered now. */
  inFlight:()=>open.size,
  close:()=>closing??=new Promise(resolve=>{
   const done=()=>{ clearTimeout(cut); settle=null; const left=open.size; server.closeAllConnections(); resolve(left); };
   const cut=setTimeout(done,bound);
   settle=done;
   server.close();
   server.closeIdleConnections();
   if(!open.size) done();
  }),
 };
}
