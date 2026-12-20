import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { load } from 'js-yaml';
import { AREA, DAYS, TITLE, clockAheadBrief, readReports } from '../scripts/clock-ahead.mjs';
import { kindOf } from '../scripts/finding.mjs';

// The clock-ahead run (#3773): the node and component tests with the system clock set DAYS ahead, so a test holding a
// calendar date fails days early, in a scheduled run, never on the day on every pull request's `fast` check.
const text = readFileSync('.github/workflows/clock-ahead.yml', 'utf8');
const workflow = load(text);
const { 'clock-ahead': job, findings } = workflow.jobs;
const step = id => job.steps.find(each => each.id === id);
const index = predicate => job.steps.findIndex(predicate);

test('the run is scheduled, can be run by hand, and runs on a pull request that changes it', () => {
  assert.match(workflow.on.schedule[0].cron, /^\d+ \d+ \* \* \*$/);
  assert.ok('workflow_dispatch' in workflow.on);
  assert.deepEqual(workflow.on.pull_request.paths, ['.github/workflows/clock-ahead.yml', 'scripts/clock-ahead.mjs', 'scripts/clock-ahead.sh', 'tests/clock-ahead.test.mjs']);
});

test('the tests\' job reads the code only and is given no secret; only main\'s red run files, with the run\'s own token', () => {
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(job.permissions, undefined);
  assert.doesNotMatch(text, /secrets\./);
  assert.ok(!('pull_request_target' in workflow.on));
  assert.deepEqual(Object.keys(workflow.jobs), ['clock-ahead', 'findings'], 'no job named tests: ci.sh\'s ledger in ci-ledger/tests would be an orphan test file');
  assert.ok(!JSON.stringify(job).includes('GH_TOKEN'), 'the tests\' job holds no token');
  assert.deepEqual(findings.permissions, { contents: 'read', issues: 'write', 'pull-requests': 'read' });
  assert.equal(findings.if, "${{ !cancelled() && needs.clock-ahead.result == 'failure' && github.ref == 'refs/heads/main' }}");
});

test('the runner\'s own clock is set DAYS ahead after the install, checked after the tests, then put back', () => {
  assert.equal(workflow.env.CLOCK_AHEAD_DAYS, String(DAYS));
  assert.match(step('clock').run, /^bash scripts\/clock-ahead\.sh set "\$CLOCK_AHEAD_DAYS"$/m);
  assert.ok(index(each => each.run === 'npm ci') < index(each => each.id === 'clock'), 'installed on the real clock');
  assert.ok(index(each => each.id === 'clock') < index(each => each.id === 'node-tests'));
  assert.ok(index(each => each.id === 'node-tests') < index(each => each.id === 'components'));
  assert.ok(index(each => each.id === 'components') < index(each => each.id === 'still-ahead'));
  assert.equal(step('still-ahead').run, 'bash scripts/clock-ahead.sh check');
  const back = job.steps.find(each => each.name === 'put the clock back');
  assert.equal(back.if, 'always()');
  assert.equal(back.run, 'bash scripts/clock-ahead.sh unset');
  assert.ok(index(each => each.id === 'still-ahead') < job.steps.indexOf(back));
  // The script moves the machine's clock with its time sync stopped, checks it, and starts the sync again.
  const script = readFileSync('scripts/clock-ahead.sh', 'utf8');
  assert.match(script, /systemctl stop/);
  assert.match(script, /date -u -s "@\$\(\( real \+ days \* 86400 \)\)"/);
  assert.match(script, /date -u -s "@\$\(\( real \+ \$\{now%\.\*\} - \$\{uptime%\.\*\} \)\)"/, 'put back to the real time kept at set');
  assert.match(script, /the clock is already set ahead/, 'set once');
  assert.match(script, /systemctl start/);
  assert.match(script, /::error::the clock is not \$days days ahead/);
});

test('the clock check fails on a clock that is not DAYS ahead of the real time the uptime keeps', () => {
  const script = readFileSync('scripts/clock-ahead.sh', 'utf8');
  const check = script.match(/node -e '([^']+)'/)[1];
  const verdict = (...args) => spawnSync('node', ['-e', check, ...args.map(String)]).status;
  const now = Date.now() / 1000;
  assert.equal(verdict(3, now - 3 * 86400 - 100, 1000, 1100), 0, 'set 3 days ahead 100 s ago');
  assert.equal(verdict(3, now - 100, 1000, 1100), 1, 'a clock that did not move');
  assert.equal(verdict(3, now - 3 * 86400 + 3600, 1000, 1100), 1, 'a clock set an hour back meanwhile');
});

test('the node tests are `npm test`\'s with the failure reporter, and the components run after red node tests', () => {
  const npmTest = JSON.parse(readFileSync('package.json', 'utf8')).scripts.test;
  const node = step('node-tests').run.replace(/\\\n\s*/g, '');
  assert.ok(node.includes('node --import ./tests/offline.mjs --test '), npmTest);
  assert.ok(node.includes("'tests/**/*.test.mjs'"), npmTest);
  assert.match(node, /--test-reporter=\.\/scripts\/node-test-failures\.mjs --test-reporter-destination="\$RUNNER_TEMP\/clock-ahead\/node-failures\.jsonl"/);
  assert.equal(step('components').run, './ci.sh components');
  assert.deepEqual(step('components').env, { CI: '' }, 'installed once');
  assert.equal(step('components').if, "${{ !cancelled() && steps.clock.outcome == 'success' }}");
  assert.equal(job.steps.at(-1).if, 'always()');
  assert.match(job.steps.at(-1).run, /GITHUB_STEP_SUMMARY/);
});

test('a red night is filed through scripts/finding.mjs file, as one finding under the same title every night', () => {
  const run = findings.steps.at(-1).run;
  assert.match(run, /node scripts\/finding\.mjs file --area "\$\(node scripts\/clock-ahead\.mjs area\)" --title "\$\(node scripts\/clock-ahead\.mjs title\)"/);
  assert.match(run, /--body-file "\$RUNNER_TEMP\/brief\.md" --category bug/);
  assert.equal(execFileSync('node', ['scripts/clock-ahead.mjs', 'title'], { encoding: 'utf8' }).trim(), TITLE);
  assert.equal(execFileSync('node', ['scripts/clock-ahead.mjs', 'area'], { encoding: 'utf8' }).trim(), AREA);
  assert.equal(AREA, 'area:tests');
  assert.ok(TITLE.length <= 256);
});

test('the brief names each failing node and component test and is a complete fault for finding.mjs', () => {
  const folder = mkdtempSync(join(tmpdir(), 'clock-ahead-'));
  writeFileSync(join(folder, 'node-failures.jsonl'), [
    JSON.stringify({ file: 'tests/plan-board-addon.test.mjs', line: 1100, name: 'a card embed shows its due date', failure: 'The input did not match /dates-badge due/' }),
    '{"cut sho',
  ].join('\n'));
  writeFileSync(join(folder, 'components.json'), JSON.stringify({ testResults: [{ name: '/home/runner/work/gtmworks/gtmworks/tests/components/due.test.tsx', status: 'failed', assertionResults: [{ status: 'failed', ancestorTitles: ['Due'], title: 'is soon', location: { line: 12 }, failureMessages: ['expected soon\n  at x'] }, { status: 'passed', title: 'fine' }] }] }));
  const body = clockAheadBrief({ ...readReports(folder), sha: 'abc123', runUrl: 'https://example.test/run/1' });
  assert.equal(kindOf({ category: 'bug', body }), 'fault');
  assert.match(body, /`tests\/plan-board-addon\.test\.mjs:1100` \(node\): `tests\/plan-board-addon\.test\.mjs › a card embed shows its due date`: `The input did not match \/dates-badge due\/`/);
  assert.match(body, /`tests\/components\/due\.test\.tsx:12` \(components\): `tests\/components\/due\.test\.tsx › Due › is soon`: `expected soon`/);
  assert.doesNotMatch(body, /fine/);
  assert.match(body, /abc123/);
  assert.match(body, /Date\.now\(\)/);
  // A run whose reports name nothing (the clock step failed) is still filed, and says where to look.
  const none = clockAheadBrief({ ...readReports(join(folder, 'none')), sha: 'abc123', runUrl: 'https://example.test/run/1' });
  assert.equal(kindOf({ category: 'bug', body: none }), 'fault');
  assert.match(none, /No failing test was named/);
});
