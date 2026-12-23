// The required `check` job's verdict (.github/workflows/ci.yml), like Hermes `all-checks-pass` (#76). Classification
// and the fast job must succeed, and the fast job's steps (scripts/ci-fast.mjs, #258) are listed one by one: each must
// succeed, except the component tests, which pass skipped only when the first job did not ask for them, and the node
// tests, which run in shards on runners of their own (the `node` job, #4182) and are skipped here: that job's one result,
// red when any shard is, must be a success on every run but an edit's. Each long suite
// (scripts/ci-areas.mjs) passes only when it was skipped because the first job did not ask for it; one it asked for, or
// whose need is unknown, must succeed. A pull request whose title or body alone is edited (#2407) runs no suite: `check`
// reads the text again, and the fast job passes skipped there alone. The app image is one of them (#403): it runs when
// the full browser suite or the install proof is asked for, and the work sandbox's (#4182) when the install proof is, and a failed or cancelled build is red, so nothing merges on
// a suite that never got its image. The install proof is one stage (#406): its job runs one matrix entry per area, so that one result is red when any area
// failed or was cancelled — GitHub's own result for the matrix, with fail-fast off — and it is skipped only when the
// install proof was not asked for. The chat's open time is one stage (#421): its job runs with a machine to itself
// whenever the full browser suite is asked for, and it is skipped only when it is not. The cloud walk is one
// stage the same way (#1221, vault decision 0100): the walk a cloud session runs before a push (`npm run cloud:verify`) runs in
// its own job whenever the full browser suite is asked for, and on a pull request that can break it (`cloudWalk`,
// scripts/ci-areas.mjs), and asked for and not green is red. Beside that walk a pull request runs the
// light stage only (#2494): it asks for no browser shard, image, chat's open time or install area, so each
// passes skipped there, and the merge queue, main and a manual run with `full=true` ask for them all.
// The repeated specs stage is one stage too (#2342, #2432): it runs only on a pull request that adds or changes a
// browser spec, and it is skipped on main, in the merge queue and on a manual run, where the whole suite already runs. A
// pull request that changes more browser spec files than the repeat's budget (#2317) is asked for the browser suite once
// instead, in its shards, with the image, the chat's open time and the cloud walk, and for no repeat: those stages are then
// required like the queue's.
// The area specs stage is one stage too (#3536): a pull request runs, once, the browser specs of the app areas it changes
// (scripts/area-specs.mjs); it is red when `changes` listed specs and it is not green, and passes skipped when the list is
// empty, as it always is in the merge queue, on main and on a manual run.
// The app with the plugin of the main build before the change is one too (#4491): asked for on a pull request, in the
// merge queue, on main and in the whole suite when the change can break it (`pluginBefore`, scripts/ci-areas.mjs).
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
// A run a newer one superseded (#2867): a newer push or edit cancels a pull request's run in progress (ci.yml's
// concurrency group), and `check` still runs (`always()`). The first step of `check` asks, only on a cancelled pull
// request run, whether a newer run of this pull request superseded it (`superseded`); when one did, the steps that
// judge are skipped and the verdict passes naming it, so a superseded run never reports a failure: the newer run judges
// the pull request. A run cancelled with no newer run (a cancel by hand, a job past its ceiling) is still red.
// A manual whole-suite run on a branch other than main (#3626): a newer one on the same branch cancels it in progress
// (ci.yml's and full-suite.yml's concurrency), on any head, and it is superseded the same way: by any newer whole-suite run
// by hand on the branch, read from CI's manual runs and from `Full suite after merge`'s. CI's whole-suite runs are told
// from its other manual runs, which are never cancelled (#3634's review), by the name ci.yml's `run-name` gives them.
import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * Which newer run superseded this one, as a line naming it, or '' when none did. A newer run of this pull request on
 * another head means a push moved the head. A run is this pull request's when GitHub lists the pull request on it
 * (`prs`, #2881): another pull request opened from the same branch has runs of its own, and its newer run supersedes
 * nothing here. GitHub lists no pull request on a fork's run, which is then told by its head repository and branch alone,
 * as before. On the same head only an edit's run is
 * superseded: edits have a concurrency group of their own, so a newer edit never cancels a push run, and a push run
 * cancelled by hand or past its ceiling stays red after one.
 */
export const WHOLE_SUITE_BY_HAND = 'CI, whole suite by hand';

/** Whether a manual run read from `workflow`'s runs is a whole-suite one: each of `Full suite after merge`'s is (#3626). */
export const wholeSuite = (workflow, run) => workflow === 'full-suite.yml' || run.display_title === WHOLE_SUITE_BY_HAND;

export function superseded({ runId, headSha, headRepo, prNumber, edit = false, manual = false, runs }) {
  const ours = run => manual || !prNumber || !run.prs?.length || run.prs.map(Number).includes(Number(prNumber));
  const newer = runs.filter(run => Number(run.id) > Number(runId) && (!headRepo || !run.head_repo || run.head_repo === headRepo) && ours(run))
    // A manual run (#3626) has a group per branch, not per head: any newer manual run of it cancelled this one.
    .filter(run => run.head_sha !== headSha || edit || manual)
    .sort((a, b) => b.id - a.id)[0];
  if (!newer) return '';
  return `run ${newer.id} on ${newer.head_sha === headSha ? 'the same head' : `head ${String(newer.head_sha).slice(0, 7)}`}`;
}

function supersededStep() {
  const { REPO, RUN_ID, HEAD_SHA, HEAD_REF, HEAD_REPO, PR_NUMBER, EDIT_RUN, EDIT_SUPERSEDED_BY, MANUAL_RUN, GITHUB_OUTPUT } = process.env;
  const manual = MANUAL_RUN === 'true';
  // An edit whose commit the pull request moved past (#3540): its edit-code-result job read the newer head and ended
  // green, so this run judges nothing; the newer head's run does.
  if (EDIT_SUPERSEDED_BY) {
    const by = `head ${EDIT_SUPERSEDED_BY.slice(0, 7)}`;
    console.log(`This edit's commit was superseded by ${by}.`);
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `by=${by}\n`);
    return;
  }
  // A pull request's run reads CI's pull request runs on its branch. A manual whole-suite run (#3626) reads CI's manual
  // runs and `Full suite after merge`'s by hand, which share its group: each calls CI with `full`.
  const workflows = manual ? ['ci.yml', 'full-suite.yml'] : ['ci.yml'];
  const event = manual ? 'workflow_dispatch' : 'pull_request';
  const runs = new Map();
  for (const workflow of workflows) {
    const read = spawnSync('gh', ['api', `repos/${REPO}/actions/workflows/${workflow}/runs?event=${event}&branch=${encodeURIComponent(HEAD_REF ?? '')}&per_page=100`, '--jq', '.workflow_runs[] | {id, head_sha, head_repo: .head_repository.full_name, prs: [.pull_requests[]?.number], display_title}'], { encoding: 'utf8', timeout: 120_000 });
    // A read that fails proves no newer run, so the verdict stays as strict as before.
    if (read.status !== 0) console.error(`Reading the branch's runs of ${workflow} failed: ${(read.stderr || read.error?.message || '').trim()}`);
    else for (const line of read.stdout.split('\n').filter(Boolean)) {
      const run = JSON.parse(line);
      // A manual whole-suite run is superseded only by a newer whole-suite run (#3626).
      if (!manual || wholeSuite(workflow, run)) runs.set(String(run.id), run);
    }
  }
  const by = superseded({ runId: RUN_ID, headSha: HEAD_SHA, headRepo: HEAD_REPO, prNumber: PR_NUMBER, edit: EDIT_RUN === 'true', manual, runs: [...runs.values()] });
  console.log(by ? `This run was superseded by ${by}.` : `No newer ${manual ? 'whole-suite run by hand on this branch' : 'run for this pull request'}: the cancel is judged.`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `by=${by}\n`);
}

function verdict() {
  const env = process.env;
  // The navigation budgets are not a stage: they run on main only and never judge a pull request (#257, #805).
  const stages = ['IMAGE', 'SANDBOX_IMAGE', 'DATABASE', 'SMOKE', 'BOOT', 'PLUGIN_BEFORE', 'INTEGRATION', 'SPECS', 'AREA_SPECS', 'FLAKY_REPEAT', 'CHAT_OPEN', 'CLOUD_VERIFY', 'INSTALL'];
  const keys = ['CHANGES_RESULT', 'FAST_RESULT', 'NODE_RESULT', 'EDIT_ONLY', 'COMPONENTS_RUN', ...stages.flatMap(stage => [`${stage}_RUN`, `${stage}_RESULT`])];
  console.log(keys.map(key => `${key}=${env[key] ?? ''}`).join(' '));
  const fast = new Map((env.FAST_STEPS ?? '').split(' ').filter(Boolean).map(pair => pair.split('=')));
  if (fast.size === 0) console.log('fast: no step results');
  for (const [step, result] of fast) console.log(`fast ${step}: ${result}`);
  const expected = step => (step === 'node' || (step === 'components' && env.COMPONENTS_RUN === 'false') ? 'skipped' : 'success');
  const fastPasses = env.FAST_RESULT === 'success'
    ? env.NODE_RESULT === 'success' && fast.has('components') && [...fast].every(([step, result]) => result === expected(step))
    // A title or body edited alone (#2407) starts `check` and no suite, so the fast job and the node tests pass skipped there and nowhere else.
    : env.EDIT_ONLY === 'true' && env.FAST_RESULT === 'skipped' && env.NODE_RESULT === 'skipped';
  const passes = env.CHANGES_RESULT === 'success' && fastPasses
    && stages.every(stage => env[`${stage}_RESULT`] === (env[`${stage}_RUN`] === 'false' ? 'skipped' : 'success'));
  if (!passes && env.SUPERSEDED_BY) {
    console.log(`This run was cancelled and superseded by ${env.SUPERSEDED_BY}, which judges the pull request.`);
    process.exit(0);
  }
  process.exit(passes ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'superseded') supersededStep();
  else verdict();
}
