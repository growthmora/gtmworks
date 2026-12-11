import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { steps } from '../scripts/ci-fast.mjs';
import { FILES, marked } from '../scripts/check-temporary.mjs';

// A proof hack never reaches main (#2566): `./ci.sh static` fails when ci.sh or ci.yml holds a line marked TEMPORARY.
test('a line marked TEMPORARY is named with its file and line, and an unmarked line is not', () => {
  assert.deepEqual(marked('ci.sh', 'one\n  # TEMPORARY (#1): repeat the tests\nthree'), ['ci.sh:2: # TEMPORARY (#1): repeat the tests']);
  assert.deepEqual(marked('ci.sh', 'a temporary file\nRUNNER_TEMP=1\nTEMPORARYX'), []);
});

test('the check passes on the repository and fails on a marked ci.sh or ci.yml', t => {
  const dir = mkdtempSync(join(tmpdir(), 'check-temporary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = () => spawnSync('node', [join(process.cwd(), 'scripts/check-temporary.mjs')], { cwd: dir, encoding: 'utf8' });
  mkdirSync(join(dir, '.github/workflows'), { recursive: true });
  for (const file of FILES) cpSync(file, join(dir, file));
  assert.equal(run().status, 0);
  for (const file of FILES) {
    writeFileSync(join(dir, file), `${readFileSync(file, 'utf8')}\n# TEMPORARY (#9999): a proof hack\n`);
    const failed = run();
    assert.equal(failed.status, 1, file);
    assert.match(failed.stderr, new RegExp(`${file.replace(/[./]/g, '\\$&')}:\\d+: # TEMPORARY \\(#9999\\)`));
    cpSync(file, join(dir, file));
  }
});

test('the static checks run it', () => {
  const step = steps.find(({ name }) => name === 'temporary');
  assert.equal(step.command, 'node scripts/check-temporary.mjs');
  assert.ok(!step.yields);
  assert.match(readFileSync('ci.sh', 'utf8'), /static\) chosen=\(--skip components\);;/);
});
