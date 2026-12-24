// Replayable evidence for #3504's private warm-up and atomic paired rollback (spec #3498): bounded fixtures from the
// fixed seed 3504, one journey per material invariant, each naming its passing control and deliberately broken
// counterexamples. It runs the named tests through node:test and records monotonic timings, probe cadence, longest
// blind interval, connection closures, errors and counts separately per journey. Missing metrics or tests are
// inconclusive, never pass. Activation stays held: no production host has the private warm-switch marker; the live
// isolated presentation-only handoff control is the recorded #3502 GO run named below.
//   node scripts/update-warmup-evidence.mjs [--write]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname } from 'node:path';

const root = process.cwd();
const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const journeys = [
  { name: 'activation-held', file: 'tests/update-warmup.test.mjs', pattern: 'activation is bounded', control: 'the designated install and its private warm-switch marker name this install and host', broken: ['missing activation marker', 'no designated marker', 'other install folder', 'other host', 'spoofed headers'] },
  { name: 'headroom', file: 'tests/update-warmup.test.mjs', pattern: 'headroom admits one candidate', control: 'two versions overlap with 2048 MB memory and 4096 MB disk', broken: ['low memory', 'low disk', 'unknown memory', 'third version', 'retained clients'] },
  { name: 'routing', file: 'tests/update-warmup.test.mjs', pattern: 'routing is a coherent pair', control: 'validated pair with every stateful location kept on the owner', broken: ['mixed candidate build', 'mixed owner build', 'missing failover', 'fail-open map', 'unsafe resend', 'owner API changed', 'owner stream changed', 'duplicate upstream', 'missing route', 'invalid base'] },
  { name: 'journal', file: 'tests/update-warmup.test.mjs', pattern: 'the journal moves only', control: 'preparing to committing to verifying to active through validated digests and reload', broken: ['wrong route digest', 'failed reload', 'unverified commit', 'stale attempt callback', 'stale generation callback', 'third version while active', 'same pair', 'unverified rollback', 'invalid transition'] },
  { name: 'recovery-rollback', file: 'tests/update-warmup.test.mjs', pattern: 'crash recovery and rollback', control: 'uncommitted switch restores last-good, active matching pair stays, rollback never rewinds', broken: ['crash before commit', 'crash during commit', 'crash while verifying', 'active route mismatch', 'dead candidate', 'unreadable phase', 'backup rewind or drain action'] },
  { name: 'retirement', file: 'tests/update-warmup.test.mjs', pattern: 'retirement is never timer-only', control: 'no client connection and no active Engine work allows retirement', broken: ['retained client aged out', 'owner connection', 'Engine busy', 'unknown connections'] },
  { name: 'decision-recheck', file: 'tests/update-warmup.test.mjs', pattern: 'the warm-up decision rechecks', control: 'activation, eligible proof, matching live generation, artifacts and headroom warm', broken: ['activation held', 'ineligible proof', 'superseded proof', 'stale attempt', 'stale generation', 'mismatched pin', 'changed artifacts', 'low headroom', 'third version', 'active pair', 'unfinished recovery', 'retained clients'] },
  { name: 'real-probes', file: 'tests/update-warmup-probe.test.mjs', pattern: 'a real local candidate probe', control: 'the session of a signed-in person reads the app and board behind the Add-on gate over real local HTTP and writes nothing', broken: [], metrics: true },
  { name: 'probe-fixtures', file: 'tests/update-warmup-probe.test.mjs', pattern: 'the candidate probe catches each broken', control: 'every broken control is caught for its own reason and writes nothing', broken: ['unhealthy app', 'wrong build', 'Add-on gate refused', 'malformed boards', 'no Company', 'no session', 'refused session', 'second owner role'] },
  { name: 'probe-redaction', file: 'tests/update-warmup-probe.test.mjs', pattern: 'the probe CLI keeps', control: 'the CLI prints no cookie and exits zero only for a healthy candidate', broken: ['broken candidate exits non-zero'] },
  { name: 'shell-warm-success', file: 'tests/get.test.mjs', pattern: 'the designated warm-up privately prepares', control: 'the private candidate is probed, the route is validated and reloaded once, the pair commits and blocks a third version', broken: ['no published port', 'no installer update', 'no backup restore', 'third version held without a pause'] },
  { name: 'shell-warm-failure', file: 'tests/get.test.mjs', pattern: 'a warm-up whose candidate fails', control: 'verified A keeps serving with its route, record and backup', broken: ['failed private probe', 'exposed public port', 'changed owner fingerprint'] },
  { name: 'shell-delay-headroom', file: 'tests/get.test.mjs', pattern: 'a delayed Add-on and unavailable', control: 'a delayed Add-on completes after one retry and resources return', broken: ['unavailable memory holds without pause'] },
  { name: 'shell-rollback-retained', file: 'tests/get.test.mjs', pattern: 'a failed post-reload verification', control: 'automatic route back keeps acknowledged writes, backup and retained candidate', broken: ['verification failure after reload', 'retained clients hold a third version', 'retirement after clients leave'] },
  { name: 'shell-crash-recovery', file: 'tests/get.test.mjs', pattern: 'a crash around the commit', control: 'under-lock recovery restores last-good or keeps a matching active pair', broken: ['crash while committing', 'retained candidate held', 'candidate retired when clients leave', 'active pair completed'] },
  { name: 'shell-route-failures', file: 'tests/get.test.mjs', pattern: 'a route that fails validation', control: 'no partial route remains and last-good is restored before further promotion', broken: ['nginx validation failure', 'gateway check failure', 'reload failure'] },
];
const started = process.hrtime.bigint();
const now = () => Number((process.hrtime.bigint() - started) / 100000n) / 10;
const revision = (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return null; } })();
const files = ['lib/update-warmup.mjs', 'lib/update-warmup-probe.mjs', 'lib/update-eligibility.mjs', 'scripts/update-warmup.mjs', 'scripts/update-warmup-probe.mjs', 'scripts/get.sh', 'tests/update-warmup.test.mjs', 'tests/update-warmup-probe.test.mjs', 'tests/get.test.mjs'];
const evidence = {
  issue: 3504, seed: 3504, replayCommand: 'node scripts/update-warmup-evidence.mjs',
  testCommand: 'node --import ./tests/offline.mjs --test tests/update-warmup.test.mjs tests/update-warmup-probe.test.mjs tests/get.test.mjs',
  revision, monotonicClock: 'milliseconds since this evidence run began',
  activation: 'held: the private warm-switch marker is written only by an isolated fixture; no command creates it',
  files: Object.fromEntries(files.map(file => [file, sha256(file)])),
  journeys: [], errors: [], overall: 'inconclusive',
};
for (const journey of journeys) {
  const at = now();
  const run = spawnSync(process.execPath, ['--import', './tests/offline.mjs', '--test', `--test-name-pattern=${journey.pattern}`, journey.file], { cwd: root, encoding: 'utf8', timeout: 180000 });
  const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
  const tests = Number(/ℹ tests (\d+)/.exec(output)?.[1] ?? 0);
  const pass = Number(/ℹ pass (\d+)/.exec(output)?.[1] ?? 0);
  const fail = Number(/ℹ fail (\d+)/.exec(output)?.[1] ?? 0);
  const metricsLine = /WARMUP_METRICS (\{[^\n]*\})/.exec(output);
  let metrics = null;
  if (metricsLine) { try { metrics = JSON.parse(metricsLine[1]); } catch { metrics = null; } }
  let verdict = run.status !== 0 || fail > 0 ? 'fail' : tests === 0 || pass === 0 ? 'inconclusive' : 'pass';
  const errors = [];
  if (journey.metrics && !metrics) { verdict = 'inconclusive'; errors.push('the real probe journey recorded no cadence/blind/closures metrics'); }
  const entry = {
    ...journey, verdict, tests, pass, fail,
    monotonicStartMs: at, monotonicEndMs: now(), elapsedMs: Math.round((now() - at) * 10) / 10,
    probeCadenceMs: metrics?.probeCadenceMs ?? null,
    longestBlindIntervalMs: metrics?.longestBlindIntervalMs ?? null,
    connectionClosures: metrics?.connectionClosures ?? 0,
    counts: metrics?.counts ?? null,
    errors: verdict === 'pass' ? [] : [output.slice(-600), ...errors],
  };
  evidence.journeys.push(entry);
  if (verdict === 'fail') evidence.errors.push({ journey: journey.name, text: output.slice(-600) });
  if (verdict === 'inconclusive') evidence.errors.push({ journey: journey.name, text: errors.join('; ') || output.slice(-600) });
}
// The live isolated presentation-only control under active use is #3502's GO run, kept beside #3503's evidence.
const livePath = 'docs/measurements/pair-handoff-go-rerun/evidence-ac9782f.json';
const reportPath = 'docs/measurements/pair-handoff-go-rerun.md';
if (existsSync(livePath)) {
  const live = JSON.parse(readFileSync(livePath, 'utf8'));
  evidence.liveHandoffControl = {
    source: livePath, report: reportPath, sha256: sha256(livePath),
    revision: live.revision, seed: live.seed, cadenceMs: live.cadenceMs, blindLimitMs: live.blindLimitMs, overall: live.overall,
    identities: {
      A: live.identities?.A, B: live.identities?.B, repeat: live.identities?.repeat,
      addon: live.identities?.addon, engine: live.identities?.engine, worker: live.identities?.worker,
    },
  };
} else {
  evidence.errors.push({ journey: 'liveHandoffControl', text: `${livePath} is missing: live handoff evidence is inconclusive` });
}
const verdicts = evidence.journeys.map(journey => journey.verdict);
evidence.overall = evidence.errors.length || verdicts.includes('fail') ? 'fail' : verdicts.includes('inconclusive') ? 'inconclusive' : 'pass';
evidence.elapsedMs = Math.round(now() * 10) / 10;
const text = `${JSON.stringify(evidence, null, 2)}\n`;
if (process.argv.includes('--write')) {
  const out = 'docs/measurements/update-warmup/evidence.json';
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  process.stdout.write(`wrote ${out}: ${evidence.overall}, ${evidence.journeys.filter(journey => journey.verdict === 'pass').length}/${evidence.journeys.length} journeys pass\n`);
} else process.stdout.write(text);
process.exitCode = evidence.overall === 'pass' ? 0 : 1;
