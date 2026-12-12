import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { charter, failingTests } from './full-suite-tickets.mjs';
import { recordingIssue } from './flaky-record.mjs';

// The nightly run of the disorderly fake Engine (#2756, spec #2749; .github/workflows/disorder.yml): the Conversation and
// Settings › Apps specs, each seed a run of its own with `FAKE_ENGINE_DISORDER` set to it (tests/fake-hermes-disorder.mjs),
// so a race in the page fails with a seed that replays it. Each failing test opens one issue, or comments on the open one
// with the same title, naming the spec, the seed and the command that replays it. A fake Engine is started per spec file
// (tests/lane-hermes.ts) and draws its delays from the seed and what came before it in that file, so the command runs the
// whole file.
// Usage: node scripts/disorder.mjs files            prints each spec file the run takes, one per line
//        node scripts/disorder.mjs seeds <day>      prints the night's seeds, one per line (`<day>-1` … `<day>-5`)
//        node scripts/disorder.mjs tickets <folder of disorder-<seed>/report.json> <sha> <run url>
//                                                   prints one line of JSON per issue: { title, body, comment }
//        node scripts/disorder.mjs --issue <open issues jsonl> <title>
//                                                   prints the number of the open issue that holds the title, or nothing

/** How many seeds a night runs: each is one run of every spec the list takes. */
export const SEEDS = 5;

// What the run takes: every Conversation spec and every Settings › Apps spec. A Conversation spec named otherwise is named
// here. The ones that measure a budget with the machine to themselves (chat-steps, message-drawn: playwright.config.ts's
// `alone`) are left out: a delay of the Engine's would only fail their budget. The team chat is not a Conversation (GLOSSARY.md).
const TAKEN = [/^conversations?(-[a-z0-9-]+)?\.spec\.ts$/, /^settings-apps(-[a-z0-9-]+)?\.spec\.ts$/, /^(message-sending|chat-motion|empty-chat-picker)\.spec\.ts$/];

/** The spec files of the run, from the names of the files under tests/. */
export function disorderSpecs(names) {
  return names.filter(name => TAKEN.some(pattern => pattern.test(name))).sort().map(name => `tests/${name}`);
}

/** The night's seeds: the day and a number, so each night tries new orders and each failure names the one it ran. */
export function nightSeeds(day) {
  if (!/^\d{8}$/.test(day)) throw new Error(`a day is YYYYMMDD, not ${JSON.stringify(day)}`);
  return Array.from({ length: SEEDS }, (_, n) => `${day}-${n + 1}`);
}

/** The command that replays a failure: the whole spec file, as its fake Engine drew from the file's start. */
export const replay = (seed, file) => `FAKE_ENGINE_DISORDER=${seed} npx playwright test ${file} --retries=0`;

/** A ticket's title: GitHub refuses one over 256 characters, so a longer one is cut the same way on every run. */
export function disorderTitle(name) {
  const title = `Disorderly Engine fails: ${name}`;
  return title.length > 256 ? `${title.slice(0, 255)}…` : title;
}

const quote = text => `\`${text.replaceAll('`', "'")}\``;

/** The issues a night's failures open or comment on: one per failing test, each run of it under a seed a line. */
export function disorderTickets({ runs, sha, runUrl }) {
  const byTest = new Map();
  for (const test of failingTests(runs.map(({ seed, report }) => ({ shard: seed, report })))) {
    const file = test.where.replace(/:\d+$/, '');
    const line = `- seed \`${test.shard}\`: ${quote(test.failure)}. Replay: \`${replay(test.shard, file)}\``;
    const held = byTest.get(test.name) ?? { where: test.where, lines: [] };
    held.lines.push(line);
    byTest.set(test.name, held);
  }
  return [...byTest].map(([name, { where, lines }]) => ({
    title: disorderTitle(name),
    body: [
      `The browser test \`${where}\` failed under the disorderly fake Engine on \`main\` at ${sha} ([run](${runUrl})). The nightly run (\`.github/workflows/disorder.yml\`, #2756) delays the fake Engine's answers and its chat socket's frames from a seed and swaps the frames of different reads, as a real Engine can; one Turn's frames keep their order. A failure here is a race in the page that a person can meet on a slow network, and the seed replays it locally.`,
      '',
      ...lines,
      '',
      'Each later night where it fails again adds a comment below.',
      '',
      '## Acceptance',
      '',
      '- [ ] The command above passes: the race is fixed at its cause in the page or the server, never by changing the mode or weakening the test.',
      '- [ ] A test proves the fix, a store test where the race is the Conversation store\'s order (ADR 0055).',
      '',
      charter,
    ].join('\n'),
    comment: [`Failed again at ${sha} ([run](${runUrl})):`, '', ...lines].join('\n'),
  }));
}

/** Each seed's Playwright report under the folder (`disorder-<seed>/report.json`); a seed that wrote none is left out. */
function readRuns(folder) {
  const runs = [];
  for (const entry of existsSync(folder) ? readdirSync(folder).sort() : []) {
    const seed = entry.match(/^disorder-(.+)$/)?.[1];
    const file = join(folder, entry, 'report.json');
    if (!seed || !existsSync(file)) continue;
    try { runs.push({ seed, report: JSON.parse(readFileSync(file, 'utf8')) }); } catch { /* an unreadable report is no report */ }
  }
  return runs;
}

const readJsonLines = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'files') {
    const names = execFileSync('git', ['ls-files', '-z', '--', 'tests/*.spec.ts'], { encoding: 'utf8' }).split('\0').filter(Boolean).map(file => file.slice('tests/'.length));
    for (const file of disorderSpecs(names)) console.log(file);
  } else if (command === 'seeds') {
    for (const seed of nightSeeds(rest[0] ?? '')) console.log(seed);
  } else if (command === 'tickets') {
    const [folder, sha, runUrl] = rest;
    for (const item of disorderTickets({ runs: readRuns(folder), sha, runUrl })) console.log(JSON.stringify(item));
  } else if (command === '--issue') {
    const [openFile, title] = rest;
    const number = recordingIssue(title, readJsonLines(openFile));
    if (number !== undefined) console.log(number);
  } else {
    console.error('usage: node scripts/disorder.mjs files | seeds <YYYYMMDD> | tickets <folder> <sha> <run url> | --issue <open issues jsonl> <title>');
    process.exit(2);
  }
}
