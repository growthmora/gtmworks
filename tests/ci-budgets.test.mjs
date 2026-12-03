import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

// Every job of the full check has a time limit near its budget (#410), so a job that slows down turns the pull request
// that slowed it red. The limits below are one table on purpose: each is one and a half times the minutes measured on
// run 44636876755, the first run with every other ticket of spec #401, kept between 3 and 12 minutes. Raising a limit
// means changing its row here in the same diff, where the reviewer sees it.
const budgets = {
  changes: { limit: 3, measured: 0.2 },
  fast: { limit: 7, measured: 4.4 }, // run 45665003628, as the suite grew; cancelled at 5.2 min on run 45626470767 (#755)
  image: { limit: 12, measured: 9.9 }, // the work sandbox image built again for a sandbox/ change, run 45664486098 (#755)
  database: { limit: 4, measured: 2.1 },
  integration: { limit: 12, measured: 11.6 }, // its slowest of eight shards, run 45664486098, before #755 measured the split again (10.0 of seven on run 45088411177, #653)
  install: { limit: 12, measured: 10.0 }, // its slowest area, updater, run 44967491326, once #553 split agents and backup (from 11.3 min, backup)
  // One lane's stack, one build and the one chat-open test, with the machine to itself (#421). The first estimate for
  // the run that starts it; the job says its measured minutes in the pull request that adds it.
  'chat-open': { limit: 8, measured: 5 },
  // The cloud walk with the stack it brings up (#1221), measured on the run its comment in the workflow names.
  'cloud-verify': { limit: 6, measured: 3.4, run: 46774449606 },
  check: { limit: 3, measured: 0.1 },
};
const MAX = 12;
// What the full check runs. `budgets` and `install-measure` are not part of it: they run on main and on a manual run.
// `supabase-images` is not part of it either: it only warms a cache, never fails a run, and after a cache-key change it
// pulls every Supabase image, so its limit is not one of the check's.
const fullCheck = ['changes', 'fast', 'image', 'database', 'integration', 'chat-open', 'cloud-verify', 'install', 'check'];

const text = readFileSync('.github/workflows/ci.yml', 'utf8');
const { jobs } = load(text);

test('the budget table covers the jobs of the full check, and check needs only jobs it covers', () => {
  assert.deepEqual(Object.keys(budgets).sort(), [...fullCheck].sort());
  for (const name of [...(jobs.check.needs ?? []), 'check']) assert.ok(budgets[name], `${name} has a budget`);
});

test('every job of the full check has its limit, at most 12 minutes and near its measured minutes', () => {
  for (const [name, { limit, measured }] of Object.entries(budgets)) {
    assert.ok(jobs[name], `${name} is a job of the full check`);
    assert.equal(jobs[name]['timeout-minutes'], limit, `${name} carries its budget`);
    assert.ok(limit <= MAX, `${name} is at most ${MAX} minutes`);
    assert.equal(limit, Math.min(MAX, Math.max(3, Math.ceil(measured * 1.5))), `${name}: one and a half times its measured minutes, kept between 3 and 12`);
  }
});

// A limit set from a measured run names that run beside the limit in the workflow (#1221): the comment just above the
// job's `timeout-minutes` says the minutes measured and the run they were measured on.
test('a job whose budget names its measured run carries that run and its minutes beside its limit', () => {
  for (const [name, { limit, measured, run }] of Object.entries(budgets)) {
    if (run === undefined) continue;
    const start = text.indexOf(`\n  ${name}:\n`);
    assert.ok(start >= 0, `${name} is a job`);
    const comment = text.slice(start, text.indexOf(`timeout-minutes: ${limit}\n`, start)).split('\n').filter(line => /^\s+#/.test(line)).join(' ');
    assert.match(comment, new RegExp(`\\b${measured} min measured on run ${run}\\b`), `${name} names its measured run`);
    assert.match(String(run), /^\d{11}$/, `${name}: a run of this repository's CI`);
  }
});

test('the Supabase images cache job is no part of the full check: it never fails a run, so its limit is its own', () => {
  const images = jobs['supabase-images'];
  assert.equal(images['continue-on-error'], true, 'it cannot fail a run');
  assert.equal(fullCheck.includes('supabase-images'), false, 'check does not wait for it');
  assert.equal(jobs.check.needs.includes('supabase-images'), false, 'the required check needs no cache job');
  // A cache-key change pulls every image, so 3 minutes would time it out and its cache would never be saved.
  assert.equal(images['timeout-minutes'], 15, 'a key change has time to pull and save every image');
});


// #1222: CI is described in one place, docs/testing.md, and a number the workflow sets is written only in the workflow,
// beside the run it was measured on. The places that describe CI copy no time limit and no shard count.
test('no document that describes CI copies a time limit or the shard count the workflow sets', () => {
  const docs = ['docs/testing.md', 'docs/agents/checks.md', 'docs/agents/cloud-verify.md', 'AGENTS.md'];
  const shards = jobs.integration.strategy.matrix.shard.length;
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  for (const path of docs) {
    const doc = readFileSync(path, 'utf8');
    assert.doesNotMatch(doc, /^\|\s*Job\s*\|.*\|\s*Limit\s*\|$/m, `${path} keeps no table of time limits`);
    assert.doesNotMatch(doc, /timeout-minutes/, `${path} names no job's timeout`);
    assert.doesNotMatch(doc.replace(/\ball (?=\w+ shards)/gi, ''), new RegExp(`--shard=[^\\s\`]*/${shards}\\b|\\b(${[shards, words[shards]].filter(Boolean).join('|')}) shards\\b`, 'i'), `${path} copies no shard count`);
    for (const [name, job] of Object.entries(jobs)) {
      const limit = job['timeout-minutes'];
      if (limit === undefined) continue;
      assert.doesNotMatch(doc.replace(/\ball (?=\w+ shards)/gi, ''), new RegExp(`\`${name}\`[^\\n.]*?\\b${limit} min`), `${path} copies ${name}'s limit`);
    }
  }
  // The workflow's header and the other two places point at the one description.
  assert.match(text.split('\nname: CI\n')[0], /docs\/testing\.md, "What runs when"/);
  for (const path of ['docs/agents/checks.md', 'docs/agents/cloud-verify.md']) assert.match(readFileSync(path, 'utf8'), /`docs\/testing\.md`, "What runs when"/, path);
});
