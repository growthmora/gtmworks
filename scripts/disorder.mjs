import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { failingTests } from './full-suite-tickets.mjs';
import { fileFindings, realGh, repositoryName } from './finding.mjs';

// The nightly run of the disorderly fake Engine (#2756, spec #2749; .github/workflows/disorder.yml): the Conversation and
// Settings › Apps specs, each seed a run of its own with `FAKE_ENGINE_DISORDER` set to it (tests/fake-hermes-disorder.mjs),
// so a race in the page fails with a seed that replays it. The Plan board's specs of a card's writes and reads run under
// the same seed in `PLAN_BOARD_DISORDER`, the Add-on's own disorder (addons/plan-board/disorder.mjs, #3082). Each failing
// test is a finding of the `area:tests` area, a bug, filed complete (what is wrong, naming the spec, the seed and the
// command that replays it; the fix; the proof; its Home) as a line of the area's `ready-for-agent` findings ticket
// (scripts/finding.mjs, #2903, #3130): a new line there, or a comment when the test is listed already. A fake Engine is started per spec file
// (tests/lane-hermes.ts) and draws its delays from the seed and what came before it in that file, so the command runs the
// whole file.
// Usage: node scripts/disorder.mjs files [seed]     prints each spec file the seed's run takes, one per line
//        node scripts/disorder.mjs left-out         prints the titles the run leaves out, as one pattern
//        node scripts/disorder.mjs seeds <day>      prints the night's seeds, one per line (`<day>-1` … `<day>-5`)
//        node scripts/disorder.mjs file <folder of disorder-<seed>/report.json> <sha> <run url>
//                                                   files each failing test with `gh api` (GH_TOKEN, GITHUB_REPOSITORY);
//                                                   exits 1 when one could not be filed, after filing the rest

/** How many seeds a night runs: each is one run of every spec the list takes. */
export const SEEDS = 5;

// What every seed takes: every Conversation spec and every Settings › Apps spec. A Conversation spec named otherwise is named
// here. The ones that measure a budget with the machine to themselves (chat-steps, message-drawn: playwright.config.ts's
// `alone`) are left out: a delay of the Engine's would only fail their budget. The team chat is not a Conversation (GLOSSARY.md).
// The Plan board's specs whose writes redraw a card, a list or the Dashboard while the board is read again (#3082).
// Since #4455 the pages' own reads are disordered too (tests/page-disorder.ts), whatever screen they are of, so the screens that read
// their state more than once are taken with them: the Team chat, the Kanban board, the lists and projects, Numbers, the
// Settings sections that read parts and rows, and an Agent's own reads. The rest of the specs are shared among the night's seeds (`disorderSpecs`).
const TAKEN = [/^conversations?(-[a-z0-9-]+)?\.spec\.ts$/, /^settings-apps(-[a-z0-9-]+)?\.spec\.ts$/, /^(message-sending|chat-motion|empty-chat-picker)\.spec\.ts$/,
  /^plan-board-(card-actions|checklists|live|phones|timeline-dashboard)\.spec\.ts$/,
  /^(team-chat(-[a-z]+)?|board|kanban-(?!look)[a-z-]+|all-conversations|projects|numbers(-board)?|inbox)\.spec\.ts$/,
  /^settings-(engine-wait|models-once|models-parts|providers-reads|routines|voice|addons)\.spec\.ts$/,
  /^agent-(details(-[a-z-]+)?|groups|memory|quick-commands|screen|tools-overview|webhooks)\.spec\.ts$/];

// The tests of those files the run leaves out, each by the opening of its title: one makes several hundred calls to the Engine,
// one after another, so the seed's delays add up past the test's own minute whatever order the answers come in (41 s here and
// over 60 s in CI under seed 20261225-2, 5.5 s with none). The rest of its file is taken.
export const LEFT_OUT = [{ file: 'kanban-bulk.spec.ts', title: 'more Tasks than one call takes are moved and archived to the last' }];

// The specs no seed takes, each kind with why. Every other spec of tests/ that every seed does not take is taken by one of
// the night's five seeds, a fifth each, so a night goes through all of them once and a new spec is taken with no line
// here: run by hand, those specs showed three faults of the product no seed had been near (#4455).
export const NOT_TAKEN = [
  { why: 'what it proves is a time, a size of work or a rate, which an answer held back on purpose only fails', files: /^(chat-steps|message-drawn|board-live|face-frames|hydration-lag|member-load|plan-board-speed|settings-engine-fanout|takeover|navigation)\.spec\.ts$/ },
  { why: 'it walks every screen at every width, or draws a reference, and opens each once', files: /^(contrast(-measure)?|layout-walk|kanban-look|role-check|design-(components|reference)|language|frame|forward-chevrons)\.spec\.ts$/ },
];

/**
 * The spec files of a seed's run, from the names of the files under tests/: what every seed takes and, for the night's
 * `<day>-<n>`, the nth fifth of the rest. A folder of tests/ is a run of its own (tests/proxy), and is not taken.
 */
export function disorderSpecs(names, seed = '') {
  const taken = name => TAKEN.some(pattern => pattern.test(name));
  const rest = names.filter(name => !name.includes('/') && !taken(name) && !NOT_TAKEN.some(({ files }) => files.test(name))).sort();
  const part = Number(seed.match(/^\d{8}-(\d+)$/)?.[1] ?? 0);
  return [...names.filter(taken), ...rest.filter((_, at) => at % SEEDS === part - 1)].sort().map(name => `tests/${name}`);
}

/** The night's seeds: the day and a number, so each night tries new orders and each failure names the one it ran. */
export function nightSeeds(day) {
  if (!/^\d{8}$/.test(day)) throw new Error(`a day is YYYYMMDD, not ${JSON.stringify(day)}`);
  return Array.from({ length: SEEDS }, (_, n) => `${day}-${n + 1}`);
}

/** The command that replays a failure: the whole spec file, as its fake Engine and the Plan board drew from the file's start. */
export const replay = (seed, file) => `FAKE_ENGINE_DISORDER=${seed} PLAN_BOARD_DISORDER=${seed} npx playwright test ${file} --retries=0`;

export const AREA = 'area:tests';

/** A finding's title, the same on every run, so a test met again is found listed: a long one is cut the same way each time. */
export function disorderTitle(name) {
  const title = `Disorderly Engine fails: ${name}`;
  const points = Array.from(title); // cut between characters, never inside an emoji's surrogate pair
  return points.length > 256 ? `${points.slice(0, 255).join('')}…` : title;
}

const quote = text => `\`${text.replaceAll('`', "'")}\``;

/** The findings of a night's failures: one per failing test, each run of it under a seed a line. */
export function disorderFindings({ runs, sha, runUrl }) {
  const byTest = new Map();
  for (const test of failingTests(runs.map(({ seed, report }) => ({ shard: seed, report })))) {
    const file = test.where.replace(/:\d+$/, '');
    const line = `- seed \`${test.shard}\`: ${quote(test.failure)}. Replay: \`${replay(test.shard, file)}\``;
    const held = byTest.get(test.name) ?? { where: test.where, lines: [] };
    held.lines.push(line);
    byTest.set(test.name, held);
  }
  return [...byTest].map(([name, { where, lines }]) => ({
    area: AREA,
    category: 'bug',
    title: disorderTitle(name),
    source: `the nightly run at ${sha}, ${runUrl}`,
    body: [
      '## What is wrong',
      '',
      `The browser test \`${where}\` failed under the disorderly fake Engine on \`main\` at ${sha} ([run](${runUrl})). The nightly run (\`.github/workflows/disorder.yml\`, #2756) delays the fake Engine's answers and its chat socket's frames from a seed and swaps the frames of different reads, as a real Engine can; one Turn's frames keep their order. A failure here is a race in the page that a person can meet on a slow network, and the seed replays it locally.`,
      '',
      ...lines,
      '',
      '## The fix',
      '',
      'At the race\'s cause in the page or the server that the test drives, never by changing the mode or weakening the test.',
      '',
      '## Proved by',
      '',
      'The replay command above passes, and a test proves the order the fix keeps (a store test where the race is the Conversation store\'s order, ADR 0063).',
      '',
      '## Home',
      '',
      'Hermes is not involved: the race is in gtmworks\'s own page or server, which the fake Engine stands in front of; the fix names the file it changes.',
    ].join('\n'),
  }));
}

/** Files the night's findings on the area's findings ticket; one that fails is named and the rest are still filed. */
export const fileDisorder = ({ runs, sha, runUrl, repository, gh }) => fileFindings({ repository, findings: disorderFindings({ runs, sha, runUrl }), gh });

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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'files') {
    const names = execFileSync('git', ['ls-files', '-z', '--', 'tests/*.spec.ts'], { encoding: 'utf8' }).split('\0').filter(Boolean).map(file => file.slice('tests/'.length));
    for (const file of disorderSpecs(names, rest[0])) console.log(file);
  } else if (command === 'left-out') {
    console.log(LEFT_OUT.map(({ title }) => title).join('|'));
  } else if (command === 'seeds') {
    for (const seed of nightSeeds(rest[0] ?? '')) console.log(seed);
  } else if (command === 'file') {
    const [folder, sha, runUrl] = rest;
    const { filed, failed } = fileDisorder({ runs: readRuns(folder), sha, runUrl, repository: repositoryName(), gh: realGh });
    if (!filed.length && !failed.length) console.log('No failing test to file.');
    // A failure that could not be filed turns the job red, so it is seen on the run.
    if (failed.length) process.exit(1);
  } else {
    console.error('usage: node scripts/disorder.mjs files [seed] | left-out | seeds <YYYYMMDD> | file <folder> <sha> <run url>');
    process.exit(2);
  }
}
