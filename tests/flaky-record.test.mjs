import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { flakyTests, issueOf, staleIssues, STALE_COMMENT } from '../scripts/flaky-record.mjs';

// A browser test that failed and then passed on CI's one retry is recorded in an issue labelled flaky and needs-triage,
// on main and in the merge queue only (#1220). This turns the shards' Playwright JSON reports into what is written.
const result = (status, message) => ({ status, ...(message ? { error: { message } } : {}) });
const spec = (title, status, results, line = 4) => ({ title, line, ok: status !== 'unexpected', tests: [{ status, results }] });
const passed = spec('home opens', 'expected', [result('passed')], 8);
const flaky = spec('a card is archived', 'flaky', [result('failed', '\u001b[31mError: expect(locator).toBeVisible() failed\u001b[39m\n\nLocator: getByRole(\'alert\')'), result('passed')], 12);
const broken = spec('a card is moved', 'unexpected', [result('failed', 'Error: timed out'), result('failed', 'Error: timed out')], 20);
const report = (...specs) => ({ suites: [{ title: 'board.spec.ts', file: 'board.spec.ts', specs: [], suites: [
  { title: 'archive', file: 'board.spec.ts', specs, suites: [] },
] }] });

test('a run with no test passed on its retry records nothing, and a test that failed outright is not recorded here', () => {
  assert.deepEqual(flakyTests([{ shard: '1', report: report(passed) }]), []);
  assert.deepEqual(flakyTests([{ shard: '2', report: report(passed, broken) }]), []);
  assert.deepEqual(flakyTests([]), []);
});

test('a test that passed on its retry is named by its file and title, with its shard and its failure\'s first line', () => {
  assert.deepEqual(flakyTests([{ shard: '3', report: report(passed, flaky, broken) }]), [{
    name: 'board.spec.ts › archive › a card is archived',
    where: 'board.spec.ts:12',
    shards: [{ shard: '3', failure: 'Error: expect(locator).toBeVisible() failed' }],
  }]);
});

test('the same test in two shards is one record naming both', () => {
  const records = flakyTests([{ shard: '4', report: report(flaky) }, { shard: '1', report: report(passed) }, { shard: '7', report: report(flaky) }]);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].shards.map(item => item.shard), ['4', '7']);
});

test('the issue is titled with the test\'s file and name; its comment holds the run, each shard and the failure', () => {
  const [record] = flakyTests([{ shard: '3', report: report(flaky) }]);
  const issue = issueOf(record, { runUrl: 'https://github.com/o/r/actions/runs/9', sha: 'abc1234' });
  assert.equal(issue.title, 'Flaky browser test: board.spec.ts › archive › a card is archived');
  assert.match(issue.comment, /actions\/runs\/9\b/);
  assert.match(issue.comment, /abc1234/);
  assert.match(issue.comment, /shard 3/);
  assert.match(issue.comment, /Error: expect\(locator\)\.toBeVisible\(\) failed/);
  assert.match(issue.body, /board\.spec\.ts:12/);
  assert.match(issue.body, /Triage fixes the test/);
  assert.match(issue.body, /closes by itself after 7 days/);
});

test('only an issue in needs-info, held by no label, with no update for 7 days is closed', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const open = (number, labels, days) => ({ number, labels, updated_at: new Date(now - days * 24 * 60 * 60 * 1000).toISOString() });
  assert.deepEqual(staleIssues([
    open(1, ['flaky', 'needs-info'], 8),
    open(2, ['flaky', 'needs-info'], 7),
    open(3, ['flaky', 'needs-info', 'ready-for-agent'], 30),
    open(4, ['flaky', 'needs-info', 'ready-for-human'], 30),
    open(5, ['flaky', 'needs-info', 'priority:p1'], 30),
    open(6, ['flaky', 'needs-info'], 6),
    open(7, ['flaky'], 30),
    open(8, ['flaky', 'needs-triage'], 30),
  ], now).map(issue => issue.number), [1, 2]);
});

test('a name too long for a GitHub title is cut the same way every time', () => {
  const long = spec('x'.repeat(300), 'flaky', [result('failed', 'Error: boom'), result('passed')]);
  const [record] = flakyTests([{ shard: '1', report: report(long) }]);
  const title = issueOf(record, { sha: 'a', runUrl: 'u' }).title;
  assert.equal(title.length, 256);
  assert.ok(title.startsWith('Flaky browser test: board.spec.ts › archive › xxx') && title.endsWith('…'));
});

test('the command line reads every shard\'s report folder and prints one line of JSON per issue', t => {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-flaky-record-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [shard, contents] of [['2', JSON.stringify(report(flaky))], ['5', JSON.stringify(report(passed))], ['6', 'not json']]) {
    mkdirSync(join(folder, `browser-times-${shard}`));
    writeFileSync(join(folder, `browser-times-${shard}`, 'times.json'), contents);
  }
  mkdirSync(join(folder, 'browser-times-8')); // a shard killed before its report
  const out = execFileSync(process.execPath, [resolve('scripts/flaky-record.mjs'), folder, 'abc1234', 'https://github.com/o/r/actions/runs/9'], { encoding: 'utf8' });
  const lines = out.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].title, 'Flaky browser test: board.spec.ts › archive › a card is archived');
  assert.match(lines[0].comment, /shard 2/);
});

test('the stale command line closes the issues no update held, and leaves out what this run recorded', t => {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-flaky-stale-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const openFile = join(folder, 'open.json');
  const recordsFile = join(folder, 'flaky.jsonl');
  const open = (number, days, labels = ['flaky', 'needs-info']) => JSON.stringify({ number, title: `Flaky browser test: ${number}`, labels, updated_at: new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString() });
  writeFileSync(openFile, [open(1, 8), open(2, 8), open(3, 1), open(4, 8, ['flaky', 'needs-info', 'ready-for-agent'])].join('\n') + '\n');
  writeFileSync(recordsFile, `${JSON.stringify({ title: 'Flaky browser test: 2' })}\n`);
  const out = execFileSync(process.execPath, [resolve('scripts/flaky-record.mjs'), '--stale', openFile, recordsFile], { encoding: 'utf8' });
  const lines = out.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(lines.map(line => line.number), [1], 'only #1 stopped repeating and was not recorded this run');
  assert.equal(lines[0].comment, STALE_COMMENT);
  assert.match(lines[0].comment, /fresh issue/);
});
