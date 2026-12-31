import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { cloudWalk, pluginBefore, specFileBudget } from '../scripts/ci-areas.mjs';

// Which CI jobs an event starts (#405, replacing the draft rule of #333): a draft pull request runs what its files need,
// exactly as a ready one does, and marking it ready starts nothing by itself. A pull request runs the light stage only
// (#2494): `fast`, the database when it changed and the repeated specs stage when a spec changed. A push to main and a
// group of the merge queue run every suite unless the change is documents only. The real workflow's job conditions are evaluated against the real area script's
// answer. The app image is built by one job and loaded by the browser suite (#403) and by the install proof (#406),
// which the guard tests below read from the same file.
const ci = load(readFileSync(resolve('.github/workflows/ci.yml'), 'utf8'));
const areas = (files, main) => Object.fromEntries(
  execFileSync(process.execPath, [resolve('scripts/ci-areas.mjs'), ...(main ? ['--main'] : []), ...files], { encoding: 'utf8' })
    .trim().split('\n').map(line => line.split('=')).concat([['cloud-walk', String(!main && cloudWalk(files))], ['plugin-before', String(pluginBefore(files))]]),
);

// GitHub's expression syntax, for the operators ci.yml's job conditions use, read as JavaScript: no job fails here, and
// a missing property reads as null, as GitHub reads it. A property name may carry a dash (`edit-only`), so every step
// of a dot path is read as a key.
const evaluate = (expression, context) => new Function(
  'github', 'needs', 'inputs', 'always', 'cancelled', 'success', 'failure',
  `return (${expression.replace(/^\$\{\{|\}\}$/g, '').trim().replace(/\b(github|needs|inputs)((?:\.\w[\w-]*)+)/g, (path) => path.split('.').map((part, index) => (index === 0 ? part : `?.[${JSON.stringify(part)}]`)).join(''))});`,
)(context.github, context.needs, context.inputs ?? {}, () => true, () => false, () => true, () => false);

// `inputs` is what a call or a manual run passes: `Full suite after merge` calls the workflow with `full` (#2800).
function started({ event, draft, files, answers, inputs = {} }) {
  const outputs = answers ?? areas(files, event === 'push' || event === 'merge_group');
  const github = { event_name: event, event: event === 'pull_request' ? { pull_request: { draft } } : {} };
  const run = new Set();
  // A job that names no condition is skipped unless each of its needs ran; one that names a status function is judged
  // by its own condition, which reads its needs' results as GitHub gives them (#403). The pass repeats until no job is
  // left to add, so a job's place in the file does not decide what starts.
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, job] of Object.entries(ci.jobs)) {
      if (run.has(name)) continue;
      const needs = Object.fromEntries([...run].map(ran => [ran, { result: 'success', outputs: ran === 'changes' ? outputs : {} }]));
      const ready = [job.needs ?? []].flat().every(need => run.has(need));
      if (job.if === undefined ? ready : evaluate(String(job.if), { github, needs, inputs })) {
        run.add(name);
        changed = true;
      }
    }
  }
  return [...run].sort();
}

// #411: `check` treats an image job that was skipped as passed only when nothing asked for it (scripts/ci-verdict.mjs),
// so the answer it reads must be the image job's own condition for every event. A manual run with both inputs off asks
// for no browser or install suite, and still starts the image job: the measurement loads that build (#408).
test('the image answer check reads agrees with the image job for every event, a manual run with both suites off too', () => {
  const env = ci.jobs.check.steps.at(-1).env;
  const cases = [
    { event: 'pull_request', outputs: areas(heavyFiles, false) },
    { event: 'pull_request', outputs: areas(documentFiles, false) },
    { event: 'push', outputs: areas(heavyFiles, true) },
    { event: 'workflow_dispatch', outputs: { integration: 'false', install: 'false' } },
  ];
  for (const { event, outputs } of cases) {
    const context = { github: { event_name: event }, needs: { changes: { result: 'success', outputs } } };
    assert.equal(evaluate(env.IMAGE_RUN, context), evaluate(String(ci.jobs.image.if), context), `${event}: ${JSON.stringify(outputs)}`);
  }
  const manual = { github: { event_name: 'workflow_dispatch' }, needs: { changes: { result: 'success', outputs: { integration: 'false', install: 'false' } } } };
  assert.equal(evaluate(env.IMAGE_RUN, manual), true, 'a manual run asks for the image the measurement loads');
});

// #2342: the repeated specs stage is a pull request's own, so a push or a merge group that falls back to `specs=true`
// must not ask `check` for it; a pull request with an unknown change list still does.
test('a push never asks check for the specs stage, even when classification falls back to true', () => {
  const env = ci.jobs.check.steps.at(-1).env;
  for (const event of ['push', 'merge_group', 'workflow_dispatch']) {
    const context = { github: { event_name: event }, needs: { changes: { result: 'success', outputs: { specs: 'true' } } } };
    assert.equal(evaluate(env.SPECS_RUN, context), false, event);
  }
  const pull = { github: { event_name: 'pull_request' }, needs: { changes: { result: 'success', outputs: { specs: 'true' } } } };
  assert.equal(evaluate(env.SPECS_RUN, pull), true);
  const none = { github: { event_name: 'pull_request' }, needs: { changes: { result: 'success', outputs: { specs: 'false' } } } };
  assert.equal(evaluate(env.SPECS_RUN, none), false);
});

// next.config.mjs reads NEXT_SKIP_CHECKS when it loads, as Next does inside the image build (#403): each case loads it
// in a process of its own, with the variable set as the build sets it.
const configFor = value => JSON.parse(spawnSync(process.execPath, [
  '--input-type=module', '-e',
  `const { default: config } = await import(${JSON.stringify(resolve('next.config.mjs'))}); process.stdout.write(JSON.stringify(config));`,
], {
  encoding: 'utf8',
  env: value === undefined ? { PATH: process.env.PATH } : { PATH: process.env.PATH, NEXT_SKIP_CHECKS: value },
}).stdout);

const heavyFiles = ['supabase/migrations/0001_example.sql', 'app/api/health/route.ts', 'scripts/install.sh'];
const heavy = ['database', 'integration', 'install'];
// The install proof is one job, one matrix entry per area (#406), named `install-<area>`.
const installJobs = ['install'];
const screenFiles = ['app/c/[slug]/[[...section]]/home.tsx'];
const documentFiles = ['docs/testing.md', 'README.md'];
// The fast gate the queue and a push to main run for a code change (#2800, decision 0175): the first job, the fast job, the
// database, the smoke set and the boot proof, `check`, the flaky record of the smoke set's report and the images' cache.
const gateJobs = ['boot', 'changes', 'check', 'database', 'fast', 'flaky-record', 'node', 'smoke', 'supabase-images'];
// The first job's answer when `Full suite after merge` calls the workflow with `full` (#2800): every suite, whatever changed.
const full = { components: 'true', database: 'true', integration: 'true', specs: 'false', install: 'true', smoke: 'false', boot: 'false', 'cloud-walk': 'false', 'plugin-before': 'true', 'edit-only': 'false', 'install-areas': JSON.stringify(['first-install', 'companies', 'agents', 'agents-sandbox', 'backup', 'backup-engines', 'backup-store', 'proxy', 'rollback', 'update', 'previous-archive', 'release-update', 'sandbox-update', 'sandbox-update-failed', 'staged-update', 'staged-update-failed', 'sandbox-rollback', 'sizes', 'engines-update', 'one-line', 'updater', 'company-agents']) };

test('marking a pull request ready starts no run by itself: the pull request event types leave out ready_for_review', () => {
  assert.equal(ci.on.pull_request.types.includes('ready_for_review'), false);
  for (const type of ['opened', 'synchronize', 'reopened']) assert.ok(ci.on.pull_request.types.includes(type), type);
});

test('the change touches database, app and install files: a pull request asks for the database only, the queue for the fast gate', () => {
  const outputs = areas(heavyFiles, false);
  assert.deepEqual([outputs.database, outputs.integration, outputs.install, outputs.smoke, outputs.boot], ['true', 'false', 'false', 'false', 'false']);
  const queue = areas(heavyFiles, true);
  assert.deepEqual([queue.database, queue.integration, queue.install, queue.smoke, queue.boot], ['true', 'false', 'false', 'true', 'true']);
});

test('a draft that changes database, app and install files starts the database job and nothing else heavy', () => {
  assert.deepEqual(started({ event: 'pull_request', draft: true, files: heavyFiles }), ['changes', 'check', 'cloud-verify', 'database', 'fast', 'node']);
});

test('a draft that changes only screens starts only changes, fast, the cloud walk and check', () => {
  const outputs = areas(screenFiles, false);
  assert.equal(outputs.components, 'true');
  for (const suite of heavy) assert.equal(outputs[suite], 'false', suite);
  assert.deepEqual(started({ event: 'pull_request', draft: true, files: screenFiles }), ['changes', 'check', 'cloud-verify', 'fast', 'node']);
});

test('a draft that changes only documents starts no heavy suite', () => {
  for (const suite of heavy) assert.equal(areas(documentFiles, false)[suite], 'false', suite);
  assert.deepEqual(started({ event: 'pull_request', draft: true, files: documentFiles }), ['changes', 'check', 'fast', 'node']);
});

// #2407: a title or body edited to fix it re-reads `check` alone. An edit starts the workflow; the first job asks for
// no suite, because no file changed; the fast job and every heavy suite skip; the edit-code-result job reads the code
// result (#2443); and `check` reads the text again and the edit job's answer. An edit that retargets the pull request
// moves the diff, so it classifies as a push does.
test('a pull request edited alone runs check, the edit result, and no suite, and a retarget classifies as a push', () => {
  assert.ok(ci.on.pull_request.types.includes('edited'), 'an edit starts a run');
  const step = ci.jobs.changes.steps.find(s => s.id === 'classify');
  assert.equal(step.env.EVENT_ACTION, '${{ github.event.action }}');
  assert.equal(step.env.BASE_FROM, '${{ github.event.changes.base.ref.from }}');
  const answers = classify('pull_request', heavyFiles, 'edited');
  assert.deepEqual(answers, { components: 'false', database: 'false', integration: 'false', specs: 'false', install: 'false', smoke: 'false', boot: 'false', 'plugin-before': 'false', 'edit-only': 'true', 'install-areas': '[]' });
  assert.deepEqual(started({ event: 'pull_request', draft: false, files: heavyFiles, answers }), ['changes', 'check', 'edit-code-result']);
  const retarget = classify('pull_request', heavyFiles, 'edited', 'release');
  assert.equal(retarget['edit-only'], 'false');
  assert.deepEqual([retarget.database, retarget.integration, retarget.install], ['true', 'false', 'false']);
});

// #2407: an edit alone runs in a concurrency group of its own, so its quick check never cancels a running suite, and a
// bot's body edit (CodeRabbit writes its summary there) cannot cancel one either. A retarget keeps the branch's group.
test('an edit alone runs in a concurrency group of its own, and a retarget keeps the branch\'s', () => {
  const group = (event, action, changes = {}) => ci.concurrency.group.replace(/\$\{\{([\s\S]+?)\}\}/g,
    (_, expression) => String(evaluate(`\${{${expression}}}`, { github: { ref: 'refs/pull/2411/head', event_name: event, event: { action, changes } }, needs: {} })));
  assert.equal(group('pull_request', 'synchronize'), 'ci-refs/pull/2411/head');
  assert.equal(group('pull_request', 'opened'), 'ci-refs/pull/2411/head');
  assert.equal(group('pull_request', 'edited', { title: { from: 'a title' } }), 'ci-refs/pull/2411/head-edit');
  assert.equal(group('pull_request', 'edited', { body: { from: 'a body' } }), 'ci-refs/pull/2411/head-edit');
  assert.equal(group('pull_request', 'edited', { base: { ref: { from: 'release' } } }), 'ci-refs/pull/2411/head');
  assert.equal(group('push'), 'ci-refs/pull/2411/head');
});

// #3626: a newer manual whole-suite run on a branch other than main cancels the older one in progress, in CI dispatched
// with `full` and in `Full suite after merge` dispatched by hand, whose call to CI reads that event and passes `full`.
// main's runs are never cancelled (decision 0175, ADR 0055), any other manual run (a `repeat`, Quarantine's check) is
// never cancelled, as a newer one may ask for other work (#3634's review), and a pull request's newer run cancels its
// older one as before.
test('a newer manual run on a branch cancels the older one, and main\'s runs are never cancelled', async () => {
  const { load } = await import('js-yaml');
  const full = load(readFileSync(resolve('.github/workflows/full-suite.yml'), 'utf8'));
  const cancels = (workflow, event_name, ref, inputs = { full: true }) => evaluate(String(workflow.concurrency['cancel-in-progress']), { github: { event_name, ref, event: {} }, inputs, needs: {} });
  for (const workflow of [ci, full]) {
    assert.equal(cancels(workflow, 'workflow_dispatch', 'refs/heads/claude/a-ticket'), true, 'a manual whole-suite run on a branch');
    for (const event of ['push', 'schedule', 'workflow_dispatch']) assert.equal(cancels(workflow, event, 'refs/heads/main'), false, `main, ${event}`);
  }
  for (const inputs of [{ full: false }, { full: false, repeat: 'tests/a.spec.ts' }, {}]) {
    assert.equal(cancels(ci, 'workflow_dispatch', 'refs/heads/claude/a-ticket', inputs), false, `a manual run without \`full\`: ${JSON.stringify(inputs)}`);
  }
  assert.equal(cancels(ci, 'pull_request', 'refs/pull/7/merge'), true, 'a pull request, unchanged');
  assert.equal(cancels(ci, 'merge_group', 'refs/heads/gh-readonly-queue/main/pr-7-abc'), false, 'a group of the merge queue');
  assert.equal(cancels(full, 'pull_request', 'refs/pull/7/merge'), false, 'full-suite.yml has no pull request run');
  // The whole suite's mark comes before the ref (#3634's review): no branch's name makes its group another's.
  const group = (event_name, ref, inputs, run_id = '501') => ci.concurrency.group.replace(/\$\{\{([\s\S]+?)\}\}/g,
    (_, expression) => String(evaluate(`\${{${expression}}}`, { github: { ref, event_name, run_id, event: {} }, inputs, needs: {} })));
  assert.equal(group('workflow_dispatch', 'refs/heads/claude/a-ticket', { full: true }), 'ci-full-refs/heads/claude/a-ticket');
  assert.equal(group('workflow_dispatch', 'refs/heads/claude/a-ticket', { full: true }, '502'), 'ci-full-refs/heads/claude/a-ticket', 'whole-suite runs by hand share their branch\'s group');
  // Any other run by hand has a group of its own (#3637's review): no newer request replaces it while it waits.
  assert.equal(group('workflow_dispatch', 'refs/heads/claude/a-ticket', { full: false }), 'ci-refs/heads/claude/a-ticket-run-501');
  assert.notEqual(group('workflow_dispatch', 'refs/heads/claude/a-ticket', { repeat: 'tests/a.spec.ts' }, '502'), group('workflow_dispatch', 'refs/heads/claude/a-ticket', {}, '503'));
  assert.equal(group('push', 'refs/heads/main', {}), 'ci-refs/heads/main', 'a push keeps its branch\'s group');
  assert.notEqual(group('workflow_dispatch', 'refs/heads/main-full', { full: false }), group('push', 'refs/heads/main', { full: true }), 'a branch named main-full');
  // A manual run is named by its group, which `check` reads to know which newer run superseded it (scripts/ci-verdict.mjs).
  const { WHOLE_SUITE_BY_HAND } = await import('../scripts/ci-verdict.mjs');
  const name = (event_name, inputs) => evaluate(ci['run-name'], { github: { event_name }, inputs, needs: {} });
  assert.equal(name('workflow_dispatch', { full: true }), WHOLE_SUITE_BY_HAND);
  assert.equal(name('workflow_dispatch', { full: false }), 'CI by hand');
  // A repeat run is named so an edit's `check` never reads it as the head's code result (#3662).
  const { REPEAT_BY_HAND } = await import('../scripts/pr-edit-code-result.mjs');
  assert.equal(name('workflow_dispatch', { full: false, repeat: 'tests/a.spec.ts' }), REPEAT_BY_HAND);
  assert.equal(name('workflow_dispatch', { full: false, repeat: '' }), 'CI by hand');
  for (const event of ['pull_request', 'push', 'merge_group']) assert.equal(name(event, {}), '', `${event} keeps GitHub's own name`);
});

test('a draft and a ready pull request start the same jobs for the same files', () => {
  for (const files of [heavyFiles, screenFiles, documentFiles]) {
    assert.deepEqual(
      started({ event: 'pull_request', draft: true, files }),
      started({ event: 'pull_request', draft: false, files }),
      files.join(', '),
    );
  }
});

// #2342: a pull request that adds or changes a browser spec starts the repeated specs stage; the merge queue and main
// never do, where the whole suite already runs.
test('a pull request that changes a browser spec starts the repeated specs stage, and the merge queue and main never do', () => {
  const pull = started({ event: 'pull_request', draft: false, files: ['tests/frame.spec.ts'] });
  assert.ok(pull.includes('specs'), 'the pull request starts the repeated specs stage');
  assert.equal(started({ event: 'merge_group', files: ['tests/frame.spec.ts'] }).includes('specs'), false);
  assert.equal(started({ event: 'push', files: ['tests/frame.spec.ts'] }).includes('specs'), false);
  // #2432: a pull request that changes only a test helper does not start it: the merge queue runs the specs that import
  // the helper, and the stage has no spec of the pull request's own to repeat.
  assert.equal(started({ event: 'pull_request', draft: false, files: ['tests/offline-browser.ts'] }).includes('specs'), false);
  assert.equal(started({ event: 'pull_request', draft: false, files: heavyFiles }).includes('specs'), false);
});

// #3536: a pull request that changes an app area runs that area's browser specs once, from the list the real step gives;
// the merge queue and main never plan it, and a pull request that already runs the whole browser suite does not either.
test('a pull request that changes an app area starts the area specs stage with its specs, and the queue and main never do', () => {
  const page = ['app/c/[slug]/numbers/page.tsx'];
  const specs = ['tests/numbers-board.spec.ts', 'tests/numbers.spec.ts', 'tests/plan-board.spec.ts'];
  const pull = classify('pull_request', page, '', '', {}, specs);
  assert.equal(pull['area-specs-run'], 'true');
  assert.equal(pull['area-specs'], 'tests/numbers-board.spec.ts tests/numbers.spec.ts');
  assert.equal(pull['area-specs-left'], '');
  assert.ok(started({ event: 'pull_request', draft: false, files: page, answers: pull }).includes('area-specs'));
  for (const event of ['merge_group', 'push']) {
    const answers = classify(event, page, '', '', {}, specs);
    assert.equal(answers['area-specs-run'], undefined, event);
    assert.equal(started({ event, files: page, answers }).includes('area-specs'), false, event);
  }
  // An area with no spec, and an edit alone, ask for nothing.
  assert.equal(classify('pull_request', ['app/c/[slug]/routines/page.tsx'], '', '', {}, specs)['area-specs-run'], 'false');
  assert.equal(classify('pull_request', page, 'edited', '', {}, specs)['area-specs-run'], undefined);
});

// ADR 0055, as amended: a pull request that changes sign-in, sessions or Roles starts every job of the whole suite `check`
// judges, by the real step's answer; its area specs are inside the shards, and a spec it changes is still repeated.
test('a pull request that changes sign-in starts the whole suite, and the queue keeps its fast gate', () => {
  const files = ['lib/session-token.mjs', 'app/c/[slug]/numbers/page.tsx'];
  const answers = classify('pull_request', files, '', '', {}, ['tests/numbers.spec.ts']);
  assert.equal(answers['install-areas'], full['install-areas']);
  assert.equal(answers['area-specs-run'], undefined);
  const wholeJobs = ['changes', 'chat-open', 'check', 'cloud-verify', 'database', 'fast', 'image', 'install', 'integration', 'node', 'plugin-before', 'sandbox-image', 'supabase-images'];
  assert.deepEqual(started({ event: 'pull_request', draft: false, files, answers }), wholeJobs);
  const repeated = classify('pull_request', [...files, 'tests/numbers.spec.ts'], '', '', {}, ['tests/numbers.spec.ts']);
  assert.equal(repeated['specs-shards'], '[1]');
  assert.deepEqual(started({ event: 'pull_request', draft: false, files, answers: repeated }), [...wholeJobs, 'specs'].sort());
  assert.deepEqual(started({ event: 'merge_group', files }), [...gateJobs, 'plugin-before'].sort());
});

// #5096: a change list the step cannot read still runs the journeys, or `check` would pass with neither them nor a word of it.
test('a pull request whose change cannot be read runs the first run and fresh install journeys', () => {
  const specs = ['tests/first-owner.spec.ts', 'tests/first-run.spec.ts', 'tests/fresh-install-journey.spec.ts'];
  const answers = classify('pull_request', ['app/x.tsx'], '', '', {}, [...specs, 'tests/numbers.spec.ts'], { unreadable: true });
  assert.equal(answers['area-specs'], specs.join(' '));
  assert.ok(started({ event: 'pull_request', draft: false, files: ['app/x.tsx'], answers }).includes('area-specs'));
});

// #3557: the area specs leave out exactly the specs the `specs` stage repeats, from that stage's own list (the merge commit
// against its first parent), never from the three-dot diff: a spec edit main already has is repeated by neither otherwise.
test('a changed area\'s spec main already has is run by the area specs stage, and one the specs stage repeats is not', () => {
  const page = ['app/c/[slug]/numbers/page.tsx'];
  const specs = ['tests/numbers-board.spec.ts', 'tests/numbers.spec.ts'];
  const repeated = classify('pull_request', [...page, 'tests/numbers.spec.ts'], '', '', {}, specs);
  assert.equal(repeated.specs, 'true');
  assert.equal(repeated['area-specs'], 'tests/numbers-board.spec.ts');
  const onMain = classify('pull_request', [...page, 'tests/numbers.spec.ts'], '', '', {}, specs, { mainFiles: ['tests/numbers.spec.ts'] });
  assert.equal(onMain['area-specs'], 'tests/numbers-board.spec.ts tests/numbers.spec.ts');
});

// #3563: the plan leaves out the `specs` stage's list only when that stage repeats exactly it. Its answer comes from the
// three-dot diff and the list from the merge commit, so a spec only the merge shows (a helper main renamed into a spec the
// branch also edited) is repeated by neither when `specs=false`, and past the repeat's budget `ci.sh specs` repeats none.
test('a spec the specs stage will not repeat stays in the area specs stage', () => {
  const page = ['app/c/[slug]/numbers/page.tsx'];
  const helper = [['tests/numbers-helper.ts', 'tests/numbers-extra.spec.ts']];
  const unrepeated = classify('pull_request', page, '', '', {}, ['tests/numbers.spec.ts'], { mainRenames: helper });
  assert.equal(unrepeated.specs, 'false');
  assert.equal(unrepeated['area-specs'], 'tests/numbers-extra.spec.ts tests/numbers.spec.ts');
  // The budget's count by the three-dot diff, one more by the merge: no shards are asked for, and the stage repeats none.
  const atBudget = Array.from({ length: specFileBudget }, (_, n) => `tests/numbers-${n}.spec.ts`);
  const over = classify('pull_request', [...page, ...atBudget], '', '', {}, atBudget, { mainRenames: helper });
  assert.equal(over.specs, 'true');
  assert.equal(over.integration, 'false');
  const kept = [over['area-specs'], over['area-specs-left']].join(' ').split(' ').filter(Boolean).sort();
  assert.deepEqual(kept, [...atBudget, 'tests/numbers-extra.spec.ts'].sort());
});

// #2800 (decision 0175): a push to main runs the queue's fast gate, so the CI workflow on main is red only when the gate
// is; the whole suite runs in `Full suite after merge`.
test('a push to main runs the fast gate for a code change, and none of the heavy ones for documents only', () => {
  assert.deepEqual(started({ event: 'push', files: ['scripts/ci-fast.mjs'] }), gateJobs);
  assert.deepEqual(started({ event: 'push', files: documentFiles }), ['changes', 'check', 'fast', 'node']);
});

// #1219, #1071: main takes pull requests through the merge queue, so the workflow runs for a group of it, by a push's
// rule: every suite unless every file of the group's change is a document. The first job's real step is run here, over
// a throwaway repository whose main is the group's base, with the event GitHub sends for a group.
function classify(event, files, action = '', baseFrom = '', extra = {}, baseFiles = [], { mainFiles = [], mainRenames = [], unreadable = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-group-'));
  try {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=ci', '-c', 'user.email=ci@example.invalid', ...args], { cwd: dir, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    mkdirSync(join(dir, 'scripts'));
    copyFileSync(resolve('scripts/ci-areas.mjs'), join(dir, 'scripts/ci-areas.mjs'));
    // #2430: the step asks the browser shards whether the light check would run the whole suite. It reads the suite's
    // names and measured times, and no spec is in this throwaway repository: a change no spec can place runs every spec.
    copyFileSync(resolve('scripts/browser-shards.mjs'), join(dir, 'scripts/browser-shards.mjs'));
    mkdirSync(join(dir, 'tests'));
    copyFileSync(resolve('tests/browser-shard-times.json'), join(dir, 'tests/browser-shard-times.json'));
    // #3536/#3941: the shared shell's specs include the smoke set tests/smoke.json names.
    copyFileSync(resolve('scripts/smoke.mjs'), join(dir, 'scripts/smoke.mjs'));
    copyFileSync(resolve('tests/smoke.json'), join(dir, 'tests/smoke.json'));
    // #3536: a pull request's step maps the app areas it changes to their browser specs, the files of the base it names.
    copyFileSync(resolve('scripts/area-specs.mjs'), join(dir, 'scripts/area-specs.mjs'));
    // #3557: it leaves out the specs the `specs` stage repeats, from that stage's own list.
    copyFileSync(resolve('scripts/pr-specs.sh'), join(dir, 'scripts/pr-specs.sh'));
    for (const file of baseFiles) {
      mkdirSync(join(dir, dirname(file)), { recursive: true });
      writeFileSync(join(dir, file), 'base\n');
    }
    // #3563: a helper main renames into a spec after the branch was cut, which the branch also edits: the merge carries
    // the edit into the spec, which only the merge commit's list shows as a spec.
    const lines = Array.from({ length: 20 }, (_, n) => `line ${n}`).join('\n');
    for (const [from] of mainRenames) {
      mkdirSync(join(dir, dirname(from)), { recursive: true });
      writeFileSync(join(dir, from), `${lines}\n`);
    }
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    let base = git('rev-parse', 'HEAD');
    const write = paths => {
      for (const file of paths) {
        mkdirSync(join(dir, dirname(file)), { recursive: true });
        writeFileSync(join(dir, file), 'changed\n');
      }
      git('add', '.');
    };
    // #3557: `mainFiles` are changes main made after the branch was cut. The pull request's checkout is then GitHub's merge
    // commit, "Merge <head> into <base>", whose first parent is main's tip, the event's base.
    const merged = mainFiles.length > 0 || mainRenames.length > 0;
    if (merged) git('checkout', '-q', '-b', 'pr');
    for (const [from] of mainRenames) writeFileSync(join(dir, from), `${lines}\nedited\n`);
    write(files);
    git('commit', '-q', '-m', 'group');
    const head = git('rev-parse', 'HEAD');
    if (merged) {
      git('checkout', '-q', 'main');
      write(mainFiles);
      for (const [from, to] of mainRenames) git('mv', from, to);
      git('commit', '-q', '-m', 'main');
      base = git('rev-parse', 'HEAD');
      git('merge', '-q', '--no-ff', 'pr', '-m', `Merge ${head} into ${base}`);
    }
    const step = ci.jobs.changes.steps.find(s => s.id === 'classify');
    const output = join(dir, 'output');
    const env = { PATH: process.env.PATH, GITHUB_OUTPUT: output, RUNNER_TEMP: dir, EVENT_NAME: event, EVENT_ACTION: action, BASE_FROM: baseFrom, E2E: '', INSTALL: '', FULL: '', ...extra };
    // The step's environment as GitHub fills it for this event: a group gives its base and head, and a pull request its
    // own, so both diff the change between the two commits.
    const context = event === 'pull_request'
      ? { github: { event: { pull_request: { base: { sha: base }, head: { sha: head } } }, sha: head } }
      : event === 'workflow_dispatch'
        // A manual run has no base: the step reads no change list, only its inputs.
        ? { github: { event: {}, sha: head } }
        : { github: { event: { merge_group: { base_sha: base, head_sha: head } }, sha: head } };
    for (const name of ['BASE_SHA', 'HEAD_SHA']) env[name] = evaluate(step.env[name], context) ?? '';
    // A base commit the checkout lacks: the step can read no change list.
    if (unreadable) env.BASE_SHA = 'f'.repeat(40);
    execFileSync('bash', ['-e', '-o', 'pipefail', '-c', step.run], { cwd: dir, env, encoding: 'utf8' });
    const answers = Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').map(line => line.split('=')));
    // The commit whose plugin the app is run with (#4491), a throwaway commit's hash but on a pull request.
    if (answers['plugin-base'] !== undefined && event !== 'push') assert.equal(answers['plugin-base'], event === 'pull_request' ? 'HEAD^1' : env.BASE_SHA, 'the build before the change');
    delete answers['plugin-base'];
    return answers;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// #2494: a pull request's head never asks for a browser shard or an install area, even when no file can be placed.
test('a pull request whose change nothing can place still runs the light stage only', () => {
  const outputs = classify('pull_request', ['supabase/seed.sql']);
  assert.deepEqual([outputs.integration, outputs.install, outputs['install-areas']], ['false', 'false', '[]']);
});

// #4300 changed the words the cloud walk waited for on Numbers and merged with the walk skipped, so `main` failed it. A
// change to a page the walk opens, to what it is drawn from or to the walk itself runs it before the merge, and `check`
// asks for it by the same answer.
test('a pull request that can break the cloud walk runs it, and check is red without it', () => {
  const env = ci.jobs.check.steps.at(-1).env;
  const asked = (event, files) => {
    const outputs = classify(event, files);
    const jobs = started({ event, answers: outputs });
    const context = { github: { event_name: event }, needs: { changes: { result: 'success', outputs } } };
    assert.equal(evaluate(env.CLOUD_VERIFY_RUN, context), jobs.includes('cloud-verify'), `${event}: ${files}`);
    return jobs.includes('cloud-verify');
  };
  for (const file of ['app/c/[slug]/numbers/page.tsx', 'app/first-run/page.tsx', 'app/numbers.css', 'components/agent-face.tsx', 'lib/messages/areas/numbers.en.json',
    'lib/numbers.mjs', 'addons/plan-board/public/page/board.js', 'scripts/cloud-verify.mjs', 'scripts/cloud-hermes.mjs']) assert.equal(asked('pull_request', [file]), true, file);
  for (const file of ['docs/testing.md', 'addons/plan-board/DESIGN.md', 'tests/numbers.test.mjs', 'scripts/register.mjs', 'supabase/schema.sql']) assert.equal(asked('pull_request', [file]), false, file);
  // The queue stays the fast gate (#2800).
  assert.equal(asked('merge_group', ['app/c/[slug]/numbers/page.tsx']), false);
});

// #4491: a change to the Engine's driver, to what it is made of or to the plugin runs the app with the plugin of the main
// build before it, on a pull request, in the queue and on main, and `check` asks for it by the same answer.
test('a change that can break the app with the plugin before it runs that check on every event, and check is red without it', () => {
  const env = ci.jobs.check.steps.at(-1).env;
  const asked = (event, files) => {
    const outputs = classify(event, files);
    const jobs = started({ event, answers: outputs });
    assert.equal(evaluate(env.PLUGIN_BEFORE_RUN, { github: { event_name: event }, needs: { changes: { result: 'success', outputs } } }), outputs['plugin-before'], `${event}: ${files}`);
    assert.equal(outputs['plugin-before'] === 'true', jobs.includes('plugin-before'), `${event}: ${files}`);
    return jobs.includes('plugin-before');
  };
  for (const event of ['pull_request', 'merge_group', 'push']) {
    for (const file of ['lib/engine/sessions.mjs', 'lib/engine/gtmworks-plugin/lines.py', 'lib/agent-toolsets.mjs', 'scripts/plugin-walk.mjs', 'scripts/engine-template.yml']) assert.equal(asked(event, [file]), true, `${event}: ${file}`);
    for (const file of ['app/page.tsx', 'lib/messages/areas/numbers.en.json', 'docs/testing.md', 'scripts/register.mjs']) {
      // A push whose last green one is not known here runs it, as an unknown history runs everything.
      assert.equal(asked(event, [file]), event === 'push', `${event}: ${file}`);
    }
  }
});

test('the workflow runs for a group of the merge queue', () => {
  assert.ok('merge_group' in ci.on, 'ci.yml is started by merge_group');
});

test('a group of the merge queue runs the fast gate for a code change, as a push to main does, and nothing heavy for documents only', () => {
  const gate = { components: 'true', database: 'true', integration: 'false', specs: 'false', install: 'false', smoke: 'true', boot: 'true' };
  const suites = answers => Object.fromEntries(Object.entries(answers).filter(([key]) => key !== 'install-areas' && key !== 'edit-only' && key !== 'cloud-walk' && key !== 'plugin-before'));
  const group = classify('merge_group', ['app/page.tsx']);
  assert.deepEqual(suites(group), gate, 'a screen alone runs the fast gate in the queue');
  assert.equal(group['edit-only'], 'false', 'a group is no edit alone');
  assert.deepEqual(JSON.parse(group['install-areas']), [], 'and no install area');
  assert.deepEqual(classify('merge_group', ['docs/testing.md']), { components: 'false', database: 'false', integration: 'false', specs: 'false', install: 'false', smoke: 'false', boot: 'false', 'cloud-walk': 'false', 'plugin-before': 'false', 'edit-only': 'false', 'install-areas': '[]' });
  assert.deepEqual(started({ event: 'merge_group', files: ['app/page.tsx'] }), gateJobs);
});

// #403: the app image is built once per run, with its layer cache, and the browser suite loads that build: no shard
// builds an image of its own. The install job's `docker build` steps make test release images from the app image, so
// the app image is the one `docker/build-push-action` produces.
const usesBuildPush = step => (step.uses ?? '').startsWith('docker/build-push-action@');
const buildsInPlace = step => /(^|\s)docker build(\s|$)/.test(step.run ?? '');

test('one job builds the app image for the whole suite, and the browser suite loads that build (#403)', () => {
  // The fast gate's boot proof (#2800) builds the image in its own job, read from the same layer cache, and loads it on its
  // own runner: it writes no cache and hands no archive on.
  const builders = Object.entries(ci.jobs).filter(([, job]) => job.steps.some(usesBuildPush)).map(([name]) => name);
  assert.deepEqual(builders, ['boot', 'image', 'sandbox-image']);
  const boot = ci.jobs.boot.steps.find(usesBuildPush);
  assert.deepEqual([boot.with.tags, boot.with.load, boot.with['cache-from'], boot.with['cache-to'], boot.with.outputs], ['gtmworks:ci', true, 'type=gha', undefined, undefined]);
  for (const step of ci.jobs.integration.steps) {
    assert.equal(usesBuildPush(step) || buildsInPlace(step), false, `${step.name} builds no image`);
    assert.doesNotMatch(step.uses ?? '', /^docker\/setup-buildx-action@/, `${step.name} sets no builder up`);
  }
  const build = ci.jobs.image.steps.find(usesBuildPush);
  assert.equal(build.with.tags, 'gtmworks:ci');
  // Its own layers are kept between runs, so a change that leaves the dependencies alone restores them.
  assert.equal(build.with['cache-from'], 'type=gha');
  assert.equal(build.with['cache-to'], 'type=gha,mode=max,ignore-error=true');
  assert.match(build.with.outputs, /^type=docker,dest=\$\{\{ runner\.temp \}\}\/gtmworks-image\.tar$/);
  // One archive, handed over as an artifact that is dropped after a day and stored as it is.
  const upload = ci.jobs.image.steps.find(step => (step.uses ?? '').startsWith('actions/upload-artifact@'));
  assert.deepEqual(
    [upload.with.name, upload.with.path, upload.with['retention-days'], upload.with['compression-level']],
    ['gtmworks-image', '${{ runner.temp }}/gtmworks-image.tar', 1, 0],
  );
  assert.ok(ci.jobs.integration.needs.includes('image'), 'the browser suite waits for the image build');
  // #3305: the archive is checked against the digest the image job wrote, and downloaded again when it was cut short.
  const download = ci.jobs.integration.steps.find(step => step.uses === './.github/actions/download-archive');
  assert.deepEqual(download.with, { name: 'gtmworks-image', file: 'gtmworks-image.tar', sha256: '${{ needs.image.outputs.image-sha256 }}' });
  const load = ci.jobs.integration.steps.find(step => /docker load/.test(step.run ?? ''));
  assert.match(load.run, /gtmworks-image\.tar/);
});

// #4552: the app image was built and exported, then the job failed because GitHub's cache answered `not_found` while its
// layers were saved. The cache only saves the next build's time, so no workflow lets a failed save fail a build.
test('a layer cache that cannot be saved fails no image build, in any workflow (#4552)', () => {
  const folder = resolve('.github/workflows');
  const saves = readdirSync(folder).filter(file => file.endsWith('.yml')).flatMap(file =>
    Object.entries(load(readFileSync(join(folder, file), 'utf8')).jobs).flatMap(([name, job]) =>
      (job.steps ?? []).filter(step => step.with?.['cache-to']).map(step => [`${file} ${name}: ${step.name}`, step.with['cache-to']])));
  assert.ok(saves.length > 0, 'the workflows keep their layer caches');
  for (const [step, cache] of saves) assert.ok(cache.split(',').includes('ignore-error=true'), step);
});

test('the image job runs when the full browser suite or the install proof is asked for, and each waits for it (#403, #406)', () => {
  // A pull request asks for neither, whatever it changes (#2494): no image is built for its head.
  for (const draft of [true, false]) {
    for (const files of [['tests/frame.spec.ts'], ['tests/frame.spec.ts', 'ci.sh'], ['scripts/install.sh'], ['tests/db.sh'], documentFiles]) {
      assert.equal(started({ event: 'pull_request', draft, files }).includes('image'), false, `a draft=${draft} pull request: ${files}`);
    }
  }
  // The queue and main run the fast gate and build no image job's archive (#2800); the whole suite builds it, and the
  // browser suite and the install proof wait for it.
  for (const event of ['merge_group', 'push']) assert.equal(started({ event, files: ['scripts/install.sh'] }).includes('image'), false, event);
  for (const event of ['push', 'schedule', 'workflow_dispatch']) {
    const run = started({ event, answers: full, inputs: { full: true } });
    assert.ok(run.includes('image') && run.includes('integration') && run.includes('install'), event);
  }
  assert.equal(started({ event: 'push', files: documentFiles }).includes('image'), false);
});

// #2494: a pull request runs the light stage only. Its jobs are `changes`, `fast` and `check`, the database job when the
// database changed, the repeated specs stage when a browser spec changed and the cloud walk when the change can break it:
// no shard, image, chat or install job, whatever the change breaks. The merge queue runs the fast gate (#2800).
test('a pull request runs the light stage only, whatever it changes', () => {
  assert.deepEqual(started({ event: 'pull_request', draft: false, files: ['tests/frame.spec.ts'] }), ['changes', 'check', 'fast', 'node', 'specs']);
  assert.deepEqual(started({ event: 'pull_request', draft: false, files: ['lib/engine.mjs'] }), ['changes', 'check', 'cloud-verify', 'fast', 'node', 'plugin-before']);
  assert.deepEqual(started({ event: 'pull_request', draft: false, files: ['app/api/health/route.ts'] }), ['changes', 'check', 'cloud-verify', 'fast', 'node']);
  assert.deepEqual(started({ event: 'pull_request', draft: false, files: ['supabase/migrations/20260101000000_x.sql'] }), ['changes', 'check', 'database', 'fast', 'node']);
  // The CI definition, scripts/ and the install path run the light stage on a pull request too; the queue meets them.
  for (const files of [['scripts/register.mjs'], ['ci.sh'], ['.github/workflows/ci.yml'], ['Dockerfile'], ['scripts/install.sh', 'worker/index.mjs']]) {
    assert.deepEqual(started({ event: 'pull_request', draft: false, files }), ['changes', 'check', 'fast', 'node'], files.join(', '));
  }
});

const everyJob = ['changes', 'chat-open', 'check', 'cloud-verify', 'database', 'fast', 'flaky-record', 'image', 'install', 'integration', 'node', 'plugin-before', 'sandbox-image', 'supabase-images'];

// #2800 (decision 0175): the whole suite runs in `Full suite after merge`, which calls this workflow with `full` on a push
// to main, nightly and by hand. Every job of the whole suite runs there, the budgets and the profile measurement
// included, and the gate's smoke set and boot proof do not: the shards run every spec, and shard 1 boots the image.
test('the whole suite, called with full on a push to main, nightly or by hand, runs every job the queue ran before', () => {
  assert.deepEqual(ci.on.workflow_call.inputs.full, { type: 'boolean', default: false });
  for (const event of ['push', 'schedule']) {
    assert.deepEqual(started({ event, answers: full, inputs: { full: true } }), [...everyJob, 'budgets', 'install-measure'].sort(), event);
  }
  // Called from a manual run of `Full suite after merge`, the flaky record stays with main's runs.
  assert.deepEqual(started({ event: 'workflow_dispatch', answers: full, inputs: { full: true } }), [...everyJob.filter(job => job !== 'flaky-record'), 'budgets', 'install-measure'].sort());
  // The first job's answer is the whole suite's whatever changed, documents only included.
  for (const event of ['push', 'schedule', 'workflow_dispatch']) {
    assert.deepEqual(classify(event, documentFiles, '', '', { FULL: 'true' }), full, event);
  }
});

test('a group of the merge queue runs the fast gate for any code change, and nothing heavy for documents only', () => {
  for (const files of [['lib/engine.mjs'], ['app/page.tsx'], ['scripts/install.sh'], ['tests/frame.spec.ts'], ['supabase/migrations/20260101000000_x.sql'], ['.github/workflows/ci.yml']]) {
    // The Engine's driver changed: the app is run with the plugin of the build before it too (#4491).
    const jobs = pluginBefore(files) ? [...gateJobs, 'plugin-before'].sort() : gateJobs;
    assert.deepEqual(started({ event: 'merge_group', files }), jobs, files.join(', '));
    assert.deepEqual(started({ event: 'push', files }), jobs, files.join(', '));
  }
  assert.deepEqual(started({ event: 'merge_group', files: documentFiles }), ['changes', 'check', 'fast', 'node']);
});

test('the install proof is one job of one entry per area, each on its own, started by the whole suite and not by the queue or a pull request', () => {
  const run = started({ event: 'push', answers: full, inputs: { full: true } });
  for (const job of installJobs) assert.ok(run.includes(job), job);
  for (const job of installJobs) assert.equal(started({ event: 'pull_request', draft: false, files: ['scripts/install.sh'] }).includes(job), false, job);
  for (const job of installJobs) assert.equal(started({ event: 'merge_group', files: ['scripts/install.sh'] }).includes(job), false, job);
  // One matrix job: each entry's name is the area that failed, and one area's fault leaves the rest running. The areas
  // come from the changes job (#2368), and a missing answer falls back to every area.
  assert.equal(ci.jobs.install.strategy['fail-fast'], false);
  assert.match(ci.jobs.install.strategy.matrix.area, /^\$\{\{ fromJSON\(needs\.changes\.outputs\.install-areas \|\| '.+'\) \}\}$/);
  assert.equal(ci.jobs.install.name, 'install-${{ matrix.area }}');
});

// #2494, #2800: the install's matrix is every area for the whole suite (`full`), and none on a pull request, the Turn's own
// two (#2368) included, or in the queue's fast gate. The real first job is run over a throwaway repository, so this reads
// the answers the workflow hands the matrix, not a copy of them.
test('a pull request and the queue ask the install proof for no area, whatever they change, and the whole suite asks for every area', () => {
  for (const path of ['lib/engine/turns/send.mjs', 'lib/conversation-start.mjs', 'lib/open-turns.mjs', 'scripts/install.sh', 'lib/messages/areas/common.en.json']) {
    const one = classify('pull_request', [path]);
    assert.equal(one.install, 'false', path);
    assert.deepEqual(JSON.parse(one['install-areas']), [], path);
    const queue = classify('merge_group', [path]);
    assert.equal(queue.install, 'false', path);
    assert.deepEqual(JSON.parse(queue['install-areas']), [], path);
    const whole = classify('push', [path], '', '', { FULL: 'true' });
    assert.equal(whole.install, 'true', path);
    assert.equal(JSON.parse(whole['install-areas']).length, 22, path);
  }
});

// #2494: a session that wants the whole suite's verdict before it queues dispatches the workflow with `full=true`.
test('a manual run with full=true asks for every suite, the whole suite\'s, and one without it asks for what its inputs name', () => {
  assert.deepEqual(ci.on.workflow_dispatch.inputs.full, { description: ci.on.workflow_dispatch.inputs.full.description, type: 'boolean', default: false });
  const full = classify('workflow_dispatch', ['lib/engine.mjs'], '', '', { FULL: 'true' });
  assert.deepEqual(
    Object.fromEntries(Object.entries(full).filter(([key]) => key !== 'install-areas')),
    { components: 'true', database: 'true', integration: 'true', specs: 'false', install: 'true', smoke: 'false', boot: 'false', 'cloud-walk': 'false', 'plugin-before': 'true', 'edit-only': 'false' },
  );
  assert.equal(JSON.parse(full['install-areas']).length, 22);
  const none = classify('workflow_dispatch', ['lib/engine.mjs'], '', '', { FULL: 'false' });
  assert.deepEqual([none.integration, none.install, none['install-areas']], ['false', 'false', '[]']);
  // The manual run's jobs, from those answers, are the whole suite's, and the specs stage is a pull request's own. The flaky
  // record is the queue's and main's alone, and the budgets and the profile measurement the whole suite's and a manual run's.
  assert.deepEqual(
    started({ event: 'workflow_dispatch', files: [], answers: full, inputs: { full: true } }),
    [...everyJob.filter(job => job !== 'flaky-record'), 'budgets', 'install-measure'].sort(),
  );
});

// #3681: the install lane on a runner's own disk (`install-lane`) starts only on a manual run that asks for it, for the
// floor's complete sampled run (`install_room`) or one area (`install_area`); a whole suite by hand never starts it.
test('the install lane by hand starts only on a manual run that asks for the room or an area', () => {
  assert.equal(started({ event: 'workflow_dispatch', answers: full, inputs: { full: true } }).includes('install-lane'), false, 'the whole suite by hand');
  assert.equal(started({ event: 'workflow_dispatch', files: ['scripts/ci-fast.mjs'], inputs: { install_area: '' } }).includes('install-lane'), false, 'a manual run that names no area');
  assert.ok(started({ event: 'workflow_dispatch', files: [], inputs: { install_room: true } }).includes('install-lane'), 'the room');
  assert.ok(started({ event: 'workflow_dispatch', files: [], inputs: { install_area: 'pair-handoff' } }).includes('install-lane'), 'one area');
  for (const event of ['push', 'schedule', 'merge_group']) {
    assert.equal(started({ event, answers: full, inputs: { full: true, install_room: true } }).includes('install-lane'), false, event);
  }
});

// #408: the profile-size measurement is no check a pull request needs. It runs on a push to main and on a manual run
// only, like the navigation budgets, and a documents-only push starts none of it.
test('the profile-size measurement starts in the whole suite after the merge and on a manual run, never on a pull request or in the queue', () => {
  for (const draft of [true, false]) {
    assert.equal(started({ event: 'pull_request', draft, files: heavyFiles }).includes('install-measure'), false, `a draft=${draft} pull request`);
  }
  assert.equal(started({ event: 'merge_group', files: ['scripts/ci-fast.mjs'] }).includes('install-measure'), false, 'the queue');
  assert.equal(started({ event: 'push', files: ['scripts/ci-fast.mjs'] }).includes('install-measure'), false, 'the fast gate on main');
  for (const event of ['push', 'schedule']) {
    const whole = started({ event, answers: full, inputs: { full: true } });
    assert.ok(whole.includes('install-measure'), `the whole suite on ${event}`);
    assert.ok(whole.includes('image'), 'the whole suite builds the image the measurement loads');
  }
  const manual = started({ event: 'workflow_dispatch', files: ['scripts/ci-fast.mjs'] });
  assert.ok(manual.includes('install-measure'), 'a manual run');
  assert.ok(manual.includes('image'), 'the manual run builds the image the measurement loads');
  assert.equal(started({ event: 'push', files: documentFiles }).includes('install-measure'), false, 'a documents-only push');
});

// The fast job already linted and type-checked, so the image build does neither; a release or local build keeps both.
// Next 16's `next build` no longer lints, so `npm run build` lints first unless the build skips its checks (#2886).
test('the image build skips the lint and type check the fast job ran, and only it (#403)', () => {
  const build = ci.jobs.image.steps.find(usesBuildPush);
  assert.equal(build.with['build-args'], 'NEXT_SKIP_CHECKS=true');
  for (const value of [undefined, 'false', '']) {
    assert.deepEqual([configFor(value).eslint, configFor(value).typescript], [undefined, undefined], String(value));
  }
  assert.equal(configFor('true').eslint, undefined);
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).scripts.build, 'bash scripts/build.sh');
  assert.ok(readFileSync('scripts/build.sh', 'utf8').includes('if [[ ${NEXT_SKIP_CHECKS:-} != true ]]; then npx --no-install eslint app components device lib proxy.ts; fi\nnpx --no-install next build\n'));
  assert.deepEqual(configFor('true').typescript, { ignoreBuildErrors: true });
  // The build stage declares the argument before it builds, so the value reaches `next build`, and its default keeps
  // the checks wherever the argument is not passed.
  const dockerfile = readFileSync('Dockerfile', 'utf8');
  const stage = dockerfile.indexOf('FROM dependencies AS build');
  const argument = dockerfile.indexOf('ARG NEXT_SKIP_CHECKS=false');
  // The build step may mount the build CA first (#562).
  const buildRun = dockerfile.search(/^RUN .*\bnpm run build$/m);
  assert.ok(stage >= 0 && stage < argument && argument < buildRun, 'the build stage declares NEXT_SKIP_CHECKS, defaulting to the checks');
});
