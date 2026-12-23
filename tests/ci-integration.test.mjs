import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';

// A browser shard starts with its browser ready and the suite runs in ten shards (#404, spec #401, #653, #710, #755): the browser comes
// from the cache the fast job keeps, and a miss installs Chromium alone, because the runner image already has its system
// packages and fonts. So no shard downloads a browser, a package or a font during a run, and a slow mirror cannot add
// ten minutes to a pull request. The ten shards pass --shard to ci.sh, which splits them by measured time (#653), each uploads its own artifacts, and one
// red shard leaves the others running. The browser job is read from the real workflow, and the check script from the
// real ci.sh.
const workflow = () => load(readFileSync('.github/workflows/ci.yml', 'utf8'));

// Every string a job holds: a system-package install hides in a step's script, its name or an action's input.
const texts = value => typeof value === 'string' ? [value]
  : Array.isArray(value) ? value.flatMap(texts)
    : value && typeof value === 'object' ? Object.values(value).flatMap(texts) : [];

const pricey = /--with-deps|install-deps|\bapt(?:-get)?\b|ldd/;

test('the browser suite runs as ten shards, and a red shard leaves the others running', () => {
  const { integration } = workflow().jobs;
  assert.deepEqual(integration.strategy['fail-fast'], false);
  // #2494: no leg is a pull request's own; the queue, main and a manual `full=true` run every shard.
  // A manual run with `repeat` (#2566) runs the shards its planner splits by time; any other run gets all ten (tests/ci-repeat.test.mjs).
  assert.equal(integration.strategy.matrix.shard, "${{ fromJSON(needs.changes.outputs.repeat-shards || '[1,2,3,4,5,6,7,8,9,10]') }}");
});

test('each shard runs its tenth of the browser suite from the image the image job built', () => {
  const { integration } = workflow().jobs;
  const suite = integration.steps.find(step => step.name === 'integration');
  assert.equal(suite.run, './ci.sh integration --shard=${{ matrix.shard }}/10');
  assert.equal(suite.env.CI_IMAGE_PREBUILT, 'true');
  // Every shard loads the image; none reads the full history a change's diff needs, and so checks out its one commit.
  for (const name of ['download the image', 'load the image']) {
    assert.equal(integration.steps.find(step => step.name === name).if, undefined, name);
  }
  const checkout = integration.steps.find(step => (step.uses ?? '').startsWith('actions/checkout@'));
  assert.equal(checkout.with, undefined);
});

test('each shard uploads its own screenshots, report and server logs', () => {
  const { integration } = workflow().jobs;
  const uploads = integration.steps.filter(step => step.uses?.startsWith('actions/upload-artifact@'));
  assert.ok(uploads.length >= 3);
  for (const upload of uploads) assert.match(upload.with.name, /-\$\{\{ matrix\.shard \}\}$/, upload.with.name);
});

test('the integration job installs no system package: no apt, no --with-deps', () => {
  const { integration } = workflow().jobs;
  for (const text of texts(integration)) assert.doesNotMatch(text, pricey, text);
});

test('the browser comes from the fast job\'s cache, keyed by its version and the runner image, installed alone on a miss', () => {
  const { fast, integration } = workflow().jobs;
  const browserCache = steps => steps.filter(step => step.uses?.startsWith('actions/cache/') && step.with?.path === '~/.cache/ms-playwright');
  const [fastRestore] = browserCache(fast.steps);
  assert.ok(fastRestore, 'the fast job keeps the browser cache');
  const restore = integration.steps.find(step => step.uses?.startsWith('actions/cache/restore@') && step.with.path === '~/.cache/ms-playwright');
  const save = integration.steps.find(step => step.uses?.startsWith('actions/cache/save@') && step.with.path === '~/.cache/ms-playwright');
  const version = integration.steps.find(step => step.id === 'browser-version');
  const install = integration.steps.find(step => /playwright install/.test(step.run ?? ''));
  assert.ok(restore && save && version && install, 'the browser is restored, installed and saved');
  // One cache entry for both jobs: a hit restores the same browser the fast job saved.
  assert.equal(restore.with.key, fastRestore.with.key);
  assert.equal(save.with.key, restore.with.key);
  assert.match(restore.with.key, /ms-playwright-/);
  // A new runner image downloads the browser again for itself, and the version is the one Playwright installs, so the
  // key names the browser a run gets.
  assert.match(version.run, /playwright-core\/package\.json/);
  assert.match(version.run, /\$ImageOS/);
  assert.match(version.run, /\$ImageVersion/);
  // A miss installs the browser alone: the image's own system packages and fonts serve every run alike.
  assert.equal(install.run, 'npx playwright install chromium');
  assert.match(install.if, /steps\.browser\.outputs\.cache-hit != 'true'/);
  assert.match(save.if, /steps\.browser\.outputs\.cache-hit != 'true'/);
  const suite = integration.steps.findIndex(step => step.name === 'integration');
  const index = step => integration.steps.indexOf(step);
  assert.ok(index(restore) < index(install) && index(install) < index(save) && index(save) < suite, 'saved before any test runs');
});

test('the dependencies come from the fast job\'s cache too, installed only on a miss', () => {
  const { fast, integration } = workflow().jobs;
  const modules = steps => steps.filter(step => step.uses?.startsWith('actions/cache/') && step.with?.path?.includes('node_modules'));
  const [fastRestore] = modules(fast.steps);
  const restore = integration.steps.find(step => step.uses?.startsWith('actions/cache/restore@') && step.with.path.includes('node_modules'));
  const save = integration.steps.find(step => step.uses?.startsWith('actions/cache/save@') && step.with.path.includes('node_modules'));
  assert.ok(fastRestore && restore && save, 'the dependencies are restored and saved');
  assert.equal(restore.with.key, fastRestore.with.key);
  assert.equal(save.with.key, restore.with.key);
  assert.equal(restore.with.path, fastRestore.with.path, 'the bundler cache is never restored');
  assert.equal(save.with.path, restore.with.path);
  assert.equal(integration.steps.find(step => step.run === 'npm ci').if, '${{ steps.modules.outputs.cache-hit != \'true\' }}');
  assert.match(save.if, /steps\.modules\.outputs\.cache-hit != 'true'/);
});

test('ci.sh installs no system package for the CI integration run, and the navigation budgets keep their browser', () => {
  const text = readFileSync('ci.sh', 'utf8');
  const arm = name => {
    const start = text.indexOf(`\n ${name})`);
    assert.ok(start >= 0, `ci.sh has a ${name} arm`);
    const end = text.indexOf('\n  ;;', start);
    assert.ok(end > start, `the ${name} arm ends`);
    return text.slice(start, end);
  };
  // The workflow restores the browser above, so the CI run must not reach for a package mirror: the arm calls no helper
  // that would install one.
  assert.doesNotMatch(arm('integration'), /install_chromium|--with-deps|\bapt(?:-get)?\b/);
  // The navigation budgets on main still install the browser with its system packages (#224, #359).
  assert.match(text, /npx --yes "playwright@\$version" install --with-deps chromium/);
  assert.match(arm('budgets'), /install_chromium/);
});

// #359: the browser installs beside the budgets' npm ci and the stack, not in series after them, and is waited for only
// before the budgets run. It runs the locked Playwright from outside the checkout, so it never reads the node_modules npm
// ci is rewriting.
test('ci.sh budgets installs Chromium beside the stack and waits for it before the budgets (#359)', () => {
  const text = readFileSync('ci.sh', 'utf8');
  const start = text.indexOf('\n budgets)');
  const budgets = text.slice(start, text.indexOf('\n  ;;', start));
  const at = pattern => { const index = budgets.search(pattern); assert.ok(index >= 0, `the budgets arm has ${pattern}`); return index; };
  assert.ok(at(/install_chromium/) < at(/npm ci/), 'the install starts before the dependencies');
  assert.ok(at(/wait_lanes/) < at(/chromium_installed/), 'the stack does not wait for the browser');
  assert.ok(at(/chromium_installed/) < at(/--project=measured/), 'the budgets wait for the browser');
  const helper = text.slice(text.indexOf('install_chromium() {'), text.indexOf('\n}\n', text.indexOf('install_chromium() {')));
  assert.match(helper, /packages\['node_modules\/playwright'\]\.version/, 'the locked Playwright, not whatever npx finds');
  assert.match(helper, /cd "\$\(mktemp -d\)"/, 'run outside the checkout npm ci is writing');
  assert.match(helper, /&\n\s+chromium=\$!/, 'in the background');
});

// #421: the chat's open time (project `alone`, #346) runs in a job of its own with a machine to itself, on the pull
// request too. The browser shards leave the project empty (`GTMWORKS_HOSTED_ELSEWHERE`), so none of them runs the test,
// and the job runs the one command of the repo.
test('the chat-open job runs the chat test with a machine to itself, and no shard runs it (#421)', () => {
  const { jobs } = workflow();
  const chatOpen = jobs['chat-open'];
  assert.ok(chatOpen, 'the workflow has a chat-open job');
  assert.deepEqual(chatOpen.needs, ['changes']);
  assert.equal(chatOpen.if, "${{ !cancelled() && (needs.changes.result != 'success' || (needs.changes.outputs.integration == 'true' && needs.changes.outputs.repeat != 'true')) }}");
  const chat = chatOpen.steps.find(step => step.name === 'chat open');
  assert.equal(chat.run, './ci.sh chat-open');
  assert.equal(chat.env.PLAYWRIGHT_JSON_OUTPUT_FILE, 'playwright-report/times.json', 'keeps its report as a shard does (#3866)');
  const upload = chatOpen.steps.find(step => step.with?.name === 'browser-times-chat-open');
  assert.equal(upload.uses, 'actions/upload-artifact@v4');
  assert.equal(upload.if, 'always()');
  assert.equal(upload.with.path, 'playwright-report/times.json');
  // The `alone` project is empty where the shards run, as the measured budgets already are.
  const config = readFileSync('playwright.config.ts', 'utf8');
  assert.match(config, /\{ name: 'alone', testMatch: hostedElsewhere \? \/\^\$\/ : \['chat-steps\.spec\.ts', 'message-drawn\.spec\.ts', 'face-frames\.spec\.ts', 'settings-engine-fanout\.spec\.ts', 'takeover\.spec\.ts'\], workers: 1 \}/);
  const ci = readFileSync('ci.sh', 'utf8');
  assert.match(ci, /GTMWORKS_WEB_PREBUILT=true GTMWORKS_TEST_LANES=\$lanes GTMWORKS_HOSTED_ELSEWHERE=true npm run test:e2e/);
  const start = ci.indexOf('\n chat-open)');
  assert.ok(start >= 0, 'ci.sh has a chat-open arm');
  const arm = ci.slice(start, ci.indexOf('\n  ;;', start));
  assert.match(arm, /GTMWORKS_TEST_LANES=1 npx playwright test --project=alone --no-deps/);
  assert.match(arm, /LANE=0 bash scripts\/web\.sh build/);
  assert.match(arm, /GTMWORKS_WEB_PREBUILT=true/);
});

// #4036: a manual run with `delivery_shots` on, together with `repeat`, runs the delivery-capture specs with
// DELIVERY_SHOTS=1 and uploads design/compare/; every other run leaves it off, and defines no capture test.
test('a manual run with delivery_shots on sets DELIVERY_SHOTS=1 and uploads design/compare/, and off leaves capture tests undefined', () => {
  const specs = readdirSync('tests').filter(name => name.endsWith('.spec.ts') && readFileSync(join('tests', name), 'utf8').includes('DELIVERY_SHOTS')).map(name => `tests/${name}`).sort();
  for (const name of ['agent-quick-commands', 'agent-webhooks', 'conversation-chat-options', 'engine-ops', 'moa-preset', 'provider-usage', 'settings-surfaces']) {
    assert.ok(specs.includes(`tests/${name}.spec.ts`), `${name} defines the delivery screenshots test`);
  }
  const listed = shots => {
    const env = { ...process.env, NODE_TEST_CONTEXT: undefined, GTMWORKS_HOSTED_ELSEWHERE: 'true' };
    delete env.DELIVERY_SHOTS;
    if (shots) env.DELIVERY_SHOTS = '1';
    const child = spawnSync(process.execPath, [resolve('node_modules/@playwright/test/cli.js'), 'test', '--list', '--reporter=json', ...specs], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
    assert.equal(child.status, 0, child.stderr);
    const titles = [];
    const walk = suites => { for (const suite of suites ?? []) { for (const spec of suite.specs ?? []) titles.push(spec.title); walk(suite.suites); } };
    walk(JSON.parse(child.stdout).suites);
    return titles.filter(title => title === 'the delivery screenshots');
  };
  assert.deepEqual(listed(false), [], 'no capture test is defined with the input off');
  assert.equal(listed(true).length, specs.length, 'every capture test is defined with DELIVERY_SHOTS=1');

  const run = workflow();
  const input = run.on.workflow_dispatch.inputs.delivery_shots;
  assert.equal(input.type, 'boolean');
  assert.equal(input.default, false);
  const { integration } = run.jobs;
  const suite = integration.steps.find(step => step.name === 'integration');
  assert.equal(suite.env.DELIVERY_SHOTS, "${{ inputs.delivery_shots && '1' || '' }}");
  const envFor = shots => new Function('inputs', `return (${suite.env.DELIVERY_SHOTS.replace(/^\$\{\{|\}\}$/g, '').trim().replace(/inputs\.delivery_shots/g, JSON.stringify(shots))});`)();
  assert.equal(envFor(true), '1');
  assert.equal(envFor(false), '');
  const upload = integration.steps.find(step => step.uses === 'actions/upload-artifact@v4' && step.with.path === 'design/compare/');
  assert.ok(upload, 'the delivery captures are uploaded');
  assert.equal(upload.with.name, 'delivery-captures-${{ matrix.shard }}');
  assert.equal(upload.if, '${{ always() && inputs.delivery_shots }}');
});

// #2494: no workflow job runs it any more, but a session runs `./ci.sh integration --light` by hand. ci.sh reads the
// change against the base, takes the spec files scripts/browser-shards.mjs selects (the same suite list the shards use),
// and runs no proxy suite and no image: the app is the one scripts/web.sh builds.
test('ci.sh integration --light selects the affected specs against the base and runs no proxy suite or image', () => {
  const text = readFileSync('ci.sh', 'utf8');
  const start = text.indexOf('\n integration)');
  const arm = text.slice(start, text.indexOf('\n  ;;', start));
  assert.match(arm, /git diff --no-ext-diff --no-renames --name-only -z "\$light\.\.\.HEAD"/);
  assert.match(arm, /node scripts\/browser-shards\.mjs affected/);
  assert.match(arm, /\[\[ -n \$light \]\] && proxy=false/);
  assert.match(arm, /if \[\[ "\$\{CI:-\}" == "true" && -z \$light \]\]; then/);
  // A change no spec imports, and a diff that cannot be read, run every spec instead of hiding a journey.
  assert.match(arm, /Cannot read the change against \$light|every spec runs/);
  assert.match(arm, /\[\[ -z \$list \|\| \$list == all \]\]/);
});
