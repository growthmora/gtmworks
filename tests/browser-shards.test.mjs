import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { affectedSpecs, browserSpecs, lightRunsWholeSuite, measuredTimes, shardFiles, shardSeconds, shardTimes } from '../scripts/browser-shards.mjs';

// The browser shards split the suite by measured time, not by test count (#653): Playwright's own --shard cuts the
// suite into runs of equal test counts in file order, so the slow conversation and Engine files, side by side in that
// order, all fell to shard 3, which ran out its 12 minutes while the others finished in 8.

test('every spec file goes to exactly one shard, and the measured time is shared out evenly', () => {
  const times = { 'a.spec.ts': 600, 'b.spec.ts': 300, 'c.spec.ts': 300, 'd.spec.ts': 200, 'e.spec.ts': 100, 'f.spec.ts': 100 };
  const shards = shardFiles(Object.keys(times), times, 3);
  assert.deepEqual(shards.flat().sort(), Object.keys(times).sort());
  // 1600 s in all: the one 600 s file alone, and the rest in two shards of 500 s.
  assert.deepEqual(shards.map(files => files.reduce((sum, file) => sum + times[file], 0)), [600, 500, 500]);
});

test('the slow files that sit side by side in file order land in different shards', () => {
  const times = { 'conversations.spec.ts': 320, 'engine-conversation.spec.ts': 900, 'frame.spec.ts': 100, 'app.spec.ts': 150, 'board.spec.ts': 200, 'team-work.spec.ts': 130 };
  const shards = shardFiles(Object.keys(times), times, 2);
  const shardOf = file => shards.findIndex(files => files.includes(file));
  assert.notEqual(shardOf('conversations.spec.ts'), shardOf('engine-conversation.spec.ts'));
});

test('a shard runs as Playwright runs it: a file in order holds one worker, a parallel file spreads its tests, and the first-run files come after the rest', () => {
  const times = { 'engine.spec.ts': 800, 'chat.spec.ts': 300, 'first-run.spec.ts': 100 };
  const seconds = spec => times[spec.file];
  const engine = { file: 'engine.spec.ts', tests: 4, parallel: true, firstRun: false };
  const chat = { file: 'chat.spec.ts', tests: 3, parallel: false, firstRun: false };
  const firstRun = { file: 'first-run.spec.ts', tests: 2, parallel: false, firstRun: true };
  // chat's 300 s hold the first worker; engine's four tests of 200 s take the other three, and the fourth the first of
  // them to be free: 400 s, then first run's 100 s.
  assert.equal(shardSeconds([engine, chat, firstRun], seconds, 4), 500);
  // On two shards engine's tests alone take 200 s on four workers: chat's 300 s in order go to the other shard, and
  // first run then lengthens engine's shard least (300 s, against chat's 400 s), though it holds the most seconds.
  assert.deepEqual(shardFiles([engine, chat, firstRun], times, 2, 4), [['engine.spec.ts', 'first-run.spec.ts'], ['chat.spec.ts']]);
});

test('a shard that spends time before its spec files, as shard 1 does on the proxy suite, takes less of them', () => {
  const times = { 'a.spec.ts': 100, 'b.spec.ts': 100, 'c.spec.ts': 100, 'd.spec.ts': 100 };
  // 150 s before shard 1's files: of four files of 100 s it takes one (250 s), and shard 2 three (300 s), since a second
  // would bring shard 1 to 350 s.
  assert.deepEqual(shardFiles(Object.keys(times), times, 2, 1, [150, 0]).map(files => files.length), [1, 3]);
});

test('a spec file with no measured time counts as the middle measured one, and the split is the same on every run', () => {
  const times = { 'a.spec.ts': 10, 'b.spec.ts': 50, 'c.spec.ts': 90 };
  const files = ['new.spec.ts', 'a.spec.ts', 'b.spec.ts', 'c.spec.ts'];
  // new counts 50 s, as b does: c (90) and b (50) start the two shards, new joins b (100), and a joins c (100).
  assert.deepEqual(shardFiles(files, times, 2), [['a.spec.ts', 'c.spec.ts'], ['b.spec.ts', 'new.spec.ts']]);
  assert.deepEqual(shardFiles([...files].reverse(), times, 2), shardFiles(files, times, 2));
});

test('the measured times are each file\'s seconds from the shards\' JSON reports, retries included, and its mean over runs', () => {
  const result = ms => ({ duration: ms });
  const shard1 = { suites: [{ suites: [{ specs: [{ file: 'board.spec.ts', tests: [{ results: [result(20400), result(19600)] }] }] }] }] };
  const shard2 = { suites: [{ specs: [{ file: 'app.spec.ts', tests: [{ results: [result(1200)] }, { results: [result(300)] }] }] }] };
  assert.deepEqual(measuredTimes([shard1, shard2]), { 'app.spec.ts': 2, 'board.spec.ts': 40 });
  // Two runs' reports: a file in both counts its mean.
  const again = { suites: [{ specs: [{ file: 'board.spec.ts', tests: [{ results: [result(20000)] }] }] }] };
  assert.deepEqual(measuredTimes([shard1, shard2, again]), { 'app.spec.ts': 2, 'board.spec.ts': 30 });
});

test('the measured times name only spec files the suite has', () => {
  const times = JSON.parse(readFileSync('tests/browser-shard-times.json', 'utf8'));
  for (const [file, seconds] of Object.entries(times)) {
    assert.match(file, /^[a-z0-9-]+\.spec\.ts$/, file);
    assert.doesNotThrow(() => readFileSync(`tests/${file}`), `tests/${file} exists`);
    assert.ok(Number.isInteger(seconds) && seconds > 0, `${file}: whole seconds`);
  }
});

// #2364: a pull request's light check runs one browser job on the specs the change touches or that import a changed file,
// directly or through another module: the suite list is the same one the shards use, so no second map exists.
test('a changed spec runs alone, and a changed helper runs the specs that import it, directly or through another module', () => {
  const specs = ['board.spec.ts', 'password.spec.ts', 'password-link.spec.ts', 'app.spec.ts'];
  assert.deepEqual(affectedSpecs(['tests/board.spec.ts'], specs), ['board.spec.ts']);
  // tests/totp.ts is imported by the two password specs alone.
  assert.deepEqual(affectedSpecs(['tests/totp.ts'], specs), ['password-link.spec.ts', 'password.spec.ts']);
  // tests/fresh-seed.ts imports the repository module, and every spec reads the seed through it.
  assert.ok(affectedSpecs(['lib/repository.mjs'], specs).includes('board.spec.ts'));
});

test('a changed browser-area file no spec imports runs every spec, and so does an empty list; a file outside the area runs none', () => {
  const specs = ['board.spec.ts'];
  // A route handler, the motion table and the seed are the journeys' area but no spec imports them: nothing says which
  // of them a spec drives, so the whole suite runs.
  for (const path of ['app/api/health/route.ts', 'tests/motion-table.mjs', 'supabase/seed.sql']) assert.equal(affectedSpecs([path], specs), null, path);
  assert.equal(affectedSpecs([], specs), null);
  // A component or a document starts no browser spec, and is not the light check's to place.
  assert.deepEqual(affectedSpecs(['docs/testing.md', 'components/shell/sidebar.tsx'], specs), []);
});

// #2430: the changes job promotes a light browser check that would run the whole suite to the ten measured shards, before
// any dependency is installed: one job on every spec once timed out at its hour (run 48387970272, 1,071 tests on four
// workers). Five of the suite's parts in all, 560 s.
const fiveSpecs = ['board.spec.ts', 'password.spec.ts', 'password-link.spec.ts', 'app.spec.ts', 'frame.spec.ts'];
const fiveTimes = { 'board.spec.ts': 260, 'password.spec.ts': 60, 'password-link.spec.ts': 60, 'app.spec.ts': 120, 'frame.spec.ts': 60 };

test('a light check that can place no spec, or whose specs take over half the suite\'s measured seconds, runs the shards', () => {
  // A route handler or the seed imports no spec: the way the light check reads every spec, one job that cannot finish.
  for (const path of ['supabase/seed.sql', 'app/api/health/route.ts']) {
    assert.equal(lightRunsWholeSuite([path], fiveSpecs, fiveTimes), true, path);
  }
  // One changed spec, and a helper the two password specs import, stay a light job.
  assert.equal(lightRunsWholeSuite(['tests/board.spec.ts'], fiveSpecs, fiveTimes), false);
  assert.equal(lightRunsWholeSuite(['tests/totp.ts'], fiveSpecs, fiveTimes), false);
  // Three of the five parts take 380 of the 560 s, more than half: near the whole suite, so the shards run.
  assert.equal(lightRunsWholeSuite(['tests/totp.ts', 'tests/board.spec.ts'], fiveSpecs, fiveTimes), true);
  // The seed anyway runs every spec, whatever the times are.
  assert.equal(lightRunsWholeSuite(['supabase/seed.sql'], fiveSpecs, {}), true);
});

test('a selected spec with no measured time counts as the middle measured one, as it does in the split', () => {
  const specs = ['app.spec.ts', 'password.spec.ts', 'password-link.spec.ts', 'board.spec.ts'];
  const times = { 'app.spec.ts': 100, 'password.spec.ts': 10, 'password-link.spec.ts': 10 };
  // board has no time: it counts 10 s, the middle of 10 and 100, so board alone is 10 of 130 s, and app alone 100,
  // more than half.
  assert.equal(lightRunsWholeSuite(['tests/board.spec.ts'], specs, times), false);
  assert.equal(lightRunsWholeSuite(['tests/app.spec.ts'], specs, times), true);
});

// The changes job asks this with no dependency installed, so it lists the suite by name; Playwright lists the same files
// where the shards run, with the `alone` and `measured` projects empty (playwright.config.ts, ci.sh integration).
test('the suite the changes job counts from names alone is the one Playwright gives the shards', () => {
  const env = { ...process.env, GTMWORKS_HOSTED_ELSEWHERE: 'true' };
  delete env.PLAYWRIGHT_JSON_OUTPUT_FILE;
  const listed = execFileSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json'], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env,
  });
  const files = new Set();
  const walk = suite => {
    for (const spec of suite.specs ?? []) files.add(spec.file.replace(/^.*\//, ''));
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const suite of JSON.parse(listed).suites ?? []) walk(suite);
  assert.deepEqual(browserSpecs(), [...files].sort());
});

// A change that deletes or breaks tests/browser-shard-times.json is promoted by the estimator (it imports no spec), so
// every shard must still select its files: no measured time counts as the middle one, as a file absent from the split.
test('a missing or broken times file counts as no measured times, and the shards still select their files', t => {
  assert.deepEqual(shardTimes(), JSON.parse(readFileSync('tests/browser-shard-times.json', 'utf8')));
  assert.deepEqual(shardTimes('tests/no-such-times.json'), {});
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'shard-times-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const broken = join(dir, 'times.json');
  writeFileSync(broken, '{"board.spec.ts": ');
  assert.deepEqual(shardTimes(broken), {});
});

// The changes job's exact question, over this repository's change list: the seed promotes, one changed spec does not.
test('the light answer for this repository\'s suite: the seed and #2404\'s change run the shards, a changed spec stays light', () => {
  const light = (...paths) => execFileSync(process.execPath, ['scripts/browser-shards.mjs', 'light'], {
    encoding: 'utf8', input: paths.map(path => `${path}\0`).join(''),
  }).trim();
  assert.equal(light('supabase/seed.sql'), 'true');
  // The change whose light job was cancelled at its hour (#2404): its files, the seed included.
  assert.equal(light('addons/plan-board/package.json', 'lib/addons.mjs', 'supabase/seed.sql', 'supabase/tests/addons.sql', 'tests/addons.spec.ts', 'tests/addons.test.mjs'), 'true');
  // lib/addons.mjs alone is placed: lib/activity-log.mjs imports it and tests/activity-log.spec.ts drives that, so the
  // light check runs the one spec and cannot time out.
  assert.equal(light('lib/addons.mjs'), 'light');
  // #2408 routes the Plan board Add-on's own files to its browser specs; they are under half the suite, so it stays light.
  assert.equal(light('addons/plan-board/pages.mjs'), 'light');
  assert.equal(light('tests/board.spec.ts'), 'light');
});

test('a change under addons/plan-board runs the Add-on\'s browser specs, not the whole suite (#2402)', () => {
  const specs = ['addons.spec.ts', 'board.spec.ts', 'frame.spec.ts', 'framing.spec.ts', 'plan-board-board.spec.ts', 'plan-board-card-actions.spec.ts'];
  for (const path of ['addons/plan-board/public/styles/card.css', 'addons/plan-board/pages.mjs', 'addons/plan-board/messages/card.en.json'])
    assert.deepEqual(affectedSpecs([path], specs), ['addons.spec.ts', 'frame.spec.ts', 'framing.spec.ts', 'plan-board-board.spec.ts', 'plan-board-card-actions.spec.ts'], path);
});
