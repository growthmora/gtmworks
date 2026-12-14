import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BLOCKING_BASELINE, SEED_RESTORE, blockingBaseline, blockingCalls, blockingFaults, changedSpecs, treeBlocking } from '../scripts/blocking-calls.mjs';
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

test('a use the baseline lacks fails, a baseline line whose use is gone fails, and a changed spec still listed fails', () => {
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
});

test('a changed spec still in the baseline fails the guard, proved with a stand-in base', () => {
  const base = 'a'.repeat(40);
  // A pull request's base names its changed specs; the guard itself asks git, so the test stands in for git's answer.
  // The checkout of a pull request is its merge commit, whose first parent is the base it merged into.
  const asked = [];
  const changed = changedSpecs(base, args => {
    asked.push(args);
    if (args[0] === 'log') return 'Merge ' + 'b'.repeat(40) + ' into ' + 'c'.repeat(40) + '\n';
    assert.deepEqual(args, ['diff', '--no-ext-diff', '--no-renames', '--name-only', '--diff-filter=d', 'HEAD^1...HEAD', '--', 'tests/']);
    return 'tests/plan-board-board.spec.ts\ntests/helper.ts\n';
  });
  assert.deepEqual(asked.map(args => args[0]), ['log', 'diff']);
  assert.deepEqual(changed, ['tests/plan-board-board.spec.ts']);
  assert.deepEqual(changedSpecs(null, () => 'tests/a.spec.ts'), []);
  assert.deepEqual(changedSpecs('main', () => 'tests/a.spec.ts'), []);
  const listed = ['tests/plan-board-board.spec.ts'];
  const calls = new Map([['tests/plan-board-board.spec.ts', [{ name: 'execFileSync', line: 18, text: 'execFileSync(...)' }]]]);
  assert.deepEqual(blockingFaults({ calls, listed, changed }), [
    `tests/plan-board-board.spec.ts: this pull request changes it and it still starts a synchronous child process: convert its calls to laneRowsAsync and laneRunAsync and remove its line from ${BLOCKING_BASELINE} (#2659)`,
  ]);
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
  assert.deepEqual(blockingFaults({ calls, listed, changed: changedSpecs() }), []);
  // Helpers are read too, not only the spec files: a helper a spec imports still holds one today.
  assert.ok(calls.has('tests/spec-engine-records.ts'), 'a helper imported by specs is scanned');
  t.diagnostic(`synchronous child processes: ${calls.size} files, ${listed.length} in the baseline`);
});
