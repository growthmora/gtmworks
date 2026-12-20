import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fastTests } from './full-suite-tickets.mjs';

// The clock-ahead run (#3773, .github/workflows/clock-ahead.yml): the node and component tests with the system clock set
// DAYS ahead of the real one. A test that holds a calendar date fixed in the code's future (a card due on a day written
// in the test) fails here DAYS before that day, in a scheduled run, never on the day on every pull request's `fast`
// check, as `tests/plan-board-addon.test.mjs`'s card due 2026-12-20 did on 2026-12-19 (#3743). A red run on `main` is
// one finding of `area:tests`, filed through `node scripts/finding.mjs file` with the brief this script writes: its title
// is the same every night, so a red night that is already listed is a comment on its line, not a second line.
//
// Usage: node scripts/clock-ahead.mjs brief <folder> <sha> <run url>
//          prints the finding's brief from the folder's node-failures.jsonl (scripts/node-test-failures.mjs) and
//          components.json (Vitest's JSON report, scripts/ci-fast.mjs)
//        node scripts/clock-ahead.mjs title | area
//          prints the finding's title, the same every night, or its area

/** How far ahead of the real clock the run sets the system clock. */
export const DAYS = 3;

export const AREA = 'area:tests';

export const TITLE = `The clock-ahead run is red: a test fails with the clock ${DAYS} days ahead, so a date it holds will pass`;

const quote = text => `\`${String(text).replaceAll('`', "'")}\``;

/** The finding's brief: each failing test with where it is and its first error line, in the form finding.mjs takes. */
export function clockAheadBrief({ components, node, sha, runUrl }) {
  const tests = fastTests({ components, node });
  const lines = tests.length
    ? tests.map(test => `- ${quote(test.where)} (${test.step}): ${quote(test.name)}: ${quote(test.failure)}`)
    : ['- No failing test was named: the run\'s log names the step that went red.'];
  return [
    '## What is wrong',
    '',
    `The node or component tests failed on \`main\` at ${sha} with the system clock set ${DAYS} days ahead of the real one ([run](${runUrl}), \`.github/workflows/clock-ahead.yml\`, #3773). A test that writes a calendar day into a fixture (a card's due date, a day an event is set for) passes today and turns red on every pull request's \`fast\` check once the calendar reaches that day; this run meets that day ${DAYS} days early. The failing tests:`,
    '',
    ...lines,
    '',
    '## The fix',
    '',
    'In each test named above, derive the fixture\'s date from `Date.now()` (for example a year from now) instead of writing a calendar day, or hold the clock the test reads with its own fixed instant. Never by changing the run or weakening the test.',
    '',
    '## Proved by',
    '',
    `The test passes as it is and with the clock ${DAYS} days ahead (\`faketime -f '+${DAYS}d' node --test <the test file>\` reproduces one locally), and the next clock-ahead run is green.`,
    '',
    '## Home',
    '',
    'A removal: a test\'s fixed calendar date in gtmworks\'s own tests; Hermes is not involved.',
  ].join('\n');
}

/** The folder's reports; one the run did not write, or an unreadable one, is none. */
export function readReports(folder) {
  const parse = text => { try { return JSON.parse(text); } catch { return undefined; } };
  const read = file => (existsSync(join(folder, file)) ? readFileSync(join(folder, file), 'utf8') : undefined);
  return {
    components: parse(read('components.json')),
    // A line that does not read (one cut short) is left out, never the lines beside it.
    node: (read('node-failures.jsonl') ?? '').split('\n').filter(Boolean).map(parse).filter(Boolean),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, folder, sha, runUrl] = process.argv.slice(2);
  if (command === 'brief' && folder && sha && runUrl) {
    console.log(clockAheadBrief({ ...readReports(folder), sha, runUrl }));
  } else if (command === 'title') {
    console.log(TITLE);
  } else if (command === 'area') {
    console.log(AREA);
  } else {
    console.error('usage: node scripts/clock-ahead.mjs brief <folder> <sha> <run url> | title | area');
    process.exit(2);
  }
}
