import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordStart } from '../scripts/vitest-start.mjs';

// #5898: twice on 2027-01-01 the component tests' browser never connected, and the log said nothing of what its page
// waited for. The timeline of the start goes to a file, and the run's own output stays as it was.
const at = '2027-01-01T03:18:11.550Z';
async function recording(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vitest-start-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'start.log'), shown = [], browser = new EventEmitter();
  const output = { write: text => { shown.push(text); return true; } };
  const chromium = { launch: async () => browser };
  recordStart(file, chromium, output);
  const context = new EventEmitter(), page = new EventEmitter();
  assert.equal(await chromium.launch(), browser);
  browser.emit('context', context);
  context.emit('page', page);
  // Each line without its time, which is the moment it was written.
  return { output, shown, context, page, lines: () => readFileSync(file, 'utf8').trimEnd().split('\n').map(line => line.replace(/^[\dT:.-]+Z /, '')).filter(line => !line.startsWith('machine: load ')) };
}
const request = (url, errorText) => ({ url: () => url, failure: () => (errorText ? { errorText } : null) });

test('the debug loggers\' lines go to the file and every other line to the output', async t => {
  const { output, shown, lines } = await recording(t);
  output.write(`${at} vitest:browser:playwright [chromium] launch options: {\n  headless: true\n}\n`);
  output.write(`${at} vite:deps (client) Hash is consistent. Skipping.\n`);
  output.write('component tests: the module /a.tsx did not load: status 500\n');
  output.write(`${at} another tool's line\n`);
  assert.deepEqual(lines(), ['vitest:browser:playwright [chromium] launch options: {', '  headless: true', '}', 'vite:deps (client) Hash is consistent. Skipping.']);
  assert.deepEqual(shown, ['component tests: the module /a.tsx did not load: status 500\n', `${at} another tool's line\n`]);
});

test('an entry is written without its colours, and a long list in it is cut', async t => {
  const { output, lines } = await recording(t);
  output.write(`${at} vite:deps \u001b[32mCrawling\u001b[39m\n${Array.from({ length: 347 }, (_, n) => `  ${n}.test.tsx\n`).join('')}`);
  assert.equal(lines()[0], 'vite:deps Crawling');
  assert.deepEqual([lines().length, lines().at(-1)], [41, '  ... and 308 more lines']);
});

test('the page\'s requests, WebSockets, console and errors are in it, so a request with no answer shows', async t => {
  const { context, page, lines } = await recording(t);
  const socket = Object.assign(new EventEmitter(), { url: () => 'ws://localhost/api' });
  context.emit('request', request('http://localhost/a.js'));
  context.emit('requestfinished', request('http://localhost/a.js'));
  context.emit('request', request('http://localhost/stuck.js'));
  context.emit('requestfailed', request('http://localhost/b.js', 'net::ERR_CONNECTION_RESET'));
  context.emit('response', { status: () => 504, url: () => 'http://localhost/c.js' });
  context.emit('response', { status: () => 200, url: () => 'http://localhost/d.js' });
  context.emit('console', { type: () => 'error', text: () => 'no runner' });
  context.emit('weberror', { error: () => ({ stack: 'Error: boom' }) });
  page.emit('websocket', socket);
  socket.emit('socketerror', 'refused');
  socket.emit('close');
  assert.deepEqual(lines(), [
    'page 1: asked for http://localhost/a.js', 'page 1: got http://localhost/a.js', 'page 1: asked for http://localhost/stuck.js',
    'page 1: did not get http://localhost/b.js: net::ERR_CONNECTION_RESET', 'page 1: was answered 504 for http://localhost/c.js',
    'page 1: console error: no runner', 'page 1: error: Error: boom',
    'page 1: opened the WebSocket ws://localhost/api', 'page 1: WebSocket error: refused', 'page 1: WebSocket closed: ws://localhost/api',
  ]);
});

test('a session that runs tests is left out while another is still to connect', async t => {
  const { output, context, lines } = await recording(t);
  context.emit('request', request('http://localhost/__vitest_test__/?sessionId=one'));
  output.write(`${at} vitest:browser:pool [one] run test {\n  filepath: 'a.test.tsx'\n}\n`);
  context.emit('request', request('http://localhost/a.test.tsx'));
  context.emit('console', { type: () => 'log', text: () => 'from a test' });
  output.write(`${at} vitest:browser:api [one] Triggering command "parkPointer"\n`);
  output.write(`${at} vitest:browser:api [two] Browser API connected to orchestrator\n`);
  assert.deepEqual(lines(), ['page 1: asked for http://localhost/__vitest_test__/?sessionId=one', "vitest:browser:pool [one] run test {", "  filepath: 'a.test.tsx'", '}', 'vitest:browser:api [two] Browser API connected to orchestrator']);
});

test('a file that cannot be written loses the record, not the run', () => {
  const shown = [], output = { write: text => { shown.push(text); return true; } };
  recordStart(join(tmpdir(), `vitest-start-missing-${process.pid}`, 'start.log'), { launch: async () => new EventEmitter() }, output);
  assert.equal(output.write(`${at} vite:deps scanning\n`), true);
  output.write('a line of the run\n');
  assert.deepEqual(shown, ['a line of the run\n']);
});

test('once every session is connected nothing more is kept, and the loggers\' lines still stay off the output', async t => {
  const { output, shown, context, lines } = await recording(t);
  output.write(`${at} vitest:browser:pool all sessions are created\n`);
  output.write(`${at} vitest:browser:api [1] Triggering command "parkPointer"\n`);
  context.emit('request', request('http://localhost/a-test.js'));
  assert.deepEqual(lines(), ['vitest:browser:pool all sessions are created']);
  assert.deepEqual(shown, []);
});

test('the component tests record it when their step names the file', () => {
  assert.match(readFileSync('vitest.config.mts', 'utf8'), /\nif \(process\.env\.COMPONENTS_START_LOG\) recordStart\(process\.env\.COMPONENTS_START_LOG, chromium\);\n/);
});
