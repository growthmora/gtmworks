import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { choose, networkTests, outputLine, run, splitNetworkTests, stepLimit, steps, treeSteps, treeTests } from '../scripts/ci-fast.mjs';

// The fast job (#258, spec #255 D1): static, unit and component tests run as parallel steps of one command, and each
// step reports its own result, so a red lint leaves the rest green and readable.
function quiet() {
  const written = [];
  return { written, write: text => written.push(text) };
}

test('the steps run at the same time: each waits for the other to have started', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const meetsOther = (mine, other) => `touch ${dir}/${mine}; for i in $(seq 100); do [ -e ${dir}/${other} ] && exit 0; sleep 0.05; done; exit 1`;
  const { write } = quiet();
  const results = await run([{ name: 'a', command: meetsOther('a', 'b') }, { name: 'b', command: meetsOther('b', 'a') }], { write, env: {} });
  assert.deepEqual(results.map(({ name, result }) => [name, result]), [['a', 'success'], ['b', 'success']]);
});

test('a failing step is red, the others still finish green, and its own output is shown', async () => {
  const { written, write } = quiet();
  const results = await run([
    { name: 'lint', command: 'echo "app/page.tsx: no-unused-vars" >&2; exit 1' },
    { name: 'typecheck', command: 'echo types fine' },
    { name: 'node', command: 'sleep 0.2; echo node fine' },
  ], { write, env: {} });
  assert.deepEqual(results.map(({ name, result }) => [name, result]), [['lint', 'failure'], ['typecheck', 'success'], ['node', 'success']]);
  const text = written.join('');
  assert.match(text, /app\/page\.tsx: no-unused-vars/);
  assert.match(text, /node fine/);
  assert.match(text, /^fast lint: failure$/m);
  assert.match(text, /^fast typecheck: success$/m);
  assert.equal(outputLine(results), 'steps=lint=failure typecheck=success node=success');
});

test('on GitHub a green step folds into a group and a red one stays open with an error on the run', async () => {
  const { written, write } = quiet();
  await run([{ name: 'lint', command: 'echo broken; exit 2' }, { name: 'knip', command: 'echo clean' }], { write, env: { GITHUB_ACTIONS: 'true' } });
  const text = written.join('');
  assert.match(text, /^::group::fast knip: success \([\d.]+ s\)\nclean\n::endgroup::$/m);
  assert.doesNotMatch(text, /::group::fast lint/);
  assert.match(text, /^::error title=fast lint::lint failed \(exit 2\); its output is in the log below$/m);
});

// #4182: a red `node` step said only that its output was in the log, tens of thousands of lines of it.
test('a red step whose record names its failing tests ends on each with its file, line and reason: on GitHub as an error on the file, ten at most', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const failing = [{ file: 'tests/a.test.mjs', line: 3, name: 'a row: one, each', failure: 'Expected values:', detail: 'Expected values: + 100%' }, { file: 'tests/b.test.mjs', line: 9, name: 'b', failure: 'boom' }];
  writeFileSync(join(dir, 'node-failures.jsonl'), failing.map(line => `${JSON.stringify(line)}\n`).join(''));
  const said = async env => { const { written, write } = quiet(); await run([{ name: 'node', command: 'echo the log; exit 1' }, { name: 'lint', command: 'echo no record; exit 1' }], { write, env: { LEDGER: dir, ...env } }); return written.join(''); };
  assert.match(await said({}), /the log\nfailed: tests\/a\.test\.mjs:3 a row: one, each: Expected values: \+ 100%\nfailed: tests\/b\.test\.mjs:9 b: boom\n/);
  const github = await said({ GITHUB_ACTIONS: 'true' });
  assert.match(github, /the log\n::error file=tests\/a\.test\.mjs,line=3,title=a row%3A one%2C each::Expected values: \+ 100%25\n::error file=tests\/b\.test\.mjs,line=9,title=b::boom\n/);
  writeFileSync(join(dir, 'node-failures.jsonl'), Array.from({ length: 12 }, (_, at) => `${JSON.stringify({ file: 'tests/a.test.mjs', line: at, name: `case ${at}`, failure: 'no' })}\n`).join(''));
  const many = await said({ GITHUB_ACTIONS: 'true' });
  assert.equal(many.match(/^::error file=/gm)?.length, 10);
  assert.match(many, /^failed: tests\/a\.test\.mjs:11 case 11: no$/m);
});

// #5898: the component tests' browser never connected, and the log said nothing of what it waited for.
test('a red step whose output names its evidence shows the file it kept, before its own output; any other run does not', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { evidence } = steps.find(step => step.name === 'components');
  const said = async (command, env) => { const { written, write } = quiet(); await run([{ name: 'components', command, evidence }], { write, env: { LEDGER: dir, ...env } }); return written.join(''); };
  const unconnected = 'echo \'Error: Failed to connect to the browser session "1" [chromium] within the timeout.\'; exit 1';
  const lost = await said(unconnected);
  assert.match(lost, /components-start\.log:\n\(not kept: ENOENT.*\)\nError: Failed to connect/);
  writeFileSync(join(dir, evidence.file), 'page 1: asked for /stuck.js\n');
  assert.match(await said(unconnected), /components-start\.log:\npage 1: asked for \/stuck\.js\nError: Failed to connect[^\n]*\n$/);
  assert.match(await said(unconnected, { GITHUB_ACTIONS: 'true' }), /::group::components-start\.log\npage 1: asked for \/stuck\.js\n::endgroup::\nError: Failed to connect[^\n]*\n$/);
  assert.doesNotMatch(await said('echo a test failed; exit 1'), /stuck/);
  assert.doesNotMatch(await said('echo passed'), /stuck/);
});

// #4182: most first runs a good pull request failed were on a rule the repository holds its own files to.
test('`./ci.sh tree` runs the quick checks of the checkout and the tests that read nothing else, each of them a file there is', () => {
  assert.deepEqual(treeSteps.map(({ name }) => name), ['discovery', 'docs', 'i18n', 'stale-words', 'temporary', 'knip', 'tree']);
  const command = treeSteps.at(-1)?.command ?? '';
  for (const name of treeTests) {
    const file = `tests/${name}.test.mjs`;
    assert.ok(command.includes(` ${file}`), file);
    // One that needs a lane, a browser or an Engine is no quick check of the checkout.
    assert.doesNotMatch(readFileSync(file, 'utf8'), /from '\.\/(?:fake-hermes|lane-hermes|fresh-seed|pg)[^']*'|from 'playwright/, file);
  }
  assert.match(readFileSync('ci.sh', 'utf8'), /^ tree\)\n(?: {2}#.*\n)* {2}node scripts\/ci-fast\.mjs "\$\(ledger_dir tree\)" --tree$/m);
});

test('every step waits for the gate and none starts when it fails', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { write } = quiet();
  // The gate passes only if no other step has started while it ran.
  const gate = code => `sleep 0.2; [ ! -e ${dir}/lint ] && [ ! -e ${dir}/node ] && exit ${code}; exit 9`;
  const list = [
    { name: 'discovery', command: gate(3), gate: true },
    { name: 'lint', command: `touch ${dir}/lint` },
    { name: 'node', command: `touch ${dir}/node` },
  ];
  const red = await run(list, { write, env: {} });
  assert.deepEqual(red.map(({ name, result }) => [name, result]), [['discovery', 'failure'], ['lint', 'skipped'], ['node', 'skipped']]);
  assert.throws(() => readFileSync(join(dir, 'lint')));
  list[0].command = gate(0);
  const green = await run(list, { write, env: {} });
  assert.deepEqual(green.map(({ name, result }) => [name, result]), [['discovery', 'success'], ['lint', 'success'], ['node', 'success']]);
});

test('a step that yields runs at a lower CPU priority than the rest', async () => {
  const { written, write } = quiet();
  await run([{ name: 'lint', command: 'echo "lint nice=$(ps -o ni= -p $$ | tr -d " ")"' }, { name: 'node', command: 'echo "node nice=$(ps -o ni= -p $$ | tr -d " ")"', yields: true }], { write, env: {} });
  const nice = name => Number(written.join('').match(new RegExp(`${name} nice=(\\d+)`))[1]);
  assert.ok(nice('node') > nice('lint'), written.join(''));
});

test('a step\'s output reaches its log in the ledger folder while it runs, so a hung step leaves its log behind', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { write } = quiet();
  // The step waits until its first line is in its log; held in memory, it would never see it and would fail.
  const command = `echo early; for i in $(seq 100); do grep -q early "$LEDGER/components.log" 2>/dev/null && exit 0; sleep 0.05; done; exit 1`;
  const [result] = await run([{ name: 'components', command }], { write, env: { LEDGER: dir } });
  assert.equal(result.result, 'success');
  assert.equal(readFileSync(join(dir, 'components.log'), 'utf8'), 'early\n');
});

test('a failed step\'s output comes last, after the summary, so the job ends where the failure is', async () => {
  const { written, write } = quiet();
  await run([
    { name: 'openapi', command: 'echo "npm error code E429"; exit 1' },
    { name: 'lint', command: 'sleep 0.3; seq 40' },
  ], { write, env: {} });
  const lines = written.join('').trimEnd().split('\n');
  assert.equal(lines.at(-1), 'npm error code E429');
  assert.ok(lines.indexOf('fast lint: success') < lines.indexOf('npm error code E429'));
});

test('a ledger folder that cannot be written loses the logs, not the run', async () => {
  const { written, write } = quiet();
  const results = await run([{ name: 'lint', command: 'echo linted' }], { write, env: { LEDGER: join(tmpdir(), `ci-fast-missing-${process.pid}`, 'deeper') } });
  assert.deepEqual(results, [{ name: 'lint', result: 'success' }]);
  assert.match(written.join(''), /linted/);
});

test('a step that cannot be started is red with the reason, and the others still run', async () => {
  const { written, write } = quiet();
  const results = await run([{ name: 'lint', command: 'true' }], { write, env: { PATH: '/nonexistent' } });
  assert.deepEqual(results, [{ name: 'lint', result: 'failure' }]);
  assert.match(written.join(''), /ENOENT/);
});

test('with several red steps, one that looks like infrastructure prints first, so a real failure ends the log', async () => {
  const { written, write } = quiet();
  await run([
    { name: 'lint', command: 'echo "app/page.tsx: 1 error"; exit 1' },
    { name: 'openapi', command: 'sleep 0.2; echo "npm error code E429"; exit 1' },
  ], { write, env: {} });
  assert.equal(written.join('').trimEnd().split('\n').at(-1), 'app/page.tsx: 1 error');
});

test('a skipped step does not run and is listed as skipped', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { write } = quiet();
  const results = await run([{ name: 'components', command: `touch ${dir}/ran` }, { name: 'lint', command: 'true' }], { write, env: {}, skip: ['components'] });
  assert.deepEqual(results.map(({ name, result }) => [name, result]), [['components', 'skipped'], ['lint', 'success']]);
  assert.throws(() => readFileSync(join(dir, 'ran')));
});

test('a step sees the ledger folder it writes its test records to', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { write } = quiet();
  await run([{ name: 'node', command: 'echo "{}" > "$LEDGER/node.jsonl"' }], { write, env: { LEDGER: dir } });
  assert.equal(readFileSync(join(dir, 'node.jsonl'), 'utf8'), '{}\n');
});

// #3633: `Full suite after merge` names the fast job's failing tests only where they account for each red step, so the
// command writes each step's result beside the logs.
test('the command writes each step\'s result to the ledger as steps.json', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-steps-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // The discovery gate alone, and a step it skips.
  const run = spawnSync(process.execPath, ['scripts/ci-fast.mjs', dir, '--only', 'docs', '--skip', 'docs'], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '' } });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'steps.json'), 'utf8')), [{ name: 'discovery', result: 'success' }, { name: 'docs', result: 'skipped' }]);
});

test('the fast layer is the static checks, the node tests and the component tests', () => {
  assert.deepEqual(steps.map(step => step.name), ['discovery', 'docs', 'i18n', 'stale-words', 'temporary', 'probes', 'openapi', 'lint', 'typecheck', 'knip', 'device-size', 'node', 'components']);
  const command = name => steps.find(step => step.name === name).command;
  assert.match(command('node'), / 'tests\/\*\*\/\*\.test\.mjs'$/);
  // Offline, as `npm test` runs them (#266).
  assert.match(command('node'), /^node --import \.\/tests\/offline\.mjs --test /);
  // Whole here, a share of the files on each of CI's runners for them (#4182).
  assert.match(command('node'), / --test \$\{NODE_SHARD:\+--test-shard="\$NODE_SHARD"\} /);
  assert.doesNotMatch(command('components'), /shard/i);
  // Each test runner also writes its failing tests to the ledger, which `Full suite after merge` reads to name them (#3633).
  assert.match(command('node'), / --test-reporter=spec --test-reporter-destination=stdout --test-reporter=\.\/scripts\/node-test-failures\.mjs --test-reporter-destination="\$LEDGER\/node-failures\.jsonl" /);
  // A components step stopped at its limit, which writes no JSON report, still names what it ran (#3690).
  assert.match(command('components'), / --reporter=default \$\{GITHUB_ACTIONS:\+--reporter=github-actions\} --reporter=json --outputFile\.json="\$LEDGER\/components\.json" --reporter=\.\/scripts\/vitest-unfinished\.mjs --includeTaskLocation$/);
  // In CI the workflow restores or installs the browser; elsewhere the step installs it, behind the discovery gate.
  assert.match(command('components'), /^\{ \[ "\$\{CI:-\}" = true \] \|\| npx playwright install chromium; \} && DEBUG=vitest:browser\*,vite:deps COMPONENTS_START_LOG="\$LEDGER\/components-start\.log" npm run test:components /);
  const fastCase = readFileSync('ci.sh', 'utf8').match(/^ fast \| static \| components \| node\)\n([\s\S]*?)\n  ;;$/m)[1];
  assert.match(fastCase, /node scripts\/ci-fast\.mjs/);
  assert.doesNotMatch(fastCase, /install_chromium|playwright install/);
  // A restored npx folder is used with no registry request; a missing one is filled once.
  assert.match(command('openapi'), /^npm_config_cache="\$\{NPX_CACHE:-\$HOME\/\.npm\}" npx --prefer-offline --yes @redocly\/cli@[\d.]+ /);
  assert.deepEqual(steps.filter(step => step.gate).map(step => step.name), ['discovery']);
  // The one-thread checks keep their priority; the Device app's build and the test runners, which use every core, take what is left.
  assert.deepEqual(steps.filter(step => step.yields).map(step => step.name), ['device-size', 'node', 'components']);
  // The build leaves the component tests' browser the cores it starts on (#5791).
  assert.equal(steps.find(step => step.name === 'device-size').after, 'typecheck');
  assert.match(readFileSync('ci.sh', 'utf8'), /^ {2}node scripts\/ci-fast\.mjs "\$dir"/m);
});

test('the probes step fails on a probe that does not parse, and passes on ones that do', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-probes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const probes = join(dir, 'docs/engine-probes');
  mkdirSync(join(probes, 'nested'), { recursive: true });
  writeFileSync(join(probes, 'nested/fine.mjs'), 'const fine = 1;\n');
  writeFileSync(join(probes, 'nested/bad.mjs'), 'const again = 1;\nconst again = 2;\n');
  // The step's own command, in a throwaway checkout: its relative folder holds the fixtures.
  const { command } = steps.find(step => step.name === 'probes');
  const checked = spawnSync('bash', ['-c', command], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(checked.status, 0);
  assert.match(checked.stderr, /bad\.mjs/);
  assert.match(checked.stderr, /already been declared/);
  rmSync(join(probes, 'nested/bad.mjs'));
  assert.equal(spawnSync('bash', ['-c', command], { cwd: dir, encoding: 'utf8' }).status, 0);
});

test('typecheck reads no file that the tests running beside it write and delete', async t => {
  const { execFileSync } = await import('node:child_process');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const probes = ['test-results', 'playwright-report', 'ci-ledger'].map(folder => join(folder, `typecheck-probe-${process.pid}.ts`));
  for (const probe of probes) {
    mkdirSync(join(probe, '..'), { recursive: true });
    writeFileSync(probe, 'export const probe: number = "not a number";\n');
    t.after(() => rmSync(probe, { force: true }));
  }
  const { files } = JSON.parse(execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--showConfig'], { encoding: 'utf8' }));
  assert.ok(files.some(file => file.startsWith('./app/')), 'the program still holds the app');
  for (const probe of probes) assert.ok(!files.includes(`./${probe}`), probe);
});

test('a chosen step keeps the discovery gate before it', () => {
  const names = only => choose(steps, only).map(step => step.name);
  assert.deepEqual(names(['components']), ['discovery', 'components']);
  assert.deepEqual(names(['node', 'lint']), ['discovery', 'lint', 'node']);
  assert.deepEqual(names(['lint']), ['discovery', 'lint']);
  assert.deepEqual(names(undefined), steps.map(step => step.name));
});

// #1635: on 2026-12-05 the node step of a push to main hung for six hours, and its log named no test file, since a step's
// output is printed when it ends. A step that outlives its limit is stopped and red, and its log shows what still ran.
test('a step past its limit is stopped and red, naming the processes still running under it, and the others finish', async t => {
  const { execFileSync } = await import('node:child_process');
  // A child in a session of its own that ignores SIGTERM and keeps the step's output open, as a stray test process can;
  // it is left to the runner's own cleanup, not waited for, and removed here.
  const stray = `ci-fast-stray-${process.pid}`;
  t.after(() => { try { execFileSync('pkill', ['-KILL', '-f', stray]); } catch {} });
  const { written, write } = quiet();
  const started = Date.now();
  const results = await run([
    { name: 'node', command: `echo "tests/stuck.test.mjs started"; setsid bash -c 'trap "" TERM; while :; do sleep 0.2; done; # ${stray}' & exec bash -c 'trap "" TERM; while :; do sleep 0.2; done; # stuck-step'` },
    { name: 'lint', command: 'echo linted' },
  ], { write, env: {}, limit: 1000 });
  assert.ok(Date.now() - started < 15000, 'the run returns soon after the limit');
  assert.deepEqual(results, [{ name: 'node', result: 'failure', pastLimit: true }, { name: 'lint', result: 'success' }]);
  const text = written.join('');
  assert.match(text, /^fast node: still running 1 s after the run began, its limit: stopped\. What ran under it:$/m);
  assert.match(text, /# stuck-step/);
  assert.match(text, /tests\/stuck\.test\.mjs started/);
});

test('a slow gate leaves the steps after it less time, so no step outlives the run\'s limit', async () => {
  const { write } = quiet();
  const started = Date.now();
  const results = await run([
    { name: 'discovery', command: 'sleep 1.5', gate: true },
    { name: 'node', command: 'exec sleep 30' },
  ], { write, env: {}, limit: 2000 });
  assert.deepEqual(results, [{ name: 'discovery', result: 'success' }, { name: 'node', result: 'failure', pastLimit: true }]);
  assert.ok(Date.now() - started < 3000, 'the node step is stopped at the run\'s limit, not a whole limit after the gate');
});

test('a step\'s limit ends before the fast job\'s, with room for the job\'s setup, so its listing reaches the log', async () => {
  const { load } = await import('js-yaml');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  // The setup before the steps (checkout, dependencies and the browser on a cache miss) took up to 4 minutes.
  assert.ok(stepLimit / 60000 + 5 <= jobs.fast['timeout-minutes'], `${stepLimit / 60000} min of a step and its setup fit in the job's limit`);
});

// #5075: Chromium drops the requests it has pending when a network interface comes or goes, so a Docker network a node test
// made or removed failed a component test file beside it ("Failed to fetch dynamically imported module").
test('the tests that make Docker networks run after the component tests, and every node test still runs once', () => {
  const names = list => list.map(step => step.name);
  const both = splitNetworkTests(steps);
  assert.deepEqual(names(both), [...names(steps), 'node-networks']);
  const last = both.at(-1);
  assert.equal(last.after, 'components');
  assert.equal(last.yields, true);
  const filesOf = name => [...both.find(step => step.name === name).command.matchAll(/'(tests\/[^']+)'/g)].flatMap(([, pattern]) => globSync(pattern));
  assert.deepEqual(filesOf('node-networks').sort(), networkTests.map(name => `tests/${name}.test.mjs`).sort());
  assert.deepEqual([...filesOf('node'), ...filesOf('node-networks')].sort(), globSync('tests/**/*.test.mjs').sort());
  assert.match(last.command, /node-networks-failures\.jsonl/);
});

test('a run without the node tests or without the component tests keeps the node step whole', () => {
  assert.deepEqual(splitNetworkTests(steps, ['components']), steps);
  assert.deepEqual(splitNetworkTests(steps, ['node']), steps);
  const node = choose(steps, ['node']);
  assert.deepEqual(splitNetworkTests(node), node);
});

test('every node test that makes a Docker network is named in networkTests', () => {
  // By `docker network create`, or by what makes one for it: tests/gateway-docker.mjs's users, and the lane gateway itself.
  const makes = /['"]network['"], ?['"]create['"]|from '\.\/gateway-docker\.mjs'|from '\.\.\/scripts\/lane-gateway\.mjs'/;
  const found = globSync('tests/**/*.test.mjs').filter(file => file !== 'tests/ci-fast.test.mjs' && makes.test(readFileSync(file, 'utf8')));
  assert.deepEqual(found.sort(), networkTests.map(name => `tests/${name}.test.mjs`).sort());
});

test('a step waits for the step it comes after, green or red, and for none that does not run', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-after-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { write } = quiet();
  const second = { name: 'second', command: `[ -e ${dir}/ended ]`, after: 'first' };
  const first = { name: 'first', command: `sleep 0.3; touch ${dir}/ended; exit 1` };
  const result = async (list, skip) => (await run(list, { write, env: {}, skip })).map(step => [step.name, step.result]);
  assert.deepEqual(await result([second, first]), [['second', 'success'], ['first', 'failure']]);
  assert.deepEqual(await result([second, first], ['first']), [['second', 'success'], ['first', 'skipped']]);
  assert.deepEqual(await result([second]), [['second', 'success']]);
});

test('a stopped run starts no step that was still waiting', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-fast-stopped-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const program = join(dir, 'run.mjs');
  writeFileSync(program, `import { run } from ${JSON.stringify(join(process.cwd(), 'scripts/ci-fast.mjs'))};
const results = await run([{ name: 'first', command: 'kill -TERM $PPID; sleep 30' }, { name: 'second', command: 'touch ${dir}/ran', after: 'first' }], { env: {} });
console.log(JSON.stringify(results));
`);
  const stopped = spawnSync(process.execPath, [program], { encoding: 'utf8', timeout: 20000 });
  assert.deepEqual(JSON.parse(stopped.stdout.trim().split('\n').at(-1)), [{ name: 'first', result: 'cancelled' }, { name: 'second', result: 'cancelled' }], stopped.stderr);
  assert.throws(() => readFileSync(join(dir, 'ran')));
});
