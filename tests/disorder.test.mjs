import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load } from 'js-yaml';
import { disorderSpecs, nightSeeds, disorderTickets, disorderTitle, replay, SEEDS } from '../scripts/disorder.mjs';
import { recordingIssue } from '../scripts/flaky-record.mjs';

// #2756 (spec #2749): the disorderly fake Engine runs nightly over the Conversation and Settings › Apps specs under several
// seeds, and a failure opens or updates one issue naming the spec, the seed and the command that replays it.

test('the run takes every Conversation spec and every Settings › Apps spec, and nothing else', () => {
  const names = readdirSync('tests').filter(name => name.endsWith('.spec.ts'));
  const taken = disorderSpecs(names);
  for (const file of ['tests/conversations.spec.ts', 'tests/conversation-send.spec.ts', 'tests/conversation-queue.spec.ts', 'tests/settings-apps.spec.ts', 'tests/settings-apps-kept.spec.ts']) assert.ok(taken.includes(file), file);
  for (const file of ['tests/message-sending.spec.ts', 'tests/chat-motion.spec.ts', 'tests/empty-chat-picker.spec.ts']) assert.ok(taken.includes(file), file);
  for (const file of ['tests/team-chat.spec.ts', 'tests/chat-steps.spec.ts', 'tests/message-drawn.spec.ts', 'tests/all-conversations.spec.ts', 'tests/settings-memory.spec.ts']) assert.ok(!taken.includes(file), file);
  assert.ok(taken.length >= 30, `${taken.length} specs`);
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

test('a failing test is one issue naming the spec, each seed it failed under and the command that replays it', () => {
  const tickets = disorderTickets({ runs: [{ seed: '20261211-2', report: report(true) }, { seed: '20261211-4', report: report(true) }, { seed: '20261211-5', report: report(false) }], sha: 'abc123', runUrl: 'https://example.test/run/1' });
  assert.equal(tickets.length, 1);
  const [one] = tickets;
  assert.equal(one.title, 'Disorderly Engine fails: conversation-send.spec.ts › a sent message stays');
  assert.match(one.body, /`tests\/conversation-send\.spec\.ts:42`/);
  for (const seed of ['20261211-2', '20261211-4']) {
    assert.ok(one.body.includes(`\`FAKE_ENGINE_DISORDER=${seed} npx playwright test tests/conversation-send.spec.ts --retries=0\``), seed);
    assert.ok(one.comment.includes(`seed \`${seed}\``), seed);
  }
  assert.ok(!one.body.includes('20261211-5'), 'a seed it passed under is not named');
  assert.match(one.body, /Error: expect\(locator\)\.toHaveText\(\)/);
  assert.match(one.comment, /^Failed again at abc123/);
  assert.match(one.body, /## Hermes charter/, 'it carries the charter every ticket carries');
  assert.equal(replay('7', 'tests/a.spec.ts'), 'FAKE_ENGINE_DISORDER=7 npx playwright test tests/a.spec.ts --retries=0');
  assert.deepEqual(disorderTickets({ runs: [{ seed: '1', report: report(false) }], sha: 'abc', runUrl: 'u' }), []);
});

test('a test that failed before is a comment on its open issue, not a second issue', () => {
  const title = disorderTitle('conversation-send.spec.ts › a sent message stays');
  const open = [{ number: 9, title: 'Flaky browser test: conversation-send.spec.ts › a sent message stays', body: '' }, { number: 12, title, body: '' }];
  assert.equal(recordingIssue(title, open), 12);
  assert.equal(recordingIssue(disorderTitle('another'), open), undefined);
  assert.ok(disorderTitle('x'.repeat(400)).length <= 256);
});

test('the workflow runs nightly under the night\'s seeds, each seed a job, and only main\'s runs file issues', () => {
  const workflow = load(readFileSync('.github/workflows/disorder.yml', 'utf8'));
  assert.ok(workflow.on.schedule?.[0]?.cron, 'nightly');
  assert.ok('workflow_dispatch' in workflow.on);
  assert.match(workflow.jobs.seeds.steps.map(step => step.run ?? '').join('\n'), /node scripts\/disorder\.mjs seeds/);
  assert.equal(workflow.jobs.run.strategy.matrix.seed, '${{ fromJSON(needs.seeds.outputs.seeds) }}');
  assert.equal(workflow.jobs.run.strategy['fail-fast'], false);
  assert.ok(workflow.jobs.run.steps.some(step => step.run === './ci.sh disorder "$SEED"'));
  assert.match(workflow.jobs.issues.if, /github\.ref == 'refs\/heads\/main'/);
  const filing = workflow.jobs.issues.steps.map(step => step.run ?? '').join('\n');
  assert.match(filing, /node scripts\/disorder\.mjs tickets/);
  assert.match(filing, /node scripts\/disorder\.mjs --issue/);
  assert.deepEqual(workflow.permissions, { contents: 'read' }, 'only the issue job writes');
  assert.equal(workflow.jobs.issues.permissions.issues, 'write');
  // ci.sh runs the list under the seed with no retry, so a race fails at once.
  const stage = readFileSync('ci.sh', 'utf8').split('\n disorder)')[1].split('\n  ;;')[0];
  assert.match(stage, /FAKE_ENGINE_DISORDER=\$seed/);
  assert.match(stage, /--retries=0/);
  assert.match(stage, /node scripts\/disorder\.mjs files/);
});
