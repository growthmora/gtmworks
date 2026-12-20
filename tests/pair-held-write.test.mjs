import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeHeld, faultOnce, reachedCandidate } from '../scripts/pair-held-write.mjs';
import { heldConnection } from '../scripts/pair-handoff-verdict.mjs';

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

// #3755: the watcher sampled every 20 ms and wrote every sample, and took 0.35-0.4 CPU of the runner's four in the cases it
// ran. It now samples every 50 ms and writes a sample only when it differs from the last line written, and one a second
// whatever it holds (`socketWatcher` in scripts/check-install-pair-handoff.mjs). Both readers of its lines answer the
// same from what it writes as from every sample it took.
/** The lines the watcher writes of its samples: a sample that differs from the last one written, or a second after it. */
function watcherLines(samples) {
  const lines = [];
  for (const sample of samples) {
    const last = lines.at(-1);
    if (!last || JSON.stringify(last.connections) !== JSON.stringify(sample.connections) || sample.at - last.at >= 1000) lines.push(sample);
  }
  return lines;
}

test('the socket watcher\'s thinned lines answer as every sample did: the write reached the candidate, and was in flight at the fault', () => {
  // Every 50 ms over six seconds: a probe's connection open throughout, the write's own connection seen from 3050, its
  // first part at 3100, the fault at 3500 and the rest at 3600 (bytes TCP keeps counting on a paused candidate).
  const samples = [];
  for (let at = 0; at <= 6000; at += 50) {
    const connections = [connection('gw:41000', 2870)];
    if (at >= 3050) connections.push(connection('gw:41020', at >= 3600 ? 12600 : at >= 3100 ? 6300 : 500));
    samples.push({ at, connections });
  }
  const lines = watcherLines(samples);
  assert.ok(lines.length < samples.length / 10, `far fewer lines than samples (${lines.length} of ${samples.length})`);
  // A read from a whole second on (`since`, floored as Docker's log reads it, two seconds early) holds a line from
  // before the write began, so the probe's older connection is never taken for it.
  for (const since of [3000, 3020]) {
    const from = Math.floor((since - 2000) / 1000) * 1000;
    const read = list => list.filter(sample => sample.at >= from);
    assert.equal(reachedCandidate({ samples: read(lines), gateway: 'gw', since, firstPart: 6017 }), reachedCandidate({ samples: read(samples), gateway: 'gw', since, firstPart: 6017 }));
    assert.equal(reachedCandidate({ samples: read(lines), gateway: 'gw', since, firstPart: 6017 }), 'gw:41020');
  }
  const around = list => list.filter(sample => Math.abs(sample.at - 3500) <= 3000);
  const held = { faultAt: 3500, firstPart: 5800, secondPart: 6300, requestLine: 40, growthAtMost: 16000, gateway: 'gw' };
  assert.deepEqual(heldConnection({ ...held, samples: around(lines) }), heldConnection({ ...held, samples: around(samples) }));
  assert.equal(heldConnection({ ...held, samples: around(lines) }).sentBeforeFault, true);
  // A write sent only after the fault reads as one after it either way.
  const late = { ...held, faultAt: 3050, firstPart: 0 };
  assert.deepEqual(heldConnection({ ...late, samples: around(lines) }), heldConnection({ ...late, samples: around(samples) }));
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

// #3710: two paths land the held write's fault, the kept write's own (between its halves) and the fallback once its
// answer settles. A connection that closed while the first was still pausing the candidate found no fault recorded yet,
// so the candidate was paused twice: the second `docker pause` rejected and nothing handled it. The fault is one shared
// injection: started on the first call, the same promise on every later one, and a rejected one is never retried.
test('the held write\'s fault is injected once, both paths seeing its one result, and a rejected one is not retried', async () => {
  let calls = 0, release;
  const land = faultOnce(() => { calls++; return new Promise(resolve => { release = resolve; }); });
  const between = land();
  // The fallback arrives while the first injection is still pending.
  const fallback = land();
  assert.equal(calls, 1, 'the candidate is paused once');
  release('paused');
  assert.deepEqual(await Promise.all([between, fallback]), ['paused', 'paused']);
  assert.equal(await land(), 'paused');
  assert.equal(calls, 1, 'a later call starts nothing');

  let failed = 0;
  const refused = faultOnce(async () => { failed++; throw new Error('docker pause refused'); });
  const results = await Promise.allSettled([refused(), refused()]);
  assert.deepEqual(results.map(({ status }) => status), ['rejected', 'rejected']);
  await assert.rejects(refused(), /docker pause refused/);
  assert.equal(failed, 1, 'a rejected injection is not retried');
});
