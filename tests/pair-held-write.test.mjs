import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeHeld, reachedCandidate } from '../scripts/pair-held-write.mjs';

// #3694: in `./ci.sh install pair-handoff`, the slow cases' held write (a POST streamed in two halves, the fault between
// them) went to A on run 6 of 73ce4fc: just after the commit's reload an old nginx worker took its connection the old way.
// Its line "a write in flight on the candidate at the fault" then failed though the install kept the write. The proof now
// reads, before the fault, whether the write's first part reached the candidate, sends it again on a new connection
// when it did not, and records the case not arranged after its last try.

const connection = (peer, received) => ({ peer, rx: 0, received });

test('a write whose first part the candidate received on a connection of its own has reached it; a stranger has not', () => {
  const since = 1000;
  const samples = [
    // Before the write began: a probe's connection, already there.
    { at: 980, connections: [connection('gw:41000', 2870)] },
    // After: the probe's connection still there, a large-cookie GET (2870 bytes), and the write's first part.
    { at: 1020, connections: [connection('gw:41000', 2870), connection('gw:41010', 2870)] },
    { at: 1040, connections: [connection('gw:41000', 2870), connection('gw:41010', 2870), connection('gw:41020', 6300)] },
  ];
  assert.equal(reachedCandidate({ samples, gateway: ['gw'], since, firstPart: 6017 }), 'gw:41020');
  // Run 6: the write went to A, so no connection of the candidate ever held its first part; a 2870-byte GET is no write.
  assert.equal(reachedCandidate({ samples: samples.slice(0, 2), gateway: ['gw'], since, firstPart: 6017 }), null);
  // A connection already open before the write began is never taken for it, whatever it received since.
  assert.equal(reachedCandidate({ samples: [{ at: 980, connections: [connection('gw:41000', 10)] }, { at: 1040, connections: [connection('gw:41000', 9000)] }], gateway: ['gw'], since, firstPart: 6017 }), null);
  // Only the gateway's connections count, and a sample with no byte counts reaches nothing.
  assert.equal(reachedCandidate({ samples, gateway: ['other'], since, firstPart: 6017 }), null);
  assert.equal(reachedCandidate({ samples: [{ at: 1040, connections: [{ peer: 'gw:41020', rx: 0 }] }], gateway: 'gw', since, firstPart: 6017 }), null);
});

/** Attempts as the proof makes them: each a new write on a new connection, its first part reaching the candidate or not. */
function attempts(reaches) {
  const made = [];
  const attempt = async n => {
    const write = { n, pair: `stream-held-${n}`, reached: reaches[n - 1], kept: false, dropped: false };
    made.push(write);
    return { pair: write.pair, reached: write.reached, peer: write.reached ? `gw:${n}` : null, go: () => { write.kept = true; }, drop: () => { write.dropped = true; } };
  };
  return { made, attempt };
}

test('a write whose first part went to A is dropped and sent again on a new connection, and kept once one reaches the candidate', async () => {
  const { made, attempt } = attempts([false, true]);
  const held = await arrangeHeld(attempt, { tries: 3 });
  assert.equal(held.arranged, true);
  assert.equal(held.tries, 2);
  assert.equal(held.pair, 'stream-held-2');
  assert.deepEqual(held.abandoned, ['stream-held-1']);
  assert.deepEqual(made.map(({ n, kept, dropped }) => ({ n, kept, dropped })), [{ n: 1, kept: false, dropped: true }, { n: 2, kept: true, dropped: false }]);
});

test('a write that never reaches the candidate is recorded not arranged after its last try, which is kept so the fault still lands', async () => {
  const { made, attempt } = attempts([false, false, false]);
  const held = await arrangeHeld(attempt, { tries: 3 });
  assert.equal(held.arranged, false);
  assert.equal(held.tries, 3);
  assert.equal(held.pair, 'stream-held-3');
  assert.deepEqual(held.abandoned, ['stream-held-1', 'stream-held-2']);
  assert.deepEqual(made.map(({ kept, dropped }) => [kept, dropped]), [[false, true], [false, true], [true, false]]);
});

test('a write that reaches the candidate on its first try is kept and sent nowhere else', async () => {
  const { made, attempt } = attempts([true]);
  const held = await arrangeHeld(attempt);
  assert.equal(held.arranged, true);
  assert.equal(held.tries, 1);
  assert.deepEqual(held.abandoned, []);
  assert.equal(made.length, 1);
  assert.equal(made[0].kept, true);
});
