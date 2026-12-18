import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { blindness, coherentPairs, compacted, continuity, evidenceFormat, expectedObservations, fixtureCoverage, heldConnection, identitiesRecorded, judgeAgain, liveEvents, oneOwner, overall,
  syntheticOwners } from '../scripts/pair-handoff-verdict.mjs';

// #3527: the integrated replay of the isolated pair handoff. Each test is one of the false passes CAIO found by serializing
// the run's own observations and judging them again (comments on #3527): the contradiction now fails or stays
// inconclusive, the correct control still passes, and every case is judged after a JSON round trip, as a run's evidence
// file is.
const again = (check, args, name = `case: ${check}`) => judgeAgain(JSON.parse(JSON.stringify({ format: evidenceFormat, observations: { [name]: { check, args } } })), [])[name].verdict;

test('the area\'s fixture gate requires every expected fixture by name, check and kind, not only the ones recorded', () => {
  const fixtures = expectedObservations.filter(found => found.fixture);
  const dual = 'broken fixture: dual delivery to a second owner';
  const caughtDual = { check: 'oneOwner', args: [[{ id: 'pair-callback-1', owner: 'web', destinations: ['web', 'second owner'], effects: 2 }]], expect: 'fail' };
  // Empty, one caught fixture alone, one under an unrelated name, the right name under another check: never complete.
  for (const observations of [{}, { [dual]: caughtDual }, { 'broken fixture: something else': caughtDual }, { [dual]: { ...caughtDual, check: 'distinctBuilds', args: [[{ name: 'A', identity: 'g' }, { name: 'B', identity: 'g' }]] } }]) {
    const coverage = fixtureCoverage({ format: evidenceFormat, observations });
    assert.equal(coverage.complete, false);
    assert.ok(coverage.missing.length + coverage.miskinded.length >= fixtures.length - 1);
  }
  // The CLI exits 1 on such a file, and the full grade stays apart (inconclusive, never go).
  const dir = mkdtempSync(join(tmpdir(), 'pair-fixtures-'));
  try {
    const file = join(dir, 'evidence.json');
    writeFileSync(file, JSON.stringify({ format: evidenceFormat, observations: { [dual]: caughtDual } }));
    const run = spawnSync(process.execPath, ['scripts/pair-handoff-verdict.mjs', file, '--fixtures'], { encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /broken fixtures missing/);
    assert.equal(overall(judgeAgain(JSON.parse(JSON.stringify({ format: evidenceFormat, observations: { [dual]: caughtDual } })))), 'inconclusive');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('one owner: exactly one effect per identifier; a negative delta, a split row or a missing id never passes', () => {
  const web = { owner: 'web', destinations: ['web'] };
  assert.equal(again('oneOwner', [[{ id: 'mail-1', ...web, effects: 1 }, { id: 'mail-2', ...web, effects: 1 }]]), 'pass');
  for (const effects of [2, 0, -1, -2]) assert.equal(again('oneOwner', [[{ id: 'mail-1', ...web, effects }]]), 'fail', `effects ${effects}`);
  assert.equal(again('oneOwner', [[{ id: 'mail-1', ...web, effects: null }]]), 'inconclusive', 'a missing final read');
  // Two effects split into two rows of one id, even one naming the worker as owner and destination: a second effect.
  assert.equal(again('oneOwner', [[{ id: 'mail-1', ...web, effects: 1 }, { id: 'mail-1', owner: 'worker', destinations: ['worker'], effects: 1 }]]), 'fail');
  assert.equal(again('oneOwner', [[{ ...web, effects: 1 }]]), 'inconclusive', 'a row with no identifier');
  // Held to the owners fixed in the grader: a row naming its own owner is not trusted.
  const rows = syntheticOwners.map(({ id, owner }) => ({ id, owner, destinations: [owner], effects: 1 }));
  assert.equal(oneOwner(rows, syntheticOwners).verdict, 'pass');
  const timer = rows.findIndex(row => row.id === 'a due timer (a held Agent change)');
  assert.equal(oneOwner(rows.map((row, index) => index === timer ? { ...row, owner: 'web', destinations: ['web'] } : row), syntheticOwners).verdict, 'fail', 'the timer credited to web');
  assert.equal(oneOwner(rows.slice(1), syntheticOwners).verdict, 'inconclusive', 'an expected identifier left out');
  // Numbered identifiers are required too: fewer than a run makes is not observed.
  const numbered = [{ id: 'a job queued (', owner: 'worker', prefix: true, min: 2 }];
  assert.equal(oneOwner([{ id: 'a job queued (1)', owner: 'worker', destinations: ['worker'], effects: 1 }], numbered).verdict, 'inconclusive');
  assert.equal(oneOwner([1, 2].map(n => ({ id: `a job queued (${n})`, owner: 'worker', destinations: ['worker'], effects: 1 })), numbered).verdict, 'pass');
  const judged = judgeAgain({ format: evidenceFormat, observations: { 'one owner and one effect per synthetic identifier': { check: 'oneOwner', args: [rows.map((row, index) => index === timer ? { ...row, owner: 'web', destinations: ['web'] } : row)] } } });
  assert.equal(judged['one owner and one effect per synthetic identifier'].verdict, 'fail', 'replay supplies the owners itself');
});

test('the Screen: an Owner socket closed between phases, a false handshake or a refusal for another reason never passes', () => {
  const whole = { holders: ['the Owner'], secondClaim: 'refused', lease: 'human', pageProcess: 421, whole: true, handshake: true, ownerClosed: null, ownerName: 'Pair Owner',
    refusals: [{ phase: 'overlap', refused: 'held', by: 'Pair Owner' }, { phase: 'after rollback', refused: 'held', by: 'Pair Owner' }] };
  assert.equal(again('exclusiveControl', [whole]), 'pass');
  assert.equal(again('exclusiveControl', [{ ...whole, ownerClosed: 1006 }]), 'fail', 'the Owner lost its socket mid-hold');
  assert.equal(again('exclusiveControl', [{ ...whole, handshake: false }]), 'inconclusive');
  for (const refused of ['failed', 'notAllowed']) assert.equal(again('exclusiveControl', [{ ...whole, refusals: [whole.refusals[0], { phase: 'after rollback', refused }] }]), 'inconclusive', refused);
  assert.equal(again('exclusiveControl', [{ ...whole, holders: ['the Owner', 'the second claim'], secondClaim: 'granted' }]), 'fail');
  assert.equal(again('exclusiveControl', [{ ...whole, pageProcess: 101 }]), 'fail');
  // Replay holds the run's observation whole, whatever the file says.
  const name = 'Screen control stays exclusive across generations against a second claim';
  assert.equal(judgeAgain({ format: evidenceFormat, observations: { [name]: { check: 'exclusiveControl', args: [{ ...whole, whole: false, handshake: false }] } } })[name].verdict, 'inconclusive');
});

test('moves: anchored to the intended person, card, list and row; a substitute, another list, a second row or a lost row fails', () => {
  const move = { label: 'overlap', actor: 'member', card: 'card-1', list: 'Done', position: 2000, status: 200, recorded: [{ id: '11', actor: 'member', card: 'card-1', list: 'Done', position: 2000 }] };
  const kept = [{ id: '10', actor: 'member', card: 'card-1', list: 'Doing', position: 1000 }, { id: '11', actor: 'member', card: 'card-1', list: 'Done', position: 2000 }];
  assert.equal(again('movesKept', [{ intended: [move], persisted: kept }]), 'pass');
  assert.equal(again('movesKept', [{ intended: [{ ...move, recorded: [{ ...move.recorded[0], card: 'card-2' }] }], persisted: kept }]), 'fail', 'another card');
  assert.equal(again('movesKept', [{ intended: [{ ...move, recorded: [{ ...move.recorded[0], list: 'Ideas' }] }], persisted: kept }]), 'fail', 'another list');
  assert.equal(again('movesKept', [{ intended: [move], persisted: [...kept, { id: '12', actor: 'member', card: 'card-1', list: 'Done', position: 2000 }] }]), 'fail', 'a second Done row');
  assert.equal(again('movesKept', [{ intended: [move], persisted: kept.slice(0, 1) }]), 'fail', 'dropped from history');
  assert.equal(again('movesKept', [{ intended: [move], persisted: null }]), 'inconclusive');
  // Replay holds a run to the moves it must make, fixed in the grader: one left out is not observed, one elsewhere fails.
  const name = 'moves: each intended move kept once, on its card, list and position, after the rollback';
  const replay = args => judgeAgain({ format: evidenceFormat, observations: { [name]: { check: 'movesKept', args } } })[name].verdict;
  const baseline = { ...move, label: 'baseline move to Doing', list: 'Doing', position: 1000, recorded: [{ id: '10', actor: 'member', card: 'card-1', list: 'Doing', position: 1000 }] };
  const overlap = { ...move, label: 'a move to Done during the overlap' };
  assert.equal(replay([{ intended: [baseline, overlap], persisted: kept }]), 'pass');
  assert.equal(replay([{ intended: [overlap], persisted: kept }]), 'inconclusive', 'the baseline move left out');
  assert.equal(replay([{ intended: [baseline, { ...overlap, position: 9 }], persisted: kept }]), 'fail');
  assert.equal(replay([{ intended: [overlap, baseline], persisted: kept }]), 'fail', 'rows out of the order the moves were made');
  // The stream keeps every frame it got: one the run never caused fails, a dropped or doubled one fails.
  assert.equal(liveEvents(['10', '11'], ['10', '11']).verdict, 'pass');
  assert.equal(liveEvents(['10', '11'], ['10', '11', '12']).verdict, 'fail', 'a contrary frame kept');
  assert.equal(liveEvents(['10', '11'], ['10']).verdict, 'fail');
  assert.equal(liveEvents(['10', '11'], ['10', '11', '11']).verdict, 'fail');
});

test('deferred files: judged by their build\'s bytes and a module run in the retained document, never by status alone', () => {
  const file = { file: '/_next/static/chunks/a.js', status: 200, digest: 'aaa', expected: 'aaa' };
  assert.equal(again('servedBytes', [[file], { executed: true }]), 'pass');
  assert.equal(again('servedBytes', [[{ ...file, status: 404 }]]), 'fail');
  for (const digest of ['bbb', 'html-fallback', 'empty']) assert.equal(again('servedBytes', [[{ ...file, digest }]]), 'fail', `200 with ${digest}`);
  assert.equal(again('servedBytes', [[{ ...file, expected: null }]]), 'fail', 'a path its build does not have');
  assert.equal(again('servedBytes', [[file], { executed: false }]), 'fail', 'the module never ran');
  assert.equal(again('servedBytes', [[file], { executed: null }]), 'inconclusive');
  assert.equal(again('servedBytes', [[{ ...file, digest: null }]]), 'inconclusive');
});

test('competing descriptions: one acknowledged winner, the other a conflict, the winner on both reads', () => {
  const sides = (a, b) => [{ side: 'A', status: a, text: 'text-a' }, { side: 'B', status: b, text: 'text-b' }];
  assert.equal(again('competingWrites', [{ sides: sides(200, 409), reads: ['text-a', 'text-a'] }]), 'pass');
  assert.equal(again('competingWrites', [{ sides: sides(409, 200), reads: ['text-b', 'text-b'] }]), 'pass');
  // The four contradictions that passed: both 409 with A or B read, reverted, or unread after.
  assert.equal(again('competingWrites', [{ sides: sides(409, 409), reads: ['text-a', 'text-a'] }]), 'fail');
  assert.equal(again('competingWrites', [{ sides: sides(409, 409), reads: ['text-b', null] }]), 'fail');
  assert.equal(again('competingWrites', [{ sides: sides(200, 409), reads: ['text-a', 'original'] }]), 'fail', 'reverted');
  assert.equal(again('competingWrites', [{ sides: sides(200, 200), reads: ['text-b', 'text-b'] }]), 'fail');
  assert.equal(again('competingWrites', [{ sides: sides(500, 409), reads: ['original', 'original'] }]), 'fail');
  assert.equal(again('competingWrites', [{ sides: sides(200, 409), reads: ['text-a', null] }]), 'inconclusive', 'a read not made');
});

test('a comment retried after a lost answer: the receipt, the stored row, its history and stream, never a substring', () => {
  const expected = { card: 'card-1', author: 'member', key: 'key-1' };
  const kept = [{ id: 'c-1', ...expected }];
  const good = { retry: { status: 201, id: 'c-1', complete: true }, persisted: kept, added: 1, frames: 1, expected };
  assert.equal(again('retriedOnce', [good]), 'pass');
  assert.equal(again('retriedOnce', [{ ...good, retry: { ...good.retry, status: 503 } }]), 'fail', 'the retry refused');
  assert.equal(again('retriedOnce', [{ ...good, retry: { status: null } }]), 'inconclusive', 'the retry\'s answer not seen');
  assert.equal(again('retriedOnce', [{ ...good, persisted: [] }]), 'fail', 'zero comments: only an activity note named it');
  assert.equal(again('retriedOnce', [{ ...good, persisted: [...kept, { id: 'c-2', ...expected }] }]), 'fail');
  assert.equal(again('retriedOnce', [{ ...good, retry: { ...good.retry, id: 'c-9' } }]), 'fail', 'the retry named another comment');
  assert.equal(again('retriedOnce', [{ ...good, persisted: [{ ...kept[0], author: 'admin' }] }]), 'fail');
  assert.equal(again('retriedOnce', [{ ...good, added: 2 }]), 'fail');
  assert.equal(again('retriedOnce', [{ ...good, frames: 0 }]), 'fail', 'no fan-out');
  assert.equal(again('retriedOnce', [{ ...good, retry: { ...good.retry, complete: false } }]), 'inconclusive', 'an answer cut off');
});

test('new tab and voluntary refresh: the document\'s status, each file\'s build and bytes, failures before an answer and execution', () => {
  const allowed = [{ from: 0, identities: ['B'] }];
  const asset = { path: '/_next/static/chunks/b.js', dpl: 'gb', dplIdentity: 'B', status: 200, identity: 'B', digest: 'bbb', expected: 'bbb' };
  const visit = { at: 10, identity: 'B', browser: true, route: '/c/<slug>/home', status: 200, executed: true, failed: [], assets: [asset] };
  const judge = visits => again('coherentPairs', [visits, allowed]);
  assert.equal(judge([visit]), 'pass');
  assert.equal(judge([{ ...visit, assets: [{ ...asset, path: '/_next/static/chunks/a.js', identity: 'A' }] }]), 'fail', 'an A-only path');
  assert.equal(judge([{ ...visit, assets: [{ ...asset, digest: 'aaa' }] }]), 'fail', 'A\'s bytes on a shared path');
  assert.equal(judge([{ ...visit, assets: [{ ...asset, expected: null }] }]), 'fail', 'a path its build does not have');
  assert.equal(judge([{ ...visit, assets: [{ ...asset, digest: 'html' }], executed: false }]), 'fail', 'an HTML fallback with nosniff');
  assert.equal(judge([{ ...visit, assets: [{ ...asset, digest: 'e3b0' }], executed: false }]), 'fail', 'an empty 200 script');
  assert.equal(judge([{ ...visit, failed: [{ path: asset.path, error: 'net::ERR_CONNECTION_RESET' }], assets: [], executed: false }]), 'fail', 'a script dropped before its answer');
  for (const status of [404, 503]) assert.equal(judge([{ ...visit, status }]), 'fail', `document ${status}`);
  assert.equal(judge([{ ...visit, assets: [{ ...asset, dplIdentity: null }] }]), 'fail', 'a file naming no build');
  assert.equal(judge([{ ...visit, assets: [] }]), 'inconclusive', 'no file seen');
  const undeclared = Object.fromEntries(Object.entries(asset).filter(([key]) => key !== 'dplIdentity'));
  assert.equal(judge([{ ...visit, assets: [{ ...undeclared, dpl: null }] }]), 'inconclusive', 'a file naming no build at all');
  assert.equal(coherentPairs([visit], () => ['B'], { browserVisits: 2 }).verdict, 'inconclusive', 'the refresh not recorded');
});

test('a delayed RSC reply and file: begun before the commit, finished after it, sent to A and whole', () => {
  const good = { commit: 100, file: { start: 10, end: 300, status: 200, digest: 'fa', expected: 'fa', routed: 1 }, rsc: { start: 12, end: 280, status: 200, type: 'text/x-component', digest: 'ra', names: 'A', reference: ['ra', 'ra'], routed: 1 } };
  assert.equal(again('delayedReplies', [good]), 'pass');
  for (const digest of ['rb', 'ra-first-five', 'empty']) assert.equal(again('delayedReplies', [{ ...good, rsc: { ...good.rsc, digest } }]), 'fail', `RSC ${digest}`);
  assert.equal(again('delayedReplies', [{ ...good, rsc: { ...good.rsc, type: 'text/html' } }]), 'fail');
  assert.equal(again('delayedReplies', [{ ...good, rsc: { ...good.rsc, status: 403 } }]), 'fail');
  assert.equal(again('delayedReplies', [{ ...good, file: { ...good.file, digest: 'other' } }]), 'fail');
  assert.equal(again('delayedReplies', [{ ...good, rsc: { ...good.rsc, routed: 0 } }]), 'fail', 'sent to B');
  assert.equal(again('delayedReplies', [{ ...good, commit: 0 }]), 'inconclusive', 'no switch marker');
  assert.equal(again('delayedReplies', [{ ...good, rsc: { ...good.rsc, end: 90 } }]), 'inconclusive', 'finished before the commit');
  assert.equal(again('delayedReplies', [{ ...good, rsc: { ...good.rsc, reference: ['ra', 'rx'] } }]), 'inconclusive', 'the page is no fixed answer');
  // Per-request values of a fixed length (run 9835fe6: 42825 bytes each, different digests): judged by length.
  const sized = { ...good, rsc: { ...good.rsc, digest: 'r3', reference: ['r1', 'r2'], referenceSizes: [42825, 42825], size: 42825 } };
  assert.equal(again('delayedReplies', [sized]), 'pass');
  assert.equal(again('delayedReplies', [{ ...sized, rsc: { ...sized.rsc, size: 5 } }]), 'fail', 'cut short');
  assert.equal(again('delayedReplies', [{ ...sized, rsc: { ...sized.rsc, names: 'B' } }]), 'fail', 'B\'s answer of the same length');
  assert.equal(again('delayedReplies', [{ ...sized, rsc: { ...sized.rsc, names: null } }]), 'inconclusive', 'no build named');
  assert.equal(again('delayedReplies', [{ ...sized, rsc: { ...sized.rsc, referenceSizes: [42825, 42830] } }]), 'inconclusive');
});

test('continuity at a phase boundary: a probe in flight when the window opens is that window\'s', () => {
  const limits = { cadence: 100, blindLimit: 1000 };
  const steady = Array.from({ length: 23 }, (_, index) => ({ at: 100 + index * 100, end: 110 + index * 100, ok: true, status: 200 }));
  // The first request began before the window and was answered inside it: a 200 stays green, a 503 or a close fails.
  for (const [last, verdict] of [[{ ok: true, status: 200 }, 'pass'], [{ ok: false, status: 503 }, 'fail'], [{ ok: false, error: 'other side closed', closed: true }, 'fail']]) {
    const samples = [{ at: 0, end: 88, ...last }, ...steady];
    assert.equal(again('continuity', [samples, { from: 20.2, to: 2400 }, limits]), verdict, JSON.stringify(last));
  }
  assert.equal(blindness([{ at: 0, end: 88, ok: false, status: 503 }, ...steady], { from: 20.2, to: 2400 }).errors, 1);
  assert.equal(continuity([{ at: 0, end: 88, ok: true }, ...steady], { from: 20.2, to: 2400 }, limits).longestBlind <= 100, true, 'blind time bounded to the window');
  // Run 564d698's service gap on slow journeys: every probe answered, one every ~350 ms, and none for 3.4 s while the
  // gateway was paused. The gap is seen between answers that came: it fails, the slow cadence notwithstanding.
  const slow = Array.from({ length: 12 }, (_, index) => ({ at: index * 350, end: index * 350 + 300, ok: true }));
  const gap = [...slow.slice(0, 6), { at: 2100, end: 5500, ok: true }, ...slow.slice(6).map(sample => ({ at: sample.at + 3400, end: sample.end + 3400, ok: true }))];
  assert.equal(continuity(slow, { from: 0, to: 4000 }, limits).verdict, 'inconclusive', 'slow, with no gap');
  assert.equal(continuity(gap, { from: 0, to: 7500 }, limits).verdict, 'fail');
});

test('a write in flight at the fault: its first part received on the candidate before the fault and the rest after it; the delayed control fails', () => {
  // Run 9835fe6's samples, by the bytes TCP received on each of the gateway's connections: 50890 is the held write.
  const connection = (peer, received) => ({ peer, rx: 0, received });
  const samples = [{ at: 900, connections: [connection('gw:50890', 2841), connection('gw:50898', 410)] },
    { at: 1050, connections: [connection('gw:50890', 4863), connection('gw:50898', 410), connection('gw:50918', 2870), connection('gw:50916', 9367)] }];
  const held = { faultAt: 1000, firstPart: 2022, secondPart: 2022, growthAtMost: 8140, gateway: ['gw'], samples };
  assert.equal(heldConnection(held).peer, 'gw:50890');
  assert.equal(again('inFlightAtFault', [{ began: true, sockets: held }]), 'pass');
  // The control, sent whole after the fault: its connection received everything after it.
  assert.equal(again('inFlightAtFault', [{ began: false, sockets: { ...held, firstPart: 0, secondPart: 9046, growthAtMost: null } }]), 'fail');
  // A large-cookie GET first seen after the fault (2870 bytes) is never taken for the held write (#3694): it received
  // less than the write's whole length, so no connection is named and the line is not observed, never failed.
  const stranger = { ...held, samples: [samples[0], { at: 1050, connections: [connection('gw:50890', 2841), connection('gw:50918', 2870)] }] };
  assert.equal(heldConnection(stranger).peer, null);
  assert.equal(again('inFlightAtFault', [{ began: true, sockets: stranger }]), 'inconclusive', 'its rest never arrived; only a stranger grew');
  assert.equal(again('inFlightAtFault', [{ began: true, sockets: { ...held, samples: samples.slice(1) } }]), 'fail', 'nothing seen before the fault: its bytes all came after it');
  assert.equal(again('inFlightAtFault', [{ began: true, sockets: { ...held, samples: samples.map(sample => ({ ...sample, connections: sample.connections.map(({ peer, rx }) => ({ peer, rx })) })) } }]), 'inconclusive', 'no byte counts');
  assert.equal(again('inFlightAtFault', [{ began: true, sockets: { ...held, gateway: ['other'] } }]), 'inconclusive', 'not the gateway\'s connections');
  assert.equal(again('inFlightAtFault', [{ began: true, sentBeforeFault: null }]), 'inconclusive', 'the older format\'s log alone');
});

test('run 6 of 73ce4fc: a held write that went to A names no connection and is not observed; one never arranged says so', () => {
  // The write never seen on the candidate, a signed-in probe's GET (2870 bytes) first seen after the fault (#3694).
  const connection = (peer, received) => ({ peer, rx: 0, received });
  const samples = [{ at: 900, connections: [connection('gw:41000', 410)] }, { at: 1050, connections: [connection('gw:41000', 410), connection('gw:41010', 2870)] }];
  const sockets = { faultAt: 1000, firstPart: 2017, secondPart: 2018, requestLine: 47, growthAtMost: 8131, gateway: ['gw'], samples };
  assert.equal(heldConnection(sockets).peer, null);
  const verdict = judgeAgain(JSON.parse(JSON.stringify({ format: evidenceFormat, observations: { held: { check: 'inFlightAtFault', args: [{ began: true, sockets }] } } })), []).held;
  assert.equal(verdict.verdict, 'inconclusive');
  assert.equal(verdict.connection?.peer ?? null, null, 'no stranger named as the write\'s connection');
  // The write's own connection received its whole length (both parts and its request line); one short of it is not it.
  const own = { ...sockets, samples: [{ at: 900, connections: [connection('gw:41020', 2339)] }, { at: 1050, connections: [connection('gw:41020', 4361)] }] };
  assert.equal(heldConnection(own).peer, 'gw:41020');
  assert.equal(heldConnection({ ...own, requestLine: 400 }).peer, null);
  // A case whose write never reached the candidate in its tries was not arranged: not observed, whatever its sockets.
  const notArranged = again('inFlightAtFault', [{ began: true, arranged: false, tries: 3, sockets: own }]);
  assert.equal(notArranged, 'inconclusive');
});

test('identities: every revision, image, build and owner identity recorded, or the run is unidentified', () => {
  const identities = { revision: 'abc', A: { image: 'sha256:a', identity: 'ga', build: 'ba' }, B: { image: 'sha256:b', identity: 'gb', build: 'bb' }, repeat: { identity: 'gr' },
    addon: { image: 'sha256:p', version: '0.8.0' }, engine: { image: 'sha256:e' }, worker: { image: 'sha256:w' }, gateway: { image: 'sha256:g' }, db: { image: 'sha256:d' } };
  assert.equal(identitiesRecorded(identities).verdict, 'pass');
  assert.equal(identitiesRecorded({ ...identities, revision: '' }).verdict, 'inconclusive');
  assert.equal(identitiesRecorded({ ...identities, addon: { image: 'sha256:p' } }).verdict, 'inconclusive');
});

test('the composer in a real browser, its answer cut: one more send under its key, one comment drawn, the box let go, nothing thrown', () => {
  const kept = (id, key) => [{ id, card: 'card-1', author: 'member', key }];
  const good = { attempts: [{ request: 'k1', body: 'w1', cut: true }, { request: 'k1', body: 'w1', cut: false }, { request: 'k2', body: 'w2', cut: false }], errors: [],
    first: { words: 'w1', cleared: true, drawn: 1, drawnId: 'c1', persisted: kept('c1', 'k1'), saveFailed: 0 }, second: { words: 'w2', cleared: true, drawn: 1, drawnId: 'c2', persisted: kept('c2', 'k2') }, expected: { card: 'card-1', author: 'member' } };
  assert.equal(again('composerUsable', [good]), 'pass');
  assert.equal(again('composerUsable', [{ ...good, errors: ['TypeError: Cannot read properties of undefined'], first: { ...good.first, cleared: false } }]), 'fail', 'stuck with a TypeError');
  assert.equal(again('composerUsable', [{ ...good, first: { ...good.first, persisted: [...kept('c1', 'k1'), ...kept('c3', 'k1')] } }]), 'fail', 'stored twice');
  assert.equal(again('composerUsable', [{ ...good, first: { ...good.first, drawn: 2 } }]), 'fail', 'drawn twice');
  assert.equal(again('composerUsable', [{ ...good, attempts: [good.attempts[0], { ...good.attempts[1], request: 'k9' }, good.attempts[2]] }]), 'fail', 'the retry under another key');
  assert.equal(again('composerUsable', [{ ...good, first: { ...good.first, saveFailed: 1 } }]), 'fail', 'a failure shown for a saved comment');
  assert.equal(again('composerUsable', [{ ...good, first: { ...good.first, drawnId: null }, error: 'the dialog never opened' }]), 'inconclusive');
});

test('every new check of the replay has a broken fixture of its own in a run', () => {
  for (const check of ['composerUsable', 'competingWrites', 'retriedOnce', 'movesKept', 'servedBytes', 'delayedReplies', 'inFlightAtFault', 'exclusiveControl', 'oneOwner'])
    assert.ok(expectedObservations.some(found => found.check === check && found.fixture && found.defined === 3527), check);
});

test('a compacted evidence file names each window\'s samples by their journey and is judged exactly as the whole one', () => {
  const samples = Array.from({ length: 30 }, (_, index) => ({ at: index * 100, end: index * 100 + 10, ok: index !== 12 }));
  const evidence = { format: evidenceFormat, journeys: { health: samples }, verdicts: { stale: { verdict: 'pass' } }, observations: {
    'continuity: health, warm-up to recovery': { check: 'continuity', args: [samples, { from: 0, to: 1500 }, { cadence: 100, blindLimit: 1000 }] },
    'continuity: health, a later window': { check: 'continuity', args: [samples, { from: 1500, to: 2900 }, { cadence: 100, blindLimit: 1000 }] },
    'continuity: other samples': { check: 'continuity', args: [samples.slice(3), { from: 0, to: 2900 }, { cadence: 100, blindLimit: 1000 }] } } };
  const small = JSON.parse(JSON.stringify(compacted(evidence)));
  assert.deepEqual(small.observations['continuity: health, warm-up to recovery'].args[0], { journey: 'health' });
  assert.ok(Array.isArray(small.observations['continuity: other samples'].args[0]), 'samples not a journey\'s own stay as they were');
  assert.equal(small.verdicts, undefined);
  assert.deepEqual(judgeAgain(small, []), judgeAgain(evidence, []));
  assert.equal(judgeAgain(small, [])['continuity: health, warm-up to recovery'].verdict, 'fail');
  // A journey named that the file does not hold is no samples: inconclusive, never a pass.
  assert.equal(judgeAgain({ ...small, journeys: {} }, [])['continuity: health, a later window'].verdict, 'inconclusive');
});
