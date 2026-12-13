import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MOST, disorder, kindOfPath, seedOf, specIn } from '../addons/plan-board/disorder.mjs';

// The Plan board Add-on's disorderly test mode (#3082, addons/plan-board/disorder.mjs): off without a seed, the same
// delays from the same seed, counted again with each spec file, an answer of the API held whole, and the page that wrote
// told to read its board again.

/** A timer the test runs by hand: each held run with its delay, in the order asked. */
function handTimer() {
  const due = [];
  return { due, timer: (run, ms) => { due.push({ run, ms }); }, runAll: () => { for (const { run } of due.splice(0).sort((a, b) => a.ms - b.ms)) run(); } };
}
/** A response that records what reaches the network. */
function responseOf() {
  const sent = [];
  return { sent, write: chunk => { sent.push(['write', chunk]); return true; }, end: chunk => { sent.push(['end', chunk]); } };
}

test('the mode is off without a seed, and a seed is any text', () => {
  assert.equal(seedOf(undefined), null);
  assert.equal(seedOf(''), null);
  assert.equal(seedOf('  '), null);
  assert.equal(disorder(null), null);
  assert.equal(seedOf('20261213-1'), seedOf('20261213-1'));
  assert.notEqual(seedOf('20261213-1'), seedOf('20261213-2'));
});

test('the same seed draws the same delays, none half the time, never more than the most', () => {
  const one = disorder(seedOf('20261213-1'), { timer: () => {} }), again = disorder(seedOf('20261213-1'), { timer: () => {} });
  const drawn = Array.from({ length: 200 }, () => one.delay('GET /api/boards/#'));
  assert.deepEqual(Array.from({ length: 200 }, () => again.delay('GET /api/boards/#')), drawn);
  assert.ok(drawn.every(ms => ms >= 0 && ms <= MOST));
  assert.equal(MOST, 250, 'inside a test\'s own waits');
  const none = drawn.filter(ms => ms === 0).length;
  assert.ok(none > 60 && none < 140, `about half are not held: ${none} of 200`);
  assert.equal(kindOfPath('/api/cards/6f1c2a4e-1b2c-4d3e-8f90-123456789abc/checklists?at=3'), '/api/cards/#/checklists');
});

test('an answer of the API is held whole until its delay, and a page is never held', () => {
  const clock = handTimer();
  // A seed whose first read of a board is held: found by drawing, so the test does not depend on one seed's numbers.
  const seed = Array.from({ length: 50 }, (_, n) => `held-${n}`).find(text => disorder(seedOf(text), { timer: () => {} }).delay('GET /api/boards/#') > 0);
  const mode = disorder(seedOf(seed), { timer: clock.timer });
  const response = responseOf();
  mode.hold({ method: 'GET', url: '/api/boards/6f1c2a4e-1b2c-4d3e-8f90-123456789abc' }, response);
  response.write('{"id":');
  response.end('"b1"}');
  assert.deepEqual(response.sent, [], 'nothing goes before its delay');
  clock.runAll();
  assert.deepEqual(response.sent, [['write', '{"id":'], ['end', '"b1"}']], 'then all of it, in its order');
  const page = responseOf();
  mode.hold({ method: 'GET', url: '/b/6f1c2a4e-1b2c-4d3e-8f90-123456789abc' }, page);
  page.end('<html>');
  assert.deepEqual(page.sent, [['end', '<html>']]);
});

test('a page\'s write has that page read its board again, and no other page, nor a write that names no page', () => {
  const clock = handTimer();
  const mode = disorder(seedOf('20261213-3'), { timer: clock.timer });
  const unwatched = [];
  const store = { watch: board => () => unwatched.push(board), board: () => 'kept' };
  const watched = mode.watched(store);
  assert.equal(watched.board(), 'kept', 'the store is the same store otherwise');
  const reads = [];
  const mine = 'a'.repeat(32), theirs = 'b'.repeat(32), closed = 'c'.repeat(32);
  watched.watch('b1', { mirror: () => reads.push('mine'), page: mine });
  watched.watch('b1', { mirror: () => reads.push('theirs'), page: theirs });
  const stop = watched.watch('b2', { mirror: () => reads.push('closed'), page: closed });
  watched.watch('b1', { mirror: () => reads.push('no page') });
  const written = (method, page) => {
    const response = responseOf();
    mode.hold({ method, url: '/api/cards/c1', headers: page ? { 'x-plan-board-page': page } : {} }, response);
    response.end('{}');
    clock.runAll();
    clock.runAll();
    return response.sent;
  };
  assert.deepEqual(written('GET', mine), [['end', '{}']]);
  assert.deepEqual(reads, [], 'a read has no board read again');
  written('PATCH');
  assert.deepEqual(reads, [], 'a write that names no page, a test\'s own request, reads nothing again');
  assert.deepEqual(written('PATCH', mine), [['end', '{}']]);
  assert.deepEqual(reads, ['mine'], 'the page that wrote reads its board again; the others do not');
  stop();
  assert.deepEqual(unwatched, ['b2']);
  written('DELETE', closed);
  assert.deepEqual(reads, ['mine'], 'a page whose socket closed reads nothing');
});

test('the count of each kind starts again with each spec file, so one file run alone draws the delays it drew in the run (#3082, CodeRabbit on #3135)', () => {
  const marker = join(mkdtempSync(join(tmpdir(), 'plan-board-disorder-')), 'seeded-for');
  const spec = specIn(marker);
  assert.equal(spec(), '', 'no file has begun');
  const kinds = ['GET /api/boards/#', 'PATCH /api/cards/#', 'GET /api/boards/#', 'GET /api/boards/#'];
  // The checklists spec run alone.
  writeFileSync(marker, 'run-1 tests/plan-board-checklists.spec.ts repeat 0\n0');
  const alone = disorder(seedOf('r3082-1'), { spec });
  const drawnAlone = kinds.map(kind => alone.delay(kind));
  // The run: the card actions spec first on the lane, then the checklists spec.
  writeFileSync(marker, 'run-2 tests/plan-board-card-actions.spec.ts repeat 0\n0');
  const run = disorder(seedOf('r3082-1'), { spec });
  for (const kind of kinds) run.delay(kind);
  writeFileSync(marker, 'run-2 tests/plan-board-checklists.spec.ts repeat 0\n0');
  assert.deepEqual(kinds.map(kind => run.delay(kind)), drawnAlone);
  assert.equal(specIn(undefined)(), '', 'no marker named: one count for the server\'s life');
});
