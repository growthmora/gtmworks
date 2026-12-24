import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { testClock, testClockPath, workerPassLine } from '../lib/test-hooks.mjs';

// #2753 (spec #2749): the browser suite moves the lane's web server clock and waits on the worker's passes instead of
// waiting real time; both are off on an install.

/** A POST as the web server receives one, from `address`, carrying `body`. */
function post(body, { address = '127.0.0.1', path = testClockPath, method = 'POST' } = {}) {
  const request = Object.assign(new EventEmitter(), { method, socket: { remoteAddress: address } });
  const response = { status: 0, body: '', writeHead(status) { this.status = status; }, end(text) { this.body = text; } };
  return { path, request, response, send: () => { request.emit('data', body); request.emit('end'); } };
}

test('the clock is the machine\'s unless GTMWORKS_TEST_CLOCK is true', () => {
  const now = Date.now;
  try {
    assert.equal(testClock({}), null);
    assert.equal(testClock({ GTMWORKS_TEST_CLOCK: '1' }), null);
    assert.equal(Date.now, now);
  } finally { Date.now = now; }
});

test('a loopback POST moves the server clock on, never back, and any other request is refused or passed by', () => {
  const now = Date.now;
  try {
    const handle = testClock({ GTMWORKS_TEST_CLOCK: 'true' });
    const before = now();
    const moved = post(JSON.stringify({ by: 16000 }));
    assert.equal(handle(moved.path, moved.request, moved.response), true);
    moved.send();
    assert.equal(moved.response.status, 200);
    assert.ok(Date.now() - before >= 16000, 'the clock is 16 seconds on');
    for (const [body, options, status] of [
      [JSON.stringify({ by: -5000 }), {}, 400],
      [JSON.stringify({ by: 'soon' }), {}, 400],
      [JSON.stringify({ by: 7200000 }), {}, 409],
      ['not json', {}, 400],
      [JSON.stringify({ by: 1000 }), { address: '10.0.0.5' }, 404],
      [JSON.stringify({ by: 1000 }), { method: 'PUT' }, 404],
      [JSON.stringify({ by: 1000 }), { method: 'GET', address: '10.0.0.5' }, 404],
    ]) {
      const refused = post(body, options);
      assert.equal(handle(refused.path, refused.request, refused.response), true);
      refused.send();
      assert.equal(refused.response.status, status, body);
    }
    assert.ok(Date.now() - now() < 17000, 'a refused move moved nothing');
    const other = post('', { path: '/api/health' });
    assert.equal(handle(other.path, other.request, other.response), false, 'every other path is the app\'s');
  } finally { Date.now = now; }
});

test('a loopback GET tells how far ahead the server clock runs, so a fake Engine on the lane keeps its time (#3153)', () => {
  const now = Date.now;
  try {
    const handle = testClock({ GTMWORKS_TEST_CLOCK: 'true' });
    const read = () => { const asked = post('', { method: 'GET' }); assert.equal(handle(asked.path, asked.request, asked.response), true); return asked; };
    assert.deepEqual([read().response.status, JSON.parse(read().response.body)], [200, { offset: 0 }]);
    const moved = post(JSON.stringify({ by: 16000 }));
    handle(moved.path, moved.request, moved.response); moved.send();
    assert.deepEqual(JSON.parse(moved.response.body), { offset: 16000 });
    assert.deepEqual(JSON.parse(read().response.body), { offset: 16000 });
  } finally { Date.now = now; }
});

test('the clock moves at most 50 minutes in a server\'s life: past that, a session signed in now would look spent', () => {
  // Supabase Auth issues an hour's session on the real clock; the socket admits one with a minute left (sessionOf) and
  // the server's auth client refreshes one within 90 seconds of its end, both on the moved clock.
  const now = Date.now;
  try {
    const handle = testClock({ GTMWORKS_TEST_CLOCK: 'true' });
    const move = by => { const moved = post(JSON.stringify({ by })); handle(moved.path, moved.request, moved.response); moved.send(); return moved.response; };
    assert.equal(move(2400000).status, 200);
    assert.equal(move(600000).status, 200, 'up to 50 minutes in all');
    const refused = move(1);
    assert.equal(refused.status, 409);
    assert.match(refused.body, /"error":"offset"/);
    assert.ok(Date.now() - now() < 3000000 + 1000, 'the refused move moved nothing');
  } finally { Date.now = now; }
});

test('the worker says a pass ended only when GTMWORKS_WORKER_PASSES is true', () => {
  const log = console.log; const said = [];
  console.log = line => { said.push(line); };
  try {
    workerPassLine({})('Agent replies');
    workerPassLine({ GTMWORKS_WORKER_PASSES: 'true' })('Agent replies');
  } finally { console.log = log; }
  assert.deepEqual(said, ['worker pass: Agent replies']);
  assert.match(readFileSync('worker/index.mjs', 'utf8'), /passed\(name\); await pause\(every\);/, 'after every pass, failed or not');
  // The Plan board Add-on, an image of its own without lib/, says its report loop's passes the same way (#3845).
  const addon = readFileSync('addons/plan-board/server.mjs', 'utf8');
  assert.match(addon, /process\.env\.GTMWORKS_WORKER_PASSES==='true'\?\(\)=>console\.log\('worker pass: Plan board reports'\):\(\)=>\{\}/);
  assert.match(addon, /reportMailOut\([^\n]*passed:reportPassed\}/);
  assert.match(readFileSync('addons/plan-board/timers.mjs', 'utf8'), /\.finally\(\(\)=>\{ running=false; passes\.delete\(pass\); passed\?\.\(\); \}\)/, 'after every pass, failed or not');
  assert.match(readFileSync('scripts/web-server.mjs', 'utf8'), /if \(clock\?\.\(requestUrl\(request\.url\)\?\.pathname, request, response\)\) return;/);
});

test('only the browser suite turns either on: no install, image or other file sets them', () => {
  // The documents that say so name them too, and set nothing; the Plan board Add-on reads the passes switch and sets nothing.
  const files = execFileSync('git', ['grep', '-l', '-e', 'GTMWORKS_TEST_CLOCK', '-e', 'GTMWORKS_WORKER_PASSES', '--', ':!*.md'], { encoding: 'utf8' }).split('\n').filter(Boolean).sort();
  assert.deepEqual(files, ['addons/plan-board/server.mjs', 'lib/test-hooks.mjs', 'playwright.config.ts', 'tests/test-hooks.test.mjs']);
});
