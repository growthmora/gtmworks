import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';

// #2892: a pull request that changes the Plan board contract without raising the Add-on's version merged green, and every
// Release run refused afterwards (#2888). A step of the required `check` now fails it: the diff against the base it was
// tested on touches addons/plan-board/contract.mjs while addons/plan-board/package.json's version is still the newest
// plan-board-v* tag's. Each case is a repository of its own whose `origin` holds the tags, as the check job's checkout has.
const script = resolve('scripts/check-plan-board-version.mjs');

const repository = ({ tags = ['0.2.0'], version = '0.2.0' } = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'plan-board-version-'));
  const origin = join(root, 'origin.git');
  const work = join(root, 'work');
  const git = (...args) => execFileSync('git', args, { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  execFileSync('git', ['init', '-q', '--bare', origin]);
  mkdirSync(join(work, 'addons/plan-board'), { recursive: true });
  git('init', '-q');
  git('config', 'user.email', 'ci@example.invalid');
  git('config', 'user.name', 'ci');
  git('remote', 'add', 'origin', origin);
  const write = (file, text) => writeFileSync(join(work, file), text);
  const commit = message => { git('add', '-A'); git('commit', '-q', '-m', message); };
  write('addons/plan-board/contract.mjs', 'export const contract = 1;\n');
  write('addons/plan-board/package.json', JSON.stringify({ name: 'gtmworks-plan-board', version }, null, 1));
  write('README.md', 'gtmworks\n');
  commit('base');
  for (const tag of tags) git('tag', `plan-board-v${tag}`);
  if (tags.length) git('push', '-q', 'origin', '--tags');
  return {
    root,
    write,
    commit,
    raise: next => write('addons/plan-board/package.json', JSON.stringify({ name: 'gtmworks-plan-board', version: next }, null, 1)),
    check: (...args) => spawnSync(process.execPath, [script, ...args], { cwd: work, encoding: 'utf8', env: { PATH: process.env.PATH } }),
  };
};

const withRepository = (options, body) => {
  const repo = repository(options);
  try { body(repo); } finally { rmSync(repo.root, { recursive: true, force: true }); }
};

test('a diff touching contract.mjs with the Add-on version unchanged fails, naming the two files to raise', () => {
  withRepository({}, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.commit('change the contract');
    const result = repo.check();
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /addons\/plan-board\/contract\.mjs/);
    assert.match(result.stderr, /0\.2\.0/);
    assert.match(result.stderr, /plan-board-v0\.2\.0/);
    assert.match(result.stderr, /raise the Add-on's version past 0\.2\.0 in addons\/plan-board\/package\.json and lib\/addons\.mjs/i);
  });
});

test('the same diff with the Add-on version raised passes', () => {
  withRepository({}, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.raise('0.3.0');
    repo.commit('change the contract and raise the Add-on');
    const result = repo.check();
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

test('a diff that leaves contract.mjs alone passes with the version unchanged', () => {
  withRepository({}, repo => {
    repo.write('README.md', 'gtmworks, changed\n');
    repo.commit('change the readme');
    assert.equal(repo.check().status, 0);
  });
});

test('a version any tag already published fails, the newest or an older one, and the message names the newest', () => {
  withRepository({ tags: ['0.9.0', '0.10.0'], version: '0.9.0' }, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.commit('change the contract');
    const result = repo.check();
    assert.equal(result.status, 1, "0.9.0's image was built from an older contract too");
    assert.match(result.stderr, /plan-board-v0\.9\.0 already published \(the newest is plan-board-v0\.10\.0\)/);
    assert.match(result.stderr, /past 0\.10\.0/, 'the highest version, not the last in name order');
  });
  withRepository({ tags: ['0.9.0', '0.10.0'], version: '0.10.0' }, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.raise('0.11.0');
    repo.commit('change the contract and raise the Add-on past 0.10.0');
    assert.equal(repo.check().status, 0);
  });
});

test('a version below the newest tag fails even with no tag of its own', () => {
  withRepository({ tags: ['0.2.0', '0.10.0'], version: '0.3.0' }, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.commit('change the contract');
    const result = repo.check();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /not past the newest tag \(the newest is plan-board-v0\.10\.0\)/);
  });
});

test("a change that puts back the contract its version's tag published passes: a rollback clears a mismatch", () => {
  withRepository({}, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.commit('a contract change merged without a raise, as in #2888');
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 1;\n');
    repo.commit('roll the contract back to what plan-board-v0.2.0 published');
    const result = repo.check();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /back to what plan-board-v0\.2\.0 published/);
  });
});

// #2899: between a pull request that raises the version and Hermes tagging it on that merge commit, a second contract
// change under the same untagged version passed, and the tag's image would then hold another contract than main's. A
// change to the contract must raise the version itself: past the newest tag and past the version on its base.
test('a contract change under a version the base already raised but no tag published yet fails; raising it again passes', () => {
  withRepository({}, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.raise('0.3.0');
    repo.commit('the first pull request raises the Add-on to 0.3.0, not tagged yet');
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 3;\n');
    repo.commit('a second pull request changes the contract under the untagged 0.3.0');
    const result = repo.check();
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /0\.3\.0, which the base already raised to and plan-board-v0\.3\.0 will publish from its merge commit/);
    assert.match(result.stderr, /raise the Add-on's version past 0\.3\.0/i);
  });
  withRepository({}, repo => {
    repo.raise('0.3.0');
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.commit('the first pull request');
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 3;\n');
    repo.raise('0.4.0');
    repo.commit('the second pull request changes the contract and raises again');
    const result = repo.check();
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

test('the file it watches is the one the Release pair gate compares', () => {
  const pair = readFileSync('scripts/check-plan-board-pair.mjs', 'utf8');
  const own = readFileSync(script, 'utf8');
  assert.deepEqual([...pair.matchAll(/addons\/plan-board\/[\w.]+\.mjs/g)].map(m => m[0]).filter((v, i, a) => a.indexOf(v) === i), ['addons/plan-board/contract.mjs']);
  assert.match(own, /const paired = \['addons\/plan-board\/contract\.mjs'\];/);
});

test('with no tag published yet there is no image to pair with, and a tag list it cannot read fails rather than passing blind', () => {
  withRepository({ tags: [] }, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.commit('change the contract');
    assert.equal(repo.check().status, 0);
  });
  withRepository({}, repo => {
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.commit('change the contract');
    execFileSync('git', ['remote', 'set-url', 'origin', join(repo.root, 'missing.git')], { cwd: join(repo.root, 'work') });
    const result = repo.check();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /cannot read the plan-board-v\* tags/);
  });
});

test('a group of the merge queue is diffed against its base, so a contract change two commits back still counts', () => {
  withRepository({}, repo => {
    const work = join(repo.root, 'work');
    const groupBase = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' }).trim();
    repo.write('addons/plan-board/contract.mjs', 'export const contract = 2;\n');
    repo.commit('first pull request of the group changes the contract');
    repo.write('README.md', 'gtmworks, changed\n');
    repo.commit('second pull request of the group');
    assert.equal(repo.check().status, 0, 'against its first parent alone the head leaves the contract as it is');
    const result = repo.check(groupBase);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /addons\/plan-board\/contract\.mjs/);
  });
});

test('check runs it on a pull request and in a group of the merge queue, before the verdict, and the Release pair gate is unchanged', () => {
  const { check } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const step = check.steps.find(s => String(s.run).includes('node scripts/check-plan-board-version.mjs'));
  assert.ok(step, 'check has the Plan board version step');
  assert.equal(step.if, "${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group') && steps.superseded.outputs.by == '' }}", 'a group of the merge queue reads the tags again');
  assert.equal(step.env.GROUP_BASE, '${{ github.event.merge_group.base_sha }}');
  assert.match(step.run, /git fetch -q --depth=1 origin "\$GROUP_BASE"; node scripts\/check-plan-board-version\.mjs "\$GROUP_BASE"/, "a group is diffed against its base, so every pull request in it counts");
  assert.ok(check.steps.indexOf(step) < check.steps.length - 1, 'the verdict stays the last step');
  const checkout = check.steps.find(s => String(s.uses).startsWith('actions/checkout@'));
  assert.ok(checkout.with['fetch-depth'] >= 2, "the merge commit's first parent is the base the diff is read against");
  const release = readFileSync('.github/workflows/release.yml', 'utf8');
  assert.match(release, /node scripts\/check-plan-board-pair\.mjs "\$version" "\$revision"/);
});
