import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';

// The run's image archives (#3305): on run 49152883825 `actions/download-artifact` ended its step with success while the
// app image's archive was cut short, and 27 jobs loaded the short file and failed at `docker load` with "unexpected EOF".
// The image job writes each archive's digest, and every job that loads one checks it after the download.
const run = (...args) => spawnSync('bash', ['scripts/ci-archive.sh', ...args], { encoding: 'utf8' });

function withArchive(body) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-archive-'));
  try {
    const file = join(dir, 'gtmworks-image.tar');
    writeFileSync(file, 'the whole archive\n');
    body(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// sha256 of "the whole archive\n", worked out once with sha256sum.
const whole = '9e7384b3f8547c329db04546ea67c2b7fe84a3668012f0582dd019272a413856';

test('the digest is the archive\'s sha256', () => withArchive(file => {
  const out = run('digest', file);
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout.trim(), whole);
}));

test('a whole archive passes its check, and a short one fails it with a sentence naming the file', () => withArchive(file => {
  const digest = run('digest', file).stdout.trim();
  const ok = run('check', file, digest);
  assert.equal(ok.status, 0, ok.stderr);

  writeFileSync(file, 'the whole');
  const short = run('check', file, digest);
  assert.equal(short.status, 1);
  assert.match(short.stderr, /gtmworks-image\.tar is 9 bytes, and its sha256 is [a-f0-9]{64}, not the [a-f0-9]{64} the image job wrote/);
  assert.equal(existsSync(file), false, 'the short file is removed, so a download again starts from nothing');
}));

test('a missing archive or a missing digest fails its check', () => withArchive(file => {
  const digest = run('digest', file).stdout.trim();
  rmSync(file);
  const missing = run('check', file, digest);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /gtmworks-image\.tar was not downloaded/);

  writeFileSync(file, 'the whole archive\n');
  const none = run('check', file, '');
  assert.equal(none.status, 1);
  assert.match(none.stderr, /no digest/);
}));

// No step of any workflow or of the install machine downloads an image archive but the checking action, which checks
// after each download and downloads again only when the check failed (each job's own use of it: ci-draft, ci-install).
test('every image archive is downloaded through the checking action, and only that action downloads one', () => {
  const machine = readFileSync('.github/actions/install-machine/action.yml', 'utf8');
  const action = readFileSync('.github/actions/download-archive/action.yml', 'utf8');
  const sources = [machine, ...readdirSync('.github/workflows').map(f => readFileSync(join('.github/workflows', f), 'utf8'))];
  for (const text of sources) {
    for (const [step] of text.matchAll(/uses: actions\/download-artifact@[^\n]*\n(?:\s+with:\n)?(?:\s+[a-z-]+:[^\n]*\n)*/g)) {
      assert.doesNotMatch(step, /gtmworks-(sandbox-)?image\b/, `an image archive downloaded without its check:\n${step}`);
    }
  }
  // The action fails at once on a missing digest, checks after each download whatever the download's own result,
  // downloads again only while every check before it failed, and its last check fails the job rather than writing an answer.
  const steps = load(action).runs.steps;
  assert.match(steps[0].run, /\[\[ -n \$SHA256 \]\] \|\| \{ echo "\$FILE has no digest/, 'a missing digest fails before any download');
  const downloads = steps.filter(step => step.uses === 'actions/download-artifact@v4');
  assert.equal(downloads.length, 3, 'three downloads at most');
  assert.equal(downloads[0].if, undefined, 'the first download always runs');
  assert.equal(downloads[1].if, "${{ steps.first.outputs.ok != 'true' }}");
  assert.equal(downloads[2].if, "${{ steps.first.outputs.ok != 'true' && steps.second.outputs.ok != 'true' }}");
  for (const step of downloads) {
    assert.deepEqual(step.with, { name: '${{ inputs.name }}', path: '${{ runner.temp }}' });
    assert.equal(step['continue-on-error'], true, 'a download that fails is checked like a short one');
  }
  const checks = steps.filter(step => /scripts\/ci-archive\.sh check "\$RUNNER_TEMP\/\$FILE" "\$SHA256"/.test(step.run ?? ''));
  assert.deepEqual(checks.map(step => step.id), ['first', 'second', undefined], 'a check after each download');
  for (const step of checks) assert.deepEqual(step.env, { SHA256: '${{ inputs.sha256 }}', FILE: '${{ inputs.file }}' }, 'the inputs reach the shell as variables');
  assert.equal(checks[2].run.trim(), 'bash scripts/ci-archive.sh check "$RUNNER_TEMP/$FILE" "$SHA256"', 'the last check fails the job');
  assert.equal(checks[2].if, downloads[2].if);
  assert.equal(steps.at(-1), checks[2]);
});
