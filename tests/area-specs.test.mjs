import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AREA_SPECS, BUDGET_SECONDS, LANES, appAreas, appSegment, areasOf, selectSpecs, specsOf } from '../scripts/area-specs.mjs';

// #3536: a pull request runs, once, the browser specs of the app areas it changes. One map (scripts/area-specs.mjs) says
// which specs an area has, with the stage's time budget beside it; past the budget the first shard that fits runs and the
// rest are named as left to `Full suite after merge`.

test('a change touching only the Numbers page selects tests/numbers-board.spec.ts, from the real repo (#3536)', () => {
  const { run, left } = selectSpecs(['app/c/[slug]/numbers/page.tsx']);
  assert.ok(run.includes('tests/numbers-board.spec.ts'), run.join(' '));
  assert.ok(run.every(spec => /^tests\/numbers[^/]*\.spec\.ts$/.test(spec)), run.join(' '));
  assert.deepEqual(left, []);
});

test('an area is a folder under app/c/[slug]/ or app/api/, and a lib/ file named after it, the name ending at a - or a .', () => {
  const areas = ['numbers', 'team', 'team-chat', 'log'];
  assert.deepEqual(areasOf('app/c/[slug]/numbers/page.tsx', areas), ['numbers']);
  assert.deepEqual(areasOf('app/api/team-chat/route.ts', areas), ['team-chat']);
  assert.deepEqual(areasOf('lib/numbers-board.mjs', areas), ['numbers']);
  assert.deepEqual(areasOf('lib/numbers.ts', areas), ['numbers']);
  assert.deepEqual(areasOf('lib/numbers/sum.mjs', areas), ['numbers']);
  assert.deepEqual(areasOf('lib/team-chat-live.mjs', areas).sort(), ['team', 'team-chat']);
  // A longer name is another area's, never this one's.
  assert.deepEqual(areasOf('lib/teams.mjs', areas), []);
  // The catch-all screen, a route group, a slot and files outside the three places belong to no area.
  for (const path of ['app/c/[slug]/[[...section]]/home.tsx', 'app/c/[slug]/layout.tsx', 'components/numbers.tsx', 'lib/messages/areas/numbers.en.json', 'tests/numbers.spec.ts']) {
    assert.deepEqual(areasOf(path, areas), [], path);
  }
  // The real areas are the app's folders, with the dynamic segments and slots left out.
  const real = appAreas();
  for (const area of ['numbers', 'plan', 'team', 'log', 'plan-board']) assert.ok(real.includes(area), area);
  assert.ok(real.every(area => !/^[[(@]/.test(area)), real.join(' '));
});

test('an area has tests/<area>*.spec.ts unless the map names its specs', () => {
  const specs = ['numbers-board.spec.ts', 'numbers.spec.ts', 'activity-log.spec.ts', 'log-in.spec.ts', 'plan-board.spec.ts'];
  assert.deepEqual(specsOf('numbers', specs), ['numbers-board.spec.ts', 'numbers.spec.ts']);
  assert.deepEqual(AREA_SPECS.log, ['activity-log*.spec.ts']);
  assert.deepEqual(specsOf('log', specs), ['activity-log.spec.ts']);
  assert.deepEqual(specsOf('routines', specs), []);
});

test('the specs the specs stage repeats, and the ones the suite runs elsewhere, are not run again here', () => {
  const options = { areas: ['numbers', 'chat'], specs: ['numbers-board.spec.ts', 'numbers.spec.ts', 'chat-motion.spec.ts'], times: {} };
  const paths = ['app/c/[slug]/numbers/page.tsx', 'tests/numbers.spec.ts'];
  assert.deepEqual(selectSpecs(paths, { ...options, repeated: ['tests/numbers.spec.ts'] }).run, ['tests/numbers-board.spec.ts']);
  // #3557: a spec in the three-dot diff that the specs stage does not repeat (main already has the edit, so the merge
  // commit against its first parent leaves it out) runs here, or neither stage would run it.
  assert.deepEqual(selectSpecs(paths, { ...options, repeated: [] }).run, ['tests/numbers-board.spec.ts', 'tests/numbers.spec.ts']);
  assert.deepEqual(selectSpecs(['components/x.tsx'], options), { run: [], left: [] });
  // The real list leaves out the measured and alone specs (scripts/browser-shards.mjs), which only a machine to
  // themselves can judge: `chat` runs chat-motion and never chat-steps.
  const chat = selectSpecs(['app/c/[slug]/chat/page.tsx']).run;
  assert.ok(chat.includes('tests/chat-motion.spec.ts'), chat.join(' '));
  assert.equal(chat.includes('tests/chat-steps.spec.ts'), false);
});

// #3557: an area is also the folder a changed path names when it is gone from the tree, so a pull request that deletes an
// area's last file while its specs stay still runs them.
test('a deleted area\'s specs are selected from the changed path, its folder gone from the tree', () => {
  const options = { areas: ['plan'], specs: ['numbers-board.spec.ts', 'plan-board.spec.ts'], times: {} };
  assert.deepEqual(selectSpecs(['app/c/[slug]/numbers/page.tsx'], options), { run: ['tests/numbers-board.spec.ts'], left: [] });
  assert.deepEqual(selectSpecs(['app/api/numbers/route.ts'], options).run, ['tests/numbers-board.spec.ts']);
  assert.equal(appSegment('app/c/[slug]/numbers/page.tsx'), 'numbers');
  // A file at the top, a route group, a slot and a dynamic segment name no area.
  for (const path of ['app/c/[slug]/layout.tsx', 'app/c/[slug]/[[...section]]/home.tsx', 'app/c/[slug]/(group)/x.tsx', 'app/c/[slug]/@modal/x.tsx', 'app/api/route.ts']) {
    assert.equal(appSegment(path), null, path);
  }
});

test('past the budget the first shard that fits runs, and the rest are named as left to the full suite', () => {
  const specs = Array.from({ length: 12 }, (_, n) => `numbers-${String(n).padStart(2, '0')}.spec.ts`);
  const times = Object.fromEntries(specs.map(spec => [spec, 300]));
  const options = { areas: ['numbers'], specs, times, budget: 20 * 60, lanes: 4 };
  // Twelve files of five minutes on four lanes plan 15 minutes: all fit.
  assert.deepEqual(selectSpecs(['app/c/[slug]/numbers/page.tsx'], options), { run: specs.map(spec => `tests/${spec}`), left: [] });
  // With a ten-minute budget the split by measured time makes two shards whose first holds two rounds of four lanes:
  // eight files run, the other four are left, and nothing is lost.
  const cut = selectSpecs(['app/c/[slug]/numbers/page.tsx'], { ...options, budget: 10 * 60 });
  assert.equal(cut.run.length, 8);
  assert.equal(cut.left.length, 4);
  assert.deepEqual([...cut.run, ...cut.left].sort(), specs.map(spec => `tests/${spec}`));
  // The budget is written beside the map, for the job's four lanes.
  assert.equal(BUDGET_SECONDS, 20 * 60);
  assert.equal(LANES, 4);
});

test('the plan command writes the run flag, the list and what it left, from git diff -z on stdin', () => {
  const plan = paths => spawnSync(process.execPath, ['scripts/area-specs.mjs', 'plan'], { input: paths.map(path => `${path}\0`).join(''), encoding: 'utf8', env: { PATH: process.env.PATH } });
  const numbers = plan(['app/c/[slug]/numbers/page.tsx']);
  assert.equal(numbers.status, 0, numbers.stderr);
  assert.match(numbers.stdout, /^area-specs-run=true$/m);
  assert.match(numbers.stdout, /^area-specs=.*tests\/numbers-board\.spec\.ts/m);
  assert.match(numbers.stdout, /^area-specs-left=$/m);
  const none = plan(['docs/testing.md']);
  assert.match(none.stdout, /^area-specs-run=false$/m);
  assert.match(none.stdout, /^area-specs=$/m);
  assert.equal(spawnSync(process.execPath, ['scripts/area-specs.mjs'], { encoding: 'utf8' }).status, 2);
  // #3557: the file after `plan` is the specs stage's NUL-separated list, and only those specs are left out.
  const dir = mkdtempSync(join(tmpdir(), 'area-specs-'));
  try {
    const list = join(dir, 'repeated');
    writeFileSync(list, 'tests/numbers-board.spec.ts\0');
    const run = (args, input) => spawnSync(process.execPath, ['scripts/area-specs.mjs', 'plan', ...args], { input, encoding: 'utf8', env: { PATH: process.env.PATH } });
    const left = run([list], 'app/c/[slug]/numbers/page.tsx\0tests/numbers-board.spec.ts\0');
    assert.equal(left.status, 0, left.stderr);
    assert.doesNotMatch(left.stdout, /^area-specs=.*numbers-board/m);
    writeFileSync(list, '');
    assert.match(run([list], 'app/c/[slug]/numbers/page.tsx\0tests/numbers-board.spec.ts\0').stdout, /^area-specs=.*tests\/numbers-board\.spec\.ts/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
