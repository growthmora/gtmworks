import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { closedIssues, issuesToRead, repeatCounts, REPEATS, testOf, testsToRepeat } from '../scripts/flaky-repeat.mjs';

// A pull request that closes a `flaky` issue repeats that issue's tests 50 times with no retry before it can merge (#2545).
// This is the pure part: a pull request body and the issues it closes become the tests to repeat, each as the file and the
// exact-title `--grep` Playwright is given.
const flaky = (number, title, body = '', labels = ['flaky', 'needs-info']) => ({ number, title, body, labels });
const title = 'Flaky browser test: board.spec.ts › archive › a card is archived';

test('every closing keyword GitHub reads closes the issue after it, in any case, with a colon or a link', () => {
  for (const keyword of ['Close', 'closes', 'CLOSED', 'fix', 'Fixes', 'fixed', 'resolve', 'Resolves', 'resolved']) {
    assert.deepEqual(closedIssues(`${keyword} #12`), [12], keyword);
  }
  assert.deepEqual(closedIssues('Closes: #7'), [7]);
  assert.deepEqual(closedIssues('Fixes example/app#800', { repo: 'example/app' }), [800]);
  assert.deepEqual(closedIssues('Fixes https://github.com/example/app/issues/900', { repo: 'example/app' }), [900]);
  assert.deepEqual(closedIssues('Closes #3\nResolves #1, fixes #2 and closes #3'), [1, 2, 3]);
});

test('what GitHub does not read as a close closes nothing: a bare number, a second number, another repository, code and comments', () => {
  assert.deepEqual(closedIssues('See #5, related to #6. Prefix #7, disclose #8, closer #9, fixing #10'), []);
  assert.deepEqual(closedIssues('Closes #1, #2 and #3'), [1], 'one keyword closes the one reference after it');
  assert.deepEqual(closedIssues('Closes other/repo#400', { repo: 'example/app' }), []);
  assert.deepEqual(closedIssues('Closes https://github.com/other/repo/issues/400', { repo: 'example/app' }), []);
  assert.deepEqual(closedIssues('Use `Closes #1` in a body.\n\n```\nFixes #2\n```\n\n<!-- Resolves #3 -->\nCloses #4'), [4]);
  assert.deepEqual(closedIssues(''), []);
  assert.deepEqual(closedIssues(undefined), []);
  assert.deepEqual(closedIssues(null), []);
});

test('a test title becomes its file and an exact-title grep that ends where the title does', () => {
  assert.deepEqual(testOf(title), {
    title: 'board.spec.ts › archive › a card is archived',
    file: 'board.spec.ts',
    fileFilter: '(?:^|/)board\\.spec\\.ts$',
    grep: '(?:^|\\s)archive a card is archived$',
    cut: false,
  });
  // A test at the top of its file has no describe, and the title may hold the "(#n)" an "## Also records" line ends with.
  assert.equal(testOf('Flaky browser test: home.spec.ts › home opens (#1374)', { merged: true }).grep, '(?:^|\\s)(?:home opens \\(#1374\\)|home opens)$');
  assert.equal(testOf('home.spec.ts › home opens').grep, '(?:^|\\s)home opens$', 'the prefix is optional on a line of the list');
});

test('regex characters in a title are escaped, so the grep matches the title and nothing else', () => {
  const { grep, fileFilter } = testOf('Flaky browser test: a-b.spec.ts › a (b) [c] › costs $5 + 2 * 3? yes | no ^ {x} \\ ok');
  assert.equal(fileFilter, '(?:^|/)a-b\\.spec\\.ts$');
  const text = 'a (b) [c] costs $5 + 2 * 3? yes | no ^ {x} \\ ok';
  assert.ok(new RegExp(grep, 'i').test(`functional a-b.spec.ts ${text}`));
  assert.equal(new RegExp(grep, 'i').test(`functional a-b.spec.ts ${text.replace('$5', '$6')}`), false);
  assert.equal(new RegExp(grep, 'i').test(`functional a-b.spec.ts ${text} later`), false, 'a longer title is another test');
  assert.equal(new RegExp(grep, 'i').test(`functional a-b.spec.ts x ${text}`), true, 'a describe above it is part of the path Playwright greps');
  assert.equal(new RegExp(grep, 'i').test(`functional a-b.spec.ts not${text}`), false, 'a title that only ends the same is another test');
});

test('a title GitHub cut at 256 characters ends in an ellipsis and matches by its leading part', () => {
  const name = `one of ${'long '.repeat(60)}name`;
  const full = `Flaky browser test: long.spec.ts › group › ${name}`;
  const cut = `${full.slice(0, 255)}…`;
  assert.equal(cut.length, 256);
  const found = testOf(cut);
  assert.equal(found.cut, true);
  assert.ok(!found.grep.endsWith('$'), 'a cut title has no end to anchor');
  assert.ok(new RegExp(found.grep, 'i').test(`functional long.spec.ts group ${name}`), 'the whole test is found by its leading part');
  assert.equal(new RegExp(found.grep, 'i').test('functional long.spec.ts group something else'), false);
  assert.equal(testOf(full).cut, false);
});

test('a title that names no spec file and no test is no test to repeat', () => {
  assert.equal(testOf('Diagnosis: the board flickers'), null);
  assert.equal(testOf('Flaky browser test: board.spec.ts'), null, 'a file alone names no test');
  assert.equal(testOf('Flaky browser test: the board flickers › sometimes'), null);
  assert.equal(testOf(''), null);
});

test('a pull request that closes an issue labelled flaky repeats the test its title names', () => {
  const { tests, unread } = testsToRepeat('Closes #5', [flaky(5, title)]);
  assert.deepEqual(unread, []);
  assert.deepEqual(tests, [{ issue: 5, ...testOf(title) }]);
  assert.equal(REPEATS, 50);
});

test("an issue the pull request closes without the flaky label has nothing to repeat, and neither has one it does not close", () => {
  assert.deepEqual(testsToRepeat('Closes #5', [flaky(5, title, '', ['bug', 'ready-for-agent'])]), { tests: [], unread: [] });
  assert.deepEqual(testsToRepeat('Closes #5', [flaky(6, title)]), { tests: [], unread: [] });
  assert.deepEqual(testsToRepeat('Closes #5', []), { tests: [], unread: [] });
  assert.deepEqual(testsToRepeat('No issue is closed here', [flaky(5, title)]), { tests: [], unread: [] });
  // The checks API gives labels as objects, `gh api --jq` as names.
  assert.equal(testsToRepeat('Closes #5', [flaky(5, title, '', [{ name: 'flaky' }])]).tests.length, 1);
});

test('every line of the issue\'s "## Also records" list is repeated too, once, with its "(#n)" taken off', () => {
  const body = [
    'board.spec.ts:12 failed and then passed on CI\'s one retry.',
    '',
    '## Also records',
    '- Flaky browser test: board.spec.ts › archive › a card is archived in Arabic (#1374)',
    '- Flaky browser test: other.spec.ts › a Member sets a Brand-new thing',
    '- Flaky browser test: board.spec.ts › archive › a card is archived (#1)',
    '',
    '## Notes',
    '- Flaky browser test: not.spec.ts › not › listed',
  ].join('\r\n');
  const { tests } = testsToRepeat('Fixes #5', [flaky(5, title, body)]);
  assert.deepEqual(tests.map(item => item.title), [
    'board.spec.ts › archive › a card is archived',
    'board.spec.ts › archive › a card is archived in Arabic',
    'other.spec.ts › a Member sets a Brand-new thing',
  ]);
  assert.deepEqual([...new Set(tests.map(item => item.issue))], [5]);
});

test('two closed issues that name one test repeat it once, and a title that is no test is reported, not repeated', () => {
  const { tests, unread } = testsToRepeat('Closes #5\nCloses #6\nCloses #7', [flaky(5, title), flaky(6, title), flaky(7, 'Diagnosis: the board flickers')]);
  assert.equal(tests.length, 1);
  assert.deepEqual(tests[0].issue, 5);
  assert.deepEqual(unread, [{ issue: 7, title: 'Diagnosis: the board flickers' }]);
});

test("a pull request that closes a pull request's number, not an issue, repeats nothing", () => {
  assert.deepEqual(testsToRepeat('Closes #5', [{ ...flaky(5, title), pull_request: { url: 'x' } }]), { tests: [], unread: [] });
});

// The body edited after a run (#2545): an edit repeats what the body closes, as a push does. A later edit cancels an earlier
// edit's run, so a rule that read only a gained closing line would let one pass whose run was cancelled.
test('every event of a pull request repeats what its body closes, an edit too, and nothing else reads an issue', () => {
  const body = 'Closes #5';
  assert.deepEqual(issuesToRead({ event: 'pull_request', body }), [5]);
  assert.deepEqual(issuesToRead({ event: 'pull_request', body: 'A summary' }), []);
  // Nothing but a pull request has a body: the queue, main and a manual run repeat nothing here.
  for (const event of ['push', 'merge_group', 'workflow_dispatch']) assert.deepEqual(issuesToRead({ event, body }), [], event);
});

test('a test whose own title ends in "(#n)" is repeated as written, and a list line is matched with and without its merge marker', () => {
  const real = testOf('Flaky browser test: a.spec.ts › holds, with why (#1398)');
  assert.equal(real.title, 'a.spec.ts › holds, with why (#1398)');
  assert.ok(new RegExp(real.grep, 'i').test('functional a.spec.ts holds, with why (#1398)'));
  assert.equal(new RegExp(real.grep, 'i').test('functional a.spec.ts holds, with why'), false);
  const listed = testOf('Flaky browser test: a.spec.ts › holds, with why (#1398) (#77)', { merged: true });
  assert.equal(listed.title, 'a.spec.ts › holds, with why (#1398)');
  assert.ok(new RegExp(listed.grep, 'i').test('functional a.spec.ts holds, with why (#1398)'));
  assert.ok(new RegExp(listed.grep, 'i').test('functional a.spec.ts holds, with why (#1398) (#77)'));
  assert.equal(new RegExp(listed.grep, 'i').test('functional a.spec.ts holds, with why (#1398) (#78)'), false);
  const plain = testOf('Flaky browser test: a.spec.ts › holds (#77)', { merged: true });
  assert.equal(plain.title, 'a.spec.ts › holds');
  assert.ok(new RegExp(plain.grep, 'i').test('functional a.spec.ts holds'));
});

test('Playwright\'s report becomes how many repeats ran and how many failed', () => {
  const run = status => ({ status, results: [{ status: status === 'expected' ? 'passed' : 'failed' }] });
  const report = { suites: [{ title: 'a.spec.ts', specs: [], suites: [{ title: 'archive', specs: [{ title: 'a card is archived', tests: [run('expected'), run('unexpected'), run('expected')] }], suites: [] }] }] };
  assert.deepEqual(repeatCounts(report), { ran: 3, failed: 1 });
  // A test Playwright skipped ran no repeat; one that passed on a retry is flaky and counts as failed (the stage allows no retry).
  const mixed = { suites: [{ specs: [{ tests: [{ status: 'skipped', results: [] }, run('flaky'), run('expected')] }], suites: [] }] };
  assert.deepEqual(repeatCounts(mixed), { ran: 2, failed: 1 });
  assert.deepEqual(repeatCounts({}), { ran: 0, failed: 0 });
  assert.deepEqual(repeatCounts(null), { ran: 0, failed: 0 });
});

// The command lines, with a stand-in `gh` and `npx` first on the PATH: the plan reads each closed issue once and writes
// its two answers; the run repeats each test 50 times with no retry and says how many repeats ran and failed.
const stubbed = (name, script) => {
  const dir = mkdtempSync(join(tmpdir(), 'flaky-repeat-test-'));
  writeFileSync(join(dir, name), `#!/usr/bin/env node\n${script}`, { mode: 0o755 });
  return dir;
};
const script = resolve('scripts/flaky-repeat.mjs');
const issues = {
  5: { number: 5, title, body: '## Also records\n- Flaky browser test: board.spec.ts › archive › a card is archived in Arabic (#1374)', labels: ['flaky'], pull_request: null },
  6: { number: 6, title: 'Some bug', body: '', labels: ['bug'], pull_request: null },
};

test('plan reads each closed issue once and answers flaky-repeat and the tests, or false for a pull request that closes none', () => {
  const dir = stubbed('gh', `
    const fs = require('node:fs');
    fs.appendFileSync(process.env.READS, process.argv.slice(2)[1] + '\\n');
    const issue = ${JSON.stringify(issues)}[process.argv[3].split('/').pop()];
    if (!issue) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
    console.log(JSON.stringify(issue));`);
  const out = join(dir, 'output');
  const reads = join(dir, 'reads');
  const plan = (env) => {
    writeFileSync(out, '');
    writeFileSync(reads, '');
    const result = spawnSync(process.execPath, [script, 'plan'], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: out, READS: reads, REPO: 'example/app', EVENT_NAME: 'pull_request', EVENT_ACTION: 'opened', ...env } });
    return { status: result.status, log: result.stdout + result.stderr, output: readFileSync(out, 'utf8'), reads: readFileSync(reads, 'utf8').split('\n').filter(Boolean) };
  };
  const closing = plan({ PR_BODY: 'Closes #5, closes #6 and closes #404' });
  assert.equal(closing.status, 0, closing.log);
  assert.deepEqual(closing.reads, [5, 6, 404].map(number => `repos/example/app/issues/${number}`), 'one read per closed issue');
  const [flag, tests] = closing.output.trim().split('\n');
  assert.equal(flag, 'flaky-repeat=true');
  assert.deepEqual(JSON.parse(tests.replace('flaky-tests=', '')).map(item => item.title), ['board.spec.ts › archive › a card is archived', 'board.spec.ts › archive › a card is archived in Arabic']);
  assert.match(closing.log, /#5 is labelled flaky: 2 test\(s\) to repeat 50 times/);
  const none = plan({ PR_BODY: 'Closes #6' });
  assert.equal(none.output, 'flaky-repeat=false\nflaky-tests=[]\n');
  assert.deepEqual(none.reads, [`repos/example/app/issues/${6}`]);
  // A pull request with no closing line, the queue and main read nothing at all.
  assert.deepEqual(plan({ PR_BODY: 'A summary' }).reads, []);
  const queue = plan({ EVENT_NAME: 'merge_group', EVENT_ACTION: '', PR_BODY: '' });
  assert.deepEqual([queue.output, queue.reads], ['flaky-repeat=false\nflaky-tests=[]\n', []]);
  // An edit repeats what the body closes, as every other event of the pull request does.
  assert.equal(plan({ EVENT_ACTION: 'edited', PR_BODY: 'Closes #5\nSummary' }).output.startsWith('flaky-repeat=true'), true);
});

test('plan fails when an issue cannot be read, so a flaky issue is never passed over unread', () => {
  const dir = stubbed('gh', "console.error('gh: HTTP 502'); process.exit(1);");
  const result = spawnSync(process.execPath, [script, 'plan'], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, REPO: 'example/app', EVENT_NAME: 'pull_request', EVENT_ACTION: 'opened', PR_BODY: 'Closes #5' } });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /reading #5 failed/);
});

test('run repeats each test 50 times with no retry, says how many repeats ran and failed, and exits 1 when one failed', () => {
  // A stand-in Playwright: --list answers the test count its grep names, a run writes the report it was asked for.
  const dir = stubbed('npx', `
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    fs.appendFileSync(process.env.CALLS, args.join(' ') + '\\n');
    const grep = args[args.indexOf('--grep') + 1];
    const count = grep.includes('gone') ? 0 : 1;
    const test = status => ({ status, results: [{ status: status === 'expected' ? 'passed' : 'failed' }] });
    if (args.includes('--list')) { console.log(JSON.stringify({ suites: [{ specs: [], suites: [{ specs: Array.from({ length: count }, () => ({ tests: [{ status: 'skipped', results: [] }] })) }] }] })); process.exit(0); }
    const failing = grep.includes('breaks');
    const repeats = Number(args.find(arg => arg.startsWith('--repeat-each=')).split('=')[1]);
    const tests = Array.from({ length: repeats }, (_, index) => test(failing && index === 3 ? 'unexpected' : 'expected'));
    fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify({ suites: [{ specs: [{ tests }] }] }));
    process.exit(failing ? 1 : 0);`);
  const calls = join(dir, 'calls');
  const file = join(dir, 'tests.json');
  const repeat = items => {
    writeFileSync(calls, '');
    writeFileSync(file, JSON.stringify(items.map((item, index) => ({ issue: index + 1, ...testOf(item) }))));
    const result = spawnSync(process.execPath, [script, 'run', file], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, CALLS: calls } });
    return { status: result.status, log: result.stdout + result.stderr, calls: readFileSync(calls, 'utf8').split('\n').filter(Boolean) };
  };
  const clean = repeat(['a.spec.ts › holds']);
  assert.equal(clean.status, 0, clean.log);
  assert.match(clean.log, /50 of 50 repeats ran, 0 failed/);
  assert.ok(clean.calls.some(call => call.includes('--repeat-each=50') && call.includes('--retries=0')), clean.calls.join('\n'));
  assert.ok(clean.calls.some(call => call.includes('--list') && call.includes('--pass-with-no-tests')), 'a title no test has lists nothing without failing the listing');
  assert.ok(clean.calls.every(call => !/--retries=[1-9]/.test(call)), 'no retry');
  assert.match(clean.log, /\| #1 \| a\.spec\.ts › holds \| passed \| 50 \| 0 \|/);
  const broken = repeat(['a.spec.ts › holds', 'b.spec.ts › breaks']);
  assert.equal(broken.status, 1);
  assert.match(broken.log, /50 of 50 repeats ran, 1 failed/);
  assert.match(broken.log, /\| #2 \| b\.spec\.ts › breaks \| failed \| 50 \| 1 \|/);
  // A test that no longer exists has nothing to repeat: it is named in a warning and fails nothing.
  const gone = repeat(['a.spec.ts › gone']);
  assert.equal(gone.status, 0, gone.log);
  assert.match(gone.log, /::warning::#1: no test is titled "a\.spec\.ts › gone" any more/);
  assert.ok(gone.calls.every(call => call.includes('--list')), 'it is never run');
});

test('a cut title that moved to a list with its merge marker is still matched by its leading part', () => {
  const name = `one of ${'long '.repeat(60)}name`;
  const cutTitle = `long.spec.ts › group › ${name}`.slice(0, 255);
  const line = `Flaky browser test: ${cutTitle}… (#1374)`;
  const found = testOf(line, { merged: true });
  assert.equal(found.cut, true);
  assert.ok(!found.grep.endsWith('$'));
  assert.ok(new RegExp(found.grep, 'i').test(`functional long.spec.ts group ${name}`));
  // An issue's own title keeps a "(#n)" it ends in, so the same text as an issue title is no cut one.
  assert.equal(testOf('Flaky browser test: a.spec.ts › holds… (#5)').cut, false);
});

test('an exact title and a merged cut title with the same text are two selectors, and both are repeated', () => {
  const body = ['## Also records', '', '- a.spec.ts › holds… (#5)'].join('\n');
  const { tests } = testsToRepeat('Closes #7', [flaky(7, 'Flaky browser test: a.spec.ts › holds', body)]);
  assert.equal(tests.length, 2);
  assert.deepEqual(tests.map(test => test.cut), [false, true]);
  // The ellipsis a merged line ends in is read as a cut, whose leading part also matches a test that ends in `…`.
  assert.ok(new RegExp(tests[1].grep, 'i').test('functional a.spec.ts holds…'));
});
