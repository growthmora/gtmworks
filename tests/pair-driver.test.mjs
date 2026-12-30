import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { connectDriver, privateAddress, serveDriver } from '../scripts/pair-driver.mjs';
import { separatePlacement } from '../scripts/pair-placement.mjs';
import { until } from './until.mjs';

// #3755: the pair handoff proof's browser and probes run in their own process, the driver (scripts/pair-driver.mjs), so
// they can run on another host than the install they measure. Here both sides run on this machine, over loopback: the
// split works, but it is not a separation, and the placement verdict says so.

const token = 'a'.repeat(40);

/** A stand-in for the install's gateway: every page answered after `ms`. */
async function site(ms = 20) {
  const server = createServer((request, response) => { setTimeout(() => { response.setHeader('content-type', 'text/html'); response.end(`<html><body>${request.url}</body></html>`); }, ms); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

test('the driver probes at the proof\'s cadence and every sample lands on the proof\'s own clock', async () => {
  const page = await site(20);
  const driver = await serveDriver({ host: '127.0.0.1', port: 0, token });
  const remote = await connectDriver(`ws://127.0.0.1:${driver.port}/${token}`);
  try {
    assert.ok(Math.abs(remote.clock.offset) < 5, `one machine's clock against itself (${remote.clock.offset} ms)`);
    const started = performance.now();
    const clockBase = performance.timeOrigin + started;
    /** @type {Record<string, any[]>} */ const journeys = {};
    /** @type {number[][]} */ const load = [];
    const probes = remote.probes({ origin: page.origin, cadence: 100, clockBase, journeys, builds: { A: null, B: null }, inFlight: 11, load, slowOver: -1 }, [{ name: 'health', path: '/api/health', check: 'ok' }]);
    // What the driver hands over is proved: the proof's cadence, and samples on the proof's clock. How promptly a busy machine
    // sends each is the machine's, and the pace itself is judged on a clock of its own (tests/pair-probes.test.mjs, #4182).
    for (const end = Date.now() + 20_000; !(journeys.health?.length >= 12 && load.length >= 1);) { assert.ok(Date.now() < end, 'twelve probes answered, and the thread\'s own loop said'); await new Promise(resolve => setTimeout(resolve, 5)); }
    await probes.stop();
    const stoppedAt = performance.now() - started;
    const samples = journeys.health;
    assert.ok(samples.length <= stoppedAt / 100 + 2, `never more than one every 100 ms (${samples.length} in ${Math.round(stoppedAt)} ms)`);
    const gaps = samples.slice(1).map((sample, index) => sample.at - samples[index].at);
    assert.ok(Math.min(...gaps) < 200, `sent at the proof's cadence, not a slower one (the closest two ${Math.min(...gaps)} ms apart)`);
    assert.ok(samples.every(sample => sample.ok && sample.status === 200));
    assert.ok(samples.every(sample => 'request' in sample), 'the limit over which a sample keeps its request reaches the driver (#5355)');
    assert.deepEqual(samples.map(sample => sample.at), [...samples.map(sample => sample.at)].sort((a, b) => a - b), 'in the order they were sent');
    // On the proof's run clock: the first sent after the start, the last answered before the stop returned, each wait its own.
    assert.ok(samples[0].at >= -5, `the first at ${samples[0].at} ms`);
    assert.ok(samples.at(-1).end <= stoppedAt + 5, `the last answered by the stop (${samples.at(-1).end} against ${stoppedAt})`);
    assert.ok(samples.every(sample => sample.end - sample.at >= 15));
  } finally { remote.close(); await driver.close(); await page.close(); }
});

test('the driver starts its browser server once, hands its address to the proof alone, and closes it when the proof goes', async () => {
  // A stand-in for Playwright's chromium.launchServer: the node lane runs no browser. Driving a real Chromium through the
  // driver was run in the cloud session that built it (docs/measurements/pair-handoff-load.md).
  /** @type {{host:string,closed:boolean}[]} */ const started = [];
  const launchServer = async (/** @type {string} */ host) => { const server = { host, closed: false }; started.push(server); return { wsEndpoint: () => `ws://${host}:41234/browser-path-for-the-test`, close: async () => { server.closed = true; } }; };
  const driver = await serveDriver({ host: '127.0.0.1', port: 0, token, launchServer });
  try {
    const remote = await connectDriver(`ws://127.0.0.1:${driver.port}/${token}`);
    assert.equal(await remote.browserEndpoint(), 'ws://127.0.0.1:41234/browser-path-for-the-test');
    assert.equal(await remote.browserEndpoint(), 'ws://127.0.0.1:41234/browser-path-for-the-test', 'asked again, the same server');
    assert.deepEqual(started.map(server => server.host), ['127.0.0.1'], 'started once, on the driver\'s own address');
    remote.close();
    await until(() => started[0].closed, 'its browser to close, the proof gone');
  } finally { await driver.close(); }
});

test('the driver answers its own path alone, and refuses to start without a long token', async () => {
  const driver = await serveDriver({ host: '127.0.0.1', port: 0, token });
  try {
    const code = await new Promise(resolve => { const socket = new WebSocket(`ws://127.0.0.1:${driver.port}/${'b'.repeat(40)}`); socket.on('close', resolve); socket.on('error', () => resolve('error')); });
    assert.equal(code, 4403);
    await assert.rejects(connectDriver(`ws://127.0.0.1:${driver.port}/wrong`), /closed the connection \(4403\)/);
  } finally { await driver.close(); }
  await assert.rejects(serveDriver({ host: '127.0.0.1', port: 0, token: 'short' }), /token of at least 32/);
});

test('a driver on the install\'s own machine is no separation: the placement is inconclusive', async () => {
  const driver = await serveDriver({ host: '127.0.0.1', port: 0, token });
  const remote = await connectDriver(`ws://127.0.0.1:${driver.port}/${token}`);
  try {
    // Both sides read this machine's kernel: the negative control a second container or Docker-in-Docker gives too.
    const { hostIdentity } = await import('../scripts/pair-placement.mjs');
    const judged = separatePlacement({ install: hostIdentity(), driver: remote.identity });
    assert.equal(judged.verdict, 'inconclusive');
    assert.match(judged.reason, /same host/);
  } finally { remote.close(); await driver.close(); }
});

test('the driver listens on loopback or a private network alone, never a wildcard or a public address', async () => {
  for (const host of ['127.0.0.1', '10.1.2.3', '172.16.0.4', '172.31.255.1', '192.168.1.9', '::1', 'fd12:3456::1']) assert.ok(privateAddress(host), host);
  for (const host of ['0.0.0.0', '::', '8.8.8.8', '172.32.0.1', '192.169.0.1', 'localhost', 'driver.example', '2001:db8::1']) assert.equal(privateAddress(host), false, host);
  await assert.rejects(serveDriver({ host: '0.0.0.0', port: 0, token }), /loopback or a private network/);
});

test('a frame too large, without the token, ends that socket alone; an unknown ask is answered, never left waiting', async () => {
  const driver = await serveDriver({ host: '127.0.0.1', port: 0, token });
  try {
    const big = new WebSocket(`ws://127.0.0.1:${driver.port}/${'c'.repeat(40)}`);
    await new Promise(resolve => big.on('open', resolve));
    big.send(Buffer.alloc(2 * 1024 * 1024));
    await new Promise(resolve => { big.on('close', resolve); big.on('error', resolve); });
    // Still serving: the proof connects, and an op it does not know is refused at once.
    const socket = new WebSocket(`ws://127.0.0.1:${driver.port}/${token}`);
    await new Promise(resolve => socket.on('open', resolve));
    const answer = await new Promise(resolve => { socket.on('message', data => resolve(JSON.parse(String(data)))); socket.send(JSON.stringify({ id: 7, op: 'unheard of' })); });
    assert.deepEqual(answer, { id: 7, error: 'unknown op' });
    socket.close();
    await assert.rejects(connectDriver('not a url'), error => !String(error.message).includes('not a url'));
  } finally { await driver.close(); }
});
