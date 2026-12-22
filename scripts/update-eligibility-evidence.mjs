// Replayable evidence for #3503's eligibility decision: bounded fixtures from the fixed seed 3503, one journey per
// material invariant, each naming its passing control and deliberately broken counterexamples. It runs the named tests
// through node:test and records monotonic timings, counts, errors and connection closures (none: the decision makes no
// live connection), separately per journey. Missing tests are inconclusive, never pass. It also names the real isolated
// pair-handoff GO run (#3502) that proved a presentation-only positive under active use and an unchanged rebuild control.
//   node scripts/update-eligibility-evidence.mjs [--write]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname } from 'node:path';

const root = process.cwd();
const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const journeys = [
  { name: 'designation', file: 'tests/update-eligibility.test.mjs', pattern: 'designation is trusted host-side only', control: 'the marker names this install folder and host', broken: ['no marker', 'another install folder', 'another host', 'spoofed headers on another install'] },
  { name: 'artifact-resolution', file: 'tests/update-eligibility.test.mjs', pattern: 'provenance, platform, moved reference and pin checks', control: 'successful main CI provenance and exact platform/pin digests', broken: ['failed CI provenance', 'failed required check', 'missing CI run', 'wrong platform', 'moved reference', 'mismatched pin', 'Add-on tree reuse unproven', 'Add-on commit not an ancestor'] },
  { name: 'running-components', file: 'tests/update-eligibility.test.mjs', pattern: 'the running components including the worker must match', control: 'web, worker and Plan board are running and match the recorded pair', broken: ['missing worker', 'worker on another image', 'unhealthy web', 'Plan board on another image'] },
  { name: 'artifact-delta', file: 'tests/update-eligibility.test.mjs', pattern: 'each material artifact section has a broken counterexample', control: 'only compiled CSS changes; an Add-on CSS-only change is allowed', broken: ['base/runtime', 'dependencies', 'startup', 'build outputs', 'server components/actions', 'clients', 'authorization', 'protocol', 'jobs', 'streams', 'Engine', 'worker', 'Add-on contract', 'Add-on protocol'] },
  { name: 'data-delta', file: 'tests/update-eligibility.test.mjs', pattern: 'migration, cutover and schema changes are rejected', control: 'same migrations, cutovers and schema', broken: ['migration change', 'cutover change', 'schema change', 'skipped cutover followed by cosmetics'] },
  { name: 'presentation-proof', file: 'tests/update-eligibility.test.mjs', pattern: 'presentation-only CSS delta with unchanged Add-on reuse', control: 'presentation-only CSS delta and unchanged Add-on reuse are eligible in both directions', broken: ['none in this control; the unchanged rebuild and artifact verifier controls are below'] },
  { name: 'unchanged-rebuild', file: 'tests/update-eligibility.test.mjs', pattern: 'unchanged rebuild control', control: 'an unchanged rebuild has no runtime delta', broken: ['a changed runtime source path holds'] },
  { name: 'artifact-verifier', file: 'tests/update-eligibility.test.mjs', pattern: 'the artifact verifier normalises a rebuild', control: 'same source with fresh identity/action ids/chunk hashes compares equal; CSS-only delta changes only presentation', broken: ['a runtime lib change is not presentation-only'] },
  { name: 'missing-evidence', file: 'tests/update-eligibility.test.mjs', pattern: 'a missing artifact section is missing evidence', control: 'complete manifests decide', broken: ['missing streams section', 'missing Add-on manifest'] },
  { name: 'fallback-repair', file: 'tests/update-eligibility.test.mjs', pattern: 'aged fallback and repair never bypass', control: 'safe delta still decides on its evidence', broken: ['aged 04:00 fallback with a worker change', 'repair with a worker change'] },
  { name: 'revalidation', file: 'tests/update-eligibility.test.mjs', pattern: 'revalidation rejects moved references', control: 'the live pair and tag still match the proof', broken: ['superseded proof', 'moved reference', 'stale proof id', 'changed attempt', 'changed generation', 'tampered proof', 'missing proof', 'wrong platform', 'mismatched pin', 'wrong target image', 'changed running release', 'missing worker'] },
  { name: 're-evaluation', file: 'tests/get.test.mjs', pattern: 'designated automatic main install holds an unsafe decision', control: 'the updater holds an unsafe decision with its reason, keeps it due without a pause, then updates when evidence returns eligible and revalidates under the lock', broken: ['worker-changed hold', 'a held update that would switch or pause'] },
  { name: 'fallback-and-revalidation-hold', file: 'tests/get.test.mjs', pattern: 'designated automatic main install holds even at the aged', control: 'an eligible decision updates under the lock', broken: ['aged 04:00 fallback with a worker change', 'stale proof at revalidation'] },
];
const started = process.hrtime.bigint();
const now = () => Number((process.hrtime.bigint() - started) / 100000n) / 10;
const revision = (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return null; } })();
const evidence = {
  issue: 3503, seed: 3503, replayCommand: 'node scripts/update-eligibility-evidence.mjs',
  testCommand: 'node --import ./tests/offline.mjs --test tests/update-eligibility.test.mjs tests/get.test.mjs',
  revision, monotonicClock: 'milliseconds since this evidence run began',
  files: Object.fromEntries(['lib/update-eligibility.mjs', 'scripts/update-artifacts.mjs', 'scripts/update-decision.mjs', 'scripts/get.sh', 'tests/update-eligibility.test.mjs', 'tests/get.test.mjs'].map(file => [file, sha256(file)])),
  probeCadenceMs: null, longestBlindIntervalMs: null, connectionClosures: 0,
  note: 'The decision itself opens no live connection: probe cadence, blind interval and connection closures are not applicable (null/0). The real isolated pair-handoff GO run is named below for the live presentation-only positive under active use and the unchanged rebuild control.',
  journeys: [], errors: [], overall: 'inconclusive',
};
for (const journey of journeys) {
  const at = now();
  const run = spawnSync(process.execPath, ['--import', './tests/offline.mjs', '--test', `--test-name-pattern=${journey.pattern}`, journey.file], { cwd: root, encoding: 'utf8', timeout: 180000 });
  const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
  const tests = Number(/ℹ tests (\d+)/.exec(output)?.[1] ?? 0);
  const pass = Number(/ℹ pass (\d+)/.exec(output)?.[1] ?? 0);
  const fail = Number(/ℹ fail (\d+)/.exec(output)?.[1] ?? 0);
  const verdict = run.status !== 0 || fail > 0 ? 'fail' : tests === 0 || pass === 0 ? 'inconclusive' : 'pass';
  const entry = { ...journey, verdict, tests, pass, fail, monotonicStartMs: at, monotonicEndMs: now(), elapsedMs: Math.round((now() - at) * 10) / 10, connectionClosures: 0, errors: verdict === 'pass' ? [] : [output.slice(-600)] };
  evidence.journeys.push(entry);
  if (verdict === 'fail') evidence.errors.push({ journey: journey.name, text: output.slice(-600) });
}
const livePath = 'docs/measurements/pair-handoff-go-rerun/evidence-ac9782f.json';
const reportPath = 'docs/measurements/pair-handoff-go-rerun.md';
if (existsSync(livePath)) {
  const live = JSON.parse(readFileSync(livePath, 'utf8'));
  evidence.livePresentationProof = {
    source: livePath, report: reportPath, sha256: sha256(livePath),
    revision: live.revision, seed: live.seed, cadenceMs: live.cadenceMs, blindLimitMs: live.blindLimitMs, overall: live.overall,
    identities: {
      A: live.identities?.A, B: live.identities?.B, repeat: live.identities?.repeat,
      addon: live.identities?.addon, engine: live.identities?.engine, worker: live.identities?.worker,
    },
    delta: live.identities?.delta,
  };
} else {
  evidence.errors.push({ journey: 'livePresentationProof', text: `${livePath} is missing: live evidence is inconclusive` });
}
const verdicts = evidence.journeys.map(journey => journey.verdict);
evidence.overall = evidence.errors.length || verdicts.includes('fail') ? 'fail' : verdicts.includes('inconclusive') ? 'inconclusive' : 'pass';
evidence.elapsedMs = Math.round(now() * 10) / 10;
const text = `${JSON.stringify(evidence, null, 2)}\n`;
if (process.argv.includes('--write')) {
  const out = 'docs/measurements/update-eligibility/evidence.json';
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  process.stdout.write(`wrote ${out}: ${evidence.overall}, ${evidence.journeys.filter(j => j.verdict === 'pass').length}/${evidence.journeys.length} journeys pass\n`);
} else process.stdout.write(text);
process.exitCode = evidence.overall === 'pass' ? 0 : 1;
