import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { dueIssue, issueTitle, ledgerEntries } from '../scripts/flaky-record.mjs';
import { ledgerComments } from '../scripts/flaky-ledger.mjs';
import {
  OTHER, SHAPES, SHAPE_NAMES, WINDOW_DAYS, bareOther, causeOf, designIssue, designPlan, lastFailedAt, ledgerOf, MERGE_BEFORE_CLOSE_MS, closingMerge, closingPullRequest, shapeMessages, shapeOf, stampCommitOf, stampOf, unknownShapes, withDesignIssues, withShape, withStamp,
} from '../scripts/flaky-shape.mjs';

// #2757: each flaky issue names its shape, `check` fails a closing pull request that leaves it unknown, and a shape set on 3
// issues closed within 14 days opens one `priority:p0` design issue that a fourth adds to. The rules are pure functions here;
// the commands run with a recording `gh` in place of GitHub.
const DAY = 24 * 60 * 60 * 1000;
// The commands read the clock themselves, so the fixtures are laid out from it rather than from a fixed day.
const now = Date.now();
const ago = days => new Date(now - days * DAY).toISOString();

const flakyIssue = (number, shape, closedDaysAgo, extra = {}) => {
  let body = withShape('`a.spec.ts:1` failed and then passed on CI\'s one retry.', shape);
  if (closedDaysAgo !== undefined) body = withStamp(body, ago(closedDaysAgo));
  return { number, title: `Flaky browser test: a.spec.ts › test ${number}`, body, state: 'closed', labels: ['flaky'], ...extra };
};

test('the recorder opens an issue with Shape: unknown, and the shape reads as unknown until a pull request sets it', () => {
  const issue = dueIssue({ title: 'Flaky browser test: a.spec.ts › a test', recordings: [{ key: 'k', title: 't', where: 'a.spec.ts:3', at: 0, sha: 'abc', run: 'u', shards: [{ shard: '1', failure: 'timeout' }] }] });
  assert.match(issue.body, /^Shape: unknown$/m);
  assert.equal(shapeOf(issue.body), 'unknown');
  assert.match(issue.body, /Fix the test at its cause/, 'the rest of the first text is kept');
  assert.match(issue.body, /`other: <the cause it found, in one line>`/, 'and it says the form a cause outside the five takes');
});

test('a shape is read case and spacing apart, and a line that is missing, empty or names no shape is unknown', () => {
  for (const name of SHAPE_NAMES) assert.equal(shapeOf(`text\n\nShape: ${name}\n`), name);
  assert.equal(shapeOf('Shape:   SEVERAL   Reads  '), 'several reads');
  assert.equal(shapeOf('Shape: ci'), 'CI');
  for (const body of ['', undefined, 'no line', 'Shape:', 'Shape: unknown', 'Shape: races', 'Shape: several reads and more']) assert.equal(shapeOf(body), 'unknown', String(body));
});

test('withShape sets the line in place or after the first paragraph, keeps the rest, and refuses a name that is no shape', () => {
  const body = 'first\n\nShape: unknown\n\nsecond';
  assert.equal(withShape(body, 'test wait'), 'first\n\nShape: test wait\n\nsecond');
  assert.equal(withShape('first\n\nsecond', 'CI'), 'first\n\nShape: CI\n\nsecond');
  assert.equal(withShape('', 'unknown'), 'Shape: unknown');
  assert.throws(() => withShape(body, 'races'), /not a shape/);
  assert.equal(withShape(withShape(body, 'socket order'), 'socket order'), withShape(body, 'socket order'), 'setting it twice changes nothing more');
});

test('a closing pull request that leaves a flaky issue unknown is named with every shape; set ones and other issues pass', () => {
  const issues = [
    flakyIssue(10, 'unknown'),
    flakyIssue(11, 'socket order'),
    { ...flakyIssue(12, 'unknown'), labels: ['bug'] },
    { ...flakyIssue(13, 'unknown'), pull_request: {} },
    { number: 14, title: 'old flaky issue', body: 'no shape line at all', labels: ['flaky'] },
    flakyIssue(15, 'unknown'),
  ];
  const body = 'Closes #10, closes #11. Fixes #12\nFixes #13\nCloses #14\nCloses #99';
  assert.deepEqual(unknownShapes(body, issues), [10, 14], 'a missing line is unknown too; #15 is not closed; a bug and a pull request are no flaky issue');
  const [first] = shapeMessages([10]);
  assert.match(first, /^#10 /);
  for (const name of SHAPE_NAMES) assert.ok(first.includes(`"${name}"`), `names ${name}`);
  assert.match(first, /flaky-shape\.mjs set 10 /);
  assert.deepEqual(unknownShapes('Closes #11', issues), [], 'a set shape passes');
});

// #2891, #2902: a cause that fits none of the five is `other: <cause>`; `check` takes it only with its cause, and it counts
// toward no design issue.
test('`Shape: other: <cause>` is the shape other with its cause; `other` with no cause is unknown, and is told the form', () => {
  assert.equal(shapeOf('text\n\nShape: other: a cookie the proxy drops on a redirect\n'), OTHER);
  assert.equal(causeOf('Shape: Other :  a cookie the proxy drops '), 'a cookie the proxy drops');
  for (const body of ['Shape: other', 'Shape: other:', 'Shape: other:   ']) {
    assert.equal(shapeOf(body), 'unknown', body);
    assert.equal(bareOther(body), true, body);
  }
  assert.equal(bareOther('Shape: unknown'), false);
  assert.equal(withShape('first\n\nShape: unknown', 'other: a cookie the proxy drops'), 'first\n\nShape: other: a cookie the proxy drops');
  assert.equal(withShape('first\n\nShape: unknown', 'other: costs $1 or $& more'), 'first\n\nShape: other: costs $1 or $& more', 'a cause is written as it is');
  assert.throws(() => withShape('x', 'other'), /not a shape/);
  assert.throws(() => withShape('x', 'other: one\ntwo'), /one line/);
});

test('check takes `other` only with its cause, and names the form when it has none', () => {
  const issues = [
    { number: 20, title: 'a', body: 'x\n\nShape: other: the clock of the runner jumps', labels: ['flaky'] },
    { number: 21, title: 'b', body: 'x\n\nShape: other', labels: ['flaky'] },
  ];
  assert.deepEqual(unknownShapes('Closes #20', issues), [], 'other with its cause passes');
  assert.deepEqual(unknownShapes('Closes #21', issues), [21]);
  const [message] = shapeMessages([21], issues);
  assert.match(message, /^#21 .*"other" with no cause\. Write it as "Shape: other: <the cause it found, in one line>"/);
  const [unknown] = shapeMessages([22], issues);
  assert.match(unknown, /or "other: <the cause it found, in one line>" when the cause fits none of them/, 'the unknown message names other too');
});

test('an issue closed as other counts toward no design issue, however many there are', () => {
  const others = [1, 2, 3, 4].map(number => ({ ...flakyIssue(number, 'unknown', 1), body: withStamp(`x\n\nShape: other: cause ${number}`, ago(1)) }));
  assert.deepEqual(designPlan({ flaky: others, designs: [], now }), []);
});

test('the third issue of one shape closed within 14 days opens one design issue naming the three; two do not', () => {
  const two = [flakyIssue(1, 'several reads', 3), flakyIssue(2, 'several reads', 5), flakyIssue(3, 'test wait', 1)];
  assert.deepEqual(designPlan({ flaky: two, designs: [], now }), []);
  const three = [...two, flakyIssue(4, 'several reads', 0)];
  assert.deepEqual(designPlan({ flaky: three, designs: [], now }), [{ shape: 'several reads', action: 'open', issues: [1, 2, 4] }]);
});

test('an issue closed 14 days ago still counts, one closed longer ago, one with no stamp and one with its shape unknown do not', () => {
  const edge = [flakyIssue(1, 'CI', WINDOW_DAYS), flakyIssue(2, 'CI', 1), flakyIssue(3, 'CI', 0)];
  assert.equal(designPlan({ flaky: edge, designs: [], now })[0]?.issues.length, 3);
  const old = [flakyIssue(1, 'CI', WINDOW_DAYS + 0.01), flakyIssue(2, 'CI', 1), flakyIssue(3, 'CI', 0)];
  assert.deepEqual(designPlan({ flaky: old, designs: [], now }), []);
  const unstamped = [flakyIssue(1, 'CI'), flakyIssue(2, 'CI', 1), flakyIssue(3, 'CI', 0)];
  assert.deepEqual(designPlan({ flaky: unstamped, designs: [], now }), [], 'no stamp: closed before this count, or never closed by a fix');
  const unknown = [flakyIssue(1, 'unknown', 2), flakyIssue(2, 'unknown', 1), flakyIssue(3, 'unknown', 0), flakyIssue(4, 'unknown', 0)];
  assert.deepEqual(designPlan({ flaky: unknown, designs: [], now }), []);
});

test('the design issue is p0, names its three and what the shape asks for, and the same three open no second one', () => {
  const issues = [flakyIssue(1, 'socket order', 3), flakyIssue(2, 'socket order', 2), flakyIssue(3, 'socket order', 1)];
  const made = designIssue('socket order', issues);
  assert.deepEqual(made.labels, ['priority:p0']);
  assert.ok(!made.labels.includes('flaky'), 'the recorder reads the flaky label: the design issue has none');
  assert.match(made.title, /^design: fix the source of the "socket order" flaky shape/);
  for (const number of [1, 2, 3]) assert.match(made.body, new RegExp(`^- #${number} a\\.spec\\.ts › test ${number} \\(fix closed \\d{4}-\\d{2}-\\d{2}\\)`, 'm'));
  assert.match(made.body, /#2749/);
  assert.ok(made.body.includes(SHAPES.find(shape => shape.name === 'socket order').source));
  const design = { number: 50, state: 'open', body: made.body };
  assert.deepEqual(designPlan({ flaky: issues, designs: [design], now }), [], 'an open design issue that names them all asks for nothing more');
});

// #3226: four `test wait` issues were moved to the shape made for their cause, `acted before ready`, as #3226, the design
// issue that named them, built that shape's source. They are not counted again under it: no second design issue opens.
test('an issue a design issue closed as fixed named counts again under no shape, though it is moved to another since; an open or not planned one of another shape leaves it to count, and so does a failure after the fix', () => {
  const moved = [flakyIssue(2720, 'acted before ready', 1), flakyIssue(3271, 'acted before ready', 1), flakyIssue(3275, 'acted before ready', 1), flakyIssue(3091, 'acted before ready', 1)];
  const design = { number: 3226, state: 'closed', state_reason: 'completed', closed_at: ago(0), body: designIssue('test wait', moved).body };
  assert.deepEqual(designPlan({ flaky: moved, designs: [design], now }), [], 'the four had their fix under #3226');
  const later = [flakyIssue(4001, 'acted before ready', 0), flakyIssue(4002, 'acted before ready', 0), flakyIssue(4003, 'acted before ready', 0)];
  assert.deepEqual(designPlan({ flaky: [...moved, ...later], designs: [design], now }), [{ shape: 'acted before ready', action: 'open', issues: [4001, 4002, 4003] }], 'three new ones of the shape still open its own');
  // A design issue of another shape that fixed nothing yet, still open or closed as not planned, leaves them to count here.
  const open = { ...design, state: 'open', state_reason: null, closed_at: null };
  assert.deepEqual(designPlan({ flaky: moved, designs: [open], now }), [{ shape: 'acted before ready', action: 'open', issues: [2720, 3091, 3271, 3275] }], 'an open design issue of test wait fixed nothing yet');
  const notPlanned = { ...design, state_reason: 'not_planned' };
  assert.deepEqual(designPlan({ flaky: moved, designs: [notPlanned], now }), [{ shape: 'acted before ready', action: 'open', issues: [2720, 3091, 3271, 3275] }], 'one closed as not planned fixed nothing');
  // A test of a moved issue that failed again after that design issue closed is a recurrence its fix did not end: it counts.
  const fixedEarlier = { ...design, closed_at: ago(2) };
  const again = moved.map((issue, at) => at < 3 ? { ...issue, failedAt: now - DAY } : { ...issue, failedAt: now - 3 * DAY });
  assert.deepEqual(designPlan({ flaky: again, designs: [fixedEarlier], now }), [{ shape: 'acted before ready', action: 'open', issues: [2720, 3271, 3275] }], 'three that failed after the fix count, one before it does not');
});

test('a fourth issue of the shape adds to the open design issue and opens no other, once', () => {
  const three = [flakyIssue(1, 'test wait', 3), flakyIssue(2, 'test wait', 2), flakyIssue(3, 'test wait', 1)];
  const design = { number: 50, state: 'open', body: designIssue('test wait', three).body };
  const four = [...three, flakyIssue(4, 'test wait', 0), flakyIssue(5, 'CI', 0)];
  const plan = designPlan({ flaky: four, designs: [design], now });
  assert.deepEqual(plan, [{ shape: 'test wait', action: 'add', design: 50, issues: [4] }]);
  const updated = { ...design, body: withDesignIssues(design.body, [four[3]]) };
  assert.match(updated.body, /^- #4 /m);
  assert.deepEqual(designPlan({ flaky: four, designs: [updated], now }), [], 'a fourth that is already listed is not added again');
});

test('a design issue closed by its fix does not count its issues again; three new ones open the next', () => {
  const three = [flakyIssue(1, 'render or timer', 3), flakyIssue(2, 'render or timer', 2), flakyIssue(3, 'render or timer', 1)];
  const done = { number: 50, state: 'closed', body: designIssue('render or timer', three).body };
  assert.deepEqual(designPlan({ flaky: three, designs: [done], now }), []);
  const more = [...three, flakyIssue(4, 'render or timer', 0), flakyIssue(5, 'render or timer', 0)];
  assert.deepEqual(designPlan({ flaky: more, designs: [done], now }), [], 'two new ones are not three');
  const next = [...more, flakyIssue(6, 'render or timer', 0)];
  assert.deepEqual(designPlan({ flaky: next, designs: [done], now }), [{ shape: 'render or timer', action: 'open', issues: [4, 5, 6] }]);
});

test('an issue a closed design issue named is not added to the open one, and a stamp from the future counts for nothing', () => {
  const old = [flakyIssue(1, 'CI', 3), flakyIssue(2, 'CI', 2), flakyIssue(3, 'CI', 1)];
  const done = { number: 50, state: 'closed', body: designIssue('CI', old).body };
  const fresh = [flakyIssue(4, 'CI', 0), flakyIssue(5, 'CI', 0), flakyIssue(6, 'CI', 0)];
  const open = { number: 60, state: 'open', body: designIssue('CI', fresh.slice(0, 1)).body };
  assert.deepEqual(designPlan({ flaky: [...old, ...fresh], designs: [done, open], now }), [{ shape: 'CI', action: 'add', design: 60, issues: [5, 6] }]);
  const future = [flakyIssue(1, 'CI', -30), flakyIssue(2, 'CI', 1), flakyIssue(3, 'CI', 0)];
  assert.deepEqual(designPlan({ flaky: future, designs: [], now }), []);
});

test("each shape is counted on its own: two shapes at 3 each open two issues, and a design issue of one shape never takes another's", () => {
  const issues = [1, 2, 3].map(n => flakyIssue(n, 'CI', n)).concat([4, 5, 6].map(n => flakyIssue(n, 'test wait', n - 3)));
  const plan = designPlan({ flaky: issues, designs: [], now });
  assert.deepEqual(plan.map(item => [item.shape, item.action, item.issues]), [['test wait', 'open', [4, 5, 6]], ['CI', 'open', [1, 2, 3]]]);
});

// #2927: the count reads when a test last failed, not when its issue closed. When a test last failed is its newest recording:
// a recorder comment, or a recording line the recorder wrote in the body or a comment; a person's look-alike is none.
test('an issue\'s test last failed at its newest recording, from the recorder\'s comments and the recordings it listed', () => {
  const comment = (created_at, body, login = 'github-actions[bot]') => ({ created_at, body, login });
  assert.equal(lastFailedAt({ body: 'no recording', comments: [] }), undefined);
  assert.equal(lastFailedAt({ body: '', comments: [comment('2026-12-11T18:56:56Z', 'Passed only on its retry at 4b3323c ([run](u)):'), comment('2026-12-12T08:55:34Z', 'This test passed only on its retry 4 times within 7 days\n\n- 2026-12-11 11:03 UTC, `457f683b8bad` ([run](u)): `a`')] }), Date.parse('2026-12-11T18:56:56Z'), 'a readying comment is no recording; the recordings it lists are');
  assert.equal(lastFailedAt({ body: '## The recordings that made it due\n\n- 2026-12-12 02:14 UTC, `d3c8d119b6c0` ([run](u)): `a`\n  - shard 1: `boom`', comments: [] }), Date.parse('2026-12-12T02:14:00Z'));
  assert.equal(lastFailedAt({ body: '', comments: [comment('2026-12-12T20:00:00Z', 'Passed only on its retry at abc', 'someone'), comment('2026-12-01T00:00:00Z', 'Passed only on its retry at abc')] }), Date.parse('2026-12-01T00:00:00Z'), 'a person\'s comment is no recording');
});

// #3113: the recorder writes the ledger first and only warns when its comment on the open issue fails, so the ledger can hold
// a retry the issue does not. The count reads the ledger too: the newest of an issue's comments and its test's ledger entries.
test('a test\'s ledger entries date its issue too, so a retry whose comment failed still counts', () => {
  const comment = (created_at, body, login = 'github-actions[bot]') => ({ created_at, body, login });
  const comments = [comment('2026-12-05T10:00:00Z', 'Passed only on its retry at abc ([run](u)):')];
  assert.equal(lastFailedAt({ body: '', comments, entries: [{ at: Date.parse('2026-12-09T08:00:00Z') }] }), Date.parse('2026-12-09T08:00:00Z'));
  assert.equal(lastFailedAt({ body: '', comments, entries: [{ at: Date.parse('2026-12-01T08:00:00Z') }] }), Date.parse('2026-12-05T10:00:00Z'), 'an older entry moves nothing');
  assert.equal(lastFailedAt({ body: '', comments: [], entries: [{ at: Date.parse('2026-12-01T08:00:00Z') }] }), Date.parse('2026-12-01T08:00:00Z'));
  // A test's entries go to the issue that records it: by its title, or by an issue's "## Also records" list.
  const issues = [
    { number: 1, title: 'Flaky browser test: a', body: '## Also records\n\n- Flaky browser test: b (#4)', state: 'closed', state_reason: 'completed' },
    { number: 2, title: 'Flaky browser test: c', body: '', state: 'closed', state_reason: 'completed' },
  ];
  const entries = [{ title: 'Flaky browser test: a', at: 1 }, { title: 'Flaky browser test: b', at: 2 }, { title: 'Flaky browser test: c', at: 3 }, { title: 'Flaky browser test: z', at: 4 }];
  assert.deepEqual(ledgerOf(issues[0], entries, issues).map(entry => entry.at), [1, 2]);
  assert.deepEqual(ledgerOf(issues[1], entries, issues).map(entry => entry.at), [3]);
  // An open issue that lists a test wins it over a closed issue of its title, as the recorder decides (`recordingIssue`).
  const open = { number: 5, title: 'Flaky browser test: x', body: '## Also records\n\n- Flaky browser test: c', state: 'open' };
  assert.deepEqual(ledgerOf(issues[1], entries, [...issues, open]), [], 'c\'s retries are the open issue\'s, not the closed one\'s');
  // The design issue's cutoff: an issue whose last comment is before it, and whose ledger entry is after it, still counts.
  const design = { number: 50, state: 'closed', state_reason: 'completed', closed_at: ago(3), body: designIssue('several reads', [{ number: 9, title: 'x', body: '' }]).body };
  const flaky = [1, 2, 3].map(number => ({ ...flakyIssue(number, 'several reads', 1), failedAt: lastFailedAt({ body: '', comments: [comment(ago(5), 'Passed only on its retry at abc')], entries: number === 3 ? [{ at: now - 2 * DAY }] : [] }) }));
  assert.deepEqual(designPlan({ flaky, designs: [design], now }), [], 'two of them last failed before the design issue closed');
  const all = flaky.map(issue => ({ ...issue, failedAt: lastFailedAt({ body: '', comments: [comment(ago(5), 'Passed only on its retry at abc')], entries: [{ at: now - 2 * DAY }] }) }));
  assert.deepEqual(designPlan({ flaky: all, designs: [design], now }).map(plan => plan.issues), [[1, 2, 3]], 'their ledger entries after it keep all three counted');
});

// CodeRabbit's review of #3105 (#2927): only a close that fixed the source cuts the count off. Triage closes a design issue as
// a duplicate when its source is built under another issue (#2848, a duplicate of #2753); a close as not planned fixed nothing.
test('a design issue closed as not planned is no fix', () => {
  const flaky = [flakyIssue(1, 'test wait', 1), flakyIssue(2, 'test wait', 1), flakyIssue(3, 'test wait', 0)].map(issue => ({ ...issue, failedAt: now - 2 * DAY }));
  const design = state_reason => ({ number: 50, state: 'closed', state_reason, closed_at: ago(1), body: designIssue('test wait', [{ number: 9, title: 'x', body: '' }]).body });
  assert.deepEqual(designPlan({ flaky, designs: [design('not_planned')], now }).map(plan => plan.issues), [[1, 2, 3]], 'not planned moves no cutoff');
  assert.deepEqual(designPlan({ flaky, designs: [design('completed')], now }), [], 'completed does');
  assert.deepEqual(designPlan({ flaky, designs: [design('duplicate')], now }), [], 'and so does a duplicate');
});

// The closes of 2026-12-12 that opened #3055 ("render or timer") and #3068 ("test wait"): pull requests that proved an
// earlier fix held (#2982, #3060, #3073, #3086, #3093, #2780) closed issues whose tests last failed before the design issue
// of their shape, #2858 and #2848, closed at 06:56 that morning. Each issue's stamp and last recording as read on 2026-12-13.
test('the closes of 2026-12-12 that only proved earlier fixes held open no design issue: an issue counts by when its test last failed', () => {
  const at = (number, shape, stamp, failed) => ({ number, title: `Flaky browser test: t${number}`, body: withStamp(withShape('`a.spec.ts:1` failed and then passed on CI\'s one retry.', shape), stamp), state: 'closed', labels: ['flaky'], ...(failed ? { failedAt: Date.parse(failed) } : {}) });
  const flaky = [
    ...[[2315, '11:35:59', '2026-12-11T19:22:58Z'], [2422, '13:35:19', '2026-12-11T18:03:59Z'], [2813, '07:28:49'], [2295, '15:10:43', '2026-12-09T15:00:54Z'], [2106, '16:13:28', '2026-12-09T04:22:39Z'], [2676, '20:37:55', '2026-12-11T18:56:57Z'], [2684, '20:37:56', '2026-12-11T18:02:26Z'], [2693, '22:14:02', '2026-12-11T18:56:56Z'], [2694, '22:14:02', '2026-12-11T22:17:51Z'], [2708, '22:14:03', '2026-12-12T02:14:10Z'], [2721, '22:14:03', '2026-12-11T17:13:07Z']]
      .map(([number, time, failed]) => at(number, 'render or timer', `2026-12-12T${time}Z`, failed)),
    ...[[1911, '13:35:18', '2026-12-12T09:08:10Z'], [1942, '16:13:27', '2026-12-08T07:41:04Z'], [2101, '11:35:58', '2026-12-11T18:31:06Z'], [2439, '16:13:28', '2026-12-11T18:28:02Z'], [1740, '18:29:24', '2026-12-06T18:29:43Z'], [2097, '20:37:54', '2026-12-09T04:22:37Z'], [2652, '20:37:55', '2026-12-11T21:54:40Z']]
      .map(([number, time, failed]) => at(number, 'test wait', `2026-12-12T${time}Z`, failed)),
    // #3082's: no design issue of "several reads" had closed, so these three, whose tests last failed on 9, 10 and 12
    // December, are the shape met three times in 14 days; triage kept #3082 open as real work (the Plan board's reads).
    ...[[2124, '11:35:59', '2026-12-09T14:05:30Z'], [2412, '11:36:00', '2026-12-10T14:25:15Z'], [2474, '18:29:25', '2026-12-12T12:08:36Z']]
      .map(([number, time, failed]) => at(number, 'several reads', `2026-12-12T${time}Z`, failed)),
  ];
  const designs = [
    { number: 2858, state: 'closed', state_reason: 'completed', closed_at: '2026-12-12T06:56:39Z', body: designIssue('render or timer', [{ number: 2437, title: 'a', body: '' }, { number: 2467, title: 'b', body: '' }, { number: 2484, title: 'c', body: '' }]).body },
    { number: 2848, state: 'closed', state_reason: 'duplicate', closed_at: '2026-12-12T06:56:34Z', body: designIssue('test wait', [{ number: 2374, title: 'a', body: '' }, { number: 2438, title: 'b', body: '' }, { number: 2466, title: 'c', body: '' }, { number: 2491, title: 'd', body: '' }]).body },
  ];
  const evening = Date.parse('2026-12-12T22:15:00Z');
  assert.deepEqual(designPlan({ flaky, designs, now: evening }).map(plan => [plan.shape, plan.action, plan.issues]), [['several reads', 'open', [2124, 2412, 2474]]],
    'of render or timer and test wait only #2813 (no recording, so its stamp) and #1911 failed after their shape\'s design issue closed: one each, so neither opens');
  // Counted by their closes, as before, the same issues opened all three.
  const byClose = designPlan({ flaky: flaky.map(issue => ({ ...issue, failedAt: undefined })), designs, now: evening });
  assert.deepEqual(byClose.map(plan => [plan.shape, plan.action, plan.issues.length]), [['several reads', 'open', 3], ['render or timer', 'open', 11], ['test wait', 'open', 7]]);
  // Three tests that failed again after it closed are the shape back in new places: they open the next design issue.
  const again = ['2026-12-12T10:00:00Z', '2026-12-12T12:00:00Z', '2026-12-12T14:00:00Z'].map((failed, index) => at(3200 + index, 'test wait', '2026-12-12T21:00:00Z', failed));
  assert.deepEqual(designPlan({ flaky: [...flaky, ...again], designs, now: evening }).map(plan => [plan.shape, plan.issues]), [['several reads', [2124, 2412, 2474]], ['test wait', [1911, 3200, 3201, 3202]]]);
});

test('a stamp is written once and replaced by a later close', () => {
  const body = withStamp('text', '2026-12-01T10:00:00Z');
  assert.equal(stampOf(body), Date.parse('2026-12-01T10:00:00Z'));
  assert.equal(stampOf(withStamp(body, '2026-12-10T10:00:00Z')), Date.parse('2026-12-10T10:00:00Z'));
  assert.equal(withStamp(body, '2026-12-01T10:00:00Z'), body);
  assert.equal(stampOf('no stamp'), undefined);
  assert.equal(stampOf('Fix closed: soon'), undefined);
});

// #3529, #3660: the stamp names the merge of the pull request that closed the issue, which holds the fix, so the recorder can
// tell a run that held the fix from one begun on the commit before it. A stamp of #3586's, which names the default branch's
// tip with no pull request, is read by its time alone: that tip may be a later merge than the fix's.
test('a stamp names the merge that closed the issue, when it is known, and a stamp without one, or with a commit only, reads its time alone', () => {
  const sha = 'd74e5f97f3c0e4fcdf6e613c05fcf2142f66920a';
  const body = withStamp('text', '2026-12-16T19:53:24Z', { commit: sha, pr: 3552 });
  assert.match(body, /^Fix closed: 2026-12-16T19:53:24Z at d74e5f97f3c0e4fcdf6e613c05fcf2142f66920a by #3552$/m);
  assert.equal(stampOf(body), Date.parse('2026-12-16T19:53:24Z'));
  assert.equal(stampCommitOf(body), sha);
  const later = withStamp(body, '2026-12-17T10:00:00Z', { commit: 'abc1234', pr: 3586 });
  assert.equal(stampCommitOf(later), 'abc1234', 'a later close replaces the merge with its own');
  assert.equal(later.match(/Fix closed:/g).length, 1);
  assert.equal(stampCommitOf(withStamp(body, '2026-12-17T10:00:00Z')), undefined, 'a close with no merge names none');
  assert.equal(stampCommitOf(withStamp('text', '2026-12-01T10:00:00Z')), undefined, 'a stamp of before names no commit');
  assert.equal(stampOf(withStamp('text', '2026-12-01T10:00:00Z')), Date.parse('2026-12-01T10:00:00Z'));
  const tip = 'text\n\nFix closed: 2026-12-16T19:53:24Z at 360bf31ead99c5135e257998e8935a4629bb57ba\n';
  assert.equal(stampOf(tip), Date.parse('2026-12-16T19:53:24Z'));
  assert.equal(stampCommitOf(tip), undefined, "#3586's stamp names the tip, which is no evidence of the fix's merge");
});

// #3660, from #3529's first close: #3552 (merged as d74e5f97f, its body closing #3529) merged at 19:53:22 and closed the issue
// at 19:53:24; #3553 merged the same second as 360bf31ea, one commit later, and the stamp job ran on it. Its timeline and
// commits as GitHub gave them, cut to what the stamp reads.
const FIX = 'd74e5f97f3c0e4fcdf6e613c05fcf2142f66920a';
const TIP = '360bf31ead99c5135e257998e8935a4629bb57ba';
const BEFORE = '20cc270e9cf803c489c5b922a2185cfb804e8bc4';
const SECOND = '3f67c53e4fdebf9a2a054c61c5dec52fdf2f3796';
const references = [
  { number: 3552, repo: 'o/r', body: 'Closes #3529\n\nThe fix.', merged_at: '2026-12-16T19:53:22Z' },
  { number: 3586, repo: 'o/r', body: 'Closes #3660 and #3529 again.\n\nCloses #3529', merged_at: '2026-12-16T21:12:24Z' },
  { number: 3600, repo: 'o/r', body: 'Mentions #3529, closes nothing.', merged_at: '2026-12-16T19:53:23Z' },
  { number: 3601, repo: 'o/r', body: 'Closes #3529', merged_at: null },
];
const commitsAt = tip => [
  { sha: SECOND, title: 'fix(ci): a fix\'s close reopens its flaky issue only on a run whose commit holds the fix (#3529) (#3586)' },
  { sha: TIP, title: 'ci: a local ./ci.sh fast fails a changed spec still on the blocking-calls list, compared with origin/main (#3537) (#3553)' },
  { sha: FIX, title: 'fix(settings): a quick press on the next section after a save at Settings\' address is never pulled back (#3529) (#3552)' },
  { sha: BEFORE, title: 'test: something before (#3540)' },
].slice(tip === SECOND ? 0 : 1);

test('closingMerge names the one pull request whose body closes the issue and that merged just before this close, and its commit, never the tip', () => {
  assert.deepEqual(closingMerge({ number: 3529, closedAt: '2026-12-16T19:53:24Z', references, commits: commitsAt(TIP), repo: 'o/r' }), { commit: FIX, pr: 3552 });
  assert.deepEqual(closingMerge({ number: 3529, closedAt: '2026-12-16T21:12:25Z', references, commits: commitsAt(SECOND), repo: 'o/r' }), { commit: SECOND, pr: 3586 }, 'a second close, after a reopen, names its own');
  assert.equal(closingMerge({ number: 3529, closedAt: '2026-12-16T20:30:00Z', references, commits: commitsAt(SECOND), repo: 'o/r' }), undefined, "a person's close with no merge just before it names none");
  assert.equal(closingMerge({ number: 3529, closedAt: '2026-12-16T19:53:24Z', references: [...references, { number: 3602, repo: 'o/r', body: 'Fixes #3529', merged_at: '2026-12-16T19:53:20Z' }], commits: commitsAt(TIP), repo: 'o/r' }), undefined, 'two pull requests that closed it are uncertain');
  assert.equal(closingMerge({ number: 3529, closedAt: '2026-12-16T19:53:24Z', references, commits: commitsAt(TIP).filter(commit => commit.sha !== FIX), repo: 'o/r' }), undefined, 'a merge whose commit is not found names none');
  assert.equal(closingMerge({ number: 3529, closedAt: '2026-12-16T19:53:24Z', references: references.map(item => ({ ...item, repo: 'someone/else' })), commits: commitsAt(TIP), repo: 'o/r' }), undefined, "another repository's pull request closes nothing here");
  assert.equal(closingPullRequest({ number: 3529, closedAt: 'not a time', references, repo: 'o/r' }), undefined);
  assert.equal(closingPullRequest({ number: 3529, closedAt: new Date(Date.parse('2026-12-16T19:53:22Z') + MERGE_BEFORE_CLOSE_MS + 1000).toISOString(), references, repo: 'o/r' }), undefined, 'a merge long before the close did not make it');
});

test('docs/testing.md lists every shape with the example from the spec', () => {
  const docs = readFileSync('docs/testing.md', 'utf8');
  assert.deepEqual(SHAPE_NAMES, ['several reads', 'socket order', 'render or timer', 'test wait', 'acted before ready', 'CI'], 'the spec names five, #3226 a sixth, then unknown');
  for (const shape of SHAPES) {
    assert.ok(docs.includes(`| \`${shape.name}\` | ${shape.meaning} | ${shape.example} |`), `docs/testing.md lists ${shape.name} with its fault and its example`);
  }
  assert.match(docs, /`Flaky shape` \(`flaky-shape\.yml`, #2757\)/, 'the workflow has its row in "What runs when"');
});

// ---- the commands, with a recording `gh` ----

const ghScript = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.CALLS, JSON.stringify(args) + '\\n');
const data = JSON.parse(readFileSync(process.env.DATA, 'utf8'));
const listed = name => { const rows = data[name] ?? []; if (rows === 'fail') { console.error('HTTP 502: Bad Gateway'); process.exit(1); } for (const row of rows) console.log(JSON.stringify(row)); };
if (args.some(arg => /\\/issues\\/\\d+\\/timeline$/.test(arg))) listed('timeline');
else if (args.includes('repos/o/r/commits')) listed('commits');
else if (args.includes('-X')) {
  const label = args.find(arg => arg.startsWith('labels='));
  const comments = args[3] && /\\/issues\\/\\d+\\/comments$/.test(args[3]) ? data.comments[Number(args[3].split('/').at(-2))] ?? [] : undefined;
  const rows = comments ?? (label === 'labels=flaky' ? (args.includes('state=open') ? data.open : data.flaky) : label === 'labels=flaky-ledger' ? data.ledgers : label === 'labels=priority:p0' ? data.designs : label === 'labels=priority:p1' ? data.designsP1 : []);
  for (const row of rows) console.log(JSON.stringify(row));
} else if (args[0] === 'api' && /\\/issues\\/\\d+$/.test(args[1]) && !args.includes('--method')) {
  const number = Number(args[1].split('/').pop());
  const found = data.single[number];
  if (!found) { console.error('HTTP 404: Not Found'); process.exit(1); }
  console.log(JSON.stringify(found));
} else if (args[0] === 'api' && /\\/issues\\/\\d+\\/comments$/.test(args[1]) && args.includes('--paginate')) {
  const comments = data.comments[Number(args[1].split('/').at(-2))] ?? [];
  if (comments === 'fail') { console.error('HTTP 502: Bad Gateway'); process.exit(1); }
  for (const comment of comments) console.log(JSON.stringify(comment));
} else if (args.includes('repos/o/r/issues')) {
  console.log('https://github.com/o/r/issues/999');
} else console.log('1');
`;

const run = (t, command, { env = {}, data = {}, event } = {}) => {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-flaky-shape-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'bin'));
  const calls = join(folder, 'calls.jsonl');
  writeFileSync(calls, '');
  writeFileSync(join(folder, 'data.json'), JSON.stringify({ open: [], flaky: [], designs: [], designsP1: [], ledgers: [], single: {}, comments: {}, ...data }));
  writeFileSync(join(folder, 'bin', 'gh'), ghScript);
  chmodSync(join(folder, 'bin', 'gh'), 0o755);
  if (event) writeFileSync(join(folder, 'event.json'), JSON.stringify(event));
  const result = spawnSync('node', ['scripts/flaky-shape.mjs', ...command], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${join(folder, 'bin')}:${process.env.PATH}`, CALLS: calls, DATA: join(folder, 'data.json'), GITHUB_EVENT_PATH: join(folder, 'event.json'), REPO: 'o/r', GH_TOKEN: 'x', ...env },
  });
  const made = readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  return { result, made };
};
const bodyOf = call => call.find(arg => arg.startsWith('body='))?.slice(5);
/** The design issues a command opened. */
const openedOf = made => made.filter(call => call.some(arg => arg.startsWith('title=')));

test('check-pr fails a pull request that closes a flaky issue with its shape unknown, and passes once it is set', t => {
  const single = { 10: { ...flakyIssue(10, 'unknown'), state: 'open' }, 11: { ...flakyIssue(11, 'several reads'), state: 'open' } };
  const red = run(t, ['check-pr'], { env: { PR_BODY: 'Closes #10' }, data: { single } });
  assert.equal(red.result.status, 1);
  assert.match(red.result.stdout, /::error::#10 is a flaky issue this pull request closes, and its shape is unknown/);
  assert.match(red.result.stdout, /"several reads", "socket order", "render or timer", "test wait", "acted before ready", "CI"/);
  const green = run(t, ['check-pr'], { env: { PR_BODY: 'Closes #11' }, data: { single } });
  assert.equal(green.result.status, 0, green.result.stdout);
  const none = run(t, ['check-pr'], { env: { PR_BODY: 'Closes #404' }, data: { single } });
  assert.equal(none.result.status, 0, 'a number that is no issue closes nothing');
});

test('backfill gives each open flaky issue with no Shape line Shape: unknown, and leaves one that has it', t => {
  const open = [
    { number: 1, title: 'Flaky browser test: a', body: 'first\n\nsecond', labels: ['flaky'] },
    { number: 2, title: 'Flaky browser test: b', body: 'first\n\nShape: socket order', labels: ['flaky'] },
    { number: 3, title: 'Flaky browser test: c', body: 'first\n\nShape: unknown', labels: ['flaky'] },
  ];
  const { result, made } = run(t, ['backfill'], { data: { open } });
  assert.equal(result.status, 0, result.stderr);
  const patches = made.filter(call => call.includes('PATCH'));
  assert.equal(patches.length, 1);
  assert.equal(patches[0][3], `repos/o/r/issues/${open[0].number}`);
  assert.equal(bodyOf(patches[0]), 'first\n\nShape: unknown\n\nsecond');
  assert.match(result.stdout, /1 of 3 open flaky issues were given Shape: unknown/);
  assert.equal(run(t, ['backfill'], { data: { open: [{ ...open[0], body: bodyOf(patches[0]) }, open[1], open[2]] } }).made.filter(call => call.includes('PATCH')).length, 0, 'run again, it changes nothing');
});

const closeEvent = issue => ({ action: 'closed', issue: { number: issue.number, body: issue.body, closed_at: ago(0) } });

test('stamp writes the time of the close into the issue as it is now, with no commit for a close no merge made, and an issue with its shape unknown is left alone', t => {
  const closing = flakyIssue(3, 'several reads');
  const edited = { ...closing, body: `${closing.body}\n\nAn edit made after the event.`, state: 'open' };
  const { result, made } = run(t, ['stamp'], { event: closeEvent(closing), data: { single: { 3: edited } }, env: { GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567' } });
  assert.equal(result.status, 0, result.stderr);
  const patches = made.filter(call => call.includes('PATCH'));
  assert.equal(patches.length, 1);
  assert.equal(patches[0][3], `repos/o/r/issues/${closing.number}`);
  assert.match(bodyOf(patches[0]), /^Fix closed: \S+$/m, "a person's close names the time alone, never the default branch's tip (#3660)");
  assert.equal(made.filter(call => call.includes('repos/o/r/commits')).length, 0, 'and reads no commits');
  assert.match(bodyOf(patches[0]), /An edit made after the event\./, 'the issue is read again, so a later edit is kept');
  const unknown = flakyIssue(5, 'unknown');
  const none = run(t, ['stamp'], { event: closeEvent(unknown), data: { single: { 5: unknown } } });
  assert.equal(none.result.status, 0, none.result.stderr);
  assert.equal(none.made.filter(call => call.includes('PATCH')).length, 0);
});

/** The stamp the `stamp` command writes on #3529 for a close at `closedAt`, the job run on `tip`, or undefined for none. */
const stampRun = (t, { closedAt, tip, body, timeline = references, commits = commitsAt(tip) }) => {
  const issue = { ...flakyIssue(3529, 'render or timer'), ...(body ? { body } : {}) };
  const { result, made } = run(t, ['stamp'], { event: { action: 'closed', issue: { number: 3529, body: issue.body, closed_at: closedAt } }, data: { single: { 3529: issue }, timeline, commits }, env: { GITHUB_SHA: tip } });
  assert.equal(result.status, 0, result.stderr);
  return { body: bodyOf(made.find(call => call.includes('PATCH')) ?? []), made, stdout: result.stdout };
};

test('stamp names the merge that closed the issue, read from its timeline and the commits, not the tip it ran on (#3660)', t => {
  const first = stampRun(t, { closedAt: '2026-12-16T19:53:24Z', tip: TIP });
  assert.match(first.body, new RegExp(`^Fix closed: 2026-12-16T19:53:24Z at ${FIX} by #3552$`, 'm'));
  assert.ok(first.made.some(call => call.includes('repos/o/r/commits') && call.includes(`sha=${TIP}`)), 'the commits are read from the tip back');
  const second = stampRun(t, { closedAt: '2026-12-16T21:12:25Z', tip: SECOND, body: first.body });
  assert.match(second.body, new RegExp(`^Fix closed: 2026-12-16T21:12:25Z at ${SECOND} by #3586$`, 'm'), 'a close after a reopen names its own merge');
  assert.equal(second.body.match(/Fix closed:/g).length, 1);
  const late = stampRun(t, { closedAt: '2026-12-16T19:53:24Z', tip: TIP, body: second.body });
  assert.equal(late.body, undefined, 'the first close\'s event, come late, leaves the later stamp');
  assert.match(late.stdout, /a later close stamped it already/);
});

test('stamp names the time alone when the evidence is uncertain or cannot be read (#3660)', t => {
  const failed = stampRun(t, { closedAt: '2026-12-16T19:53:24Z', tip: TIP, timeline: 'fail' });
  assert.match(failed.body, /^Fix closed: 2026-12-16T19:53:24Z$/m, 'a timeline that cannot be read');
  assert.match(failed.stdout, /::warning::could not read which merge closed #3529/);
  assert.match(stampRun(t, { closedAt: '2026-12-16T19:53:24Z', tip: TIP, commits: 'fail' }).body, /^Fix closed: 2026-12-16T19:53:24Z$/m, 'commits that cannot be read');
  assert.match(stampRun(t, { closedAt: '2026-12-16T19:53:24Z', tip: TIP, commits: commitsAt(TIP).filter(commit => commit.sha !== FIX) }).body, /^Fix closed: 2026-12-16T19:53:24Z$/m, 'a merge whose commit is not found');
  assert.match(stampRun(t, { closedAt: '2026-12-16T19:53:24Z', tip: TIP, timeline: [...references, { number: 3602, repo: 'o/r', body: 'Fixes #3529', merged_at: '2026-12-16T19:53:20Z' }] }).body, /^Fix closed: 2026-12-16T19:53:24Z$/m, 'two pull requests that closed it');
});

// #3660, the replay the finding asks for: the ledger's recording from #2961 comment 7784233756, as it was written, its run
// commit varied for the controlled cases, held to the stamp the `stamp` command writes. GitHub's compare of each with the
// fix's merge, as it answers them: 20cc270e9 is behind d74e5f97f, 360bf31ea ahead of it.
test('the stamp writer and the recorder together: a run on the commit before the fix stays out, a run on the fix\'s merge or a later commit after the close reopens it (#3660)', async t => {
  const { entriesOf } = await import('../scripts/flaky-ledger.mjs');
  const { issuePlans } = await import('../scripts/flaky-record.mjs');
  const ledgerComment = readFileSync('tests/fixtures/flaky-ledger-7784233756.md', 'utf8');
  const [recording] = entriesOf(ledgerComment);
  assert.equal(recording.sha, BEFORE, 'the real recording ran on the commit before the fix');
  const compare = { [BEFORE]: false, [FIX]: true, [TIP]: true };
  const asked = [];
  const contains = (commit, sha) => { asked.push(commit); return compare[sha]; };
  const now = recording.at + 60 * 60 * 1000;
  const closed = body => ({ number: 3529, title: recording.title, body, state: 'closed', state_reason: 'completed', closed_at: '2026-12-16T19:53:24Z', labels: ['flaky'] });
  const plans = (body, sha) => issuePlans({ entries: [{ ...recording, sha }], issues: [closed(body)], now, contains });
  const { body } = stampRun(t, { closedAt: '2026-12-16T19:53:24Z', tip: TIP });
  assert.deepEqual(plans(body, BEFORE), [], 'the run begun before the fix stays out');
  assert.equal(plans(body, FIX)[0]?.reason, 'fix', "a run on the fix's own merge after the close counts");
  assert.equal(plans(body, TIP)[0]?.reason, 'fix', 'a run on a later commit after the close counts');
  assert.ok(asked.every(commit => commit === FIX), "each is held to the fix's merge, never the tip");
  // #3586's stamp, which named the tip the stamp ran on, hid the run on the fix's merge; read by its time alone, it hides none.
  const tipStamp = withStamp(flakyIssue(3529, 'render or timer').body, '2026-12-16T19:53:24Z').replace(/^(Fix closed: \S+)$/m, `$1 at ${TIP}`);
  for (const sha of [BEFORE, FIX, TIP]) assert.equal(plans(tipStamp, sha)[0]?.reason, 'fix', `a stamp naming only the tip counts ${sha.slice(0, 9)} by time`);
});

test('count opens one p0 design issue naming the three issues of a shape, and none for two', t => {
  const flaky = [flakyIssue(1, 'several reads', 6), flakyIssue(2, 'several reads', 2), flakyIssue(3, 'several reads', 0)];
  const { result, made } = run(t, ['count'], { data: { flaky } });
  assert.equal(result.status, 0, result.stderr);
  const opened = made.filter(call => call[1] === 'repos/o/r/issues' && call.some(arg => arg.startsWith('title=')));
  assert.equal(opened.length, 1, 'one design issue is opened');
  assert.deepEqual(opened[0].filter(arg => arg.startsWith('labels[]=')), ['labels[]=priority:p0']);
  for (const number of [1, 2, 3]) assert.match(bodyOf(opened[0]), new RegExp(`^- #${number} `, 'm'));
  const two = run(t, ['count'], { data: { flaky: flaky.slice(1) } });
  assert.equal(openedOf(two.made).length, 0);
});

test('count reads each stamped issue\'s recorder comments, and an issue whose test last failed before its shape\'s design issue closed opens none', t => {
  const flaky = [flakyIssue(1, 'several reads', 1), flakyIssue(2, 'several reads', 1), flakyIssue(3, 'several reads', 0)];
  const design = { number: 50, state: 'closed', state_reason: 'completed', closed_at: ago(3), labels: ['priority:p0'], body: designIssue('several reads', [{ number: 9, title: 'x', body: '' }]).body };
  const recorded = days => [{ body: 'Passed only on its retry at abc ([run](u)):', created_at: ago(days), login: 'github-actions[bot]' }];
  const old = run(t, ['count'], { data: { flaky, designs: [design], comments: { 1: recorded(5), 2: recorded(4), 3: recorded(6) } } });
  assert.equal(old.result.status, 0, old.result.stderr);
  assert.deepEqual(old.made.filter(call => call[1]?.endsWith('/comments') && call.includes('--paginate')).map(call => call[1]), [1, 2, 3].map(number => `repos/o/r/issues/${number}/comments`));
  assert.equal(openedOf(old.made).length, 0, 'their tests last failed before the design issue closed');
  const fresh = run(t, ['count'], { data: { flaky, designs: [design], comments: { 1: recorded(2), 2: recorded(1.5), 3: recorded(1) } } });
  const opened = openedOf(fresh.made);
  assert.equal(opened.length, 1, 'three that failed after it open the next');
  assert.match(bodyOf(opened[0]), /^- #1 .*\(last failed \d{4}-\d\d-\d\d, fix closed \d{4}-\d\d-\d\d\)$/m);
});

// CodeRabbit's review of #3105 (#2927): a count that never read an issue's comments cannot date it, and a stamp could clear the
// design-close cutoff on evidence the count never read. That issue sits out the count, and the count goes on for every other.
test('count goes on when one issue\'s comments cannot be read: that issue sits out the count', t => {
  const flaky = [flakyIssue(1, 'several reads', 1), flakyIssue(2, 'several reads', 1), flakyIssue(3, 'several reads', 0)];
  const recorded = days => [{ body: 'Passed only on its retry at abc ([run](u)):', created_at: ago(days), login: 'github-actions[bot]' }];
  const { result, made } = run(t, ['count'], { data: { flaky, comments: { 1: recorded(2), 2: 'fail', 3: recorded(1) } } });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /::warning::could not read the comments of #2, so it sits out this count/);
  assert.equal(openedOf(made).length, 0, 'two read issues are not three');
  const four = run(t, ['count'], { data: { flaky: [...flaky, flakyIssue(4, 'several reads', 0)], comments: { 1: recorded(2), 2: 'fail', 3: recorded(1), 4: recorded(1) } } });
  const opened = openedOf(four.made);
  assert.equal(opened.length, 1, 'the count goes on for the others');
  assert.doesNotMatch(bodyOf(opened[0]), /^- #2 /m);
});

// #3113: a retry the recorder wrote to the ledger but could not comment on its issue still dates that issue.
test('count reads the flaky test ledger, and a retry the ledger holds after the design issue closed keeps its issue counted', t => {
  const flaky = [flakyIssue(1, 'several reads', 1), flakyIssue(2, 'several reads', 1), flakyIssue(3, 'several reads', 0)];
  const design = { number: 50, state: 'closed', state_reason: 'completed', closed_at: ago(3), labels: ['priority:p0'], body: designIssue('several reads', [{ number: 9, title: 'x', body: '' }]).body };
  const recorded = days => [{ body: 'Passed only on its retry at abc ([run](u)):', created_at: ago(days), login: 'github-actions[bot]' }];
  const comments = { 1: recorded(5), 2: recorded(4), 3: recorded(6) };
  assert.equal(openedOf(run(t, ['count'], { data: { flaky, designs: [design], comments } }).made).length, 0, 'by their comments, all three failed before it closed');
  const entries = ledgerEntries(flaky.map(issue => ({ name: issue.title.replace(/^Flaky browser test: /, ''), where: 'a.spec.ts:1', shards: [{ shard: '1', failure: 'boom' }] })), { sha: 'abc', runUrl: 'https://run/1', at: now - 2 * DAY });
  assert.equal(entries[0].title, issueTitle('a.spec.ts › test 1'));
  const ledger = { 7: ledgerComments(entries).map(body => ({ body, created_at: ago(2), login: 'github-actions[bot]' })) };
  const { result, made } = run(t, ['count'], { data: { flaky, designs: [design], comments: { ...comments, ...ledger }, ledgers: [{ number: 7, comments: 1, updated_at: ago(2) }] } });
  assert.equal(result.status, 0, result.stderr);
  const opened = openedOf(made);
  assert.equal(opened.length, 1, 'the ledger holds a retry of each after it closed');
  for (const number of [1, 2, 3]) assert.match(bodyOf(opened[0]), new RegExp(`^- #${number} .*last failed`, 'm'));
});

// #3179 (CodeRabbit's review of #3165): a reopened issue whose fix did not hold is dated by the ledger's newest retry of its
// test, though its stamp is older than the window.
test('count dates an issue stamped longer ago by a retry the ledger holds inside the window', t => {
  const flaky = [flakyIssue(31, 'CI', 20, { state: 'open' }), flakyIssue(32, 'CI', 1), flakyIssue(33, 'CI', 0)];
  assert.equal(openedOf(run(t, ['count'], { data: { flaky } }).made).length, 0, 'by its stamp alone, #31 is outside the 14 days');
  const entries = ledgerEntries([{ name: 'a.spec.ts › test 31', where: 'a.spec.ts:1', shards: [{ shard: '1', failure: 'boom' }] }], { sha: 'abc', runUrl: 'https://run/1', at: now - DAY });
  const ledger = { 7: ledgerComments(entries).map(body => ({ body, created_at: ago(1), login: 'github-actions[bot]' })) };
  const { result, made } = run(t, ['count'], { data: { flaky, comments: ledger, ledgers: [{ number: 7, comments: 1, updated_at: ago(1) }] } });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(made.some(call => call[1] === 'repos/o/r/issues/31/comments' && call.includes('--paginate')), "#31's comments are read");
  const opened = openedOf(made);
  assert.equal(opened.length, 1, 'the retry inside the window counts #31');
  assert.match(bodyOf(opened[0]), /^- #31 /m);
});

// #3179 (CodeRabbit's review of #3165): an issue closed as a duplicate gives its test to the one it duplicates, so it sits
// out and one problem is one vote.
test('count leaves out an issue closed as a duplicate: the issue it duplicates holds its test', t => {
  const recorded = days => [{ body: 'Passed only on its retry at abc ([run](u)):', created_at: ago(days), login: 'github-actions[bot]' }];
  const flaky = [flakyIssue(1, 'several reads', 1), flakyIssue(2, 'several reads', 1, { state_reason: 'duplicate' }), flakyIssue(3, 'several reads', 1)];
  const comments = { 1: recorded(1), 2: recorded(1), 3: recorded(1), 4: recorded(1) };
  const three = run(t, ['count'], { data: { flaky, comments } });
  assert.equal(three.result.status, 0, three.result.stderr);
  assert.equal(openedOf(three.made).length, 0, 'two issues and a duplicate are not three');
  const duplicate = flaky[1].number;
  assert.ok(!three.made.some(call => call[1] === `repos/o/r/issues/${duplicate}/comments`), 'the duplicate is not read');
  const opened = openedOf(run(t, ['count'], { data: { flaky: [...flaky, flakyIssue(4, 'several reads', 1)], comments } }).made);
  assert.equal(opened.length, 1, 'a fourth makes three');
  assert.doesNotMatch(bodyOf(opened[0]), /^- #2 /m);
});

test('count adds a fourth issue to the open design issue with one comment and opens none, whichever priority triage gave it', t => {
  const three = [flakyIssue(1, 'test wait', 6), flakyIssue(2, 'test wait', 4), flakyIssue(3, 'test wait', 2)];
  const design = { number: 50, title: 'design', state: 'open', labels: ['priority:p1'], body: designIssue('test wait', three).body };
  const flaky = [...three, flakyIssue(4, 'test wait', 0)];
  for (const where of ['designs', 'designsP1']) {
    const { result, made } = run(t, ['count'], { data: { flaky, [where]: [design] } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(openedOf(made).length, 0, 'no other issue is opened');
    const patches = made.filter(call => call.includes('PATCH'));
    assert.deepEqual(patches.map(call => call[3]), ['repos/o/r/issues/50']);
    assert.match(bodyOf(patches[0]), /^- #4 /m);
    assert.match(bodyOf(made.find(call => call[1] === 'repos/o/r/issues/50/comments')), /#4 was closed with Shape: test wait/);
  }
});

test('the set command writes the shape into the issue and refuses a name that is no shape or an issue that is no flaky issue', t => {
  const single = { 10: { ...flakyIssue(10, 'unknown'), state: 'open' }, 20: { ...flakyIssue(20, 'unknown'), labels: ['bug'] } };
  const ok = run(t, ['set', '10', 'test wait'], { data: { single } });
  assert.equal(ok.result.status, 0, ok.result.stderr);
  assert.match(bodyOf(ok.made.find(call => call.includes('PATCH'))), /^Shape: test wait$/m);
  assert.notEqual(run(t, ['set', '10', 'races'], { data: { single } }).result.status, 0);
  assert.notEqual(run(t, ['set', '20', 'CI'], { data: { single } }).result.status, 0);
});

// ---- the workflow and the check ----

const workflow = load(readFileSync('.github/workflows/flaky-shape.yml', 'utf8'));
const condition = payload => {
  const source = workflow.jobs.stamp.if.replace(/^\$\{\{\s*|\s*\}\}$/g, '').replace('github.event.issue.labels.*.name', 'github.event.issue.labels.map(label => label.name)');
  return new Function('github', 'contains', `return ${source};`)({ event_name: 'issues', ...payload }, (list, item) => list.includes(item));
};
const closed = ({ labels = ['flaky'], reason = 'completed', sender = 'omar' } = {}) => ({ event: { sender: { login: sender }, issue: { state_reason: reason, labels: labels.map(name => ({ name })) } } });

test('the stamp runs for a flaky issue a person closed as completed, and not for a duplicate, a not-planned close, another issue or CI\'s own close', () => {
  assert.equal(condition(closed()), true);
  assert.equal(condition(closed({ reason: 'duplicate' })), false);
  assert.equal(condition(closed({ reason: 'not_planned' })), false);
  assert.equal(condition(closed({ labels: ['bug'] })), false);
  assert.equal(condition(closed({ sender: 'github-actions[bot]' })), false);
});

test('the workflow stamps with no lock, counts one at a time after it, runs the backfill on a push that changes the script and on demand, and writes issues only', () => {
  assert.deepEqual(workflow.permissions, { contents: 'read', issues: 'write' });
  assert.equal(workflow.concurrency, undefined, 'a workflow-level group would hold every issue close of the repository');
  assert.equal(workflow.jobs.stamp.concurrency, undefined);
  assert.equal(workflow.jobs.count.needs, 'stamp');
  assert.equal(workflow.jobs.count.concurrency['cancel-in-progress'], false);
  assert.deepEqual(workflow.on.issues, { types: ['closed'] });
  assert.deepEqual(workflow.on.push, { branches: ['main'], paths: ['scripts/flaky-shape.mjs'] });
  assert.ok('workflow_dispatch' in workflow.on);
  assert.match(workflow.jobs.backfill.if, /github\.event_name != 'issues'/);
});

test('`check` runs the shape check on a pull request, and may read issues', () => {
  const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const step = ci.jobs.check.steps.find(item => item.run === 'node scripts/flaky-shape.mjs check-pr');
  assert.ok(step, 'a step runs check-pr');
  assert.match(step.if, /github\.event_name == 'pull_request'/);
  assert.equal(step.env.PR_BODY, '${{ github.event.pull_request.body }}');
  assert.equal(ci.jobs.check.permissions.issues, 'read');
});
