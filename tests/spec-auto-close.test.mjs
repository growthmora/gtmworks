import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { decide, run } from '../scripts/spec-auto-close.mjs';

// #2548: a spec closes by itself when its last ticket closes, and reopens when one reopens. `decide` is the whole
// decision; `run` climbs from a ticket to its spec and its map with a recording `gh` in place of GitHub, so the reads
// and writes are proved without a live issue (an `issues` workflow runs from the default branch, so the live run
// follows the merge).
const parent = (state, completed, total) => ({ number: 100, state, sub_issues_summary: { completed, total, percent_completed: 0 } });

test('an open parent with every sub-issue closed closes', () => {
  assert.equal(decide({ event: 'closed', parent: parent('open', 7, 7) }), 'close');
});

test('a parent with a sub-issue still open, or with none, is left alone', () => {
  assert.equal(decide({ event: 'closed', parent: parent('open', 6, 7) }), 'nothing');
  assert.equal(decide({ event: 'closed', parent: parent('open', 0, 0) }), 'nothing');
  assert.equal(decide({ event: 'closed', parent: { number: 100, state: 'open' } }), 'nothing', 'no summary is no proof');
});

test('a parent already closed is left alone when a ticket closes', () => {
  assert.equal(decide({ event: 'closed', parent: parent('closed', 7, 7) }), 'nothing');
});

test('a reopened ticket under a closed parent reopens it, and under an open parent does nothing', () => {
  assert.equal(decide({ event: 'reopened', parent: parent('closed', 6, 7) }), 'reopen');
  assert.equal(decide({ event: 'reopened', parent: parent('open', 6, 7) }), 'nothing');
});

test('an issue with no parent, and an event that is neither a close nor a reopen, do nothing', () => {
  assert.equal(decide({ event: 'closed', parent: null }), 'nothing');
  assert.equal(decide({ event: 'reopened', parent: null }), 'nothing');
  assert.equal(decide({ event: 'edited', parent: parent('open', 7, 7) }), 'nothing');
});

// A fake GitHub: issues by number, each with its parent's number; `gh` answers the calls `run` makes and records them.
const fakeGithub = (issues, { fail = [] } = {}) => {
  const calls = [];
  const summaryOf = number => {
    const children = Object.values(issues).filter(issue => issue.parent === number);
    return { total: children.length, completed: children.filter(issue => issue.state === 'closed').length, percent_completed: 0 };
  };
  const gh = args => {
    calls.push(args);
    const line = args.join(' ');
    if (fail.some(pattern => line === pattern || line.startsWith(`${pattern} `))) throw Object.assign(new Error('boom'), { stderr: 'HTTP 502 boom' });
    const parentRead = line.match(/^api repos\/o\/r\/issues\/(\d+)\/parent$/);
    if (parentRead) {
      const parentNumber = issues[parentRead[1]].parent;
      if (!parentNumber) throw Object.assign(new Error('gh: No parent issue found (HTTP 404)'), { stderr: 'gh: No parent issue found (HTTP 404)' });
      return JSON.stringify({ number: parentNumber, repository_url: issues[parentNumber].repository_url ?? 'https://api.github.com/repos/o/r', state: issues[parentNumber].state, sub_issues_summary: summaryOf(parentNumber) });
    }
    const read = line.match(/^api repos\/o\/r\/issues\/(\d+)$/);
    if (read) return JSON.stringify({ number: Number(read[1]), state: issues[read[1]].state, sub_issues_summary: summaryOf(Number(read[1])) });
    const write = line.match(/^api --method PATCH repos\/o\/r\/issues\/(\d+) /);
    if (write) { issues[write[1]].state = args.includes('state=closed') ? 'closed' : 'open'; return '{}'; }
    if (/^api --method POST repos\/o\/r\/issues\/\d+\/comments /.test(line)) return '{}';
    throw new Error(`unexpected call: ${line}`);
  };
  return { gh, calls };
};
const bodies = calls => calls.filter(call => call.includes('POST')).map(call => ({ to: call[3], body: call.find(arg => arg.startsWith('body=')) }));
const reads = calls => calls.filter(call => !call.includes('--method'));
// The settle wait, recorded instead of slept.
const waited = [];
const wait = async ms => { waited.push(ms); };
const quiet = t => t.mock.method(console, 'log', () => {});
const warnings = log => log.mock.calls.map(call => call.arguments[0]).filter(line => line.startsWith('::warning::'));

// A map (110) holds a spec (120), which holds tickets 131 and 132.
const tree = () => ({ 110: { state: 'open' }, 120: { state: 'open', parent: 110 }, 131: { state: 'closed', parent: 120 }, 132: { state: 'closed', parent: 120 } });

test('the last ticket closing closes its spec with a comment naming the count and the ticket, then the map above it in the same run', async t => {
  quiet(t);
  const issues = tree();
  const { gh, calls } = fakeGithub(issues);
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(issues[120].state, 'closed');
  assert.equal(issues[110].state, 'closed', 'a close made with GITHUB_TOKEN starts no workflow, so the run climbs');
  const [spec, map] = bodies(calls);
  assert.equal(spec.to, 'repos/o/r/issues/120/comments');
  assert.match(spec.body, /\(2 of 2\)/);
  assert.match(spec.body, /#132/);
  assert.match(map.body, /\(1 of 1\)/);
  assert.match(map.body, /#120/);
  assert.ok(calls.some(call => call.includes('state=closed') && call.includes('state_reason=completed')));
});

test('the run reads the parent once and the issue once per level, and nothing else', async t => {
  quiet(t);
  const { gh, calls } = fakeGithub(tree());
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.deepEqual(reads(calls).map(call => call[1]), [
    'repos/o/r/issues/132/parent', 'repos/o/r/issues/120',
    'repos/o/r/issues/120/parent', 'repos/o/r/issues/110',
    'repos/o/r/issues/110/parent',
  ], 'two levels of two reads, then the map\'s own parent read finds none');
});

test('each level waits for the parent\'s summary to count the close before it reads it, and a level with no read waits for nothing', async t => {
  quiet(t);
  waited.length = 0;
  const { gh } = fakeGithub(tree());
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.deepEqual(waited, [10000, 10000], 'GitHub counts a close into the summary about 3 s late (measured on throwaway issues)');
  waited.length = 0;
  await run({ event: 'reopened', ticket: 132, repository: 'o/r', gh: fakeGithub({ ...tree(), 120: { state: 'closed', parent: 110 } }).gh, wait, settleMs: 10000 });
  assert.deepEqual(waited, [], 'a reopen reads no summary');
});

test('a ticket closing while a sibling is still open changes nothing and makes one read', async t => {
  quiet(t);
  const issues = tree();
  issues[131].state = 'open';
  const { gh, calls } = fakeGithub(issues);
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(issues[120].state, 'open');
  assert.equal(calls.length, 2, 'the parent read and the issue read, no write');
});

test('a ticket closing under a spec already closed passes through it and closes the map above if that is complete, which finishes a climb that failed there (#2606)', async t => {
  quiet(t);
  const issues = tree();
  issues[120].state = 'closed';
  const { gh, calls } = fakeGithub(issues);
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(issues[110].state, 'closed');
  assert.deepEqual(reads(calls).map(call => call[1]), ['repos/o/r/issues/132/parent', 'repos/o/r/issues/120/parent', 'repos/o/r/issues/110', 'repos/o/r/issues/110/parent'], 'no issue read of the closed spec');
});

test('a ticket closing under a closed spec whose map still holds an open spec leaves the map open', async t => {
  quiet(t);
  const issues = { ...tree(), 121: { state: 'open', parent: 110 } };
  issues[120].state = 'closed';
  const { gh } = fakeGithub(issues);
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(issues[110].state, 'open');
});

test('a reopened ticket under an open spec passes through it, so a map left closed over it is reopened (#2606)', async t => {
  quiet(t);
  const issues = tree();
  issues[110].state = 'closed';
  issues[132].state = 'open';
  const { gh, calls } = fakeGithub(issues);
  await run({ event: 'reopened', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(issues[110].state, 'open');
  assert.match(bodies(calls)[0].body, /#120 was reopened/);
});

test('a parent of another repository is left alone with a warning, whatever its number (#2606)', async t => {
  const log = t.mock.method(console, 'log', () => {});
  const issues = tree();
  issues[120].repository_url = 'https://api.github.com/repos/o/other';
  issues[120].state = 'open';
  const { gh, calls } = fakeGithub(issues);
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(calls.length, 1, 'the parent read alone: no further read and no write');
  assert.match(warnings(log)[0], /^::warning::the parent of #132 is #120 of https:\/\/api.github.com\/repos\/o\/other, not of o\/r/);
});

test('a parent read that fails for another reason than no parent writes a warning', async t => {
  const log = t.mock.method(console, 'log', () => {});
  await run({ event: 'closed', ticket: 15, repository: 'o/r', gh: () => { throw Object.assign(new Error('gh: Not Found (HTTP 404)'), { stderr: 'gh: Not Found (HTTP 404)' }); }, wait, settleMs: 10000 });
  assert.match(warnings(log)[0], /^::warning::could not read the parent of #15/);
});

test('every call is written to the log, so a run shows its own reads', async t => {
  const log = t.mock.method(console, 'log', () => {});
  const { gh } = fakeGithub(tree());
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  const lines = log.mock.calls.map(call => call.arguments[0]);
  assert.ok(lines.includes('gh api repos/o/r/issues/132/parent'));
  assert.ok(lines.includes('gh api repos/o/r/issues/120'));
});

test('an issue with no parent makes one read and no write', async t => {
  quiet(t);
  const { gh, calls } = fakeGithub({ 15: { state: 'closed' } });
  await run({ event: 'closed', ticket: 15, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(calls.length, 1);
});

test('a reopened ticket reopens its closed spec and the closed map above it, naming the ticket', async t => {
  quiet(t);
  const issues = tree();
  issues[110].state = 'closed';
  issues[120].state = 'closed';
  issues[132].state = 'open';
  const { gh, calls } = fakeGithub(issues);
  await run({ event: 'reopened', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(issues[120].state, 'open');
  assert.equal(issues[110].state, 'open');
  const [spec, map] = bodies(calls);
  assert.match(spec.body, /#132 was reopened/);
  assert.match(map.body, /#120 was reopened/);
  assert.deepEqual(reads(calls).map(call => call[1]), ['repos/o/r/issues/132/parent', 'repos/o/r/issues/120/parent', 'repos/o/r/issues/110/parent'], 'the parent read says the state: no second read');
});

test('a reopened ticket under an open spec under an open map changes nothing and reads only the parents', async t => {
  quiet(t);
  const { gh, calls } = fakeGithub(tree());
  await run({ event: 'reopened', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.deepEqual(calls.map(call => call[1]), ['repos/o/r/issues/132/parent', 'repos/o/r/issues/120/parent', 'repos/o/r/issues/110/parent']);
});

test('a failed read writes a warning and stops without throwing', async t => {
  const log = t.mock.method(console, 'log', () => {});
  const issues = tree();
  const { gh } = fakeGithub(issues, { fail: ['api repos/o/r/issues/120'] });
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(issues[120].state, 'open');
  assert.match(warnings(log)[0], /^::warning::could not read #120/);
});

test('a failed close writes a warning, ends the climb and leaves the map for the next close', async t => {
  const log = t.mock.method(console, 'log', () => {});
  const issues = tree();
  const { gh, calls } = fakeGithub(issues, { fail: ['api --method PATCH repos/o/r/issues/120'] });
  await assert.doesNotReject(() => run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 }));
  assert.equal(issues[120].state, 'open');
  assert.equal(issues[110].state, 'open');
  assert.match(warnings(log)[0], /^::warning::could not close #120/);
  assert.equal(bodies(calls).length, 0, 'a parent that did not close is not told it did');
});

test('a failed comment still lets the close happen', async t => {
  quiet(t);
  const issues = tree();
  const { gh } = fakeGithub(issues, { fail: ['api --method POST repos/o/r/issues/120/comments'] });
  await run({ event: 'closed', ticket: 132, repository: 'o/r', gh, wait, settleMs: 10000 });
  assert.equal(issues[120].state, 'closed');
});

test('the workflow runs on closed and reopened, asks for issues write and contents read, and checks out the one script', () => {
  const workflow = load(readFileSync('.github/workflows/spec-auto-close.yml', 'utf8'));
  assert.deepEqual(workflow.on, { issues: { types: ['closed', 'reopened'] } });
  assert.deepEqual(workflow.permissions, { contents: 'read', issues: 'write' });
  const steps = workflow.jobs.climb.steps;
  assert.equal(steps[0].with['sparse-checkout'], 'scripts/spec-auto-close.mjs');
  assert.equal(steps[1].run, 'node scripts/spec-auto-close.mjs');
});

test('the script run as the workflow runs it reads the event file and calls gh', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-spec-auto-close-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'bin'));
  writeFileSync(join(folder, 'bin', 'gh'), '#!/usr/bin/env bash\necho "$*" >> "$CALLS"\necho "gh: No parent issue found (HTTP 404)" >&2\nexit 1\n');
  chmodSync(join(folder, 'bin', 'gh'), 0o755);
  writeFileSync(join(folder, 'event.json'), JSON.stringify({ action: 'closed', issue: { number: 107 } }));
  const result = spawnSync('node', ['scripts/spec-auto-close.mjs'], {
    encoding: 'utf8',
    env: { PATH: `${join(folder, 'bin')}:${process.env.PATH}`, CALLS: join(folder, 'calls'), GITHUB_EVENT_PATH: join(folder, 'event.json'), GITHUB_REPOSITORY: 'o/r' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(folder, 'calls'), 'utf8').trim(), 'api repos/o/r/issues/107/parent');
});
