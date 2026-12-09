import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Each flaky-test row lives in a file of its own, docs/testing/flaky/<issue>.md (#2095), named after the row's first
// issue: two pull requests that add different rows never edit one shared table, as tests/rows/ keeps test rows (#229).
// docs/testing.md keeps the table's header and points at `node scripts/testing-flaky.mjs --print`, which prints the
// files as one table, sorted by issue. The check `./ci.sh static` runs as a node test (tests/testing-flaky.test.mjs)
// and names every file that is not one row named after its first issue. `--from <rev>` compares the rows against the
// table docs/testing.md held before they left it, from `git show <rev>:docs/testing.md`, for the migration.

export const DOC = 'docs/testing.md';
export const FLAKY = 'docs/testing/flaky';
export const FLAKY_HEADER = '| Issue | Test | Root cause | Outcome |';
export const FLAKY_RULE = '|---|---|---|---|';

const ISSUE_ROW = /^\| (#\d+[^|]*) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/;

const title = text => (text.length > 160 ? `${text.slice(0, 157)}...` : text);

/** The issue a row's first cell names, as a number, or 0 when the line is not a row. */
export function firstIssue(line) {
  const match = ISSUE_ROW.exec(line);
  return match ? Number(/^#(\d+)/.exec(match[1])[1]) : 0;
}

/** Every file under docs/testing/flaky/, in issue order, each with its name and the non-empty lines it holds. */
export function readFlakyRows(root = '.') {
  return readdirSync(join(root, FLAKY))
    .filter(name => name.endsWith('.md') && statSync(join(root, FLAKY, name)).isFile())
    .map(name => ({ file: `${FLAKY}/${name}`, name, lines: readFileSync(join(root, FLAKY, name), 'utf8').split('\n').filter(line => line.trim() !== '') }))
    .sort((a, b) => firstIssue(a.lines[0] ?? '') - firstIssue(b.lines[0] ?? ''));
}

/** Names every file that is not exactly one flaky-test row named after its own first issue. */
export function flakyProblems(rows) {
  const problems = [];
  for (const entry of rows) {
    if (!/^\d+\.md$/.test(entry.name)) {
      problems.push(`${entry.file}: not named <issue>.md`);
      continue;
    }
    if (entry.lines.length !== 1) {
      problems.push(`${entry.file}: holds ${entry.lines.length} lines, a file is one row`);
      continue;
    }
    const [line] = entry.lines;
    if (!ISSUE_ROW.test(line)) {
      problems.push(`${entry.file}: not a row with Issue, Test, Root cause and Outcome columns: ${title(line)}`);
      continue;
    }
    const first = firstIssue(line);
    if (entry.name !== `${first}.md`) problems.push(`${entry.file}: named for ${entry.name}, but its first issue is #${first}`);
  }
  return problems;
}

/** The files as one table, sorted by issue. */
export function renderFlaky(rows) {
  return [FLAKY_HEADER, FLAKY_RULE, ...rows.map(entry => entry.lines[0])].join('\n') + '\n';
}

/** The flaky-test rows that `rev`'s docs/testing.md held. */
function sectionRows(doc) {
  const lines = doc.split('\n');
  const start = lines.indexOf('## Flaky tests (#83)');
  if (start < 0) return [];
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return lines.slice(start, end < 0 ? undefined : end).filter(line => /^\| #\d/.test(line));
}

function main(argv) {
  const root = process.cwd();
  if (argv.includes('--print')) {
    process.stdout.write(renderFlaky(readFlakyRows(root)));
    return;
  }
  if (argv.includes('--from')) {
    const from = argv[argv.indexOf('--from') + 1];
    if (!from) {
      console.error('usage: node scripts/testing-flaky.mjs [--print | --from <rev>]');
      process.exitCode = 2;
      return;
    }
    const old = sectionRows(execFileSync('git', ['show', `${from}:${DOC}`], { encoding: 'utf8' }));
    const now = readFlakyRows(root).map(entry => entry.lines[0]);
    const before = new Set(old), after = new Set(now);
    const missing = old.filter(line => !after.has(line));
    const extra = now.filter(line => !before.has(line));
    for (const line of missing) console.error(`missing from ${FLAKY}/: ${title(line)}`);
    for (const line of extra) console.error(`only in ${FLAKY}/: ${title(line)}`);
    console.log(`${from}: ${old.length} rows; ${FLAKY}/: ${now.length} files`);
    if (missing.length + extra.length) {
      process.exitCode = 1;
      return;
    }
    console.log('no difference');
    return;
  }
  const found = flakyProblems(readFlakyRows(root));
  if (found.length) {
    for (const problem of found) console.error(problem);
    process.exitCode = 1;
    return;
  }
  console.log(`${FLAKY}/: every file is one row named after its first issue`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
