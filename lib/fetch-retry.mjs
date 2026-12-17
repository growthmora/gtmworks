// A read cut by a reload of the gateway is asked again, once (#3591). The web process and the worker reach the database
// API, the Add-on and the owner through the install's gateway (nginx, scripts/install-nginx.conf) with Node's `fetch`,
// which keeps each connection open for the next request. A reload of the gateway (every switch of the serving pair and
// every route back is one) closes the idle connections its old workers hold, and a request sent on one at that moment is
// cut before any byte of an answer (`UND_ERR_SOCKET`): a server-side read fails, and the page or route answers 404, 503
// or a sign-in redirect for it. A read (GET or HEAD) cut that way is sent again once, on another connection, as browsers
// do and RFC 9110 §9.2.2 allows for an idempotent request; a write is never sent again, nor a request its caller gave up
// on. A request that got an answer's head is never retried: what is cut after it is the body's own error.
//   installFetchRetry()   at a process's start, before anything reads the global `fetch`

/** The ways Node's fetch says its connection closed under a request before it was answered. */
const cutCodes=new Set(['UND_ERR_SOCKET','UND_ERR_CLOSED','ECONNRESET','EPIPE']);
const retried=new Set(['GET','HEAD']);
const installed=Symbol.for('gtmworks.fetchRetry');

/** The method of a fetch call, as fetch reads it. @param {Parameters<typeof fetch>[0]} input @param {RequestInit} [init] */
const methodOf=(input,init)=>(init?.method??(input instanceof Request?input.method:'GET')).toUpperCase();
/** Whether a fetch failed because its connection was closed under it. @param {unknown} error */
const cut=error=>{
 const cause=/** @type {{cause?:{code?:unknown}}|null} */ (error)?.cause;
 return error instanceof TypeError&&typeof cause?.code==='string'&&cutCodes.has(cause.code);
};

/** `fetcher`, with a read whose connection was cut before any answer sent again once.
 * @param {typeof fetch} fetcher @returns {typeof fetch} */
export function retryingFetch(fetcher) {
 const wrapped=/** @type {typeof fetch} */ (async(input,init)=>{
  try { return await fetcher(input,init); } catch(error) {
   const signal=init?.signal??(input instanceof Request?input.signal:null);
   if(!cut(error)||!retried.has(methodOf(input,init))||signal?.aborted) throw error;
   return fetcher(input,init);
  }
 });
 return Object.assign(wrapped,{[installed]:true});
}

/** Puts the retry on this process's global `fetch`, once. */
export function installFetchRetry() {
 if(/** @type {any} */ (globalThis.fetch)[installed]) return;
 globalThis.fetch=retryingFetch(globalThis.fetch.bind(globalThis));
}
