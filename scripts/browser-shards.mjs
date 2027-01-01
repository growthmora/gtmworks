#!/usr/bin/env node
// The browser suite's shards, split by measured time (#653). Playwright's own --shard cuts the suite into runs of equal
// test counts in file order, so the slow conversation and Engine files, side by side in that order, all fell to one
// shard, which ran out its 12 minutes while the others finished in 8. Here every spec file goes whole to one shard, the
// slowest first, to the shard it lengthens least, each shard's length worked out as Playwright runs it: its files
// in file order, each to the first free worker; a file's tests one after another on one worker, unless the file runs in
// parallel mode; and the first-run files only after every other file.
// A file in parallel mode is split over the shards too (#4182), as no shard can finish before the slowest file does (the
// role check, 48 minutes of tests, held its shard twice as long as the next): by the line its tests are declared at, so
// a loop over the Roles and widths is one piece, `<file>:<line>`, which Playwright takes as it is. Of the tests a shard
// has of such a file, Playwright gives each worker an equal count in file order when the file has a hook for all
// of them, and else one at a time: `inWorkers` counts the same way.
//
//   node scripts/browser-shards.mjs 3/6            shard 3 of 6: its spec files and pieces, one per line (ci.sh integration)
//   node scripts/browser-shards.mjs 1/3 <file>...  the same for these spec files alone (the `area-specs` job, #4182)
//   node scripts/browser-shards.mjs affected       the spec files a change affects, from git diff --name-only -z on stdin
//                                                  (`all` when every spec is), for `./ci.sh integration --light` (#2364)
//   node scripts/browser-shards.mjs times <report.json>...
//                                                  writes tests/browser-shard-times.json from Playwright JSON reports
//
// The times are each test's seconds by title in its file, retries included, the mean over the runs given: a shard counts a
// file's together, and the `flaky-repeat` plan counts one test's (#5097). A file with none counts as the middle measured
// one, a test with none as the mean of its file's. Shard 1 also counts the proxy suite it runs first. Refresh them from a run's `browser-times-<i>` artifacts (each shard's `times.json`) when the
// shards drift apart.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inArea } from './ci-areas.mjs';

export const TIMES = 'tests/browser-shard-times.json';
// Shard 1 runs the proxy suite before its spec files (ci.sh): on run 45086161119 its tests started 15 to 79 s after
// the other shards'.
export const PROXY_SECONDS = 60;

// The measured times, or none when the file is missing or unreadable: the split then counts every file as one second, so
// a change that deletes or breaks the file still runs the suite instead of every shard failing before its tests (#2430).
function measured(path = TIMES) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}
const sumOf = seconds => (typeof seconds === 'object' ? Math.round(Object.values(seconds).reduce((a, b) => a + b, 0)) : seconds);

/** Each spec file's measured seconds, its tests' together. */
export const shardTimes = path => Object.fromEntries(Object.entries(measured(path)).map(([file, seconds]) => [file, sumOf(seconds)]));

// Whether a spec file runs in parallel mode, and whether it has a hook that runs once for all of its tests.
export const parallelMode = file => existsSync(`tests/${file}`) && /describe\.configure\(\s*\{[^}]*\bmode\s*:\s*['"]parallel['"]/.test(readFileSync(`tests/${file}`, 'utf8'));
const hooksForAll = file => /\btest\.(?:before|after)All\(/.test(readFileSync(`tests/${file}`, 'utf8'));

// A spec file, or a piece of one: its name, the file it is `of`, its tests' titles, whether they run in parallel mode and
// with a hook for all of them, and whether it is a first-run file, run after every other file. A bare name is one file run
// in order.
const pieceOf = spec => (typeof spec === 'string' ? { file: spec, parallel: false, firstRun: false } : spec);
const nameOf = spec => spec.of ?? spec.file;

// The work a shard's pieces hand its workers, in file order: a file run in order whole, and the tests of a file in
// parallel mode, all of its pieces together, as Playwright groups them (createTestGroups in its runner).
function inWorkers(pieces, seconds, workers) {
  const files = Map.groupBy(pieces, nameOf);
  return [...files.keys()].sort((a, b) => a.localeCompare(b)).flatMap(name => {
    const tests = files.get(name).flatMap(piece => seconds(piece));
    const [{ parallel, hooks }] = files.get(name);
    const size = !parallel ? tests.length : hooks ? Math.ceil(tests.length / workers) : 1;
    return Array.from({ length: Math.ceil(tests.length / size) }, (_, n) => tests.slice(n * size, (n + 1) * size).reduce((a, b) => a + b, 0));
  });
}

// How long a shard of these pieces runs on `workers` workers; `seconds` answers each of a piece's tests' seconds, or its own.
export function shardSeconds(pieces, seconds, workers) {
  let length = 0;
  for (const firstRun of [false, true]) {
    const free = Array(workers).fill(0);
    for (const job of inWorkers(pieces.filter(piece => piece.firstRun === firstRun), seconds, workers)) free[free.indexOf(Math.min(...free))] += job;
    length += Math.max(...free);
  }
  return length;
}

/** The middle measured file's seconds, which a file with none counts as. */
const middleOf = times => {
  const known = Object.values(times).map(sumOf).sort((a, b) => a - b);
  return known.length ? known[Math.floor((known.length - 1) / 2)] : 1;
};

/** The measured seconds of a spec file's tests whose title `matches` says yes to, together; the mean of its file's when none is
 * measured, and the middle file's for a file with none (#5097). */
export function testSeconds(file, matches, times = measured()) {
  const known = times[file] ?? middleOf(times);
  if (typeof known !== 'object') return known;
  const own = Object.entries(known).filter(([title]) => matches(title)).map(([, seconds]) => seconds);
  return own.length ? own.reduce((a, b) => a + b, 0) : sumOf(known) / Math.max(1, Object.keys(known).length);
}

// The seconds a run of these spec files (`tests/`-relative names, a name once per run of it, repeats included) plans on
// `lanes` lanes, each run whole on the first free lane, or shared by all of them when the file runs in parallel mode, by
// the measured times; a file with none counts as the middle measured one, as the split below counts it. The `area-specs`
// stage and the repeated specs stage plan by it (#3745).
export function plannedSeconds(names, times, lanes) {
  const middle = middleOf(times);
  const free = Array(lanes).fill(0);
  for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
    const seconds = times[name] ?? middle;
    if (parallelMode(name)) for (const lane of free.keys()) free[lane] += seconds / lanes;
    else free[free.indexOf(Math.min(...free))] += seconds;
  }
  return Math.max(...free);
}

// The spec files, and the pieces of the ones in parallel mode, in `count` shards for `workers` workers each, each shard's
// names in file order; `before` holds the seconds each shard spends before them. The same files and times give the same
// split.
export function shardFiles(specs, times, count, workers = 1, before = []) {
  const middle = middleOf(times);
  const seconds = piece => {
    const known = times[nameOf(piece)] ?? middle;
    if (!piece.tests) return [sumOf(known)];
    if (typeof known !== 'object') return piece.tests.map(() => known / (piece.all ?? piece.tests.length));
    const mean = sumOf(known) / Math.max(1, Object.keys(known).length);
    return piece.tests.map(title => known[title] ?? mean);
  };
  const length = piece => shardSeconds([piece], seconds, workers);
  const pieces = [...new Map(specs.map(pieceOf).map(piece => [piece.file, piece])).values()]
    .sort((a, b) => length(b) - length(a) || a.file.localeCompare(b.file));
  const shards = Array.from({ length: count }, () => []);
  for (const piece of pieces) {
    const lengths = shards.map((shard, n) => (before[n] ?? 0) + shardSeconds([...shard, piece], seconds, workers));
    shards[lengths.indexOf(Math.min(...lengths))].push(piece);
  }
  return shards.map(shard => shard.map(piece => piece.file).sort());
}

// Every spec of a Playwright JSON report (or list) with its file's name: the browser specs all sit directly in tests/.
function eachSpec(report, onSpec) {
  const visit = suite => {
    for (const spec of suite.specs ?? []) onSpec(spec.file.replace(/^.*\//, ''), spec);
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites ?? []) visit(suite);
}

// Each spec file's tests' seconds by title from Playwright JSON reports: every result of a test, retries included, as the
// shard spends them. The reports of one run's shards may hold a file between them; a test in the reports of more than one
// run counts its mean.
export function measuredTimes(reports) {
  const runs = {};
  for (const report of reports) {
    const seconds = {};
    eachSpec(report, (file, spec) => {
      const key = JSON.stringify([file, spec.title]);
      for (const run of spec.tests ?? []) for (const result of run.results ?? []) seconds[key] = (seconds[key] ?? 0) + result.duration / 1000;
    });
    for (const [key, s] of Object.entries(seconds)) (runs[key] ??= []).push(s);
  }
  const times = {};
  for (const key of Object.keys(runs).sort((a, b) => a.localeCompare(b))) {
    const [file, title] = JSON.parse(key);
    (times[file] ??= {})[title] = Math.max(1, Math.round(runs[key].reduce((a, b) => a + b, 0) / runs[key].length));
  }
  return times;
}

/** The split's measured times from Playwright report paths: a report of a job of its own (`smoke`, `chat-open`), whose
 * `browser-times-<job>` folder names no shard number, is left out, so its specs never enter the shard times. */
export function timesOf(paths) {
  const numbered = paths.filter(path => {
    const shard = basename(dirname(path)).match(/^browser-times-(.+)$/)?.[1];
    return shard === undefined || /^\d+$/.test(shard);
  });
  if (numbered.length === 0) throw new Error('times needs one or more numbered shards\' Playwright JSON reports');
  return measuredTimes(numbered.map(path => JSON.parse(readFileSync(path, 'utf8'))));
}

// The specs of the `alone` project (chat-steps, message-drawn, face-frames and settings-engine-fanout) and of the `measured` one (navigation) run
// in jobs of their own, so ci.sh integration leaves those projects empty (#346, #421): their files count nowhere the
// shards run.
const elsewhere = ['chat-steps.spec.ts', 'face-frames.spec.ts', 'message-drawn.spec.ts', 'navigation.spec.ts', 'settings-engine-fanout.spec.ts', 'takeover.spec.ts'];

/**
 * The browser suite's spec files as the shards run them, from their names alone: every spec directly in tests/, but the
 * ones `elsewhere` holds. The changes job reads them with no dependency installed, where Playwright cannot list the
 * suite (#2430); `suiteFiles` lists the same files through Playwright, with their test counts.
 */
export function browserSpecs() {
  return readdirSync('tests').filter(name => name.endsWith('.spec.ts') && !elsewhere.includes(name)).sort();
}

// The spec files the browser suite runs where the shards do, as Playwright lists them.
function suiteFiles() {
  // The list comes on stdout: a shard's PLAYWRIGHT_JSON_OUTPUT_FILE would send it to the shard's report file instead.
  const env = { ...process.env, GTMWORKS_HOSTED_ELSEWHERE: 'true' };
  delete env.PLAYWRIGHT_JSON_OUTPUT_FILE;
  const list = execFileSync('npx', ['playwright', 'test', '--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env });
  return filesOf(JSON.parse(list));
}

/** The spec files of a Playwright JSON list, each with its tests' titles and lines. */
function filesOf(report) {
  const files = new Map();
  eachSpec(report, (file, spec) => {
    const entry = files.get(file) ?? { file, lines: [], parallel: parallelMode(file), firstRun: false };
    entry.lines.push({ line: spec.line, title: spec.title });
    entry.firstRun ||= spec.tests.some(run => run.projectName === 'first-run');
    files.set(file, entry);
  });
  return [...files.values()];
}

/** What the split places: each file whole, and a file in parallel mode in pieces, one for each line its tests are declared
 * at (a loop declares all of its tests at one). `file` is what a shard runs, `<name>` or `<name>:<line>`. */
export function piecesOf(files, hooks = hooksForAll) {
  return files.flatMap(({ file, lines, parallel, firstRun }) => {
    if (!parallel) return [{ file, parallel, firstRun }];
    return [...Map.groupBy(lines, ({ line }) => line)].map(([line, tests]) => ({
      file: `${file}:${line}`, of: file, tests: tests.map(({ title }) => title), all: lines.length, parallel, hooks: hooks(file), firstRun,
    }));
  });
}

/** The browser suite's shards from its spec files, as `ci.sh integration` runs them on `workers` lanes. Named spec files are
 * split among themselves: shard 1 of them runs no proxy suite first. */
const splitSuite = (files, count, workers, named = new Set()) => shardFiles(piecesOf(files.filter(({ file }) => named.size === 0 || named.has(file))), measured(), count, workers, named.size ? [] : [PROXY_SECONDS]).map(shard => shard.map(file => `tests/${file}`));

/** Every shard's spec files and pieces from one Playwright JSON list of the suite: what `<shard>/<count>` prints, all at once. */
export const shardsOf = (report, count, workers) => splitSuite(filesOf(report), count, workers);

// The files a module imports from the repo, each found as Node or the bundler finds it, and never a package.
const extensions = ['', '.ts', '.tsx', '.mjs', '.js', '.json', '/index.ts', '/index.tsx', '/index.mjs'];
const importsOf = new Map();
function importedFiles(absolute) {
  if (importsOf.has(absolute)) return importsOf.get(absolute);
  const files = [];
  // `from './x'`, `import './x'`, `import('./x')` and `require('./x')`, as the specs and their helpers write them.
  for (const [, specifier] of readFileSync(absolute, 'utf8').matchAll(/(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)['"](\.[^'"]+)['"]/g)) {
    const base = resolve(dirname(absolute), specifier);
    const found = extensions.map(extension => base + extension).find(candidate => existsSync(candidate) && statSync(candidate).isFile());
    if (found) files.push(found);
  }
  importsOf.set(absolute, files);
  return files;
}

/** Every repo file a module reaches through its imports, itself included; repo-relative paths. */
function moduleFiles(file) {
  const found = new Set();
  const visit = absolute => {
    if (found.has(absolute)) return;
    found.add(absolute);
    for (const next of importedFiles(absolute)) visit(next);
  };
  const absolute = resolve('.', file);
  if (!existsSync(absolute) || !statSync(absolute).isFile()) return new Set();
  visit(absolute);
  return new Set([...found].map(path => relative('.', path).split('\\').join('/')));
}

/**
 * The spec files a change affects (#2364): every spec the change touches, and every spec that imports a changed file,
 * directly or transitively. A changed file of the browser suite's area that no spec imports affects every spec: nothing
 * here says which journeys drive a route handler, the seed or a stack script, so the whole suite runs. `specs` are the
 * suite's names as Playwright lists them; null is every spec, and so is an empty list.
 */
export function affectedSpecs(paths, specs) {
  if (!paths.length) return null;
  const changed = new Set(paths);
  const names = new Map(specs.map(spec => [`tests/${spec}`, spec]));
  const covered = new Set();
  const selected = new Set();
  for (const path of names.keys()) {
    const files = moduleFiles(path);
    for (const file of files) covered.add(file);
    if ([...files].some(file => changed.has(file))) selected.add(names.get(path));
  }
  // A changed file of the suite's own area that is no spec and that no spec imports is mapped to nothing, or to every
  // spec: run every spec, as an unreadable list runs every suite (scripts/ci-areas.mjs). The Plan board Add-on is the
  // one area whose files its own browser specs drive alone: a look or a page of it runs those, not the whole suite.
  for (const path of paths) {
    if (names.has(path) || covered.has(path) || !inArea('integration', path)) continue;
    if (path.startsWith('addons/plan-board/')) {
      for (const name of names.values()) if (name.startsWith('plan-board') || ['addons.spec.ts', 'frame.spec.ts', 'framing.spec.ts'].includes(name)) selected.add(name);
      continue;
    }
    return null;
  }
  return [...selected].sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [arg, ...rest] = process.argv.slice(2);
  if (arg === 'affected') {
    const paths = readFileSync(0, 'utf8').replace(/\0$/, '').split('\0').filter(Boolean);
    const affected = affectedSpecs(paths, suiteFiles().map(spec => spec.file));
    if (affected === null) console.log('all');
    else for (const file of affected) console.log(`tests/${file}`);
  } else if (arg === 'times') {
    writeFileSync(TIMES, `${JSON.stringify(timesOf(rest), null, 2)}\n`);
  } else {
    const match = /^(\d+)\/(\d+)$/.exec(arg ?? '');
    const [current, total] = match ? [Number(match[1]), Number(match[2])] : [];
    if (!match || current < 1 || current > total) {
      console.error('usage: node scripts/browser-shards.mjs <current>/<total> [<spec file>...] | affected | times <report.json>...');
      process.exit(2);
    }
    const workers = Number(process.env.GTMWORKS_TEST_LANES || 1);
    for (const file of splitSuite(suiteFiles(), total, workers, new Set(rest.map(path => basename(path))))[current - 1]) console.log(file);
  }
}
