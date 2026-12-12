import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';

// #2407: a pull request's title follows Conventional Commits (AGENTS.md, Omar, 2026-12-09), because the squash merge
// makes it the commit on `main`. A step of the required `check` fails a title off the form; it reads the title only
// (PR_TITLE, from the event), with no model, and a title edited to fix it is read by the edit's own run.
const script = resolve('scripts/pr-title-conventional.mjs');
const run = title => {
  const env = { PATH: process.env.PATH };
  if (title !== undefined) env.PR_TITLE = title;
  return spawnSync(process.execPath, [script], { encoding: 'utf8', env });
};

test('a title with a type, a subject and optionally an area and a breaking change passes', () => {
  for (const title of [
    'feat: a card shows its column',
    'fix(plan-board): a card keeps its focus',
    'test(ci): a title proves its pattern',
    'docs: a page says what runs when',
    'refactor(agent-look): a face keeps its tone',
    'perf(conversation): a message draws sooner',
    'ci: a title is read again on an edit',
    'build(install): an image builds once',
    'chore(deps): the engine pin moves',
    'feat!: a card drags between boards',
    'fix(plan-board)!: a saved width reads in points',
  ]) assert.equal(run(title).status, 0, title);
});

test('a title with no type, an unknown type, or no ": " fails, and the message names the allowed form', () => {
  for (const title of [
    'a card shows its column',
    'feature: a card shows its column',
    'Feat: a card shows its column',
    'feat(plan-board) a card keeps its focus',
    'feat:no space after the colon',
    'feat: ',
    'feat(Plan-Board): a capital in the area',
    'feat(): an empty area',
    'feat(plan_board): an underscore in the area',
  ]) {
    const result = run(title);
    assert.equal(result.status, 1, title);
    assert.match(result.stderr, /Conventional Commits/);
    assert.match(result.stderr, /<type>\(<area>\)!\?: <sentence>/);
    assert.match(result.stderr, /feat, fix, test, docs, refactor, perf, ci, build or chore/);
  }
});

test('a title edited to the form passes, and a missing title fails rather than passing blind', () => {
  assert.equal(run('fix a card').status, 1);
  assert.equal(run('fix: a card keeps its focus').status, 0);
  assert.equal(run(undefined).status, 1);
  assert.equal(run('').status, 1);
});

test('check runs it on a pull request only, before the verdict, from the event title and with no new permission', () => {
  const { check } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const step = check.steps.find(s => s.run === 'node scripts/pr-title-conventional.mjs');
  assert.ok(step, 'check has the title step');
  assert.equal(step.if, "${{ github.event_name == 'pull_request' && steps.superseded.outputs.by == '' }}", 'skipped on a run a newer one superseded (#2867)');
  assert.equal(step.env.PR_TITLE, '${{ github.event.pull_request.title }}');
  assert.ok(check.steps.indexOf(step) < check.steps.length - 1, 'the verdict stays the last step');
  assert.equal(check.permissions['pull-requests'], undefined);
});
