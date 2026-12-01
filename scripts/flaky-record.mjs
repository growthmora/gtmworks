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
    'Nothing is set aside by itself. Triage fixes the test at its cause, or sets it aside for 7 days by the rule in docs/testing.md ("Setting a test aside").',
  ].join('\n');
  // GitHub refuses a title over 256 characters; a longer name is cut the same way on every run, so it still finds its issue.
  const title = `Flaky browser test: ${record.name}`;
  return { title: title.length > 256 ? `${title.slice(0, 255)}…` : title, body, comment };
}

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

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, sha, runUrl] = process.argv.slice(2);
  const shards = existsSync(folder) ? readShards(folder) : [];
  for (const record of flakyTests(shards)) console.log(JSON.stringify(issueOf(record, { sha, runUrl })));
}
