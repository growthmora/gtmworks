import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { LIMIT, ROUNDS, componentStep, copiesFor, copiesOf, nodeStep, partOf, repeat } from '../scripts/repeat-tests.mjs';

// #4182: a node or component test ran once on the pull request that wrote it, so one that failed one run in ten was merged
// and threw three other pull requests out of the merge queue within twenty minutes (#4362).
const folder = t => { const dir = mkdtempSync(join(tmpdir(), 'repeat-tests-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const quiet = () => { const said = []; return { said, write: text => said.push(text) }; };

test('component tests are repeated as copies side by side, each beside its file, and node tests at a low priority beside a busy machine', async () => {
  const names = (name, count) => Array.from({ length: count }, (_, n) => `tests/components/${name}.again-${n + 1}.test.tsx`), free = () => false;
  assert.deepEqual(copiesFor(['tests/components/a.test.tsx'], free), [{ file: 'tests/components/a.test.tsx', copies: names('a', 10) }]);
  assert.deepEqual([1, 4, 5, 13, 100].map(copiesOf), [10, 10, 8, 3, 2], 'fewer copies of many files, and never one alone');
  assert.deepEqual(copiesFor(['tests/components/a.test.tsx', 'tests/components/b.test.tsx'], free).map(({ copies }) => copies.length), [10, 10]);
  // The browser has one clipboard: a file that pastes for real has no copy beside it to take what it copied.
  assert.deepEqual(copiesFor(['tests/components/message-box-input.test.tsx', 'tests/components/agent-face.test.tsx']).map(({ copies }) => copies.length), [1, 10]);
  assert.match(componentStep(names('c', 10)).command, /^npm run test:components -- .* 'tests\/components\/c\.again-1\.test\.tsx' .*'tests\/components\/c\.again-10\.test\.tsx'$/);
  const node = nodeStep(['tests/a.test.mjs', "tests/b's.test.mjs"], 2);
  assert.match(node.command, / nice -n 10 node --import \.\/tests\/offline\.mjs --test .* 'tests\/a\.test\.mjs' 'tests\/b'\\''s\.test\.mjs'$/);
  assert.match(node.command, /--test-reporter-destination="\$LEDGER\/node-failures\.jsonl"/, 'a red round names its failing tests');
  assert.equal([node, componentStep(names('c', 1))].some(({ command }) => /retry|retries/.test(command)), false, 'no retry');
  // The busy processes run beside the tests and go with them, and the tests' own result is the step's.
  const busy = nodeStep([], 2).command.replace(/ nice -n 10 .*$/, ''), counted = ` pgrep -c -s 0 -f '^node -e for'`;
  const beside = spawn('bash', ['-c', `${busy} sleep 0.2;${counted}; exit 3`], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
  const [said, [status]] = await Promise.all([text(beside.stdout), once(beside, 'close')]);
  assert.deepEqual([status, said.trim()], [3, '2']);
  const gone = () => spawnSync('pgrep', ['-s', String(beside.pid)]).status === 1;
  for (const end = Date.now() + 10_000; !gone(); await new Promise(resolve => setTimeout(resolve, 5))) assert.ok(Date.now() < end, 'the busy processes are gone');
});

test('ten green rounds pass; a test that fails on its third run is red at once, with its output', async t => {
  const dir = folder(t), { said, write } = quiet();
  assert.deepEqual(await repeat({ name: 'node', command: 'true' }, dir, { write, env: {} }), { rounds: ROUNDS, passed: true });
  assert.equal(ROUNDS, 10);
  const step = { name: 'node', command: `echo x >> '${dir}/runs'; [ "$(wc -l < '${dir}/runs')" != 3 ] || { echo 'the third run broke'; exit 1; }` };
  assert.deepEqual(await repeat(step, dir, { write, env: {} }), { rounds: 3, passed: false });
  assert.match(said.at(-1), /^round 3 of the changed node tests is red, after 2 green: .*\n[\s\S]*the third run broke/);
  assert.equal(existsSync(join(dir, 'node-3')), true, 'the red round\'s logs stay');
});

test('no round begins once the limit has passed, and one always runs, so slow files are repeated less', async t => {
  const dir = folder(t), { write } = quiet();
  let clock = 0; const now = () => (clock += 30_000);
  const step = { name: 'node', command: 'true' };
  const { rounds, passed } = await repeat(step, dir, { write, env: {}, now });
  assert.ok(passed && rounds >= 2 && rounds < ROUNDS, `${rounds} rounds`);
  assert.deepEqual(await repeat(step, dir, { write, env: {}, limit: 0 }), { rounds: 1, passed: true });
  assert.equal(LIMIT, 2 * 60 * 1000);
});

// #5910: a round that outlasted the step's limit read as a test that fails now and then, though none had failed.
test('a round stopped by its limit is named as that, unless a test had already failed in it', async t => {
  // Side by side, each with seconds to print what it does before its limit, on a busy machine too.
  const stopped = async printed => {
    const { said, write } = quiet();
    assert.deepEqual(await repeat({ name: 'node', command: `printf '${printed}\\n'; sleep 30` }, folder(t), { write, env: {}, roundLimit: 3000 }), { rounds: 1, passed: false });
    return said.at(-1);
  };
  const [slow, ...broken] = await Promise.all(['✔ quick test (1ms)', '✖ broken test (1ms)', '   \\033[31m×\\033[39m broken test 1ms'].map(stopped));
  assert.match(slow, /^round 1 of the changed node tests was stopped by its limit, 3 s, with no test failed in its output until then: /);
  assert.doesNotMatch(slow, /now and then/);
  assert.match(slow, /quick test/, 'with its output');
  for (const said of broken) assert.match(said, /^round 1 of the changed node tests is red, .*now and then/);
});

// #4492: a pull request that touched twenty of the installer's test files needed more than one step's limit for one round on
// one shard, so each shard repeats its own part.
test('the node shards share the changed files: each file in one part, component tests in the first', () => {
  const files = ['tests/a.test.mjs', 'tests/b.test.mjs', 'tests/c.test.mjs', 'tests/components/x.test.tsx', 'tests/d.test.mjs'];
  assert.deepEqual(partOf(files, '1/3'), { node: ['tests/a.test.mjs', 'tests/d.test.mjs'], components: ['tests/components/x.test.tsx'] });
  assert.deepEqual(partOf(files, '2/3'), { node: ['tests/b.test.mjs'], components: [] });
  assert.deepEqual(partOf(files, '3/3'), { node: ['tests/c.test.mjs'], components: [] });
  assert.deepEqual(partOf(files), { node: files.filter(file => file.endsWith('.mjs')), components: ['tests/components/x.test.tsx'] }, 'by hand, all of them');
  for (const wrong of ['0/3', '4/3', '1', 'x/3', '']) assert.throws(() => partOf(files, wrong), /part/, wrong);
});

test('a pull request\'s node shards repeat them, with the browser only when a component test changed', async () => {
  const { load } = await import('js-yaml');
  const { steps } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.node;
  const at = name => steps.findIndex(step => step.name === name), step = name => steps[at(name)];
  assert.equal(step('the changed tests').if, "${{ github.event_name == 'pull_request' }}");
  assert.equal(step('the changed tests').run, 'node scripts/repeat-tests.mjs list "$BASE_SHA" "$PART"');
  for (const name of ['the changed tests', 'repeat the changed tests']) assert.equal(step(name).env.PART, '${{ matrix.shard }}/${{ strategy.job-total }}', name);
  assert.match(step('browser version').if, /steps\.changed\.outputs\.components != '0'/);
  assert.match(step('repeat the changed tests').if, /steps\.changed\.outcome == 'success'/);
  assert.equal(step('repeat the changed tests').run, './ci.sh again "$BASE_SHA" "$PART"');
  assert.ok(at('repeat the changed tests') > at('the node tests'), 'after the shard\'s own tests');
  assert.equal(steps.some(one => one['continue-on-error'] && /repeat/.test(one.name ?? '')), false, 'a red repeat is red');
  assert.match(readFileSync('ci.sh', 'utf8'), /^ again\)\n(?: {2}#.*\n)* {2}rm -rf ci-ledger\/again\n {2}node scripts\/repeat-tests\.mjs run "\$\{2:-\}" ci-ledger\/again "\$\{3:-1\/1\}"$/m);
});
