import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AREA_SPECS, BUDGET_SECONDS, COMPONENT_AREAS, JOURNEY_SPECS, LANES, NO_BROWSER_SPECS, RUNNER_SECONDS, appAreas, appSegment, areasOf, selectSpecs, specsNamed, specsOf } from '../scripts/area-specs.mjs';
import { browserSpecs, plannedSeconds, shardTimes } from '../scripts/browser-shards.mjs';

// #3536: a pull request runs, once, the browser specs of the app areas it changes. One map (scripts/area-specs.mjs) says
// which specs an area has, with the stage's time budget beside it; past the budget as many as fit run and the
// rest are named as left to `Full suite after merge`.

const JOURNEYS = JOURNEY_SPECS.map(spec => `tests/${spec}`);

test('a change touching only the Numbers page selects tests/numbers-board.spec.ts, from the real repo (#3536)', () => {
  const { run, left } = selectSpecs(['app/c/[slug]/numbers/page.tsx']);
  assert.ok(run.includes('tests/numbers-board.spec.ts'), run.join(' '));
  // with the contrast spec, which measures the page's text (#3958), the layout walk, which opens the page (#4272), and the
  // journeys, which every change to the app runs (#5096)
  assert.ok(run.every(spec => /^tests\/numbers[^/]*\.spec\.ts$/.test(spec) || ['tests/contrast.spec.ts', 'tests/layout-walk.spec.ts', ...JOURNEYS].includes(spec)), run.join(' '));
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
  assert.deepEqual(selectSpecs(['components/x.tsx'], options), { runners: 0, run: [], left: [] });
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
  assert.deepEqual(selectSpecs(['app/c/[slug]/numbers/page.tsx'], options), { runners: 1, run: ['tests/numbers-board.spec.ts'], left: [] });
  assert.deepEqual(selectSpecs(['app/api/numbers/route.ts'], options).run, ['tests/numbers-board.spec.ts']);
  assert.equal(appSegment('app/c/[slug]/numbers/page.tsx'), 'numbers');
  // A file at the top, a route group, a slot and a dynamic segment name no area.
  for (const path of ['app/c/[slug]/layout.tsx', 'app/c/[slug]/[[...section]]/home.tsx', 'app/c/[slug]/(group)/x.tsx', 'app/c/[slug]/@modal/x.tsx', 'app/api/route.ts']) {
    assert.equal(appSegment(path), null, path);
  }
});

test('past the budget as many specs as fit run, and the rest are named as left to the full suite', () => {
  const specs = Array.from({ length: 12 }, (_, n) => `numbers-${String(n).padStart(2, '0')}.spec.ts`);
  const times = Object.fromEntries(specs.map(spec => [spec, 300]));
  const options = { areas: ['numbers'], specs, times, budget: 20 * 60, lanes: 4 };
  // Twelve files of five minutes on four lanes plan 15 minutes: all fit, on three runners of five minutes each (#4182).
  assert.deepEqual(selectSpecs(['app/c/[slug]/numbers/page.tsx'], options), { runners: 3, run: specs.map(spec => `tests/${spec}`), left: [] });
  assert.equal(selectSpecs(['app/c/[slug]/numbers/page.tsx'], { ...options, specs: specs.slice(0, 4) }).runners, 1);
  // A ten-minute budget has room for two rounds of four lanes: eight files run, the other four are left, and nothing is lost.
  const cut = selectSpecs(['app/c/[slug]/numbers/page.tsx'], { ...options, budget: 10 * 60 });
  assert.equal(cut.run.length, 8);
  assert.equal(cut.left.length, 4);
  assert.deepEqual([...cut.run, ...cut.left].sort(), specs.map(spec => `tests/${spec}`));
  // The budget is written beside the map, for the job's four lanes.
  assert.equal(BUDGET_SECONDS, 20 * 60);
  assert.equal(LANES, 4);
  assert.equal(BUDGET_SECONDS / RUNNER_SECONDS, 4, 'four runners at most');
});

// #4182: the runners share the list with nothing lost and nothing run twice, a file in parallel mode in pieces.
test('the runners of the stage split its spec files between them, each test on one', () => {
  const files = ['tests/role-check.spec.ts', 'tests/app.spec.ts', 'tests/board.spec.ts'];
  const part = shard => execFileSync(process.execPath, ['scripts/browser-shards.mjs', shard, ...files], { encoding: 'utf8', env: { ...process.env, GTMWORKS_TEST_LANES: '4' } }).trim().split('\n');
  const parts = ['1/2', '2/2'].map(part);
  for (const one of parts) assert.ok(one.length > 0);
  assert.equal(new Set(parts.flat()).size, parts.flat().length);
  assert.deepEqual([...new Set(parts.flat().map(name => name.replace(/:\d+$/, '')))].sort(), [...files].sort());
  assert.deepEqual(parts.flat().sort(), part('1/1').sort(), 'the same pieces however many runners');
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

// #3941: an Add-on's folder and a shared component map to the area whose browser specs cover them, from the one map.
test('addons and components map to the area whose specs cover them (#3941)', () => {
  const areas = appAreas();
  assert.deepEqual(areasOf('addons/plan-board/public/tokens.css', areas), ['plan-board']);
  assert.deepEqual(areasOf('components/paperclip/KanbanBoard.tsx', areas), ['kanban']);
  // Every shared component in the map belongs to an area, and a path in it maps there.
  for (const [path, area] of Object.entries(COMPONENT_AREAS)) {
    assert.ok(areas.includes(area), `${path} names a real area`);
    assert.deepEqual(areasOf(path.endsWith('/') ? `${path}KanbanBoard.tsx` : path, areas), [area], path);
  }
  const addon = selectSpecs(['addons/plan-board/public/tokens.css']);
  const board = [...addon.run, ...addon.left];
  assert.ok(board.length > 0, 'an Add-on change selects its specs');
  // with the layout walk, which opens the board (#4272), and the journeys (#5096)
  assert.ok(board.every(spec => /^tests\/plan-board.*\.spec\.ts$/.test(spec) || ['tests/layout-walk.spec.ts', ...JOURNEYS].includes(spec)), board.join(' '));
  const kanban = selectSpecs(['components/paperclip/KanbanBoard.tsx']);
  assert.ok(kanban.run.length > 0, 'a shared component change selects its specs');
  // with the contrast spec, which measures the board's text (#3958), the layout walk (#4272) and the journeys (#5096)
  assert.ok(kanban.run.every(spec => /^tests\/kanban.*\.spec\.ts$/.test(spec) || ['tests/contrast.spec.ts', 'tests/layout-walk.spec.ts', ...JOURNEYS].includes(spec)), kanban.run.join(' '));
});

// #3941: the shared shell files select the cross-screen set, within the stage's budget; past it the overflow is `left`.
test('a shared-shell change selects the cross-screen set within the budget, and the overflow is left (#3941)', () => {
  const files = ['app/shell/frame.css', 'app/shell.tsx', 'app/frame.tsx', 'app/layout.tsx', 'app/tokens.css', 'lib/design-tokens.mjs'];
  const smoke = JSON.parse(readFileSync('tests/smoke.json', 'utf8')).map(entry => entry.spec);
  const crossScreen = [
    'tests/layout-walk.spec.ts', 'tests/role-check.spec.ts', 'tests/app.spec.ts',
    'tests/design-components.spec.ts', 'tests/member-load.spec.ts', 'tests/member-page-reads.spec.ts', ...smoke,
    'tests/contrast.spec.ts', ...JOURNEYS,
  ];
  const want = [...new Set(crossScreen)].sort();
  for (const file of files) {
    assert.deepEqual(areasOf(file, appAreas()), ['shell'], file);
    const { run, left } = selectSpecs([file]);
    assert.deepEqual(left, [], `${file} fits the stage's budget`);
    // With the specs named after the file, as `frame.spec.ts` is after `app/frame.tsx` (#4182).
    assert.deepEqual(run, [...new Set([...want, ...[...specsNamed(file, browserSpecs()).keys()].map(spec => `tests/${spec}`)])].sort(), file);
  }
  // On a budget too small for the set, what fits runs and the rest are reported as left.
  const times = Object.fromEntries(want.map(spec => [spec.slice('tests/'.length), 120]));
  const cut = selectSpecs([files[0]], { times, budget: 60 });
  assert.ok(cut.run.length > 0 && cut.left.length > 0, `${cut.run.length} run, ${cut.left.length} left`);
  assert.deepEqual([...cut.run, ...cut.left].sort(), want);
});

// #3941: every tracked source file under app/, components/, addons/<name>/ and lib/ maps to an area, or a spec is named after it (#4182), or is listed as
// having no browser spec, so a new source path gets a decision when it is added.
// #4182: a chat's own files named no area, so a pull request that broke the chat ran none of its specs: #4305 changed the list
// of chats, ran no browser spec, and turned `conversation-archive.spec.ts` red on `main`.
test('a change runs the specs named after its files, the nearest names first when they do not all fit', () => {
  const specs = ['conversation-list.spec.ts', 'conversation-shelf.spec.ts', 'conversations.spec.ts', 'sidebar-rows.spec.ts', 'numbers.spec.ts', 'plan-board-card.spec.ts', 'plan-board.spec.ts'];
  const named = path => Object.fromEntries(specsNamed(path, specs));
  const chat = { 'conversation-list.spec.ts': 1, 'conversation-shelf.spec.ts': 1, 'conversations.spec.ts': 1 };
  assert.deepEqual(named('app/conversation/shelf.tsx'), { ...chat, 'conversation-shelf.spec.ts': 2 });
  assert.deepEqual(named('lib/conversation-list.ts'), { ...chat, 'conversation-list.spec.ts': 2 });
  assert.deepEqual(named('app/api/conversations/route.ts'), chat, 'one or many of a thing is the same word');
  assert.deepEqual(named('lib/engine/turns/steer.mjs'), chat);
  assert.deepEqual(named('app/recent-chats.tsx'), { 'sidebar-rows.spec.ts': 1 });
  assert.deepEqual(named('addons/plan-board/public/page/card.js'), { 'plan-board-card.spec.ts': 3, 'plan-board.spec.ts': 2 });
  for (const path of ['tests/conversation-list.spec.ts', 'scripts/conversation.mjs', 'app/c/[slug]/layout.tsx', 'lib/whats-new/1.json', 'lib/uuid.mjs']) assert.deepEqual(named(path), {}, path);
  // Room for one file: the one that shares the most of the changed file's name, though another is shorter.
  const times = { 'conversation-list.spec.ts': 90, 'conversation-shelf.spec.ts': 100, 'conversations.spec.ts': 80 };
  const cut = selectSpecs(['app/conversation/shelf.tsx'], { areas: [], specs: specs.slice(0, 3), times, budget: 120, lanes: 1 });
  assert.deepEqual(cut.run, ['tests/conversation-shelf.spec.ts']);
  // The whole of what #4305 changed under lib/.
  const { run, left } = selectSpecs(['lib/conversation-list.ts', 'lib/engine/handle.mjs', 'lib/engine/sessions.mjs']);
  assert.ok(run.includes('tests/conversation-archive.spec.ts'), `${run.join(' ')} | ${left.join(' ')}`);
});

test('every tracked source file maps to an area or is listed in NO_BROWSER_SPECS (#3941)', () => {
  const source = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
    .filter(path => /^(?:app|components|lib|addons\/[^/]+)\//.test(path) && /\.(?:mjs|js|tsx?|css|py)$/.test(path));
  assert.ok(source.length > 1000, `only ${source.length} source files listed`);
  const areas = appAreas(), specs = browserSpecs();
  const under = entry => source.filter(path => entry.endsWith('/') ? path.startsWith(entry) : path === entry);
  const listed = new Set(NO_BROWSER_SPECS.flatMap(under));
  const mapped = path => areasOf(path, areas).length > 0 || specsNamed(path, specs).size > 0;
  assert.deepEqual(source.filter(path => !mapped(path) && !listed.has(path)), []);
  // Every NO_BROWSER_SPECS entry is a tracked source file with no area and no spec of its name; one that gains either leaves
  // the list.
  for (const entry of NO_BROWSER_SPECS) assert.ok(under(entry).length, `${entry} is a tracked source file, or a folder of them`);
  for (const path of listed) {
    assert.equal(mapped(path), false, `${path} maps to no area, and no spec is named after it`);
  }
});

// #3941: each of the four pull requests that ran no browser spec on its area before this map selected at least one.
test('each of the four pull requests of #3941 would have selected at least one browser spec (#3941)', () => {
  const requests = {
    // #3816: the shared shell files.
    '#3816': ['app/frame.tsx', 'app/layout.tsx', 'app/shell.tsx', 'app/shell/frame.css', 'app/tokens.css', 'lib/design-tokens.mjs'],
    // #3839: the Plan board Add-on's styles and the shared shell frame.
    '#3839': ['addons/plan-board/public/tokens.css', 'addons/plan-board/public/work-look.css', 'app/shell/frame.css'],
    // #3877: the board styles and the Kanban board component.
    '#3877': ['app/board.css', 'app/kanban-look.css', 'components/paperclip/KanbanBoard.tsx'],
    // #3919: the shared shell and Conversation files.
    '#3919': ['app/shell.tsx', 'app/all-conversations-actions.ts', 'app/api/conversations/route.ts', 'lib/conversation-access.ts', 'lib/conversation-list.ts'],
  };
  for (const [pr, paths] of Object.entries(requests)) {
    const { run, left } = selectSpecs(paths);
    assert.ok(run.length + left.length > 0, `${pr} selects at least one spec`);
  }
  const selected = pr => {
    const { run, left } = selectSpecs(requests[pr]);
    return [...run, ...left];
  };
  assert.ok(selected('#3816').includes('tests/layout-walk.spec.ts'), '#3816 runs the shared-shell walk');
  assert.ok(selected('#3839').some(spec => /^tests\/plan-board/.test(spec)), '#3839 runs the Plan board specs');
  assert.ok(selected('#3877').some(spec => /^tests\/kanban/.test(spec)), '#3877 runs the Kanban specs');
  assert.ok(selected('#3919').includes('tests/layout-walk.spec.ts'), '#3919 runs the shared-shell walk');
});

// #3958: tests/contrast.spec.ts measures the text of Settings (with its Routines), Chat, Agents, Numbers, the board and
// the shell's own screens (Home, Approvals); a change to one of them runs it on the pull request, so a colour that drops under 4.5:1 (#3951's
// disabled Save on Members) is caught there and never reaches `main` as a `Full suite after merge` p0.
test('a change to a screen the contrast spec measures runs tests/contrast.spec.ts on the pull request (#3958)', () => {
  for (const path of ['app/settings.css', 'app/c/[slug]/settings/page.tsx', 'app/c/[slug]/chat/page.tsx', 'app/c/[slug]/agents/page.tsx', 'app/c/[slug]/numbers/page.tsx', 'app/tokens.css', 'app/c/[slug]/[[...section]]/home.tsx', 'app/board.css', 'components/paperclip/KanbanBoard.tsx', 'app/c/[slug]/routines/page.tsx']) {
    const { run } = selectSpecs([path]);
    assert.ok(run.includes('tests/contrast.spec.ts'), `${path}: ${run.join(' ')}`);
  }
  // Each area keeps its own specs beside it.
  for (const [area, spec] of [['settings', 'settings-team.spec.ts'], ['chat', 'chat-motion.spec.ts'], ['agents', 'agents-place.spec.ts'], ['numbers', 'numbers-board.spec.ts'], ['board', 'board.spec.ts'], ['kanban', 'kanban-board.spec.ts']]) {
    assert.ok(specsOf(area, ['contrast.spec.ts', spec]).includes(spec), area);
  }
});

// #4272: a change that can alter what a screen draws runs the layout walk on the pull request. Settings changes never
// selected it (#4044, #4051), and the walk went red on `main` instead.
test('a change that can alter what a screen draws runs the layout walk on the pull request (#4272)', () => {
  const walk = 'tests/layout-walk.spec.ts';
  for (const paths of [
    ['app/settings.css'],
    ['app/agent-webhooks.tsx', 'app/agents-place.css'],
    ['app/c/[slug]/numbers/page.tsx'],
    ['components/app-tile.tsx'],
    // A component with no area of its own, and a drawing file of lib/.
    ['components/not-mapped-yet.tsx'],
    ['lib/failure-notice.tsx'],
    ['addons/plan-board/public/tokens.css'],
    ['addons/plan-board/public/app.js'],
    // The words a screen shows, and the Add-on's page modules.
    ['lib/messages/areas/settings.en.json'],
    ['addons/plan-board/messages/en.json'],
    ['addons/plan-board/account-pages.mjs'],
  ]) {
    assert.ok(selectSpecs(paths).run.includes(walk), paths.join(' '));
    // The `specs` stage repeats the walk when the pull request edits it: it is not run again here.
    const { run, left } = selectSpecs(paths, { repeated: [walk] });
    assert.equal([...run, ...left].includes(walk), false, paths.join(' '));
  }
  // What draws nothing asks for no walk.
  for (const path of ['app/api/numbers/route.ts', 'lib/numbers-board.mjs', 'addons/plan-board/migrations/x.sql', 'docs/testing.md']) {
    const { run, left } = selectSpecs([path]);
    assert.equal([...run, ...left].includes(walk), false, path);
  }
});

// #4272: the role check (2833 s of tests) stood alone in the first shard, so an over-budget change ran it and nothing else.
test('one long spec file does not keep the others out of a stage that has time for them (#4272)', () => {
  const page = ['app/c/[slug]/numbers/page.tsx'];
  const short = Array.from({ length: 8 }, (_, n) => `numbers-short-${n}.spec.ts`);
  const options = { areas: ['numbers'], budget: 600, lanes: 4 };
  const times = { 'numbers-long.spec.ts': 590, ...Object.fromEntries(short.map(spec => [spec, 300])) };
  const { run, left } = selectSpecs(page, { ...options, specs: ['numbers-long.spec.ts', ...short], times });
  // 4 lanes of 600 s: the eight short files fill them, so the long one is what is left.
  assert.deepEqual(run, short.map(spec => `tests/${spec}`));
  assert.deepEqual(left, ['tests/numbers-long.spec.ts']);
  // With two short files fewer a lane is free for the long one, and all of them run.
  assert.deepEqual(selectSpecs(page, { ...options, specs: ['numbers-long.spec.ts', ...short.slice(2)], times }).left, []);
  // A file longer than the whole budget keeps none of the others out, and one alone still runs.
  const huge = { ...times, 'numbers-long.spec.ts': 9000 };
  assert.deepEqual(selectSpecs(page, { ...options, specs: ['numbers-long.spec.ts', ...short.slice(2)], times: huge }), { runners: 2, run: short.slice(2).map(spec => `tests/${spec}`), left: ['tests/numbers-long.spec.ts'] });
  assert.deepEqual(selectSpecs(page, { ...options, specs: ['numbers-long.spec.ts'], times: huge }).run, ['tests/numbers-long.spec.ts']);
});

test('with the committed times, a shell and Plan board change runs the walk, the role check and all that fits beside them (#4272)', () => {
  const { run, left, runners } = selectSpecs(['app/frame.tsx', 'addons/plan-board/app.mjs']);
  for (const spec of ['tests/layout-walk.spec.ts', 'tests/role-check.spec.ts']) assert.ok(run.includes(spec), run.join(' '));
  assert.ok(run.length > 2, run.join(' '));
  const planned = specs => plannedSeconds(specs.map(spec => spec.slice('tests/'.length)), shardTimes(), LANES);
  // The journeys run on top of the budget (#5096).
  assert.ok(planned(run.filter(spec => !JOURNEYS.includes(spec))) <= BUDGET_SECONDS);
  assert.ok(runners <= BUDGET_SECONDS / RUNNER_SECONDS);
  for (const spec of left) assert.ok(planned([...run.filter(one => !JOURNEYS.includes(one)), spec]) > BUDGET_SECONDS, `${spec} would still fit`);
});

// #5096: the first run and fresh install journeys walk the whole app, and a spec chosen by its name never said so: #4949
// changed the files below, was given 74 spec files with no journey among them, and turned `main` red.
test('a change to any file the app is drawn, routed or built from runs the first run and fresh install journeys (#5096)', () => {
  const journeys = ['tests/first-owner.spec.ts', 'tests/first-run.spec.ts', 'tests/fresh-install-journey.spec.ts'];
  // They are the `first-run` project's own files, which Playwright runs after every other.
  const [, project] = /name: 'first-run', testMatch: (\[[^\]]+\])/.exec(readFileSync('playwright.config.ts', 'utf8'));
  assert.deepEqual(JOURNEY_SPECS.map(spec => `tests/${spec}`).sort(), journeys);
  assert.deepEqual(JSON.parse(project.replaceAll("'", '"')).sort(), [...JOURNEY_SPECS].sort());
  for (const path of [
    'app/no-model-hint.tsx', 'app/conversation/view.tsx', 'app/c/[slug]/chat/[[...agent]]/new-chat.tsx',
    // Files no spec is named after, a route, a stylesheet, words, an Add-on's page and a name nobody has used yet.
    'lib/uuid.mjs', 'app/api/numbers/route.ts', 'app/settings.css', 'lib/messages/areas/settings.en.json', 'components/not-mapped-yet.tsx',
    'addons/plan-board/public/app.js', 'lib/zz-new.ts',
    // What the app is served and set up from, outside those folders.
    'server.js', 'worker/index.mjs', 'tsconfig.json', 'next.config.mjs', 'scripts/web.sh', 'scripts/web-server.mjs', 'scripts/web-requests.mjs', 'public/logos/x.svg', 'supabase/migrations/20990101000000_x.sql', 'package-lock.json',
  ]) {
    const { run } = selectSpecs([path]);
    assert.deepEqual(run.filter(spec => journeys.includes(spec)), journeys, path);
    // The specs stage's own repeats are the one thing left out.
    assert.equal(selectSpecs([path], { repeated: journeys }).run.some(spec => journeys.includes(spec)), false, path);
  }
  // A change nobody could read is not one that touches nothing.
  assert.deepEqual(selectSpecs([]).run, journeys);
  for (const path of ['docs/testing.md', 'addons/plan-board/README.md', 'tests/numbers.spec.ts', 'scripts/area-specs.mjs', '.github/workflows/ci.yml']) {
    assert.deepEqual(selectSpecs([path]).run.filter(spec => journeys.includes(spec)), [], path);
  }
});

test('no time budget leaves the journeys out, and they take no other spec\'s room (#5096)', () => {
  const source = execFileSync('git', ['ls-files', '-z', 'app', 'lib', 'components', 'addons'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const options of [{}, { budget: 1 }, { times: { ...shardTimes(), ...Object.fromEntries(JOURNEY_SPECS.map(spec => [spec, 9000])) } }]) {
    const { run, left } = selectSpecs(source, options);
    for (const spec of JOURNEYS) {
      assert.ok(run.includes(spec), `${spec} runs`);
      assert.equal(left.includes(spec), false, `${spec} is not left`);
    }
    assert.ok(left.length > 0, 'the change is past the budget');
    assert.deepEqual(run.filter(spec => !JOURNEYS.includes(spec)), selectSpecs(source, { ...options, repeated: JOURNEYS }).run, 'the others are the ones that ran before');
    // One spec of the change's own runs beside them, however little room is left.
    assert.ok(run.length > JOURNEYS.length, run.join(' '));
  }
});
