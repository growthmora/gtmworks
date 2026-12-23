import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

// #3633: the fast job's node step writes each failing test, with its file, line, the tests it sits in and its first
// error line, with the whole message on one line when it says more (#4182), so `Full suite after merge` names it (scripts/full-suite-tickets.mjs) instead of "named no failing test".
test('the reporter writes a line for each test that failed of its own, and none for a parent failed by its subtest, a test its failed suite cancelled, or a pass', () => {
  const dir = mkdtempSync(join(tmpdir(), 'node-test-failures-'));
  try {
    const file = join(dir, 'probe.test.mjs');
    writeFileSync(file, [
      "import { before, describe, test } from 'node:test';",
      "import assert from 'node:assert/strict';",
      "describe('outer', () => { test('inner fails', () => { assert.equal(1, 2); }); test('inner passes', () => {}); });",
      "test('top throws', () => { throw new Error('\\u001b[31mboom\\u001b[39m\\nsecond line'); });",
      "test('parent', async t => { await t.test('child fails', () => { assert.ok(false, 'nope'); }); });",
      "test('passes', () => {});",
      // A suite whose hook threw: its tests never ran, and only the suite, with the hook's error, is a failure (#3638's review).
      "describe('hooked', () => { before(() => { throw new Error('hook broke'); }); test('never one', () => {}); test('never two', () => {}); });",
    ].join('\n'));
    const out = join(dir, 'failures.jsonl');
    // A test run of its own, not a subtest of this one.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const run = spawnSync(process.execPath, ['--test', '--test-reporter=spec', '--test-reporter-destination=stdout',
      `--test-reporter=${resolve('scripts/node-test-failures.mjs')}`, `--test-reporter-destination=${out}`, file], { encoding: 'utf8', env });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    // The spec reporter still prints the run.
    assert.match(run.stdout, /inner fails/);
    const where = relative(process.cwd(), file);
    assert.deepEqual(readFileSync(out, 'utf8').trim().split('\n').map(line => JSON.parse(line)), [
      { file: where, line: 3, name: 'outer › inner fails', failure: 'Expected values to be strictly equal:', detail: 'Expected values to be strictly equal: 1 !== 2' },
      { file: where, line: 4, name: 'top throws', failure: 'boom', detail: 'boom second line' },
      { file: where, line: 5, name: 'parent › child fails', failure: 'nope' },
      { file: where, line: 7, name: 'hooked', failure: 'hook broke' },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
