// The required `check` job's verdict (.github/workflows/ci.yml), like Hermes `all-checks-pass` (#76). Classification
// and the fast job must succeed, and the fast job's steps (scripts/ci-fast.mjs, #258) are listed one by one: each must
// succeed, except the component tests, which pass skipped only when the first job did not ask for them. Each long suite
// (scripts/ci-areas.mjs) passes only when it was skipped because the first job did not ask for it; one it asked for, or
// whose need is unknown, must succeed. A pull request whose title or body alone is edited (#2407) runs no suite: `check`
// reads the text again, and the fast job passes skipped there alone. The app image is one of them (#403): it runs when
// the full browser suite or the install proof is asked for, and a failed or cancelled build is red, so nothing merges on
// a suite that never got its image. The install proof is one stage (#406): its job runs one matrix entry per area, so that one result is red when any area
// failed or was cancelled — GitHub's own result for the matrix, with fail-fast off — and it is skipped only when the
// install proof was not asked for. The chat's open time is one stage (#421): its job runs with a machine to itself
// whenever the full browser suite is asked for, and it is skipped only when it is not. The cloud walk is one
// stage the same way (#1221, vault decision 0100): the walk a cloud session runs before a push (`npm run cloud:verify`) runs in
// its own job whenever the full browser suite is asked for, and asked for and not green is red. A pull request runs the
// light stage only (#2494): it asks for no browser shard, image, chat's open time, cloud walk or install area, so each
// passes skipped there, and the merge queue, main and a manual run with `full=true` ask for them all.
// The repeated specs stage is one stage too (#2342, #2432): it runs only on a pull request that adds or changes a
// browser spec, and it is skipped on main, in the merge queue and on a manual run, where the whole suite already runs. A
// pull request that changes more browser spec files than the repeat's budget (#2317) is asked for the browser suite once
// instead, in its shards, with the image, the chat's open time and the cloud walk, and for no repeat: those stages are then
// required like the queue's.
// The flaky repeat is one too (#2545): a pull request that closes an issue labelled `flaky` repeats its tests 50 times in a
// job of its own, which `changes` asks for once it has read the closed issues; it is red when asked for and not green, and
// passes skipped when nothing asked for it (every event but a pull request answers `false`). A draft pull request runs
// what a ready one runs (#405, replacing the draft rule
// of #333), so there is no draft state to read: a suite a draft's files need must succeed like any other. A failed or
// cancelled stage is always red.
// The fast gate (#2800, decision 0175, ADR 0055): the merge queue and a push to main ask for the smoke set and the boot
// proof, and for no browser shard, image, chat's open time, cloud walk or install area, which run after the merge in
// `Full suite after merge` and block nothing; that workflow runs this one with `full` and its `check` reads every stage
// the same way.
const env = process.env;
// The navigation budgets are not a stage: they run on main only and never judge a pull request (#257, #805).
const stages = ['IMAGE', 'DATABASE', 'SMOKE', 'BOOT', 'INTEGRATION', 'SPECS', 'FLAKY_REPEAT', 'CHAT_OPEN', 'CLOUD_VERIFY', 'INSTALL'];
const keys = ['CHANGES_RESULT', 'FAST_RESULT', 'EDIT_ONLY', 'COMPONENTS_RUN', ...stages.flatMap(stage => [`${stage}_RUN`, `${stage}_RESULT`])];
console.log(keys.map(key => `${key}=${env[key] ?? ''}`).join(' '));
const fast = new Map((env.FAST_STEPS ?? '').split(' ').filter(Boolean).map(pair => pair.split('=')));
if (fast.size === 0) console.log('fast: no step results');
for (const [step, result] of fast) console.log(`fast ${step}: ${result}`);
const expected = step => (step === 'components' && env.COMPONENTS_RUN === 'false' ? 'skipped' : 'success');
const fastPasses = env.FAST_RESULT === 'success'
  ? fast.size > 0 && fast.has('components') && [...fast].every(([step, result]) => result === expected(step))
  // A title or body edited alone (#2407) starts `check` and no suite, so the fast job passes skipped there and nowhere else.
  : env.EDIT_ONLY === 'true' && env.FAST_RESULT === 'skipped';
const passes = env.CHANGES_RESULT === 'success' && fastPasses
  && stages.every(stage => env[`${stage}_RESULT`] === (env[`${stage}_RUN`] === 'false' ? 'skipped' : 'success'));
process.exit(passes ? 0 : 1);
