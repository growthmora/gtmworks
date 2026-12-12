import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { TEST_TICKET_LIMIT, closedTicket, failingTests, fixCommit, jobName, lacksFix, ticketTitle, tickets } from '../scripts/full-suite-tickets.mjs';

// #2800 (decision 0175, ADR 0055): `Full suite after merge` blocks nothing, so each of its failures opens a `priority:p0`,
// `ready-for-agent` ticket by itself, one per failing test or job, and a failure whose ticket is still open comments on it.
const sha = 'abc123';
const runUrl = 'https://github.com/owner/gtmworks/actions/runs/1';
const result = (status, message) => ({ status, ...(message ? { error: { message } } : {}) });
const report = (...specs) => ({
  suites: [{
    title: 'frame.spec.ts', file: 'frame.spec.ts',
    specs: specs.map(([title, status, results, line = 7]) => ({ title, line, tests: [{ status, results }] })),
  }],
});
const shard = (n, ...specs) => ({ shard: String(n), report: report(...specs) });

test('a test that failed every attempt is a failing test, and one that passed on its retry or passed is not', () => {
  const shards = [shard(3,
    ['the sidebar opens', 'unexpected', [result('failed', '\u001b[31mError: expect(locator).toBeVisible()\u001b[39m\n  at x'), result('failed', 'again')]],
    ['the theme switches', 'flaky', [result('failed', 'timeout'), result('passed')]],
    ['the home opens', 'expected', [result('passed')]],
    ['a skipped test', 'skipped', [result('skipped')]],
  )];
  assert.deepEqual(failingTests(shards), [
    { shard: '3', name: 'frame.spec.ts › the sidebar opens', where: 'tests/frame.spec.ts:7', failure: 'Error: expect(locator).toBeVisible()' },
  ]);
});

test('each failing test opens its own p0 ticket, and its shard\'s failed job opens none beside it', () => {
  const jobs = [
    { name: 'suite / integration (3)', conclusion: 'failure', html_url: 'https://x/job/3' },
    { name: 'suite / integration (4)', conclusion: 'success' },
    { name: 'suite / check', conclusion: 'failure' },
  ];
  const shards = [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]], ['the menu opens', 'unexpected', [result('failed', 'bang')]])];
  const out = tickets({ jobs, shards, sha, runUrl });
  assert.deepEqual(out.map(item => item.title), [
    'Full suite after merge fails: frame.spec.ts › the sidebar opens',
    'Full suite after merge fails: frame.spec.ts › the menu opens',
  ]);
  const [first] = out;
  assert.match(first.body, /`tests\/frame\.spec\.ts:7`/);
  assert.match(first.body, new RegExp(`at ${sha} \\(\\[run\\]\\(${runUrl.replaceAll('/', '\\/').replaceAll('.', '\\.')}\\)\\)`));
  assert.match(first.body, /`boom`/);
  assert.match(first.body, /## Acceptance/);
  // Every ticket carries the Hermes charter (docs/agents/issue-tracker.md, ADR 0044).
  assert.match(first.body, /## Hermes charter\n\nEvery gtmworks ticket carries these lines, and they are part of its acceptance list\./);
  assert.match(first.body, /never by skipping, quarantining or weakening the test/);
  assert.match(first.comment, /^Failed again at abc123 \(\[run\]/);
});

test('a failing job that names no failing test opens a ticket of its own; check, the ticket job, the flaky record, the image cache and the budgets do not', () => {
  const jobs = [
    { name: 'suite / install-updater', conclusion: 'failure', html_url: 'https://x/job/9' },
    { name: 'suite / cloud-verify', conclusion: 'timed_out', html_url: 'https://x/job/10' },
    { name: 'suite / integration (2)', conclusion: 'failure', html_url: 'https://x/job/2' },
    { name: 'suite / chat-open', conclusion: 'cancelled' },
    ...['check', 'tickets', 'flaky-record', 'supabase-images', 'budgets'].map(name => ({ name: `suite / ${name}`, conclusion: 'failure' })),
  ];
  // Shard 2 never reached its tests: its report holds none that failed.
  const out = tickets({ jobs, shards: [shard(2, ['the home opens', 'expected', [result('passed')]])], sha, runUrl });
  assert.deepEqual(out.map(item => item.title), [
    'Full suite after merge fails: job install-updater',
    'Full suite after merge fails: job cloud-verify',
    'Full suite after merge fails: job integration (2)',
  ]);
  assert.match(out[0].body, /\[install-updater\]\(https:\/\/x\/job\/9\): failed, and named no failing test\./);
  assert.match(out[1].body, /timed out/);
});

test('past the limit, each failing job opens one ticket listing its tests, so one fault opens no wall of tickets', () => {
  const many = Array.from({ length: TEST_TICKET_LIMIT + 1 }, (_, index) => [`test ${index}`, 'unexpected', [result('failed', `fault ${index}`)]]);
  const jobs = [{ name: 'suite / integration (1)', conclusion: 'failure', html_url: 'https://x/job/1' }];
  const out = tickets({ jobs, shards: [shard(1, ...many)], sha, runUrl });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, 'Full suite after merge fails: job integration (1)');
  assert.match(out[0].body, new RegExp(`${TEST_TICKET_LIMIT + 1} tests failed`));
  assert.match(out[0].body, /`frame\.spec\.ts › test 10` \(`tests\/frame\.spec\.ts:7`\): `fault 10`/);
  // At the limit, each test still has its own ticket.
  assert.equal(tickets({ jobs, shards: [shard(1, ...many.slice(1))], sha, runUrl }).length, TEST_TICKET_LIMIT);
});

// #3033: a run on a commit older than the fix that closed a test's ticket failed for the fault already fixed, so it
// comments on that closed ticket and opens no fresh p0. The ticket is the newest closed as completed for the title.
test('a failure\'s closed ticket is the newest one closed as completed, by its title or its "## Also records" list', () => {
  const title = 'Full suite after merge fails: frame.spec.ts › the sidebar opens';
  const issues = [
    { number: 10, title, body: '', state: 'closed', state_reason: 'completed', closed_at: '2026-12-10T10:00:00Z' },
    { number: 12, title: 'Other', body: `## Also records\n\n- ${title} (#10)\n`, state: 'closed', state_reason: 'completed', closed_at: '2026-12-12T10:45:24Z' },
    { number: 13, title, body: '', state: 'closed', state_reason: 'duplicate', closed_at: '2026-12-12T11:00:00Z' },
    { number: 14, title, body: '', state: 'closed', state_reason: 'not_planned', closed_at: '2026-12-12T11:30:00Z' },
    { number: 15, title: 'Something else', body: '', state: 'closed', state_reason: 'completed', closed_at: '2026-12-12T12:00:00Z' },
  ];
  assert.equal(closedTicket(title, issues), 12);
  assert.equal(closedTicket(title, issues.filter(issue => issue.number !== 12)), 10);
  assert.equal(closedTicket('Full suite after merge fails: job image', issues), undefined);
});

test('the fix of a closed ticket is the commit its close names, or the commit that referenced it as it closed', () => {
  const fix = 'c646c5e76c020727ea39485fe819969cfc090783';
  // A merge-queue close names no commit: the squash commit's "referenced" event, two seconds before, is the fix.
  const queued = [
    { event: 'referenced', commit_id: 'aaa', created_at: '2026-12-12T09:00:00Z' },
    { event: 'cross-referenced', commit_id: null, created_at: '2026-12-12T10:24:30Z' },
    { event: 'referenced', commit_id: fix, created_at: '2026-12-12T10:45:22Z' },
    { event: 'closed', commit_id: null, created_at: '2026-12-12T10:45:24Z' },
    { event: 'referenced', commit_id: 'later', created_at: '2026-12-12T10:54:27Z' },
  ];
  assert.equal(fixCommit(queued), fix);
  // A close by a commit names it, and only the last close counts.
  assert.equal(fixCommit([{ event: 'closed', commit_id: 'old', created_at: '2026-12-01T00:00:00Z' }, { event: 'reopened', created_at: '2026-12-02T00:00:00Z' }, { event: 'closed', commit_id: fix, created_at: '2026-12-03T00:00:00Z' }]), fix);
  // A person's close with no commit near it has no fix to compare: the run opens its ticket as before.
  assert.equal(fixCommit([{ event: 'referenced', commit_id: 'aaa', created_at: '2026-12-12T09:00:00Z' }, { event: 'closed', commit_id: null, created_at: '2026-12-12T10:45:24Z' }]), undefined);
  assert.equal(fixCommit([]), undefined);
});

test('a run lacks the fix only when its commit is behind it on main', () => {
  assert.equal(lacksFix('behind'), true);
  // A fix read from a branch's commit is not on main, so it holds no run back.
  assert.equal(lacksFix('diverged'), false);
  assert.equal(lacksFix('ahead'), false);
  assert.equal(lacksFix('identical'), false);
  assert.equal(lacksFix(''), false);
  const [one] = tickets({ jobs: [{ name: 'suite / integration (3)', conclusion: 'failure' }], shards: [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]])], sha, runUrl });
  assert.match(one.olderThanFix, /^Failed at abc123 \(\[run\]\(.+\)\), a commit older than @FIX@, the fix that closed this ticket: /);
  assert.match(one.olderThanFix, /`boom`/);
});

test('a job\'s name is read without the calling job\'s prefix, and a long title is cut the same way every run', () => {
  assert.equal(jobName('suite / integration (3)'), 'integration (3)');
  assert.equal(jobName('install-updater'), 'install-updater');
  const long = ticketTitle('x'.repeat(400));
  assert.equal(long.length, 256);
  assert.equal(long, ticketTitle('x'.repeat(400)));
});

// The command lines the workflow's ticket job runs: the run's jobs and each shard's report in, one ticket a line out; and
// the open issue that already holds a title, found by its title or its "## Also records" list as a flaky test's is.
test('the command lines print each ticket and the open issue that holds a title', () => {
  const dir = mkdtempSync(join(tmpdir(), 'full-suite-tickets-'));
  try {
    const jobsFile = join(dir, 'jobs.jsonl');
    writeFileSync(jobsFile, [{ name: 'suite / integration (5)', conclusion: 'failure' }, { name: 'suite / install-proxy', conclusion: 'failure' }].map(line => JSON.stringify(line)).join('\n'));
    mkdirSync(join(dir, 'times', 'browser-times-5'), { recursive: true });
    writeFileSync(join(dir, 'times', 'browser-times-5', 'times.json'), JSON.stringify(report(['the sidebar opens', 'unexpected', [result('failed', 'boom')]])));
    // A shard that wrote no report, and an unreadable one, are left out.
    mkdirSync(join(dir, 'times', 'browser-times-6'));
    mkdirSync(join(dir, 'times', 'browser-times-7'));
    writeFileSync(join(dir, 'times', 'browser-times-7', 'times.json'), '{');
    const script = resolve('scripts/full-suite-tickets.mjs');
    const printed = execFileSync(process.execPath, [script, jobsFile, join(dir, 'times'), sha, runUrl], { encoding: 'utf8' })
      .trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(printed.map(item => item.title), ['Full suite after merge fails: frame.spec.ts › the sidebar opens', 'Full suite after merge fails: job install-proxy']);
    const open = join(dir, 'open.jsonl');
    writeFileSync(open, [
      { number: 40, title: 'Full suite after merge fails: job install-proxy', body: '' },
      { number: 41, title: 'Something else', body: '## Also records\n\n- Full suite after merge fails: frame.spec.ts › the sidebar opens (#39)\n' },
    ].map(line => JSON.stringify(line)).join('\n'));
    const issue = title => execFileSync(process.execPath, [script, '--issue', open, title], { encoding: 'utf8' }).trim();
    assert.equal(issue(printed[1].title), '40');
    assert.equal(issue(printed[0].title), '41');
    assert.equal(issue('Full suite after merge fails: job image'), '');
    // The newest ticket a fix closed for the title, the commit that closed it, and whether a run's compare lacks it.
    const closedFile = join(dir, 'closed.jsonl');
    writeFileSync(closedFile, JSON.stringify({ number: 39, title: printed[0].title, body: '', state: 'closed', state_reason: 'completed', closed_at: '2026-12-12T10:45:24Z' }));
    assert.equal(execFileSync(process.execPath, [script, '--closed', closedFile, printed[0].title], { encoding: 'utf8' }).trim(), '39');
    assert.equal(execFileSync(process.execPath, [script, '--closed', closedFile, printed[1].title], { encoding: 'utf8' }).trim(), '');
    const eventsFile = join(dir, 'events.json');
    writeFileSync(eventsFile, JSON.stringify([{ event: 'referenced', commit_id: 'fix1', created_at: '2026-12-12T10:45:22Z' }, { event: 'closed', commit_id: null, created_at: '2026-12-12T10:45:24Z' }]));
    assert.equal(execFileSync(process.execPath, [script, '--fix', eventsFile], { encoding: 'utf8' }).trim(), 'fix1');
    const lacks = status => spawnSync(process.execPath, [script, '--lacks', status]).status;
    assert.equal(lacks('behind'), 0);
    assert.equal(lacks('ahead'), 1);
    assert.equal(lacks(''), 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The workflow itself: named exactly (Hermes's dispatcher skips it by this name), started on a push to main, nightly and
// by hand, running the whole suite by calling CI with `full`, required by nothing, and its ticket job running this script
// only when the suite failed.
test('Full suite after merge runs the whole suite on a push to main, nightly and by hand, and files its failures as tickets', () => {
  const workflow = load(readFileSync('.github/workflows/full-suite.yml', 'utf8'));
  assert.equal(workflow.name, 'Full suite after merge');
  assert.deepEqual(workflow.on.push, { branches: ['main'] });
  assert.equal(workflow.on.schedule.length, 1);
  assert.match(workflow.on.schedule[0].cron, /^\d+ \d+ \* \* \*$/);
  assert.ok('workflow_dispatch' in workflow.on);
  assert.equal('pull_request' in workflow.on || 'merge_group' in workflow.on, false, 'it never runs for a pull request or the queue');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.equal(workflow.jobs.suite.uses, './.github/workflows/ci.yml');
  assert.deepEqual(workflow.jobs.suite.with, { full: true });
  const tickets = workflow.jobs.tickets;
  assert.deepEqual(tickets.needs, ['suite']);
  // Only main's runs file tickets: a run by hand on another branch is that branch's diagnosis, not main's fault.
  assert.equal(tickets.if, "${{ !cancelled() && needs.suite.result == 'failure' && github.ref == 'refs/heads/main' }}");
  assert.equal(tickets.permissions.issues, 'write');
  const run = tickets.steps.map(step => step.run ?? '').join('\n');
  assert.match(run, /node scripts\/full-suite-tickets\.mjs "\$RUNNER_TEMP\/jobs\.jsonl" "\$RUNNER_TEMP\/browser-times"/);
  // Every page of the open p0 issues is read, so a ticket on a later page is commented on and not opened twice.
  assert.match(run, /labels=priority:p0&state=open&per_page=100&page=\$page/);
  assert.match(run, /-f 'labels\[\]=priority:p0' -f 'labels\[\]=ready-for-agent'/);
  // #3033: with no open ticket, the newest closed one is read, and a run whose commit lacks its fix comments there and
  // opens none.
  assert.match(run, /labels=priority:p0&state=closed&sort=updated&direction=desc&per_page=100/);
  assert.match(run, /--closed "\$RUNNER_TEMP\/closed\.jsonl" "\$title"/);
  assert.match(run, /--fix "\$RUNNER_TEMP\/events\.json"/);
  assert.match(run, /--lacks "\$\(gh api "repos\/\$GITHUB_REPOSITORY\/compare\/\$fix\.\.\.\$GITHUB_SHA" --jq \.status/);
  assert.match(run, /issues\/\$closed\/comments" -f body="\$\{older\/\/@FIX@\/\$fix\}"[^\n]*\n\s*continue/);
  // The CI workflow calls nothing back: its `full` input is the call's.
  const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  assert.deepEqual(ci.on.workflow_call.inputs.full, { type: 'boolean', default: false });
});
