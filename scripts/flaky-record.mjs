import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// CI retries a failed browser test once (playwright.config.ts). A test that failed and then passed on that retry is
// recorded in an issue labelled flaky and needs-triage, on main and in the merge queue only (#1220): a pull request's
// own run records nothing, so a fault it introduced is not filed as the test's. Each shard's Playwright JSON report
// (the browser-times-<shard> artifact) says which tests Playwright marked flaky. Nothing is set aside by itself: triage
// fixes the test or sets it aside (docs/testing.md).
// Usage: node scripts/flaky-record.mjs <folder of browser-times-<shard>/times.json> <sha> <run url>
// Prints one line of JSON per flaky test: { title, body, comment }.
//        node scripts/flaky-record.mjs --stale <open issues json> <this run's records jsonl>
// Prints one line of JSON per issue to close: { number, title, comment }.

const ansi = /\u001b\[[0-9;]*m/g;
const firstLine = message => (message ?? '').replace(ansi, '').split('\n').map(line => line.trim()).find(Boolean) ?? 'no error message';

/** Each test Playwright marked flaky in any shard's report, once, with every shard it was flaky in. */
export function flakyTests(shards) {
  const byName = new Map();
  for (const { shard, report } of shards) {
    const walk = (suite, path) => {
      const here = suite.title && suite.title !== suite.file ? [...path, suite.title] : path;
      for (const spec of suite.specs ?? []) for (const run of spec.tests ?? []) {
        if (run.status !== 'flaky') continue;
        const name = [suite.file, ...here, spec.title].join(' › ');
        const failed = (run.results ?? []).find(item => item.status !== 'passed' && item.status !== 'skipped');
        const record = byName.get(name) ?? { name, where: `${suite.file}:${spec.line}`, shards: [] };
        record.shards.push({ shard, failure: firstLine(failed?.error?.message) });
        byName.set(name, record);
      }
      for (const child of suite.suites ?? []) walk(child, here);
    };
    for (const suite of report.suites ?? []) walk(suite, []);
  }
  return [...byName.values()];
}

/** The issue a flaky test is recorded in: its title and first text, and the comment each run that met it adds. */
export function issueOf(record, { sha, runUrl }) {
  const comment = [
    `Passed only on its retry at ${sha} ([run](${runUrl})):`,
    '',
    ...record.shards.map(({ shard, failure }) => `- shard ${shard}: \`${failure.replaceAll('`', "'")}\``),
  ].join('\n');
  const body = [
    `\`${record.where}\` failed and then passed on CI's one retry. Each run on main or in the merge queue where it did so adds a comment below.`,
    '',
    'Nothing is set aside by itself. Triage fixes the test at its cause, or sets it aside for 7 days by the rule in docs/testing.md ("Setting a test aside"). While it is in `needs-info` and no repeat arrives, this issue closes by itself after 7 days (#2398); a later failure opens a fresh issue.',
  ].join('\n');
  // GitHub refuses a title over 256 characters; a longer name is cut the same way on every run, so it still finds its issue.
  const title = `Flaky browser test: ${record.name}`;
  return { title: title.length > 256 ? `${title.slice(0, 255)}…` : title, body, comment };
}

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** An issue the sweep closes: in needs-info, held by no one, and with no update for 7 days (#2398). */
export function staleIssues(issues, now) {
  const held = new Set(['ready-for-agent', 'ready-for-human']);
  return issues.filter(issue =>
    issue.labels.includes('needs-info') &&
    !issue.labels.some(label => held.has(label) || label.startsWith('priority:')) &&
    now - Date.parse(issue.updated_at) >= WEEK);
}

/** What the sweep comments on an issue before closing it as completed (#2398). */
export const STALE_COMMENT = 'No repeat of this test in 7 days, so this issue closes by itself: an issue in `needs-info` holds '
  + 'nothing the 7-day rule can use. If it is flaky again, CI opens a fresh issue and the count starts clean (#2398).';

/** Every shard's report under the folder; a shard that wrote none, or an unreadable one, is left out. */
function readShards(folder) {
  const shards = [];
  for (const entry of readdirSync(folder).sort()) {
    const shard = entry.match(/^browser-times-(.+)$/)?.[1];
    const file = join(folder, entry, 'times.json');
    if (!shard || !existsSync(file)) continue;
    try { shards.push({ shard, report: JSON.parse(readFileSync(file, 'utf8')) }); } catch { /* an unreadable report is no report */ }
  }
  return shards.sort((a, b) => a.shard.localeCompare(b.shard, 'en', { numeric: true }));
}

/** The JSON values in a file gh wrote one per line; a file the run did not write holds none. */
const readJsonLines = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--stale') {
    // The open flaky issues this run read, minus the ones it just recorded: a repeat this run is not 7 days old.
    const [, , , openFile, recordedFile] = process.argv;
    const recorded = new Set(readJsonLines(recordedFile).map(record => record.title));
    const issues = readJsonLines(openFile).filter(issue => !recorded.has(issue.title));
    for (const issue of staleIssues(issues, Date.now())) console.log(JSON.stringify({ number: issue.number, title: issue.title, comment: STALE_COMMENT }));
  } else {
    const [folder, sha, runUrl] = process.argv.slice(2);
    const shards = existsSync(folder) ? readShards(folder) : [];
    for (const record of flakyTests(shards)) console.log(JSON.stringify(issueOf(record, { sha, runUrl })));
  }
}
