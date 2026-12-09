import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { resolve } from 'node:path';

// The first CI job decides which suites a change needs (#76, as Hermes `detect` and T3 Code `Changes` do): each suite
// runs only when the files it covers changed; main runs every suite unless the change is documents only.
const script = resolve('scripts/ci-areas.mjs');
const run = (args, input = '') => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', input });
const areas = (...paths) => Object.fromEntries(run(paths).trim().split('\n').map(line => line.split('=')));
const none = { components: 'false', database: 'false', integration: 'false', specs: 'false', install: 'false' };
// A change that breaks everything runs the full check on a pull request too (#2364), but never the repeated specs stage:
// it runs only when a browser spec changed (#2342, #2432).
const all = { components: 'true', database: 'true', integration: 'true', specs: 'false', install: 'true' };
const everySuite = { ...all, specs: 'true' };

test('design, docs and Markdown run no suite', () => {
  assert.deepEqual(areas('design/conversation.html', 'docs/testing.md', 'docs/api/openapi.yaml', 'README.md', 'AGENTS.md'), none);
});

test('the register of tables and worker loops runs no long suite: its node test reads it (#1033)', () => {
  assert.deepEqual(areas('supabase/register.json', 'tests/register.test.mjs'), none);
  assert.deepEqual(areas('supabase/register.json', 'supabase/schema.sql').database, 'true');
});

// #2364: the CI definition, ci.sh, anything under scripts/, the Dockerfile, the install's own path (its compose files,
// env examples, work sandbox image and CI machine) and the proxy suite break everything, so a pull request that touches
// one runs the full check, as the merge queue and main do.
test('a change to the CI definition, ci.sh, scripts/, the Dockerfile or the install path runs every suite on a pull request', () => {
  for (const path of [
    '.github/workflows/ci.yml', 'ci.sh', 'scripts/ci-areas.mjs', 'scripts/register.mjs', 'scripts/install.sh',
    'scripts/local-db.sh', 'scripts/browser-shards.mjs', 'scripts/web-server.mjs', 'playwright.proxy.config.ts',
    'tests/proxy/production-shape.spec.ts', 'Dockerfile', '.dockerignore', 'docker-compose.install.yml', '.env.install.example',
    'sandbox/Dockerfile', '.github/actions/install-machine/action.yml', 'package.json', 'package-lock.json',
  ]) assert.deepEqual(areas(path), all, path);
});

test('unit test and brand file changes run no long suite: static covers them on every PR', () => {
  // No screen reads brand/ (the wordmark is text in app/; the favicons are not imported).
  assert.deepEqual(areas('tests/unit.test.mjs', 'tests/hermes.test.mjs', 'brand/wordmark.png', 'brand/README.md'), none);
});

// Screens alone: the component tests prove how they behave, and their look is held to the design system (#805), so
// screens alone start no browser job. None of them runs the database or the install.
const screens = {
  'app/page.tsx': { components: 'true', database: 'false', integration: 'false', specs: 'false', install: 'false' },
  'app/globals.css': { components: 'true', database: 'false', integration: 'false', specs: 'false', install: 'false' },
  'components/shell/sidebar.tsx': { components: 'true', database: 'false', integration: 'false', specs: 'false', install: 'false' },
  'lib/messages/en.json': { components: 'true', database: 'false', integration: 'false', specs: 'false', install: 'false' },
  'tests/components/message-box.test.tsx': { components: 'true', database: 'false', integration: 'false', specs: 'false', install: 'false' },
};
for (const [path, expected] of Object.entries(screens)) {
  test(`${path} alone runs no journey, database or install`, () => assert.deepEqual(areas(path), expected));
}

test('screens together run the component tests only', () => {
  assert.deepEqual(areas(...Object.keys(screens)), { components: 'true', database: 'false', integration: 'false', specs: 'false', install: 'false' });
});

test('a screen together with a file of the journeys\' area runs the light browser check', () => {
  for (const path of ['tests/frame.spec.ts', 'app/api/health/route.ts', 'lib/engine.mjs']) {
    assert.equal(areas('app/page.tsx', 'lib/messages/en.json', path).integration, 'light', path);
  }
});

// The request layer and server code under app/ (route handlers and server actions, where the server checks
// permissions) run the light browser check: its journeys drive them and no component test does. They need no install.
for (const [path, components] of [
  ['middleware.ts', 'false'], ['instrumentation.ts', 'false'], ['postcss.config.mjs', 'true'],
  ['app/api/health/route.ts', 'true'], ['app/sign-in/actions.ts', 'true'],
]) {
  test(`${path} runs the light browser check and neither the database nor the install`, () => {
    assert.deepEqual(areas(path), { components, database: 'false', integration: 'light', specs: 'false', install: 'false' });
  });
}

// Screens tested as components (#81): a screen, a component, the library they import, or a component test runs them,
// and so does the stylesheet build the motion test reads (#127).
for (const path of [
  'app/conversation-composer.tsx', 'components/agent-face.tsx', 'lib/messages/en.json', 'tests/components/message-box.test.tsx', 'vitest.config.mts',
  'postcss.config.mjs', 'tests/offline.mjs',
]) {
  test(`${path} runs the component tests`, () => assert.equal(areas(path).components, 'true'));
}
// The motion table feeds the motion component test and the shell's button sweep in tests/frame.spec.ts (#127, #271).
test('tests/motion-table.mjs runs the component tests and the light browser check, and neither the database nor the install', () => {
  assert.deepEqual(areas('tests/motion-table.mjs'), { ...none, components: 'true', integration: 'light' });
});
// The frozen design reference is read only by the comparison tool (#271): a change to it runs no CI suite.
test('design-reference/index.html runs no long suite', () => assert.deepEqual(areas('design-reference/index.html'), none));
for (const path of ['worker/index.mjs', 'supabase/seed.sql', 'tests/frame.spec.ts', 'tests/unit.test.mjs', 'server.js']) {
  test(`${path} does not run the component tests`, () => assert.equal(areas(path).components, 'false'));
}

// On a pull request the install proofs run only for the install's own files (#1544). The code they drive against the
// real bundled Hermes (the library, the worker, the server the image runs, the migrations; the browser suite uses fake
// engines) meets them in a group of the merge queue and on main, where every suite runs: no commit reaches main
// without every install area (#1219). Running them on the pull request too made each change pay for them twice.
const mainAreas = (...paths) => Object.fromEntries(run(['--main', ...paths]).trim().split('\n').map(line => line.split('=')));
for (const path of ['lib/engine.mjs', 'lib/i18n/messages.en.json', 'worker/index.mjs', 'next.config.mjs', 'server.js']) {
  test(`${path} runs the light browser check and, on a pull request, no install area`, () => {
    assert.deepEqual(areas(path), { components: /^lib\//.test(path) ? 'true' : 'false', database: 'false', integration: 'light', specs: 'false', install: 'false' });
  });
  test(`${path} meets every install area in the merge queue and on main`, () => assert.equal(mainAreas(path).install, 'true'));
}

// #2342, #2432: the repeated specs stage repeats a pull request's own spec files ten times, and nothing a changed helper
// imports: the light `integration` job runs those once and the merge queue the whole suite.
test('a browser spec a pull request adds or changes runs the repeated specs stage', () => {
  for (const path of ['tests/frame.spec.ts', 'tests/plan-board/board.spec.ts']) assert.equal(areas('docs/testing.md', path).specs, 'true', path);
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

test('a migration runs the database tests and the light browser check on a pull request, and the install areas in the merge queue and on main', () => {
  for (const path of ['supabase/migrations/20260101000000_x.sql', 'supabase/schema.sql', 'supabase/config.toml']) {
    assert.equal(areas(path).database, 'true', path);
    assert.equal(areas(path).install, 'false', path);
    assert.equal(mainAreas(path).install, 'true', path);
  }
  assert.equal(areas('supabase/migrations/20260101000000_x.sql').integration, 'light');
});

test('a pull request that changes the library and one of the install\'s own files runs every install area', () => {
  assert.equal(areas('lib/engine.mjs', 'scripts/install.sh').install, 'true');
  assert.equal(areas('lib/engine/turns/send.mjs', 'scripts/install.sh').install, 'true');
  assert.equal(areas('lib/engine.mjs', 'supabase/migrations/20260101000000_x.sql', 'worker/index.mjs').install, 'false');
});

// #2368: the code that starts an Agent's Turn runs the two install areas that start one on a real install, agents and
// companies. A Turn it breaks otherwise meets them first in a group of the merge queue, where one entry held the whole
// queue for hours (#2318, 2026-12-09); the other install areas still wait for the queue and main.
const turnAreas = { components: 'true', database: 'false', integration: 'light', specs: 'false', install: 'agents,companies' };
for (const path of [
  'lib/engine/turns/send.mjs', 'lib/engine/model-failure.mjs', 'lib/conversation-start.mjs', 'lib/open-turns.mjs',
]) {
  test(`${path} alone runs the agents and companies install areas`, () => assert.deepEqual(areas(path), turnAreas));
  test(`${path} meets every install area in the merge queue and on main`, () => assert.equal(mainAreas(path).install, 'true'));
}
// A catalogue file changes no install area: the Turn reads its own words from it, but #2368's level is the code that
// starts the Turn, not every file it reads.
test('a catalogue file alone runs no install area', () => {
  assert.deepEqual(areas('lib/messages/en.json'), { components: 'true', database: 'false', integration: 'false', specs: 'false', install: 'false' });
});
// The image and its build inputs are the install's own files: every area runs, and every suite (#2364).
test('a Dockerfile change runs every install area and every suite', () => {
  assert.deepEqual(areas('Dockerfile'), all);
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
  test(`${path} starts the browser check`, () => assert.notEqual(areas('docs/testing.md', path).integration, 'false'));
}

// A name that only looks like the fake Engine's chat socket, and the note about it under tests/rows/, run no suite (#1819).
test('a file whose name only looks like the fake Engine\'s chat socket runs no browser suite', () => {
  for (const path of ['tests/fake-hermes-sockets.mjs', 'tests/rows/fake-hermes-socket.mjs.md']) {
    assert.equal(areas('docs/testing.md', path).integration, 'false', path);
  }
});

for (const path of [
  'Dockerfile', '.dockerignore', 'docker-compose.install.yml', '.env.install.example', 'scripts/install.sh', 'scripts/get.sh',
  'scripts/install-db.sql', 'scripts/check-install-proxy.mjs', 'scripts/check-install-learning.py', 'scripts/check-hermes-keys.py', 'scripts/release-assets.mjs',
  'scripts/company-password-link.mjs',
  'scripts/ci-install-check.sh', 'scripts/ci-install-lib.sh', 'scripts/ci-install-machine.sh', '.github/actions/install-machine/action.yml',
  'scripts/check-rls.sql', 'scripts/verify-db.mjs', 'scripts/forged-identity.mjs',
  'playwright.install.config.ts', 'tests/install/rate-limit.install.ts', '.github/workflows/release.yml',
]) {
  test(`${path} runs the install suite`, () => assert.equal(areas('app/page.tsx', path).install, 'true'));
}

test('the install browser check is not a browser suite file, and a browser spec is not an install file', () => {
  assert.equal(areas('tests/install/rate-limit.install.ts').integration, 'false');
  assert.equal(areas('tests/frame.spec.ts').install, 'false');
});

test('the install job\'s profile proof and its unit test run the install suite', () => {
  assert.deepEqual(areas('scripts/check-install-profiles.mjs'), all, 'a scripts/ path runs every suite (#2364)');
  assert.deepEqual(areas('tests/check-install-profiles.test.mjs'), { components: 'false', database: 'false', integration: 'false', specs: 'false', install: 'true' });
});

// The work sandbox image (#392, ADR 0020): its one build file and the files it adds, the module that reads its pin, and
// the check the install job runs against the built image. A change to any of them changes what the install gets.
test('the work sandbox image, its build files and its check run the install suite', () => {
  for (const path of [
    'sandbox/Dockerfile', 'sandbox/entrypoint.sh', 'sandbox/sshd_config', 'sandbox/check/arabic.html', 'sandbox/check/arabic.mjs',
    'lib/work-sandbox-image.mjs', 'scripts/check-work-sandbox.mjs',
  ]) assert.equal(areas('README.md', path).install, 'true', path);
});

// The Company's sandbox template and the Engine's managed pin (#393): a change to either changes what an install starts,
// so it runs the install suite.
test('the work sandbox template and the Engine\'s managed pin run the install suite', () => {
  for (const path of ['scripts/engine-managed.yml', 'scripts/engine-managed.env', 'scripts/engine-listener-address.py', 'scripts/engine-listener-address.sh', 'scripts/engine-ssh-sync-files.sh', 'scripts/engine-codex-accounts.sh', 'scripts/engine-pool-order.sh', 'scripts/check-engine-pool-order.py', 'scripts/engine-dashboard-theme.yaml', 'scripts/engine-dashboard-theme.sh', 'scripts/engine-template.yml']) {
    assert.equal(areas('README.md', path).install, 'true', path);
  }
});

test('the CI definition itself and the dependencies run every suite', () => {
  for (const path of ['.github/workflows/ci.yml', 'ci.sh', 'scripts/ci-areas.mjs', 'scripts/ci-verdict.mjs', 'scripts/ci-runner.mjs', 'scripts/ci-fast.mjs', 'package.json', 'package-lock.json']) {
    assert.deepEqual(areas(path), all, path);
  }
});

test('on main every suite runs unless every file is a document', () => {
  assert.deepEqual(Object.fromEntries(run(['--main', 'app/page.tsx', 'README.md']).trim().split('\n').map(line => line.split('='))), all);
  assert.deepEqual(Object.fromEntries(run(['--main', 'docs/testing.md', 'design/a.html']).trim().split('\n').map(line => line.split('='))), none);
  assert.deepEqual(Object.fromEntries(run(['--main', 'public/README.md']).trim().split('\n').map(line => line.split('='))), all);
});

test('stdin accepts NUL-separated git paths without splitting spaces or newlines', () => {
  assert.equal(run([], 'docs/a page.md\0docs/a\npage.md\0'), 'components=false\ndatabase=false\nintegration=false\nspecs=false\ninstall=false\n');
  assert.equal(run([], 'docs/a page.md\0tests/install/rate-limit.install.ts\0'), 'components=false\ndatabase=false\nintegration=false\nspecs=false\ninstall=true\n');
  assert.equal(run(['--main'], 'app/a page.tsx\0'), 'components=true\ndatabase=true\nintegration=true\nspecs=false\ninstall=true\n');
});

test('an empty, malformed or unreadable list runs every suite', t => {
  for (const paths of [[], [''], ['docs/../app/page.tsx'], ['/docs/guide.md'], ['docs//guide.md']]) {
    assert.deepEqual(areas(...paths), everySuite, JSON.stringify(paths));
  }
  assert.equal(run([], 'docs/guide.md\0\0'), 'components=true\ndatabase=true\nintegration=true\nspecs=true\ninstall=true\n');
  const directory = openSync('.', 'r');
  t.after(() => closeSync(directory));
  const unreadable = spawnSync(process.execPath, [script], { encoding: 'utf8', stdio: [directory, 'pipe', 'pipe'] });
  assert.equal(unreadable.status, 0);
  assert.equal(unreadable.stdout, 'components=true\ndatabase=true\nintegration=true\nspecs=true\ninstall=true\n');
});

