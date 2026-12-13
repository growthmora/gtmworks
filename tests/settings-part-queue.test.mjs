import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partQueue } from '../lib/settings-part-queue.mjs';

// One Settings page sends at most 4 Engine reads at once (#898), so one page cannot fill the listener's callLimit.
test('ten Engine-backed parts on one page never have more than four reads open at once, and every one is read', async () => {
  const queue = partQueue(4);
  let open = 0, most = 0;
  const held = [];
  const reads = Array.from({ length: 10 }, (_, index) => queue(() => new Promise(resolve => {
    open++; most = Math.max(most, open);
    held.push(() => { open--; resolve(index); });
  })));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(open, 4, 'four reads start at once');
  while (held.length) { held.shift()(); await new Promise(resolve => setImmediate(resolve)); }
  assert.deepEqual(await Promise.all(reads), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(most, 4);
});

test('a read that fails frees its place for the next one', async () => {
  const queue = partQueue(1);
  const failed = queue(() => Promise.reject(new Error('timedOut')));
  const next = queue(() => Promise.resolve('read'));
  await assert.rejects(failed, /timedOut/);
  assert.equal(await next, 'read');
});

test('a read no longer wanted before its turn is never sent', async () => {
  const queue = partQueue(1);
  let release; const first = queue(() => new Promise(resolve => { release = resolve; }));
  const stopped = new AbortController(); let sent = false;
  const dropped = queue(() => { sent = true; return Promise.resolve(); }, stopped.signal);
  stopped.abort();
  release();
  await first;
  await assert.rejects(dropped, { name: 'AbortError' });
  assert.equal(sent, false);
});

// #3216: a read asked behind a part that already shows something waits while any part with nothing to show is waiting or
// being read, so the Engine answers those first; it is sent once they are all read, and a part with nothing to show asked
// meanwhile goes before it.
test('a read behind what a part shows waits until no read of a part with nothing to show is waiting or open', async () => {
  const first = partQueue(2);
  const behind = partQueue(1, { after: first });
  const order = [];
  const held = new Map();
  const read = (queue, name) => queue(() => new Promise(resolve => { order.push(name); held.set(name, () => { held.delete(name); resolve(name); }); }));
  // A queue behind another starts its next read on a timer of its own (setTimeout 0): a tick runs after that timer, so the
  // queue has had its turn when the test looks.
  const tick = () => new Promise(resolve => setTimeout(() => setImmediate(resolve), 0));
  const reads = [read(first, 'keys'), read(first, 'signIns'), read(first, 'speech'), read(behind, 'models')];
  await tick();
  assert.deepEqual(order, ['keys', 'signIns'], 'the parts with nothing to show first; the read behind waits');
  held.get('keys')(); await tick();
  assert.deepEqual(order, ['keys', 'signIns', 'speech'], 'still one with nothing to show open');
  held.get('signIns')(); held.get('speech')(); await tick();
  assert.deepEqual(order, ['keys', 'signIns', 'speech', 'models'], 'sent once every part with nothing to show is read');
  reads.push(read(first, 'providers')); await tick();
  assert.deepEqual(order.at(-1), 'providers', 'one asked meanwhile is sent at once, beside the read already open');
  held.get('models')(); held.get('providers')();
  assert.deepEqual(await Promise.all(reads), ['keys', 'signIns', 'speech', 'models', 'providers']);
});

test('a read no longer wanted leaves the queue at once, so a read behind it is not held by it', async () => {
  const first = partQueue(1);
  const behind = partQueue(1, { after: first });
  let release; const open = first(() => new Promise(resolve => { release = resolve; }));
  const stopped = new AbortController();
  const dropped = first(() => Promise.resolve('never'), stopped.signal);
  let sent = false; const later = behind(() => { sent = true; return Promise.resolve('models'); });
  stopped.abort();
  await assert.rejects(dropped, { name: 'AbortError' });
  release('keys'); await open;
  assert.equal(await later, 'models');
  assert.equal(sent, true);
});

test('a part about to ask holds the queue: a read behind waits until it is released, or until the read it asks is done', async () => {
  const first = partQueue(4);
  const behind = partQueue(1, { after: first });
  // A queue behind another starts its next read on a timer of its own (setTimeout 0): a tick runs after that timer, so the
  // queue has had its turn when the test looks.
  const tick = () => new Promise(resolve => setTimeout(() => setImmediate(resolve), 0));
  let sent = false;
  const release = first.hold();
  const later = behind(() => { sent = true; return Promise.resolve('models'); });
  await tick();
  assert.equal(sent, false, 'held while the part asks the web process for its last read');
  let done; const own = first(() => new Promise(resolve => { done = resolve; }));
  release(); release();
  await tick();
  assert.equal(sent, false, 'its own read is queued before the hold is released, so the queue stays busy');
  done('keys'); await own;
  assert.equal(await later, 'models');
});

// A read behind what a person already sees gives way to the reads of parts that show nothing (#3228).
test('a queue made after another starts none of its reads while that one has a read open, waiting or held', async () => {
  const first = partQueue(1);
  const behind = partQueue(1, { after: first });
  const order = [];
  let release; const open = first(() => new Promise(resolve => { release = resolve; }));
  const waiting = first(() => { order.push('first, waiting'); return Promise.resolve(); });
  const later = behind(() => { order.push('behind'); return Promise.resolve(); });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, [], 'nothing behind starts while the first queue has a read open');
  const hold = first.hold();
  release(); await open; await waiting;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, ['first, waiting'], 'a part that holds the first queue keeps the read behind waiting');
  hold();
  await later;
  assert.deepEqual(order, ['first, waiting', 'behind']);
});

test('a queue made after an idle one reads at once', async () => {
  const behind = partQueue(1, { after: partQueue(4) });
  assert.equal(await behind(() => Promise.resolve('read')), 'read');
});
