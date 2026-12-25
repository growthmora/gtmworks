import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { affectedSpecs, browserSpecs, measuredTimes, piecesOf, plannedSeconds, shardFiles, shardSeconds, shardTimes, testSeconds, timesOf } from '../scripts/browser-shards.mjs';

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
  const seconds = spec => (spec.tests ? spec.tests.map(() => times[spec.file] / spec.tests.length) : [times[spec.file]]);
  const engine = { file: 'engine.spec.ts', tests: ['a', 'b', 'c', 'd'], parallel: true, firstRun: false };
  const chat = { file: 'chat.spec.ts', parallel: false, firstRun: false };
  const firstRun = { file: 'first-run.spec.ts', parallel: false, firstRun: true };
  // chat's 300 s hold the first worker; engine's four tests of 200 s take the other three, and the fourth the first of
  // them to be free: 400 s, then first run's 100 s.
  assert.equal(shardSeconds([engine, chat, firstRun], seconds, 4), 500);
  // On two shards engine's tests alone take 200 s on four workers: chat's 300 s in order go to the other shard, and
  // first run then lengthens engine's shard least (300 s, against chat's 400 s), though it holds the most seconds.
  assert.deepEqual(shardFiles([engine, chat, firstRun], times, 2, 4), [['chat.spec.ts'], ['engine.spec.ts', 'first-run.spec.ts']]);
  // With a hook for all of its tests, Playwright gives each worker an equal count of them in file order: five tests on
  // four workers go two, two and one.
  const slowFirst = { file: 'walk.spec.ts', tests: ['a', 'b', 'c', 'd', 'e'], parallel: true, hooks: true, firstRun: false };
  assert.equal(shardSeconds([slowFirst], () => [100, 100, 10, 10, 10], 4), 200);
  assert.equal(shardSeconds([{ ...slowFirst, hooks: false }], () => [100, 100, 10, 10, 10], 4), 100);
});

// #4182: the role check (48 minutes of tests in parallel mode) went whole to one shard, which took 26 minutes where the
// next took 15, so every full run waited for it.
test('a file in parallel mode is split over the shards by the line its tests are declared at, and any other file never is', () => {
  const loop = (line, ...titles) => titles.map(title => ({ line, title }));
  const files = [
    { file: 'roles.spec.ts', lines: [...loop(10, 'shell, Owner', 'shell, Viewer'), ...loop(20, 'board, Owner', 'board, Viewer')], parallel: true, firstRun: false },
    { file: 'chat.spec.ts', lines: loop(5, 'a chat'), parallel: false, firstRun: false },
  ];
  const pieces = piecesOf(files, () => true);
  assert.deepEqual(pieces.map(piece => piece.file), ['roles.spec.ts:10', 'roles.spec.ts:20', 'chat.spec.ts']);
  // Each piece is placed by its own tests' measured seconds: the shell's 300 s alone, the board's 100 s beside the chat.
  const times = { 'roles.spec.ts': { 'shell, Owner': 300, 'shell, Viewer': 250, 'board, Owner': 100, 'board, Viewer': 90 }, 'chat.spec.ts': 120 };
  assert.deepEqual(shardFiles(pieces, times, 2, 2), [['roles.spec.ts:10'], ['chat.spec.ts', 'roles.spec.ts:20']]);
  // A test with no time counts as the mean of its file's, and one of a file with none as its share of the middle file.
  assert.deepEqual(shardFiles(pieces, { 'chat.spec.ts': 120 }, 2, 2).flat().sort(), pieces.map(piece => piece.file).sort());
  // The reports of a run's shards hold the file's tests between them, each by its title.
  const report = (title, ms) => ({ suites: [{ specs: [{ file: 'roles.spec.ts', title, tests: [{ results: [{ duration: ms }] }] }] }] });
  assert.deepEqual(measuredTimes([report('shell, Owner', 300000), report('board, Owner', 100000)]), { 'roles.spec.ts': { 'board, Owner': 100, 'shell, Owner': 300 } });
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

test('the measured times are each test\'s seconds from the shards\' JSON reports, retries included, and its mean over runs', () => {
  const result = ms => ({ duration: ms });
  const shard1 = { suites: [{ suites: [{ specs: [{ file: 'board.spec.ts', title: 'moves', tests: [{ results: [result(20400), result(19600)] }] }] }] }] };
  const shard2 = { suites: [{ specs: [{ file: 'app.spec.ts', title: 'opens', tests: [{ results: [result(1200)] }, { results: [result(300)] }] }] }] };
  assert.deepEqual(measuredTimes([shard1, shard2]), { 'app.spec.ts': { opens: 2 }, 'board.spec.ts': { moves: 40 } });
  // Two runs' reports: a test in both counts its mean.
  const again = { suites: [{ specs: [{ file: 'board.spec.ts', title: 'moves', tests: [{ results: [result(20000)] }] }] }] };
  assert.deepEqual(measuredTimes([shard1, shard2, again]), { 'app.spec.ts': { opens: 2 }, 'board.spec.ts': { moves: 30 } });
});

test('one test counts its own seconds, a renamed one the mean of its file\'s, and one of a file with none the middle file\'s (#5097)', () => {
  const times = { 'a.spec.ts': { quick: 5, slow: 55 }, 'b.spec.ts': 40, 'c.spec.ts': 10 };
  assert.equal(testSeconds('a.spec.ts', title => title === 'quick', times), 5);
  assert.equal(testSeconds('a.spec.ts', () => false, times), 30);
  assert.equal(testSeconds('b.spec.ts', () => false, times), 40);
  assert.equal(testSeconds('new.spec.ts', () => true, times), 40);
});

test('the times leave out a report of a job of its own, such as smoke or chat-open, when they measure the split (#3866)', t => {
  const dir = mkdtempSync(join(tmpdir(), 'browser-shards-times-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (folder, file, seconds) => {
    mkdirSync(join(dir, folder), { recursive: true });
    const path = join(dir, folder, 'times.json');
    writeFileSync(path, JSON.stringify({ suites: [{ specs: [{ file, title: 'works', tests: [{ results: [{ duration: seconds * 1000 }] }] }] }] }));
    return path;
  };
  const shard = write('browser-times-1', 'board.spec.ts', 30);
  const chat = write('browser-times-chat-open', 'chat-steps.spec.ts', 5);
  const smoke = write('browser-times-smoke', 'home.spec.ts', 10);
  assert.deepEqual(timesOf([shard, chat, smoke]), { 'board.spec.ts': { works: 30 } });
  assert.throws(() => timesOf([chat, smoke]), /numbered shards/);
});

test('the measured times name only spec files the suite has', () => {
  const times = JSON.parse(readFileSync('tests/browser-shard-times.json', 'utf8'));
  for (const [file, seconds] of Object.entries(times)) {
    assert.match(file, /^[a-z0-9-]+\.spec\.ts$/, file);
    assert.doesNotThrow(() => readFileSync(`tests/${file}`), `tests/${file} exists`);
    for (const one of typeof seconds === 'object' ? Object.values(seconds) : [seconds]) assert.ok(Number.isInteger(one) && one > 0, `${file}: whole seconds`);
  }
  // A file in parallel mode takes every lane a run has, so a plan shares its seconds between them (#4182).
  assert.equal(plannedSeconds(['role-check.spec.ts'], { 'role-check.spec.ts': 2000 }, 4), 500);
  assert.equal(plannedSeconds(['board.spec.ts'], { 'board.spec.ts': 2000 }, 4), 2000);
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
  const kept = JSON.parse(readFileSync('tests/browser-shard-times.json', 'utf8'));
  assert.deepEqual(shardTimes(), Object.fromEntries(Object.entries(kept).map(([file, seconds]) => [file, typeof seconds === 'object' ? Object.values(seconds).reduce((a, b) => a + b, 0) : seconds])));
  assert.deepEqual(shardTimes('tests/no-such-times.json'), {});
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'shard-times-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const broken = join(dir, 'times.json');
  writeFileSync(broken, '{"board.spec.ts": ');
  assert.deepEqual(shardTimes(broken), {});
});

test('a change under addons/plan-board runs the Add-on\'s browser specs, not the whole suite (#2402)', () => {
  const specs = ['addons.spec.ts', 'board.spec.ts', 'frame.spec.ts', 'framing.spec.ts', 'plan-board-board.spec.ts', 'plan-board-card-actions.spec.ts'];
  for (const path of ['addons/plan-board/public/styles/card.css', 'addons/plan-board/pages.mjs', 'addons/plan-board/messages/card.en.json'])
    assert.deepEqual(affectedSpecs([path], specs), ['addons.spec.ts', 'frame.spec.ts', 'framing.spec.ts', 'plan-board-board.spec.ts', 'plan-board-card-actions.spec.ts'], path);
});
