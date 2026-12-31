import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { resolve } from 'node:path';
import { cloudWalk, inArea, overSpecBudget, specFileBudget, specJobSlowdown, specMinutesBudget, specRepeatSeconds, wholeSuite } from '../scripts/ci-areas.mjs';

// The first CI job decides which suites a change needs (#76, as Hermes `detect` and T3 Code `Changes` do): each suite
// runs only when the files it covers changed; main runs every suite unless the change is documents only.
const script = resolve('scripts/ci-areas.mjs');
const run = (args, input = '') => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', input });
const areas = (...paths) => Object.fromEntries(run(paths).trim().split('\n').map(line => line.split('=')));
const none = { components: 'false', database: 'false', integration: 'false', specs: 'false', install: 'false', smoke: 'false', boot: 'false' };
// The merge queue and main run the fast gate for a code change (#2800, decision 0175): the components, the database, the
// smoke set and the boot proof, never the browser shards or the install proof, which run after the merge in `Full suite
// after merge`. The repeated specs stage is a pull request's own (#2342, #2432).
const all = { components: 'true', database: 'true', integration: 'false', specs: 'false', install: 'false', smoke: 'true', boot: 'true' };
// An unknown change list asks a pull request for the light stage's suites only (#2494).
const unknownList = { ...all, specs: 'true', smoke: 'false', boot: 'false' };
// A pull request runs the light stage only (#2494): never the browser suite, the install proof, the smoke set or the boot
// proof, whatever changed.
const light = (components = 'false', database = 'false', specs = 'false') => ({ components, database, integration: 'false', specs, install: 'false', smoke: 'false', boot: 'false' });
// What the queue's and main's fast gate asks for (#2800): the smoke set and the boot proof, and no shard or install area.
const gate = answer => answer.smoke === 'true' && answer.boot === 'true' && answer.integration === 'false' && answer.install === 'false';
const mainAreas = (...paths) => Object.fromEntries(run(['--main', ...paths]).trim().split('\n').map(line => line.split('=')));

test('design, docs and Markdown run no suite', () => {
  assert.deepEqual(areas('design/conversation.html', 'docs/testing.md', 'docs/api/openapi.yaml', 'README.md', 'AGENTS.md'), none);
});

test('the register of tables and worker loops runs no long suite: its node test reads it (#1033)', () => {
  assert.deepEqual(areas('supabase/register.json', 'tests/register.test.mjs'), none);
  assert.deepEqual(areas('supabase/register.json', 'supabase/schema.sql').database, 'true');
});

// #2494: the CI definition, ci.sh, anything under scripts/, the Dockerfile, the install's own path (its compose files, env
// examples, work sandbox image and CI machine) and the proxy suite break everything, but a pull request runs the light
// stage for them as for any change: the merge queue runs the whole suite, and a session that wants it first dispatches
// the workflow with `full=true`. The dependencies run the component tests, which they change.
test('a change to the CI definition, ci.sh, scripts/, the Dockerfile or the install path runs the light stage on a pull request and the fast gate in the queue', () => {
  for (const path of [
    '.github/workflows/ci.yml', 'ci.sh', 'scripts/ci-areas.mjs', 'scripts/register.mjs', 'scripts/install.sh',
    'scripts/browser-shards.mjs', 'scripts/web-server.mjs', 'playwright.proxy.config.ts',
    'tests/proxy/production-shape.spec.ts', 'Dockerfile', '.dockerignore', 'docker-compose.install.yml', '.env.install.example',
    'sandbox/Dockerfile', '.github/actions/install-machine/action.yml',
  ]) {
    const pull = areas(path);
    assert.equal(pull.integration, 'false', path);
    assert.equal(pull.install, 'false', path);
    assert.ok(gate(mainAreas(path)), path);
  }
  assert.deepEqual(areas('.github/workflows/ci.yml', 'ci.sh', 'scripts/ci-areas.mjs'), light());
  for (const path of ['package.json', 'package-lock.json']) assert.deepEqual(areas(path), light('true'), path);
});

test('unit test and brand file changes run no long suite: static covers them on every PR', () => {
  // No screen reads brand/ (the wordmark is text in app/; the favicons are not imported).
  assert.deepEqual(areas('tests/unit.test.mjs', 'tests/hermes.test.mjs', 'brand/wordmark.png', 'brand/README.md'), none);
});

// Screens alone: the component tests prove how they behave, and their look is held to the design system (#805), so
// screens alone start no browser job. None of them runs the database or the install.
const screens = {
  'app/page.tsx': light('true'),
  'app/globals.css': light('true'),
  'components/shell/sidebar.tsx': light('true'),
  'lib/messages/areas/common.en.json': light('true'),
  'tests/components/message-box.test.tsx': light('true'),
};
for (const [path, expected] of Object.entries(screens)) {
  test(`${path} alone runs no journey, database or install`, () => assert.deepEqual(areas(path), expected));
}

test('screens together run the component tests only', () => {
  assert.deepEqual(areas(...Object.keys(screens)), light('true'));
});

// The journeys' own files: a pull request runs none of the browser suite for them (#2494), the queue and main run it.
test('a screen together with a file of the journeys\' area runs no browser suite on a pull request', () => {
  for (const path of ['tests/frame.spec.ts', 'app/api/health/route.ts', 'lib/engine.mjs']) {
    assert.equal(areas('app/page.tsx', 'lib/messages/areas/common.en.json', path).integration, 'false', path);
    assert.ok(gate(mainAreas('app/page.tsx', path)), path);
  }
});

// The request layer and server code under app/ (route handlers and server actions, where the server checks
// permissions): its journeys drive them and no component test does, so the queue's browser suite is what proves them.
for (const [path, components] of [
  ['instrumentation.ts', 'false'], ['postcss.config.mjs', 'true'], ['app/api/health/route.ts', 'true'],
]) {
  test(`${path} runs only the light stage on a pull request`, () => assert.deepEqual(areas(path), light(components)));
}

// A change to sign-in, sessions or Roles runs the whole suite on its pull request (ADR 0055, as amended): every suite
// `check` judges, the browser shards and the install areas among them. The queue and main keep their fast gate for it.
const whole = { components: 'true', database: 'true', integration: 'true', specs: 'false', install: 'true', smoke: 'false', boot: 'false' };
for (const path of [
  'proxy.ts', 'app/sign-in/form.tsx', 'app/join/submit/route.ts', 'app/auth/callback/route.ts', 'app/api/session/route.ts',
  'app/session-lost.ts', 'lib/supabase.ts', 'lib/cookie-session.mjs', 'lib/session-token.mjs', 'lib/company-reader.ts',
  'lib/member-roles.mjs', 'lib/plan-board-gate.mjs', 'addons/plan-board/store/access.mjs', 'app/member-actions.ts',
  // Four migrations of 2026-12-23 that changed them.
  'supabase/migrations/20270811036720_session_ended_at_the_api.sql', 'supabase/migrations/20270808009520_member_added_by_administrator.sql',
  'supabase/migrations/20270808009500_links_end_with_their_maker.sql', 'supabase/migrations/20270809039940_link_joins_its_holder.sql',
]) {
  test(`${path} runs the whole suite on a pull request, and the fast gate in the merge queue and on main`, () => {
    assert.deepEqual(areas('docs/testing.md', path), whole);
    assert.ok(gate(mainAreas(path)), path);
  });
}

test('a changed browser spec is still repeated beside the whole suite, unless it is past the repeat\'s budget', () => {
  assert.deepEqual(areas('proxy.ts', 'tests/frame.spec.ts'), { ...whole, specs: 'true' });
  assert.deepEqual(areas('proxy.ts', ...Array.from({ length: specFileBudget + 1 }, (_, n) => `tests/s${n}.spec.ts`)), whole);
});

test('what only sounds like sign-in, a session or a Role does not run the whole suite', () => {
  for (const path of [
    'lib/route-permissions.mjs', 'lib/route-permissions/members.mjs', // a new route's row, held by its own node tests
    'lib/engine/sessions.mjs', 'lib/company-sign-in.mjs', // the Engine's sessions, and a provider's account
    'lib/ready-roles.ts', 'lib/web-role.mjs', // an Agent's role, and a process's
    'tests/sign-in.spec.ts', 'docs/adr/0051-an-outside-assistant-acts-as-the-person-through-gtmworkss-gate.md',
    'supabase/migrations/20270811036720_session_ended_at_the_api.verify.sql',
    'supabase/migrations/20270807042020_numbers_layouts.sql', // its policies ask who is a Member, and change nobody's
    'supabase/migrations/20990101000000_gone.sql',
  ]) assert.equal(wholeSuite([path]), false, path);
});

test('a migration\'s SQL says whether it changes sign-in, sessions or Roles, and its comments do not', () => {
  const says = sql => wholeSuite(['supabase/migrations/1_a.sql'], () => sql);
  for (const sql of [
    'create or replace function public.can_manage_company(target uuid) returns boolean as $$ select true $$;',
    'CREATE FUNCTION public.is_member(c uuid) RETURNS boolean', 'drop function if exists public.claim_password_link(text);',
    'alter policy member_insert on public.members with check (true);', 'create trigger t after update\n on public.members for each row',
    'alter table public.members add column a int;', "alter role authenticator set pgrst.db_pre_request = 'public.other';",
  ]) assert.equal(says(sql), true, sql);
  for (const sql of [
    '-- alter table public.members\ncreate table public.things (id uuid);',
    'create policy things_read on public.things using (public.is_member(company_id));',
    'create policy a on public.things using (true);\nselect 1 from public.members;', 'alter table public.members_seen add column a int;',
  ]) assert.equal(says(sql), false, sql);
});

// Screens tested as components (#81): a screen, a component, the library they import, or a component test runs them,
// and so does the stylesheet build the motion test reads (#127).
for (const path of [
  'app/conversation-composer.tsx', 'components/agent-face.tsx', 'lib/messages/areas/common.en.json', 'tests/components/message-box.test.tsx', 'vitest.config.mts',
  'postcss.config.mjs', 'tests/offline.mjs',
]) {
  test(`${path} runs the component tests`, () => assert.equal(areas(path).components, 'true'));
}
// The motion table feeds the motion component test and the shell's button sweep in tests/frame.spec.ts (#127, #271).
test('tests/motion-table.mjs runs the component tests and no browser suite or install on a pull request', () => {
  assert.deepEqual(areas('tests/motion-table.mjs'), light('true'));
});
// The design reference is read only by the comparison tool (#271): a change to it runs no CI suite.
test('design-reference-layout/app/index.html runs no long suite', () => assert.deepEqual(areas('design-reference-layout/app/index.html'), none));
for (const path of ['worker/index.mjs', 'supabase/seed.sql', 'tests/frame.spec.ts', 'tests/unit.test.mjs', 'server.js']) {
  test(`${path} does not run the component tests`, () => assert.equal(areas(path).components, 'false'));
}

// #2494: a pull request's head runs no install area, not even for the install's own files or the code that starts an
// Agent's Turn (which #2368 once ran there), and no browser shard. The queue and main run the fast gate for any code
// change (#1219, #2800), and the full suite runs after the merge.
for (const path of [
  'lib/engine.mjs', 'lib/i18n/messages.en.json', 'worker/index.mjs', 'next.config.mjs', 'server.js',
  'lib/engine/turns/send.mjs', 'lib/model-failure.mjs', 'lib/conversation-start.mjs', 'lib/open-turns.mjs',
  'Dockerfile', 'docker-compose.install.yml', '.env.install.example', 'scripts/install.sh', 'scripts/get.sh',
  'scripts/ci-install-check.sh', 'scripts/ci-install-lib.sh', 'scripts/ci-install-machine.sh',
  '.github/actions/install-machine/action.yml', 'playwright.install.config.ts', 'tests/install/rate-limit.install.ts',
  '.github/workflows/release.yml', 'sandbox/Dockerfile', 'sandbox/entrypoint.sh', 'lib/work-sandbox-image.mjs',
  'scripts/check-work-sandbox.mjs', 'scripts/engine-managed.yml', 'scripts/engine-template.yml',
  'scripts/check-install-profiles.mjs', 'tests/check-install-profiles.test.mjs', 'addons/plan-board/pages.mjs',
]) {
  test(`${path} runs no browser shard and no install area on a pull request, and the fast gate in the merge queue and on main`, () => {
    const pull = areas(path);
    assert.equal(pull.integration, 'false');
    assert.equal(pull.install, 'false');
    assert.ok(gate(mainAreas(path)));
  });
}

// #2342, #2432: the repeated specs stage repeats a pull request's own spec files ten times, and nothing a changed helper
// imports: the merge queue runs the whole suite once.
test('a browser spec a pull request adds or changes runs the repeated specs stage', () => {
  for (const path of ['tests/frame.spec.ts', 'tests/plan-board/board.spec.ts']) assert.equal(areas('docs/testing.md', path).specs, 'true', path);
});

test('a pull request that changes only a browser spec runs the specs stage and nothing else heavy (#2494)', () => {
  assert.deepEqual(areas('tests/frame.spec.ts'), light('false', 'false', 'true'));
});

test('a test helper, a node test, a component test, an install test, a proxy spec or a document runs no repeated specs stage', () => {
  for (const path of [
    'tests/sign-in.ts', 'tests/fresh-seed.ts', 'tests/offline-browser.ts', 'tests/lane.mjs', 'tests/fake-hermes.mjs',
    'tests/fake-hermes-socket.mjs', 'tests/fake-hermes-socket/turns.mjs',
    'tests/engine-routes.mjs', 'tests/motion-table.mjs', 'tests/offline.mjs', 'tests/smtp-catcher.mjs', 'tests/ui-words.mjs',
    'tests/unit.test.mjs', 'tests/ci-areas.test.mjs', 'tests/components/message-box.test.tsx',
    'tests/db.sh', 'tests/install/rate-limit.install.ts', 'tests/proxy/production-shape.spec.ts', 'docs/testing.md',
  ]) assert.equal(areas('docs/testing.md', path).specs, 'false', path);
});

test('the repeated specs stage never runs in the merge queue or on main', () => {
  for (const path of ['tests/frame.spec.ts', 'tests/plan-board/board.spec.ts']) {
    assert.equal(areas(path).specs, 'true', path);
    assert.equal(mainAreas(path).specs, 'false', path);
  }
});

// #2317: a mechanical change to hundreds of spec files cannot repeat ten times in one job of 90 minutes, however long the
// limit: over the budget the pull request runs the browser suite once, in its shards, and no repeat.
const specs = count => Array.from({ length: count }, (_, index) => `tests/budget-${index}.spec.ts`);
test('a pull request that changes no more browser spec files than the budget repeats them', () => {
  assert.equal(specFileBudget, 10);
  assert.equal(run(['--spec-budget']).trim(), String(specFileBudget));
  assert.deepEqual(areas(...specs(specFileBudget)), light('false', 'false', 'true'));
  assert.equal(overSpecBudget(specs(specFileBudget)), false);
});

test('a pull request that changes more browser spec files than the budget runs the browser suite once and repeats none (#2317)', () => {
  const pull = areas(...specs(specFileBudget + 1));
  assert.deepEqual(pull, { ...light(), integration: 'true' });
  assert.equal(overSpecBudget(specs(specFileBudget + 1)), true);
  // The count is of spec files only: helpers, node tests and the proxy suite's specs add none.
  assert.equal(areas(...specs(specFileBudget), 'tests/sign-in.ts', 'tests/lane.mjs', 'tests/proxy/production-shape.spec.ts').specs, 'true');
  assert.equal(areas(...specs(specFileBudget), 'tests/sign-in.ts').integration, 'false');
});

// #3745: the count alone let the role check and the layout walk, about 25 measured minutes between them, ask for ten
// repeats that ran out the job's 90 minutes every time (PR #3738, run 50475165640). The repeat is planned by their measured
// time as well (tests/browser-shard-times.json), on the job's four lanes: past `specMinutesBudget`, the pull request runs
// the browser suite once in its shards, as one over the count does.
test('a pull request whose browser specs repeat past the budget of minutes runs the browser suite once and repeats none (#3745)', () => {
  const pull = areas('tests/role-check.spec.ts', 'tests/layout-walk.spec.ts');
  assert.equal(pull.specs, 'false');
  assert.equal(pull.integration, 'true');
  assert.equal(overSpecBudget(['tests/role-check.spec.ts', 'tests/layout-walk.spec.ts']), true);
  // Two short specs still repeat.
  assert.deepEqual(areas('tests/agent-voice.spec.ts', 'tests/agent-face.spec.ts'), light('false', 'false', 'true'));
  // The plan comes from the times given: a spec with none counts as the middle measured one, as the shards count it.
  const times = { 'slow.spec.ts': specMinutesBudget * 60 / specJobSlowdown, 'short.spec.ts': 20, 'other.spec.ts': 20, 'third.spec.ts': 30 };
  assert.equal(overSpecBudget(['tests/slow.spec.ts'], times), true);
  assert.equal(overSpecBudget(['tests/short.spec.ts', 'tests/new.spec.ts'], times), false);
  assert.equal(specRepeatSeconds(['tests/short.spec.ts', 'tests/new.spec.ts', 'tests/sign-in.ts'], times), (20 + 20) * 10 / 4 * specJobSlowdown);
  // No measured times leave the count alone to decide.
  assert.equal(overSpecBudget(['tests/role-check.spec.ts', 'tests/layout-walk.spec.ts'], {}), false);
});

// #3756: the role check, its time kept as 950 s, took about 2250 s a repeat in the `specs` job, so ten of it planned 47.5
// minutes and ran out the 90 (PR #3738, run 50504638606). The plan scales the shard times by the job's measured slowdown,
// and the role check alone runs the browser suite once in the shards.
test('a pull request changing only the role check runs the browser suite once, planned at the specs job\'s own pace (#3756)', () => {
  const pull = areas('tests/role-check.spec.ts');
  assert.equal(pull.specs, 'false');
  assert.equal(pull.integration, 'true');
  assert.equal(overSpecBudget(['tests/role-check.spec.ts']), true);
  // A short spec still repeats.
  assert.deepEqual(areas('tests/agent-voice.spec.ts'), light('false', 'false', 'true'));
  assert.equal(overSpecBudget(['tests/agent-voice.spec.ts']), false);
});

test('a list of changed files that is empty or cannot be read runs the cloud walk, one with none of its files does not', () => {
  assert.equal(run(['--cloud-walk']), 'true\n');
  assert.equal(run(['--cloud-walk'], 'docs/a page.md\0app/c/[slug]/numbers/page.tsx\0'), 'true\n');
  assert.equal(run(['--cloud-walk'], 'docs/a page.md\0tests/app/page.test.mjs\0'), 'false\n');
  assert.equal(cloudWalk(['app/README.md']), false);
});

test('the budget changes nothing in the merge queue, on main or for an unknown change list', () => {
  assert.deepEqual(mainAreas(...specs(specFileBudget + 1)), all);
  assert.equal(run([], '\0').trim().includes('integration=true'), false);
});

test('a migration runs the database tests on a pull request, and the fast gate in the merge queue and on main', () => {
  for (const path of ['supabase/migrations/20260101000000_x.sql', 'supabase/schema.sql', 'supabase/config.toml']) {
    assert.deepEqual(areas(path), light('false', 'true'), path);
    assert.deepEqual(mainAreas(path), all, path);
  }
});

for (const path of [
  'supabase/migrations/20260101000000_x.sql', 'supabase/tests/foundation.sql', 'supabase/config.toml',
  'scripts/check-rls.sql', 'scripts/verify-db.mjs', 'scripts/local-default-privileges.sql',
  'tests/db.sh', 'tests/first-run-migration.mjs', 'tests/bootstrap-db.mjs', 'tests/hosted-default-privileges.mjs',
  'tests/sql-statements.mjs',
  // tests/bootstrap-db.mjs runs this file's SQL against the real constraints and triggers.
  'scripts/bootstrap-owner.mjs',
  // The verify session, the migration replays' shared pgTAP runner and the stack's cached images (#259).
  'scripts/verify-db-session.mjs', 'tests/pgtap.mjs', 'tests/verify-db-session-canary.sql', 'scripts/supabase-images.sh',
]) {
  test(`${path} runs the database tests`, () => assert.equal(areas('app/page.tsx', path).database, 'true'));
}

// The files the browser suite covers: `scripts/browser-shards.mjs` places a changed file on the specs that drive it from
// this list (`./ci.sh integration --light`, run by hand), and the queue and main run the fast gate for any of them (#2800).
for (const path of [
  'tests/frame.spec.ts', 'tests/proxy/production-shape.spec.ts', 'tests/sign-in.ts',
  'tests/lane.mjs', 'tests/fake-hermes.mjs', 'tests/fake-hermes-socket.mjs', 'tests/fake-hermes-socket/turns.mjs',
  'tests/offline.mjs', 'tests/offline-browser.ts', 'tests/engine-routes.mjs', 'tests/smtp-catcher.mjs', 'tests/ui-words.mjs',
  'playwright.config.ts', 'playwright.proxy.config.ts', 'scripts/web.sh', 'scripts/local-db.sh',
  'scripts/proxy-stack.sh', 'scripts/ci-image.sh', 'supabase/seed.sql',
  // The first-run and screen specs import its reset helpers; every browser lane is built from the migrations, the
  // stack configuration and the local default privileges (scripts/local-db.sh).
  'scripts/first-run-db.mjs', 'scripts/local-default-privileges.sql', 'supabase/migrations/20260101000000_x.sql', 'supabase/config.toml',
  // The image job builds the app image and the browser suite loads that build; the proxy suite runs inside it
  // (scripts/proxy-stack.sh, #403).
  'Dockerfile', '.dockerignore',
  // Every lane's stack starts from the cached images (#259).
  'scripts/supabase-images.sh',
  // The public-assets browser test reads every file under public/, Markdown included.
  'public/nested/README.md',
  // The shards' split by measured time and its times move spec files between shards (#653).
  'scripts/browser-shards.mjs', 'tests/browser-shard-times.json',
  // The cloud walk runs with the browser suite's area (#1221): the stack it brings up, its fake Engine and the walk.
  'scripts/cloud-up.sh', 'scripts/cloud-verify.mjs', 'scripts/cloud-hermes.mjs', 'scripts/cloud-session-setup.sh',
]) {
  test(`${path} is in the browser suite's area, and starts the fast gate in the merge queue`, () => {
    assert.equal(inArea('integration', path), true);
    assert.ok(gate(mainAreas('docs/testing.md', path)));
  });
}

// A name that only looks like the fake Engine's chat socket, and the note about it under tests/rows/, are in no suite's
// area (#1819).
test('a file whose name only looks like the fake Engine\'s chat socket is in no browser suite area', () => {
  for (const path of ['tests/fake-hermes-sockets.mjs', 'tests/rows/fake-hermes-socket.mjs.md']) {
    assert.equal(inArea('integration', path), false, path);
  }
});

test('the install browser check is not a browser suite file, and a browser spec runs no install area', () => {
  assert.equal(inArea('integration', 'tests/install/rate-limit.install.ts'), false);
  assert.equal(areas('tests/frame.spec.ts').install, 'false');
});

test('the fast gate runs on main for a change to the CI definition or the dependencies, and a pull request never asks for the browser suite or the install proof', () => {
  for (const path of ['.github/workflows/ci.yml', 'ci.sh', 'scripts/ci-areas.mjs', 'scripts/ci-verdict.mjs', 'scripts/ci-runner.mjs', 'scripts/ci-fast.mjs', 'package.json', 'package-lock.json']) {
    assert.deepEqual(mainAreas(path), all, path);
    assert.equal(areas(path).integration, 'false', path);
    assert.equal(areas(path).install, 'false', path);
  }
});

test('on main the fast gate runs unless every file is a document', () => {
  assert.deepEqual(mainAreas('app/page.tsx', 'README.md'), all);
  assert.deepEqual(mainAreas('docs/testing.md', 'design/a.html'), none);
  assert.deepEqual(mainAreas('public/README.md'), all);
});

test('stdin accepts NUL-separated git paths without splitting spaces or newlines', () => {
  assert.equal(run([], 'docs/a page.md\0docs/a\npage.md\0'), 'components=false\ndatabase=false\nintegration=false\nspecs=false\ninstall=false\nsmoke=false\nboot=false\n');
  assert.equal(run([], 'docs/a page.md\0app/a page.tsx\0'), 'components=true\ndatabase=false\nintegration=false\nspecs=false\ninstall=false\nsmoke=false\nboot=false\n');
  assert.equal(run(['--main'], 'app/a page.tsx\0'), 'components=true\ndatabase=true\nintegration=false\nspecs=false\ninstall=false\nsmoke=true\nboot=true\n');
});

// An unknown change list asks a pull request for the suites its light stage runs, never for the queue's.
test('an empty, malformed or unreadable list runs every suite the event runs', t => {
  for (const paths of [[], [''], ['docs/../app/page.tsx'], ['/docs/guide.md'], ['docs//guide.md']]) {
    assert.deepEqual(areas(...paths), unknownList, JSON.stringify(paths));
  }
  assert.equal(run([], 'docs/guide.md\0\0'), 'components=true\ndatabase=true\nintegration=false\nspecs=true\ninstall=false\nsmoke=false\nboot=false\n');
  assert.equal(run(['--main'], 'docs/guide.md\0\0'), 'components=true\ndatabase=true\nintegration=false\nspecs=false\ninstall=false\nsmoke=true\nboot=true\n');
  const directory = openSync('.', 'r');
  t.after(() => closeSync(directory));
  const unreadable = spawnSync(process.execPath, [script], { encoding: 'utf8', stdio: [directory, 'pipe', 'pipe'] });
  assert.equal(unreadable.status, 0);
  assert.equal(unreadable.stdout, 'components=true\ndatabase=true\nintegration=false\nspecs=true\ninstall=false\nsmoke=false\nboot=false\n');
});
