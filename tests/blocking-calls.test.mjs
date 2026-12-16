import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BLOCKING_BASELINE, SEED_RESTORE, blockingBaseline, blockingCalls, blockingFaults, pullState, reachableFiles, treeBlocking } from '../scripts/blocking-calls.mjs';
import { browserTestFiles } from '../scripts/fixed-waits.mjs';

// #2659: the fake Engine answers from the Playwright worker's own process, so a spec that starts a synchronous child
// process (`execFileSync`, `execSync`, `spawnSync`) leaves it silent for the call's length. The guard refuses one in a
// browser spec or a helper it imports; tests/blocking-calls.json holds today's, and only shrinks. The seed's restore
// (tests/seed-restore.ts) is the one named exception, and runs before a file's first test.

test('each of the three synchronous child processes is found, by name or alias, and a comment or a string never counts', () => {
  const found = blockingCalls(`
    import { execFileSync } from 'node:child_process';
    import { spawnSync as syncSpawn, execSync } from 'node:child_process';
    execFileSync('npx', ['--no-install', 'supabase', 'db', 'query', sql]);
    child_process.execFileSync('docker', ['exec', db, 'psql'], { input });
    syncSpawn('git', ['status']);
    execSync('git status');
    execFile('npx', ['--no-install', 'supabase', 'db', 'query'], callback);
    spawn('npx', ['--no-install', 'supabase', 'db', 'query']);
    // execFileSync('npx', ['commented out'])
    const text = 'execFileSync(npx)';
  `, 'tests/sample.spec.ts');
  assert.deepEqual(found.map(call => call.name), ['execFileSync', 'execFileSync', 'spawnSync', 'execSync']);
  assert.equal(found[0].line, 4);
});

test('a helper a spec imports is scanned, a .mjs under scripts/ included, from a stand-in tree', () => {
  const files = new Map([
    ['tests/sample.spec.ts', "import { query } from '../scripts/query-db.mjs';\nimport { signIn } from './sign-in';\n"],
    ['tests/sign-in.ts', 'export const signIn = () => 1;\n'],
    ['scripts/query-db.mjs', "import { execFileSync } from 'node:child_process';\nexport const query = sql => execFileSync('npx', ['supabase', 'db', 'query', sql], { encoding: 'utf8' });\n"],
  ]);
  const reached = reachableFiles(['tests/sample.spec.ts'], file => files.get(file), file => files.has(file));
  assert.deepEqual(reached.sort(), ['scripts/query-db.mjs', 'tests/sample.spec.ts', 'tests/sign-in.ts']);
  const calls = treeBlocking(reached, file => files.get(file));
  assert.deepEqual([...calls.keys()], ['scripts/query-db.mjs']);
  assert.equal(calls.get('scripts/query-db.mjs')[0].name, 'execFileSync');
});

test('a use the baseline lacks fails, a baseline line whose use is gone fails, an entry the base lacked fails, and a comparison that could not be made fails', () => {
  const calls = new Map([
    ['tests/new.spec.ts', [{ name: 'execFileSync', line: 12, text: "execFileSync('npx', [])" }]],
    ['tests/helper.ts', [{ name: 'spawnSync', line: 3, text: "spawnSync('git', ['status'])" }]],
  ]);
  const added = blockingFaults({ calls, listed: [], changed: [] });
  assert.equal(added.length, 2);
  assert.match(added[0], /tests\/new\.spec\.ts: execFileSync at line 12 starts a synchronous child process/);
  assert.match(added[0], /laneRowsAsync and laneRunAsync/);
  assert.match(added[1], /tests\/helper\.ts: spawnSync at line 3/);
  assert.deepEqual(blockingFaults({ calls: new Map(), listed: ['tests/old.spec.ts'], changed: [] }),
    [`tests/old.spec.ts: no synchronous child process is left, and tests/old.spec.ts is still in ${BLOCKING_BASELINE}: remove its line`]);
  assert.deepEqual(blockingFaults({ calls: new Map([['tests/new.spec.ts', calls.get('tests/new.spec.ts')]]), listed: ['tests/new.spec.ts'], changed: [] }), []);
  // An entry the base did not hold is a list that grew, even when the file does hold a call.
  assert.deepEqual(blockingFaults({ calls, listed: ['tests/new.spec.ts', 'tests/helper.ts'], changed: [], wasListed: ['tests/new.spec.ts'] }), [
    `tests/helper.ts: it is in ${BLOCKING_BASELINE} and was not in the base's, and the list only shrinks: convert its calls instead of adding its line`,
  ]);
  // A comparison that could not be made is never a pass.
  assert.deepEqual(blockingFaults({ calls: new Map(), listed: [], changed: [], error: 'the guard cannot compare this pull request with the base' }),
    ['the guard cannot compare this pull request with the base']);
});

test('a changed spec still in the baseline fails the guard, proved with a stand-in base', () => {
  const base = 'a'.repeat(40);
  // A pull request's base names its changed specs; the guard itself asks git, so the test stands in for git's answer.
  // The checkout of a pull request is its merge commit, whose first parent is the base it merged into.
  const asked = [];
  const state = pullState(base, args => {
    asked.push(args);
    if (args[0] === 'log') return 'Merge ' + 'b'.repeat(40) + ' into ' + 'c'.repeat(40) + '\n';
    if (args[0] === 'show') {
      assert.deepEqual(args, ['show', `HEAD^1:${BLOCKING_BASELINE}`]);
      return '["tests/plan-board-board.spec.ts"]';
    }
    assert.deepEqual(args, ['diff', '--no-ext-diff', '--no-renames', '--name-only', '--diff-filter=d', 'HEAD^1...HEAD', '--', 'tests/']);
    return 'tests/plan-board-board.spec.ts\ntests/helper.ts\n';
  });
  assert.deepEqual(asked.map(args => args[0]), ['log', 'diff', 'show']);
  assert.deepEqual(state, { changed: ['tests/plan-board-board.spec.ts'], wasListed: ['tests/plan-board-board.spec.ts'] });
  assert.deepEqual(pullState(null, () => 'tests/a.spec.ts'), { changed: [], wasListed: null });
  assert.deepEqual(pullState('main', () => 'tests/a.spec.ts'), { changed: [], wasListed: null });
  // CI's empty base on a push or a queue group checks the tree alone and asks git nothing.
  assert.deepEqual(pullState('', () => assert.fail('no git call')), { changed: [], wasListed: null });
  const listed = ['tests/plan-board-board.spec.ts'];
  const calls = new Map([['tests/plan-board-board.spec.ts', [{ name: 'execFileSync', line: 18, text: 'execFileSync(...)' }]]]);
  assert.deepEqual(blockingFaults({ calls, listed, ...state }), [
    `tests/plan-board-board.spec.ts: this pull request changes it and it still starts a synchronous child process: convert its calls to laneRowsAsync and laneRunAsync and remove its line from ${BLOCKING_BASELINE} (#2659)`,
  ]);
});

test('a local run with no base is compared with its merge base with origin/main, and an edited listed spec fails (#3537)', t => {
  const dir = mkdtempSync(join(tmpdir(), 'blocking-calls-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = args => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const write = (file, text) => writeFileSync(join(dir, file), text);
  const commit = message => { git(['add', '.']); git(['commit', '-q', '-m', message]); };
  const spec = 'tests/listed.spec.ts';
  const other = 'tests/other.spec.ts';
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 'guard@example.com']);
  git(['config', 'user.name', 'guard']);
  mkdirSync(join(dir, 'tests'));
  write(BLOCKING_BASELINE, JSON.stringify([spec]));
  write(spec, "import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['status']);\n");
  write(other, "test('other', () => {});\n");
  commit('base');
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(['checkout', '-q', '-b', 'feature']);
  write(spec, "import { execFileSync } from 'node:child_process';\n// edited, not converted\nexecFileSync('git', ['status']);\n");
  commit('edit a listed spec');
  // origin/main moves on and drops the spec from its list: the branch is still judged by the list at its merge base.
  git(['checkout', '-q', 'main']);
  write(BLOCKING_BASELINE, '[]');
  commit('main moves on');
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(['checkout', '-q', 'feature']);
  // An edit not yet committed counts too.
  write(other, "test('other, edited', () => {});\n");

  const state = pullState(undefined, git);
  assert.deepEqual(state, { changed: [spec, other], wasListed: [spec] });
  const calls = treeBlocking([spec, other], file => readFileSync(join(dir, file), 'utf8'));
  assert.deepEqual(blockingFaults({ calls, listed: [spec], ...state }), [
    `${spec}: this pull request changes it and it still starts a synchronous child process: convert its calls to laneRowsAsync and laneRunAsync and remove its line from ${BLOCKING_BASELINE} (#2659)`,
  ]);
  // The run's own default reads GTMWORKS_BASE_SHA: unset, it is this local comparison.
  const saved = process.env.GTMWORKS_BASE_SHA;
  delete process.env.GTMWORKS_BASE_SHA;
  t.after(() => { if (saved !== undefined) process.env.GTMWORKS_BASE_SHA = saved; });
  assert.deepEqual(pullState(undefined, git), state);
  // A checkout without origin/main has nothing to compare with, so the tree alone is checked.
  git(['update-ref', '-d', 'refs/remotes/origin/main']);
  assert.deepEqual(pullState(undefined, git), { changed: [], wasListed: null });
  // origin/main with no history in common is a comparison that could not be made: a fault, never a pass.
  git(['checkout', '-q', '--orphan', 'unrelated']);
  commit('unrelated');
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(['checkout', '-q', 'feature']);
  assert.match(pullState(undefined, git).error ?? '', /^the guard cannot compare this branch with origin\/main: /);
});

test('the seed restore is the one synchronous call a spec tree may reach, and only fresh-seed uses it', () => {
  assert.equal(treeBlocking().has(SEED_RESTORE), false);
  assert.deepEqual(blockingCalls(readFileSync(SEED_RESTORE, 'utf8'), SEED_RESTORE).map(call => call.name), ['execFileSync']);
  const importers = browserTestFiles().filter(file => file !== SEED_RESTORE && readFileSync(file, 'utf8').includes("from './seed-restore'"));
  assert.deepEqual(importers, ['tests/fresh-seed.ts']);
});

test('the browser specs and the helpers they import hold no synchronous child process past the baseline', t => {
  const calls = treeBlocking();
  const listed = blockingBaseline();
  assert.deepEqual(blockingFaults({ calls, listed, ...pullState() }), []);
  t.diagnostic(`synchronous child processes: ${calls.size} files, ${listed.length} in the baseline`);
});
