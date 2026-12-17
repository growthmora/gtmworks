import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { load } from 'js-yaml';

// A reset while the Playwright HTML report's upload is finalized is recovered at the upload, from the same files on the
// same runner, never by running the tests again (#3211). These checks read the action's steps and walk them against an
// artifact store whose faults are injected (the bytes stored or not before the answer is lost, a store that stays down,
// a copy already held under the name, a test step that failed or was cancelled), and run the read-back script itself.
const ACTION = './.github/actions/upload-playwright-report';
const action = load(readFileSync('.github/actions/upload-playwright-report/action.yml', 'utf8'));
const workflows = Object.fromEntries(['ci', 'disorder'].map(name => [name, load(readFileSync(`.github/workflows/${name}.yml`, 'utf8'))]));

test('every Playwright HTML report a workflow uploads goes through the action, with the inputs the plain upload had', () => {
  const callers = [];
  for (const [workflow, { jobs }] of Object.entries(workflows)) {
    for (const [name, job] of Object.entries(jobs)) {
      for (const step of job.steps ?? []) {
        assert.ok(!(step.uses?.startsWith('actions/upload-artifact@') && /^playwright-report/.test(step.with.name)),
          `${workflow}/${name} uploads a report without the action`);
        if (step.uses !== ACTION) continue;
        callers.push(`${workflow}/${name}`);
        assert.match(step.with.name, /^playwright-report-/);
        // `specs` keeps its functional repeats' report apart from its measured ones' (#3598).
        assert.match(step.with.path, /^playwright-report\/html(\*|-functional)?\/$/);
        assert.deepEqual(Object.keys(step.with).sort(), ['name', 'path', 'retention-days']);
        assert.ok(['always()', 'failure()'].includes(step.if), `${workflow}/${name}: ${step.if}`);
        // The action is read from the checkout.
        assert.ok(job.steps.findIndex(s => s.uses?.startsWith('actions/checkout@')) < job.steps.indexOf(step));
      }
    }
  }
  assert.deepEqual(callers.sort(), ['ci/area-specs', 'ci/budgets', 'ci/chat-open', 'ci/flaky-repeat', 'ci/integration', 'ci/smoke', 'ci/specs', 'ci/specs', 'disorder/run']);
});

test('the action deletes and replaces nothing, asks for no token, and only its last check can fail it', () => {
  const steps = action.runs.steps;
  assert.equal(action.runs.using, 'composite');
  for (const step of steps) {
    assert.equal(step.with?.overwrite, undefined, step.name);
    assert.doesNotMatch(JSON.stringify(step), /token|secrets|delete/i, step.name);
  }
  const uploads = steps.filter(step => step.uses?.startsWith('actions/upload-artifact@'));
  assert.equal(uploads.length, 2, 'two uploads at most');
  assert.deepEqual(uploads[0].with, uploads[1].with, 'the second upload is the first one again');
  assert.equal(uploads[0].with['if-no-files-found'], 'ignore');
  assert.deepEqual(steps.filter(step => step['continue-on-error'] !== true).map(step => step.name),
    ['wait before the report\'s second upload', 'the stored copy is this attempt\'s report']);
  assert.equal(steps.at(-1).run, 'bash scripts/ci-report-stored.sh');
});

/** GitHub's `if` for the forms the action uses; any other form is refused, so a new one is read here before it is trusted. */
function condition(expression, state) {
  const text = (expression ?? 'success()').replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  return text.split('&&').map(term => term.trim()).every(term => {
    if (term === 'always()') return true;
    if (term === 'success()') return !state.failed;
    const outcome = term.match(/^steps\.([\w-]+)\.outcome == '(\w+)'$/);
    if (outcome) return state.outcomes[outcome[1]] === outcome[2];
    throw new Error(`an expression this walk does not read: ${term}`);
  });
}

/**
 * Walks the tests' step (its outcome given, run once) and then the action's steps against an artifact store as
 * upload-artifact@v4 meets it: each upload takes the next injected fault, `reset-after-commit` stores the artifact and
 * loses the answer, `reset-before-commit` loses both, `down` refuses, and a name already held is refused. The read-back
 * check is the script's rule: the stored copy must be this attempt's bytes (its real run is proved below).
 */
function walk({ tests = 'success', faults = [], held } = {}) {
  const artifacts = new Map(held ? [['report', held]] : []);
  const calls = [];
  // The job is failed or cancelled by its tests before the action runs; the action runs under the caller's always().
  const state = { failed: tests !== 'success', outcomes: {} };
  let actionFailed = false;
  let download;
  for (const step of action.runs.steps) {
    if (!condition(step.if, state)) continue;
    let outcome = 'success';
    if (step.uses?.startsWith('actions/upload-artifact@')) {
      const fault = faults[calls.length] ?? 'ok';
      calls.push(step.id);
      if (fault === 'down' || artifacts.has('report')) outcome = 'failure';
      else {
        if (fault !== 'reset-before-commit') artifacts.set('report', 'this attempt');
        if (fault !== 'ok') outcome = 'failure';
      }
    } else if (step.uses?.startsWith('actions/download-artifact@')) {
      download = artifacts.get('report');
      outcome = download === undefined ? 'failure' : 'success';
    } else if (step.run === 'bash scripts/ci-report-stored.sh') {
      outcome = download === 'this attempt' ? 'success' : 'failure';
    } else assert.match(step.run, /^sleep \d+$/, 'the action runs no test');
    if (step.id) state.outcomes[step.id] = outcome;
    if (outcome === 'failure' && step['continue-on-error'] !== true) { actionFailed = true; state.failed = true; }
  }
  const conclusion = tests === 'cancelled' ? 'cancelled' : tests === 'failure' || actionFailed ? 'failure' : 'success';
  return { conclusion, uploads: calls.length, report: artifacts.get('report') };
}

test('a normal upload is one call and leaves the job green', () => {
  assert.deepEqual(walk(), { conclusion: 'success', uploads: 1, report: 'this attempt' });
});

test('a reset before the store commits is recovered by the second upload, with the tests run once', () => {
  assert.deepEqual(walk({ faults: ['reset-before-commit'] }), { conclusion: 'success', uploads: 2, report: 'this attempt' });
});

test('a reset after the store committed keeps the committed copy, read back as this attempt\'s', () => {
  assert.deepEqual(walk({ faults: ['reset-after-commit'] }), { conclusion: 'success', uploads: 2, report: 'this attempt' });
  // The second upload failing for its own reason deletes nothing: the committed copy still counts.
  assert.deepEqual(walk({ faults: ['reset-after-commit', 'down'] }), { conclusion: 'success', uploads: 2, report: 'this attempt' });
});

test('a copy that is not this attempt\'s is left as it is and never counted: the job fails', () => {
  assert.deepEqual(walk({ held: 'an earlier attempt' }), { conclusion: 'failure', uploads: 2, report: 'an earlier attempt' });
});

test('a store that stays down fails the job after two uploads', () => {
  assert.deepEqual(walk({ faults: ['down', 'down'] }), { conclusion: 'failure', uploads: 2, report: undefined });
  assert.deepEqual(walk({ faults: ['reset-before-commit', 'down'] }), { conclusion: 'failure', uploads: 2, report: undefined });
});

test('failed tests stay red and a cancelled run stays cancelled, whatever the report\'s upload, and the report is kept', () => {
  for (const faults of [[], ['reset-after-commit'], ['reset-before-commit'], ['down', 'down']]) {
    assert.equal(walk({ tests: 'failure', faults }).conclusion, 'failure', faults.join());
    assert.equal(walk({ tests: 'cancelled', faults }).conclusion, 'cancelled', faults.join());
  }
  assert.equal(walk({ tests: 'failure', faults: ['reset-after-commit'] }).report, 'this attempt');
});

// The read-back script, run on real folders: the runner's report and the copy the store gave back.
function stored(files, { report = { 'html/index.html': '<p>report</p>', 'html/data/a.zip': 'zip' }, path = 'playwright-report/html/', env = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'report-stored-'));
  const write = (base, tree) => {
    for (const [file, text] of Object.entries(tree)) {
      mkdirSync(dirname(join(base, file)), { recursive: true });
      writeFileSync(join(base, file), text);
    }
  };
  write(join(root, 'playwright-report'), report);
  if (files) write(join(root, 'stored'), files);
  try {
    const out = execFileSync('bash', [join(process.cwd(), 'scripts/ci-report-stored.sh')], {
      cwd: root, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, REPORT_PATH: path, STORED: files ? join(root, 'stored') : '', ...env },
    });
    return { status: 0, out };
  } catch (error) {
    return { status: error.status, out: error.stdout };
  }
}

test('the read-back passes for this attempt\'s report, stored relative to its folder', () => {
  const result = stored({ 'index.html': '<p>report</p>', 'data/a.zip': 'zip' });
  assert.equal(result.status, 0, result.out);
  // Several folders, as flaky-repeat and disorder upload them, stored under their common parent; hidden files are not uploaded.
  const many = stored({ 'html/index.html': 'one', 'html-2/index.html': 'two' },
    { report: { 'html/index.html': 'one', 'html-2/index.html': 'two', 'html/.last-run.json': '{}' }, path: 'playwright-report/html*/' });
  assert.equal(many.status, 0, many.out);
});

test('the read-back fails clearly for no stored copy, another attempt\'s copy, a partial copy, or a report that is gone', () => {
  const none = stored(null);
  assert.equal(none.status, 1);
  assert.match(none.out, /::error::the Playwright report was not uploaded/);
  const other = stored({ 'index.html': '<p>an earlier report</p>', 'data/a.zip': 'zip' });
  assert.equal(other.status, 1);
  assert.match(other.out, /::error::the store holds a Playwright report under this name that is not this attempt's/);
  assert.equal(stored({ 'index.html': '<p>report</p>' }).status, 1, 'a partial copy');
  // The same bytes under other paths are not the report: a reader opens index.html and the attachments where it names them.
  assert.equal(stored({ 'index.html': 'zip', 'data/a.zip': '<p>report</p>' }).status, 1, 'the files swapped');
  assert.equal(stored({ 'report.html': '<p>report</p>', 'data/a.zip': 'zip' }).status, 1, 'a file renamed');
  assert.equal(stored({ 'html/index.html': 'two', 'html-2/index.html': 'one' },
    { report: { 'html/index.html': 'one', 'html-2/index.html': 'two' }, path: 'playwright-report/html*/' }).status, 1, 'two folders swapped');
  // A hash that fails part way (an unreadable file) ends the check: a shorter list on both sides never compares equal.
  const bin = mkdtempSync(join(tmpdir(), 'report-stored-bin-'));
  writeFileSync(join(bin, 'sha256sum'), '#!/bin/sh\necho "0000  data/a.zip"\nexit 1\n', { mode: 0o755 });
  const broken = stored({ 'index.html': '<p>report</p>', 'data/a.zip': 'zip' }, { env: { PATH: `${bin}:${process.env.PATH}` } });
  assert.notEqual(broken.status, 0);
  assert.doesNotMatch(broken.out, /the stored copy is this attempt's/);
  const gone = stored({ 'index.html': 'x' }, { report: {}, path: 'playwright-report/html/' });
  assert.equal(gone.status, 1);
  assert.match(gone.out, /::error::the Playwright report's folder/);
});
