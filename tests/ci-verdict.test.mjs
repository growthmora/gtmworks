import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// The required `check` (#76, like Hermes `all-checks-pass`): a suite the first job did not ask for counts as passed only
// when it was skipped; a suite it asked for, or one whose need is unknown, must succeed; a failed or cancelled stage is
// always red. The navigation budgets are not a stage: they run on main only and never judge a pull request (#257, #805).
// The app image is a stage of its own (#403): it follows the browser suite's and the install proof's own answers and the
// required check waits for it. The install proof is one stage (#406): its job runs one matrix entry per area — the first
// install with Companies, Agents and backup; the proxy; the update; and the one-line install — so its one result is red
// when any area failed or was cancelled. The fast job's steps (scripts/ci-fast.mjs, #258) are listed one by one, and
// each must succeed; its component tests may be skipped only when the first job did not ask for them, and the node tests are
// skipped there and judged by the one result of their own job's shards (#4182).
const script = resolve('scripts/ci-verdict.mjs');
const stages = ['IMAGE', 'SANDBOX_IMAGE', 'DATABASE', 'SMOKE', 'BOOT', 'PLUGIN_BEFORE', 'INTEGRATION', 'SPECS', 'AREA_SPECS', 'FLAKY_REPEAT', 'CHAT_OPEN', 'CLOUD_VERIFY', 'INSTALL'];
const fastSteps = 'discovery=success docs=success i18n=success probes=success openapi=success lint=success typecheck=success knip=success node=skipped components=success';
const green = {
  CHANGES_RESULT: 'success', FAST_RESULT: 'success', NODE_RESULT: 'success', FAST_STEPS: fastSteps, COMPONENTS_RUN: 'true',
  ...Object.fromEntries(stages.flatMap(stage => [[`${stage}_RUN`, 'true'], [`${stage}_RESULT`, 'success']])),
};
const run = overrides => {
  const env = { PATH: process.env.PATH, ...green, ...overrides };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete env[key];
  return spawnSync(process.execPath, [script], { encoding: 'utf8', env });
};
const verdict = overrides => run(overrides).status;

test('every stage green passes', () => {
  assert.equal(verdict({}), 0);
});

// #2494: a pull request runs the light stage only. The browser shards, the image, the chat's open time, the cloud walk and
// the install proof are not asked for and pass skipped, and the stages it did ask for (the database, the repeated specs)
// are still red when failed or skipped. The queue's `check` asks for every one of them.
test('a light pull request passes with every queue stage skipped, and a stage it asked for is red when it failed', () => {
  const skipped = Object.fromEntries(['IMAGE', 'SANDBOX_IMAGE', 'INTEGRATION', 'CHAT_OPEN', 'CLOUD_VERIFY', 'INSTALL'].flatMap(stage => [[`${stage}_RUN`, 'false'], [`${stage}_RESULT`, 'skipped']]));
  assert.equal(verdict(skipped), 0);
  assert.equal(verdict({ ...skipped, SPECS_RUN: 'true', SPECS_RESULT: 'success' }), 0);
  for (const result of ['failure', 'cancelled', 'skipped']) assert.equal(verdict({ ...skipped, SPECS_RUN: 'true', SPECS_RESULT: result }), 1, result);
  // The queue asks for the whole suite: a shard, the image, the chat, the cloud walk or an install area not green is red.
  for (const stage of ['IMAGE', 'SANDBOX_IMAGE', 'INTEGRATION', 'CHAT_OPEN', 'CLOUD_VERIFY', 'INSTALL']) {
    assert.equal(verdict({ [`${stage}_RUN`]: 'true', [`${stage}_RESULT`]: 'skipped' }), 1, stage);
    assert.equal(verdict({ [`${stage}_RUN`]: 'true', [`${stage}_RESULT`]: 'failure' }), 1, stage);
  }
});

// #2800 (decision 0175): the merge queue and a push to main run the fast gate. The smoke set and the boot proof are asked
// for and must be green; the browser shards, the image, the chat's open time, the cloud walk and the install proof are
// not, and pass skipped, as they run after the merge in `Full suite after merge` and block nothing.
test('the fast gate passes with the whole suite skipped, and is red when the smoke set or the boot proof is not green', () => {
  const gate = Object.fromEntries(['IMAGE', 'SANDBOX_IMAGE', 'INTEGRATION', 'SPECS', 'AREA_SPECS', 'FLAKY_REPEAT', 'CHAT_OPEN', 'CLOUD_VERIFY', 'INSTALL'].flatMap(stage => [[`${stage}_RUN`, 'false'], [`${stage}_RESULT`, 'skipped']]));
  assert.equal(verdict(gate), 0);
  for (const stage of ['SMOKE', 'BOOT']) {
    for (const result of ['failure', 'cancelled', 'skipped']) assert.equal(verdict({ ...gate, [`${stage}_RESULT`]: result }), 1, `${stage} ${result}`);
  }
});

test('a document-only change passes with every long suite skipped', () => {
  assert.equal(verdict(Object.fromEntries(stages.flatMap(stage => [[`${stage}_RUN`, 'false'], [`${stage}_RESULT`, 'skipped']]))), 0);
});

for (const stage of stages) {
  test(`${stage}: skipped passes only when the first job did not ask for it`, () => {
    assert.equal(verdict({ [`${stage}_RUN`]: 'false', [`${stage}_RESULT`]: 'skipped' }), 0);
    assert.equal(verdict({ [`${stage}_RESULT`]: 'skipped' }), 1);
    assert.equal(verdict({ [`${stage}_RUN`]: '', [`${stage}_RESULT`]: 'skipped' }), 1);
    assert.equal(verdict({ [`${stage}_RUN`]: undefined, [`${stage}_RESULT`]: 'skipped' }), 1);
  });

  test(`${stage}: a failed or cancelled run is red, even where it could have been skipped`, () => {
    for (const result of ['failure', 'cancelled']) {
      assert.equal(verdict({ [`${stage}_RESULT`]: result }), 1, result);
      assert.equal(verdict({ [`${stage}_RUN`]: 'false', [`${stage}_RESULT`]: result }), 1, result);
    }
  });
}

// #405 (replacing the draft rule of #333): a draft pull request runs what a ready one runs. A heavy suite its files need
// may not pass by being skipped, whatever the pull request's draft state, and the verdict reads no draft state at all; a
// suite nobody asked for still passes skipped.
const skippedHeavy = Object.fromEntries(stages.map(stage => [`${stage}_RESULT`, 'skipped']));
const notAsked = Object.fromEntries(stages.map(stage => [`${stage}_RUN`, 'false']));

test("a draft's skipped heavy suite is red when its files need it", () => {
  assert.equal(verdict({ DRAFT: 'true', LIVE_DRAFT: 'true', ...skippedHeavy }), 1);
  assert.equal(verdict(skippedHeavy), 1);
});

test('a skipped heavy suite nobody asked for still passes on a draft', () => {
  assert.equal(verdict({ DRAFT: 'true', LIVE_DRAFT: 'true', ...skippedHeavy, ...notAsked }), 0);
});

// #2407: a title or body edited alone starts `check` and no suite, so the fast job passes skipped there alone. A fast
// job that ran is judged as any other run is, and only the edit's own flag may excuse a skipped one.
test('a pull request edited alone passes with the fast job and every suite skipped, and only there', () => {
  const edit = { EDIT_ONLY: 'true', FAST_RESULT: 'skipped', NODE_RESULT: 'skipped', FAST_STEPS: '', COMPONENTS_RUN: 'false', ...notAsked, ...skippedHeavy };
  assert.equal(verdict(edit), 0);
  for (const result of ['failure', 'cancelled']) assert.equal(verdict({ ...edit, FAST_RESULT: result }), 1, result);
  for (const result of ['failure', 'cancelled']) assert.equal(verdict({ ...edit, NODE_RESULT: result }), 1, `node ${result}`);
  assert.equal(verdict({ ...edit, FAST_RESULT: 'success', NODE_RESULT: 'success', FAST_STEPS: fastSteps, COMPONENTS_RUN: 'true' }), 0);
  assert.equal(verdict({ ...edit, FAST_RESULT: 'success', NODE_RESULT: 'success', FAST_STEPS: fastSteps.replace('lint=success', 'lint=failure') }), 1);
  for (const flag of ['false', '', undefined]) assert.equal(verdict({ ...edit, EDIT_ONLY: flag }), 1, String(flag));
});

test('check reads no draft state: no live step, no pull request permission and no draft flag for the verdict', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { check } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  assert.equal(check.permissions['pull-requests'], undefined);
  assert.equal(check.steps.some(step => step.id === 'live'), false);
  assert.equal(check.steps.at(-1).env.DRAFT, undefined);
  assert.equal(check.steps.at(-1).env.LIVE_DRAFT, undefined);
});

// The browser suite runs in 8 shards (#335, #404, #653, #710) with fail-fast off: GitHub's one result for the matrix is a failure or
// cancelled when any shard is, so it alone judges them.
test('integration is red when one shard failed or was cancelled, green when all passed', () => {
  assert.equal(verdict({ INTEGRATION_RESULT: 'success' }), 0);
  for (const result of ['failure', 'cancelled']) assert.equal(verdict({ INTEGRATION_RESULT: result }), 1, result);
});

test('the integration job runs as 10 shards, and check reads the matrix result (#335, #404, #653, #710, #755, #2494)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const { integration, check } = jobs;
  // #2494: a pull request runs no shard; every run that asks for the browser suite has every shard.
  // A manual run with `repeat` (#2566) runs the shards its planner splits by time; any other run gets all ten (tests/ci-repeat.test.mjs).
  assert.equal(integration.strategy.matrix.shard, "${{ fromJSON(needs.changes.outputs.repeat-shards || '[1,2,3,4,5,6,7,8,9,10]') }}");
  const steps = integration.steps;
  const suite = steps.findIndex(step => step.name === 'integration');
  assert.equal(steps[suite].run, './ci.sh integration --shard=${{ matrix.shard }}/10');
  // Matrix legs share one outputs namespace, so per-shard outputs could overwrite each other: none are written.
  assert.equal(integration.outputs, undefined);
  const env = check.steps.at(-1).env;
  assert.equal(env.INTEGRATION_RESULT, '${{ needs.integration.result }}');
  const uploads = steps.filter(step => step.uses?.startsWith('actions/upload-artifact@'));
  assert.ok(uploads.length >= 3);
  for (const upload of uploads) assert.match(upload.with.name, /-\$\{\{ matrix\.shard \}\}$/, upload.with.name);
  // The proxy suite runs once, in shard 1; every argument after `integration` but --shard reaches the browser suite,
  // and --shard becomes the shard's spec files (#653, tests/browser-shards.test.mjs).
  const ci = readFileSync('ci.sh', 'utf8');
  assert.match(ci, /\[\[ -n \$shard \]\] && \[\[ \$shard != 1\/\* \]\] && proxy=false/);
  // A shard's files would widen any filter given beside them, so a shard takes no other argument.
  assert.match(ci, /\[\[ -n \$shard && \$# -gt 0 \]\] && \{ echo "the browser suite runs a shard with no other arguments: \$\*" >&2; exit 2; \}/);
  assert.match(ci, /if \[\[ \$proxy == true \]\]; then npm run test:e2e:proxy; fi/);
  assert.match(ci, /npm run test:e2e -- "\$\{files\[@\]\}" "\$@"\n/);
});

// #2317: a pull request over the repeat's budget of spec files is asked for the browser suite once and for no repeat, so its
// own `check` waits on the shards, the image, the chat's open time and the cloud walk, and passes with the repeat skipped.
test('a pull request over the specs budget is judged by the browser suite, not the repeat (#2317)', () => {
  const over = { SPECS_RUN: 'false', SPECS_RESULT: 'skipped', INSTALL_RUN: 'false', INSTALL_RESULT: 'skipped' };
  assert.equal(verdict(over), 0);
  for (const stage of ['IMAGE', 'SANDBOX_IMAGE', 'INTEGRATION', 'CHAT_OPEN', 'CLOUD_VERIFY']) {
    for (const result of ['failure', 'cancelled', 'skipped']) assert.equal(verdict({ ...over, [`${stage}_RESULT`]: result }), 1, `${stage} ${result}`);
  }
});

// #2545: a pull request that closes an issue labelled `flaky` repeats that issue's tests 50 times with no retry, in a job of
// its own that `changes` asks for once it has read the closed issues, and `check` is red when the job it asked for is not
// green. A pull request that closes no flaky issue, the queue, main and a manual run answer `false` and the job is skipped.
test('the flaky repeat is a job of its own: asked for by `changes` on a pull request, 50 repeats with no retry, and check reads its result (#2545)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const job = jobs['flaky-repeat'];
  assert.ok(job, 'the workflow has a flaky-repeat job');
  assert.deepEqual(job.needs, ['changes']);
  assert.equal(job.if, "${{ !cancelled() && github.event_name == 'pull_request' && needs.changes.outputs.flaky-repeat == 'true' }}");
  // Its own job, never a step of `specs`, which already runs into its limit (#2530).
  assert.ok(jobs.specs.steps.every(step => !String(step.run ?? '').includes('flaky-repeat')), 'specs repeats no flaky issue');
  const step = job.steps.find(entry => entry.name === 'flaky-repeat');
  // The issues' titles and bodies reach the script as a file, never inside a command line.
  assert.equal(step.env.FLAKY_TESTS, '${{ toJSON(matrix.runner.tests) }}');
  assert.match(step.run, /printf '%s' "\$FLAKY_TESTS" > "\$RUNNER_TEMP\/flaky-tests\.json"/);
  assert.match(step.run, /\.\/ci\.sh flaky-repeat "\$RUNNER_TEMP\/flaky-tests\.json"/);
  assert.ok(job.steps.every(entry => !/matrix\.runner/.test(entry.run ?? '')), 'no title inside a command');
  // The plan's runners share the repeats (#5097): one that fails stops no other and is let pass by nothing, so the matrix's
  // one result, which `check` reads below, is red when any runner's is.
  assert.equal(job.strategy.matrix.runner, "${{ fromJSON(needs.changes.outputs.flaky-runners || '[{}]') }}");
  assert.equal(job.strategy['fail-fast'], false);
  assert.equal(job['continue-on-error'], undefined);
  assert.equal(step['continue-on-error'], undefined);
  for (const upload of job.steps.filter(entry => entry.with?.name)) assert.match(upload.with.name, /-\$\{\{ matrix\.runner\.shard \}\}$/, 'each runner uploads under a name of its own');
  assert.equal(Number(step.env.GTMWORKS_TEST_LANES), (await import('../scripts/flaky-repeat.mjs')).LANES, 'the plan counts the lanes the job has');
  assert.ok(job['timeout-minutes'] >= 30, 'a ceiling for a hang, well clear of its slowest green run');
  // `changes` reads the closed issues once each, from the event's own payload, and answers both outputs.
  const read = jobs.changes.steps.find(entry => entry.id === 'flaky');
  assert.equal(read.run, 'node scripts/flaky-repeat.mjs plan');
  assert.equal(read.env.PR_BODY, '${{ github.event.pull_request.body }}');
  // Every event of the pull request reads the body, an edit's too (#2545). An edit alone, told as `classify` tells it, then
  // reads the head's runs (#4674) and hands the tests they answer for to the job that judges the edit.
  assert.equal(read.if, undefined);
  const classify = jobs.changes.steps.find(entry => entry.id === 'classify');
  for (const key of ['EVENT_ACTION', 'BASE_FROM']) assert.equal(read.env[key], classify.env[key], key);
  assert.equal(read.env.HEAD_SHA, '${{ github.event.pull_request.head.sha }}');
  assert.equal(read.env.RUN_ID, '${{ github.run_id }}');
  assert.equal(jobs.changes.permissions.checks, 'read');
  assert.equal(jobs.changes.permissions.actions, 'read');
  assert.equal(job.name, 'flaky-repeat ${{ matrix.runner.name }}');
  assert.equal(jobs['edit-code-result'].steps.find(entry => entry.id === 'edit').env.FLAKY_ON_HEAD, '${{ needs.changes.outputs.flaky-on-head }}');
  for (const name of ['flaky-runners', 'flaky-on-head']) assert.equal(jobs.changes.outputs[name], `\${{ steps.flaky.outputs.${name} }}`);
  assert.equal(jobs.changes.outputs['flaky-repeat'], '${{ steps.flaky.outputs.flaky-repeat }}');
  assert.equal(jobs.changes.permissions.issues, 'read');
  // `check` waits for it and reads the answer `changes` gave, not the event: a push answers `false` through the same step.
  const env = jobs.check.steps.at(-1).env;
  assert.equal(env.FLAKY_REPEAT_RUN, '${{ needs.changes.outputs.flaky-repeat }}');
  assert.equal(env.FLAKY_REPEAT_RESULT, '${{ needs.flaky-repeat.result }}');
  assert.ok(jobs.check.needs.includes('flaky-repeat'));
  // ci.sh runs the script with the lanes up, and the arm is listed in its usage.
  const ci = readFileSync('ci.sh', 'utf8');
  const start = ci.indexOf('\n flaky-repeat)');
  assert.ok(start >= 0, 'ci.sh has a flaky-repeat arm');
  const arm = ci.slice(start, ci.indexOf('\n  ;;', start));
  assert.match(arm, /start_lanes\n  wait_lanes\n  LANE=0 bash scripts\/web\.sh build\n  GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=\$lanes node scripts\/flaky-repeat\.mjs run "\$tests"/);
  assert.doesNotMatch(arm, /--retries=[1-9]/, 'no retry');
  assert.ok(ci.includes('| specs | area-specs | flaky-repeat | disorder <seed> | chat-open |'), 'the usage lists the stage');
});

test('the flaky repeat: skipped passes only when `changes` answered false, and a failed or cancelled run is red (#2545)', () => {
  const green = { FLAKY_REPEAT_RUN: 'true', FLAKY_REPEAT_RESULT: 'success' };
  assert.equal(verdict(green), 0);
  for (const result of ['failure', 'cancelled', 'skipped']) assert.equal(verdict({ FLAKY_REPEAT_RUN: 'true', FLAKY_REPEAT_RESULT: result }), 1, result);
  assert.equal(verdict({ FLAKY_REPEAT_RUN: 'false', FLAKY_REPEAT_RESULT: 'skipped' }), 0);
  for (const result of ['failure', 'cancelled']) assert.equal(verdict({ FLAKY_REPEAT_RUN: 'false', FLAKY_REPEAT_RESULT: result }), 1, result);
  // A `changes` job that failed answers nothing: the repeat is then asked for, and its skip is red with it.
  assert.equal(verdict({ CHANGES_RESULT: 'failure', FLAKY_REPEAT_RUN: '', FLAKY_REPEAT_RESULT: 'skipped' }), 1);
});

// #3536: a pull request runs, once, the browser specs of the app areas it changes, in a job of its own that `changes` hands
// the list; `check` is red when the list was not empty and the job is not green, and the job runs on a pull request only.
test('the area specs stage: skipped passes only with no list, and a failed, cancelled or skipped run of a list is red (#3536)', () => {
  assert.equal(verdict({ AREA_SPECS_RUN: 'true', AREA_SPECS_RESULT: 'success' }), 0);
  for (const result of ['failure', 'cancelled', 'skipped']) assert.equal(verdict({ AREA_SPECS_RUN: 'true', AREA_SPECS_RESULT: result }), 1, result);
  assert.equal(verdict({ AREA_SPECS_RUN: 'false', AREA_SPECS_RESULT: 'skipped' }), 0);
  for (const result of ['failure', 'cancelled']) assert.equal(verdict({ AREA_SPECS_RUN: 'false', AREA_SPECS_RESULT: result }), 1, result);
  // The stage alone failing turns the verdict red: it is a stage the script knows, not a name it ignores.
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { PATH: process.env.PATH, ...green, AREA_SPECS_RUN: 'true', AREA_SPECS_RESULT: 'failure' } });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /AREA_SPECS_RUN=true AREA_SPECS_RESULT=failure/);
});

test('the area specs job runs on a pull request only, from the list `changes` gives, and check reads it (#3536)', async () => {
  const { load } = await import('js-yaml');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const job = jobs['area-specs'];
  assert.ok(job, 'the workflow has an area-specs job');
  assert.deepEqual(job.needs, ['changes']);
  assert.equal(job.if, "${{ !cancelled() && github.event_name == 'pull_request' && needs.changes.outputs.area-specs-run == 'true' }}");
  assert.ok(job['timeout-minutes'] >= 30, 'a ceiling for a hang');
  const step = job.steps.find(entry => entry.name === 'area specs');
  // The list reaches the script through the environment, never inside the command's text.
  assert.equal(step.env.AREA_SPECS, '${{ needs.changes.outputs.area-specs }}');
  assert.equal(step.env.AREA_SPECS_LEFT, '${{ needs.changes.outputs.area-specs-left }}');
  assert.doesNotMatch(step.run, /\$\{\{/);
  assert.match(step.run, /\.\/ci\.sh area-specs "--shard=\$AREA_SPECS_SHARD" "\$\{specs\[@\]\}"/);
  // The specs are split over the runners the plan asks for (#4182): every one runs, and one red part does not hide another.
  assert.equal(step.env.AREA_SPECS_SHARD, '${{ matrix.shard }}/${{ strategy.job-total }}');
  assert.equal(job.strategy.matrix.shard, "${{ fromJSON(needs.changes.outputs.area-specs-shards || '[1]') }}");
  assert.equal(job.strategy['fail-fast'], false);
  assert.equal(jobs.changes.outputs['area-specs-shards'], '${{ steps.classify.outputs.area-specs-shards }}');
  assert.equal(jobs.changes.outputs['area-specs-run'], '${{ steps.classify.outputs.area-specs-run }}');
  assert.equal(jobs.changes.outputs['area-specs'], '${{ steps.classify.outputs.area-specs }}');
  const classify = jobs.changes.steps.find(entry => entry.id === 'classify').run;
  // #3557: the plan leaves out the `specs` stage's own list, and an unreadable one leaves out nothing.
  assert.ok(classify.includes('bash scripts/pr-specs.sh "$BASE_SHA" > "$RUNNER_TEMP/repeated-specs" || : > "$RUNNER_TEMP/repeated-specs"'), 'the specs stage\'s list is read');
  assert.match(classify, /node scripts\/area-specs\.mjs plan "\$RUNNER_TEMP\/repeated-specs" < "\$RUNNER_TEMP\/changed-files"/);
  // #3563: the list is left out only when the `specs` stage repeats exactly it: `specs=true` and within the repeat's budget.
  // #3745: the budget is the repeat's own rule, of files and of measured minutes, and an answer it cannot give leaves out nothing.
  assert.ok(classify.includes('over=$(node scripts/ci-areas.mjs --over-spec-budget < "$RUNNER_TEMP/repeated-specs") || over=true'), 'the repeat\'s own budget is read');
  assert.ok(classify.includes(`if [[ $(sed -n 's/^specs=//p' <<< "$areas") != true || $over != false ]]; then`), 'the guard reads the stage\'s answer and the budget');
  assert.ok(classify.indexOf(': > "$RUNNER_TEMP/repeated-specs"\n') < classify.indexOf('node scripts/area-specs.mjs plan'), 'the list is emptied before the plan reads it');
  assert.ok(jobs.check.needs.includes('area-specs'), 'the required check waits for the stage');
  const env = jobs.check.steps.at(-1).env;
  assert.equal(env.AREA_SPECS_RUN, "${{ github.event_name == 'pull_request' && needs.changes.outputs.area-specs-run == 'true' }}");
  assert.equal(env.AREA_SPECS_RESULT, '${{ needs.area-specs.result }}');
  // Evaluated for each event: only a pull request with a list runs it; the queue, main and a manual run never do.
  const evaluate = (source, context) => new Function('github', 'needs', 'cancelled',
    `return (${source.replace(/^\$\{\{|\}\}$/g, '').trim().replace(/\b(github|needs)((?:\.[\w-]+)+)/g, path => path.split('.').map((part, n) => (n ? `?.[${JSON.stringify(part)}]` : part)).join(''))});`,
  )(context.github, context.needs, () => false);
  const needs = run => ({ changes: { result: 'success', outputs: run === undefined ? {} : { 'area-specs-run': run } } });
  for (const event of ['pull_request', 'merge_group', 'push', 'workflow_dispatch']) {
    assert.equal(evaluate(job.if, { github: { event_name: event }, needs: needs('true') }), event === 'pull_request', event);
    assert.equal(evaluate(env.AREA_SPECS_RUN, { github: { event_name: event }, needs: needs('true') }), event === 'pull_request', event);
  }
  // No list, and a run that never planned (an edit, the queue, main: no output at all), start nothing and ask for nothing.
  for (const run of ['false', undefined]) {
    assert.equal(evaluate(job.if, { github: { event_name: 'pull_request' }, needs: needs(run) }), false, String(run));
    assert.equal(evaluate(env.AREA_SPECS_RUN, { github: { event_name: 'pull_request' }, needs: needs(run) }), false, String(run));
  }
  // ci.sh runs the listed specs once: no repeat, the measured and alone projects left to their jobs.
  const ci = readFileSync('ci.sh', 'utf8');
  const start = ci.indexOf('\n area-specs)');
  assert.ok(start >= 0, 'ci.sh has an area-specs arm');
  const arm = ci.slice(start, ci.indexOf('\n  ;;', start));
  assert.match(arm, /GTMWORKS_HOSTED_ELSEWHERE=true npx playwright test "\$\{filters\[@\]\}"$/);
  assert.doesNotMatch(arm, /--repeat-each/);
  assert.ok(arm.includes('the area-specs stage selected other files than it was given'), 'the listed files are checked first');
  // The job's lanes are the ones the budget was planned for, beside the map (scripts/area-specs.mjs).
  const { LANES } = await import('../scripts/area-specs.mjs');
  assert.equal(step.env.GTMWORKS_TEST_LANES, String(LANES));
});

// #2342, #2432: the repeated specs stage runs only on a pull request that adds or changes a browser spec, and repeats
// exactly those spec files ten times with no retry: --repeat-each=10 and --retries=0, and no --only-changed, whose
// helper imports would select the whole suite.
test('the repeated specs stage runs on a pull request only, and check reads its result (#2342)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const specs = jobs.specs;
  assert.ok(specs, 'the workflow has a specs job');
  assert.deepEqual(specs.needs, ['changes']);
  assert.equal(specs.if, "${{ !cancelled() && github.event_name == 'pull_request' && (needs.changes.result != 'success' || needs.changes.outputs.specs != 'false') }}");
  const step = specs.steps.find(entry => entry.name === 'specs');
  assert.equal(step.run, './ci.sh specs "$BASE_SHA"');
  // The runners the plan asks for share the ten repeats (#4182), each a whole number of them, so all ten run.
  assert.equal(specs.strategy.matrix.shard, "${{ fromJSON(needs.changes.outputs.specs-shards || '[1]') }}");
  assert.equal(specs.strategy['fail-fast'], false);
  assert.equal(step.env.SPECS_RUNNERS, '${{ strategy.job-total }}');
  assert.match(readFileSync('ci.sh', 'utf8'), /\n  repeats=\$\(\(10 \/ \$\{SPECS_RUNNERS:-1\}\)\)\n/);
  const { specRepeats, specRunners } = await import('../scripts/ci-areas.mjs');
  for (const seconds of [1, 60, 200, 300, 900]) assert.equal(specRepeats % specRunners(['tests/a.spec.ts'], { 'a.spec.ts': seconds }), 0, `${seconds} s`);
  assert.deepEqual([60, 300, 900].map(seconds => specRunners(['tests/a.spec.ts'], { 'a.spec.ts': seconds })), [1, 2, 5]);
  assert.equal(step.env.BASE_SHA, '${{ github.event.pull_request.base.sha }}');
  const env = jobs.check.steps.at(-1).env;
  assert.equal(env.SPECS_RUN, "${{ github.event_name == 'pull_request' && needs.changes.outputs.specs != 'false' }}");
  assert.equal(env.SPECS_RESULT, '${{ needs.specs.result }}');
  assert.ok(jobs.check.needs.includes('specs'), 'the required check waits for the stage');
  // The arm runs the spec files the pull request adds or changes ten times with no retry, on the base the pull
  // request's merge commit tests against.
  const ci = readFileSync('ci.sh', 'utf8');
  const start = ci.indexOf('\n specs)');
  assert.ok(start >= 0, 'ci.sh has a specs arm');
  const arm = ci.slice(start, ci.indexOf('\n  ;;', start));
  assert.match(arm, /shift\n  base=\$\{1:-\}/, 'the base is the argument after specs');
  // #3557: the spec files come from scripts/pr-specs.sh, the one list the `area-specs` plan also leaves out, whose own
  // failure fails the stage, never an empty list.
  assert.ok(arm.includes('if ! bash scripts/pr-specs.sh "$base" > "$changed_file"; then'), 'the stage reads the one list');
  assert.ok(arm.includes('the specs stage cannot read the spec files this pull request changes'), 'a list it cannot read fails the stage');
  assert.ok(arm.includes('while IFS= read -r -d \'\' spec; do changed+=("$spec"); done < "$changed_file"'), 'NUL-separated paths');
  const list = readFileSync('scripts/pr-specs.sh', 'utf8');
  assert.match(list, /if \[\[ \$\(git log -1 --format=%s HEAD\) =~ \^Merge\\ \[0-9a-f\]\{40\}\\ into\\ \[0-9a-f\]\{40\}\$ \]\]; then tested=\$\(git rev-parse HEAD\^1\); fi/);
  // The pull request's own spec files, from a NUL-separated diff whose own failure fails the list.
  assert.ok(list.includes(`git diff --no-ext-diff --no-renames --name-only -z --diff-filter=d "$tested" HEAD -- "\${paths[@]}" > "$changed_file"`), 'the diff reads the pull request\'s own files');
  assert.match(list, /^paths=\('tests\/\*\.spec\.ts' 'tests\/\*\*\/\*\.spec\.ts'\)$/m, 'its browser specs, unless the node and component tests are asked for (#4182)');
  assert.ok(list.includes('if ! git diff'), 'the diff\'s failure is read');
  assert.ok(list.includes('the specs list cannot read the diff against $tested'), 'a missing base fails the list');
  assert.ok(list.includes('while IFS= read -r -d \'\' spec; do [[ $spec == tests/proxy/* ]] || printf \'%s\\0\' "$spec"; done < "$changed_file"'), 'NUL-separated paths, the proxy suite excluded');
  assert.doesNotMatch(arm, /--only-changed/, 'a changed helper is no reason to repeat the specs that import it (#2432)');
  // #2432: a helper-only change has no spec to repeat, and the stage is skipped instead of running the whole suite.
  assert.match(arm, /if \(\( \$\{#changed\[@\]\} == 0 \)\); then/);
  assert.match(arm, /exit 0/);
  // Playwright reads a positional argument as a regex, so the arm escapes each path and checks the list it selected is
  // exactly the pull request's before the repeats count as passed.
  assert.ok(arm.includes(`filters+=("$(printf '%s' "$spec" | sed 's/[.[\\*^$()+?{}|]/\\\\&/g')")`), 'each path is escaped for Playwright');
  assert.ok(arm.includes('npx playwright test "${filters[@]}" --list --reporter=json'), 'the selected files are listed');
  assert.ok(arm.includes('[[ $listed == "$expected" ]]'), 'the listed files must be the pull request\'s');
  // #3598: the functional specs repeat on the lanes; a changed spec of the `alone` or `measured` project repeats after
  // them, apart, with every lane but lane 0 stopped and one lane, as `chat-open` and `budgets` give it the machine to
  // itself: beside the other lanes' stacks its first opens read past its one-second budget.
  assert.ok(arm.includes('npx playwright test "${filters[@]}" --project=alone --project=measured --list --reporter=json --pass-with-no-tests'), 'the measured specs are the ones those projects list');
  assert.match(arm, /GTMWORKS_TEST_LANES=\$lanes npx playwright test "\$\{functional\[@\]\}" --repeat-each=\$repeats --retries=0 \|\| status=\$\?/);
  const measuredRun = arm.indexOf('if (( ${#measured[@]} > 0 )); then');
  assert.ok(measuredRun > arm.indexOf('"${functional[@]}" --repeat-each=$repeats'), 'the measured repeats run after the functional ones');
  const measuredArm = arm.slice(measuredRun);
  assert.ok(measuredArm.indexOf('npx --no-install supabase stop --project-id "repo-lane-$n"') < measuredArm.indexOf('--project=alone --project=measured --no-deps'), 'the other lanes are stopped first');
  assert.match(measuredArm, /for \(\(n = 1; n < lanes; n\+\+\)\)/, 'every lane but lane 0');
  // #3609's review: a lane that does not stop fails the stage, and the functional repeats' report and lane 0's server log
  // stay where the job uploads them, apart from the measured repeats'.
  assert.ok(measuredArm.includes('if ! npx --no-install supabase stop --project-id "repo-lane-$n" > "playwright-report/lane-$n-stop.log" 2>&1; then'), 'a stop is checked');
  assert.match(measuredArm, /did not have the machine to themselves[^\n]*\n\s+status=1/, 'a lane that did not stop fails the stage');
  assert.ok(measuredArm.includes('mv playwright-report/html playwright-report/html-functional'), 'the functional report is kept');
  assert.ok(measuredArm.includes('mv playwright-report/server.log playwright-report/server-functional.log'), 'lane 0\'s functional server log is kept');
  assert.doesNotMatch(measuredArm, /mktemp/, 'nothing leaves the folders the job uploads');
  assert.ok(measuredArm.indexOf('rm -rf playwright-report/html-functional') < measuredArm.indexOf('mv playwright-report/html playwright-report/html-functional'), 'a report from an earlier run is replaced, never nested');
  const log = specs.steps.find(entry => entry.with?.name === 'lane-server-log-specs-functional-${{ matrix.shard }}');
  assert.deepEqual([log?.if, log?.with.path], ['always()', 'playwright-report/server-functional.log'], 'the functional server log is kept whatever the result');
  const upload = specs.steps.find(entry => entry.with?.name === 'playwright-report-specs-functional-${{ matrix.shard }}');
  assert.equal(upload?.with.path, 'playwright-report/html-functional/');
  assert.equal(upload.if, 'always()');
  assert.match(measuredArm, /GTMWORKS_TEST_LANES=1 npx playwright test "\$\{measured\[@\]\}" --project=alone --project=measured --no-deps --repeat-each=\$repeats --retries=0 \|\| status=\$\?/);
  assert.match(arm, /\(\( \$\{#functional\[@\]\} > 0 \)\) \|\| lanes=1\n  load_images/, 'a change to measured specs alone starts lane 0 only');
  assert.match(arm, /exit "\$status"$/, 'either repeat\'s failure fails the stage, and neither hides the other');
  assert.doesNotMatch(arm, /GTMWORKS_HOSTED_ELSEWHERE/);
});

// #421: the chat's open time runs in a job of its own, on the pull request too, so the browser shards no longer share
// its machine; `check` judges it by the browser suite's own answer and the job's one result.
test('the chat-open job runs the one command and check reads its result (#421)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const chatOpen = jobs['chat-open'];
  assert.ok(chatOpen, 'the workflow has a chat-open job');
  assert.deepEqual(chatOpen.needs, ['changes']);
  assert.equal(chatOpen.if, "${{ !cancelled() && (needs.changes.result != 'success' || (needs.changes.outputs.integration == 'true' && needs.changes.outputs.repeat != 'true')) }}");
  assert.equal(chatOpen.steps.find(step => step.name === 'chat open').run, './ci.sh chat-open');
  const env = jobs.check.steps.at(-1).env;
  assert.equal(env.CHAT_OPEN_RUN, "${{ (needs.changes.outputs.integration == 'true' && needs.changes.outputs.repeat != 'true') || needs.changes.result != 'success' }}");
  assert.equal(env.CHAT_OPEN_RESULT, '${{ needs.chat-open.result }}');
});

// #1221 (vault decision 0100): the walk a cloud session runs before a push (`npm run cloud:verify`) is a stage of CI, switched
// by the browser suite's own answer, and `check` judges it by the rule every stage has: asked for and not green is red.
test('the cloud walk: green passes; failed, cancelled, or skipped while asked for is red; skipped when not asked for passes (#1221)', () => {
  assert.equal(verdict({ CLOUD_VERIFY_RUN: 'true', CLOUD_VERIFY_RESULT: 'success' }), 0, 'green');
  assert.equal(verdict({ CLOUD_VERIFY_RUN: 'true', CLOUD_VERIFY_RESULT: 'failure' }), 1, 'failed');
  assert.equal(verdict({ CLOUD_VERIFY_RUN: 'true', CLOUD_VERIFY_RESULT: 'cancelled' }), 1, 'cancelled');
  assert.equal(verdict({ CLOUD_VERIFY_RUN: 'true', CLOUD_VERIFY_RESULT: 'skipped' }), 1, 'skipped when asked for');
  assert.equal(verdict({ CLOUD_VERIFY_RUN: 'false', CLOUD_VERIFY_RESULT: 'skipped' }), 0, 'skipped when not asked for');
  // A walk nobody asked for that ran and failed, or whose answer is unknown, is still red.
  assert.equal(verdict({ CLOUD_VERIFY_RUN: 'false', CLOUD_VERIFY_RESULT: 'failure' }), 1);
  assert.equal(verdict({ CLOUD_VERIFY_RUN: undefined, CLOUD_VERIFY_RESULT: 'skipped' }), 1);
  assert.equal(verdict({ CLOUD_VERIFY_RESULT: undefined }), 1, 'no result at all');
});

test('the cloud-verify job walks with the browser suite\'s answer, keeps its screenshots, and check reads its result (#1221)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const walk = jobs['cloud-verify'];
  assert.ok(walk, 'the workflow has a cloud-verify job');
  assert.deepEqual(walk.needs, ['changes']);
  assert.equal(walk.if, "${{ !cancelled() && (needs.changes.result != 'success' || ((needs.changes.outputs.integration == 'true' || needs.changes.outputs.cloud-walk == 'true') && needs.changes.outputs.repeat != 'true')) }}", 'with the full browser suite, and on a pull request that can break the walk');
  assert.equal(jobs.changes.outputs['cloud-walk'], '${{ steps.classify.outputs.cloud-walk }}');
  assert.equal(walk.steps.find(step => step.name === 'walk the cloud journey').run, './ci.sh cloud-verify');
  const shots = walk.steps.find(step => step.name === 'upload the walk\'s screenshots');
  assert.ok(shots, 'the walk\'s screenshots are uploaded');
  assert.equal(shots.if, 'always()', 'kept whether the walk passed or failed');
  assert.equal(shots.with.path, 'test-results/cloud-verify/');
  const env = jobs.check.steps.at(-1).env;
  assert.equal(env.CLOUD_VERIFY_RUN, "${{ ((needs.changes.outputs.integration == 'true' || needs.changes.outputs.cloud-walk == 'true') && needs.changes.outputs.repeat != 'true') || needs.changes.result != 'success' }}");
  assert.equal(env.CLOUD_VERIFY_RESULT, '${{ needs.cloud-verify.result }}');
  // The arm brings the stack up and walks it, writing the screenshots where the job uploads them.
  const ci = readFileSync('ci.sh', 'utf8');
  const start = ci.indexOf('\n cloud-verify)');
  assert.ok(start >= 0, 'ci.sh has a cloud-verify arm');
  const arm = ci.slice(start, ci.indexOf('\n  ;;', start));
  assert.ok(arm.indexOf('npm run cloud:up') >= 0 && arm.indexOf('npm run cloud:up') < arm.indexOf('npm run cloud:verify -- --out test-results/cloud-verify'), arm);
  // The stack stops however the bring-up or the walk ended, and the arm's status is theirs.
  assert.ok(arm.indexOf('npm run cloud:verify') < arm.indexOf('npm run cloud:down'), arm);
  assert.match(arm, /exit "\$walked"$/);
});

// #410: a job that runs past its `timeout-minutes` ends as a failure or as cancelled, the two ways GitHub ends it, and
// either turns the required check red for the install proof and the browser suite alike.
test('a job that ran past its limit turns check red', () => {
  for (const stage of ['INSTALL', 'INTEGRATION', 'CLOUD_VERIFY']) {
    for (const result of ['failure', 'cancelled']) assert.equal(verdict({ [`${stage}_RESULT`]: result }), 1, `${stage}=${result}`);
  }
});

// The install proof runs as a matrix (#406) with fail-fast off: GitHub's one result for the matrix is a failure or
// cancelled when any area is, so it alone judges them, and a skipped install passes only when it was not asked for.
test('the install proof is red when one area failed or was cancelled, green when all passed', () => {
  assert.equal(verdict({ INSTALL_RESULT: 'success' }), 0);
  for (const result of ['failure', 'cancelled']) assert.equal(verdict({ INSTALL_RESULT: result }), 1, result);
  assert.equal(verdict({ INSTALL_RUN: 'false', INSTALL_RESULT: 'skipped' }), 0);
  for (const run of [undefined, '', 'true', 'agents,companies']) assert.equal(verdict({ INSTALL_RUN: run, INSTALL_RESULT: 'skipped' }), 1, String(run));
  // A pull request that runs the Turn's two areas (#2368) is judged like any other run the first job asked for.
  assert.equal(verdict({ INSTALL_RUN: 'agents,companies', INSTALL_RESULT: 'success' }), 0);
});

test('the install job runs as one matrix of one entry per area on a fresh Docker machine each, and check reads its one result (#406)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const { install, check } = jobs;
  assert.equal(install.name, 'install-${{ matrix.area }}');
  // #2368: the first job names the areas, every one on main and in the queue and the Turn's two on a pull request; a
  // missing answer falls back to every area.
  assert.equal(install.strategy['fail-fast'], false);
  assert.match(install.strategy.matrix.area, /^\$\{\{ fromJSON\(needs\.changes\.outputs\.install-areas \|\| '.+'\) \}\}$/);
  assert.equal(jobs.changes.outputs['install-areas'], '${{ steps.classify.outputs.install-areas }}');
  assert.deepEqual(install.needs, ['changes', 'image', 'sandbox-image']);
  assert.ok(check.needs.includes('install'), 'the required check waits for the proof');
  const env = check.steps.at(-1).env;
  assert.equal(env.INSTALL_RUN, '${{ needs.changes.outputs.install }}');
  assert.equal(env.INSTALL_RESULT, '${{ needs.install.result }}');
  // Matrix legs share one outputs namespace, so per-area outputs could overwrite each other: none are written.
  assert.equal(install.outputs, undefined);
});

test('the image build is judged by the browser suite\'s own answer: failed or cancelled is red, skipped passes only when nothing needed it (#403)', () => {
  assert.equal(verdict({}), 0);
  for (const result of ['failure', 'cancelled']) assert.equal(verdict({ IMAGE_RESULT: result }), 1, result);
  assert.equal(verdict({ IMAGE_RUN: 'false', IMAGE_RESULT: 'skipped' }), 0);
  for (const run of [undefined, '', 'true']) assert.equal(verdict({ IMAGE_RUN: run, IMAGE_RESULT: 'skipped' }), 1, String(run));
});

// #411: a manual run with both inputs off asks for no browser or install suite, and still starts the image job because the
// measurement loads that build (#408). `check` must read the image as asked for there, or a successful build would be
// marked skipped and turn the required check red.
test('a manual run with both suites off asks check for the image the measurement loads', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const expression = jobs.check.steps.at(-1).env.IMAGE_RUN;
  const evaluate = (source, context) => new Function('github', 'needs',
    `return (${source.replace(/^\$\{\{|\}\}$/g, '').trim().replace(/\b(github|needs)((?:\.\w+)+)/g, path => path.replaceAll('.', '?.'))});`,
  )(context.github, context.needs);
  const asked = evaluate(expression, {
    github: { event_name: 'workflow_dispatch' },
    needs: { changes: { result: 'success', outputs: { integration: 'false', install: 'false' } } },
  });
  assert.equal(asked, true, 'the image is asked for on a manual run');
  assert.equal(verdict({ IMAGE_RUN: String(asked), IMAGE_RESULT: 'success' }), 0);
  // A skipped image that was asked for is red: a manual run whose build was skipped must not pass.
  assert.equal(verdict({ IMAGE_RUN: String(asked), IMAGE_RESULT: 'skipped' }), 1);
});

test('check passes with no navigation budgets at all: a pull request never runs them (#257, #805)', () => {
  assert.equal(verdict({ BUDGETS_RUN: undefined, BUDGETS_RESULT: undefined }), 0);
  assert.equal(verdict({ BUDGETS_RESULT: 'failure' }), 0);
});

test('classification, the fast job and the node tests must succeed', () => {
  for (const key of ['CHANGES_RESULT', 'FAST_RESULT', 'NODE_RESULT']) {
    for (const result of ['failure', 'cancelled', 'skipped', undefined]) assert.equal(verdict({ [key]: result }), 1, `${key}=${result}`);
  }
});

test('a failing lint step is listed red and every other fast step green', () => {
  const { status, stdout } = run({ FAST_RESULT: 'failure', FAST_STEPS: fastSteps.replace('lint=success', 'lint=failure') });
  assert.equal(status, 1);
  const listed = Object.fromEntries([...stdout.matchAll(/^fast (\S+): (\S+)$/gm)].map(match => [match[1], match[2]]));
  assert.deepEqual(listed, { ...Object.fromEntries(fastSteps.split(' ').map(pair => pair.split('='))), lint: 'failure' });
});

test('a fast step that failed is red even when the job reports success', () => {
  assert.equal(verdict({ FAST_STEPS: fastSteps.replace('knip=success', 'knip=failure') }), 1);
  assert.equal(verdict({ FAST_STEPS: fastSteps.replace('node=skipped', 'node=cancelled') }), 1);
});

test('a fast job that listed no steps is red and says so', () => {
  for (const steps of ['', undefined]) {
    const { status, stdout } = run({ FAST_RESULT: 'failure', FAST_STEPS: steps });
    assert.equal(status, 1);
    assert.match(stdout, /^fast: no step results$/m);
  }
  assert.equal(verdict({ FAST_STEPS: '' }), 1);
});

test('the component tests may be skipped only when the first job did not ask for them', () => {
  const skipped = fastSteps.replace('components=success', 'components=skipped');
  assert.equal(verdict({ COMPONENTS_RUN: 'false', FAST_STEPS: skipped }), 0);
  assert.equal(verdict({ COMPONENTS_RUN: 'true', FAST_STEPS: skipped }), 1);
  assert.equal(verdict({ COMPONENTS_RUN: '', FAST_STEPS: skipped }), 1);
  assert.equal(verdict({ COMPONENTS_RUN: 'true', FAST_STEPS: fastSteps.replace(' components=success', '') }), 1);
  assert.equal(verdict({ COMPONENTS_RUN: 'false', FAST_STEPS: fastSteps.replace('components=success', 'components=failure') }), 1);
  assert.equal(verdict({ COMPONENTS_RUN: 'false', FAST_STEPS: fastSteps.replace('components=success', 'components=cancelled') }), 1);
  assert.equal(verdict({ COMPONENTS_RUN: undefined, FAST_STEPS: skipped }), 1);
  assert.equal(verdict({ COMPONENTS_RUN: 'false', FAST_STEPS: fastSteps.replace('lint=success', 'lint=skipped') }), 1);
});

test('ci.yml decides the suites in its first job, gates each suite on it, and judges check with this verdict', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const workflow = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const { jobs } = workflow;
  const classify = jobs.changes.steps.find(step => step.id === 'classify');
  assert.match(classify.run, /node scripts\/ci-areas\.mjs \$main < "\$RUNNER_TEMP\/changed-files"/);
  // The fast job's component step reads this output; without it the step would always run and never be skippable.
  assert.equal(jobs.changes.outputs.components, '${{ steps.classify.outputs.components }}');
  // The image build follows the browser suite's own answer (#403), and now the install proof's too (#406).
  for (const [job, output] of [['database', 'database'], ['smoke', 'smoke'], ['boot', 'boot'], ['plugin-before', 'plugin-before']]) {
    assert.equal(jobs.changes.outputs[output], `\${{ steps.classify.outputs.${output} }}`, output);
    assert.deepEqual(jobs[job].needs, ['changes'], job);
    assert.equal(jobs[job].if, `\${{ !cancelled() && (needs.changes.result != 'success' || needs.changes.outputs.${output} != 'false') }}`, job);
  }
  assert.equal(jobs.changes.outputs.install, '${{ steps.classify.outputs.install }}');
  // A manual run builds the image even with nothing asked: the measurement runs on every manual run (#408). A pull
  // request asks for no browser suite, so it builds no image (#2494).
  assert.equal(jobs.image.if, "${{ !cancelled() && (needs.changes.result != 'success' || needs.changes.outputs.integration == 'true' || needs.changes.outputs.install != 'false' || github.event_name == 'workflow_dispatch') }}");
  // The install proof is one job under today's install condition and a successful image build (#406).
  assert.deepEqual(jobs.install.needs, ['changes', 'image', 'sandbox-image']);
  assert.equal(jobs.install.if, "${{ !cancelled() && needs.image.result == 'success' && needs.sandbox-image.result == 'success' && (needs.changes.result != 'success' || needs.changes.outputs.install != 'false') }}");
  // The browser suite takes the image the image job built, and does not start when that build failed (#403).
  assert.deepEqual(jobs.integration.needs, ['changes', 'image']);
  // A manual run whose `repeat` the planner rejected starts no shard (#2680); any other failed `changes` still runs them all.
  assert.equal(jobs.integration.if, "${{ always() && !cancelled() && needs.image.result == 'success' && (needs.changes.result == 'success' || inputs.repeat == '') && (needs.changes.result != 'success' || needs.changes.outputs.integration != 'false') }}");
  // The images job only warms a cache: it cannot fail a run, and check, database and integration do not wait for it (#259).
  assert.equal(jobs['supabase-images']['continue-on-error'], true);
  assert.deepEqual(jobs['supabase-images'].needs, ['changes']);
  const step = jobs.check.steps.at(-1);
  assert.equal(step.run, 'node scripts/ci-verdict.mjs');
  assert.equal(jobs.check.if, '${{ always() }}');
  assert.deepEqual(jobs.check.needs, ['changes', 'fast', 'node', 'image', 'sandbox-image', 'database', 'smoke', 'boot', 'plugin-before', 'integration', 'chat-open', 'cloud-verify', 'specs', 'area-specs', 'flaky-repeat', 'install', 'edit-code-result']);
  // The image build is judged by what the full browser suite or the install proof asked for, by the job's own result,
  // and by the manual run the measurement always makes (#403, #411); a pull request asks for none (#2494).
  assert.equal(step.env.IMAGE_RUN, "${{ needs.changes.outputs.integration == 'true' || needs.changes.outputs.install != 'false' || github.event_name == 'workflow_dispatch' }}");
  assert.equal(step.env.IMAGE_RESULT, '${{ needs.image.result }}');
  // The install proof is judged by its own answer and its job's result, red when any area was (#406).
  assert.equal(step.env.INSTALL_RUN, '${{ needs.changes.outputs.install }}');
  assert.equal(step.env.INSTALL_RESULT, '${{ needs.install.result }}');
  // The fast gate's smoke set and boot proof are judged by their own answers and results (#2800).
  for (const [stage, name] of [['smoke', 'SMOKE'], ['boot', 'BOOT'], ['plugin-before', 'PLUGIN_BEFORE']]) {
    assert.equal(step.env[`${name}_RUN`], `\${{ needs.changes.outputs.${stage} }}`, stage);
    assert.equal(step.env[`${name}_RESULT`], `\${{ needs.${stage}.result }}`, stage);
  }
  for (const key of Object.keys(green)) assert.ok(step.env[key], key);
  assert.deepEqual(Object.keys(step.env).filter(key => /BUDGETS|VISUAL|LANE/.test(key)), []);
  // The fast job runs on every change, and a title or body edited alone skips it (#2407).
  assert.deepEqual(jobs.fast.needs, ['changes']);
  assert.equal(jobs.fast.if, "${{ !cancelled() && needs.changes.outputs.edit-only != 'true' }}");
  assert.equal(step.env.EDIT_ONLY, '${{ needs.changes.outputs.edit-only }}');
  assert.equal(jobs.fast.outputs.steps, '${{ steps.fast.outputs.steps }}');
  assert.equal(step.env.FAST_STEPS, '${{ needs.fast.outputs.steps }}');
  assert.equal(step.env.COMPONENTS_RUN, '${{ needs.changes.outputs.components }}');
  const fast = jobs.fast.steps.find(entry => entry.id === 'fast');
  assert.equal(fast.run, './ci.sh fast');
  // The node tests run on every change the fast job runs on, each file in one shard, and only there (#4182).
  assert.equal(jobs.fast.env.NODE_TESTS, 'false');
  assert.deepEqual(jobs.node.needs, jobs.fast.needs);
  assert.equal(jobs.node.if, jobs.fast.if);
  assert.equal(step.env.NODE_RESULT, '${{ needs.node.result }}');
  const nodeTests = jobs.node.steps.find(entry => entry.id === 'tests');
  assert.equal(nodeTests.run, './ci.sh node');
  assert.equal(nodeTests.env.NODE_SHARD, '${{ matrix.shard }}/${{ strategy.job-total }}');
  assert.deepEqual(jobs.node.strategy.matrix.shard, jobs.node.strategy.matrix.shard.map((_, index) => index + 1), 'every share of the files has its shard');
  assert.equal(jobs.node.strategy['fail-fast'], false);
  assert.equal(jobs.fast.env.COMPONENTS, "${{ needs.changes.result == 'success' && needs.changes.outputs.components || 'true' }}");
});

// #408: the profile-size measurement is not a stage: it runs on main and on a manual run only, and no pull request
// waits for it.
test('check waits for no measurement: the profile-size measurement is no stage of the verdict (#408)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  assert.equal(jobs.check.needs.includes('install-measure'), false, 'check needs no measurement job');
  assert.deepEqual(Object.keys(jobs.check.steps.at(-1).env).filter(key => /MEASURE/.test(key)), [], 'the verdict reads no measurement');
});

test('the fast job restores its dependencies by lock-file hash and the browser by version, never the bundler cache (#218, #258)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { steps } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.fast;
  const uses = (action, path) => steps.filter(step => step.uses?.startsWith(`actions/cache/${action}@`) && step.with.path.includes(path));
  const index = step => steps.indexOf(step);
  const fast = steps.findIndex(step => step.id === 'fast');
  for (const [path, key] of [['node_modules', /hashFiles\('package-lock\.json'\)/], ['ms-playwright', /steps\.browser-version\.outputs\.version/]]) {
    const [restore] = uses('restore', path);
    const [save] = uses('save', path);
    assert.ok(restore && save, path);
    assert.match(restore.with.key, key, path);
    assert.equal(save.with.key, restore.with.key, path);
    assert.equal(save.with.path, restore.with.path, path);
    assert.equal(restore.with['restore-keys'], undefined, `${path}: an exact key only`);
    // Saved right after a fresh install, before any test can write a cache of its own into it.
    assert.ok(index(restore) < index(save) && index(save) < fast, path);
    assert.match(save.if, new RegExp(`steps\\.${restore.id}\\.outputs\\.cache-hit != 'true'`), path);
  }
  const [modules] = uses('save', 'node_modules');
  assert.deepEqual(modules.with.path.split('\n').map(line => line.trim()).filter(Boolean), ['node_modules', '!node_modules/.vite', '!node_modules/.cache']);
  assert.ok(!steps.some(step => step.with?.cache), 'no package-manager cache beside the restored dependencies');
  // A miss installs exactly what a hit restores: the browser alone, on the image's own system packages and fonts, so a
  // component test draws the same on every run (no --with-deps on one run and not the next).
  const version = steps.find(step => step.id === 'browser-version');
  assert.match(version.run, /\$ImageOS/);
  assert.match(version.run, /\$ImageVersion/);
  assert.ok(!steps.some(step => /ldd|install-deps|with-deps/.test(step.run ?? '')), 'no system packages on one run only');
  assert.equal(steps.find(step => /playwright install/.test(step.run ?? '')).run, 'npx playwright install chromium');
  // The OpenAPI linter has an npm cache of its own (its manifest and its npx install), keyed by its pinned version, so a
  // hit lints with no registry request.
  const linter = (await import('../scripts/ci-fast.mjs')).steps.find(step => step.name === 'openapi').command.match(/@redocly\/cli@([\d.]+)/)[1];
  const [npxRestore] = uses('restore', 'npx-cache');
  const [npxSave] = uses('save', 'npx-cache');
  assert.ok(npxRestore && npxSave, 'the linter cache is restored and saved');
  assert.ok(npxRestore.with.key.endsWith(`-redocly-${linter}`), npxRestore.with.key);
  assert.equal(npxSave.with.key, npxRestore.with.key);
  assert.equal(npxSave.with.path, npxRestore.with.path);
  assert.equal(steps.find(step => step.id === 'fast').env.NPX_CACHE, npxRestore.with.path);
  assert.ok(index(npxRestore) < fast && fast < index(npxSave), 'saved after the fast step has filled it');
  assert.match(npxSave.if, new RegExp(`steps\\.${npxRestore.id}\\.outputs\\.cache-hit != 'true'`));
  // The browser key names the one Playwright in the lock file, which Vitest's provider and the browser suite both load.
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const versions = new Set(Object.entries(lock.packages).filter(([path]) => /(^|\/)node_modules\/playwright-core$/.test(path)).map(([, entry]) => entry.version));
  assert.equal(versions.size, 1, [...versions].join(', '));
});

// Omar, 2026-11-17: the navigation budgets run on a push to main and on a manual run, never on a pull request, and no
// pull request waits for them (#257, #805). Each job's condition is read for every event.
test('a pull request starts no navigation-budget job, and check needs none of them (#257, #805)', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const mainJobs = ['budgets'];
  for (const name of mainJobs) {
    assert.ok(jobs[name], name);
    const condition = jobs[name].if ?? '';
    assert.match(condition, /github\.event_name == '(push|workflow_dispatch)'/, `${name} names the events it runs on`);
    assert.doesNotMatch(condition.replace(/github\.event_name == '(push|workflow_dispatch)'/g, ''), /event_name|pull_request/, `${name} has no other event test`);
    assert.doesNotMatch(condition, /\|\|\s*needs\.changes\.result/, `${name} cannot start because classification failed`);
  }
  for (const [name, job] of Object.entries(jobs)) if (!mainJobs.includes(name)) {
    for (const need of [job.needs ?? []].flat()) assert.ok(!mainJobs.includes(need), `${name} waits for ${need}`);
  }
});

test('the browser and install suites never run by default on a manual run: their inputs default to off', async () => {
  const { load } = await import('js-yaml');
  const { readFileSync } = await import('node:fs');
  const workflow = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const inputs = workflow.on.workflow_dispatch.inputs;
  for (const name of ['e2e', 'install']) assert.deepEqual({ type: inputs[name].type, default: inputs[name].default }, { type: 'boolean', default: false }, name);
  const classify = workflow.jobs.changes.steps.find(step => step.id === 'classify');
  assert.equal(classify.env.E2E, '${{ inputs.e2e }}');
  assert.equal(classify.env.INSTALL, '${{ inputs.install }}');
  assert.match(classify.run, /integration=\$E2E/);
  assert.match(classify.run, /install=\$INSTALL/);
});

// #2867: a newer push or edit cancels a pull request's run in progress (ci.yml's concurrency group), and that run's
// `check` still runs (`always()`). It is no failure then: the newer run judges the pull request, so the superseded one
// passes naming it. A run cancelled on the current head with no newer run (a cancel by hand, a job past its ceiling) is
// still red.
test('a run a newer run for the pull request superseded is told apart from any other cancel', async () => {
  const { superseded } = await import('../scripts/ci-verdict.mjs');
  const runs = [{ id: 100, head_sha: 'aaaaaaa1' }, { id: 90, head_sha: 'bbbbbbb1' }];
  // A newer push moved the head: this run no longer judges the pull request.
  assert.match(superseded({ runId: '90', headSha: 'bbbbbbb1', runs }), /run 100 on head aaaaaaa/);
  // On the same head only an edit's run is superseded by a newer one: edits have a concurrency group of their own, so a
  // newer edit never cancels a push run, and a push run cancelled by hand or past its ceiling stays red after an edit.
  const sameHead = [{ id: 100, head_sha: 'aaaaaaa1' }, { id: 90, head_sha: 'aaaaaaa1' }];
  assert.match(superseded({ runId: '90', headSha: 'aaaaaaa1', edit: true, runs: sameHead }), /run 100 on the same head/);
  assert.equal(superseded({ runId: '90', headSha: 'aaaaaaa1', edit: false, runs: sameHead }), '');
  assert.equal(superseded({ runId: '100', headSha: 'aaaaaaa1', runs }), '', 'the newest run is superseded by nothing');
  assert.equal(superseded({ runId: '100', headSha: 'aaaaaaa1', runs: [] }), '');
  // A same-named branch on another repository is not this pull request.
  assert.equal(superseded({ runId: '90', headSha: 'bbbbbbb1', headRepo: 'o/r', runs: [{ id: 100, head_sha: 'aaaaaaa1', head_repo: 'fork/r' }] }), '');
  assert.match(superseded({ runId: '90', headSha: 'bbbbbbb1', headRepo: 'o/r', runs: [{ id: 100, head_sha: 'aaaaaaa1', head_repo: 'o/r' }] }), /run 100/);
});

// #2881: two pull requests opened from one branch share its runs list, and the concurrency group is the pull request's
// (refs/pull/<n>/merge), so the other one's newer run cancelled nothing here. Only a run GitHub lists this pull request on
// supersedes it; a fork's run lists none and is told by its head repository and branch, as before.
test('a newer run of another pull request on the same branch supersedes nothing', async () => {
  const { superseded } = await import('../scripts/ci-verdict.mjs');
  const other = { id: 100, head_sha: 'aaaaaaa1', head_repo: 'o/r', prs: [8] };
  assert.equal(superseded({ runId: '90', headSha: 'bbbbbbb1', headRepo: 'o/r', prNumber: '7', runs: [other] }), '');
  assert.equal(superseded({ runId: '90', headSha: 'aaaaaaa1', headRepo: 'o/r', prNumber: '7', edit: true, runs: [other] }), '', 'nor an edit of it');
  assert.match(superseded({ runId: '90', headSha: 'bbbbbbb1', headRepo: 'o/r', prNumber: '7', runs: [other, { ...other, id: 95, prs: [7] }] }), /run 95 on head aaaaaaa/);
  assert.match(superseded({ runId: '90', headSha: 'bbbbbbb1', headRepo: 'o/r', prNumber: '7', runs: [{ ...other, prs: [8, 7] }] }), /run 100/, 'a run listing both pull requests');
  assert.match(superseded({ runId: '90', headSha: 'bbbbbbb1', headRepo: 'fork/r', prNumber: '7', runs: [{ ...other, head_repo: 'fork/r', prs: [] }] }), /run 100/, 'a fork\'s run, which lists no pull request');
  assert.equal(superseded({ runId: '90', headSha: 'bbbbbbb1', headRepo: 'o/r', prNumber: '7', runs: [{ ...other, head_repo: 'fork/r', prs: [7] }] }), '', 'the head repository still answers');
});

test('a superseded cancelled run passes naming the newer run, and a cancel on the current head is still red', () => {
  const cancelled = { FAST_RESULT: 'cancelled', DATABASE_RESULT: 'cancelled' };
  assert.equal(verdict(cancelled), 1, 'cancelled with no newer run');
  assert.equal(verdict({ ...cancelled, SUPERSEDED_BY: '' }), 1, 'an empty answer is no newer run');
  const passed = run({ ...cancelled, SUPERSEDED_BY: 'run 100 on head aaaaaaa' });
  assert.equal(passed.status, 0);
  assert.match(passed.stdout, /superseded by run 100 on head aaaaaaa/);
});

// The command the first step of `check` runs, with a `gh` stub that prints the workflow's pull request runs on the branch.
// `Full suite after merge`'s runs are its own list when one is given (#3626), and CI's otherwise.
const supersededCommand = (runs, env, fullSuiteRuns = runs) => {
  const dir = mkdtempSync(join(tmpdir(), 'ci-superseded-'));
  const output = join(dir, 'output');
  writeFileSync(join(dir, 'runs.jsonl'), runs.map(r => JSON.stringify(r)).join('\n'));
  writeFileSync(join(dir, 'full-suite.jsonl'), fullSuiteRuns.map(r => JSON.stringify(r)).join('\n'));
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "$@" >> "$GH_ARGS"\ncase "$*" in *full-suite.yml*) cat "$FULL_SUITE_RUNS" ;; *) cat "$RUNS" ;; esac\n', { mode: 0o755 });
  const result = spawnSync(process.execPath, [script, 'superseded'], {
    encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH}`, RUNS: join(dir, 'runs.jsonl'), FULL_SUITE_RUNS: join(dir, 'full-suite.jsonl'), GH_ARGS: join(dir, 'args'), GITHUB_OUTPUT: output, REPO: 'o/r', RUN_ID: '90', HEAD_SHA: 'bbbbbbb1', HEAD_REF: 'feature', ...env },
  });
  const answer = { ...result, output: readFileSync(output, 'utf8'), args: existsSync(join(dir, 'args')) ? readFileSync(join(dir, 'args'), 'utf8') : '' };
  rmSync(dir, { recursive: true, force: true });
  return answer;
};

test('the superseded step reads the newer runs for the branch and writes its answer for the verdict', () => {
  const newer = supersededCommand([{ id: 100, head_sha: 'aaaaaaa1' }, { id: 90, head_sha: 'bbbbbbb1' }]);
  assert.equal(newer.status, 0, newer.stderr);
  assert.match(newer.output, /^by=run 100 on head aaaaaaa/m);
  assert.match(newer.args, /actions\/workflows\/ci\.yml\/runs\?event=pull_request&branch=feature/);
  assert.match(newer.args, /prs: \[\.pull_requests\[\]\?\.number\]/, 'the runs are read with their pull requests');
  const alone = supersededCommand([{ id: 90, head_sha: 'bbbbbbb1' }]);
  assert.equal(alone.status, 0);
  assert.match(alone.output, /^by=$/m);
  const another = supersededCommand([{ id: 100, head_sha: 'aaaaaaa1', prs: [8] }, { id: 90, head_sha: 'bbbbbbb1', prs: [7] }], { PR_NUMBER: '7' });
  assert.match(another.output, /^by=$/m, 'another pull request\'s newer run on the branch');
  const ours = supersededCommand([{ id: 100, head_sha: 'aaaaaaa1', prs: [7] }, { id: 90, head_sha: 'bbbbbbb1', prs: [7] }], { PR_NUMBER: '7' });
  assert.match(ours.output, /^by=run 100 on head aaaaaaa/m);
});

// #3626: a newer manual run on a branch other than main cancels the older one in progress (ci.yml's and full-suite.yml's
// concurrency), on any head. Its `check` still runs: the superseded one passes naming the newer manual run, so the pull
// request's `check` on that head is not turned red by it. A manual run cancelled with no newer one stays red.
test('a manual whole-suite run a newer manual run on the branch superseded does not fail check', async () => {
  const { superseded } = await import('../scripts/ci-verdict.mjs');
  // On a newer head, and on the same head: a manual run's group is its branch's.
  assert.match(superseded({ runId: '90', headSha: 'bbbbbbb1', manual: true, runs: [{ id: 100, head_sha: 'aaaaaaa1' }] }), /run 100 on head aaaaaaa/);
  assert.match(superseded({ runId: '90', headSha: 'aaaaaaa1', manual: true, runs: [{ id: 100, head_sha: 'aaaaaaa1', prs: [7] }] }), /run 100 on the same head/);
  assert.equal(superseded({ runId: '100', headSha: 'aaaaaaa1', manual: true, runs: [{ id: 90, head_sha: 'bbbbbbb1' }] }), '', 'an older run supersedes nothing');
  // The step reads CI's manual runs on the branch and `Full suite after merge`'s by hand.
  const full = supersededCommand([{ id: 100, head_sha: 'aaaaaaa1', display_title: 'CI, whole suite by hand' }], { MANUAL_RUN: 'true', HEAD_SHA: 'aaaaaaa1' });
  assert.equal(full.status, 0, full.stderr);
  assert.match(full.output, /^by=run 100 on the same head$/m);
  assert.match(full.args, /actions\/workflows\/ci\.yml\/runs\?event=workflow_dispatch&branch=feature/);
  assert.match(full.args, /actions\/workflows\/full-suite\.yml\/runs\?event=workflow_dispatch&branch=feature/);
  assert.match(full.args, /display_title/, 'the runs are read with their names');
  // A newer manual run without `full` (a `repeat`, Quarantine's check) is in another group and cancelled nothing here.
  const light = supersededCommand([{ id: 100, head_sha: 'aaaaaaa1', display_title: 'CI by hand' }], { MANUAL_RUN: 'true' }, []);
  assert.match(light.output, /^by=$/m, 'a newer manual run without `full` supersedes no whole-suite run');
  const byHand = supersededCommand([], { MANUAL_RUN: 'true' }, [{ id: 100, head_sha: 'aaaaaaa1', display_title: 'Full suite after merge' }]);
  assert.match(byHand.output, /^by=run 100 on head aaaaaaa/m, '`Full suite after merge` by hand supersedes it');
  const { wholeSuite } = await import('../scripts/ci-verdict.mjs');
  assert.equal(wholeSuite('ci.yml', { display_title: 'CI by hand' }), false, 'a newer manual run without `full` does not supersede a whole-suite one');
  assert.equal(wholeSuite('ci.yml', { display_title: 'CI, whole suite by hand' }), true);
  assert.equal(wholeSuite('full-suite.yml', { display_title: 'Full suite after merge' }), true);
  const alone = supersededCommand([{ id: 90, head_sha: 'bbbbbbb1' }], { MANUAL_RUN: 'true' });
  assert.match(alone.output, /^by=$/m, 'a manual run cancelled with no newer one');
  // The verdict: the superseded run's cancelled stages fail nothing, and a cancel with no newer run is still red.
  const cancelled = { INTEGRATION_RESULT: 'cancelled', IMAGE_RESULT: 'cancelled', INSTALL_RESULT: 'cancelled' };
  assert.equal(verdict({ ...cancelled, SUPERSEDED_BY: alone.output.match(/^by=(.*)$/m)[1] }), 1);
  const passed = run({ ...cancelled, SUPERSEDED_BY: full.output.match(/^by=(.*)$/m)[1] });
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /superseded by run 100 on the same head/);
});

// #3540: an edit on a commit the pull request moved past ends green in its edit-code-result job, naming the newer head;
// `check` takes that head as the run that supersedes it, reads no runs, and judges nothing of this one.
test('the superseded step takes the newer head an edit read, without reading the branch\'s runs', () => {
  const moved = supersededCommand([], { EDIT_RUN: 'true', EDIT_SUPERSEDED_BY: 'ccccccc1234' });
  assert.equal(moved.status, 0, moved.stderr);
  assert.match(moved.output, /^by=head ccccccc$/m);
  assert.match(moved.stdout, /superseded by head ccccccc/);
  assert.equal(moved.args, '', 'no runs are read');
  // The verdict step of such a run, the one step of `check` the superseded answer does not skip, passes naming the head;
  // every other step that can fail is skipped on that answer (the test below).
  const edit = { EDIT_ONLY: 'true', FAST_RESULT: 'skipped', NODE_RESULT: 'skipped', FAST_STEPS: '', COMPONENTS_RUN: 'false', ...notAsked, ...skippedHeavy };
  const passed = run({ ...edit, SUPERSEDED_BY: 'head ccccccc' });
  assert.equal(passed.status, 0, passed.stderr);
});

test('check asks whether a newer run superseded it before any step can fail, and only when a stage was cancelled', async () => {
  const { load } = await import('js-yaml');
  const { check } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  // The steps before it only check the commit out (again after a wait when the first try fails, #3589).
  const at = check.steps.findIndex(step => step.id === 'superseded');
  const first = check.steps[at];
  for (const step of check.steps.slice(0, at)) assert.ok(step.uses?.startsWith('actions/checkout@') || /^sleep /.test(step.run ?? ''), step.name ?? step.uses);
  // #3540: an edit whose commit the pull request moved past asks too, though nothing of its run was cancelled.
  // #3626: a manual run on a branch other than main asks too: a newer manual run on the branch cancels it.
  assert.equal(first.if, "${{ (github.event_name == 'pull_request' || (github.event_name == 'workflow_dispatch' && github.ref != 'refs/heads/main' && inputs.full == true)) && (contains(needs.*.result, 'cancelled') || needs.edit-code-result.outputs.superseded-by != '') }}");
  assert.equal(first.env.MANUAL_RUN, "${{ github.event_name == 'workflow_dispatch' }}");
  assert.equal(first.env.EDIT_SUPERSEDED_BY, '${{ needs.edit-code-result.outputs.superseded-by }}');
  assert.equal(first.run, 'node scripts/ci-verdict.mjs superseded');
  assert.equal(first.env.RUN_ID, '${{ github.run_id }}');
  assert.equal(first.env.HEAD_SHA, '${{ github.event.pull_request.head.sha || github.sha }}');
  assert.equal(first.env.HEAD_REF, '${{ github.head_ref || github.ref_name }}');
  assert.equal(first.env.HEAD_REPO, '${{ github.event.pull_request.head.repo.full_name }}');
  assert.equal(first.env.PR_NUMBER, '${{ github.event.pull_request.number }}');
  // An edit's run is in a group of its own, as ci.yml's concurrency says.
  assert.equal(first.env.EDIT_RUN, "${{ github.event.action == 'edited' && github.event.changes.base == null }}");
  assert.equal(check.permissions.actions, 'read');
  // Every step that can fail the job after it is skipped on a superseded run, and the verdict is told why.
  // The merge queue's summary fails nothing, and a queue run is never cancelled for a newer one.
  for (const step of check.steps.slice(at + 1, -1).filter(step => !step.if?.includes('merge_group'))) assert.match(step.if ?? '', /steps\.superseded\.outputs\.by == ''/, step.name);
  assert.equal(check.steps.at(-1).env.SUPERSEDED_BY, '${{ steps.superseded.outputs.by }}');
});
