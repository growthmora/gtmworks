import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { retryingFetch } from '../lib/fetch-retry.mjs';

// #3591: a reload of the gateway closes the idle keep-alive connections its old workers hold, and a request sent on one at
// that moment is cut before any answer (UND_ERR_SOCKET). The stub server here does the same to every request that arrives
// on a connection it already answered once: before the fix a server-side GET fails; with lib/fetch-retry.mjs it is sent
// again once on a fresh connection and answered, and a write is never sent twice.
async function reloadingServer() {
 /** @type {{method:string|undefined,cut:boolean}[]} */
 const arrived = [];
 const server = createServer((request, response) => {
  const socket = /** @type {import('node:net').Socket & {answered?:number}} */ (request.socket);
  socket.answered = (socket.answered ?? 0) + 1;
  const cut = socket.answered > 1;
  arrived.push({ method: request.method, cut });
  if (cut) { socket.destroy(); return; }
  request.resume();
  request.on('end', () => { response.setHeader('connection', 'keep-alive'); response.end('answered'); });
 });
 server.keepAliveTimeout = 30000;
 await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(undefined)));
 const address = /** @type {import('node:net').AddressInfo} */ (server.address());
 return { url: `http://127.0.0.1:${address.port}/read`, arrived, close: () => { server.closeAllConnections(); server.close(); } };
}

// The connection goes back to the client's pool once its answer is read: the next request rides it, idle, as at a reload.
const idle = () => new Promise(resolve => setTimeout(resolve, 50));

test('a GET cut on a reused connection fails before the fix, and is answered once with it; a write is never sent twice (#3591)', async () => {
 const stub = await reloadingServer();
 try {
  // Before the fix: the first read keeps its connection open, the second is sent on it and cut.
  assert.equal(await (await fetch(stub.url)).text(), 'answered');
  await idle();
  await assert.rejects(fetch(stub.url), error => error instanceof TypeError && /** @type {any} */ (error).cause?.code === 'UND_ERR_SOCKET', 'a bare fetch on the closed connection is cut');

  const fetcher = retryingFetch(fetch);
  stub.arrived.length = 0;
  assert.equal(await (await fetcher(stub.url)).text(), 'answered', 'a fresh connection first');
  await idle();
  const read = await fetcher(stub.url);
  assert.equal(read.status, 200);
  assert.equal(await read.text(), 'answered', 'the cut read is asked again and answered');
  assert.deepEqual(stub.arrived.map(({ method, cut }) => `${method} ${cut ? 'cut' : 'answered'}`), ['GET answered', 'GET cut', 'GET answered'], 'sent again once');

  await idle();
  const head = await fetcher(stub.url, { method: 'HEAD' });
  assert.equal(head.status, 200, 'a HEAD is retried as a GET is');

  const writes = await reloadingServer();
  try {
   assert.equal(await (await fetcher(writes.url)).text(), 'answered', 'a connection to send the write on');
   await idle();
   writes.arrived.length = 0;
   await assert.rejects(fetcher(writes.url, { method: 'POST', body: 'write' }), TypeError, 'a cut write fails');
   assert.deepEqual(writes.arrived.map(({ method, cut }) => `${method} ${cut ? 'cut' : 'answered'}`), ['POST cut'], 'and is sent once, never again');
  } finally { writes.close(); }
  let sent = 0;
  const cutWrite = retryingFetch(async () => { sent++; throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } }); });
  await assert.rejects(cutWrite(new Request(stub.url, { method: 'PUT', body: 'write' })), TypeError);
  assert.equal(sent, 1, 'a write given as a Request is not retried either');

  const gaveUp = new AbortController();
  let calls = 0;
  const failing = retryingFetch(async () => { calls++; gaveUp.abort(); throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } }); });
  await assert.rejects(failing(stub.url, { signal: gaveUp.signal }), TypeError);
  assert.equal(calls, 1, 'a read its caller gave up on is not sent again');

  calls = 0;
  const refused = retryingFetch(async () => { calls++; throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); });
  await assert.rejects(refused(stub.url), TypeError);
  assert.equal(calls, 1, 'only a connection closed under the request is retried, not one never made');
 } finally { stub.close(); }
});

// #3893: Node's undici throws an uncaught `assert(!this.paused)` from Parser.finish when a socket ends while a response
// body stream is paused by a slow reader (the body at a stream's 64 KiB buffer, the socket already at EOF). The installed
// fetch drains the body as soon as its head arrives, so a reader slower than the socket ends no longer trips it.
test('a response body read slower than its socket ends no longer throws undici\'s uncaught paused assertion (#3893)', async()=>{
 const moduleUrl=new URL('../lib/fetch-retry.mjs',import.meta.url).href;
 const script=`
import { createServer } from 'node:http';
import { installFetchRetry } from ${JSON.stringify(moduleUrl)};
installFetchRetry();
const server=createServer((request,response)=>{
 response.writeHead(200,{'content-type':'text/plain','content-length':'65536','connection':'close'});
 response.end(Buffer.alloc(65536,97));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
process.on('uncaughtException',error=>{ console.error('UNCAUGHT '+error.name+': '+error.message); process.exitCode=1; });
const response=await fetch('http://127.0.0.1:'+port+'/slow');
await new Promise(resolve=>setTimeout(resolve,200));
const reader=response.body.getReader();
let size=0;
for(;;){ const {done,value}=await reader.read(); if(done) break; size+=value.byteLength; }
console.log('read '+size);
server.close();
await new Promise(resolve=>setTimeout(resolve,100));
`;
 const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',script],{timeout:10000});
 assert.match(stdout,/^read 65536$/m,'the slow reader still got the whole body, with no uncaught assertion');
});

test('a response body stream error is logged once with the fetch address and no query, and reaches the reader (#3893)', async()=>{
 const logged=mock.method(console,'error',()=>{});
 try {
  let pulled=0;
  const source=new ReadableStream({
   pull(controller){ if(pulled++===0) controller.enqueue(new Uint8Array([97])); else controller.error(Object.assign(new Error('socket cut'),{code:'UND_ERR_SOCKET'})); },
  });
  const fetcher=retryingFetch(async()=>new Response(source,{status:200}));
  const answer=await fetcher('https://api.example.test/v1/read?token=secret#frag');
  await assert.rejects(answer.text(),error=>error?.code==='UND_ERR_SOCKET');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(logged.mock.callCount(),1,'one line for the one failure');
  const line=JSON.parse(String(logged.mock.calls[0].arguments[0]));
  assert.deepEqual([line.event,line.address,line.code,line.errorClass],['fetch_body_failed','https://api.example.test/v1/read','UND_ERR_SOCKET','Error']);
  assert.doesNotMatch(String(logged.mock.calls[0].arguments[0]),/secret/,'the query never reaches the log');
 } finally { logged.mock.restore(); }
});

test('cancelling a drained body cancels its source reader (#3893)', async()=>{
 let cancelled=0;
 const source=new ReadableStream({ start(controller){ controller.enqueue(new Uint8Array([1])); }, cancel(){ cancelled++; } });
 const answer=await retryingFetch(async()=>new Response(source))('http://127.0.0.1/cancelled');
 await answer.body.cancel();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(cancelled,1);
});
