import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { smokeSpecs } from '../scripts/smoke.mjs';

// #2800 (decision 0175, ADR 0055): the fast gate's browser smoke set is one list, tests/smoke.json, of spec files that each
// say what they cover. The list must name files that exist, run in the shared functional lanes, and appear once.
const list = entries => JSON.stringify(entries);
const entry = (spec, covers = 'something a person does') => ({ spec, covers });

test('the smoke set names sign-in, a Conversation where the Agent replies, and the day\'s main flow, in files that exist', () => {
  const specs = execFileSync(process.execPath, ['scripts/smoke.mjs', 'files'], { encoding: 'utf8' }).trim().split('\n');
  assert.ok(specs.length >= 3 && specs.length <= 6, 'a small set');
  const covers = JSON.parse(readFileSync('tests/smoke.json', 'utf8')).map(item => item.covers).join('\n');
  assert.match(covers, /sign-in/);
  assert.match(covers, /Conversation where the Agent replies/);
  assert.match(covers, /main flow/);
});

test('a list that is not one, is empty, or names a file badly, twice, outside the lanes or not at all is refused', () => {
  const exists = () => true;
  assert.deepEqual(smokeSpecs(list([entry('tests/a.spec.ts'), entry('tests/b.spec.ts')]), exists), ['tests/a.spec.ts', 'tests/b.spec.ts']);
  assert.throws(() => smokeSpecs('{', exists), /not JSON/);
  assert.throws(() => smokeSpecs('[]', exists), /names no spec file/);
  assert.throws(() => smokeSpecs(list([entry('tests/proxy/a.spec.ts')]), exists), /a spec file directly under tests\//);
  assert.throws(() => smokeSpecs(list([entry('tests/a.test.mjs')]), exists), /a spec file directly under tests\//);
  assert.throws(() => smokeSpecs(list([entry('tests/a.spec.ts', ' ')]), exists), /says what it covers/);
  assert.throws(() => smokeSpecs(list([entry('tests/a.spec.ts'), entry('tests/a.spec.ts')]), exists), /twice/);
  assert.throws(() => smokeSpecs(list([entry('tests/chat-steps.spec.ts')]), exists), /a job of its own/);
  assert.throws(() => smokeSpecs(list([entry('tests/gone.spec.ts')]), () => false), /does not exist/);
});

// The gate's job runs the list through `./ci.sh smoke`, with the quarantine applied in the queue (#2747) and the report
// the flaky record and the quarantine watch read, under the name they look for.
test('the smoke job runs the list in the queue and on main with the quarantine, and keeps its report as a shard does', () => {
  const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const step = jobs.smoke.steps.find(entry => entry.run === './ci.sh smoke');
  assert.equal(step.env.GTMWORKS_QUARANTINE, "${{ github.event_name == 'merge_group' && 'true' || 'false' }}");
  assert.equal(step.env.PLAYWRIGHT_JSON_OUTPUT_FILE, 'playwright-report/times.json');
  const upload = jobs.smoke.steps.find(entry => entry.with?.name === 'browser-times-smoke');
  assert.equal(upload.with.path, 'playwright-report/times.json');
  assert.ok(jobs['flaky-record'].needs.includes('smoke'));
  const ci = readFileSync('ci.sh', 'utf8');
  assert.match(ci, /mapfile -t files < <\(node scripts\/smoke\.mjs files\)/);
});
