import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Unfinished, { FILE } from '../scripts/vitest-unfinished.mjs';

// #3690: run 50123035227's `components` step ran past its 20-minute limit with one of its 166 files never finished, and
// was stopped before Vitest wrote its JSON report, so the CI incident said the `fast` job "named no failing test". This
// reporter keeps, as the run goes, the components and tests still running, so a step stopped at its limit names them.
const testFile = (id, root = '/home/runner/work/gtmworks/gtmworks') => ({ moduleId: `${root}/${id}`, relativeModuleId: id, type: 'module' });
const suite = (name, parent) => ({ type: 'suite', name, parent });
const testCase = (id, name, parent, line) => ({ id, name, parent, module: root(parent), location: line ? { line, column: 3 } : undefined });
const root = node => (node.type === 'module' ? node : root(node.parent));

test('the file lists the files started and not ended, each with the last of its tests reported started', () => {
  const ledger = mkdtempSync(join(tmpdir(), 'unfinished-'));
  try {
    const reporter = new Unfinished({ ledger });
    const read = () => JSON.parse(readFileSync(join(ledger, FILE), 'utf8'));
    const table = testFile('tests/components/team-table-names.test.tsx'), other = testFile('tests/components/member-note.test.tsx');
    // Written before any file runs, so a step stopped while Vitest starts still leaves a list (an empty one).
    reporter.onInit();
    assert.deepEqual(read(), []);
    // A file queued and importing: no test of it reported yet.
    reporter.onTestModuleQueued(table);
    reporter.onTestModuleQueued(other);
    assert.deepEqual(read(), [{ file: 'tests/components/team-table-names.test.tsx' }, { file: 'tests/components/member-note.test.tsx' }]);
    // The last test reported started is kept beside its file, with the suites it sits in and its line, also once it
    // ended: a test that blocks the page after it is never reported started (the browser sends its events in batches).
    const first = testCase('t1', 'a table that fits draws no edge and does not scroll', suite('the table', table), 140);
    reporter.onTestCaseReady(first);
    const last = { names: ['the table', 'a table that fits draws no edge and does not scroll'], line: 140 };
    assert.deepEqual(read(), [{ file: 'tests/components/team-table-names.test.tsx', last }, { file: 'tests/components/member-note.test.tsx' }]);
    // A file that ended leaves the list.
    reporter.onTestModuleEnd(other);
    assert.deepEqual(read(), [{ file: 'tests/components/team-table-names.test.tsx', last }]);
    reporter.onTestModuleEnd(table);
    assert.deepEqual(read(), []);
  } finally { rmSync(ledger, { recursive: true, force: true }); }
});

test('with no $LEDGER the reporter writes nothing, so a run by hand leaves no file behind', () => {
  const cwd = process.cwd(), saved = process.env.LEDGER, dir = mkdtempSync(join(tmpdir(), 'unfinished-none-'));
  delete process.env.LEDGER;
  try {
    process.chdir(dir);
    const reporter = new Unfinished();
    reporter.onInit();
    reporter.onTestModuleQueued(testFile('tests/components/a.test.tsx'));
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    process.chdir(cwd);
    if (saved !== undefined) process.env.LEDGER = saved;
    rmSync(dir, { recursive: true, force: true });
  }
});
