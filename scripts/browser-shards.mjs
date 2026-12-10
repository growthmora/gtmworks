#!/usr/bin/env node
// The browser suite's shards, split by measured time (#653). Playwright's own --shard cuts the suite into runs of equal
// test counts in file order, so the slow conversation and Engine files, side by side in that order, all fell to one
// shard, which ran out its 12 minutes while the others finished in 8. Here every spec file goes whole to one shard, the
// slowest file first, to the shard it lengthens least, each shard's length worked out as Playwright runs it: its files
// in file order, each to the first free worker; a file's tests one after another on one worker, unless the file runs in
// parallel mode, when each test takes a worker of its own; and the first-run files only after every other file.
//
//   node scripts/browser-shards.mjs 3/6            the spec files of shard 3 of 6, one per line (ci.sh integration)
//   node scripts/browser-shards.mjs affected       the spec files a change affects, from git diff --name-only -z on stdin
//                                                  (`all` when every spec is), for a pull request's light check (#2364)
//   node scripts/browser-shards.mjs light          `true` when a pull request's light check would run the whole suite, and
//                                                  so its ten shards, else `light` (#2430: the changes job, no install)
//   node scripts/browser-shards.mjs times <report.json>...
//                                                  writes tests/browser-shard-times.json from Playwright JSON reports
//
// The times are each file's seconds summed over its tests and their retries, the mean over the runs given; a file with
// none counts as the middle measured one. Shard 1 also counts the proxy suite it runs first. Refresh them from a run's `browser-times-<i>` artifacts (each shard's `times.json`) when the
// shards drift apart.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inArea } from './ci-areas.mjs';

export const TIMES = 'tests/browser-shard-times.json';
// Shard 1 runs the proxy suite before its spec files (ci.sh): on run 45086161119 its tests started 15 to 79 s after
// the other shards'.
export const PROXY_SECONDS = 60;

// The measured times, or none when the file is missing or unreadable: the split then counts every file as one second, so
// a change that deletes or breaks the file still runs the suite instead of every shard failing before its tests (#2430).
export function shardTimes(path = TIMES) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
}

// A spec file: its name, its number of tests, whether they run in parallel mode, and whether it is a first-run file,
// run after every other file. A bare name is one file of one test, run in order.
const fileOf = spec => (typeof spec === 'string' ? { file: spec, tests: 1, parallel: false, firstRun: false } : spec);

// How long a shard of these files runs on `workers` workers.
export function shardSeconds(files, seconds, workers) {
  let length = 0;
  for (const firstRun of [false, true]) {
    const free = Array(workers).fill(0);
    const jobs = files.filter(spec => spec.firstRun === firstRun).sort((a, b) => a.file.localeCompare(b.file))
      .flatMap(spec => (spec.parallel ? Array(spec.tests).fill(seconds(spec) / spec.tests) : [seconds(spec)]));
    for (const job of jobs) free[free.indexOf(Math.min(...free))] += job;
    length += Math.max(...free);
  }
  return length;
}

// The spec files in `count` shards for `workers` workers each, each shard's names in file order; `before` holds the
// seconds each shard spends before its spec files. The same files and times give the same split.
export function shardFiles(specs, times, count, workers = 1, before = []) {
  const known = Object.values(times).sort((a, b) => a - b);
  const middle = known.length ? known[Math.floor((known.length - 1) / 2)] : 1;
  const seconds = spec => times[spec.file] ?? middle;
  const files = [...new Map(specs.map(fileOf).map(spec => [spec.file, spec])).values()]
    .sort((a, b) => seconds(b) - seconds(a) || a.file.localeCompare(b.file));
  const shards = Array.from({ length: count }, () => []);
  for (const spec of files) {
    const lengths = shards.map((shard, n) => (before[n] ?? 0) + shardSeconds([...shard, spec], seconds, workers));
    shards[lengths.indexOf(Math.min(...lengths))].push(spec);
  }
  return shards.map(shard => shard.map(spec => spec.file).sort());
}

// Every spec of a Playwright JSON report (or list) with its file's name: the browser specs all sit directly in tests/.
function eachSpec(report, onSpec) {
  const visit = suite => {
    for (const spec of suite.specs ?? []) onSpec(spec.file.replace(/^.*\//, ''), spec);
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites ?? []) visit(suite);
}

// Each spec file's seconds from Playwright JSON reports: every result of every test, retries included, as the shard
// spends them; a file in the reports of more than one run counts its mean.
export function measuredTimes(reports) {
  const runs = {};
  for (const report of reports) {
    const seconds = {};
    eachSpec(report, (file, spec) => {
      for (const run of spec.tests ?? []) for (const result of run.results ?? []) seconds[file] = (seconds[file] ?? 0) + result.duration / 1000;
    });
    for (const [file, s] of Object.entries(seconds)) (runs[file] ??= []).push(s);
  }
  const times = Object.fromEntries(Object.entries(runs).map(([file, all]) => [file, all.reduce((a, b) => a + b, 0) / all.length]));
  return Object.fromEntries(Object.entries(times).sort(([a], [b]) => a.localeCompare(b)).map(([file, s]) => [file, Math.max(1, Math.round(s))]));
}

// The specs of the `alone` project (chat-steps, message-drawn, face-frames and settings-engine-fanout) and of the `measured` one (navigation) run
// in jobs of their own, so ci.sh integration leaves those projects empty (#346, #421): their files count nowhere the
// shards run.
const elsewhere = ['chat-steps.spec.ts', 'face-frames.spec.ts', 'message-drawn.spec.ts', 'navigation.spec.ts', 'settings-engine-fanout.spec.ts'];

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
  const files = new Map();
  eachSpec(JSON.parse(list), (file, spec) => {
    const entry = files.get(file) ?? { file, tests: 0, parallel: /describe\.configure\(\s*\{[^}]*\bmode\s*:\s*['"]parallel['"]/.test(readFileSync(`tests/${file}`, 'utf8')), firstRun: false };
    entry.tests += spec.tests.length;
    entry.firstRun ||= spec.tests.some(run => run.projectName === 'first-run');
    files.set(file, entry);
  });
  return [...files.values()];
}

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

/**
 * Whether a pull request's light browser check would run the whole suite, and so should run as the ten measured shards
 * instead (#2430): every spec when a changed file of the suite's area imports no spec, as `affectedSpecs` says, or when
 * the selected files' measured seconds are more than half the suite's, near enough that one job on four lanes can run out
 * its hour (run 48387970272 started 1,071 tests and was cancelled at the hour). A file with no measured time counts as
 * the middle measured one, as it does in the split.
 */
export function lightRunsWholeSuite(paths, specs, times) {
  const affected = affectedSpecs(paths, specs);
  if (affected === null) return true;
  const known = Object.values(times).sort((a, b) => a - b);
  const middle = known.length ? known[Math.floor((known.length - 1) / 2)] : 1;
  const seconds = file => times[file] ?? middle;
  const selected = affected.reduce((sum, file) => sum + seconds(file), 0);
  return selected * 2 > specs.reduce((sum, file) => sum + seconds(file), 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [arg, ...rest] = process.argv.slice(2);
  if (arg === 'affected') {
    const paths = readFileSync(0, 'utf8').replace(/\0$/, '').split('\0').filter(Boolean);
    const affected = affectedSpecs(paths, suiteFiles().map(spec => spec.file));
    if (affected === null) console.log('all');
    else for (const file of affected) console.log(`tests/${file}`);
  } else if (arg === 'light') {
    const paths = readFileSync(0, 'utf8').replace(/\0$/, '').split('\0').filter(Boolean);
    console.log(lightRunsWholeSuite(paths, browserSpecs(), shardTimes()) ? 'true' : 'light');
  } else if (arg === 'times') {
    if (!rest.length) throw new Error('times needs one or more Playwright JSON reports');
    writeFileSync(TIMES, `${JSON.stringify(measuredTimes(rest.map(path => JSON.parse(readFileSync(path, 'utf8')))), null, 2)}\n`);
  } else {
    const match = /^(\d+)\/(\d+)$/.exec(arg ?? '');
    const [current, total] = match ? [Number(match[1]), Number(match[2])] : [];
    if (!match || current < 1 || current > total) {
      console.error('usage: node scripts/browser-shards.mjs <current>/<total> | affected | light | times <report.json>...');
      process.exit(2);
    }
    const workers = Number(process.env.GTMWORKS_TEST_LANES || 1);
    for (const file of shardFiles(suiteFiles(), shardTimes(), total, workers, [PROXY_SECONDS])[current - 1]) console.log(`tests/${file}`);
  }
}
