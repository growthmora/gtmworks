import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load } from 'js-yaml';
import { LEFT_OUT, NOT_TAKEN, disorderSpecs, nightSeeds, disorderFindings, disorderTitle, fileDisorder, replay, SEEDS } from '../scripts/disorder.mjs';
import { fakeGithub } from './fake-github-issues.mjs';
import { kindOf } from '../scripts/finding.mjs';

// #2756 (spec #2749): the disorderly fake Engine runs nightly over the Conversation and Settings › Apps specs under several
// seeds, and each failing test is a finding naming the spec, the seed and the command that replays it, filed complete as a
// line of `area:tests`'s `ready-for-agent` findings ticket (#2903, #3130, scripts/finding.mjs).

test('the run takes every Conversation spec, every Settings › Apps spec, the Plan board\'s of a card\'s writes and reads and the screens that read their state more than once, under any seed', () => {
  const names = readdirSync('tests').filter(name => name.endsWith('.spec.ts'));
  const taken = disorderSpecs(names);
  for (const file of ['tests/conversations.spec.ts', 'tests/conversation-send.spec.ts', 'tests/conversation-queue.spec.ts', 'tests/settings-apps.spec.ts', 'tests/settings-apps-kept.spec.ts']) assert.ok(taken.includes(file), file);
  for (const file of ['tests/message-sending.spec.ts', 'tests/chat-motion.spec.ts', 'tests/empty-chat-picker.spec.ts']) assert.ok(taken.includes(file), file);
  // The Plan board's specs of a card's writes and reads, under the Add-on's own disorder (#3082).
  for (const file of ['card-actions', 'checklists', 'live', 'phones', 'timeline-dashboard']) assert.ok(taken.includes(`tests/plan-board-${file}.spec.ts`), file);
  assert.ok(!taken.includes('tests/plan-board-board.spec.ts'));
  // The screens whose own reads the disorderly page reorders (#4455, tests/page-disorder.ts).
  for (const file of ['team-chat', 'team-chat-team', 'board', 'kanban-boards', 'kanban-archive', 'projects', 'all-conversations', 'numbers-board', 'settings-routines', 'agent-screen']) assert.ok(taken.includes(`tests/${file}.spec.ts`), file);
  // Not the walks at every width, nor the ones whose promise is a time.
  for (const file of ['kanban-look', 'layout-walk', 'chat-steps', 'message-drawn', 'board-live', 'settings-engine-fanout', 'settings-memory']) assert.ok(!taken.includes(`tests/${file}.spec.ts`), file);
  assert.ok(taken.length >= 30, `${taken.length} specs`);
});

test('a night goes through every other spec once, a fifth under each seed, but the ones left out with why (#4455)', () => {
  const names = readdirSync('tests').filter(name => name.endsWith('.spec.ts')), always = disorderSpecs(names);
  const night = nightSeeds('20261211').map(seed => disorderSpecs(names, seed));
  for (const files of night) assert.deepEqual(always.filter(file => !files.includes(file)), [], 'every seed takes what each does');
  const shared = night.flatMap(files => files.filter(file => !always.includes(file)));
  assert.equal(new Set(shared).size, shared.length, 'no spec is taken twice');
  const left = names.filter(name => !always.includes(`tests/${name}`) && !shared.includes(`tests/${name}`));
  assert.deepEqual(left.filter(name => !NOT_TAKEN.some(({ files }) => files.test(name))), []);
  for (const { why, files } of NOT_TAKEN) { assert.ok(why.length > 40); assert.ok(left.some(name => files.test(name)), String(files)); }
  for (const file of ['plan-board-board', 'agent-made-page', 'plan-board-account-apps']) assert.ok(shared.includes(`tests/${file}.spec.ts`), file);
  assert.deepEqual(disorderSpecs(['proxy/production-shape.spec.ts', 'a-new-screen.spec.ts'], '20261211-1'), ['tests/a-new-screen.spec.ts']);
  assert.match(readFileSync('ci.sh', 'utf8'), /scripts\/disorder\.mjs files "\$seed"/);
});

test('a test the run leaves out is one test of a file it takes, named by the opening of its title', () => {
  for (const { file, title } of LEFT_OUT) {
    assert.deepEqual(disorderSpecs([file]), [`tests/${file}`]);
    assert.equal(readFileSync(`tests/${file}`, 'utf8').split(`test('${title}`).length, 2, title);
    assert.match(title, /^[\w ]+$/, 'read as a pattern, it is itself');
  }
  assert.match(readFileSync('ci.sh', 'utf8'), /playwright test "\$\{files\[@\]\}" --grep-invert "\$left_out" --retries=0/);
});

test('each night runs five seeds of its own day, and a malformed day is refused', () => {
  assert.equal(SEEDS, 5);
  assert.deepEqual(nightSeeds('20261211'), ['20261211-1', '20261211-2', '20261211-3', '20261211-4', '20261211-5']);
  assert.notDeepEqual(nightSeeds('20261212'), nightSeeds('20261211'));
  assert.throws(() => nightSeeds('2026-12-11'), /YYYYMMDD/);
});

// A Playwright JSON report with one failing test and one passing.
const report = failure => ({ suites: [{ title: 'conversation-send.spec.ts', file: 'conversation-send.spec.ts', specs: [
  { title: 'a sent message stays', line: 42, tests: [{ status: failure ? 'unexpected' : 'expected', results: [{ status: failure ? 'failed' : 'passed', error: { message: '\u001b[31mError: expect(locator).toHaveText()\u001b[39m\nmore' } }] }] },
  { title: 'another', line: 80, tests: [{ status: 'expected', results: [{ status: 'passed' }] }] },
] }] });

test('a failing test is one finding of area:tests naming the spec, each seed it failed under and the command that replays it', () => {
  const findings = disorderFindings({ runs: [{ seed: '20261211-2', report: report(true) }, { seed: '20261211-4', report: report(true) }, { seed: '20261211-5', report: report(false) }], sha: 'abc123', runUrl: 'https://example.test/run/1' });
  assert.equal(findings.length, 1);
  const [one] = findings;
  assert.equal(one.area, 'area:tests');
  assert.equal(one.category, 'bug');
  assert.equal(one.title, 'Disorderly Engine fails: conversation-send.spec.ts › a sent message stays');
  assert.equal(one.source, 'the nightly run at abc123, https://example.test/run/1');
  assert.match(one.body, /`tests\/conversation-send\.spec\.ts:42`/);
  for (const seed of ['20261211-2', '20261211-4']) assert.ok(one.body.includes(`\`FAKE_ENGINE_DISORDER=${seed} PLAN_BOARD_DISORDER=${seed} npx playwright test tests/conversation-send.spec.ts --retries=0\``), seed);
  assert.ok(!one.body.includes('20261211-5'), 'a seed it passed under is not named');
  assert.match(one.body, /Error: expect\(locator\)\.toHaveText\(\)/);
  assert.equal(kindOf(one), 'fault', 'a complete brief: what is wrong, the fix, the proof and its Home (#3130)');
  assert.equal(replay('7', 'tests/a.spec.ts'), 'FAKE_ENGINE_DISORDER=7 PLAN_BOARD_DISORDER=7 npx playwright test tests/a.spec.ts --retries=0');
  assert.deepEqual(disorderFindings({ runs: [{ seed: '1', report: report(false) }], sha: 'abc', runUrl: 'u' }), []);
  assert.ok(disorderTitle('x'.repeat(400)).length <= 256);
  assert.ok(disorderTitle(`${'a'.repeat(229)}😀b`).isWellFormed(), 'a cut never splits an emoji');
});

test('each failing test is filed on the area\'s ready-for-agent findings ticket, and a test filed before is a comment there, not a second line', () => {
  const { gh, issues } = fakeGithub();
  const night = sha => ({ runs: [{ seed: '20261211-2', report: report(true) }], sha, runUrl: `https://example.test/run/${sha}`, repository: 'o/r', gh });
  const first = fileDisorder(night('abc123'));
  assert.deepEqual(first.failed, []);
  assert.equal(Object.keys(issues).length, 1);
  const [number] = Object.keys(issues);
  assert.match(issues[number].title, /^tests: findings of \d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(issues[number].labels, ['bug', 'area:tests', 'ready-for-agent'], 'a failing test is a bug of the tests\' area, ready to build once its brief is posted (#3136)');
  assert.match(issues[number].body, /- \[ \] Disorderly Engine fails: conversation-send\.spec\.ts › a sent message stays — from the nightly run at abc123/);
  const second = fileDisorder(night('def456'));
  assert.deepEqual(second.filed.map(filed => filed.action), ['commented']);
  assert.equal(Object.keys(issues).length, 1);
  assert.equal(issues[number].body.split('Disorderly Engine fails:').length - 1, 1, 'one line');
  assert.equal(issues[number].comments.length, 2);
  assert.match(issues[number].comments[1], /met again/);
  assert.match(issues[number].comments[1], /def456/);
  assert.match(issues[number].comments[1], /FAKE_ENGINE_DISORDER=20261211-2/);
});

test('a finding that could not be filed is named and the rest are still filed', t => {
  t.mock.method(console, 'log', () => {});
  const { gh: working } = fakeGithub();
  let calls = 0;
  const gh = Object.assign((args, input) => { if (++calls === 2) throw Object.assign(new Error('boom'), { stderr: 'HTTP 502' }); return working(args, input); }, { settle: working.settle });
  const two = { suites: [{ title: 'a.spec.ts', file: 'a.spec.ts', specs: [
    { title: 'one', line: 1, tests: [{ status: 'unexpected', results: [{ status: 'failed', error: { message: 'x' } }] }] },
    { title: 'two', line: 2, tests: [{ status: 'unexpected', results: [{ status: 'failed', error: { message: 'y' } }] }] },
  ] }] };
  const result = fileDisorder({ runs: [{ seed: '1', report: two }], sha: 's', runUrl: 'u', repository: 'o/r', gh });
  assert.equal(result.failed.length, 1);
  assert.equal(result.filed.length, 1);
});

test('the workflow runs nightly under the night\'s seeds, each seed a job, and only main\'s runs file issues', () => {
  const workflow = load(readFileSync('.github/workflows/disorder.yml', 'utf8'));
  assert.ok(workflow.on.schedule?.[0]?.cron, 'nightly');
  assert.ok('workflow_dispatch' in workflow.on);
  assert.match(workflow.jobs.seeds.steps.map(step => step.run ?? '').join('\n'), /node scripts\/disorder\.mjs seeds/);
  assert.equal(workflow.jobs.run.strategy.matrix.seed, '${{ fromJSON(needs.seeds.outputs.seeds) }}');
  assert.equal(workflow.jobs.run.strategy['fail-fast'], false);
  assert.ok(workflow.jobs.run.steps.some(step => step.run === './ci.sh disorder "$SEED"'));
  assert.match(workflow.jobs.findings.if, /github\.ref == 'refs\/heads\/main'/);
  const filing = workflow.jobs.findings.steps.map(step => step.run ?? '').join('\n');
  assert.match(filing, /node scripts\/disorder\.mjs file "\$RUNNER_TEMP\/disorder" "\$GITHUB_SHA" "\$RUN_URL"/);
  assert.doesNotMatch(filing, /gh (issue|api)/, 'the script files, the workflow does not');
  assert.deepEqual(workflow.permissions, { contents: 'read' }, 'only the issue job writes');
  assert.equal(workflow.jobs.findings.permissions.issues, 'write');
  assert.equal(workflow.jobs.findings.permissions['pull-requests'], 'read', 'an open pull request that closes the ticket makes it taken (#3130)');
  // ci.sh runs the list under the seed with no retry, so a race fails at once.
  const stage = readFileSync('ci.sh', 'utf8').split('\n disorder)')[1].split('\n  ;;')[0];
  assert.match(stage, /FAKE_ENGINE_DISORDER=\$seed PLAN_BOARD_DISORDER=\$seed /);
  assert.match(stage, /--retries=0/);
  assert.match(stage, /node scripts\/disorder\.mjs files/);
});
