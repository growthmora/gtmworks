import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

// A reset while the Playwright HTML report's upload is finalized is recovered at the upload, from the same files on the
// same runner, never by running the tests again (#3211). These checks read the steps from ci.yml and walk them against
// an artifact store whose faults are injected: the bytes stored or not before the answer is lost, a store that stays
// down, a copy already there, and a test step that failed or was cancelled.
const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
const jobsWithReport = Object.entries(ci.jobs).filter(([, job]) => job.steps?.some(step => step.id === 'report'));

/** The report's steps: the first upload, the wait and the second upload, as they stand in the job. */
function reportSteps(job) {
  const first = job.steps.findIndex(step => step.id === 'report');
  return job.steps.slice(first, first + 3);
}

/** GitHub's `if` for the forms these steps use; any other form is refused, so a new one is read here before it is trusted. */
function condition(expression, state) {
  const text = (expression ?? 'success()').replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  return text.split('&&').map(term => term.trim()).every(term => {
    if (term === 'always()') return true;
    if (term === 'success()') return !state.failed && !state.cancelled;
    if (term === 'failure()') return state.failed;
    const outcome = term.match(/^steps\.([\w-]+)\.outcome == '(\w+)'$/);
    if (outcome) return state.outcomes[outcome[1]] === outcome[2];
    throw new Error(`an expression this walk does not read: ${term}`);
  });
}

/**
 * An artifact store as upload-artifact@v4 meets it: each call takes the next injected fault. `reset-after-commit` stores
 * the artifact and loses the answer; `reset-before-commit` loses both; `down` refuses. A name already held is refused
 * unless the call overwrites it.
 */
function store(faults, held = []) {
  const artifacts = new Map(held);
  const calls = [];
  return {
    artifacts,
    calls,
    upload({ name, overwrite }, bytes) {
      const fault = faults[calls.length] ?? 'ok';
      calls.push({ name, overwrite: overwrite === true });
      if (fault === 'down') return 'failure';
      if (artifacts.has(name) && overwrite !== true) return 'failure';
      artifacts.delete(name);
      if (fault === 'reset-before-commit') return 'failure';
      artifacts.set(name, bytes);
      return fault === 'reset-after-commit' ? 'failure' : 'success';
    },
  };
}

/** Walks the tests' step (given its outcome, run once) and then the report's steps, and returns the job's conclusion. */
function walk(steps, { tests = 'success', faults = [], held = [] } = {}) {
  const artifacts = store(faults, held);
  const state = { failed: tests === 'failure', cancelled: tests === 'cancelled', outcomes: { tests } };
  let testRuns = 1;
  for (const step of steps) {
    if (!condition(step.if, state)) continue;
    let outcome;
    if (step.uses?.startsWith('actions/upload-artifact@')) outcome = artifacts.upload(step.with, 'this attempt');
    else if (/^sleep \d+$/.test(step.run)) outcome = 'success';
    else { testRuns += 1; outcome = 'success'; }
    if (step.id) state.outcomes[step.id] = outcome;
    if (outcome === 'failure' && step['continue-on-error'] !== true) state.failed = true;
  }
  const conclusion = state.cancelled ? 'cancelled' : state.failed ? 'failure' : 'success';
  return { conclusion, testRuns, calls: artifacts.calls, artifacts: artifacts.artifacts };
}

test('every job that uploads a Playwright HTML report recovers it at the upload', () => {
  assert.deepEqual(jobsWithReport.map(([name]) => name).sort(),
    ['budgets', 'chat-open', 'flaky-repeat', 'integration', 'smoke', 'specs']);
  for (const [name, job] of Object.entries(ci.jobs)) {
    const uploads = (job.steps ?? []).filter(step => step.uses?.startsWith('actions/upload-artifact@') && /^playwright-report/.test(step.with.name));
    if (uploads.length) assert.equal(uploads.length, 2, `${name} uploads its report once and once again`);
  }
});

test('the second upload is the first one again, from the same files, kept as long, and replacing what the first left', () => {
  for (const [name, job] of jobsWithReport) {
    const [first, wait, second] = reportSteps(job);
    assert.equal(first.if, 'always()', name);
    assert.equal(first['continue-on-error'], true, name);
    assert.equal(first.with.overwrite, undefined, `${name}: the first upload replaces nothing`);
    assert.equal(wait.run, 'sleep 15', name);
    assert.equal(second.uses, first.uses, name);
    assert.deepEqual({ ...second.with, overwrite: undefined }, { ...first.with, overwrite: undefined }, name);
    assert.equal(second.with.overwrite, true, name);
    // The second upload's failure is the job's: no blanket suppression.
    assert.equal(second['continue-on-error'], undefined, name);
    for (const step of [wait, second]) assert.equal(step.if, "${{ always() && steps.report.outcome == 'failure' }}", name);
    assert.equal(first.with['retention-days'], 30, name);
    assert.equal(first.with['if-no-files-found'], 'ignore', name);
  }
  // The recovery asks for nothing new: no permission and no token.
  for (const [name, job] of jobsWithReport) {
    assert.ok(!job.permissions || Object.keys(job.permissions).every(key => ['contents', 'issues'].includes(key)), name);
    for (const step of reportSteps(job)) assert.doesNotMatch(JSON.stringify(step), /token|secrets/i, name);
  }
});

for (const [name, job] of jobsWithReport) {
  const steps = reportSteps(job);
  const artifact = steps[0].with.name;

  test(`${name}: a normal upload is one call and leaves the job green`, () => {
    const run = walk(steps);
    assert.deepEqual(run, { conclusion: 'success', testRuns: 1, calls: [{ name: artifact, overwrite: false }], artifacts: new Map([[artifact, 'this attempt']]) });
  });

  for (const fault of ['reset-before-commit', 'reset-after-commit']) {
    test(`${name}: a ${fault} is recovered by a second upload, with the tests run once and one current report`, () => {
      const run = walk(steps, { faults: [fault] });
      assert.equal(run.conclusion, 'success');
      assert.equal(run.testRuns, 1);
      assert.deepEqual(run.calls, [{ name: artifact, overwrite: false }, { name: artifact, overwrite: true }]);
      assert.deepEqual(run.artifacts, new Map([[artifact, 'this attempt']]));
    });
  }

  test(`${name}: a copy held before this attempt is replaced, never counted as this attempt's report`, () => {
    const run = walk(steps, { held: [[artifact, 'an earlier attempt']] });
    assert.equal(run.conclusion, 'success');
    assert.equal(run.calls.length, 2);
    assert.deepEqual(run.artifacts, new Map([[artifact, 'this attempt']]));
  });

  test(`${name}: a store that stays down fails the job after two calls`, () => {
    const run = walk(steps, { faults: ['down', 'down'] });
    assert.equal(run.conclusion, 'failure');
    assert.equal(run.calls.length, 2);
    assert.equal(run.artifacts.size, 0);
  });

  test(`${name}: a reset followed by a store that stays down fails the job after two calls`, () => {
    const run = walk(steps, { faults: ['reset-before-commit', 'down'] });
    assert.equal(run.conclusion, 'failure');
    assert.equal(run.calls.length, 2);
  });

  test(`${name}: failed tests stay red and a cancelled run stays cancelled, whatever the report's upload`, () => {
    for (const faults of [[], ['reset-after-commit'], ['down', 'down']]) {
      assert.equal(walk(steps, { tests: 'failure', faults }).conclusion, 'failure', faults.join());
      assert.equal(walk(steps, { tests: 'cancelled', faults }).conclusion, 'cancelled', faults.join());
    }
    const recovered = walk(steps, { tests: 'failure', faults: ['reset-after-commit'] });
    assert.deepEqual(recovered.artifacts, new Map([[artifact, 'this attempt']]), 'the failure\'s report is still there');
  });
}
