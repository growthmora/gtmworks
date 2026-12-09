import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Each flaky-test row lives in a file of its own, docs/testing/flaky/<issue>.md (#2095), named after the row's first
// issue: two pull requests that add different rows never edit one shared table, as tests/rows/ keeps test rows (#229).
// docs/testing.md keeps the table's header and points at `node scripts/testing-flaky.mjs --print`, which prints the
// files as one table, sorted by issue. The check `./ci.sh static` runs as a node test (tests/testing-flaky.test.mjs)
// and names every file that is not one row named after its first issue.

export const FLAKY = 'docs/testing/flaky';
export const FLAKY_HEADER = '| Issue | Test | Root cause | Outcome |';
export const FLAKY_RULE = '|---|---|---|---|';

const cells = line => line.split(/(?<!\\)\|/);

/** The row's four cells, or null when the line is not a row with non-empty Issue, Test, Root cause and Outcome cells. */
function rowCells(line) {
  const parts = cells(line);
  if (parts.length !== 6 || parts[0].trim() !== '' || parts[5].trim() !== '') return null;
  const middle = parts.slice(1, 5).map(cell => cell.trim());
  if (!/^#\d+/.test(middle[0])) return null;
  return middle.every(Boolean) ? middle : null;
}

const rowTitle = text => (text.length > 160 ? `${text.slice(0, 157)}...` : text);

/** Every file under docs/testing/flaky/, in issue order, each with its name, its path and the non-empty lines it holds. */
export function readFlakyRows(root = '.') {
  return readdirSync(join(root, FLAKY))
    .filter(name => name.endsWith('.md') && statSync(join(root, FLAKY, name)).isFile())
    .map(name => ({ file: `${FLAKY}/${name}`, name, lines: readFileSync(join(root, FLAKY, name), 'utf8').split('\n').filter(line => line.trim() !== '') }))
    .sort((a, b) => (Number.parseInt(a.name, 10) || 0) - (Number.parseInt(b.name, 10) || 0));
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
    const row = rowCells(line);
    if (!row) {
      problems.push(`${entry.file}: not a row with Issue, Test, Root cause and Outcome columns: ${rowTitle(line)}`);
      continue;
    }
    const first = Number(/^#(\d+)/.exec(row[0])[1]);
    if (entry.name !== `${first}.md`) problems.push(`${entry.file}: named for ${entry.name}, but its first issue is #${first}`);
  }
  return problems;
}

/** The files as one table, sorted by issue. */
export function renderFlaky(rows) {
  return [FLAKY_HEADER, FLAKY_RULE, ...rows.map(entry => entry.lines[0])].join('\n') + '\n';
}

function main(argv) {
  const root = process.cwd();
  if (argv.includes('--print')) {
    process.stdout.write(renderFlaky(readFlakyRows(root)));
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
