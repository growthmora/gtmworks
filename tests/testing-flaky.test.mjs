import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FLAKY, flakyProblems, readFlakyRows } from '../scripts/testing-flaky.mjs';

// #2095: each flaky-test row lives in a file of its own, docs/testing/flaky/<issue>.md, named after the row's first
// issue, so two pull requests that add different rows never edit one shared table (as tests/rows/ keeps test rows,
// #229). docs/testing.md keeps the table's header and points at `node scripts/testing-flaky.mjs --print`, which prints
// the files as one table. This file fails when a file is not one row named after its first issue, the doc carries a
// row, or two branches that each add a row conflict.
const row = (issue, name = 'a flaky test', why = 'a cause', outcome = 'fixed') => `| #${issue} | \`a.spec.ts\` ${name} | ${why} | ${outcome} |`;

test('every flaky-test row is one file named after its first issue, and the doc keeps the header and names the folder', () => {
  const rows = readFlakyRows();
  assert.ok(rows.length > 60, `the folder holds the rows docs/testing.md held (${rows.length})`);
  assert.deepEqual(flakyProblems(rows), []);
  const doc = readFileSync('docs/testing.md', 'utf8');
  assert.match(doc, /^\| Issue \| Test \| Root cause \| Outcome \|$/m, 'docs/testing.md keeps the flaky table header');
  assert.match(doc, /docs\/testing\/flaky\/<issue>\.md/, 'docs/testing.md names the folder the rows live in');
  assert.match(doc, /node scripts\/testing-flaky\.mjs --print/, 'docs/testing.md points at the command that prints the rows');
  const start = doc.indexOf('## Flaky tests (#83)');
  assert.ok(start >= 0, 'docs/testing.md keeps the flaky tests section');
  assert.doesNotMatch(doc.slice(start, doc.indexOf('\n## ', start + 1)), /^\| #\d/m, 'docs/testing.md carries none of the rows itself');
});

test('a file that is not one row named after its first issue is named', () => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'flaky-rows-'));
  try {
    mkdirSync(join(dir, FLAKY), { recursive: true });
    writeFileSync(join(dir, FLAKY, '7.md'), `${row('7, 8')}\n`);
    assert.deepEqual(flakyProblems(readFlakyRows(dir)), []);
    writeFileSync(join(dir, FLAKY, '7.md'), `${row('7, 8', 'a test \\| with a pipe')}\n`);
    assert.deepEqual(flakyProblems(readFlakyRows(dir)), [], 'a column may hold an escaped pipe');
    writeFileSync(join(dir, FLAKY, '7.md'), `${row('7')}\n${row('8')}\n`);
    assert.deepEqual(flakyProblems(readFlakyRows(dir)), [`${FLAKY}/7.md: holds 2 lines, a file is one row`]);
    writeFileSync(join(dir, FLAKY, '7.md'), 'not a row\n');
    assert.deepEqual(flakyProblems(readFlakyRows(dir)), [`${FLAKY}/7.md: not a row with Issue, Test, Root cause and Outcome columns: not a row`]);
    writeFileSync(join(dir, FLAKY, '7.md'), `${row('8')}\n`);
    assert.deepEqual(flakyProblems(readFlakyRows(dir)), [`${FLAKY}/7.md: named for 7.md, but its first issue is #8`]);
    writeFileSync(join(dir, FLAKY, 'readme.md'), `${row('9')}\n`);
    rmSync(join(dir, FLAKY, '7.md'));
    assert.deepEqual(flakyProblems(readFlakyRows(dir)), [`${FLAKY}/readme.md: not named <issue>.md`]);
    writeFileSync(join(dir, FLAKY, '900001.txt'), `${row('900001')}\n`);
    assert.deepEqual(flakyProblems(readFlakyRows(dir)), [
      `${FLAKY}/readme.md: not named <issue>.md`,
      `${FLAKY}/900001.txt: not named <issue>.md`,
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('two branches that each add a flaky-test row merge without a conflict, and the printed table holds both', t => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'flaky-merge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['clone', '--quiet', '--shared', resolve('.'), dir], { encoding: 'utf8' });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=flaky rows', '-c', 'user.email=tests@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
  const base = git('rev-parse', 'HEAD').trim();
  const files = ['990001.md', '990002.md'];
  const add = (branch, file) => {
    git('checkout', '--quiet', '-b', branch);
    writeFileSync(join(dir, FLAKY, file), `${row(file.replace('.md', ''))}\n`);
    git('add', '--all');
    git('commit', '--quiet', '-m', `docs: add flaky-test row ${file}`);
  };
  add('first', files[0]);
  git('checkout', '--quiet', base);
  add('second', files[1]);
  git('checkout', '--quiet', 'first');
  const merge = spawnSync('git', ['-c', 'user.name=flaky rows', '-c', 'user.email=tests@example.test', '-c', 'commit.gpgsign=false', 'merge', '--no-edit', 'second'], { cwd: dir, encoding: 'utf8' });
  assert.equal(merge.status, 0, `the branches conflicted:\n${merge.stdout}${merge.stderr}`);
  assert.equal(git('rev-list', '--parents', '-1', 'HEAD').trim().split(' ').length, 3, 'the merge has two parents, so it did not fast-forward');
  assert.equal(git('status', '--porcelain').trim(), '', 'the merge left no conflict behind');
  for (const file of files) assert.match(readFileSync(join(dir, FLAKY, file), 'utf8'), /^\| #99000\d \|/, `the merge keeps ${file}`);
  const printed = execFileSync(process.execPath, ['scripts/testing-flaky.mjs', '--print'], { cwd: dir, encoding: 'utf8' });
  assert.doesNotMatch(printed, /^(<{7}|={7}|>{7})/m, 'the printed table has conflict markers');
  const printedRows = printed.split('\n').filter(line => /^\| #99000\d \|/.test(line));
  assert.deepEqual(printedRows.map(line => /^\| #(\d+)/.exec(line)[1]), ['990001', '990002'], 'both added rows are in the printed table, sorted by issue');
  const check = spawnSync(process.execPath, ['scripts/testing-flaky.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(check.status, 0, `the merged rows are not valid:\n${check.stdout}${check.stderr}`);
});
