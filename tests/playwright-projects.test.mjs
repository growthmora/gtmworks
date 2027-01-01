import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { listedSpecs } from './playwright-list.mjs';
import { shardsOf } from '../scripts/browser-shards.mjs';
import { playwrightSandbox } from './playwright-sandbox.mjs';

// The real playwright.config.ts runs in a sandbox with stand-in specs and no web server, so the order and the
// skip rules of its projects (functional, then measured alone, then first run) are observed through Playwright itself, as CI runs them (CI=true: one retry).
function sandbox(t, { functional, firstRun = true, measured }) {
 const dir = playwrightSandbox(t, 'projects', "reporter: [['json', { outputFile: 'report.json' }]]");
 const spec = (name, passes) => `import { test, expect } from '@playwright/test';
test('${name} first', async () => { await new Promise(r => setTimeout(r, 30)); expect(${passes}).toBe(true); });
test('${name} second', async () => { await new Promise(r => setTimeout(r, 30)); });
`;
 writeFileSync(join(dir, 'tests/board.spec.ts'), spec('board', functional));
 writeFileSync(join(dir, 'tests/first-run.spec.ts'), spec('empty install', firstRun));
 if (measured !== undefined) writeFileSync(join(dir, 'tests/navigation.spec.ts'), spec('navigation budget', measured));
 return dir;
}

// `npm` runs the package scripts itself: `npx npm` would download npm from the registry (#266).
const run = async (dir, args, env = {}) => {
 // Playwright's own CLI straight from node, as scripts/check-test-discovery.mjs runs it; npm scripts through npm.
 const [command, ...rest] = args[0] === 'playwright' ? [process.execPath, resolve('node_modules/@playwright/test/cli.js'), ...args.slice(1)] : args;
 const child = spawn(command, rest, { cwd: dir, timeout: 60000, env: { ...process.env, CI: 'true', NODE_TEST_CONTEXT: undefined, GTMWORKS_HOSTED_ELSEWHERE: undefined, ...env } });
 let output = '';
 child.stdout.on('data', chunk => { output += chunk; });
 child.stderr.on('data', chunk => { output += chunk; });
 const status = await new Promise(done => child.on('close', code => done(code)));
 // A run killed by its time limit writes no report: say so, with what it printed, rather than fail on the missing file.
 assert.ok(existsSync(join(dir, 'report.json')), `playwright ${args.join(' ')} ended (${status ?? 'killed'}) with no report:\n${output}`);
 const report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
 rmSync(join(dir, 'report.json'));
 const results = [];
 const walk = suites => {
  for (const suite of suites ?? []) {
   for (const spec of suite.specs ?? []) for (const t of spec.tests) for (const r of t.results) {
    const start = Date.parse(r.startTime);
    results.push({ project: t.projectName, title: spec.title, status: r.status, start, end: start + r.duration });
   }
   walk(suite.suites);
  }
 };
 walk(report.suites);
 return { status, output, results };
};

// Each case has a sandbox of its own, so three run at a time beside the other fast steps; each still reads the order
// inside its own run.
describe('the Playwright projects', { concurrency: 3 }, () => {
 const ends = (results, project) => Math.max(...results.filter(r => r.project === project).map(r => r.end));
 const starts = (results, project) => Math.min(...results.filter(r => r.project === project).map(r => r.start));
 const count = (results, project) => results.filter(r => r.project === project).length;

 test('a failed functional test skips nothing after it: measured and first run still run, and the run fails', async t => {
  const { status, results, output } = await run(sandbox(t, { functional: false, measured: true }), ['playwright', 'test']);
  assert.notEqual(status, 0, output);
  assert.ok(results.some(r => r.project === 'functional' && r.title === 'board first' && r.status === 'failed'), output);
  assert.ok(results.some(r => r.project === 'functional' && r.title === 'board second' && r.status === 'passed'), output);
  assert.equal(count(results, 'measured'), 2, output);
  assert.equal(count(results, 'first-run'), 2, output);
 });

 test('the empty-install tests run last, after every functional test and retry, also when one failed', async t => {
  const dir = sandbox(t, { functional: false });
  const { status, results, output } = await run(dir, ['playwright', 'test']);
  assert.notEqual(status, 0, output);
  assert.equal(count(results, 'functional'), 3, output); // the failing test ran twice: CI retries once
  assert.equal(count(results, 'first-run'), 2, output);
  assert.ok(ends(results, 'functional') <= starts(results, 'first-run'), output);
 });

 test('the run passes only when every group passes', async t => {
  const green = await run(sandbox(t, { functional: true, measured: true }), ['playwright', 'test']);
  assert.equal(green.status, 0, green.output);
  assert.equal(green.results.length, 6, green.output);
  assert.notEqual((await run(sandbox(t, { functional: false }), ['playwright', 'test'])).status, 0);
  assert.notEqual((await run(sandbox(t, { functional: true, firstRun: false }), ['playwright', 'test'])).status, 0);
 });

 test('one project alone runs only itself', async t => {
  const dir = sandbox(t, { functional: true, measured: true });
  for (const project of ['functional', 'first-run']) {
   const { results, output } = await run(dir, ['playwright', 'test', `--project=${project}`]);
   assert.deepEqual([...new Set(results.map(r => r.project))], [project], output);
  }
  const { results, output } = await run(dir, ['playwright', 'test', '--project=measured', '--no-deps']);
  assert.deepEqual([...new Set(results.map(r => r.project))], ['measured'], output);
 });

 test('the measured budgets are left empty where they run elsewhere, and the other groups keep their order', async t => {
  const dir = sandbox(t, { functional: true, measured: true });
  const { status, results, output } = await run(dir, ['playwright', 'test'], { GTMWORKS_HOSTED_ELSEWHERE: 'true' });
  assert.equal(status, 0, output);
  assert.equal(count(results, 'measured'), 0, output);
  assert.ok(ends(results, 'functional') <= starts(results, 'first-run'), output);
 });

 test('the chat open time runs alone after every functional test, and is left to its own job where the shards run (#346, #421)', async t => {
  const dir = sandbox(t, { functional: true });
  writeFileSync(join(dir, 'tests/chat-steps.spec.ts'), `import { test } from '@playwright/test';
test('chat opens', async () => { await new Promise(r => setTimeout(r, 30)); });
`);
  const local = await run(dir, ['playwright', 'test']);
  assert.equal(local.status, 0, local.output);
  assert.equal(count(local.results, 'alone'), 1, local.output);
  assert.equal(count(local.results, 'functional'), 2, local.output);
  assert.ok(ends(local.results, 'functional') <= starts(local.results, 'alone'), local.output);
  assert.ok(ends(local.results, 'alone') <= starts(local.results, 'first-run'), local.output);
  // On CI the shards run with GTMWORKS_HOSTED_ELSEWHERE: the chat test runs in the `chat-open` job alone (#421), so
  // no shard lists it, and the other groups keep their order.
  const shard = await run(dir, ['playwright', 'test'], { GTMWORKS_HOSTED_ELSEWHERE: 'true' });
  assert.equal(shard.status, 0, shard.output);
  assert.equal(count(shard.results, 'alone'), 0, shard.output);
  assert.equal(count(shard.results, 'functional'), 2, shard.output);
  assert.ok(ends(shard.results, 'functional') <= starts(shard.results, 'first-run'), shard.output);
 });

 test('the navigation time budgets run alone after every functional test and before first run, and hide no failure', async t => {
  for (const [functional, measured] of [[true, true], [false, true], [true, false]]) {
   const { status, results, output } = await run(sandbox(t, { functional, measured }), ['playwright', 'test']);
   assert.equal(status === 0, functional && measured, output);
   assert.equal(count(results, 'measured'), measured ? 2 : 3, output); // a failing budget ran twice: CI retries once
   assert.equal(count(results, 'first-run'), 2, output);
   assert.ok(ends(results, 'functional') <= starts(results, 'measured'), output);
   assert.ok(ends(results, 'measured') <= starts(results, 'first-run'), output);
  }
 });
});

// #5341: why the Add-on's modules are left to Node is said at `build.external` in playwright.config.ts.
test('a spec opens the Plan board\'s store, whatever another spec of the run has imported of the Add-on (#5341)', async t => {
 const dir = sandbox(t, { functional: true });
 writeFileSync(join(dir, 'tests/imports-addon.spec.ts'), `import { test, expect } from '@playwright/test';
import { folded } from ${JSON.stringify(resolve('addons/plan-board/public/folded.mjs'))};
test('imports the Add-on', () => { expect(typeof folded).toBe('function'); });
`);
 writeFileSync(join(dir, 'tests/opens-store.spec.ts'), `import { test, expect } from '@playwright/test';
test('opens the store', async () => { expect(typeof (await import(${JSON.stringify(pathToFileURL(resolve('addons/plan-board/db.mjs')).href)})).boardStore).toBe('function'); });
`);
 const { status, results, output } = await run(dir, ['playwright', 'test', '--project=functional', '--no-deps']);
 assert.equal(status, 0, output);
 assert.deepEqual(results.map(r => `${r.title}: ${r.status}`).filter(line => /Add-on|store/.test(line)).sort(), ['imports the Add-on: passed', 'opens the store: passed'], output);
});

// The real config and specs, listed and never run: --list starts no web server.
const list = (args, ci, { hostedElsewhere = true } = {}) => {
 const env = { ...process.env, NODE_TEST_CONTEXT: undefined, GTMWORKS_HOSTED_ELSEWHERE: 'true' };
 if (!hostedElsewhere) delete env.GTMWORKS_HOSTED_ELSEWHERE;
 if (ci) env.CI = 'true'; else delete env.CI;
 const child = spawnSync(process.execPath, [resolve('node_modules/@playwright/test/cli.js'), 'test', '--list', '--reporter=json', ...args], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
 assert.equal(child.status, 0, child.stderr);
 return JSON.parse(child.stdout);
};
const named = ({ spec }) => spec.tests.map(t => `${t.projectName} ${spec.file} ${spec.title}`);
const listed = report => listedSpecs(report).flatMap(named);

test('the real config retries a failed browser test once on CI and never locally', () => {
 for (const [ci, retries] of [[true, 1], [false, 0]]) {
  // Every project's settings come with any list: the `alone` files are quick to read, the whole suite is not (#5910).
  const { config } = list(['--project=alone', '--no-deps'], ci, { hostedElsewhere: false });
  assert.ok(['functional', 'device', 'alone', 'measured', 'first-run'].every(name => config.projects.some(project => project.name === name)));
  for (const project of config.projects) assert.equal(project.retries, retries, `${project.name} CI=${ci}`);
 }
});

// CI runs the browser suite as `ci.sh integration --shard=<i>/7` (#335, #404), each shard the spec files
// scripts/browser-shards.mjs gives it (#653), and the chat's open time in a job of its own with a machine to itself
// (#421): the seven shards leave the `alone` project empty, so the shards and that job together list every test that
// runs on a pull request exactly once, and the budgets keep their own job on main. The split runs as in CI: four lanes,
// and the shard's own JSON report file set, which the split's own listing must leave alone. Each listing of the whole suite
// costs seconds, and most of a minute on a busy machine, so one shard is split and listed by the real commands, and the
// others are worked out from one listing by the same code (#5910).
test('the seven shards and the chat-open job together run every browser test exactly once (#335, #319, #404, #421, #653)', () => {
 const dir = mkdtempSync(join(tmpdir(), 'browser-shards-'));
 const report = join(dir, 'times.json');
 const env = { ...process.env, NODE_TEST_CONTEXT: undefined, CI: 'true', GTMWORKS_TEST_LANES: '4', PLAYWRIGHT_JSON_OUTPUT_FILE: report };
 const suite = list([], true);
 const split = shardsOf(suite, 7, 4);
 // A shard with a piece of a file, `<file>:<line>`: the one name Playwright has to read as the split means it.
 const real = split.findIndex(files => files.some(file => /:\d+$/.test(file)));
 assert.notEqual(real, -1, 'a shard runs a piece of a file');
 const command = spawnSync(process.execPath, ['scripts/browser-shards.mjs', `${real + 1}/7`], { encoding: 'utf8', env });
 assert.equal(command.status, 0, command.stderr);
 assert.deepEqual(command.stdout.trim().split('\n'), split[real]);
 assert.equal(existsSync(report), false, 'the split writes nothing to the shard\'s report');
 rmSync(dir, { recursive: true, force: true });
 const shards = split.map(files => listedSpecs(suite).filter(({ spec }) => files.includes(`tests/${spec.file}`) || files.includes(`tests/${spec.file}:${spec.line}`)).flatMap(named));
 assert.deepEqual(listed(list(split[real], true)).sort(), [...shards[real]].sort());
 for (const shard of shards) assert.ok(shard.length > 0, 'every shard has tests');
 const elsewhere = listed(suite).sort();
 assert.deepEqual(shards.flat().sort(), elsewhere);
 const chatOpen = listed(list(['--project=alone', '--no-deps'], true, { hostedElsewhere: false })).sort();
 assert.ok(chatOpen.length > 0, 'the chat-open job has the chat test');
 // Every test that runs on a pull request: the shards' own list plus the alone project, but not the navigation budgets,
 // which keep their machine on main (`budgets`).
 const everywhere = listed(list([], true, { hostedElsewhere: false })).filter(entry => !entry.startsWith('measured ')).sort();
 assert.deepEqual([...elsewhere, ...chatOpen].sort(), everywhere);
});
