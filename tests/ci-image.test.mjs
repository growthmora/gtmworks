import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// #2807: the image boot proof (scripts/ci-image.sh) passed after a fixed `sleep 3`, with no proof the worker had finished
// a poll; the health check can answer while the worker still retries `setup_is_open` for a minute. It now waits, up to
// a deadline, for the line the worker logs after its first error-free pass, and fails without it.
const root = process.cwd();
const script = join(root, 'scripts/ci-image.sh');

// The script against stand-ins: `npx` answers the stack's status, `curl` a healthy app, and `docker` runs nothing, says the
// worker runs while `running` holds true, and gives the worker's log from worker.log.
function proof({ workerLog, running = 'true', seconds = '2' }) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-image-'));
  try {
    const stub = (name, body) => { writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(dir, name), 0o755); };
    stub('npx', `printf 'API_URL="http://127.0.0.1:54321"\\nSERVICE_ROLE_KEY="service"\\nJWT_SECRET="super-secret-jwt-token-with-at-least-32-characters-long"\\n'`);
    stub('curl', `printf '{"ok":true,"db":true,"version":"test"}'`);
    stub('docker', `case "$1" in
 inspect) cat "${dir}/running" ;;
 logs) [[ "$2" == gtmworks-worker-ci ]] && cat "${dir}/worker.log" || echo 'app log' ;;
 run) echo "$*" >> "${dir}/runs.log" ;;
esac`);
    writeFileSync(join(dir, 'running'), running);
    writeFileSync(join(dir, 'worker.log'), workerLog);
    const started = Date.now();
    const result = spawnSync('bash', [script], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, CI_IMAGE_PREBUILT: 'true', CI_IMAGE_WORKER_SECONDS: seconds } });
    return { ...result, took: Date.now() - started, runs: readFileSync(join(dir, 'runs.log'), 'utf8') };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('a worker that never finishes a poll fails the proof at its deadline, naming it (#2807)', () => {
  const result = proof({ workerLog: '' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /the worker finished no poll within 2 s/);
  assert.ok(result.took < 15000, 'it stops at the deadline');
});

test('a worker that logs its first finished pass passes the proof, without waiting for the deadline (#2807)', () => {
  const result = proof({ workerLog: 'worker: first pass finished (Plan board mentions)\n', seconds: '60' });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.took < 15000);
  assert.match(result.runs, /gtmworks:ci npm run worker/);
});

test('another loop\'s first pass is no proof: the Plan board mentions loop must finish one (#2807)', () => {
  const result = proof({ workerLog: 'worker: first pass finished (Card rows)\n' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /the worker finished no poll within 2 s/);
});

test('an error of that loop, or a worker that stopped, fails the proof, without waiting for the deadline', () => {
  const failed = proof({ workerLog: 'worker: first pass finished (Card rows)\nPlan board mentions worker: refused\n', seconds: '60' });
  assert.notEqual(failed.status, 0);
  assert.ok(failed.took < 15000);
  assert.notEqual(proof({ workerLog: 'worker: first pass finished (Plan board mentions)\n', running: 'false' }).status, 0);
  // A worker that stopped before any pass fails at once, not at the deadline.
  const stopped = proof({ workerLog: '', running: 'false', seconds: '60' });
  assert.notEqual(stopped.status, 0);
  assert.ok(stopped.took < 15000);
});

test('the line the proof waits on is the one the worker logs after its first error-free pass, on every install', () => {
  const worker = readFileSync(join(root, 'worker/index.mjs'), 'utf8');
  assert.match(worker, /console\.log\(`worker: first pass finished \(\$\{name\}\)`\)/);
  assert.match(worker, /clearWorkerError\(name\); firstPass\(name\);/, 'only a pass that ended without an error');
  const shell = readFileSync(script, 'utf8');
  assert.match(shell, /grep -q '\^worker: first pass finished \(Plan board mentions\)\$'/);
  assert.match(worker, /loop\('Plan board mentions',/, 'the loop the proof names is the worker\'s');
  assert.doesNotMatch(shell, /^sleep 3$/m, 'no fixed wait stands in for the proof');
});
