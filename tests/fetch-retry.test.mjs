import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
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
