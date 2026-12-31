import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { installJob, jobSteps } from './install-job.mjs';

// The install proof is one job (#406): a matrix entry per area, each on a fresh isolated Docker machine of its own. The
// areas are the first install and its repeat (`first-install`); Companies and their Engines (`companies`, #407); Agents
// on their Engines (`agents`, #408); backup and restore (`backup`, #409); the public address behind a proxy (`proxy`);
// the update between releases (`update`); and the one-line install (`one-line`). Each entry is one command of the repo,
// holds no check of its own, and loads the one app image the run built (#403): no step of the job builds an image. The
// profile-size measurement is a job of its own that no pull request runs (#408).
const ci = load(readFileSync(resolve('.github/workflows/ci.yml'), 'utf8'));
const job = ci.jobs.install;
const measureJob = 'install-measure';
const proof = ['scripts/ci-install-check.sh', 'scripts/ci-install-lib.sh'];
const script = readFileSync(proof[0], 'utf8');
// #2368: the matrix is the changes job's answer, and the areas it names are written once, in that job's `all_areas`.
const changes = ci.jobs.changes;
const classify = changes.steps.find(step => step.id === 'classify');
const allAreasLine = classify.run.split('\n').map(line => line.trim()).find(line => line.startsWith('all_areas=('));
const matrix = allAreasLine.slice('all_areas=('.length, -1).split(' ');
// The matrix's own fallback, used when the first job never wrote its answer (#2368).
const fallback = job.strategy.matrix.area.match(/install-areas \|\| '(.+)'\) \}\}$/)?.[1];
// The areas the proof's own dispatch names, in the order it runs them when all are asked for.
const cases = [...script.matchAll(/^ ([\w-]+)\) (.*);;$/gm)].map(([, name, commands]) => ({ name, commands }));
// The areas that update from a fixed commit of main, and which commit of the lib's (#423, #1446).
const fixedAreas = { update: 'previous', 'previous-archive': 'previous', 'sandbox-update': 'before_sandbox', 'sandbox-update-failed': 'before_sandbox', 'staged-update': 'before_sandbox', 'staged-update-failed': 'before_sandbox' };

test('the proof is one job with one matrix entry per area, every entry left to its end', () => {
  assert.equal(job.name, 'install-${{ matrix.area }}', 'the name says which area failed');
  assert.equal(job.strategy['fail-fast'], false);
  assert.match(job.strategy.matrix.area, /^\$\{\{ fromJSON\(needs\.changes\.outputs\.install-areas \|\| '.+'\) \}\}$/);
  assert.equal(changes.outputs['install-areas'], '${{ steps.classify.outputs.install-areas }}');
  assert.deepEqual(matrix, ['first-install', 'companies', 'agents', 'agents-sandbox', 'backup', 'backup-engines', 'backup-store', 'proxy', 'rollback', 'update', 'previous-archive', 'release-update', 'sandbox-update', 'sandbox-update-failed', 'staged-update', 'staged-update-failed', 'sandbox-rollback', 'sizes', 'engines-update', 'one-line', 'updater', 'company-agents']);
  // A first job that never wrote its answer still starts every area, as its condition allows: the proof is a diagnostic
  // on a run the required check fails anyway (#2368).
  assert.deepEqual(JSON.parse(fallback), matrix);
  assert.equal(job.permissions.contents, 'read');
  // Its time limit is tests/ci-budgets.test.mjs's, one table for every job of the full check (#410).
});

const areaFns = ['first_install', 'companies', 'agents', 'agents_sandbox', 'backup', 'backup_engines', 'backup_store', 'proxy', 'rollback', 'update', 'previous_archive', 'release_update', 'sandbox_update', 'sandbox_update_failed', 'staged_update', 'staged_update_failed', 'sandbox_rollback', 'sizes', 'engines_update', 'one_line', 'updater', 'company_agents'];
// The proof's twenty-three areas (#1446's sandbox-update-failed and staged-update-failed, #553's agents-sandbox and backup-engines, #389's rollback, previous-archive, engines-update and staged-update, #483's release-update, #397's sandbox-update, #504's sandbox-rollback, #400's sizes, #443's updater, #5818's backup-store, #4492's company-agents the last) in the order it has always run them, then the measurement: all of them in subshells when no
// area is named, one area when one is (#406, #411).
const allAreas = [...areaFns, 'measure', 'pages_switch', 'pair_handoff'];

test('the dispatch names every area once, in the matrix, the measurement and all\'s own subshells', () => {
  // The measurement is outside the matrix: it is the `install-measure` job's (#408). So is the isolated pair handoff
  // proof (#3502), run by hand alone (`./ci.sh install pair-handoff`) and in neither `all` nor CI's matrix, and the pages'
  // switch proof (#4495, `./ci.sh install pages-switch`).
  assert.deepEqual(cases.map(({ name }) => name), ['all', ...matrix, 'measure', 'pair-handoff', 'pages-switch'], 'the matrix and the dispatch name the same areas');
  assert.ok(!/pair_handoff|pages_switch/.test(cases.find(({ name }) => name === 'all').commands), 'all runs neither proof by hand');
  // A case runs its own area only: one command of the nine or the measurement, never more.
  for (const { name, commands } of cases) if (name !== 'all') {
    const calls = commands.split('; ');
    assert.equal(calls.length, 1, `${name} runs only its own area`);
    for (const call of calls) assert.ok(allAreas.includes(call), `${name}: ${call}`);
  }
  assert.equal(cases.find(({ name }) => name === 'first-install').commands, 'first_install');
  // Naming one area runs only it.
  const dispatches = Object.fromEntries(cases.map(({ name, commands }) => [name, commands]));
  assert.equal(dispatches['first-install'], 'first_install');
  assert.equal(dispatches.companies, 'companies');
  assert.equal(dispatches.agents, 'agents');
  assert.equal(dispatches['agents-sandbox'], 'agents_sandbox');
  assert.equal(dispatches.backup, 'backup');
  assert.equal(dispatches['backup-engines'], 'backup_engines');
  assert.equal(dispatches['backup-store'], 'backup_store');
  assert.equal(dispatches.proxy, 'proxy');
  assert.equal(dispatches.rollback, 'rollback');
  assert.equal(dispatches.update, 'update');
  assert.equal(dispatches['previous-archive'], 'previous_archive');
  assert.equal(dispatches['release-update'], 'release_update');
  assert.equal(dispatches['sandbox-update'], 'sandbox_update');
  assert.equal(dispatches['sandbox-update-failed'], 'sandbox_update_failed');
  assert.equal(dispatches['staged-update'], 'staged_update');
  assert.equal(dispatches['staged-update-failed'], 'staged_update_failed');
  assert.equal(dispatches['sandbox-rollback'], 'sandbox_rollback');
  assert.equal(dispatches.sizes, 'sizes');
  assert.equal(dispatches['engines-update'], 'engines_update');
  assert.equal(dispatches['one-line'], 'one_line');
  assert.equal(dispatches.updater, 'updater');
  assert.equal(dispatches['company-agents'], 'company_agents');
  assert.equal(dispatches.measure, 'measure');
  // `./ci.sh install proxy` passes the area through to the same command.
  assert.match(readFileSync(resolve('ci.sh'), 'utf8'), /bash scripts\/ci-install-check\.sh "\$@"/);
  // No argument runs every area in order, each in a subshell of its own, and the measurement last: one area's
  // fail_prefix, trap, HOME and cwd cannot reach the next one.
  for (const area of allAreas) assert.match(script, new RegExp(`^${area}\\(\\) \\{$`, 'm'), area);
  const all = script.split('\n').find(line => /^ all\)/.test(line));
  assert.ok(all, 'no argument runs every area');
  const calls = [...all.matchAll(/\(([a-z][a-z0-9_]*)\)/g)].map(match => match[1]);
  assert.deepEqual(calls, allAreas.filter(area => area !== 'pair_handoff' && area !== 'pages_switch'), 'all nine run in their order, each in its own subshell, and the measurement last');
});

test('each entry runs its area with one command and holds no check of the proof', () => {
  const calls = job.steps.filter(step => (step.run ?? '').trim() === 'bash scripts/ci-install-check.sh ${{ matrix.area }}');
  assert.equal(calls.length, 1, 'the matrix entry names the area');
  // No step of the job prints a failure of the proof: the sentences live in the repo's script, where a person runs them.
  for (const step of job.steps) assert.doesNotMatch(step.run ?? '', /\bfail |\bfail\(/, `${step.name} holds no failure point`);
});

test('the install job loads the one image the run built and builds none of its own', () => {
  assert.equal(job.steps.some(step => (step.uses ?? '').startsWith('docker/build-push-action@')), false, 'no image build');
  assert.equal(job.steps.some(step => /(^|\s)docker build(\s|$)/.test(step.run ?? '')), false, 'no image built in a step');
  const steps = installJob().steps;
  const download = steps.find(step => step.uses === './.github/actions/download-archive');
  assert.equal(download.with.name, 'gtmworks-image', 'it takes the image artifact');
  assert.ok(steps.some(step => (step.run ?? '').trim() === 'bash scripts/ci-install-machine.sh load'), 'the install machine loads it');
  // It loads that archive under the source install's own compose tag, which the release areas reuse, and the installer
  // then skips its build (tests only): tests/ci-install-machine.test.mjs runs the load.
  assert.equal(steps.find(step => step.name === 'the install proof').env.GTMWORKS_IMAGE_PREBUILT, 'true');
  // The switch is read only by the tests that load the run's one build; a source install anywhere else builds its image.
  const installer = readFileSync('scripts/install.sh', 'utf8');
  assert.match(installer, /GTMWORKS_IMAGE_PREBUILT/);
  assert.match(installer, /if \[ "\$\{GTMWORKS_IMAGE_PREBUILT:-\}" != true \]; then[\s\S]*?compose build web/);
});

// #411: the tag an install machine loads the run's build under is the one the source install's compose file names, read
// from that file: a tag change there cannot silently make an install build its own image again.
test('the image an install machine loads carries the tag the compose file names for the web service', () => {
  const compose = load(readFileSync('docker-compose.install.yml', 'utf8'));
  const image = compose.services.web.image;
  assert.equal(image, compose.services.worker.image, 'the app and the worker run one image');
  assert.ok(installJob().steps.some(step => (step.run ?? '').trim() === 'bash scripts/ci-install-machine.sh load'), 'the install machine loads the run build');
  const loadStep = { run: readFileSync('scripts/ci-install-machine.sh', 'utf8').split('\nload() {\n')[1].split('\n}\n')[0].replace(/^  /gm, '') };
  assert.doesNotMatch(loadStep.run, new RegExp(image.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'no step hard-codes the tag');
  assert.match(loadStep.run, /docker-compose\.install\.yml/, 'the tag comes from the compose file');
  const assignment = loadStep.run.split('\n').find(line => /^web_image=/.test(line));
  assert.ok(assignment, 'the step reads the tag into web_image');
  const resolved = spawnSync('bash', ['-c', `${assignment}\nprintf '%s' "$web_image"`], { encoding: 'utf8' });
  assert.equal(resolved.stdout, image, 'the tag the step reads is the compose file\'s web image');
});

// #411: the isolated machine, the run's image downloaded and loaded are one composite action both install jobs use, so
// the two jobs cannot drift apart; each job's last step still removes the machine.
test('the install and measurement jobs share one composite action for their machine and the image', () => {
  for (const name of ['install', measureJob]) {
    const used = ci.jobs[name].steps.filter(step => step.uses === './.github/actions/install-machine');
    assert.equal(used.length, 1, `${name} uses the install machine action once`);
  }
  const action = load(readFileSync('.github/actions/install-machine/action.yml', 'utf8'));
  assert.equal(action.runs.using, 'composite');
  assert.deepEqual(action.runs.steps.map(step => step.name), ['the machine\'s Docker client holds no account', 'start the isolated Docker machine', 'pull the proof\'s images onto the machine', 'download the image', 'download the work sandbox image', 'load the images']);
  for (const step of action.runs.steps.filter(step => step.run)) assert.equal(step.shell, 'bash', `${step.name} names its shell`);
  const [client, start, fill, image, sandbox, loadBoth] = action.runs.steps;
  // #3571: every later step of the job, the machine's start first, reads a Docker configuration with no account; what it
  // holds is scripts/ci-install-machine.sh client's (tests/ci-install-machine.test.mjs).
  assert.equal(client.run.trim(), 'bash scripts/ci-install-machine.sh client >> "$GITHUB_ENV"');
  assert.equal(start.run.trim(), 'bash scripts/ci-install-machine.sh start');
  // #3654: the machine's daemon does not fall back from its mirror to Docker Hub after a timeout, so the proof's Docker Hub
  // images are pulled on it before the proof, each tried again after a wait (tests/ci-install-machine.test.mjs).
  assert.equal(fill.run.trim(), 'bash scripts/ci-install-machine.sh fill');
  assert.equal(fill['continue-on-error'], undefined, 'an image the machine could not pull fails the job');
  // #3305: each archive is checked against the digest the image job wrote, and downloaded again when it was cut short.
  assert.equal(image.uses, './.github/actions/download-archive');
  assert.deepEqual(image.with, { name: 'gtmworks-image', file: 'gtmworks-image.tar', sha256: '${{ inputs.image-sha256 }}' });
  // #2485: the work sandbox image reaches the area as the run's artifact, never through the Actions cache, whose entries can be evicted.
  assert.equal(sandbox.uses, './.github/actions/download-archive');
  assert.deepEqual(sandbox.with, { name: 'gtmworks-sandbox-image', file: 'gtmworks-sandbox-image.tar', sha256: '${{ inputs.sandbox-sha256 }}' });
  assert.deepEqual(Object.keys(action.inputs), ['image-sha256', 'sandbox-sha256'], 'the action takes the two digests and no cache key');
  // The loads themselves are scripts/ci-install-machine.sh load's (tests/ci-install-machine.test.mjs). A cut-short download
  // is caught by the checked download before the load (#3305, which takes over #3293's second download after a failed load).
  assert.equal(loadBoth.run.trim(), 'bash scripts/ci-install-machine.sh load');
  assert.equal(loadBoth['continue-on-error'], undefined, 'a failed load fails the job');
  for (const name of ['install', measureJob]) {
    const used = ci.jobs[name].steps.find(step => step.uses === './.github/actions/install-machine');
    assert.deepEqual(used.with, { 'image-sha256': '${{ needs.image.outputs.image-sha256 }}', 'sandbox-sha256': '${{ needs.sandbox-image.outputs.sandbox-sha256 }}' }, `${name} passes the action the two image jobs' digests`);
    assert.equal(ci.jobs[name].steps.at(-1).run, 'bash scripts/ci-install-machine.sh stop', `${name} removes the machine`);
  }
});

// #608: the work sandbox image is built only when its files changed: its job restores it from the cache under their
// hash and builds and saves it on a miss. #2485: every run uploads it as an artifact for its install areas, because the
// cache can lose an entry saved minutes before (run 48541247993) and then every area failed.
test('the sandbox image job builds the work sandbox image only when no image of its files is kept and hands it to the areas as an artifact', () => {
  const image = ci.jobs['sandbox-image'];
  // #3305: each image job's output is its archive's digest alone; no area reads a cache key.
  assert.deepEqual(image.outputs, { 'sandbox-sha256': '${{ steps.digests.outputs.sandbox }}' });
  assert.deepEqual(ci.jobs.image.outputs, { 'image-sha256': '${{ steps.digests.outputs.image }}' });
  // #4182: the browser shards load the app image alone, so they wait for no work sandbox.
  assert.deepEqual(ci.jobs.integration.needs, ['changes', 'image']);
  const key = image.steps.find(step => step.id === 'sandbox');
  assert.match(key.run, /^echo "key=install-sandbox-image-\$\{\{ hashFiles\('sandbox\/\*\*'\) \}\}" >> "\$GITHUB_OUTPUT"$/);
  const restore = image.steps.find(step => step.id === 'sandbox-cache');
  assert.equal(restore.uses, 'actions/cache/restore@v4');
  assert.deepEqual(restore.with, { path: '${{ runner.temp }}/gtmworks-sandbox-image.tar', key: '${{ steps.sandbox.outputs.key }}' });
  const build = image.steps.find(step => step.name === 'build the work sandbox image');
  assert.match(build.if, /steps\.sandbox-cache\.outputs\.cache-hit != 'true'/);
  assert.equal(build.with.outputs, 'type=docker,dest=${{ runner.temp }}/gtmworks-sandbox-image.tar');
  const save = image.steps.find(step => step.name === 'keep the work sandbox image');
  assert.equal(save.uses, 'actions/cache/save@v4');
  assert.equal(save.if, build.if);
  assert.deepEqual(save.with, { path: restore.with.path, key: restore.with.key });
  // Nothing in this run reads the cache entry, so no step fails the job over it.
  assert.equal(image.steps.some(step => step.with?.['fail-on-cache-miss']), false, 'the job is not red over the cache');
  const upload = image.steps.find(step => step.name === 'upload the work sandbox image');
  assert.equal(upload.uses, 'actions/upload-artifact@v4');
  assert.equal(upload.if, undefined, 'every run with the image uploads it, a hit or a build');
  assert.deepEqual(upload.with, { name: 'gtmworks-sandbox-image', path: restore.with.path, 'retention-days': 1, 'compression-level': 0 });
  assert.ok(image.steps.indexOf(upload) > image.steps.indexOf(save), 'the artifact is made of the file the build or the cache left');
});

test('the install job runs under today\'s install condition and a successful image build', () => {
  assert.equal(job.if, "${{ !cancelled() && needs.image.result == 'success' && needs.sandbox-image.result == 'success' && (needs.changes.result != 'success' || needs.changes.outputs.install != 'false') }}");
  assert.deepEqual(job.needs, ['changes', 'image', 'sandbox-image']);
});

test('only the areas that update from a fixed release fetch the pull request\'s full history: they build an earlier release from its commit', () => {
  const checkout = job.steps.find(step => (step.uses ?? '').startsWith('actions/checkout@'));
  assert.equal(checkout.with['fetch-depth'], '${{ env.CHECKOUT_DEPTH }}');
  assert.equal(job.env.CHECKOUT_DEPTH, "${{ (matrix.area == 'update' || matrix.area == 'previous-archive' || matrix.area == 'sandbox-update' || matrix.area == 'sandbox-update-failed' || matrix.area == 'staged-update' || matrix.area == 'staged-update-failed') && '0' || '1' }}");
  // The same areas, and only they, name a fixed commit (area_release_commit).
  const full = [...job.env.CHECKOUT_DEPTH.matchAll(/matrix\.area == '([\w-]+)'/g)].map(([, area]) => area);
  assert.deepEqual(full.sort(), Object.keys(fixedAreas).sort());
  assert.match(script, /git worktree add "\$RUNNER_TEMP\/previous-release"/);
  // #397: the release before the work sandbox, a fixed commit of main with an Engine per Company.
  assert.match(script, /git worktree add "\$RUNNER_TEMP\/sandbox-previous-release"/);
});

// #3579: on run 49889974857 the updater area's checkout failed all three of its own tries in 35 seconds (`curl 56 GnuTLS
// recv error`, `early EOF`), a fault of GitHub's network, and the area ran nothing. The job checks the commit out again
// after a wait of a minute or more, with the same options, and only then fails, as a cut-short image download is
// downloaded again (#3305).
test('the install job checks the commit out again after a wait when its first checkout fails', () => {
  const checkouts = job.steps.filter(step => (step.uses ?? '').startsWith('actions/checkout@'));
  assert.equal(checkouts.length, 2, 'a first checkout and one more');
  const [first, again] = checkouts;
  assert.equal(job.steps.indexOf(first), 0, 'the first checkout is the job\'s first step');
  assert.equal(first.id, 'checkout');
  assert.equal(first['continue-on-error'], true, 'a failed first checkout leaves the job to its second');
  const wait = job.steps[1];
  assert.equal(wait.if, "${{ steps.checkout.outcome == 'failure' }}");
  assert.match(wait.run, /^sleep \$\(\( 60 \+ RANDOM % 60 \)\)$/m, 'a wait of a minute or more, with a random part, as every area checks out in the same minute');
  assert.equal(job.steps[2], again, 'the second checkout follows the wait');
  assert.equal(again.if, "${{ steps.checkout.outcome == 'failure' }}");
  assert.equal(again['continue-on-error'], undefined, 'the second checkout\'s failure fails the job');
  assert.deepEqual(again.with, first.with, 'the second checkout fetches what the first would have');
  assert.equal(again.uses, first.uses);
});

test('only the proxy area installs the test packages: its browser check is the one host command that needs them', () => {
  const installs = job.steps.filter(step => /npm ci --ignore-scripts/.test(step.run ?? ''));
  assert.deepEqual(installs.map(step => [step.name, step.if]), [['test packages for the install browser check', "${{ matrix.area == 'proxy' }}"]]);
  assert.equal(script.match(/npx --no-install playwright test/g).length, 1, 'the proxy area runs the browser alone');
});

test('a job on a GitHub-hosted runner does not wait for its Docker machine to be removed', () => {
  const remove = job.steps.at(-1);
  assert.equal(remove.run, 'bash scripts/ci-install-machine.sh stop');
  assert.equal(remove.if, "${{ always() && runner.environment != 'github-hosted' }}", 'the removal stays for a runner that is reused, also after a failure');
});

// The helpers the areas share are written once, in the lib or the script, never in both (#402).
test('no helper function is defined twice in the proof or its lib', () => {
  const definitions = proof.flatMap(path => [...readFileSync(path, 'utf8').matchAll(/^([a-z][a-z0-9_]*)\(\) \{/gm)].map(match => match[1]));
  assert.deepEqual(definitions.filter((name, index) => definitions.indexOf(name) !== index), [], 'each helper has one definition');
});

// #408: the agents area runs on its own machine and makes everything it reads itself — its install, the first run that
// makes the first Company, and the second Company on its own Engine — and first-install no longer runs it.
test('the agents area makes its own install, first run and second Company, and first-install no longer runs it', () => {
  const text = readFileSync(proof[0], 'utf8');
  const agents = text.slice(text.indexOf('\nagents() {'), text.indexOf('\n# agents-sandbox:'));
  assert.ok(agents, 'the agents area');
  for (const step of ['area_setup', 'reset_install', 'install_source', 'complete_setup', 'second_company']) {
    assert.ok(agents.includes(step), `the agents area makes ${step} itself`);
  }
  assert.equal(agents.includes('capacity'), false, 'the measurement left the agents area');
  assert.match(script, /^ first-install\) first_install;;$/m, 'first-install no longer runs the agents area');
});

// #408: the measurement is an area of its own, with a fresh install and whatever Company it reads, and it prints the
// same line of numbers it printed inside the agents area.
test('the measurement is an area of its own and prints the same line of numbers', () => {
  const text = readFileSync(proof[0], 'utf8');
  const measure = text.slice(text.indexOf('\nmeasure() {'), text.indexOf('\ncase "${1:-all}"'));
  assert.ok(measure, 'the measure area');
  for (const step of ['area_setup', 'reset_install', 'install_source', 'complete_setup', 'second_company', 'capacity with-skills', 'capacity no-skills']) {
    assert.ok(measure.includes(step), `the measurement makes ${step}`);
  }
  assert.match(measure, /capacity: engine memory \$memory_before before and \$memory_after after 20 agent profiles; \$per_with KiB per profile with the bundled Skills, \$per_without KiB without/);
});

// #408: the measurement is no check a pull request needs. It runs as one job of its own on a push to main and on a
// manual run, loads the run's one image as the install areas do, and the required check does not wait for it.
test('the profile-size measurement is a job of its own, and the required check does not need it', () => {
  const job = ci.jobs[measureJob];
  assert.ok(job, `${measureJob} exists`);
  assert.deepEqual(job.needs, ['changes', 'image', 'sandbox-image']);
  assert.doesNotMatch(String(job.if), /pull_request/);
  assert.match(String(job.if), /github\.event_name == 'push'/);
  assert.match(String(job.if), /github\.event_name == 'workflow_dispatch'/);
  assert.match(String(job.if), /needs\.image\.result == 'success'/);
  const calls = job.steps.filter(step => (step.run ?? '').trim() === 'bash scripts/ci-install-check.sh measure');
  assert.equal(calls.length, 1, 'one command of the repo runs the measurement');
  assert.equal(calls[0].env.GTMWORKS_IMAGE_PREBUILT, 'true');
  const steps = jobSteps(job);
  const download = steps.find(step => step.uses === './.github/actions/download-archive');
  assert.equal(download.with.name, 'gtmworks-image');
  assert.ok(steps.some(step => (step.run ?? '').trim() === 'bash scripts/ci-install-machine.sh load'), 'it loads the run build as the install jobs do');
  const remove = job.steps.at(-1);
  assert.equal(remove.run, 'bash scripts/ci-install-machine.sh stop');
  assert.equal(remove.if, "${{ always() && runner.environment != 'github-hosted' }}", 'removed on a reused runner, also after a failure');
  assert.equal(ci.jobs.check.needs.includes(measureJob), false, 'the required check does not wait for the measurement');
});

// #410: the checks document tells a reader to run one area by name (`./ci.sh install <area>`), so every area it writes
// must be a case of the proof's dispatch: a command in the document runs as written.
test('every ./ci.sh install area the checks document names is a case of the dispatch', () => {
  const doc = readFileSync('docs/agents/checks.md', 'utf8');
  const dispatches = new Set([...script.matchAll(/^ ([\w-]+)\)/gm)].map(([, name]) => name));
  const areas = new Set([...doc.matchAll(/\.\/ci\.sh install ([a-z][a-z-]*)/g)].map(([, area]) => area));
  assert.deepEqual([...areas].sort(), ['agents', 'agents-sandbox', 'backup', 'backup-engines', 'backup-store', 'companies', 'engines-update', 'first-install', 'measure', 'one-line', 'pages-switch', 'pair-handoff', 'previous-archive', 'proxy', 'release-update', 'rollback', 'sandbox-rollback', 'sandbox-update', 'sandbox-update-failed', 'sizes', 'staged-update', 'staged-update-failed', 'update', 'updater']);
  for (const area of areas) assert.ok(dispatches.has(area), `./ci.sh install ${area}`);
});

// #409: backup and restore is an area of its own, so the first-install job no longer runs a backup or a restore check,
// and naming it runs only its area on the machine it makes.
test('backup and restore is an area of its own and the first-install job no longer runs it', () => {
  const first = script.split('\n').find(line => /^ first-install\)/.test(line));
  assert.doesNotMatch(first, /backup/, 'the first-install area runs no backup check');
  assert.match(script, /^ backup\) backup;;$/m, 'the proof has a backup area of its own');
  // The area is one command of the repo, and its sentence names it on a failure.
  assert.match(readFileSync(resolve('ci.sh'), 'utf8'), /install \[first-install \| companies \| agents \| agents-sandbox \| backup \| backup-engines \| backup-store \| proxy \| rollback \| update \| previous-archive \| release-update \| sandbox-update \| sandbox-update-failed \| staged-update \| staged-update-failed \| sandbox-rollback \| sizes \| engines-update \| one-line \| updater \| company-agents \| measure \| pages-switch \| pair-handoff\]/);
});

// #553: the two areas that held the install job longest are each split in two, every check kept and run once: the agents
// area keeps the contract, the profiles, the apps and the scan, and agents-sandbox an Agent's work in its sandbox; the
// backup area keeps the install's own archive, and backup-engines every Company's Engine and the refused archives. Each
// half makes its own install, first run and the Companies it reads on a machine of its own.
test('the agents and backup areas are each split in two, each half making the install it reads', () => {
  const text = readFileSync(proof[0], 'utf8');
  const area = (name, next) => text.slice(text.indexOf(`\n${name}() {`), text.indexOf(next, text.indexOf(`\n${name}() {`)));
  const agents = area('agents', '\n# agents-sandbox:');
  const sandbox = area('agents_sandbox', '\n# backup:');
  const backup = area('backup', '\n# backup-engines:');
  const engines = area('backup_engines', '\n# proxy:');
  for (const [name, body] of [['agents', agents], ['agents-sandbox', sandbox], ['backup', backup], ['backup-engines', engines]]) {
    assert.ok(body.length > 100, name);
    for (const step of ['area_setup', 'reset_install', 'install_source', 'complete_setup']) assert.ok(body.includes(step), `${name} makes ${step} itself`);
  }
  for (const body of [agents, sandbox]) {
    assert.ok(body.includes('second_company ||'), 'each agents half has its second Company');
    assert.ok(body.includes('point_engine_at_fake_model'), 'each agents half points its Engine at the fake model');
    assert.match(body, /\nscan_engines\n\}\n*$/, 'each agents half ends with the scan of every Engine, sandbox and exit');
  }
  // The profiles' verify step stays in the agents area; the sandbox half makes only the second Agent it starts in.
  assert.match(agents, /check-install-profiles\.mjs - verify|- verify "\$marker" < scripts\/check-install-profiles\.mjs/);
  assert.doesNotMatch(sandbox, / - verify /);
  assert.ok(sandbox.indexOf(' - prepare <') < sandbox.indexOf(' - second <') && sandbox.indexOf(' - second <') < sandbox.indexOf(' - sandbox "$sandbox_marker"'), 'prepare, then the second Agent, then the sandbox steps');
  for (const step of ['sandbox', 'sandbox-mcp-add', 'sandbox-mcp', 'library', 'sandbox-key', 'sandbox-sync']) {
    assert.ok(sandbox.includes(` - ${step} `), `agents-sandbox runs ${step}`);
    assert.equal(agents.includes(` - ${step} `), false, `agents no longer runs ${step}`);
  }
  assert.ok(agents.includes('check-install-agent.mjs') && !sandbox.includes('check-install-agent.mjs'), 'the contract check runs once');
  // The backup halves: the install's own archive in backup, every Engine's in backup-engines, each run once.
  assert.ok(backup.includes("fail 'backup'") && backup.includes('lifecycle verify'));
  assert.equal(backup.includes('second_company'), false, 'the backup area adds no second Company');
  assert.ok(engines.includes('second_company scripts/install.sh --memory 1536m --cpus 1.5'));
  for (const refused of ['incomplete-engines.tgz', 'hard-link.tgz', 'partial-work.tgz', 'restore "$every_engine"']) {
    assert.ok(engines.includes(refused), refused);
    assert.equal(backup.includes(refused), false, `${refused} runs once`);
  }
  assert.equal(engines.includes('lifecycle seed'), false, 'the lifecycle data is the backup area\'s');
});

// #483: the update a stable install really takes. The release-update area installs the latest published release from
// its own two files, read from the releases list on every run (never a fixed commit), and updates it to this one. #1296:
// it also updates from v0.3.0, the last release before the old board's drop, whatever the latest is, once while v0.3.0 is
// the latest, and proves the drop's backup on the way.
const areaOf = name => script.slice(script.indexOf(`\n${name}() {`), script.indexOf('\n}\n', script.indexOf(`\n${name}() {`)));
test('the release-update area installs the latest published release and v0.3.0 from their two files and updates each to this one', () => {
  const area = areaOf('release_update');
  const one = areaOf('stable_release_install') + areaOf('stable_release_update');
  assert.match(area, /latest=\$\(node scripts\/latest-release\.mjs "\$root\/stable-release-latest"\)/, 'the latest release is read from the releases list');
  assert.match(area, /releases=\(v0\.3\.0\)\n\[\[ \$latest == v0\.3\.0 \]\] \|\| releases\+=\("\$latest"\)/, 'v0.3.0 always, the latest too when it is another');
  assert.match(area, /for wanted in "\$\{releases\[@\]\}"; do\n {2}cd "\$root"\n {2}reset_install [^\n]*\n {2}stable_release_update "\$wanted"/, 'each from a fresh install');
  assert.doesNotMatch(area + one, /git (worktree|fetch|cat-file)|[0-9a-f]{40}/, 'no fixed commit');
  assert.equal((area.match(/v\d+\.\d+\.\d+/g) ?? []).every(tag => tag === 'v0.3.0'), true, 'the one fixed tag is v0.3.0');
  assert.match(one, /stable=\$\(node scripts\/latest-release\.mjs "\$dir" "\$1"\)/, 'the named release, by its tag');
  assert.match(one, /\ninstall_published "\$dir" \|\| fail/, 'installed from its own install.sh, which install_published runs');
  assert.match(one, /cp "\$root\/release-first\/docker-compose\.install\.yml" "\$root\/release-first\/install\.sh" \. .*\n(?:.*\n)*?\s*sh install\.sh update(?: > [\w.-]+ 2>&1)? \|\| /, 'updated to this release with its two files');
  // The drop's backup: named, checked, before the first migration, restorable, and the old board gone after it.
  for (const check of ["grep -Fxq 'The backup passed its check.' stable-update.log", "(( backed < migrated && checked < migrated ))", "[[ -n $cutover ]] && (( cutover > answered ))",
    "[[ -n $backed && -n $checked && -n $migrated && -n $answered ]]",
    "sh install.sh check-restore \"$archive\"", "to_regclass('public.work_cards') is null", "fail 'v0.3.0 has not applied the drop of the old board'"]) {
    assert.ok(one.includes(check), check);
  }
  // #1056's probe, moved from the update area's successful update: the old plugin copy, its line and the section staged
  // with the worker stopped, and the person's instructions read back byte for byte after the update.
  const staged = one.indexOf('stage_legacy_profile "$engine_before"'), updated = one.indexOf('sh install.sh update > stable-update.log');
  assert.ok(one.indexOf('compose stop worker') >= 0 && one.indexOf('compose stop worker') < staged && staged < updated, 'staged before the update, its worker stopped');
  assert.match(one, /EXPECTED_SOUL_B64="\$staged_soul_b64" engine_node "\$\(first_engine_key\)" - < "\$root\/scripts\/check-install-update-first-start\.mjs"/);
  const stage = areaOf('stage_legacy_profile');
  for (const part of ['<!-- gtmworks:rules -->', 'plugins:\\n  enabled: [gtmworks]', 'provides_tools:', 'docker cp "$staged_plugin/gtmworks" "$1:/opt/data/profiles/$profile/plugins/gtmworks"']) assert.ok(stage.includes(part), part);
  assert.match(readFileSync(resolve('scripts/ci-install-lib.sh'), 'utf8'), /for fixture in [^;]*\bstable-release-install\b/, 'a later area takes its install down');
});

// #1446: the two areas that update the release before the work sandbox each held the install job close to its limit, so
// each is split in two as #553 split agents and backup: the updates that fail in one half, the update itself in the
// other, every check kept and run once, each half making the install it reads with one shared function.
test('the sandbox-update and staged-update areas are each split in two, each half making the install it reads', () => {
  const text = readFileSync(proof[0], 'utf8');
  const area = (name, next) => text.slice(text.indexOf(`\n${name}() {`), text.indexOf(next, text.indexOf(`\n${name}() {`)));
  const halves = {
    'sandbox-update-failed': [area('sandbox_update_failed', '\n# sandbox-update:'), 'sandbox_update_install'],
    'sandbox-update': [area('sandbox_update', '\n# engines-update:'), 'sandbox_update_install'],
    'staged-update-failed': [area('staged_update_failed', '\n# staged-update:'), 'staged_update_install'],
    'staged-update': [area('staged_update', '\n# sandbox-rollback:'), 'staged_update_install'],
  };
  for (const [name, [body, install]] of Object.entries(halves)) {
    assert.ok(body.length > 100, name);
    assert.match(body, new RegExp(`^\\n\\w+\\(\\) \\{\\n${install}\\n`), `${name} makes the install first, with ${install}`);
  }
  const installs = ['sandbox_update_install', 'staged_update_install'].map(name => area(name, '\n}\n'));
  for (const body of installs) for (const step of ['reset_install', 'start_registry', 'release_image', 'publish_releases', 'install.sh" ||']) assert.ok(body.includes(step), step);
  const once = (text, where) => assert.equal(Object.entries(halves).filter(([, [body]]) => body.includes(text)).map(([name]) => name).join(), where, text);
  // sandbox-update's failed updates, then its update itself.
  once("fail 'build the release whose update fails'", 'sandbox-update-failed');
  once('release-no-sandbox', 'sandbox-update-failed');
  once("fail 'the update of the release before the work sandbox'", 'sandbox-update');
  // The failed second-Company sandbox start leaves the most of an update behind (#479), so the update itself, with every
  // check, runs on the install it left, as before the split; one update less than a retry of its own, which took
  // sandbox-update-failed past the limit (job 145250053016).
  once('SANDBOX_CPUS=100000', 'sandbox-update');
  once("sed -i '/^SANDBOX_CPUS=/d'", 'sandbox-update');
  const update = halves['sandbox-update'][0];
  assert.ok(update.indexOf('SANDBOX_CPUS=100000') < update.indexOf("sed -i '/^SANDBOX_CPUS=/d'"), 'the failed sandbox start comes first');
  assert.ok(update.indexOf("sed -i '/^SANDBOX_CPUS=/d'") < update.indexOf("fail 'the update of the release before the work sandbox'"), 'then the update itself');
  once("fail_update 'the update to this release after the failed sandbox start'", '');
  once('check-install-engines.mjs', 'sandbox-update');
  // staged-update's failed updates, then the cutover and the drop.
  once('publish_broken_sandbox_release', 'staged-update-failed');
  once('publish_broken_engine_release', 'staged-update-failed');
  once('previous_release_serves "whose $failing does not start"', 'staged-update-failed');
  once("fail_update 'the staged update to this release'", 'staged-update');
  // The corrected update runs on the same install the failed ones left, so a retry after a failure is still proved.
  once("fail_update 'the update after the failed updates applies every cutover'", 'staged-update-failed');
  // Both staged halves ask the Engine for the one fixed set of tools after their update, through one shared function.
  for (const name of ['staged-update', 'staged-update-failed']) assert.ok(halves[name][0].includes('fixed_tools_offered ||'), `${name} checks the fixed tools`);
  once('99999999999999_backup_before_drop_cutover.sql', 'staged-update');
});

// #423: the areas that update from a fixed commit of main (update and previous-archive from the release before the
// Engines, sandbox-update, staged-update and, since #1446, their -failed halves from the release before the work sandbox) spent about three minutes each
// building that commit's image. A fixed commit's image is the same on every run, so CI keeps it, keyed by the commit,
// and an area loads it instead of building it again; the proof itself is unchanged.
const lib = readFileSync(proof[1], 'utf8');
const commitOf = area => spawnSync('bash', ['-c', '. scripts/ci-install-lib.sh; area_release_commit "$1"', '_', area], { encoding: 'utf8' });

test('each area that updates from a fixed release names its commit once, in the lib, and builds it only through release_image', () => {
  const commits = Object.fromEntries([...lib.matchAll(/^(previous|before_sandbox)_release_commit=([0-9a-f]{40})$/gm)].map(([, name, sha]) => [name, sha]));
  assert.deepEqual(Object.keys(commits).sort(), ['before_sandbox', 'previous']);
  for (const [area, name] of Object.entries(fixedAreas)) {
    const out = commitOf(area);
    assert.equal(out.status, 0, out.stderr);
    assert.equal(out.stdout, commits[name], `${area} updates from its fixed commit`);
  }
  for (const area of matrix.filter(area => !fixedAreas[area])) assert.equal(commitOf(area).stdout, '', `${area} builds no earlier release`);
  // No area builds a fixed commit's image itself, and no commit is written a second time in the proof.
  assert.doesNotMatch(script, /docker build[^\n]*"\$RUNNER_TEMP\/(previous-release|sandbox-previous-release|staged-previous-release)"/);
  for (const sha of Object.values(commits)) assert.equal(script.includes(sha), false, `${sha} is written in the lib only`);
  assert.equal(script.match(/^\s*release_image "\$\w+" localhost:5000\/gtmworks:0\.0\.0-\w+ "\$RUNNER_TEMP\/[\w-]+"/gm).length, 3, 'the three builds of a fixed commit go through release_image');
});

test('the install job keeps a fixed release image keyed by its commit, for the areas that update from one only', () => {
  const release = job.steps.find(step => step.id === 'release');
  assert.ok(release, 'a step reads the fixed commit of the area');
  assert.match(release.run, /area_release_commit "\$\{\{ matrix\.area \}\}"/);
  const key = 'install-release-image-${{ steps.release.outputs.commit }}';
  const restore = job.steps.find(step => step.id === 'release-cache');
  assert.equal(restore.uses, 'actions/cache/restore@v4', 'the lookup only reads: it has no post step that saves');
  assert.equal(restore.if, "${{ steps.release.outputs.commit != '' }}", 'only an area with a fixed release looks one up');
  assert.equal(restore.with.key, key, 'keyed by the commit alone: the image is that commit\'s');
  // #1446: no step of the job saves through actions/cache's post step, which a job cut off at its limit never reaches,
  // and which saved a copy for every pull request and queue group that only their own ref could read.
  assert.equal(job.steps.some(step => (step.uses ?? '').startsWith('actions/cache@')), false, 'no cache step with a post-step save');
  const machine = job.steps.find(step => step.uses === './.github/actions/install-machine');
  const build = job.steps.find(step => step.name === 'build the fixed release image');
  assert.equal(build.if, "${{ steps.release.outputs.commit != '' && steps.release-cache.outputs.cache-hit != 'true' }}", 'built only on a miss');
  assert.equal(build.run, `bash -c '. scripts/ci-install-lib.sh; keep_release_image "\${{ matrix.area }}"'`);
  assert.equal(build.env.DOCKER_HOST, 'tcp://127.0.0.1:2375', 'on the area\'s own Docker machine, where the proof then finds it');
  assert.equal(build.env.GTMWORKS_RELEASE_IMAGES, restore.with.path);
  const save = job.steps.find(step => step.name === 'keep the fixed release image');
  assert.equal(save.uses, 'actions/cache/save@v4');
  assert.equal(save.if, "${{ steps.release.outputs.commit != '' && steps.release-cache.outputs.cache-hit != 'true' && github.ref == 'refs/heads/main' }}", 'only a run on main saves it: every other ref reads main\'s');
  assert.deepEqual(save.with, restore.with, 'saved where and under what it is looked up');
  const proofStep = job.steps.find(step => step.name === 'the install proof');
  assert.equal(proofStep.env.GTMWORKS_RELEASE_IMAGES, restore.with.path, 'the proof reads the kept images where the cache keeps them');
  const at = step => job.steps.indexOf(step);
  assert.ok(at(restore) < at(machine) && at(machine) < at(build) && at(build) < at(save) && at(save) < at(proofStep), 'looked up, built on the machine and saved, all before the proof runs');
});

// release_image with a stand-in `docker` that logs its calls: without GTMWORKS_RELEASE_IMAGES it builds as before; with
// it, the first run builds and saves, and the next run loads the saved image and builds nothing; an image already on the
// machine (CI's keep_release_image) is neither loaded nor built again.
test('release_image builds a fixed commit once, then loads what it saved', async () => {
  const dir = mkdtempSync(`${tmpdir()}/release-image-`);
  try {
    writeFileSync(`${dir}/docker`, '#!/bin/sh\necho "$*" >> "$DOCKER_LOG"\nif [ "$1" = image ] && [ -z "${DOCKER_HAS:-}" ]; then exit 1; fi\nif [ "$1" = save ]; then : > "$3"; fi\nif [ "$1" = "${DOCKER_FAILS:-}" ]; then exit 1; fi\n');
    chmodSync(`${dir}/docker`, 0o755);
    const run = (env, status = 0, commit = 'abc123') => {
      const out = spawnSync('bash', ['-c', `. scripts/ci-install-lib.sh; release_image ${commit} localhost:5000/gtmworks:0.0.0-main /src`], {
        encoding: 'utf8', env: { ...process.env, NODE_EXTRA_CA_CERTS: '', HTTPS_PROXY: '', https_proxy: '', PATH: `${dir}:${process.env.PATH}`, DOCKER_LOG: `${dir}/log`, ...env },
      });
      assert.equal(out.status, status, out.stderr);
      const log = readFileSync(`${dir}/log`, 'utf8').trim().split('\n');
      rmSync(`${dir}/log`);
      return log;
    };
    const inspect = 'image inspect gtmworks-release:abc123';
    assert.deepEqual(run({ GTMWORKS_RELEASE_IMAGES: '' }), [inspect, 'build -q -t gtmworks-release:abc123 /src', 'tag gtmworks-release:abc123 localhost:5000/gtmworks:0.0.0-main']);
    const kept = { GTMWORKS_RELEASE_IMAGES: `${dir}/kept` };
    assert.deepEqual(run(kept), [inspect, 'build -q -t gtmworks-release:abc123 /src', `save -o ${dir}/kept/abc123.tar gtmworks-release:abc123`, 'tag gtmworks-release:abc123 localhost:5000/gtmworks:0.0.0-main']);
    assert.deepEqual(run(kept), [inspect, `load -q -i ${dir}/kept/abc123.tar`, 'tag gtmworks-release:abc123 localhost:5000/gtmworks:0.0.0-main']);
    // Already on the machine: only tagged.
    assert.deepEqual(run({ ...kept, DOCKER_HAS: '1' }), [inspect, 'tag gtmworks-release:abc123 localhost:5000/gtmworks:0.0.0-main']);
    // A kept archive that does not load (a cut-off save) is built and saved again, then tagged.
    assert.deepEqual(run({ ...kept, DOCKER_FAILS: 'load' }), [inspect, `load -q -i ${dir}/kept/abc123.tar`, 'build -q -t gtmworks-release:abc123 /src', `save -o ${dir}/kept/abc123.tar gtmworks-release:abc123`, 'tag gtmworks-release:abc123 localhost:5000/gtmworks:0.0.0-main']);
    // A failed build saves and tags nothing, and the area's own sentence names it.
    rmSync(`${dir}/kept`, { recursive: true });
    assert.deepEqual(run({ ...kept, DOCKER_FAILS: 'build' }, 1), [inspect, 'build -q -t gtmworks-release:abc123 /src']);
    // The release before the work sandbox skips the checks main's CI already ran, whichever area builds it.
    const before = lib.match(/^before_sandbox_release_commit=([0-9a-f]{40})$/m)[1];
    assert.equal(run({ GTMWORKS_RELEASE_IMAGES: '' }, 0, before)[1], `build -q --build-arg NEXT_SKIP_CHECKS=true -t gtmworks-release:${before} /src`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #1446: on a miss CI builds the area's fixed release in a step of its own, from a checkout of that commit, so a run on
// main can save it before the proof; an area with no fixed release builds nothing.
test('keep_release_image builds the area\'s fixed release from its own checkout, and nothing for an area without one', () => {
  const dir = mkdtempSync(`${tmpdir()}/keep-release-image-`);
  try {
    writeFileSync(`${dir}/docker`, '#!/bin/sh\necho "$*" >> "$DOCKER_LOG"\nif [ "$1" = image ]; then exit 1; fi\n');
    writeFileSync(`${dir}/git`, '#!/bin/sh\necho "git $*" >> "$DOCKER_LOG"\n');
    for (const tool of ['docker', 'git']) chmodSync(`${dir}/${tool}`, 0o755);
    const run = area => {
      const out = spawnSync('bash', ['-c', '. scripts/ci-install-lib.sh; keep_release_image "$1"', '_', area], {
        encoding: 'utf8', env: { ...process.env, NODE_EXTRA_CA_CERTS: '', HTTPS_PROXY: '', https_proxy: '', PATH: `${dir}:${process.env.PATH}`, DOCKER_LOG: `${dir}/log`, RUNNER_TEMP: dir, GTMWORKS_RELEASE_IMAGES: '' },
      });
      assert.equal(out.status, 0, out.stderr);
      let log = [];
      try { log = readFileSync(`${dir}/log`, 'utf8').trim().split('\n'); rmSync(`${dir}/log`); } catch {}
      return log;
    };
    assert.deepEqual(run('first-install'), [], 'no fixed release, nothing built');
    const previous = lib.match(/^previous_release_commit=([0-9a-f]{40})$/m)[1];
    const source = `${dir}/release-image-${previous}`;
    assert.deepEqual(run('update'), [
      `git cat-file -e ${previous}^{commit}`,
      `git worktree remove --force ${source}`,
      `git worktree add --force --detach ${source} ${previous}`,
      `image inspect gtmworks-release:${previous}`,
      `build -q -t gtmworks-release:${previous} ${source}`,
      `tag gtmworks-release:${previous} gtmworks-release:${previous}`,
      `git worktree remove --force ${source}`,
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #423: `./ci.sh install` loads every image the proof runs from the host; the local registry's image is named in the lib
// (start_registry), with the checks' other helpers, each pinned by digest once there (#3164), and the lane lists them
// from those lines.
test('./ci.sh install loads the images the lib names too', () => {
  // The lane's list is the install machine's (#608).
  assert.match(readFileSync(resolve('ci.sh'), 'utf8'), /images=\$\(bash scripts\/ci-install-machine\.sh images\)/);
  const lane = readFileSync(resolve('scripts/ci-install-machine.sh'), 'utf8').split('\n').find(line => line.includes('_image='));
  assert.ok(lane, 'the lane finds the helpers where the lib names them');
  assert.match(lane, /scripts\/ci-install-lib\.sh$/);
  assert.match(lib, /^registry_image='registry:2\.8\.3@sha256:[a-f0-9]{64}'$/m, 'the registry image is named in the lib');
  assert.match(lib, /docker run -d --name install-registry -p 127\.0\.0\.1:5000:5000 "\$registry_image"/);
});

// #504: an update of a sandbox-enabled release with two Companies that fails rolls back to that release's own sandboxes.
// The area installs this release from its own two files, adds a second Company, then takes two failing updates, one whose
// work sandbox does not start and one whose Engine does not start; after each, every Company's Engine reaches its own
// sandbox over SSH with its own key, and every sandbox runs the image the install recorded before.
test('the sandbox-rollback area rolls a failed update of two sandbox-enabled Companies back to their own sandboxes', () => {
  const start = script.indexOf('\nsandbox_rollback() {');
  assert.ok(start > 0, 'the area has a function of its own');
  const area = script.slice(start, script.indexOf('\n}\n', start));
  assert.match(area, /cp "\$root\/release-first\/docker-compose\.install\.yml" "\$root\/release-first\/install\.sh" "\$dir\/"/, "installed from this release's own two files");
  assert.match(area, /second_company install\.sh/, 'with a second Company');
  assert.match(area, /for failing in sandbox engine; do/, 'one update whose sandbox, and one whose Engine, does not start');
  assert.match(area, /if GTMWORKS_ENGINE_WAIT=\d+ sh install\.sh update > update\.log 2>&1; then fail_update/, 'each update must fail');
  assert.match(area, /the previous release keeps serving, with its own Engines again/, 'and say the previous release keeps serving');
  assert.match(area, /ssh -i \/opt\/data\/ssh\/id_ed25519 [\s\S]{0,200}StrictHostKeyChecking=yes[\s\S]{0,200}pn@sandbox hostname/, 'each Engine reaches its sandbox over SSH, as its Agents do');
  assert.match(area, /authorized_keys/, "each sandbox takes its own Engine's key");
  assert.match(area, /\.work-sandbox-image\) == "\$sandbox"/, 'the image recorded before stays recorded');
  assert.match(area, /\{\{\.Config\.Image\}\}' "gtmworks-\$part-\$slug"\) == "\$sandbox"/, 'and every sandbox and exit runs it');
  assert.equal(commitOf('sandbox-rollback').stdout, '', 'it updates from this release, so no fixed commit is built');
  assert.match(lib, /for fixture in [^;]*\brollback-release-install\b/, 'a later area takes its install down');
});

// #540: whether a container publishes a host port is read from its real bindings, never from how many ports it lists.
// Docker lists an exposed, unpublished port with a null binding (`{"2222/tcp":null}`), so a count failed a correct
// sandbox. A stand-in `docker` answers `inspect` with the two fields exactly as Docker 28.5.1 and 29.10.0 both printed
// them for `--expose 2222`, `-p 2222`, `-p 127.0.0.1:2223:2222` and no port (recorded 2026-11-21).
test('publishes_host_port holds for a real binding only, on Docker 28 and Docker 29 output alike', () => {
  const dir = mkdtempSync(`${tmpdir()}/host-port-`);
  try {
    writeFileSync(`${dir}/docker`, '#!/bin/sh\n[ "$1" = inspect ] || exit 2\n[ -n "$INSPECT" ] || exit 1\nprintf "%s\\n" "$INSPECT"\n');
    chmodSync(`${dir}/docker`, 0o755);
    const publishes = inspect => {
      const out = spawnSync('bash', ['-c', '. scripts/ci-install-lib.sh; publishes_host_port some-container'], {
        encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, INSPECT: inspect },
      });
      assert.ok(out.status === 0 || out.status === 1, out.stderr);
      return out.status === 0;
    };
    // `.NetworkSettings.Ports` then `.HostConfig.PortBindings`, as `docker inspect` printed them.
    assert.equal(publishes('{} {}'), false, 'no port at all');
    assert.equal(publishes('{"2222/tcp":null} {}'), false, 'an exposed, unpublished port is listed with no binding');
    assert.equal(publishes('{"2222/tcp":[{"HostIp":"127.0.0.1","HostPort":"2223"}]} {"2222/tcp":[{"HostIp":"127.0.0.1","HostPort":"2223"}]}'), true, 'a fixed host port');
    assert.equal(publishes('{"2222/tcp":[{"HostIp":"0.0.0.0","HostPort":"32768"}]} {"2222/tcp":[{"HostIp":"","HostPort":""}]}'), true, 'a host port Docker chose');
    assert.equal(publishes('null {"2222/tcp":[{"HostIp":"","HostPort":""}]}'), true, 'a binding asked for on a container that is not running');
    assert.equal(publishes(''), true, 'a container docker cannot inspect fails the check');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every "publishes no host port" check of the proof asks publishes_host_port, and none counts ports', () => {
  assert.doesNotMatch(script + lib, /len \.NetworkSettings\.Ports/, 'no check counts the ports a container lists');
  assert.doesNotMatch(script, /\.NetworkSettings\.Ports/, 'the proof reads bindings only through the lib');
  const checks = script.split('\n').filter(line => /publishes no (host )?port/.test(line) && !/^\s*\|\|/.test(line));
  assert.ok(checks.length > 0);
  for (const line of checks) assert.match(line, /publishes_host_port /, line);
});

// The Engine is running while a release area writes its memory, so its SQLite journal (`state.db-journal`) can appear
// and vanish anywhere in the profile; a `chown -R` over the whole profile then fails on the vanished file (#606). A
// stand-in `docker exec` runs the helper's own script against a scratch data folder with a `chown` that records its
// arguments: the memory lands in MEMORY.md, and the profile folder alone and the memories folder it wrote, with what
// is in it, are handed to the Engine's user.
test('tell_engine hands the profile folder and the memories it wrote to the Engine user, never the whole live profile', () => {
  const dir = mkdtempSync(`${tmpdir()}/tell-engine-`);
  try {
    const data = `${dir}/data`;
    mkdirSync(`${data}/profiles/co-1`, { recursive: true });
    writeFileSync(`${dir}/docker`, [
      '#!/bin/bash', '[ "$1" = exec ] && [ "$2" = -i ] || exit 2', 'shift 3',
      '[ "$1" = sh ] && [ "$2" = -ec ] || exit 2', 'body=${3//\\/opt\\/data/$DATA}', 'shift 3',
      'exec sh -ec "$body" "$@"', '',
    ].join('\n'));
    writeFileSync(`${dir}/chown`, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$CHOWNS"\n');
    chmodSync(`${dir}/docker`, 0o755);
    chmodSync(`${dir}/chown`, 0o755);
    const out = spawnSync('bash', ['-c', '. scripts/ci-install-lib.sh; tell_engine some-engine co-1 marker-1'], {
      encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, DATA: data, CHOWNS: `${dir}/chowns` },
    });
    assert.equal(out.status, 0, out.stderr);
    assert.equal(readFileSync(`${data}/profiles/co-1/memories/MEMORY.md`, 'utf8'), 'The company code word is marker-1.\n');
    assert.deepEqual(readFileSync(`${dir}/chowns`, 'utf8').split('\n').filter(Boolean), [`hermes:hermes ${data}/profiles/co-1`, `-R hermes:hermes ${data}/profiles/co-1/memories`]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Spec #831 (#833): a board worker's dangerous command runs because the Engine's managed scope says approve, and the
// proof reads it from inside each Engine, where the Engine reads it, never from the checkout. A stand-in `docker exec`
// answers with a managed file: the install's own holds, and one with no approvals, one that denies, one that names the
// setting under another key and an Engine docker cannot reach each fail. Its temp folder (the next test) is the test's own
// short folder, so only the managed file decides here.
test('engine_board_settings holds only for an Engine whose managed scope approves a board worker\'s dangerous command', () => {
  const dir = mkdtempSync(`${tmpdir()}/board-settings-`);
  try {
    writeFileSync(`${dir}/docker`, [
      '#!/bin/sh', 'if [ "$1 $2 $3 $4 $5 $6" = "exec -u hermes some-engine sh -c" ]; then TMPDIR=$SCRATCH sh -c "$7"; exit; fi',
      '[ "$1" = exec ] && [ "$2" = some-engine ] && [ "$3" = cat ] && [ "$4" = /etc/hermes/config.yaml ] || exit 2',
      '[ -f "$MANAGED" ] || exit 1', 'cat "$MANAGED"', '',
    ].join('\n'));
    chmodSync(`${dir}/docker`, 0o755);
    const holds = managed => {
      if (managed !== null) writeFileSync(`${dir}/managed.yml`, managed);
      else rmSync(`${dir}/managed.yml`, { force: true });
      const out = spawnSync('bash', ['-c', 'set -o pipefail; . scripts/ci-install-lib.sh; engine_board_settings some-engine'], {
        encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, MANAGED: `${dir}/managed.yml`, SCRATCH: dir },
      });
      assert.ok(out.status === 0 || out.status === 1, out.stderr);
      return out.status === 0;
    };
    const terminal = 'terminal:\n  backend: ssh\n';
    assert.equal(holds(readFileSync('scripts/engine-managed.yml', 'utf8')), true, 'the install\'s own managed file');
    assert.equal(holds(terminal), false, 'no approvals at all: a single-query Run refuses a dangerous command');
    assert.equal(holds(`${terminal}approvals:\n  single_query_mode: deny\n`), false, 'a managed scope that denies');
    assert.equal(holds(`${terminal}approvals:\n  cron_mode: approve\n`), false, 'another approval is not the board worker\'s');
    assert.equal(holds(`approvals:\n  cron_mode: deny\nterminal:\n  single_query_mode: approve\n`), false, 'the key under another section');
    assert.equal(holds(null), false, 'an Engine whose managed file docker cannot read');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #833: a board worker's ssh control socket goes under the temp folder its Engine sets, which must be short enough for a
// Unix socket path and exist for the Engine's own user before the gateway starts. The proof asks the Engine itself, as
// its user: a stand-in `docker exec -u hermes` runs the proof's own question with TMPDIR set to the test's folder. The
// install's managed file is the stand-in's answer to the first question, so only the temp folder decides.
test('engine_board_settings holds only for an Engine whose own user has a short temp folder it can write', () => {
  const dir = mkdtempSync(`${tmpdir()}/s-`);
  try {
    writeFileSync(`${dir}/docker`, [
      '#!/bin/sh',
      'if [ "$1 $2 $3 $4" = "exec some-engine cat /etc/hermes/config.yaml" ]; then cat scripts/engine-managed.yml; exit; fi',
      '[ "$1 $2 $3 $4 $5 $6" = "exec -u hermes some-engine sh -c" ] || exit 2',
      'if [ -n "$ENGINE_TMPDIR" ]; then TMPDIR=$ENGINE_TMPDIR sh -c "$7"; else env -u TMPDIR sh -c "$7"; fi', '',
    ].join('\n'));
    chmodSync(`${dir}/docker`, 0o755);
    const holds = scratch => {
      const out = spawnSync('bash', ['-c', 'set -o pipefail; . scripts/ci-install-lib.sh; engine_board_settings some-engine'], {
        encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, ENGINE_TMPDIR: scratch },
      });
      assert.ok(out.status === 0 || out.status === 1, out.stderr);
      return out.status === 0;
    };
    const short = `${dir}/scratch`;
    mkdirSync(short);
    // A board worker's own profile scratch, the folder Hermes picks when TMPDIR is unset: 52 characters before the
    // control folder and the socket's name, which take the path past Linux's 108 bytes.
    const profile = `${dir}/profiles/ag-${'0'.repeat(32)}/cache/scratch`;
    mkdirSync(profile, { recursive: true });
    assert.equal(holds(short), true, 'a short folder the Engine\'s user writes');
    assert.equal(holds(''), false, 'no TMPDIR: every board worker takes its profile\'s scratch');
    assert.equal(holds(`${dir}/missing`), false, 'a TMPDIR that is not there: Python falls back to /tmp');
    assert.equal(holds(profile), false, 'a folder as long as a profile\'s scratch');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Spec #831 (#843): the Agent working a Card opens a person's file where the Engine names it, so every Company's work
// sandbox mounts the Engine's Kanban attachments folder, that one folder of the Engine's own data volume, read-only at
// the Engine's own path, and its user cannot write there. The proof asks the host's Docker: a stand-in `docker` answers
// for an Engine and its sandbox, and only the install's mount holds: none, one of another volume, the whole volume, one
// the sandbox can write, and one whose folder the sandbox's own write reaches each fail.
test('sandbox_card_files holds only for a sandbox that mounts its Engine\'s attachments folder alone, read-only, at the Engine\'s path', () => {
  const dir = mkdtempSync(`${tmpdir()}/card-files-`);
  try {
    writeFileSync(`${dir}/docker`, [
      '#!/bin/sh',
      'case "$*" in',
      '  "inspect -f {{.Name}} some-engine") echo /gtmworks-engine-first;;',
      '  "inspect -f {{range .Mounts}}{{if eq .Destination \\"/opt/data\\"}}{{.Name}}{{end}}{{end}} some-engine") echo gtmworks-engine-first-data;;',
      '  "inspect -f {{range .Mounts}}"*" gtmworks-sandbox-first") echo "$MOUNT";;',
      '  "inspect -f {{range .HostConfig.Mounts}}"*" gtmworks-sandbox-first") echo "$SUBPATH";;',
      '  "exec gtmworks-sandbox-first test -d /opt/data/kanban/attachments") exit 0;;',
      '  "exec gtmworks-sandbox-first sh -c "*) exit "$WRITE";;',
      '  *) exit 2;;',
      'esac', '',
    ].join('\n'));
    chmodSync(`${dir}/docker`, 0o755);
    const holds = ({ mount = 'volume gtmworks-engine-first-data false', subpath = 'kanban/attachments', write = 1 } = {}) => {
      const out = spawnSync('bash', ['-c', 'set -o pipefail; . scripts/ci-install-lib.sh; sandbox_card_files some-engine'], {
        encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, MOUNT: mount, SUBPATH: subpath, WRITE: String(write) },
      });
      assert.ok(out.status === 0 || out.status === 1, out.stderr);
      return out.status === 0;
    };
    assert.equal(holds(), true, 'the install\'s own mount');
    assert.equal(holds({ mount: '' }), false, 'no mount: the Agent cannot open a person\'s file');
    assert.equal(holds({ mount: 'volume gtmworks-engine-second-data false' }), false, 'another Engine\'s folder');
    assert.equal(holds({ mount: 'volume gtmworks-engine-first-data true' }), false, 'a mount the sandbox can write');
    assert.equal(holds({ subpath: '' }), false, 'the Engine\'s whole volume, its keys with it');
    assert.equal(holds({ write: 0 }), false, 'a folder the sandbox\'s write reaches');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Spec #831 (#833): the board's proof on the real Engine is one step of an area the proof already runs, never a job of
// its own. It ran in agents-sandbox until that area reached its 12 minutes with the step still waiting (run 45841934073),
// then in the open-design area; when that area went with Open Design (decision 0079, #911) it moved to the proxy area,
// the install proof's shortest (5.2 to 6.1 of its 12 minutes on runs 46017590820, 46015520768 and 45984865346). The
// proxy area makes the second Company and the first Company's second Agent as agents-sandbox does, before its rate limit
// locks the Owner out, and reads where the worker's file landed from the host's Docker; every Engine it made, the new
// Company's included, and every Engine an update brings up holds the board worker's setting.
test('the Kanban check runs inside the proxy area, and every Engine made or updated holds the board setting', () => {
  const area = (name, next) => script.slice(script.indexOf(`\n${name}() {`), script.indexOf(next, script.indexOf(`\n${name}() {`)));
  const proxyArea = area('proxy', '\n# update:');
  const sandbox = area('agents_sandbox', '\n# backup:');
  const kanban = proxyArea.indexOf(' - kanban "$kanban_marker" <');
  assert.ok(kanban > 0, 'the proxy area runs the Kanban check');
  assert.equal(sandbox.includes(' - kanban '), false, 'agents-sandbox no longer runs it');
  assert.ok(proxyArea.indexOf('second_company ||') < proxyArea.indexOf(' - prepare <'), 'two Companies before their profiles are read');
  assert.ok(proxyArea.indexOf(' - prepare <') < proxyArea.indexOf(' - second <') && proxyArea.indexOf(' - second <') < kanban, 'the Card is worked by the second Agent, which exists by then');
  assert.ok(proxyArea.indexOf('point_engine_at_fake_model') < proxyArea.indexOf(' - prepare <'), 'the Engine answers Runs with the fake model');
  assert.ok(proxyArea.indexOf('kanban-board/restore.py') > kanban && proxyArea.indexOf('kanban-board/restore.py') < proxyArea.indexOf('check-install-rate-limit.mjs'), 'the board is worked before the rate limit locks the Owner out');
  assert.ok(proxyArea.indexOf('kanban-board/stop.py') > kanban && proxyArea.indexOf('kanban-board/stop.py') < proxyArea.indexOf('check-install-rate-limit.mjs'), 'a person\'s Stop is checked on the same board, before the lock-out');
  assert.ok(proxyArea.indexOf('dashboard_theme') < proxyArea.indexOf('point_engine_at_fake_model'), 'the dashboard\'s theme is read before the fake model rewrites the Engine\'s config');
  assert.equal(script.split(' - kanban ').length - 1, 1, 'the Kanban check runs once in the whole proof');
  assert.ok(!matrix.includes('kanban') && !cases.some(({ name }) => /kanban|board/.test(name)), 'no area of its own');
  // Where the worker's file and its dangerous command landed is read from the host's Docker, which a tool's answer
  // cannot fake: in the Company's sandbox, and nowhere on the Engine outside its Kanban folders.
  for (const read of ['docker exec "$sandbox" cat "/work/$kanban_marker-card.txt"', '/opt/data/kanban']) {
    assert.ok(proxyArea.includes(read), read);
    assert.equal(sandbox.includes(read), false, `agents-sandbox no longer reads ${read}`);
  }
  assert.match(proxyArea, /for folder in \.engines\/\*\/; do[\s\S]*?engine_board_settings "\$name"/, 'every Company\'s Engine of the area holds the setting');
  assert.match(proxyArea, /for folder in \.engines\/\*\/; do[\s\S]*?sandbox_card_files "\$name"/, 'every Company\'s sandbox of the area holds the Engine\'s attachments folder (#843)');
  // The worker opened the person's file in the sandbox and could not write beside it, read from the host's Docker (#843).
  for (const read of ['docker exec "$sandbox" cat "/work/$kanban_marker-attachment.txt"', '"attachment_write":"refused"', '$kanban_marker-planted']) assert.ok(proxyArea.includes(read), read);
  // The update area's one-Engine release is refused before any Engine is brought up (#1296): only engines-update brings
  // one up by an update.
  for (const [name, update] of [['engines_update', "sh install.sh update || fail 'update every Company Engine'"]]) {
    const body = area(name, '\n}\n');
    const updated = body.indexOf(update);
    assert.ok(updated > 0 && body.indexOf('engine_board_settings', updated) > updated, `${name}: an Engine the update brought up holds the setting`);
    assert.ok(body.indexOf('sandbox_card_files', updated) > updated, `${name}: a sandbox the update brought up holds the Engine's attachments folder`);
  }
});

// #911 (decision 0079): no Open Design ships, and an area that stays proves it on the real install: the running work
// sandbox has no /opt/open-design, and no Engine of the area, once its Agents are made, holds an `od-` design profile.
// The check reads each Engine's own profiles, and fails when it cannot read its Company's own, so it is never vacuous.
test('the proxy area checks the work sandbox carries no Open Design and no Engine holds a design profile', () => {
  const area = (name, next) => script.slice(script.indexOf(`\n${name}() {`), script.indexOf(next, script.indexOf(`\n${name}() {`)));
  const proxyArea = area('proxy', '\n# update:');
  const image = proxyArea.indexOf('docker exec "$sandbox" test ! -e /opt/open-design');
  assert.ok(image > 0, 'the running sandbox has no /opt/open-design');
  assert.ok(proxyArea.indexOf(' - second <') < proxyArea.indexOf("grep -q '^od-'"), 'the profiles are read once every Agent is made');
  assert.match(proxyArea, /for folder in \.engines\/\*\/; do\n  name=\$\(engine_value "\$folder" NAME\)\n  profiles=\$\(docker exec "\$name" ls \/opt\/data\/profiles\)[^\n]*\n  grep -q '\^co-'[^\n]*\n  if grep -q '\^od-'/, 'every Engine of the area');
  assert.doesNotMatch(script, /\nopen_design\(\) \{/, 'the open-design area is gone');
  assert.doesNotMatch(readFileSync(resolve('sandbox/Dockerfile'), 'utf8'), /open-design|OPEN_DESIGN/, 'the image builds no Open Design');
  assert.doesNotMatch(readFileSync(resolve('sandbox/sshd_config'), 'utf8'), /StreamLocal/, 'sshd forwards no socket: only the Open Design runtime used one');
});

// #3393: the line puts the updater's timer on the install machine, and it runs every minute there too, removing the
// container of an Add-on whose files a person put in place by hand (get.sh drop_gone_addons) before the one-line area's
// own installer can. The area stops it while it swaps files by hand, after any run it started ends, and starts it again
// as it was: a systemd user timer, or the cron line, with the rest of the table kept (#3398: in its place when nothing
// changed meanwhile, and never over a table it could not read).
test('pause_updater_timer stops the updater timer, waits for its run, and resume_updater_timer starts it again', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'updater-timer-'));
  const bin = resolve(dir, 'bin');
  mkdirSync(bin);
  const fake = (name, body) => { writeFileSync(resolve(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(resolve(bin, name), 0o755); };
  // A run of the updater is under way for its first two looks, then ends.
  fake('pgrep', `echo "$*" >> "${dir}/pgrep.log"; n=$(cat "${dir}/runs" 2> /dev/null || echo 0); echo $((n+1)) > "${dir}/runs"; [ "$n" -lt 2 ]`);
  fake('sleep', 'true');
  // meanwhile: what happens to the table while the files are swapped: a line added, nothing, or the table unreadable.
  const run = (systemd, table, meanwhile = 'echo "@daily added-meanwhile" >> "$table"') => {
    rmSync(resolve(dir, 'runs'), { force: true });
    rmSync(resolve(dir, 'calls'), { force: true });
    fake('systemctl', `echo "systemctl $*" >> "${dir}/calls"; case "$*" in '--user is-active --quiet gtmworks-updater.timer') exit ${systemd ? 0 : 1};; esac`);
    writeFileSync(resolve(dir, 'table'), table);
    rmSync(resolve(dir, 'unreadable'), { force: true });
    fake('crontab', `case "$1" in -l) [ ! -e "${dir}/unreadable" ] || exit 1; cat "${dir}/table";; -) cat > "${dir}/table"; echo "crontab -" >> "${dir}/calls";; *) cp "$1" "${dir}/table"; echo "crontab file" >> "${dir}/calls";; esac`);
    const out = spawnSync('bash', ['-c', `set -o pipefail; . scripts/ci-install-lib.sh; pause_updater_timer /in.stall || exit 3; cat "${dir}/table" > "${dir}/paused"; table="${dir}/table"; ${meanwhile}; resume_updater_timer`], {
      encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir },
    });
    assert.equal(out.status, 0, out.stderr);
    return { calls: readFileSync(resolve(dir, 'calls'), 'utf8').trim().split('\n'), paused: readFileSync(resolve(dir, 'paused'), 'utf8'), table: readFileSync(resolve(dir, 'table'), 'utf8') };
  };
  try {
    const systemd = run(true, '');
    assert.deepEqual(systemd.calls, ['systemctl --user is-active --quiet gtmworks-updater.timer', 'systemctl --user stop gtmworks-updater.timer', 'systemctl --user start gtmworks-updater.timer']);
    assert.equal(readFileSync(resolve(dir, 'runs'), 'utf8').trim(), '3', 'it waits for the run under way to end');
    assert.match(readFileSync(resolve(dir, 'pgrep.log'), 'utf8'), /^-f -- gtmworks\\\.sh --command --dir \/in\\\.stall updater$/m);
    const line = '* * * * * env PATH=/bin /home/u/.local/bin/gtmworks updater > /dev/null 2>&1 # gtmworks updater\n';
    const cron = run(false, `MAILTO=""\n${line}`);
    assert.equal(cron.paused, 'MAILTO=""\n', 'the cron line is out while the files are swapped, the rest of the table kept');
    assert.equal(cron.table, `MAILTO=""\n@daily added-meanwhile\n${line}`, 'the updater line is back, and a line added meanwhile is kept');
    // Only the cron line in the table: an empty table while paused, not a failure.
    assert.equal(run(false, line).paused, '');
    // Nothing changed meanwhile: the table comes back whole, the updater's line before a setting written after it.
    const ordered = `${line}SHELL=/bin/bash\n@daily other\n`;
    assert.equal(run(false, ordered, 'true').table, ordered, 'the updater line keeps its place among the settings');
    // A table that cannot be read at resume is never taken for an empty one: the table from before the pause goes back.
    assert.equal(run(false, `MAILTO=""\n${line}`, `touch "${dir}/unreadable"`).table, `MAILTO=""\n${line}`, 'an unreadable table gets the one from before the pause');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #5217: an Engine that has just started again may read as working, or not at all, for a moment (run 51841815045), so
// the cut-off part of company-agents looks again as the updater's timer does, for a bounded time.
test('updater_until_read runs the updater again only while that Company waits as working or unread', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'updater-until-read-'));
  const lib = resolve('scripts/ci-install-lib.sh');
  // Each look writes the next of these as the file of who waits, and the last one again after that.
  const run = (looks, { status = 0 } = {}) => {
    const cases = looks.map((lines, n) => `${n === looks.length - 1 ? '*' : n + 1}) printf '%s' '${lines}';;`).join(' ');
    return spawnSync('bash', ['-c', `set -eo pipefail; . "${lib}"; cd "${dir}"; n=0
gtmworks() { [ "$*" = updater ] || exit 9; n=$((n+1)); case $n in ${cases} esac > .gtmworks-agents-waiting; return ${status}; }
sleep() { SECONDS=$((SECONDS+$1)); }
updater_until_read first > /dev/null || { echo "failed $n"; exit 0; }
echo "$n"`], { encoding: 'utf8' }).stdout.trim();
  };
  const first = why => `first 1 0 none ${why}\n`;
  try {
    assert.equal(run(['']), '1', 'nobody waits');
    assert.equal(run([first('unread'), '']), '2', 'unread once, updated on the second look');
    assert.equal(run([first('working'), first('unread'), '']), '3');
    assert.equal(run([first('failed')]), '1', 'a start that failed is not looked at again');
    assert.equal(run([first('backup')]), '1');
    assert.equal(run(['other 1 0 none working\n']), '1', 'another Company is not waited for');
    assert.equal(run([first('unread')]), '37', 'it stops after three minutes, a look every five seconds');
    assert.equal(run([first('unread')], { status: 1 }), 'failed 1', 'an updater that fails fails at once');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const cutOff = script.slice(script.indexOf("echo '== a run cut off halfway is put right by the next one'"));
  assert.match(cutOff, /^updater_until_read first \|\| \{.*\}\nfor folder in [^\n]*runs_release "\$folder" '# 0\.0\.3'/m);
});

// #5445: v0.3.0's installer was published before an installer repeated a deadlocked migration by itself (#983). Its cutover
// met its own worker's reads (run 52188718859), it said "run the install command again", and the proof stopped there.
test('install_published runs the install command again only for an installer that cannot repeat a deadlock itself', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'install-published-'));
  const deadlock = 'psql:/migrations/1_cutover.sql:57: ERROR:  deadlock detected';
  const again = 'This release serves, but its cutover migrations did not apply: run the install command again.';
  // Each run of the stand-in installer says the next of these and fails, then the runs after them succeed.
  const run = (failures, { repeats = false } = {}) => {
    rmSync(`${dir}/runs`, { force: true });
    for (let n = 1; n <= 9; n += 1) rmSync(`${dir}/failure-${n}`, { force: true });
    failures.forEach((lines, n) => writeFileSync(`${dir}/failure-${n + 1}`, `${lines.join('\n')}\n`));
    writeFileSync(`${dir}/install.sh`, `${repeats ? "# grep -q 'ERROR:  deadlock detected' migrations.log\n" : ''}echo run >> '${dir}/runs'
failure="${dir}/failure-$(wc -l < '${dir}/runs' | tr -d ' ')"
if [ -f "$failure" ]; then cat "$failure" >&2; exit 3; fi
echo installed
`);
    const out = spawnSync('bash', ['-c', `set -e; . scripts/ci-install-lib.sh; install_published "$1" || { echo "failed $?"; exit 0; }`, '_', dir], {
      encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: dir },
    });
    return { runs: readFileSync(`${dir}/runs`, 'utf8').trim().split('\n').length, out: out.stdout };
  };
  try {
    assert.equal(run([]).runs, 1, 'an install that succeeds runs once');
    const second = run([[deadlock, again]]);
    assert.equal(second.runs, 2);
    assert.ok(second.out.includes(deadlock) && second.out.includes('installed') && !second.out.includes('failed'), 'both runs are in the log');
    const stuck = run(Array(9).fill([deadlock, again]));
    assert.equal(stuck.runs, 5, 'five runs at most, as an installer that repeats it does');
    assert.match(stuck.out, /failed 3/);
    for (const [why, lines, options] of [
      ['another failure of the cutover', ['ERROR:  column does not exist', again]],
      ['a deadlock the installer did not ask to be run again for', [deadlock]],
      ['an installer that repeats a deadlock itself', [deadlock, again], { repeats: true }],
    ]) {
      const { runs, out } = run([lines], options);
      assert.equal(runs, 1, why);
      assert.match(out, /failed 3/, why);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #3695: the sizes area holds a render under a limit it must be stopped at. A render's peak varies from run to run by
// more than a fifth (run 50247784469: 501 MiB at the defaults, then 354 MiB for the same render), so a limit of four
// fifths of the measured peak let it finish and failed a whole run in area 18 of 21. The limit is half the peak.
test('the sizes area holds the render at half its measured peak, under Chromium\'s spread from run to run', () => {
  const low = script.match(/^low_mib=\$\(\( (.+) \)\)$/m)?.[1];
  assert.equal(low, 'render_peak / 2');
  const limit = peak => Math.max(Math.floor(peak / 2), 64);
  assert.ok(limit(501) < 354, 'the lower render of run 50247784469 is still over the limit');
  assert.match(script, /^\(\( low_mib >= 64 \)\) \|\| low_mib=64$/m);
});

// #3681: a whole run (`./ci.sh install`) runs every area on one machine, and one machine runs one install. The one-line
// area ends with its `--version` install running in `one-line-fresh`, so the updater area's own one-line install was
// refused ("gtmworks already runs from …/one-line-fresh") in area 20 of 21 of run 50281797064, and the updater area
// ends with its own running in `updater-home/gtmworks` before measure: the next area's reset takes both down, as it does
// the release areas' folders.
test('an area\'s reset takes down the installs the one-line and updater areas leave running in their folders', () => {
  const lib = readFileSync('scripts/ci-install-lib.sh', 'utf8');
  assert.match(lib, /for fixture in [^;]*\bone-line-fresh\b/, 'the one-line area\'s --version install is taken down');
  assert.match(lib, /for fixture in [^;]*\bupdater-home\/gtmworks\b/, 'the updater area\'s install is taken down before measure');
  assert.match(script, /^dir="\$workspace\/updater-home\/gtmworks"$/m, 'the folder the updater area installs into');
  assert.match(script, /^fresh="\$workspace\/one-line-fresh"$/m, 'the folder the one-line area installs into last');
  const updater = script.slice(script.indexOf('\nupdater() {'));
  assert.ok(updater.indexOf('reset_install') < updater.indexOf('the one line installs v0.0.0'), 'the updater area resets before its one-line install');
});

// #5664: a release's worker makes the Company's profile in the Engine first and its main Agent in the database only once
// that profile's tools are written and it answers. A proof that waited for the profile alone stopped the worker in
// between (run 52837484044): the Company had no main Agent, so the Agent staged beside it was the only one on the
// profile, and the update rightly found no old profile to refuse.
test('an older release\'s install is ready once its worker made the Company\'s main Agent, not only its profile', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'main-agent-made-'));
  try {
    const wait = made => spawnSync('bash', ['-c', `. scripts/ci-install-lib.sh
      sleep() { :; }
      db() { echo "$2" >> "$dir/asked"; [[ $(wc -l < "$dir/asked") -ge $made ]] && echo 1 || echo 0; }
      : > "$dir/asked"; main_agent_made company-1 co-1; code=$?; wc -l < "$dir/asked"; head -n 1 "$dir/asked"; exit $code`],
    { encoding: 'utf8', env: { ...process.env, dir, made: String(made) } });
    const late = wait(3);
    assert.equal(late.status, 0, late.stderr);
    const [asks, query] = late.stdout.trim().split('\n');
    assert.equal(asks.trim(), '3', 'it asks until the main Agent is there');
    assert.match(query, /public\.hermes_agents where company_id='company-1' and profile='co-1' and is_default/);
    assert.equal(wait(1000).status, 1, 'a main Agent never made fails the wait');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const name of ['previous_release_install', 'stable_release_install']) {
    const start = script.indexOf(`\n${name}() {`);
    assert.match(script.slice(start, script.indexOf('\n}\n', start)), /^main_agent_made "\$company" "\$profile"/m, `${name} waits for the main Agent`);
  }
});
