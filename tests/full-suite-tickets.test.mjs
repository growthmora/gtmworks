import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { BODY_LIMIT, INCIDENT_LABELS, INCIDENT_TITLE, TEST_TICKET_LIMIT, TICKET_LABELS, charter, closedTicket, closerFix, failingTests, fastTests, faultOf, fileTickets, fixCommit, fixPulls, jobName, lacksFix, logFault, logFaults, onMain, RUNNER_LOST, RUNNER_SHUTDOWN, ticketTitle, tickets } from '../scripts/full-suite-tickets.mjs';
import { pages } from '../scripts/gh-rest.mjs';

// #2800 (decision 0175, ADR 0055): `Full suite after merge` blocks nothing, so each of its failures opens a `priority:p0`,
// `ready-for-agent` ticket by itself, one per failing test or job, and a failure whose ticket is still open comments on it.
const sha = 'abc123';
const runUrl = 'https://github.com/owner/gtmworks/actions/runs/1';
const result = (status, message) => ({ status, ...(message ? { error: { message } } : {}) });
const reportOf = (file, ...specs) => ({
  suites: [{
    title: file, file,
    specs: specs.map(([title, status, results, line = 7]) => ({ title, line, tests: [{ status, results }] })),
  }],
});
const report = (...specs) => reportOf('frame.spec.ts', ...specs);
const shard = (n, ...specs) => ({ shard: String(n), report: report(...specs) });

test('a test that failed every attempt is a failing test, and one that passed on its retry or passed is not', () => {
  const shards = [shard(3,
    ['the sidebar opens', 'unexpected', [result('failed', '\u001b[31mError: expect(locator).toBeVisible()\u001b[39m\n  at x'), result('failed', 'again')]],
    ['the theme switches', 'flaky', [result('failed', 'timeout'), result('passed')]],
    ['the home opens', 'expected', [result('passed')]],
    ['a skipped test', 'skipped', [result('skipped')]],
  )];
  assert.deepEqual(failingTests(shards), [
    { shard: '3', name: 'frame.spec.ts › the sidebar opens', where: 'tests/frame.spec.ts:7', failure: 'Error: expect(locator).toBeVisible()', shared: false },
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

// #3848: one change broke five layout-walk tests with the same assertion; five tickets launched five sessions and two
// competing pull requests. One run's failures sharing a spec file and first error line are one ticket, a line per test.
test('failing tests in one file with the same first error line open one ticket with a line per test, and another file or error opens its own (#3848)', () => {
  const jobs = [{ name: 'suite / integration (3)', conclusion: 'failure', html_url: 'https://x/job/3' }];
  const error = 'Error: expect(locator(.frame-head)).toBeVisible()';
  const walk = Array.from({ length: 5 }, (_, index) => [`the frame head is visible ${index}`, 'unexpected', [result('failed', `${error}\n  at x`)]]);
  const out = tickets({ jobs, shards: [{ shard: '3', report: reportOf('layout-walk.spec.ts', ...walk) }], sha, runUrl });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, `Full suite after merge fails: tests/layout-walk.spec.ts › ${error}`);
  assert.equal((out[0].body.match(/^- \[ \] `layout-walk\.spec\.ts › the frame head is visible \d` passes again on `main`/gm) ?? []).length, 5);
  assert.match(out[0].body, /^The browser tests in `tests\/layout-walk\.spec\.ts` failed/);
  assert.match(out[0].body, /`layout-walk\.spec\.ts › the frame head is visible 4`/);
  // Another file is another ticket.
  const two = tickets({
    jobs,
    shards: [{ shard: '3', report: { suites: [
      reportOf('layout-walk.spec.ts', ['the frame head is visible', 'unexpected', [result('failed', error)]]).suites[0],
      reportOf('board.spec.ts', ['the board opens', 'unexpected', [result('failed', error)]]).suites[0],
    ] } }],
    sha, runUrl,
  });
  assert.deepEqual(two.map(item => item.title), [
    'Full suite after merge fails: layout-walk.spec.ts › the frame head is visible',
    'Full suite after merge fails: board.spec.ts › the board opens',
  ]);
  // The same file with a different error is another ticket too.
  const errors = tickets({ jobs, shards: [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]], ['the menu opens', 'unexpected', [result('failed', 'bang')]])], sha, runUrl });
  assert.equal(errors.length, 2);
  // The same group's title finds its open ticket, so a later run comments there rather than opening a second one.
  const github = fakeGh({ open: [{ number: 50, title: out[0].title, body: '' }] });
  file(github, out);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues/50/comments']);
});

// #4182: one change hid the frame's head and broke tests of five files at once, each a ticket of its own (#3827 to #3835), and
// one button 32 px tall opened a ticket for each Role that met it (#4058, #4059, #4060).
test('a browser failure names its cause in one line: the locator, the two elements it found, the line that compared, what a timeout waited for', () => {
  const visible = locator => `Error: \u001b[2mexpect(\u001b[22mlocator).toBeVisible() failed\n\nLocator:  ${locator}\nExpected: visible\nReceived: hidden`;
  assert.deepEqual(faultOf(visible("locator('.frame-head').first()")), { failure: "Error: expect(locator).toBeVisible() failed: locator('.frame-head')", shared: true });
  assert.deepEqual(faultOf(visible("getByRole('list').locator('li').nth(-1)")).failure, "Error: expect(locator).toBeVisible() failed: getByRole('list').locator('li')");
  assert.deepEqual(faultOf("Error: expect(locator).toBeVisible() failed\n\nLocator: getByText('Gone')\nError: strict mode violation: getByText('Gone') resolved to 2 elements:\n  1) <p>"), { failure: "Error: expect(locator).toBeVisible() failed: getByText('Gone') resolved to 2 elements", shared: true });
  assert.deepEqual(faultOf('Error: expect(received).toEqual(expected) // deep equality\n\n- Expected\n\n  165 |   a();\n> 166 |   expect(placeholders.seen()).toEqual([]);\n      |   ^'), { failure: 'Error: expect(received).toEqual(expected) // deep equality: expect(placeholders.seen()).toEqual([]);', shared: false });
  assert.equal(faultOf('Test timeout of 60000ms exceeded.', "Error: locator.click: Test timeout of 60000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Send' })\n").failure, "Test timeout of 60000ms exceeded: waiting for getByRole('button', { name: 'Send' })");
  // A message of the test's own is its cause, and says so already.
  assert.deepEqual(faultOf('Error: small: button "Leave a note" 299×36, on the drawer\nViewer at 390: 1 fault'), { failure: 'Error: small: button "Leave a note" 299×36, on the drawer', shared: false });
  assert.deepEqual(faultOf(undefined), { failure: 'no error message', shared: false });
});

test('one element of the page that fails tests of several files opens one ticket, and a later run where fewer fail comments on it', () => {
  const jobs = [{ name: 'suite / integration (3)', conclusion: 'failure', html_url: 'https://x/job/3' }];
  const hidden = "Error: expect(locator).toBeVisible() failed\n\nLocator:  locator('.frame-head')\nExpected: visible\nReceived: hidden";
  const report = names => ({ suites: names.map(([name, title]) => reportOf(name, [title, 'unexpected', [result('failed', hidden)]]).suites[0]) });
  // More tests than the limit, and still one fault: one ticket, not a list in the CI incident.
  const files = [['app.spec.ts', 'fonts load'], ['role-check.spec.ts', 'the role check'], ...Array.from({ length: TEST_TICKET_LIMIT }, (_, n) => ['layout-walk.spec.ts', `the walk ${n}`])];
  const [ticket, ...others] = tickets({ jobs, shards: [{ shard: '3', report: report(files) }], sha, runUrl });
  assert.equal(others.length, 0);
  assert.equal(ticket.title, "Full suite after merge fails: Error: expect(locator).toBeVisible() failed: locator('.frame-head')");
  assert.match(ticket.body, /^The browser tests in `tests\/app\.spec\.ts`, `tests\/role-check\.spec\.ts`, `tests\/layout-walk\.spec\.ts` failed/);
  assert.equal((ticket.body.match(/passes again on `main`/g) ?? []).length, files.length);
  // The next run, where one of them fails alone, is titled for that test and still finds the ticket that holds it.
  const [alone] = tickets({ jobs, shards: [{ shard: '3', report: report(files.slice(0, 1)) }], sha, runUrl });
  assert.equal(alone.title, 'Full suite after merge fails: app.spec.ts › fonts load');
  const github = fakeGh({ open: [{ number: 51, title: ticket.title, body: ticket.body }] });
  file(github, [alone]);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues/51/comments']);
  // One the ticket does not hold opens its own.
  const [new_] = tickets({ jobs, shards: [{ shard: '3', report: report([['board.spec.ts', 'the board opens']]) }], sha, runUrl });
  const beside = fakeGh({ open: [{ number: 51, title: ticket.title, body: ticket.body }] });
  file(beside, [new_]);
  assert.deepEqual(beside.written.map(item => item.path), ['repos/o/r/issues']);
  // A run older than the fix that closed the ticket is held back the same way.
  const fixed = fakeGh({ ...heldBack, closed: [closedIssue(39, ticket.title, { body: ticket.body })] });
  file(fixed, [alone]);
  assert.deepEqual(fixed.written.map(item => item.path), ['repos/o/r/issues/39/comments']);
});

test('the failing jobs that name no failing test are one CI incident; check, the ticket job, the flaky record, the image cache and the budgets are not in it (#3598)', () => {
  const jobs = [
    { name: 'suite / install-updater', conclusion: 'failure', html_url: 'https://x/job/9' },
    { name: 'suite / cloud-verify', conclusion: 'timed_out', html_url: 'https://x/job/10' },
    { name: 'suite / integration (2)', conclusion: 'failure', html_url: 'https://x/job/2' },
    { name: 'suite / chat-open', conclusion: 'cancelled' },
    ...['check', 'tickets', 'flaky-record', 'supabase-images', 'budgets'].map(name => ({ name: `suite / ${name}`, conclusion: 'failure' })),
  ];
  // Shard 2 never reached its tests: its report holds none that failed.
  const out = tickets({ jobs, shards: [shard(2, ['the home opens', 'expected', [result('passed')]])], sha, runUrl });
  assert.deepEqual(out.map(item => item.title), [INCIDENT_TITLE]);
  const [incident] = out;
  assert.deepEqual(incident.jobs.map(job => job.name), ['install-updater', 'cloud-verify', 'integration (2)']);
  assert.match(incident.body, /\[install-updater\]\(https:\/\/x\/job\/9\): failed, and named no failing test\./);
  assert.match(incident.body, /\[cloud-verify\]\(https:\/\/x\/job\/10\): timed out/);
  // Each job keeps the title of its own ticket from before, so one still open gets its comment there.
  assert.equal(incident.jobs[0].title, 'Full suite after merge fails: job install-updater');
  assert.match(incident.jobs[0].comment, /^Failed again at abc123 \(\[run\]/);
  assert.match(incident.body, /## Hermes charter\n\nEvery gtmworks ticket carries these lines/);
});

test('past the limit, each failing job lists its tests in the CI incident, so one fault opens no wall of tickets', () => {
  const many = Array.from({ length: TEST_TICKET_LIMIT + 1 }, (_, index) => [`test ${index}`, 'unexpected', [result('failed', `fault ${index}`)]]);
  const jobs = [{ name: 'suite / integration (1)', conclusion: 'failure', html_url: 'https://x/job/1' }];
  const out = tickets({ jobs, shards: [shard(1, ...many)], sha, runUrl });
  assert.equal(out.length, 1);
  assert.equal(out[0].title, INCIDENT_TITLE);
  assert.match(out[0].body, new RegExp(`${TEST_TICKET_LIMIT + 1} tests failed`));
  assert.match(out[0].body, /`frame\.spec\.ts › test 10` \(`tests\/frame\.spec\.ts:7`\): `fault 10`/);
  // At the limit, each test still has its own ticket.
  assert.equal(tickets({ jobs, shards: [shard(1, ...many.slice(1))], sha, runUrl }).length, TEST_TICKET_LIMIT);
});

// #3633: run 49976820977's `fast` job failed on a component test, which it printed as `FAIL` and as an annotation, and the
// CI incident still said the job "named no failing test". The fast job now writes Vitest's JSON report and its node
// tests' failures (scripts/node-test-failures.mjs), and a failing test there is named as a browser shard's is.
const components = (...files) => ({
  testResults: files.map(([name, status, results = [], message = '']) => ({ name, status, message, assertionResults: results })),
});
const failedComponent = { ancestorTitles: ['the apps sheet'], title: 'a kept list\'s read behind it is asked once Settings\' parts are read', status: 'failed', location: { line: 42, column: 3 },
  failureMessages: ['AssertionError: expected 2 to be 1 // Object.is equality\n    at http://localhost:63315/home/runner/work/gtmworks/gtmworks/tests/components/apps-sheet.test.tsx:42:13'] };
const path = '/home/runner/work/gtmworks/gtmworks/tests/components/apps-sheet.test.tsx';

test('the fast job\'s failing component and node tests are read from its reports, each with its file, line and first error line (#3633)', () => {
  const report = components(
    [path, 'failed', [{ ...failedComponent }, { ancestorTitles: [], title: 'it opens', status: 'passed', failureMessages: [] }]],
    ['/home/runner/work/gtmworks/gtmworks/tests/components/fine.test.tsx', 'passed', [{ ancestorTitles: [], title: 'fine', status: 'passed', failureMessages: [] }]],
    // A file that failed before any of its tests did: the file is its failure.
    ['/home/runner/work/gtmworks/gtmworks/tests/components/broken.test.tsx', 'failed', [], 'Failed to import "./missing"\nmore'],
  );
  const node = [{ file: 'tests/ci-fast.test.mjs', line: 30, name: 'the fast layer › a step fails', failure: 'Expected values to be strictly equal:' }];
  assert.deepEqual(fastTests({ components: report, node }), [
    { kind: 'component', step: 'components', name: 'tests/components/apps-sheet.test.tsx › the apps sheet › a kept list\'s read behind it is asked once Settings\' parts are read', where: 'tests/components/apps-sheet.test.tsx:42', failure: 'AssertionError: expected 2 to be 1 // Object.is equality' },
    { kind: 'component', step: 'components', name: 'tests/components/broken.test.tsx', where: 'tests/components/broken.test.tsx', failure: 'Failed to import "./missing"' },
    { kind: 'node', step: 'node', name: 'tests/ci-fast.test.mjs › the fast layer › a step fails', where: 'tests/ci-fast.test.mjs:30', failure: 'Expected values to be strictly equal:' },
  ]);
  // A file's own error after one of its tests failed (an `afterAll` that threw) is kept beside that test (#3638's review).
  const both = fastTests({ components: components([path, 'failed', [failedComponent], 'Error: afterAll broke\n  at x']) });
  assert.deepEqual(both.map(test => [test.name, test.failure]), [
    ['tests/components/apps-sheet.test.tsx › the apps sheet › a kept list\'s read behind it is asked once Settings\' parts are read', 'AssertionError: expected 2 to be 1 // Object.is equality'],
    ['tests/components/apps-sheet.test.tsx', 'Error: afterAll broke'],
  ]);
  // No reports (the job failed before its tests, or wrote none): no tests.
  assert.deepEqual(fastTests(), []);
  assert.deepEqual(fastTests({ components: undefined, node: [] }), []);
});

// #3866: the chat-open job's report (`browser-times-chat-open`) names its failing test, as a shard's does, and keeps the
// job out of the CI incident.
test('a failed chat-open job names its failing test from browser-times-chat-open and opens no CI incident (#3866)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'full-suite-tickets-chat-'));
  try {
    const jobsFile = join(dir, 'jobs.jsonl');
    writeFileSync(jobsFile, `${JSON.stringify({ name: 'suite / chat-open', conclusion: 'failure', html_url: 'https://x/job/chat', step: 'chat open' })}\n`);
    mkdirSync(join(dir, 'reports', 'browser-times-chat-open'), { recursive: true });
    writeFileSync(join(dir, 'reports', 'browser-times-chat-open', 'times.json'), JSON.stringify({
      suites: [{
        title: 'chat-steps.spec.ts', file: 'chat-steps.spec.ts',
        specs: [{ title: 'the chat opens', line: 12, tests: [{ status: 'unexpected', results: [result('failed', 'too slow')] }] }],
      }],
    }));
    const printed = execFileSync(process.execPath, [resolve('scripts/full-suite-tickets.mjs'), jobsFile, join(dir, 'reports'), sha, runUrl], { encoding: 'utf8' })
      .trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(printed.map(item => item.title), ['Full suite after merge fails: chat-steps.spec.ts › the chat opens']);
    assert.match(printed[0].body, /job `chat-open`: `too slow`/);
    assert.doesNotMatch(printed[0].body, /named no failing test/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a fast job that failed with a failing component test names that test, never "named no failing test" (#3633)', () => {
  const jobs = [{ name: 'suite / fast', conclusion: 'failure', html_url: 'https://x/job/154048294952', step: 'fast' }];
  const steps = (...red) => ['lint', 'typecheck', 'node', 'components'].map(name => ({ name, result: red.includes(name) ? 'failure' : 'success' }));
  const fast = { components: components([path, 'failed', [failedComponent]]), node: [], steps: steps('components') };
  const out = tickets({ jobs, shards: [], fast, sha, runUrl });
  // Its own test ticket, as a browser test's, and no incident line beside it.
  assert.deepEqual(out.map(item => item.title), ['Full suite after merge fails: tests/components/apps-sheet.test.tsx › the apps sheet › a kept list\'s read behind it is asked once Settings\' parts are read']);
  assert.match(out[0].body, /^The component test `tests\/components\/apps-sheet\.test\.tsx:42` failed/);
  assert.match(out[0].body, /, job `fast`: `AssertionError: expected 2 to be 1 \/\/ Object\.is equality`/);
  assert.doesNotMatch(out[0].body, /named no failing test/);
  assert.equal(typeof out[0].olderThanFix, 'string');
  // Past the limit, the incident's line for the job lists its tests with their file, line and first error line.
  const many = Array.from({ length: TEST_TICKET_LIMIT + 1 }, (_, index) => ({ file: 'tests/x.test.mjs', line: index + 1, name: `case ${index}`, failure: `fault ${index}` }));
  const [incident] = tickets({ jobs, shards: [], fast: { components: undefined, node: many, steps: steps('node') }, sha, runUrl });
  assert.equal(incident.title, INCIDENT_TITLE);
  assert.match(incident.body, new RegExp(`\\[fast\\]\\(https://x/job/154048294952\\): failed at the step \`fast\`, ${TEST_TICKET_LIMIT + 1} tests failed:`));
  assert.match(incident.body, /`tests\/x\.test\.mjs › case 10` \(`tests\/x\.test\.mjs:11`\): `fault 10`/);
  assert.doesNotMatch(incident.body, /\[fast\][^\n]*, and named no failing test\./);
  // A fast job that failed at a check, with no report of a failing test, is still the incident's job that named none.
  const [lint] = tickets({ jobs, shards: [], fast: { components: components(), node: [], steps: steps('lint') }, sha, runUrl });
  assert.match(lint.body, /\[fast\]\(https:\/\/x\/job\/154048294952\): failed at the step `fast`, and named no failing test\./);
  // Named tests stand for the job only when they account for each red step (#3638's review): a check that failed beside
  // them, a test step whose report named nothing, or a job that wrote no step results keeps the job in the incident.
  for (const [what, report, note] of [
    ['lint beside the test', { ...fast, steps: steps('lint', 'components') }, '; the steps `lint` failed naming no test'],
    ['a node step that named nothing', { ...fast, steps: steps('node', 'components') }, '; the steps `node` failed naming no test'],
    ['no step results', { ...fast, steps: undefined }, ''],
  ]) {
    const both = tickets({ jobs, shards: [], fast: report, sha, runUrl });
    assert.deepEqual(both.map(item => item.title), [out[0].title, INCIDENT_TITLE], what);
    assert.ok(both[1].body.includes(`- [fast](https://x/job/154048294952): failed at the step \`fast\`, 1 tests failed${note}:`), `${what}: ${both[1].body}`);
  }
});

// #3690: run 50123035227's `components` step was stopped at its limit with tests/components/team-table-names.test.tsx
// never finished, before Vitest wrote its JSON report, and the incident said the `fast` job "named no failing test". Each
// file it still ran when stopped (scripts/vitest-unfinished.mjs) is now named as a failing test of its own.
test('a components step stopped at its limit names each file still running, never "named no failing test" (#3690)', () => {
  const unfinished = [
    { file: 'tests/components/team-table-names.test.tsx', last: { names: ['the table', 'a table that fits draws no edge and does not scroll'], line: 140 } },
    { file: 'tests/components/member-note.test.tsx' },
  ];
  const stopped = 'never finished: still running when the components step was stopped (scripts/ci-fast.mjs stops it at its time limit)';
  assert.deepEqual(fastTests({ components: undefined, node: [], unfinished }), [
    { kind: 'component', step: 'components', name: 'tests/components/team-table-names.test.tsx', where: 'tests/components/team-table-names.test.tsx',
      failure: `${stopped}; the last of its tests reported started: the table › a table that fits draws no edge and does not scroll (line 140)` },
    { kind: 'component', step: 'components', name: 'tests/components/member-note.test.tsx', where: 'tests/components/member-note.test.tsx',
      failure: `${stopped}; none of its tests was reported started` },
  ]);
  // A run that ended wrote an empty list: nothing is named from it.
  assert.deepEqual(fastTests({ components: components(), node: [], unfinished: [] }), []);
  const jobs = [{ name: 'suite / fast', conclusion: 'failure', html_url: 'https://x/job/154550181075', step: 'fast' }];
  const steps = ['lint', 'node', 'components'].map(name => ({ name, result: name === 'components' ? 'failure' : 'success' }));
  const out = tickets({ jobs, shards: [], fast: { components: undefined, node: [], unfinished: unfinished.slice(0, 1), steps }, sha, runUrl });
  assert.deepEqual(out.map(item => item.title), ['Full suite after merge fails: tests/components/team-table-names.test.tsx']);
  assert.match(out[0].body, /^The component test `tests\/components\/team-table-names\.test\.tsx` failed/);
  assert.match(out[0].body, /still running when the components step was stopped/);
  assert.doesNotMatch(out[0].body, /named no failing test/);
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

// #3499: a merge-queue close names no commit and has no "referenced" event of the squash; the closed ticket's timeline
// names the pull request, merged two seconds before the close (#3484, closed by #3487's b644505).
const close3484 = [
  { event: 'labeled', commit_id: null, created_at: '2026-12-15T11:08:27Z' },
  { event: 'referenced', commit_id: 'branch1', created_at: '2026-12-15T11:30:00Z' },
  { event: 'closed', commit_id: null, state_reason: null, created_at: '2026-12-15T11:45:28Z' },
];
const pullRef = (number, mergedAt, repo = 'o/r') => ({ event: 'cross-referenced', created_at: '2026-12-15T11:25:43Z', source: { type: 'issue', issue: { number, repository: { full_name: repo }, pull_request: { url: `https://api.github.com/repos/${repo}/pulls/${number}`, merged_at: mergedAt } } } });
const timeline3484 = [
  pullRef(3485, undefined),
  { event: 'cross-referenced', created_at: '2026-12-15T11:20:13Z', source: { type: 'issue', issue: { number: 3486, repository: { full_name: 'o/r' } } } },
  pullRef(3487, '2026-12-15T11:45:26Z'),
  pullRef(3488, null),
  { event: 'closed', commit_id: null, created_at: '2026-12-15T11:45:28Z' },
];

test('a close with no commit of its own is fixed by the pull request its timeline names, merged within a minute before it (#3499)', () => {
  assert.equal(fixCommit(close3484), undefined, 'the events alone name no fix');
  assert.deepEqual(fixPulls(close3484, timeline3484, 'o/r'), [3487]);
  // Merged too early, after the close, in another repository, or never: no fix.
  assert.deepEqual(fixPulls(close3484, [pullRef(1, '2026-12-15T11:44:27Z'), pullRef(2, '2026-12-15T11:45:29Z'), pullRef(3, '2026-12-15T11:45:26Z', 'x/y'), pullRef(4, null)], 'o/r'), []);
  // Newest merge first.
  assert.deepEqual(fixPulls(close3484, [pullRef(5, '2026-12-15T11:45:00Z'), pullRef(6, '2026-12-15T11:45:20Z')], 'o/r'), [6, 5]);
  // A last close not as completed, or none, has no fix.
  assert.deepEqual(fixPulls([...close3484.slice(0, 2), { ...close3484[2], state_reason: 'not_planned' }], timeline3484, 'o/r'), []);
  assert.deepEqual(fixPulls([], timeline3484, 'o/r'), []);
});

// #3039's review, point 2 (#2927): the fix is read only from a last close as completed. GitHub's events list writes no
// reason on a completed close and `not_planned` or `duplicate` on the others (measured 2026-12-13).
test('the fix is read only from a last close as completed: a reopen and a close as not planned or a duplicate since leaves no fix', () => {
  const fix = 'c646c5e76c020727ea39485fe819969cfc090783';
  const fixed = [{ event: 'referenced', commit_id: fix, created_at: '2026-12-12T10:45:22Z' }, { event: 'closed', commit_id: null, state_reason: null, created_at: '2026-12-12T10:45:24Z' }];
  assert.equal(fixCommit(fixed), fix);
  assert.equal(fixCommit([...fixed.slice(0, 1), { ...fixed[1], state_reason: 'completed' }]), fix, 'a reason written out as completed');
  for (const reason of ['not_planned', 'duplicate']) {
    const later = [...fixed, { event: 'reopened', created_at: '2026-12-12T11:00:00Z' }, { event: 'referenced', commit_id: 'other', created_at: '2026-12-12T11:59:59Z' }, { event: 'closed', commit_id: null, state_reason: reason, created_at: '2026-12-12T12:00:00Z' }];
    assert.equal(fixCommit(later), undefined, reason);
    assert.equal(fixCommit([{ event: 'closed', commit_id: fix, state_reason: reason, created_at: '2026-12-12T12:00:00Z' }]), undefined, `${reason}, even with its own commit`);
  }
});

// #3039's review, point 1 (#2927): `behind` proves only that the run's commit is an ancestor of the fix; `main` must hold
// the fix too.
test('main holds a fix only when GitHub\'s compare of the fix with main says ahead or identical', () => {
  assert.equal(onMain('ahead'), true);
  assert.equal(onMain('identical'), true);
  for (const status of ['behind', 'diverged', '', undefined]) assert.equal(onMain(status), false, String(status));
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

// ---- filing on GitHub (#2927, #3039's review) ----

const testTitle = 'Full suite after merge fails: frame.spec.ts › the sidebar opens';
const fixSha = 'f1x000000000000000000000000000000000000f';
const [testItem] = tickets({ jobs: [{ name: 'suite / integration (3)', conclusion: 'failure' }], shards: [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]])], sha, runUrl });
const [jobItem] = tickets({ jobs: [{ name: 'suite / install-updater', conclusion: 'failure' }], shards: [], sha, runUrl });
const [legacyJob] = jobItem.jobs;
const closedIssue = (number, title, extra = {}) => ({ number, title, body: '', state: 'closed', state_reason: 'completed', closed_at: '2026-12-12T10:45:24Z', ...extra });
const queueClose = commit => [{ event: 'referenced', commit_id: commit, created_at: '2026-12-12T10:45:22Z' }, { event: 'closed', commit_id: null, state_reason: null, created_at: '2026-12-12T10:45:24Z' }];

/** A stand-in `gh` over the calls `fileTickets` makes: the open and closed p0 lists and an issue's events, a page at a
 * time, an issue's timeline, a pull request (`pulls[n]`), GitHub's compare (`compare[\`${base}...${head}\`]` is its status),
 * the GraphQL read of an issue's closer (`graphql[n]` is its answer; an issue with none fails, as GraphQL that cannot be
 * read), the findings tickets, which only the list of every open issue holds, with an issue's comments (`comments[n]`; an
 * issue with none fails, as comments that cannot be read), the time of the run's commit (`committed`; null fails the read),
 * and the writes, which it records. `refuse` fails the writes whose path it matches. */
function fakeGh({ open = [], findings = [], comments = {}, closed = [], events = {}, timeline = {}, pulls = {}, compare = {}, graphql = {}, refuse, now = {}, committed = '2026-12-12T10:00:00Z' } = {}) {
  const written = [];
  const calls = [];
  const paged = (items, page) => JSON.stringify(items.slice((page - 1) * 100, page * 100));
  const gh = (args, input) => {
    const line = args.join(' ');
    calls.push(line);
    assert.equal(args[0], 'api');
    if (args[1] === 'graphql') {
      const value = name => args.find(arg => arg.startsWith(`${name}=`))?.slice(name.length + 1);
      assert.match(value('query'), /ClosedEvent/);
      assert.deepEqual([value('owner'), value('name')], ['o', 'r']);
      const number = value('number');
      if (!(number in graphql)) throw new Error('HTTP 403: GraphQL is not reachable');
      return JSON.stringify(graphql[number]);
    }
    let m = line.match(/^api repos\/o\/r\/issues\?labels=priority:p0&state=open&per_page=100&page=(\d+)$/);
    if (m) return paged(open, Number(m[1]));
    m = line.match(/^api repos\/o\/r\/issues\?state=open&per_page=100&page=(\d+)$/);
    if (m) return paged([...open, ...findings.filter(issue => issue.state === 'open')], Number(m[1]));
    m = line.match(/^api repos\/o\/r\/issues\/(\d+)\/comments\?per_page=100&page=(\d+)$/);
    if (m) { if (!(m[1] in comments)) throw new Error('HTTP 502'); return paged(comments[m[1]], Number(m[2])); }
    m = line.match(/^api repos\/o\/r\/issues\?labels=priority:p0&state=closed&sort=updated&direction=desc&per_page=100&page=(\d+)$/);
    if (m) return paged(closed, Number(m[1]));
    m = line.match(/^api repos\/o\/r\/issues\/(\d+)\/events\?per_page=100&page=(\d+)$/);
    if (m) return paged(events[m[1]] ?? [], Number(m[2]));
    m = line.match(/^api repos\/o\/r\/issues\/(\d+)\/timeline\?per_page=100&page=(\d+)$/);
    if (m) return paged(timeline[m[1]] ?? [], Number(m[2]));
    // An issue read again: as `now` holds it, else as the lists hold it.
    m = line.match(/^api repos\/o\/r\/issues\/(\d+)$/);
    if (m) {
      const issue = now[m[1]] ?? [...open.map(item => ({ state: 'open', ...item })), ...closed].find(item => String(item.number) === m[1]);
      if (!issue) throw new Error('HTTP 404');
      return JSON.stringify(issue);
    }
    m = line.match(/^api repos\/o\/r\/pulls\/(\d+)$/);
    if (m) { if (!(m[1] in pulls)) throw new Error('HTTP 404'); return JSON.stringify(pulls[m[1]]); }
    if (line === `api repos/o/r/git/commits/${sha}`) { if (!committed) throw new Error('HTTP 502'); return JSON.stringify({ committer: { date: committed } }); }
    m = line.match(/^api repos\/o\/r\/compare\/(\S+)$/);
    if (m) { if (!(m[1] in compare)) throw new Error('HTTP 404'); return JSON.stringify({ status: compare[m[1]] }); }
    m = line.match(/^api --method (POST|PATCH|PUT) (repos\/o\/r\/issues(?:\/\d+(?:\/comments|\/labels)?)?) --input -$/);
    if (m) {
      if (refuse && refuse.test(m[2])) throw Object.assign(new Error('failed'), { stderr: 'HTTP 502' });
      written.push({ path: m[2], data: JSON.parse(input), ...(m[1] === 'POST' ? {} : { method: m[1] }) });
      return JSON.stringify({ number: 900 + written.length, html_url: `https://example.test/${written.length}` });
    }
    throw new Error(`unexpected call: ${line}`);
  };
  return { gh, written, calls };
}
const file = (github, items) => { const logged = []; const out = fileTickets({ repository: 'o/r', sha, items, gh: github.gh, log: line => logged.push(line) }); return { ...out, logged }; };
const heldBack = { closed: [closedIssue(39, testTitle)], events: { 39: queueClose(fixSha) }, compare: { [`${fixSha}...${sha}`]: 'behind', [`${fixSha}...main`]: 'ahead' } };

test('a new ticket opens labelled bug, priority:p0 and ready-for-agent, and an open one gets a comment', () => {
  assert.deepEqual(TICKET_LABELS, ['bug', 'priority:p0', 'ready-for-agent']);
  // A job's own ticket from before, still open, gets its comment, as it did (#3598).
  const github = fakeGh({ open: [{ number: 40, title: legacyJob.title, body: '' }] });
  assert.equal(file(github, [testItem, jobItem]).failed, false);
  assert.deepEqual(github.written, [
    { path: 'repos/o/r/issues', data: { title: testTitle, body: testItem.body, labels: ['bug', 'priority:p0', 'ready-for-agent'] } },
    { path: 'repos/o/r/issues/40/comments', data: { body: legacyJob.comment } },
  ]);
});

test('a test\'s run older than the fix main holds comments on the closed ticket, naming the fix, and opens none (#3033)', () => {
  const github = fakeGh(heldBack);
  assert.equal(file(github, [testItem]).failed, false);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues/39/comments']);
  assert.match(github.written[0].data.body, new RegExp(`older than ${fixSha}, the fix that closed this ticket`));
});

// #3499: #3484's close names no commit; #3487 merged b644505 two seconds before it, and the run on 34cf592 lacked it.
test('a run older than a queue-merged fix comments on the closed ticket and opens none, the fix read from its timeline (#3499)', () => {
  const fix = 'b64450577305916ce0fd6e9f0fef65276d892308';
  const run = '34cf592';
  const [item] = tickets({ jobs: [{ name: 'suite / integration (3)', conclusion: 'failure' }], shards: [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]])], sha: run, runUrl });
  const github = fakeGh({
    closed: [closedIssue(3484, testTitle)], events: { 3484: close3484 }, timeline: { 3484: timeline3484 },
    pulls: { 3487: { number: 3487, merged_at: '2026-12-15T11:45:26Z', merge_commit_sha: fix, body: 'Closes #3484' } },
    compare: { [`${fix}...${run}`]: 'behind', [`${fix}...main`]: 'ahead' },
  });
  const out = fileTickets({ repository: 'o/r', sha: run, items: [item], gh: github.gh, log: () => {} });
  assert.equal(out.failed, false);
  assert.deepEqual(github.written.map(written => written.path), ['repos/o/r/issues/3484/comments']);
  assert.match(github.written[0].data.body, new RegExp(`older than ${fix}, the fix that closed this ticket`));
  // A timeline that cannot be read, or a pull request that cannot, is no fix: the run opens its ticket.
  const compare = { [`${fix}...${run}`]: 'behind', [`${fix}...main`]: 'ahead' };
  const blind = fakeGh({ closed: [closedIssue(3484, testTitle)], events: { 3484: close3484 }, compare });
  fileTickets({ repository: 'o/r', sha: run, items: [item], gh: (args, input) => { if (args.join(' ').includes('/timeline')) throw new Error('HTTP 502'); return blind.gh(args, input); }, log: () => {} });
  assert.deepEqual(blind.written.map(written => written.path), ['repos/o/r/issues']);
  const noPull = fakeGh({ closed: [closedIssue(3484, testTitle)], events: { 3484: close3484 }, timeline: { 3484: timeline3484 }, compare });
  fileTickets({ repository: 'o/r', sha: run, items: [item], gh: noPull.gh, log: () => {} });
  assert.deepEqual(noPull.written.map(written => written.path), ['repos/o/r/issues']);
  // A newer pull request that cannot be read leaves the older one merged in the window to name the fix.
  const both = fakeGh({
    closed: [closedIssue(3484, testTitle)], events: { 3484: close3484 }, timeline: { 3484: [...timeline3484, pullRef(3489, '2026-12-15T11:45:27Z')] },
    pulls: { 3487: { number: 3487, merged_at: '2026-12-15T11:45:26Z', merge_commit_sha: fix, body: 'Closes #3484' } }, compare,
  });
  fileTickets({ repository: 'o/r', sha: run, items: [item], gh: both.gh, log: () => {} });
  assert.deepEqual(both.written.map(written => written.path), ['repos/o/r/issues/3484/comments']);
  // A pull request merged as a person closed the ticket, that only mentions it, is no fix: the run opens its ticket.
  const mention = fakeGh({
    closed: [closedIssue(3484, testTitle)], events: { 3484: close3484 }, timeline: { 3484: timeline3484 },
    pulls: { 3487: { number: 3487, merged_at: '2026-12-15T11:45:26Z', merge_commit_sha: fix, body: 'Follows #3484.' } }, compare,
  });
  fileTickets({ repository: 'o/r', sha: run, items: [item], gh: mention.gh, log: () => {} });
  assert.deepEqual(mention.written.map(written => written.path), ['repos/o/r/issues']);
});

// #3509's reviews: a pull request fixed the ticket only when its body closes it by GitHub's closing keywords, read as
// `closedBy` reads them for the findings tickets (scripts/closing-keywords.mjs), the address form included.
test('a queue-merged pull request is the fix only when its body closes the ticket of this repository (#3509\'s review)', () => {
  const fix = 'b64450577305916ce0fd6e9f0fef65276d892308';
  const run = '34cf592';
  const [item] = tickets({ jobs: [{ name: 'suite / integration (3)', conclusion: 'failure' }], shards: [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]])], sha: run, runUrl });
  const filed = body => {
    const github = fakeGh({
      closed: [closedIssue(3484, testTitle)], events: { 3484: close3484 }, timeline: { 3484: timeline3484 },
      pulls: { 3487: { number: 3487, merged_at: '2026-12-15T11:45:26Z', merge_commit_sha: fix, body } },
      compare: { [`${fix}...${run}`]: 'behind', [`${fix}...main`]: 'ahead' },
    });
    fileTickets({ repository: 'o/r', sha: run, items: [item], gh: github.gh, log: () => {} });
    return github.written.map(written => written.path);
  };
  for (const body of ['Closes #3484', 'fixes #3484.', 'Resolved: #3484', 'closed o/r#3484', 'closes O/R#3484', 'Closes https://github.com/o/r/issues/3484', 'Text\n\nFix #12, fixes #3484']) {
    assert.deepEqual(filed(body), ['repos/o/r/issues/3484/comments'], body);
  }
  for (const body of ['See #3484', 'Closes #34840', 'Closes #348', 'prefixes #3484', 'See #3484. Fixes other/repo#3484', 'Closes https://github.com/other/repo/issues/3484', '', null]) {
    assert.deepEqual(filed(body), ['repos/o/r/issues'], String(body));
  }
});

// Point 1: a branch's commit that descends from the run's and mentioned the ticket as a person closed it is `behind` too.
test('a fix main does not hold holds nothing back: the run opens its ticket', () => {
  for (const status of ['behind', 'diverged']) {
    const github = fakeGh({ ...heldBack, compare: { ...heldBack.compare, [`${fixSha}...main`]: status } });
    file(github, [testItem]);
    assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues'], status);
  }
  const unknown = fakeGh({ ...heldBack, compare: { [`${fixSha}...${sha}`]: 'behind' } });
  file(unknown, [testItem]);
  assert.deepEqual(unknown.written.map(item => item.path), ['repos/o/r/issues'], 'a compare with main that fails is no proof');
});

// Point 2.
test('a closed ticket whose last close was not as completed holds nothing back', () => {
  const events = [...queueClose(fixSha), { event: 'reopened', created_at: '2026-12-12T11:00:00Z' }, { event: 'closed', commit_id: null, state_reason: 'not_planned', created_at: '2026-12-12T11:00:30Z' }];
  const github = fakeGh({ ...heldBack, events: { 39: events } });
  file(github, [testItem]);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues']);
});

// Point 3: a job's title names the job, not the fault.
test('a job\'s ticket is never held back by a closed one: a new fault of the same job is a new ticket', () => {
  assert.equal(jobItem.olderThanFix, undefined);
  const github = fakeGh({ ...heldBack, closed: [closedIssue(39, legacyJob.title), closedIssue(38, INCIDENT_TITLE)] });
  file(github, [jobItem]);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues']);
  assert.ok(!github.calls.some(call => call.includes('/events')), 'its closed ticket is not even looked at');
});

// #4592: #4574, a findings ticket, named the failing file in its brief while it was being built, and #4580 was opened for
// the same fault. The findings ticket and its comments are as scripts/finding.mjs writes them.
const HOLD = 'The page is held back from leaving';
const LATE = 'A late answer is lost';
const findingLine = (title, { box = ' ', source = 'PR #7' } = {}) => `- [${box}] ${title} — from ${source} <!-- finding: ${encodeURIComponent(title.toLowerCase())} -->`;
const brief = (title, where, again = '') => ({ author_association: 'MEMBER', body: `**${title}**${again}\n\nFrom PR #7. Category: \`bug\`.\n\n## What is wrong\nA listener stays, so \`${where}\` fails.\n\n## The fix\nIn \`app/layer.ts\`.` });
const findingsTicket = (number, lines, extra = {}) => ({
  number, title: 'screen-notes: findings of 2026-12-23', state: 'open', labels: ['bug', 'ready-for-agent', 'building', 'area:screen-notes'].map(name => ({ name })),
  body: `<!-- findings-ticket: scripts/finding.mjs -->\nThe findings.\n\n## Acceptance\n\n${lines.join('\n')}\n\n${charter}`, ...extra,
});
const paths = github => github.written.map(item => item.path);
const onFindings = (number, where, extra) => fakeGh({ findings: [findingsTicket(number, [findingLine(HOLD)])], comments: { [number]: [brief(HOLD, where)] }, ...extra });

test('a failing test whose file an open findings ticket names in its brief comments there and opens no ticket (#4592)', () => {
  const github = onFindings(70, 'tests/frame.spec.ts:12');
  assert.equal(file(github, [testItem]).failed, false);
  assert.deepEqual(paths(github), ['repos/o/r/issues/70/comments']);
  const { body } = github.written[0].data;
  assert.ok(body.includes(sha) && body.includes(runUrl), 'the commit and the run');
  assert.ok(body.includes('- `frame.spec.ts › the sidebar opens`, shard 3: `boom`'), 'the test and how it failed');
});

test('a findings ticket that names the file only in a ticked line, a closed one, one that names another file and one with no area each leave the failure its ticket (#4592)', () => {
  const opened = (github, why) => { assert.equal(file(github, [testItem]).failed, false); assert.deepEqual(paths(github), ['repos/o/r/issues'], why); };
  const done = findingsTicket(70, [findingLine(HOLD, { box: 'x' }), findingLine(LATE)]);
  opened(fakeGh({ findings: [done], comments: { 70: [brief(HOLD, 'tests/frame.spec.ts:12'), brief(LATE, 'tests/late.spec.ts:3')] } }), 'ticked');
  opened(onFindings(70, 'tests/frame.spec.ts:12', { findings: [findingsTicket(70, [findingLine(HOLD)], { state: 'closed' })] }), 'closed');
  for (const other of ['tests/app-frame.spec.ts:12', 'app-frame.spec.ts', 'tests/frame.spec.tsx', 'tests/other/frame.spec.ts', 'tests/frame.spec.ts-snapshots/a.png']) opened(onFindings(70, other), other);
  opened(onFindings(70, 'tests/frame.spec.ts:12', { findings: [findingsTicket(70, [findingLine(HOLD)], { labels: [{ name: 'needs-triage' }] })] }), 'the mark is text any reporter can write (#3185)');
  // A comment that is no line's brief, such as a run's evidence, names nothing.
  opened(fakeGh({ findings: [findingsTicket(70, [findingLine(HOLD)])], comments: { 70: [{ body: 'Failed: `tests/frame.spec.ts:12`' }] } }), 'no brief');
});

test('a findings ticket whose comments cannot be read, or that cannot be commented on, leaves the failure its ticket (#4592, #2927)', () => {
  const unread = onFindings(70, 'tests/frame.spec.ts:12', { comments: {} });
  const out = file(unread, [testItem]);
  assert.equal(out.failed, false);
  assert.deepEqual(paths(unread), ['repos/o/r/issues']);
  assert.ok(out.logged.some(line => /::warning::could not read the comments of #70/.test(line)));
  // The other findings tickets are still read.
  const beside = fakeGh({ findings: [findingsTicket(70, [findingLine(LATE)]), findingsTicket(71, [findingLine(HOLD)])], comments: { 71: [brief(HOLD, 'frame.spec.ts', ', met again')] } });
  file(beside, [testItem]);
  assert.deepEqual(paths(beside), ['repos/o/r/issues/71/comments']);
  const refused = onFindings(70, 'tests/frame.spec.ts:12', { refuse: /issues\/70\/comments$/ });
  assert.equal(file(refused, [testItem]).failed, false);
  assert.deepEqual(paths(refused), ['repos/o/r/issues']);
});

test('a findings line that names the file itself takes the failure, and a fault in several files goes only where one line names them all (#4592)', () => {
  const line = fakeGh({ findings: [findingsTicket(70, [findingLine('`frame.spec.ts` fails.')])] });
  file(line, [testItem]);
  assert.deepEqual(paths(line), ['repos/o/r/issues/70/comments'], 'and its unread comments are not needed');
  const hidden = "Error: expect(locator).toBeVisible() failed\n\nLocator:  locator('.frame-head')\nReceived: hidden";
  const shared = tickets({ jobs: [], sha, runUrl, shards: ['frame.spec.ts', 'app.spec.ts'].map((name, n) => ({ shard: String(n + 1), report: reportOf(name, [`case ${n}`, 'unexpected', [result('failed', hidden)]]) })) });
  assert.equal(shared.length, 1);
  const one = onFindings(70, 'tests/frame.spec.ts:12');
  file(one, shared);
  assert.deepEqual(paths(one), ['repos/o/r/issues'], 'the other file\'s test would have no ticket');
  const both = onFindings(70, 'tests/frame.spec.ts` and `tests/app.spec.ts');
  file(both, shared);
  assert.deepEqual(paths(both), ['repos/o/r/issues/70/comments']);
});

// Point 4.
test('a comment on the closed ticket that fails opens the ticket instead, so the failure is recorded', () => {
  const github = fakeGh({ ...heldBack, refuse: /issues\/39\/comments$/ });
  const out = file(github, [testItem]);
  assert.equal(out.failed, false);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues']);
  assert.ok(out.logged.some(line => /::warning::could not comment on #39/.test(line)));
  const both = fakeGh({ ...heldBack, refuse: /issues/ });
  assert.equal(file(both, [testItem]).failed, true, 'and when that fails too, the job is red');
});

// Point 5.
test('every page of the closed p0 list is read, and events past their page cap fail instead of reading as whole', () => {
  const crowd = Array.from({ length: 150 }, (_, n) => closedIssue(1000 + n, `Another ${n}`));
  const later = fakeGh({ ...heldBack, closed: [...crowd, closedIssue(39, testTitle)] });
  file(later, [testItem]);
  assert.deepEqual(later.written.map(item => item.path), ['repos/o/r/issues/39/comments'], 'a ticket on the second page is found');
  // 20 full pages of events, the close past them: the history is cut, so it is no proof of a fix.
  const noise = Array.from({ length: 2000 }, (_, n) => ({ event: 'labeled', created_at: new Date(Date.parse('2026-12-01T00:00:00Z') + n * 1000).toISOString() }));
  const cut = fakeGh({ ...heldBack, events: { 39: [...noise, ...queueClose(fixSha)] } });
  const out = file(cut, [testItem]);
  assert.deepEqual(cut.written.map(item => item.path), ['repos/o/r/issues']);
  assert.ok(out.logged.some(line => /could not read the events of #39/.test(line)));
  assert.throws(() => pages(fakeGh({ events: { 70: [...noise, noise[0]] } }).gh, 'repos/o/r/issues/70/events', 20), /more than 20 pages/);
  assert.equal(pages(fakeGh({ events: { 70: noise.slice(0, 1999) } }).gh, 'repos/o/r/issues/70/events', 20).length, 1999);
  assert.equal(pages(fakeGh({ events: { 70: noise } }).gh, 'repos/o/r/issues/70/events', 20).length, 2000, 'and so at the cap itself');
});

// #4182: the node tests run in shards of their own, and a failed shard names its tests from its own report.
test('a failed shard of the node tests names its failing test, and one that named none is the incident\'s (#4182)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'full-suite-tickets-node-'));
  try {
    const jobsFile = join(dir, 'jobs.jsonl');
    writeFileSync(jobsFile, ['node (1)', 'node (2)'].map(name => JSON.stringify({ name: `suite / ${name}`, conclusion: 'failure', html_url: `https://x/job/${name}`, step: 'the node tests' })).join('\n'));
    for (const [shard, lines] of [['1', [{ file: 'tests/a.test.mjs', line: 3, name: 'a case', failure: 'boom' }]], ['2', []]]) {
      mkdirSync(join(dir, 'reports', `node-tests-${shard}`), { recursive: true });
      writeFileSync(join(dir, 'reports', `node-tests-${shard}`, 'node-failures.jsonl'), lines.map(line => JSON.stringify(line)).join('\n'));
      writeFileSync(join(dir, 'reports', `node-tests-${shard}`, 'steps.json'), JSON.stringify([{ name: 'discovery', result: 'success' }, { name: 'node', result: 'failure' }]));
    }
    const printed = execFileSync(process.execPath, [resolve('scripts/full-suite-tickets.mjs'), jobsFile, join(dir, 'reports'), sha, runUrl], { encoding: 'utf8' })
      .trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(printed.map(item => item.title), ['Full suite after merge fails: tests/a.test.mjs › a case', INCIDENT_TITLE]);
    assert.match(printed[0].body, /job `node \(1\)`: `boom`/);
    assert.deepEqual(printed[1].jobs.map(job => job.name), ['node (2)']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The command lines the workflow's ticket job runs: the run's jobs and each shard's report in, one ticket a line out; and
// the open issue that already holds a title, found by its title or its "## Also records" list as a flaky test's is.
test('the command lines print each ticket and the open issue that holds a title', () => {
  const dir = mkdtempSync(join(tmpdir(), 'full-suite-tickets-'));
  try {
    const jobsFile = join(dir, 'jobs.jsonl');
    writeFileSync(jobsFile, [{ name: 'suite / integration (5)', conclusion: 'failure' }, { name: 'suite / fast', conclusion: 'failure' }, { name: 'suite / install-proxy', conclusion: 'failure' }].map(line => JSON.stringify(line)).join('\n'));
    mkdirSync(join(dir, 'times', 'browser-times-5'), { recursive: true });
    writeFileSync(join(dir, 'times', 'browser-times-5', 'times.json'), JSON.stringify(report(['the sidebar opens', 'unexpected', [result('failed', 'boom')]])));
    // A shard that wrote no report, and an unreadable one, are left out.
    mkdirSync(join(dir, 'times', 'browser-times-6'));
    mkdirSync(join(dir, 'times', 'browser-times-7'));
    writeFileSync(join(dir, 'times', 'browser-times-7', 'times.json'), '{');
    // The fast job's reports beside them (#3633).
    mkdirSync(join(dir, 'times', 'fast-tests'));
    writeFileSync(join(dir, 'times', 'fast-tests', 'components.json'), JSON.stringify(components([path, 'failed', [failedComponent]])));
    // A line cut short is left out, never the lines beside it.
    writeFileSync(join(dir, 'times', 'fast-tests', 'node-failures.jsonl'), `${JSON.stringify({ file: 'tests/a.test.mjs', line: 3, name: 'a case', failure: 'boom' })}\n{"file":"tests/b\n`);
    // A components step that ended wrote an empty list of what it still ran (#3690): nothing more is named.
    writeFileSync(join(dir, 'times', 'fast-tests', 'components-unfinished.json'), '[]\n');
    writeFileSync(join(dir, 'times', 'fast-tests', 'steps.json'), JSON.stringify([{ name: 'lint', result: 'success' }, { name: 'node', result: 'failure' }, { name: 'components', result: 'failure' }]));
    const script = resolve('scripts/full-suite-tickets.mjs');
    const printed = execFileSync(process.execPath, [script, jobsFile, join(dir, 'times'), sha, runUrl], { encoding: 'utf8' })
      .trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(printed.map(item => item.title), [
      'Full suite after merge fails: frame.spec.ts › the sidebar opens',
      'Full suite after merge fails: tests/components/apps-sheet.test.tsx › the apps sheet › a kept list\'s read behind it is asked once Settings\' parts are read',
      'Full suite after merge fails: tests/a.test.mjs › a case',
      INCIDENT_TITLE,
    ]);
    printed.splice(1, 2);
    assert.deepEqual(printed[1].jobs.map(job => job.title), ['Full suite after merge fails: job install-proxy']);
    // A job's ticket has no message for a closed ticket: only a test's may be held back by a fix (#2927).
    assert.equal(typeof printed[0].olderThanFix, 'string');
    assert.equal(printed[1].olderThanFix, undefined);
    // `file` files them through a `gh` on PATH, and exits 1 when one could not be filed.
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const log = join(dir, 'calls.jsonl');
    writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const input = process.argv.includes('--input') ? fs.readFileSync(0, 'utf8') : undefined;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
const line = process.argv.slice(2).join(' ');
if (line.includes('state=open')) process.stdout.write(JSON.stringify([{ number: 40, title: 'Full suite after merge fails: job install-proxy', body: '' }]));
else if (line.includes('state=closed')) process.stdout.write('[]');
else if (line.includes('/issues/40/comments')) process.stdout.write('{"html_url":"https://example.test/40#c"}');
else if (process.env.REFUSE) { process.stderr.write('HTTP 500'); process.exit(1); }
else process.stdout.write('{"html_url":"https://example.test/41"}');
`);
    chmodSync(join(bin, 'gh'), 0o755);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r' };
    const filed = spawnSync(process.execPath, [script, 'file', jobsFile, join(dir, 'times'), sha, runUrl], { encoding: 'utf8', env });
    assert.equal(filed.status, 0, filed.stderr + filed.stdout);
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.ok(calls.every(call => call.args[0] === 'api'), 'gh api alone');
    const opened = calls.find(call => call.args.join(' ') === 'api --method POST repos/o/r/issues --input -');
    assert.equal(JSON.parse(opened.input).title, printed[0].title);
    assert.equal(JSON.parse(calls.find(call => call.args.join(' ').includes('/issues/40/comments')).input).body, printed[1].jobs[0].comment);
    assert.equal(spawnSync(process.execPath, [script, 'file', jobsFile, join(dir, 'times'), sha, runUrl], { encoding: 'utf8', env: { ...env, REFUSE: '1' } }).status, 1, 'a ticket it could not open fails the job');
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
  // main's runs are never cancelled; a newer run by hand on another branch cancels the older one (#3626, tests/ci-draft.test.mjs).
  assert.equal(workflow.concurrency['cancel-in-progress'], "${{ github.event_name == 'workflow_dispatch' && github.ref != 'refs/heads/main' }}");
  assert.equal(workflow.jobs.suite.uses, './.github/workflows/ci.yml');
  assert.deepEqual(workflow.jobs.suite.with, { full: true });
  const tickets = workflow.jobs.tickets;
  assert.deepEqual(tickets.needs, ['suite']);
  // Only main's runs file tickets: a run by hand on another branch is that branch's diagnosis, not main's fault.
  assert.equal(tickets.if, "${{ !cancelled() && needs.suite.result == 'failure' && github.ref == 'refs/heads/main' }}");
  assert.equal(tickets.permissions.issues, 'write');
  assert.equal(tickets.permissions['pull-requests'], 'read', 'GraphQL names a pull request that closed a ticket only to a token that may read it (#3513)');
  const run = tickets.steps.map(step => step.run ?? '').join('\n');
  // The filing is the script's own (`fileTickets`, proved above over a stand-in gh): the workflow hands it the run's jobs
  // and each shard's report.
  assert.match(run, /node scripts\/full-suite-tickets\.mjs file "\$RUNNER_TEMP\/jobs\.jsonl" "\$RUNNER_TEMP\/reports" "\$GITHUB_SHA" "\$RUN_URL"/);
  // Each shard's report and the fast job's failing tests (#3633) land in the folder the script reads.
  const downloads = tickets.steps.filter(step => (step.uses ?? '').startsWith('actions/download-artifact@'));
  assert.deepEqual(downloads.map(step => [step.with.pattern, step.with.path]), [['browser-times-*', '${{ runner.temp }}/reports'], ['fast-tests', '${{ runner.temp }}/reports'], ['node-tests-*', '${{ runner.temp }}/reports']]);
  assert.doesNotMatch(run, /gh api "repos\/\$GITHUB_REPOSITORY\/issues"/, 'no ticket is opened beside it');
  // The CI workflow calls nothing back: its `full` input is the call's.
  const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  // The fast job keeps its failing tests' reports when its tests failed, under the name the ticket job downloads (#3633).
  const keep = ci.jobs.fast.steps.find(step => step.with?.name === 'fast-tests');
  assert.equal(keep.uses, 'actions/upload-artifact@v4');
  assert.equal(keep.if, "${{ failure() && steps.fast.outcome == 'failure' }}");
  // With what the components step still ran when it was stopped at its limit (#3690), and its browser's start (#5898).
  assert.deepEqual(keep.with.path.trim().split('\n'), ['ci-ledger/fast/components.json', 'ci-ledger/fast/components-unfinished.json', 'ci-ledger/fast/components-start.log', 'ci-ledger/fast/steps.json']);
  // So does each shard of the node tests, which name theirs (#4182).
  const keepNode = ci.jobs.node.steps.find(step => step.with?.name === 'node-tests-${{ matrix.shard }}');
  assert.equal(keepNode.if, "${{ failure() && steps.tests.outcome == 'failure' }}");
  assert.deepEqual(keepNode.with.path.trim().split('\n'), ['ci-ledger/node/node-failures.jsonl', 'ci-ledger/node/steps.json']);
  assert.equal(keep.with['if-no-files-found'], 'ignore');
  assert.deepEqual(ci.on.workflow_call.inputs.full, { type: 'boolean', default: false });
});

// CodeRabbit's late review of #2915 (#2927): an issue a workflow opens with GITHUB_TOKEN starts no issue-state run, so it
// must open with a category and a state itself (docs/agents/triage-labels.md), as the full suite's tickets do.
test('the issues the workflows open carry a category and a state: the budget-regression issue and the full suite\'s tickets', async () => {
  const { STATES } = await import('../scripts/issue-state.mjs');
  const categories = ['bug', 'enhancement', 'wish', 'flaky'];
  const step = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.budgets.steps.find(item => item.name === 'open or update the budget-regression issue');
  const create = step.run.split('\n').find(line => line.includes('gh issue create'));
  const budgetLabels = [...create.matchAll(/--label (\S+)/g)].map(match => match[1]);
  assert.deepEqual(budgetLabels, ['budget-regression', 'bug', 'priority:p0', 'ready-for-agent']);
  assert.deepEqual(INCIDENT_LABELS, [...TICKET_LABELS, 'area:ci'], 'the CI incident is a ticket of the CI area (#3598)');
  for (const labels of [budgetLabels, TICKET_LABELS, INCIDENT_LABELS]) {
    assert.equal(labels.filter(label => categories.includes(label)).length, 1, `one category: ${labels}`);
    assert.equal(labels.filter(label => STATES.includes(label)).length, 1, `one state: ${labels}`);
  }
});

// #3513: a pull request's body is read when the ticketer runs, not as it was at the merge, so a body edited to close the
// ticket after a person closed it would pass for the fix. GraphQL's `closer` of the last close says who closed it.
const closedEvent = (closer, stateReason = 'COMPLETED') => ({ data: { repository: { issue: { timelineItems: { nodes: [{ createdAt: '2026-12-15T11:45:28Z', stateReason, closer }] } } } } });

test("a close's fix is its GraphQL closer: a merged pull request's merge commit or a commit, never a person's close (#3513)", () => {
  assert.deepEqual(closerFix(closedEvent({ __typename: 'PullRequest', number: 3487, mergeCommit: { oid: 'b644505' } })), { fix: 'b644505' });
  assert.deepEqual(closerFix(closedEvent({ __typename: 'Commit', oid: 'c0ffee' })), { fix: 'c0ffee' });
  assert.deepEqual(closerFix(closedEvent(null)), { fix: undefined }, 'a person closed it');
  assert.deepEqual(closerFix(closedEvent({ __typename: 'PullRequest', number: 9, mergeCommit: null })), { fix: undefined }, 'an unmerged pull request');
  assert.deepEqual(closerFix(closedEvent({ __typename: 'PullRequest', number: 3487, mergeCommit: { oid: 'b644505' } }, 'NOT_PLANNED')), { fix: undefined });
  assert.deepEqual(closerFix({ data: { repository: { issue: { timelineItems: { nodes: [] } } } } }), { fix: undefined });
  assert.equal(closerFix({ errors: [{ message: 'Resource not accessible' }] }), undefined, 'an answer with errors is unread');
  assert.equal(closerFix({}), undefined);
});

test('the fix of a queue-merged close is read from GraphQL, and a person\'s close is no fix even when a pull request merged in its minute now says it closes the ticket (#3513)', () => {
  const fix = 'b64450577305916ce0fd6e9f0fef65276d892308';
  const run = '34cf592';
  const [item] = tickets({ jobs: [{ name: 'suite / integration (3)', conclusion: 'failure' }], shards: [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]])], sha: run, runUrl });
  const compare = { [`${fix}...${run}`]: 'behind', [`${fix}...main`]: 'ahead' };
  // #3484, closed by #3487 through the queue: GraphQL names the pull request, and no REST timeline is needed.
  const queued = fakeGh({
    closed: [closedIssue(3484, testTitle)], events: { 3484: close3484 }, compare,
    graphql: { 3484: closedEvent({ __typename: 'PullRequest', number: 3487, mergeCommit: { oid: fix } }) },
  });
  assert.equal(fileTickets({ repository: 'o/r', sha: run, items: [item], gh: queued.gh, log: () => {} }).failed, false);
  assert.deepEqual(queued.written.map(written => written.path), ['repos/o/r/issues/3484/comments']);
  assert.match(queued.written[0].data.body, new RegExp(`older than ${fix}, the fix that closed this ticket`));
  assert.ok(!queued.calls.some(call => /\/timeline|\/pulls\//.test(call)), queued.calls.join('\n'));
  // A person's close (closer null): #3487 merged within its minute and its body was edited afterwards to close the ticket.
  const person = fakeGh({
    closed: [closedIssue(3484, testTitle)], events: { 3484: close3484 }, timeline: { 3484: timeline3484 },
    pulls: { 3487: { number: 3487, merged_at: '2026-12-15T11:45:26Z', merge_commit_sha: fix, body: 'Closes #3484' } }, compare,
    graphql: { 3484: closedEvent(null) },
  });
  assert.equal(fileTickets({ repository: 'o/r', sha: run, items: [item], gh: person.gh, log: () => {} }).failed, false);
  assert.deepEqual(person.written.map(written => written.path), ['repos/o/r/issues']);
});

// Run 49910111932 on main (#3598) failed at startup with no job: CI's `edit-code-result` job asked for `pull-requests:
// read` (#3540), and a called workflow's job may ask for no more than its caller grants, which was `none`. Every scope
// any job of ci.yml asks for is granted by the full suite's call, at least as wide.
test('the full suite\'s call grants every permission each job of CI asks for, so the run starts', () => {
  const rank = { none: 0, read: 1, write: 2 };
  const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  // Every call of ci.yml, in any workflow: today the full suite's alone.
  const calls = readdirSync('.github/workflows').filter(name => /\.ya?ml$/.test(name))
    .flatMap(name => Object.entries(load(readFileSync(`.github/workflows/${name}`, 'utf8')).jobs ?? {}).map(([job, entry]) => ({ at: `${name} ${job}`, entry })))
    .filter(({ entry }) => entry.uses === './.github/workflows/ci.yml');
  assert.ok(calls.some(({ at }) => at === 'full-suite.yml suite'), 'the full suite calls CI');
  for (const { at, entry } of calls) {
    const granted = entry.permissions;
    assert.ok(typeof granted === 'object', `${at} names its permissions`);
    for (const [name, job] of [['(the workflow)', ci], ...Object.entries(ci.jobs)]) {
      for (const [scope, level] of Object.entries(job.permissions ?? {})) {
        assert.ok(rank[granted[scope] ?? 'none'] >= rank[level], `${name} asks for ${scope}: ${level}, which ${at} grants`);
      }
    }
  }
  assert.equal(calls.find(({ at }) => at === 'full-suite.yml suite').entry.permissions['pull-requests'], 'read', 'read only: the suite writes no pull request');
});

// ---- the CI incident (#3598) ----
// Full suite after merge run 49889974857 turned one post-merge check into 22 job tickets (#3564–#3585) and 22 sessions,
// with competing pull requests: 20 install areas and integration (1) failed on Docker Hub refusing the runner's sign-in,
// and install-updater on its checkout. Those jobs are one incident, its causes told apart by the step each failed at.
const runJobs = [
  ...['measure', 'agents', 'proxy', 'agents-sandbox', 'first-install', 'rollback', 'backup', 'update', 'sandbox-update-failed', 'staged-update', 'engines-update', 'sandbox-rollback', 'release-update', 'companies', 'one-line', 'staged-update-failed', 'previous-archive', 'sandbox-update', 'sizes', 'backup-engines']
    .map((area, n) => ({ name: `suite / install-${area}`, conclusion: 'failure', html_url: `https://x/job/${100 + n}`, step: 'install area' })),
  { name: 'suite / integration (1)', conclusion: 'failure', html_url: 'https://x/job/200', step: 'browser suite' },
  { name: 'suite / install-updater', conclusion: 'failure', html_url: 'https://x/job/300', step: 'Run actions/checkout@v4' },
  // The aggregate, and the jobs that are never a ticket.
  { name: 'suite / check', conclusion: 'failure', html_url: 'https://x/job/400', step: 'verdict' },
  { name: 'suite / budgets', conclusion: 'failure' },
  { name: 'suite / integration (2)', conclusion: 'success' },
];
const incidentOf = (jobs, at = sha) => tickets({ jobs, shards: [], sha: at, runUrl });

test('the 22 jobs of run 49889974857 and its aggregate open exactly one CI incident, with a check and the link of every job (#3598)', () => {
  const items = incidentOf(runJobs);
  assert.deepEqual(items.map(item => item.title), [INCIDENT_TITLE]);
  const github = fakeGh();
  assert.equal(file(github, items).failed, false);
  assert.equal(github.written.length, 1, 'one ticket, nothing else');
  const [{ path, data }] = github.written;
  assert.equal(path, 'repos/o/r/issues');
  assert.deepEqual(data.labels, ['bug', 'priority:p0', 'ready-for-agent', 'area:ci']);
  const failing = runJobs.slice(0, 22);
  for (const job of failing) {
    const name = job.name.replace('suite / ', '');
    assert.ok(data.body.includes(`- [ ] The job \`${name}\` passes again on \`main\``), `${name} has its check`);
    assert.ok(data.body.includes(`(${job.html_url})`), `${name}'s link is kept`);
  }
  assert.equal((data.body.match(/^- \[ \] The job /gm) ?? []).length, 22, 'a check for each job, none for the aggregate');
  assert.doesNotMatch(data.body, /`check`|`budgets`/, 'the aggregate and the quiet jobs are no check');
  // The causes are told apart: the checkout's failure is not the install areas'.
  assert.match(data.body, /### The step `install area` \(20 jobs\)/);
  assert.match(data.body, /### The step `browser suite` \(1 job\)/);
  assert.match(data.body, /### The step `Run actions\/checkout@v4` \(1 job\)\n\n- \[install-updater\]\(https:\/\/x\/job\/300\): failed at the step `Run actions\/checkout@v4`/);
  assert.match(data.body, /- \[ \] The job `install-updater` passes again on `main` \(failed at the step `Run actions\/checkout@v4`, \[job\]\(https:\/\/x\/job\/300\), at abc123, \[run\]\(https:\/\/github\.com\/owner\/gtmworks\/actions\/runs\/1\)\)\./);
  // The full charter.
  assert.ok(data.body.endsWith(charter), 'the Hermes charter, whole');
});

test('the same report again comments its evidence on the open incident and opens no ticket (#3598)', () => {
  const [first] = incidentOf(runJobs);
  const github = fakeGh({ open: [{ number: 50, title: INCIDENT_TITLE, body: first.body, labels: [{ name: 'ready-for-agent' }] }] });
  assert.equal(file(github, incidentOf(runJobs, 'def456')).failed, false);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues/50/comments'], 'one comment, no ticket, no edit');
  const comment = github.written[0].data.body;
  assert.match(comment, /^Failed again at def456 \(\[run\]/);
  for (const job of runJobs.slice(0, 22)) assert.ok(comment.includes(`(${job.html_url})`), `${job.name}'s link`);
  assert.doesNotMatch(comment, /New to this incident|Added to this ticket's checks/);
});

test('a job new to the open incident is added to its checks and marked in the comment; one beside an incident being built opens an incident of its own (#3598)', () => {
  const [first] = incidentOf(runJobs.slice(0, 2));
  const later = incidentOf([...runJobs.slice(0, 2), { name: 'suite / cloud-verify', conclusion: 'failure', html_url: 'https://x/job/500', step: 'walk' }], 'def456');
  const github = fakeGh({ open: [{ number: 50, title: INCIDENT_TITLE, body: first.body, labels: [{ name: 'ready-for-agent' }] }] });
  assert.equal(file(github, later).failed, false);
  // Needs-info while its checks grow, ready again once their evidence is on it (#3640).
  assert.deepEqual(github.written.map(item => [item.method ?? 'POST', item.path]), [['POST', 'repos/o/r/issues/50/comments'], ['PUT', 'repos/o/r/issues/50/labels'], ['PATCH', 'repos/o/r/issues/50'], ['POST', 'repos/o/r/issues/50/comments'], ['PUT', 'repos/o/r/issues/50/labels']]);
  assert.doesNotMatch(github.written[0].data.body, /cloud-verify/, 'the jobs it holds get their evidence first');
  const body = github.written[2].data.body;
  assert.ok(body.startsWith(first.body.split('- [ ] Each fault is fixed')[0]), 'what the body held is kept');
  assert.match(body, /- \[ \] The job `cloud-verify` passes again on `main` \(failed at the step `walk`, \[job\]\(https:\/\/x\/job\/500\), at def456,[^\n]*\n- \[ \] Each fault is fixed/);
  assert.equal((body.match(/^- \[ \] The job /gm) ?? []).length, 3);
  assert.match(github.written[3].data.body, /Added to this ticket's checks: `cloud-verify`\./);
  assert.match(github.written[3].data.body, /\[cloud-verify\]\(https:\/\/x\/job\/500\): failed at the step `walk`, and named no failing test\. New to this incident\./);
  // Being built: its body is never written, and the new job opens an incident of its own, which holds it.
  const building = fakeGh({ open: [{ number: 50, title: INCIDENT_TITLE, body: first.body, labels: [{ name: 'building' }] }] });
  assert.equal(file(building, later).failed, false);
  assert.deepEqual(building.written.map(item => [item.method ?? 'POST', item.path]), [['POST', 'repos/o/r/issues/50/comments'], ['POST', 'repos/o/r/issues']]);
  const opened = building.written[1].data;
  assert.equal(opened.title, INCIDENT_TITLE);
  assert.match(opened.body, /while #50, the incident before, was being built/);
  assert.equal((opened.body.match(/^- \[ \] The job /gm) ?? []).length, 1);
  assert.match(opened.body, /The job `cloud-verify` passes again/);
  // Claimed since the list was read: the body read again says so, and it is not written.
  const claimed = fakeGh({ open: [{ number: 50, title: INCIDENT_TITLE, body: first.body, labels: [] }], now: { 50: { number: 50, state: 'open', title: INCIDENT_TITLE, body: `${first.body}\n\nEdited by the session.`, labels: [{ name: 'building' }] } } });
  file(claimed, later);
  assert.ok(!claimed.written.some(item => item.method === 'PATCH'), 'a body claimed since the list was read is not written');
  assert.equal(claimed.written.at(-1).path, 'repos/o/r/issues');
  // Edited since: the check is added to the body as it is now, so the edit stays.
  const edited = fakeGh({ open: [{ number: 50, title: INCIDENT_TITLE, body: first.body, labels: [] }], now: { 50: { number: 50, state: 'open', title: INCIDENT_TITLE, body: `${first.body}\n\nEdited by a person.`, labels: [] } } });
  file(edited, later);
  assert.match(edited.written.find(item => item.method === 'PATCH').data.body, /Edited by a person\.$/);
  // A write that fails names nothing as added: the jobs open an incident of their own instead.
  const refused = fakeGh({ open: [{ number: 50, title: INCIDENT_TITLE, body: first.body, labels: [] }], refuse: /^repos\/o\/r\/issues\/50$/ });
  file(refused, later);
  assert.ok(!refused.written.some(item => /Added to this ticket's checks/.test(item.data.body ?? '')));
  assert.equal(refused.written.at(-1).path, 'repos/o/r/issues');
});

test('an incident closed since the list was read holds nothing: its jobs open a new one (#3598)', () => {
  const [first] = incidentOf(runJobs.slice(0, 2));
  const github = fakeGh({ open: [{ number: 50, title: INCIDENT_TITLE, body: first.body, labels: [] }], now: { 50: { number: 50, state: 'closed', title: INCIDENT_TITLE, body: first.body, labels: [] } } });
  file(github, incidentOf(runJobs.slice(0, 2), 'def456'));
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues']);
});

test('an incident whose failing tests do not fit its body keeps every test in comments under GitHub\'s limit (#3598)', () => {
  const many = Array.from({ length: 400 }, (_, index) => [`a long test name ${'x'.repeat(200)} ${index}`, 'unexpected', [result('failed', `fault ${'y'.repeat(200)} ${index}`)]]);
  const jobs = [1, 2].map(n => ({ name: `suite / integration (${n})`, conclusion: 'failure', html_url: `https://x/job/${n}` }));
  const items = tickets({ jobs, shards: [shard(1, ...many), shard(2, ...many)], sha, runUrl });
  assert.deepEqual(items.map(item => item.title), [INCIDENT_TITLE]);
  const github = fakeGh();
  assert.equal(file(github, items).failed, false);
  const [created, ...rest] = github.written;
  const ready = rest.pop();
  const comments = rest;
  assert.equal(created.path, 'repos/o/r/issues');
  for (const { data } of [created, ...comments]) assert.ok(data.body.length <= BODY_LIMIT, `${data.body.length} characters`);
  // Ready for a session only once every failing test is on it (#3610's review).
  assert.deepEqual(created.data.labels, ['bug', 'priority:p0', 'needs-info', 'area:ci']);
  assert.deepEqual([ready.method, ready.path, ready.data.labels], ['PUT', 'repos/o/r/issues/901/labels', ['bug', 'priority:p0', 'ready-for-agent', 'area:ci']]);
  assert.match(created.data.body, /they are in the comments below/);
  assert.equal((created.data.body.match(/^- \[ \] The job /gm) ?? []).length, 2, 'a check for each job, in the body');
  assert.ok(comments.length > 1 && comments.every(item => item.path === 'repos/o/r/issues/901/comments'), 'the comments are on the incident it opened');
  const listed = comments.map(item => item.data.body).join('\n');
  for (const index of [0, 199, 399]) assert.equal(listed.split(`x ${index}\``).length - 1, 2, `test ${index} of both shards is listed`);
});

test('a job whose own ticket from before is open comments there, and the others go to the incident (#3598)', () => {
  const github = fakeGh({ open: [{ number: 3579, title: 'Full suite after merge fails: job install-updater', body: '' }] });
  assert.equal(file(github, incidentOf(runJobs)).failed, false);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues/3579/comments', 'repos/o/r/issues']);
  assert.match(github.written[0].data.body, /\[install-updater\]\(https:\/\/x\/job\/300\)/);
  assert.equal((github.written[1].data.body.match(/^- \[ \] The job /gm) ?? []).length, 21);
  assert.doesNotMatch(github.written[1].data.body, /install-updater/);
  // Every job's own ticket open: the incident opens not at all.
  const all = fakeGh({ open: [{ number: 3579, title: 'Full suite after merge fails: job install-updater', body: '' }] });
  file(all, incidentOf([runJobs[21]]));
  assert.deepEqual(all.written.map(item => item.path), ['repos/o/r/issues/3579/comments']);
});

test('after the incident closes, a later failure opens a new incident (#3598)', () => {
  const [first] = incidentOf(runJobs);
  const github = fakeGh({ closed: [{ ...closedIssue(50, INCIDENT_TITLE), body: first.body }] });
  file(github, incidentOf(runJobs.slice(0, 1), 'def456'));
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues']);
  assert.equal(github.written[0].data.title, INCIDENT_TITLE);
});

test('a named test keeps its own ticket beside the incident, and its shard is no check of it (#3598)', () => {
  const jobs = [...runJobs.slice(19, 22), { name: 'suite / integration (3)', conclusion: 'failure', html_url: 'https://x/job/3' }];
  const items = tickets({ jobs, shards: [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]])], sha, runUrl });
  assert.deepEqual(items.map(item => item.title), [testTitle, INCIDENT_TITLE]);
  assert.deepEqual(items[1].jobs.map(job => job.name), ['install-backup-engines', 'integration (1)', 'install-updater']);
  assert.equal(typeof items[0].olderThanFix, 'string', 'the test is still held back by a fix its run lacks');
});

test('an incident whose failing tests could not all be posted stays needs-info, never ready with part of its evidence (#3610\'s review)', () => {
  const many = Array.from({ length: 400 }, (_, index) => [`a long test name ${'x'.repeat(200)} ${index}`, 'unexpected', [result('failed', `fault ${'y'.repeat(200)} ${index}`)]]);
  const items = tickets({ jobs: [{ name: 'suite / integration (1)', conclusion: 'failure', html_url: 'https://x/job/1' }], shards: [shard(1, ...many), shard(2, ...many)], sha, runUrl });
  const github = fakeGh({ refuse: /^repos\/o\/r\/issues\/901\/comments$/ });
  assert.equal(file(github, items).failed, true);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues']);
  assert.ok(github.written[0].data.labels.includes('needs-info'));
});

test('an incident claimed between the list and the read again is named by the incident a new job opens (#3610\'s review)', () => {
  const [first] = incidentOf(runJobs.slice(0, 2));
  const later = incidentOf([...runJobs.slice(0, 2), { name: 'suite / cloud-verify', conclusion: 'failure', html_url: 'https://x/job/500', step: 'walk' }], 'def456');
  // The list shows #50 unclaimed; read again, it is being built.
  const github = fakeGh({ open: [{ number: 50, title: INCIDENT_TITLE, body: first.body, labels: [] }], now: { 50: { number: 50, state: 'open', title: INCIDENT_TITLE, body: first.body, labels: [{ name: 'building' }] } } });
  file(github, later);
  const opened = github.written.find(item => item.path === 'repos/o/r/issues');
  assert.match(opened.data.body, /while #50, the incident before, was being built/);
});

// #3640, from #3638's review: an incident's readiness follows its evidence even when one GitHub write fails partway.
const labelsOf = item => item.data.labels;
test('jobs added to a ready incident make it needs-info before its checks are written, and ready again only once their evidence is on it (#3640)', () => {
  const [first] = incidentOf(runJobs.slice(0, 2));
  const later = incidentOf([...runJobs.slice(0, 2), { name: 'suite / cloud-verify', conclusion: 'failure', html_url: 'https://x/job/500', step: 'walk' }], 'def456');
  const ready = { number: 50, title: INCIDENT_TITLE, body: first.body, labels: [{ name: 'bug' }, { name: 'priority:p0' }, { name: 'ready-for-agent' }, { name: 'area:ci' }] };
  const github = fakeGh({ open: [ready] });
  assert.equal(file(github, later).failed, false);
  assert.deepEqual(github.written.map(item => [item.method ?? 'POST', item.path]), [
    ['POST', 'repos/o/r/issues/50/comments'], ['PUT', 'repos/o/r/issues/50/labels'], ['PATCH', 'repos/o/r/issues/50'],
    ['POST', 'repos/o/r/issues/50/comments'], ['PUT', 'repos/o/r/issues/50/labels'],
  ]);
  assert.deepEqual(labelsOf(github.written[1]), ['bug', 'priority:p0', 'needs-info', 'area:ci']);
  assert.deepEqual(labelsOf(github.written[4]), ['bug', 'priority:p0', 'ready-for-agent', 'area:ci']);
  // Its evidence comment fails after the body write: it is left needs-info, never ready with checks and no tests behind them.
  let comments = 0;
  const cut = fakeGh({ open: [ready] });
  const gh = (args, input) => {
    if (args.includes('repos/o/r/issues/50/comments') && ++comments === 2) throw Object.assign(new Error('failed'), { stderr: 'HTTP 502' });
    return cut.gh(args, input);
  };
  assert.equal(file({ ...cut, gh }, later).failed, true);
  const labelWrites = cut.written.filter(item => item.path === 'repos/o/r/issues/50/labels');
  assert.deepEqual(labelWrites.map(labelsOf), [['bug', 'priority:p0', 'needs-info', 'area:ci']]);
  // Its checks cannot be written: it is put back as it was, and the jobs open an incident of their own.
  const refused = fakeGh({ open: [ready], refuse: /^repos\/o\/r\/issues\/50$/ });
  file(refused, later);
  assert.deepEqual(refused.written.filter(item => item.path === 'repos/o/r/issues/50/labels').map(labelsOf),
    [['bug', 'priority:p0', 'needs-info', 'area:ci'], ['bug', 'priority:p0', 'ready-for-agent', 'area:ci']]);
  assert.equal(refused.written.at(-1).path, 'repos/o/r/issues');
  // Marking it needs-info fails: its body is not written, and the jobs open an incident of their own.
  const unmarked = fakeGh({ open: [ready], refuse: /^repos\/o\/r\/issues\/50\/labels$/ });
  file(unmarked, later);
  assert.ok(!unmarked.written.some(item => item.method === 'PATCH'));
  assert.equal(unmarked.written.at(-1).path, 'repos/o/r/issues');
});

test('a needs-info incident whose jobs a later run comments in full is marked ready-for-agent, and one being built is not (#3640)', () => {
  const [first] = incidentOf(runJobs.slice(0, 2));
  const waiting = { number: 50, title: INCIDENT_TITLE, body: first.body, labels: [{ name: 'bug' }, { name: 'priority:p0' }, { name: 'needs-info' }, { name: 'area:ci' }] };
  const github = fakeGh({ open: [waiting] });
  assert.equal(file(github, incidentOf(runJobs.slice(0, 2), 'def456')).failed, false);
  assert.deepEqual(github.written.map(item => [item.method ?? 'POST', item.path]), [['POST', 'repos/o/r/issues/50/comments'], ['PUT', 'repos/o/r/issues/50/labels']]);
  assert.deepEqual(labelsOf(github.written[1]), ['bug', 'priority:p0', 'ready-for-agent', 'area:ci']);
  // Its comment fails: it stays needs-info.
  const refused = fakeGh({ open: [waiting], refuse: /^repos\/o\/r\/issues\/50\/comments$/ });
  assert.equal(file(refused, incidentOf(runJobs.slice(0, 2), 'def456')).failed, true);
  assert.deepEqual(refused.written, []);
  // A ready incident is left as it is, and so is one a session is building.
  for (const labels of [[{ name: 'ready-for-agent' }], [{ name: 'needs-info' }, { name: 'building' }]]) {
    const left = fakeGh({ open: [{ ...waiting, labels }] });
    file(left, incidentOf(runJobs.slice(0, 2), 'def456'));
    assert.deepEqual(left.written.map(item => item.path), ['repos/o/r/issues/50/comments']);
  }
});

// #3873: run 50665851466 at b469147 failed past the limit, so integration (1) listed its one failing test, kanban-card's
// side peek, in an incident. #3865, closed as completed by #3868's 99292d2 23 seconds after that test failed, held the same
// test: the run lacked the fix, and the job opened #3873 for a fault already fixed.
test('an incident\'s job whose failing tests a closed incident held, with a fix its run lacks, comments there and opens nothing (#3873)', () => {
  const many = Array.from({ length: TEST_TICKET_LIMIT }, (_, index) => [`a walk ${index}`, 'unexpected', [result('failed', `not visible ${index}`)]]);
  const peek = ['the window opens as a side peek', 'unexpected', [result('failed', 'deep equality')]];
  const jobs = [1, 3].map(n => ({ name: `suite / integration (${n})`, conclusion: 'failure', html_url: `https://x/job/${n}`, step: 'integration' }));
  const [before] = tickets({ jobs: jobs.slice(0, 1), shards: [shard(1, peek), shard(3, ...many)], sha: 'old000', runUrl });
  const [later] = tickets({ jobs, shards: [shard(1, peek), shard(3, ...many)], sha, runUrl });
  const fixed = { ...closedIssue(3865, INCIDENT_TITLE), body: before.body };
  const lacking = { [`${fixSha}...${sha}`]: 'behind', [`${fixSha}...main`]: 'ahead' };
  const github = fakeGh({ closed: [fixed], events: { 3865: queueClose(fixSha) }, compare: lacking });
  assert.equal(file(github, [later]).failed, false);
  // The closed incident gets the job's evidence; the other job, whose tests it never held, opens the new incident alone.
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues/3865/comments', 'repos/o/r/issues']);
  const [comment, opened] = github.written.map(item => item.data);
  assert.match(comment.body, new RegExp(`^Failed at abc123 \\(\\[run\\]\\([^)]+\\)\\), a commit older than ${fixSha}, the fix that closed this incident: `));
  assert.match(comment.body, /\[integration \(1\)\]\(https:\/\/x\/job\/1\)/);
  assert.match(comment.body, /the window opens as a side peek/);
  assert.equal((opened.body.match(/^- \[ \] The job /gm) ?? []).length, 1);
  assert.match(opened.body, /The job `integration \(3\)` passes again/);
  assert.doesNotMatch(opened.body, /side peek/);
  // A fix the run holds, one main does not, or a test the closed incident never named: the job opens its incident.
  for (const compare of [{ ...lacking, [`${fixSha}...${sha}`]: 'ahead' }, { ...lacking, [`${fixSha}...main`]: 'diverged' }]) {
    const kept = fakeGh({ closed: [fixed], events: { 3865: queueClose(fixSha) }, compare });
    file(kept, [later]);
    assert.deepEqual(kept.written.map(item => item.path), ['repos/o/r/issues']);
    assert.equal((kept.written[0].data.body.match(/^- \[ \] The job /gm) ?? []).length, 2);
  }
  const other = fakeGh({ closed: [{ ...fixed, body: before.body.replace('the window opens as a side peek', 'another test') }], events: { 3865: queueClose(fixSha) }, compare: lacking });
  file(other, [later]);
  assert.deepEqual(other.written.map(item => item.path), ['repos/o/r/issues']);
  assert.ok(!other.calls.some(call => call.includes('/events')), 'a closed incident that never held the test is not looked at');
  // The fix moved the test's line: the closed incident still holds it by its name.
  const moved = fakeGh({ closed: [{ ...fixed, body: before.body.replace('frame.spec.ts:7', 'frame.spec.ts:91') }], events: { 3865: queueClose(fixSha) }, compare: lacking });
  assert.ok(before.body.includes('(`tests/frame.spec.ts:7`)'), 'the line is in the closed incident\'s body');
  file(moved, [later]);
  assert.deepEqual(moved.written.map(item => item.path), ['repos/o/r/issues/3865/comments', 'repos/o/r/issues']);
  // A job with a failing test the closed incident never held is not held back by the ones it did.
  const [more] = tickets({ jobs: jobs.slice(0, 1), shards: [shard(1, peek, ['another test', 'unexpected', [result('failed', 'boom')]]), shard(3, ...many)], sha, runUrl });
  const partial = fakeGh({ closed: [fixed], events: { 3865: queueClose(fixSha) }, compare: lacking });
  file(partial, [more]);
  assert.deepEqual(partial.written.map(item => item.path), ['repos/o/r/issues']);
  assert.match(partial.written[0].data.body, /The job `integration \(1\)` passes again/);
  // An open incident that holds the job takes its evidence first; the closed one is not looked at (#3882's review).
  const [opened3873] = tickets({ jobs: jobs.slice(0, 1), shards: [shard(1, peek), shard(3, ...many)], sha: 'old111', runUrl });
  const owner = fakeGh({ open: [{ number: 3873, title: INCIDENT_TITLE, body: opened3873.body, labels: [{ name: 'ready-for-agent' }] }], closed: [fixed], events: { 3865: queueClose(fixSha) }, compare: lacking });
  file(owner, [later]);
  assert.equal(owner.written[0].path, 'repos/o/r/issues/3873/comments');
  assert.ok(!owner.written.some(item => item.path === 'repos/o/r/issues/3865/comments'));
  // A comment there that fails leaves the job in the incident it opens, so the failure is recorded.
  const refused = fakeGh({ closed: [fixed], events: { 3865: queueClose(fixSha) }, compare: lacking, refuse: /issues\/3865\/comments$/ });
  file(refused, [later]);
  assert.equal((refused.written.at(-1).data.body.match(/^- \[ \] The job /gm) ?? []).length, 2);
});

test('a fast job with a red step its tests do not account for is never held back by a closed incident that held its tests (#3882\'s review)', () => {
  const failing = { ...failedComponent };
  const fast = { components: components([path, 'failed', [failing]]), steps: [{ name: 'components', result: 'failure' }, { name: 'lint', result: 'failure' }] };
  const make = (at, f) => tickets({ jobs: [{ name: 'suite / fast', conclusion: 'failure', html_url: 'https://x/job/f', step: 'lint' }], shards: [], fast: f, sha: at, runUrl }).find(item => item.jobs);
  const closedBody = make('old000', fast).body;
  const lacking = { [`${fixSha}...${sha}`]: 'behind', [`${fixSha}...main`]: 'ahead' };
  const github = fakeGh({ closed: [{ ...closedIssue(3865, INCIDENT_TITLE), body: closedBody }], events: { 3865: queueClose(fixSha) }, compare: lacking });
  file(github, [make(sha, fast)]);
  assert.deepEqual(github.written.map(item => item.path), ['repos/o/r/issues'], 'the lint step keeps an incident of its own');
});

// #4902: an install area names no test, but its log names its fault. #4898 and #4610 each opened for a fault main had
// already fixed. A log as GitHub serves it: a time before each line, the assertion Node printed, then the line `fail`
// of scripts/ci-install-lib.sh prints, and the summary its trap prints after it.
const logOf = (sentence, assertion, prefix = '') => [
  'ok  an earlier check', ...(assertion ? ['node:internal/modules/run_main:123', '    ^', '', `AssertionError [ERR_ASSERTION]: ${assertion}`, '', '3 !== 0', '', "  code: 'ERR_ASSERTION',", '}', '', 'Node.js v22.23.5'] : []),
  `${prefix}install check failed: ${sentence}`, '--- web log summary ---', '##[error]Process completed with exit code 1.',
].map(line => `2026-12-24T13:21:07.9677363Z ${line}`).join('\n');
const SYNC = 'an Agent works in its sandbox with the file sync off';
const COPIED = 'the sandbox holds no file the Engine copied in';

test('a job\'s log names its fault: the failed check, with the assertion above it, and no id that a run makes anew (#4902)', () => {
  assert.equal(logFault(logOf(SYNC, COPIED)), `${SYNC}: ${COPIED}`);
  assert.equal(logFault(logOf(SYNC)), SYNC, 'no assertion above it');
  assert.equal(logFault(logOf('the page answers', undefined, 'one-line ')), 'the page answers', 'an area with a prefix of its own');
  // #4581 and #4610: one fault, on a profile each run names anew.
  const routine = profile => logFault(logOf('runs answer', `the Routine's prompt on co-${profile} holds company-knowledge once`));
  assert.equal(routine('744e7cac47654c2bbf8324eab4804e26'), routine('d54ff60438d2471d93e24b44f279a6f7'));
  assert.equal(routine('744e7cac47654c2bbf8324eab4804e26'), "runs answer: the Routine's prompt on co-… holds company-knowledge once");
  assert.equal(logFault(logOf('the run 87efeb69-a832-4461-b31b-e73a31a9bd97 ends')), 'the run … ends');
  // #4927 and #4943: one fault, whose assertion prints when the box settled, in seconds with their fraction.
  const settled = (deadline, at) => logFault(logOf('apps come back', `the same Turn has the App: {"deadline_at":${deadline},"settled_at":${at},"settled_by":"deadline"}`));
  assert.equal(settled('1798126264.5865774', '1798126264.586672'), settled('1798126360.7429504', '1798126360.7430584'));
  assert.equal(settled('1798126264.5865774', '1798126264.586672'), 'apps come back: the same Turn has the App: {"deadline_at":…,"settled_at":…,"settled_by":"deadline"}');
  assert.equal(logFault(logOf('port 9119 is defaced on 2 of 3')), 'port 9119 is defaced on 2 of 3', 'a number and a word are the fault\'s own');
  // The pages switch counts what it missed and ends on the count: each missed line is the fault. An assertion with no
  // message of its own is told by the values it prints.
  const missing = (...missed) => logFault([...missed.map(line => `2026-12-24T13:21:07.9677363Z MISSED: ${line}`), logOf(`${missed.length} judged and found wrong, each named above as MISSED`, undefined, '')].join('\n').replace('install check', 'pages switch check'));
  assert.equal(missing('the page answers', 'the old worker stops'), '2 judged and found wrong, each named above as MISSED: the page answers: the old worker stops');
  assert.notEqual(missing('the page answers'), missing('the old worker stops'));
  assert.equal(logFault(logOf('the page answers', 'Expected values to be strictly equal:')), 'the page answers: Expected values to be strictly equal: 3 !== 0');
  // An assertion of an earlier failure, or a line that only quotes the words, is not this fault.
  assert.equal(logFault(`${logOf('one', 'its own')}\n${logOf('two')}`), 'two');
  for (const none of ['', undefined, "2026-12-24T13:21:07.9677363Z   fail_prefix='install check failed: '", '2026-12-24T13:21:07.9677363Z npm ERR! 503']) assert.equal(logFault(none), undefined);
});

// #5449: GitHub shut the runner of install-company-agents down, and the ticket said "no failed step recorded" and no more.
test('a job whose runner was shut down names that as its fault, unless a check had failed before it (#5449)', () => {
  const stopped = readFileSync('tests/ci-logs/integration-133545390129.log', 'utf8');
  assert.equal(logFault(stopped), RUNNER_SHUTDOWN);
  assert.equal(logFault(`${logOf(SYNC, COPIED)}\n${stopped}`), `${SYNC}: ${COPIED}`, 'the check that failed is the fault');
  assert.equal(logFault(readFileSync('tests/ci-logs/constructed-quoted-shutdown.log', 'utf8')), undefined, 'a test that prints such a line');
  assert.equal(logFault('2026-12-24T13:21:07.9677363Z   ##[error]The runner has received a shutdown signal.'), undefined, 'an indented line is a quote');
});

test('the run\'s jobs are read with the step each failed at, or the one its runner was stopped in (#5449)', () => {
  const run = load(readFileSync('.github/workflows/full-suite.yml', 'utf8')).jobs.tickets.steps.map(step => step.run ?? '').join('\n');
  const query = /\/jobs\?per_page=100" --jq '([^']+)'/.exec(run)[1];
  const stepOf = (...steps) => JSON.parse(execFileSync('jq', ['-c', query], { encoding: 'utf8', input: JSON.stringify({ jobs: [{ id: 1, name: 'a', conclusion: 'failure', html_url: 'u', steps: steps.map(([name, conclusion, status = 'completed']) => ({ name, conclusion, status })) }] }) })).step;
  assert.equal(stepOf(['Set up job', 'success'], ['the install proof', 'cancelled'], ['Post Run', 'skipped']), 'the install proof');
  assert.equal(stepOf(['an earlier one', 'cancelled'], ['the install proof', 'failure']), 'the install proof', 'a failed step comes first');
  assert.equal(stepOf(['Set up job', 'success']), null);
  // #5650: a runner GitHub lost leaves its step running for good, and the ones after it pending.
  assert.equal(stepOf(['load the image', 'success'], ['integration', null, 'in_progress'], ['upload', null, 'pending']), 'integration');
  assert.equal(stepOf(['integration', null, 'in_progress'], ['upload', 'cancelled']), 'upload', 'a step that ended comes first');
});

test('the line the install areas\' `fail` prints is the line the fault is read from, whatever the area\'s prefix (#4902)', () => {
  const scripts = ['scripts/ci-install-lib.sh', 'scripts/ci-install-check.sh'].map(name => readFileSync(name, 'utf8')).join('\n');
  const prefixes = [...new Set([...scripts.matchAll(/^\s*fail_prefix='([^']+)'/gm)].map(match => match[1]))];
  assert.ok(prefixes.length > 1);
  const printed = spawnSync('bash', ['-c', 'source scripts/ci-install-lib.sh; for fail_prefix; do (fail "the page answers"); done', 'bash', ...prefixes], { encoding: 'utf8' }).stderr.trim().split('\n');
  assert.equal(printed.length, prefixes.length);
  for (const line of printed) assert.equal(logFault(`2026-12-24T13:21:07.9677363Z ${line}`), 'the page answers', line);
});

const installJob = (id = 7, name = 'install-agents-sandbox') => ({ id, name: `suite / ${name}`, conclusion: 'failure', html_url: `https://x/job/${id}`, step: 'the install proof' });
const incidentWith = (at, fault, jobs = [installJob()]) => tickets({ jobs, shards: [], sha: at, runUrl, faultIn: () => fault })[0];
const FAULT = `${SYNC}: ${COPIED}`;
const heldFault = { closed: [{ ...closedIssue(4866, INCIDENT_TITLE), body: incidentWith('old000', FAULT).body }], events: { 4866: queueClose(fixSha) }, compare: { [`${fixSha}...${sha}`]: 'behind', [`${fixSha}...main`]: 'ahead' } };

test('an incident\'s job that names no test, whose fault a closed incident held with a fix its run lacks, comments there and opens nothing (#4902)', () => {
  assert.ok(heldFault.closed[0].body.includes(`and named no failing test.\n  - \`install-agents-sandbox\` names its fault in its log: \`${FAULT}\``), 'under the job\'s line');
  const github = fakeGh(heldFault);
  assert.equal(file(github, [incidentWith(sha, FAULT)]).failed, false);
  assert.deepEqual(paths(github), ['repos/o/r/issues/4866/comments']);
  const { body } = github.written[0].data;
  assert.match(body, new RegExp(`^Failed at abc123 \\(\\[run\\]\\([^)]+\\)\\), a commit older than ${fixSha}, the fix that closed this incident: `));
  assert.ok(body.includes('https://x/job/7') && body.includes(FAULT), 'the job and its fault');
});

test('another fault, another job, a fix the run holds, one main lacks, a log that names none and a comment that fails each open the incident (#4902)', () => {
  const opens = (why, item, extra = {}) => { const github = fakeGh({ ...heldFault, ...extra }); assert.equal(file(github, [item]).failed, false); assert.deepEqual(paths(github), ['repos/o/r/issues'], why); return github; };
  opens('another assertion of the same check', incidentWith(sha, `${SYNC}: another`));
  opens('the same words, and more', incidentWith(sha, `${FAULT} again`));
  opens('only the check, with no assertion', incidentWith(sha, SYNC));
  opens('the same fault of another job', incidentWith(sha, FAULT, [installJob(8, 'install-agents')]));
  opens('a run that holds the fix', incidentWith(sha, FAULT), { compare: { ...heldFault.compare, [`${fixSha}...${sha}`]: 'ahead' } });
  opens('a fix main does not hold', incidentWith(sha, FAULT), { compare: { ...heldFault.compare, [`${fixSha}...main`]: 'diverged' } });
  opens('a comment that fails', incidentWith(sha, FAULT), { refuse: /issues\/4866\/comments$/ });
  const unnamed = opens('a log that names no fault', incidentWith(sha, undefined));
  assert.ok(!unnamed.calls.some(call => call.includes('/events')), 'the closed incident is not even looked at');
  assert.doesNotMatch(unnamed.written[0].data.body, /names its fault/);
});

for (const gone of [RUNNER_SHUTDOWN, RUNNER_LOST]) {
  test(`a runner gone always opens the incident, which names it: no fix of a closed one can have ended it (${gone}) (#5449, #5650)`, () => {
    const held = { ...heldFault, closed: [{ ...closedIssue(4866, INCIDENT_TITLE), body: incidentWith('old000', gone).body }] };
    const github = fakeGh(held);
    assert.equal(file(github, [incidentWith(sha, gone)]).failed, false);
    assert.deepEqual(paths(github), ['repos/o/r/issues']);
    // A lost runner leaves no log for the ticket to send its reader to.
    assert.ok(github.written[0].data.body.includes(`names its fault${gone === RUNNER_LOST ? '' : ' in its log'}: \`${gone}\``));
  });
}

test('a job added to an open incident brings its fault into the body, so that incident holds it once closed (#4902)', () => {
  const open = { number: 50, title: INCIDENT_TITLE, state: 'open', body: incidentWith('old000', undefined, [installJob(8, 'install-proxy')]).body, labels: [{ name: 'needs-info' }] };
  const adding = fakeGh({ open: [open] });
  file(adding, [incidentWith('old111', FAULT)]);
  const patched = adding.written.find(item => item.method === 'PATCH').data.body;
  const github = fakeGh({ ...heldFault, closed: [{ ...closedIssue(50, INCIDENT_TITLE), body: patched }], events: { 50: queueClose(fixSha) } });
  file(github, [incidentWith(sha, FAULT)]);
  assert.deepEqual(paths(github), ['repos/o/r/issues/50/comments']);
});

// #4952: #4947's body named no fault, a later run's comment on it did, and a run older than its fix opened #4952.
const BOT = 'github-actions[bot]';
const bodyWithout = incidentWith('old000', undefined).body;
const laterRun = (fault = FAULT, login = BOT, jobs) => {
  const github = fakeGh({ open: [{ number: 4947, title: INCIDENT_TITLE, state: 'open', body: bodyWithout, labels: [] }] });
  file(github, [incidentWith('old111', fault, jobs)]);
  const body = github.written.filter(item => item.path === 'repos/o/r/issues/4947/comments').map(item => item.data.body).join('\n');
  assert.ok(body.includes(`names its fault in its log: \`${fault}\``));
  return { user: { login }, author_association: login === BOT ? 'NONE' : 'MEMBER', body };
};
const heldInComment = { ...heldFault, closed: [{ ...closedIssue(4947, INCIDENT_TITLE), body: bodyWithout }], events: { 4947: queueClose(fixSha) }, comments: { 4947: [laterRun()] } };
const commentReads = github => github.calls.filter(call => /\/comments\?/.test(call)).map(call => Number(call.match(/issues\/(\d+)/)[1]));

test('a fault a closed incident names only in a later run\'s comment holds its job back as its body does (#4953)', () => {
  assert.ok(!bodyWithout.includes('names its fault'), 'the body names no fault');
  const github = fakeGh(heldInComment);
  assert.equal(file(github, [incidentWith(sha, FAULT)]).failed, false);
  assert.deepEqual(paths(github), ['repos/o/r/issues/4947/comments']);
  assert.ok(github.written[0].data.body.includes(FAULT));
});

test('failing tests a closed incident holds between its body and its comments hold their job back (#4953)', () => {
  const many = Array.from({ length: TEST_TICKET_LIMIT }, (_, index) => [`a walk ${index}`, 'unexpected', [result('failed', `not visible ${index}`)]]);
  const failing = name => [name, 'unexpected', [result('failed', 'boom')]];
  const jobs = [{ name: 'suite / integration (1)', conclusion: 'failure', html_url: 'https://x/job/1', step: 'integration' }];
  const run = (at, ...specs) => tickets({ jobs, shards: [shard(1, ...specs), shard(3, ...many)], sha: at, runUrl })[0];
  const body = run('old000', failing('the window opens')).body;
  const first = fakeGh({ open: [{ number: 4947, title: INCIDENT_TITLE, state: 'open', body, labels: [] }] });
  file(first, [run('old111', failing('the window closes'))]);
  const comments = { 4947: first.written.map(item => ({ user: { login: BOT }, body: item.data.body })) };
  const github = fakeGh({ ...heldInComment, closed: [{ ...closedIssue(4947, INCIDENT_TITLE), body }], comments });
  file(github, [run(sha, failing('the window opens'), failing('the window closes'))]);
  assert.deepEqual(paths(github), ['repos/o/r/issues/4947/comments']);
});

test('the fault in anyone else\'s comment, comments or a commit time that cannot be read, and a fix the run holds each open the incident (#4953)', () => {
  const opens = (why, extra) => {
    const github = fakeGh({ ...heldInComment, ...extra });
    const out = file(github, [incidentWith(sha, FAULT)]);
    assert.equal(out.failed, false);
    assert.deepEqual(paths(github), ['repos/o/r/issues'], why);
    return out.logged;
  };
  opens('a person\'s comment, a member\'s included', { comments: { 4947: [laterRun(FAULT, 'someone')] } });
  opens('another fault', { comments: { 4947: [laterRun(`${SYNC}: another`)] } });
  assert.ok(opens('comments that cannot be read', { comments: {} }).some(line => /^::warning::could not read the comments of #4947 /.test(line)));
  assert.ok(opens('a commit whose time cannot be read', { committed: null }).some(line => /^::warning::could not read when abc123 was committed /.test(line)));
  opens('a run that holds the fix', { compare: { ...heldFault.compare, [`${fixSha}...${sha}`]: 'ahead' } });
});

test('comments are read newest incident first, once each, and only of those closed after the run\'s commit whose body does not hold the fault (#4953)', () => {
  const closedAt = (number, time, body = bodyWithout) => ({ ...closedIssue(number, INCIDENT_TITLE), closed_at: `2026-12-12T${time}:00Z`, body });
  const jobs = [installJob(7), installJob(8, 'install-proxy')];
  const other = { user: { login: BOT }, body: 'Failed again' };
  // Listed oldest first: 41 closed before the commit, 42 behind the holder, 44 the newest.
  const closed = [closedAt(41, '09:00'), closedAt(42, '10:10'), closedAt(43, '10:20'), closedAt(44, '10:30')];
  const comments = { 41: [laterRun()], 42: [other], 43: [laterRun(FAULT, BOT, jobs)], 44: [other] };
  const events = Object.fromEntries(closed.map(issue => [issue.number, queueClose(fixSha)]));
  const github = fakeGh({ ...heldFault, closed, comments, events });
  file(github, [incidentWith(sha, FAULT, jobs)]);
  assert.deepEqual(paths(github), ['repos/o/r/issues/43/comments', 'repos/o/r/issues/43/comments']);
  assert.deepEqual(commentReads(github), [44, 43]);
  assert.equal(github.calls.filter(call => call.includes('/git/commits/')).length, 1);
  // One closed before the run's commit has its fix in the run: its comments are not asked for.
  const before = fakeGh({ ...heldFault, closed: closed.slice(0, 1), comments, events });
  file(before, [incidentWith(sha, FAULT)]);
  assert.deepEqual(paths(before), ['repos/o/r/issues']);
  assert.deepEqual(commentReads(before), []);
  // The newest incident's body holds the fault: nobody's comments are read.
  const inBody = fakeGh({ ...heldFault, closed: [...closed, closedAt(45, '10:40', heldFault.closed[0].body)], comments, events: { 45: queueClose(fixSha) } });
  file(inBody, [incidentWith(sha, FAULT)]);
  assert.deepEqual(paths(inBody), ['repos/o/r/issues/45/comments']);
  assert.deepEqual(commentReads(inBody), []);
});

test('only the log of a job that names no test is read, and one that cannot be read names no fault (#4902)', () => {
  const calls = [];
  const logged = [];
  const faultIn = logFaults({ repository: 'o/r', log: line => logged.push(line), gh: args => {
    calls.push(args.join(' '));
    if (args[1].endsWith('/annotations')) return '[]';
    if (args[1].includes('/8/')) throw Object.assign(new Error('failed'), { stderr: 'HTTP 404: BlobNotFound' });
    return logOf(SYNC, COPIED);
  } });
  const jobs = [installJob(7), installJob(8, 'install-proxy'), { ...installJob(9, 'install-api'), conclusion: 'success' }, { id: 10, name: 'suite / integration (3)', conclusion: 'failure' }];
  const items = tickets({ jobs, shards: [shard(3, ['the sidebar opens', 'unexpected', [result('failed', 'boom')]])], sha, runUrl, faultIn });
  assert.deepEqual(calls, ['api repos/o/r/actions/jobs/7/logs', 'api repos/o/r/actions/jobs/8/logs', 'api repos/o/r/check-runs/8/annotations']);
  assert.deepEqual(items.at(-1).jobs.map(job => job.fault), [FAULT, undefined]);
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^::warning::could not read the log of install-proxy \(HTTP 404: BlobNotFound\)/);
  assert.equal(faultIn({ name: 'install-x' }), undefined, 'a job with no id has no log to ask for');
  assert.equal(calls.length, 3);
  // The workflow hands the script each job's id.
  assert.match(readFileSync('.github/workflows/full-suite.yml', 'utf8'), /--jq '\.jobs\[\] \| \{id, name, conclusion,/);
});

test('a log gh holds back for its terminal colours is asked for again with them, and still names its fault (#4943)', () => {
  const calls = [];
  const logged = [];
  const faultIn = logFaults({ repository: 'o/r', log: line => logged.push(line), gh: args => {
    calls.push(args.join(' '));
    if (!args.includes('--allow-escape-sequences')) throw Object.assign(new Error('failed'), { stderr: 'the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway' });
    return `\u001b[36;1mnode check.mjs\u001b[0m\n${logOf(SYNC, COPIED)}`;
  } });
  assert.equal(faultIn(installJob(7)), FAULT);
  // Asked plainly first: an older gh does not know the flag and would refuse every log.
  assert.deepEqual(calls, ['api repos/o/r/actions/jobs/7/logs', 'api repos/o/r/actions/jobs/7/logs --allow-escape-sequences']);
  assert.deepEqual(logged, []);
});

// #5650: GitHub lost the runner of integration (6). Such a job leaves no log at all, and only its check run's annotation,
// copied here from that job, says what happened; the ticket said "no failed step recorded" and no more.
const LOST_ANNOTATION = 'The hosted runner lost communication with the server. Anything in your workflow that terminates the runner process, starves it for CPU/Memory, or blocks its network access can cause this error.';
test('a job whose runner GitHub lost names that from its annotation, as it leaves no log (#5650)', () => {
  const logged = [];
  const reading = annotations => logFaults({ repository: 'o/r', log: line => logged.push(line), gh: args => {
    if (args[1] === 'repos/o/r/actions/jobs/7/logs') throw Object.assign(new Error('failed'), { stderr: 'HTTP 404: BlobNotFound' });
    assert.equal(args[1], 'repos/o/r/check-runs/7/annotations');
    return annotations();
  } });
  assert.equal(reading(() => JSON.stringify([{ message: 'Node.js 20 is deprecated.' }, { message: LOST_ANNOTATION }]))(installJob(7)), RUNNER_LOST);
  assert.deepEqual(logged, [], 'the fault is named, so nothing is missing');
  assert.equal(reading(() => JSON.stringify([{ message: `a test printed: ${LOST_ANNOTATION}` }]))(installJob(7)), undefined, 'a quoted line');
  assert.equal(logged.length, 1);
  assert.equal(reading(() => { throw new Error('HTTP 403'); })(installJob(7)), undefined);
  assert.equal(logged.length, 3, 'neither the log nor the annotations could be read');
  // The ticket job may read a check run's annotations only with this.
  assert.equal(load(readFileSync('.github/workflows/full-suite.yml', 'utf8')).jobs.tickets.permissions.checks, 'read');
});
