import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { chromium } from 'playwright';
import { connectDriver, privateAddress, serveDriver } from '../scripts/pair-driver.mjs';
import { separatePlacement } from '../scripts/pair-placement.mjs';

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
    const probes = remote.probes({ origin: page.origin, cadence: 100, clockBase, journeys, builds: { A: null, B: null }, inFlight: 11, load }, [{ name: 'health', path: '/api/health', check: 'ok' }]);
    await new Promise(resolve => setTimeout(resolve, 1500));
    const stoppedAt = performance.now() - started;
    await probes.stop();
    const samples = journeys.health;
    assert.ok(samples.length >= 12 && samples.length <= 16, `about one every 100 ms (${samples.length} in 1.5 s)`);
    assert.ok(samples.every(sample => sample.ok && sample.status === 200));
    assert.deepEqual(samples.map(sample => sample.at), [...samples.map(sample => sample.at)].sort((a, b) => a - b), 'in the order they were sent');
    // On the proof's run clock: the first sent just after the start, the last before the stop, each wait its own.
    assert.ok(samples[0].at >= 0 && samples[0].at < 150, `the first at ${samples[0].at} ms`);
    assert.ok(samples.at(-1).end <= stoppedAt + 50, `the last answered by the stop (${samples.at(-1).end} against ${stoppedAt})`);
    assert.ok(samples.every(sample => sample.end - sample.at >= 15 && sample.end - sample.at < 500));
    assert.ok(load.length >= 1, 'the thread\'s own loop, every second');
  } finally { remote.close(); await driver.close(); await page.close(); }
});

test('a real browser runs in the driver and the proof drives it there', async () => {
  const page = await site(0);
  const driver = await serveDriver({ host: '127.0.0.1', port: 0, token, launchServer: host => chromium.launchServer({ host, port: 0, wsPath: '/browser-path-for-the-test' }) });
  const remote = await connectDriver(`ws://127.0.0.1:${driver.port}/${token}`);
  try {
    const browser = await chromium.connect(await remote.browserEndpoint());
    const tab = await (await browser.newContext({ baseURL: page.origin })).newPage();
    await tab.goto('/sign-in');
    assert.equal(await tab.textContent('body'), '/sign-in');
    await browser.close();
  } finally { remote.close(); await driver.close(); await page.close(); }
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
