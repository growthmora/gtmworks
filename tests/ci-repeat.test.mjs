import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { shardTimes } from '../scripts/browser-shards.mjs';
import { BUDGET_SECONDS, DEFAULT_EACH, LANES, SHARDS, UNMEASURED_SECONDS, UNSHARDED, parseEach, parseRepeat, planShards, playwrightArgs } from '../scripts/ci-repeat.mjs';

// A manual CI run repeats chosen browser tests (#2566): `gh workflow run ci.yml --ref <branch> -f repeat='<file>[:<grep>] ...'
// -f repeat_each=<n>` proves a flaky fix with no change to a CI file. The script turns the input into each shard's
// Playwright arguments; ci.sh passes them on, and the workflow gives each entry the shards the planner gives it (#2865).
const workflow = () => load(readFileSync('.github/workflows/ci.yml', 'utf8'));
const args = (repeat, shard, each) => execFileSync('node', ['scripts/ci-repeat.mjs', 'args', repeat, String(shard), String(each)], { encoding: 'utf8' }).trimEnd().split('\n');

test('an entry is a spec file, with a grep after a colon that may hold spaces', () => {
  assert.deepEqual(parseRepeat('tests/a.spec.ts'), [{ file: 'tests/a.spec.ts', grep: '' }]);
  assert.deepEqual(parseRepeat('tests/a.spec.ts:opens the chat tests/b.spec.ts tests/c.spec.ts:one › two'), [
    { file: 'tests/a.spec.ts', grep: 'opens the chat' },
    { file: 'tests/b.spec.ts', grep: '' },
    { file: 'tests/c.spec.ts', grep: 'one › two' },
  ]);
  assert.deepEqual(parseRepeat('  tests/a.spec.ts:a|b  \n tests/b.spec.ts '), [{ file: 'tests/a.spec.ts', grep: 'a|b' }, { file: 'tests/b.spec.ts', grep: '' }]);
  assert.deepEqual(parseRepeat(''), []);
  assert.deepEqual(parseRepeat(undefined), []);
});

// The job's hour (#2865): a run of 10 specs x 50 lost three shards to it. The planner reads each file's measured seconds
// (tests/browser-shard-times.json, one pass summed over its tests) and splits an entry by its repeats.
test('a small entry keeps one shard with every repeat', () => {
  const entry = { file: 'tests/settings-apps.spec.ts', grep: '' };
  assert.deepEqual(planShards([entry], 50, { 'settings-apps.spec.ts': 89 }), [{ entry, each: 50 }]);
});

test('a large entry splits into shards whose repeats add up to repeat_each, each within the budget', () => {
  const entry = { file: 'tests/conversations.spec.ts', grep: 'opens' };
  // 340 s a pass: six passes in a row fit the 35 minutes on each of four lanes, so 24 repeats a shard, and 50 is three.
  const shards = planShards([entry], 50, { 'conversations.spec.ts': 340 });
  assert.deepEqual(shards.map(shard => shard.each), [17, 17, 16]);
  assert.ok(shards.every(shard => shard.entry === entry));
  assert.equal(BUDGET_SECONDS, 35 * 60);
  assert.equal(LANES, 4);
});

test('an unmeasured spec counts as a slow one and is still split', () => {
  assert.ok(UNMEASURED_SECONDS >= 900);
  const entry = { file: 'tests/conversation-socket.spec.ts', grep: '' };
  const shards = planShards([entry], 50, { 'settings-apps.spec.ts': 89 });
  assert.deepEqual(shards.map(shard => shard.each), [8, 7, 7, 7, 7, 7, 7]);
  // A pass longer than the budget runs one repeat a shard, the smallest piece the planner can cut.
  assert.deepEqual(planShards([entry], 3, { 'conversation-socket.spec.ts': 9000 }).map(shard => shard.each), [1, 1, 1]);
});

test('entries keep their order, each entry\'s shards together', () => {
  const a = { file: 'tests/a.spec.ts', grep: '' };
  const b = { file: 'tests/b.spec.ts', grep: '' };
  assert.deepEqual(planShards([a, b], 10, { 'a.spec.ts': 1000, 'b.spec.ts': 10 }), [{ entry: a, each: 5 }, { entry: a, each: 5 }, { entry: b, each: 10 }]);
});

test('a shard gets its file as an escaped path filter, its grep, and the repeats with no retry and a trace on failure', () => {
  assert.deepEqual(playwrightArgs({ file: 'tests/agent-archive.spec.ts', grep: '' }, 20), ['tests/agent-archive\\.spec\\.ts', '--repeat-each=20', '--retries=0', '--trace=retain-on-failure']);
  assert.deepEqual(playwrightArgs({ file: 'tests/a.spec.ts', grep: 'opens a chat' }, 50), ['tests/a\\.spec\\.ts', '--grep=opens a chat', '--repeat-each=50', '--retries=0', '--trace=retain-on-failure']);
});

test('ci.sh gets each shard\'s arguments and its share of the repeats, one per line, a grep with spaces kept whole', () => {
  const repeat = 'tests/a.spec.ts:opens a chat tests/b.spec.ts';
  assert.deepEqual(args(repeat, 1, 5), ['tests/a\\.spec\\.ts', '--grep=opens a chat', '--repeat-each=5', '--retries=0', '--trace=retain-on-failure']);
  assert.deepEqual(args(repeat, 2, 5), ['tests/b\\.spec\\.ts', '--repeat-each=5', '--retries=0', '--trace=retain-on-failure']);
  const past = spawnSync('node', ['scripts/ci-repeat.mjs', 'args', repeat, '3', '5'], { encoding: 'utf8' });
  assert.equal(past.status, 1);
  assert.match(past.stderr, /shard 3 has no entry/);
  // Unmeasured, the default 20 repeats of each file go on three shards apiece, 7, 7 and 6: shards 4 to 6 are b's.
  assert.equal(args(repeat, 2, '').at(-3), '--repeat-each=7');
  assert.deepEqual(args(repeat, 6, '').slice(0, 2), ['tests/b\\.spec\\.ts', '--repeat-each=6']);
});

test('entries are not limited to the ten shards, but a plan past GitHub\'s matrix limit fails naming it', () => {
  const many = Array.from({ length: SHARDS + 1 }, (_, index) => `tests/s${index}.spec.ts`).join(' ');
  assert.equal(parseRepeat(many).length, SHARDS + 1);
  assert.throws(() => planShards(parseRepeat(many), 200, {}), /past GitHub's 256/);
  // Counted before a shard is made: a billion repeats fails at once with the limit.
  assert.throws(() => planShards(parseRepeat('tests/a.spec.ts'), 1e9, {}), /125000000 shards.*past GitHub's 256/);
  // However many shards a plan has, ten run at a time, as many as the queue's own run: the rest wait for a free leg.
  assert.equal(workflow().jobs.integration.strategy['max-parallel'], 10);
});

test('an input that cannot be placed fails with what to change', () => {
  assert.throws(() => parseRepeat('opens a chat'), /"opens" is no spec file/);
  assert.throws(() => parseRepeat('tests/a.spec.ts tests/b.spec.ts extra'), /"extra" follows tests\/b\.spec\.ts, which has no :<grep>/);
  assert.throws(() => parseRepeat('tests/a.spec.ts:'), /empty grep/);
  assert.throws(() => parseRepeat('tests/proxy/a.spec.ts'), /proxy spec/);
  assert.throws(() => parseRepeat('tests/chat-steps.spec.ts'), /matches no test on a shard/);
  // The files a shard cannot run are the ones the config leaves to the jobs of their own.
  const config = readFileSync('playwright.config.ts', 'utf8');
  for (const name of UNSHARDED) assert.ok(config.includes(`'${name}'`), name);
});

test('the repeats default to 20 and are a whole number of 1 or more', () => {
  assert.equal(parseEach(''), 20);
  assert.equal(parseEach(undefined), 20);
  assert.equal(parseEach('50'), 50);
  for (const bad of ['0', '-3', '2.5', 'many', '1e3']) assert.throws(() => parseEach(bad), /whole number/);
});

test('plan answers the shards the run needs, and every shard when nothing is repeated', () => {
  const plan = env => spawnSync('node', ['scripts/ci-repeat.mjs', 'plan'], { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '', ...env } });
  assert.equal(plan({ REPEAT: 'tests/role-check.spec.ts:a tests/activity-log.spec.ts', REPEAT_EACH: '2' }).stdout, 'repeat=true\nrepeat-shards=[1,2]\n');
  // activity-log is short and fits 50 on a shard; the role check is the slowest measured, and its tests share the lanes.
  const roleCheck = Math.ceil(50 / Math.floor(BUDGET_SECONDS * LANES / shardTimes()['role-check.spec.ts']));
  assert.ok(roleCheck > 1);
  assert.equal(plan({ REPEAT: 'tests/role-check.spec.ts:a tests/activity-log.spec.ts', REPEAT_EACH: '50' }).stdout, `repeat=true\nrepeat-shards=${JSON.stringify(Array.from({ length: roleCheck + 1 }, (_, n) => n + 1))}\n`);
  assert.equal(plan({ REPEAT: '', REPEAT_EACH: '' }).stdout, 'repeat=false\nrepeat-shards=[1,2,3,4,5,6,7,8,9,10]\n');
  // A list of only spaces is named a repeat run (ci.yml's `run-name`), so it fails rather than run the ordinary suites (#3662).
  const blank = plan({ REPEAT: '   ', REPEAT_EACH: '' });
  assert.equal(blank.status, 1);
  assert.match(blank.stderr, /only spaces; leave it empty/);
  const missing = plan({ REPEAT: 'tests/no-such-file.spec.ts' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no such spec file: tests\/no-such-file\.spec\.ts/);
  assert.equal(plan({ REPEAT: 'tests/addons.spec.ts', REPEAT_EACH: 'x' }).status, 1);
});

test('the workflow takes the inputs and runs the shards the planner counts', () => {
  const run = workflow();
  const inputs = run.on.workflow_dispatch.inputs;
  assert.equal(inputs.repeat.type, 'string');
  assert.equal(inputs.repeat_each.type, 'number');
  assert.equal(inputs.repeat_each.default, DEFAULT_EACH);
  const { integration, changes } = run.jobs;
  // The shards `plan` counts are the matrix's ten, and a run with no repeat keeps all ten.
  assert.match(integration.strategy.matrix.shard, /^\$\{\{ fromJSON\(needs\.changes\.outputs\.repeat-shards \|\| '\[1,2,3,4,5,6,7,8,9,10\]'\) \}\}$/);
  assert.equal(SHARDS, 10);
  const shard = integration.steps.find(step => step.name === 'integration');
  assert.equal(shard.run, './ci.sh integration --shard=${{ matrix.shard }}/10');
  // The planner's own answer decides, so an input of blanks the planner reads as none is none here too.
  assert.equal(shard.env.CI_REPEAT, "${{ needs.changes.outputs.repeat == 'true' && inputs.repeat || '' }}");
  // A repeat leg is diagnostic: its name is no queue shard's, and its timings never refresh the split.
  assert.equal(integration.name, "${{ needs.changes.outputs.repeat == 'true' && 'repeat' || 'integration' }} (${{ matrix.shard }})");
  assert.match(integration.if, /\(needs\.changes\.result == 'success' \|\| inputs\.repeat == ''\)/);
  assert.equal(integration.steps.find(step => step.name === "upload the shard's test times").if, "${{ always() && needs.changes.outputs.repeat != 'true' }}");
  assert.equal(shard.env.CI_REPEAT_EACH, '${{ inputs.repeat_each }}');
  // The planner splits by the lanes a shard really runs.
  assert.equal(shard.env.GTMWORKS_TEST_LANES, String(LANES));
  assert.equal(changes.steps.find(step => step.id === 'repeat').run, 'node scripts/ci-repeat.mjs plan');
  assert.match(changes.steps.find(step => step.id === 'classify').run, /if \[\[ \$REPEAT == true \]\]; then\n\s+areas=\$\(printf '%s\\n' components=false database=false integration=true specs=false install=false smoke=false boot=false\)/);
});

test('a manual run that repeats skips every other stage', () => {
  const { jobs } = workflow();
  for (const name of ['budgets', 'chat-open', 'cloud-verify', 'install-measure']) assert.match(jobs[name].if, /outputs\.repeat != 'true'/, name);
  // `check` expects the stages `repeat` skips to be skipped.
  const verdict = jobs.check.steps.find(step => step.name === 'all required stages green').env;
  for (const name of ['CHAT_OPEN_RUN', 'CLOUD_VERIFY_RUN']) assert.match(verdict[name], /outputs\.repeat != 'true'/, name);
});

test('ci.sh gives a shard its repeat entry in place of its spec files and the proxy suite', () => {
  const sh = readFileSync('ci.sh', 'utf8');
  const repeat = sh.match(/if \[\[ -n \$shard && -n \$\{CI_REPEAT:-\} \]\]; then\n([\s\S]*?)\n  elif \[\[ -n \$shard \]\]/)[1];
  assert.match(repeat, /proxy=false/);
  assert.match(repeat, /node scripts\/ci-repeat\.mjs args "\$CI_REPEAT" "\$\{shard%%\/\*\}" "\$\{CI_REPEAT_EACH:-\}"/);
  assert.match(repeat, /set -- "\$\{args\[@\]\}"/);
  assert.doesNotMatch(repeat, /browser-shards/);
});
