// A read cut by a reload of the gateway is asked again, once (#3591). The web process and the worker reach the database
// API, the Add-on and the owner through the install's gateway (nginx, scripts/install-nginx.conf) with Node's `fetch`,
// which keeps each connection open for the next request. A reload of the gateway (every switch of the serving pair and
// every route back is one) closes the idle connections its old workers hold, and a request sent on one at that moment is
// cut before any byte of an answer (`UND_ERR_SOCKET`): a server-side read fails, and the page or route answers 404, 503
// or a sign-in redirect for it. A read (GET or HEAD) cut that way is sent again once, on another connection, as browsers
// do and RFC 9110 §9.2.2 allows for an idempotent request; a write is never sent again, nor a request its caller gave up
// on. A request that got an answer's head is never retried: what is cut after it is the body's own error.
//
// A response body is read out as soon as its head comes, never left paused for its reader (#3893). Node's bundled undici
// throws `assert(!this.paused)` from `Parser.finish` when the socket ends while the response's body stream is paused by
// backpressure (a body larger than its stream's 64 KiB buffer whose reader is slower than the socket), and that throw is
// uncaught in the socket's `end` event: the read is lost, and a process with no handler for it would stop. The pump below
// keeps the fetch body reader waiting for each next chunk and queues it for the caller's stream, so the undici parser is
// never paused; a body stream error is logged once with the fetch's address (no query or fragment) and passed on to the
// reader. Node 24's undici 7.30 still has the assertion: the code must not pause the body stream.
//   installFetchRetry()   at a process's start, before anything reads the global `fetch`
import { redact } from './redact.mjs';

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
/** A fetch's address for a log line: its origin and path alone, never a query (a token may ride there), fragment or credentials.
 * @param {Parameters<typeof fetch>[0]} input @returns {string} */
function addressOf(input) {
 const raw=typeof input==='string'?input:input instanceof URL?input.href:input instanceof Request?input.url:String(input?.url??'');
 try { const url=new URL(raw); return `${url.origin}${url.pathname}`; }
 catch { return raw.split(/[?#]/)[0].slice(0,300); }
}
/** One JSON line for a response body that failed to read. @param {string} address @param {unknown} error @param {{now?:Date,env?:NodeJS.ProcessEnv}} [how] */
export function bodyFailureLine(address,error,{now=new Date(),env=process.env}={}) {
 const failure=/** @type {{cause?:{code?:unknown},name?:string,code?:unknown,message?:unknown}} */(error&&typeof error==='object'?error:{message:String(error)});
 const code=failure.code??failure.cause?.code??null;
 const errorClass=failure.name??'Error';
 return JSON.stringify({
  event:'fetch_body_failed', at:now.toISOString(), address,
  errorClass:redact(errorClass,env,80), code:code==null?null:redact(String(code),env,80),
  message:redact(failure.message??error,env,400),
 });
}
/** `response` with its body pumped out eagerly, so its undici parser never pauses; errors are logged once and passed on.
 * @param {Response} response @param {string} address @param {{write?:(line:string)=>void}} [log] @returns {Response} */
function drainedAnswer(response,address,{write=console.error}={}) {
 if(!response||typeof response!=='object'||typeof response.status!=='number'||response.status<200||response.status>599) return response;
 let body;
 try { body=response.body; } catch { return response; }
 if(!body) return response;
 let reader;
 try { reader=body.getReader(); } catch { return response; }
 let controller;
 let stopped=false;
 const stream=new ReadableStream({
  start(c){ controller=c; },
  cancel(reason){ stopped=true; return reader.cancel(reason).catch(()=>{}); },
 });
 let wrapped;
 try { wrapped=new Response(stream,{status:response.status,statusText:response.statusText,headers:response.headers}); }
 catch { stopped=true; try { reader.releaseLock(); } catch { /* already gone */ } return response; }
 for(const [name,value] of [['url',response.url],['redirected',response.redirected],['type',response.type]]) {
  try { if(value!==undefined) Object.defineProperty(wrapped,name,{value}); } catch { /* metadata only */ }
 }
 // shortcut: a body slower to read than its source is buffered whole in memory (bounded here by the largest file the app serves: 40 MiB); spool to disk if a larger stream is ever forwarded slowly.
 void (async()=>{
  try {
   for(;;) {
    const {done,value}=await reader.read();
    if(stopped) return;
    if(done) { controller.close(); return; }
    controller.enqueue(value);
   }
  } catch(error) {
   if(stopped) return;
   try { write(bodyFailureLine(address,error)); } catch { /* a broken log must never break the read */ }
   try { controller.error(error); } catch { /* already closed */ }
  }
 })();
 return wrapped;
}

/** `fetcher`, with a read whose connection was cut before any answer sent again once, and every answer's body drained without
 * pausing it for a slow reader (#3591, #3893).
 * @param {typeof fetch} fetcher @returns {typeof fetch} */
export function retryingFetch(fetcher) {
 const wrapped=/** @type {typeof fetch} */ (async(input,init)=>{
  let response;
  try { response=await fetcher(input,init); } catch(error) {
   const signal=init?.signal??(input instanceof Request?input.signal:null);
   if(!cut(error)||!retried.has(methodOf(input,init))||signal?.aborted) throw error;
   response=await fetcher(input,init);
  }
  return drainedAnswer(response,addressOf(input));
 });
 return Object.assign(wrapped,{[installed]:true});
}

/** Puts the retry and the unpaused body reading on this process's global `fetch`, once. */
export function installFetchRetry() {
 if(/** @type {any} */ (globalThis.fetch)[installed]) return;
 globalThis.fetch=retryingFetch(globalThis.fetch.bind(globalThis));
}
