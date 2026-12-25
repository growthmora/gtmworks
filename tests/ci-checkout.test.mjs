import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

// #3589: a checkout's own three tries all fall within about 35 seconds, and on run 49889974857 a fault of GitHub's
// network (`curl 56 GnuTLS recv error`, `early EOF`) outlasted them: the job ran nothing and opened a `priority:p0`
// ticket (#3579). #3579 gave the install job a waited second checkout; every job of the suite checks out the same way, so
// none fails, and none opens a ticket, for a fault of GitHub's network a minute outlasts.
// #5113: a checkout that hangs fails only at a limit of its own. On run 51739443079 `git fetch` was silent until the
// job's 30 minutes cancelled it, and the second checkout was skipped.
const jobs = Object.entries(load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs)
  .filter(([, job]) => (job.steps ?? []).some(step => (step.uses ?? '').startsWith('actions/checkout@')));

test('every CI job that checks the commit out checks it out again after a wait when its first checkout fails', () => {
  assert.ok(jobs.length > 15, 'the suite\'s jobs are read');
  for (const [name, { steps }] of jobs) {
    const checkouts = steps.filter(step => (step.uses ?? '').startsWith('actions/checkout@'));
    assert.equal(checkouts.length, 2, `${name}: a first checkout and one more`);
    const [first, again] = checkouts;
    const at = steps.indexOf(first);
    assert.equal(first.id, 'checkout', `${name}: the first checkout is named`);
    assert.equal(first['continue-on-error'], true, `${name}: a failed first checkout leaves the job to its second`);
    const wait = steps[at + 1];
    assert.equal(wait.if, "${{ steps.checkout.outcome == 'failure' }}", `${name}: the wait follows a failed first checkout only`);
    assert.match(wait.run ?? '', /^sleep \$\(\( 60 \+ RANDOM % 60 \)\)$/m, `${name}: a wait of a minute or more, with a random part`);
    assert.equal(steps[at + 2], again, `${name}: the second checkout follows the wait`);
    assert.equal(again.if, "${{ steps.checkout.outcome == 'failure' }}", `${name}: the second checkout runs only after a failed first`);
    assert.equal(again['continue-on-error'], undefined, `${name}: the second checkout's failure fails the job`);
    assert.equal(again.uses, first.uses, `${name}: the same action`);
    assert.deepEqual(again.with, first.with, `${name}: the second checkout fetches what the first would have`);
    for (const step of steps.slice(0, at)) assert.doesNotMatch(step.run ?? '', /\S/, `${name}: nothing runs before the checkout`);
  }
});

test('every first checkout has a limit of its own, which leaves its job the time to wait and check out again', () => {
  for (const [name, job] of jobs) {
    const first = job.steps.find(step => step.id === 'checkout');
    const limit = first['timeout-minutes'];
    assert.ok(limit >= 1, `${name}: a hung first checkout ends as a failure (timeout-minutes: ${limit})`);
    // The wait is 2 minutes at most, and a checkout takes well under one.
    assert.ok(limit + 2 + 1 <= job['timeout-minutes'], `${name}: ${limit} minutes, the wait and a second checkout fit in the job's limit`);
  }
});
