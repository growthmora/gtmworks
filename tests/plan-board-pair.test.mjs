import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The Release pair gate (scripts/check-plan-board-pair.mjs, #1773): the gate and the Add-on ship as a pair. A main build
// pins the Add-on image it built from its own commit (#3410), so the pair holds by construction there, whatever its
// contract.mjs became; a tagged release pins a versioned image, whose commit must hold this release's contract.mjs.
const release = 'a'.repeat(40), older = 'b'.repeat(40);
const contract = readFileSync('addons/plan-board/contract.mjs', 'utf8');

function pair(t, args, { atImage = contract } = {}) {
  const stub = mkdtempSync(join(tmpdir(), 'gtmworks-pair-'));
  t.after(() => rmSync(stub, { recursive: true, force: true }));
  writeFileSync(join(stub, 'contract.mjs'), atImage);
  mkdirSync(join(stub, 'bin'));
  writeFileSync(join(stub, 'bin', 'gh'), `#!/bin/bash
printf '%s\\n' "$*" >> "$STUB/calls"
case "$*" in
 *"/contents/addons/plan-board/contract.mjs?ref="*) base64 -w0 "$STUB/contract.mjs"; echo;;
 *) exit 1;;
esac
`, { mode: 0o755 });
  const result = spawnSync('node', ['scripts/check-plan-board-pair.mjs', ...args], { encoding: 'utf8',
    env: { ...process.env, PATH: `${join(stub, 'bin')}:${process.env.PATH}`, STUB: stub, GITHUB_REPOSITORY: 'owner/gtmworks' } });
  let calls = '';
  try { calls = readFileSync(join(stub, 'calls'), 'utf8'); } catch {}
  return { ...result, calls };
}

test('a main build pins the Add-on built from its own commit: the pair holds whatever its contract.mjs became', t => {
  // The image's commit is the release's own: its contract.mjs is the release's by construction, read nowhere.
  const own = pair(t, ['0.4.0', release, release], { atImage: '// the contract the last tag published\n' });
  assert.equal(own.status, 0, own.stderr);
  assert.match(own.stdout, new RegExp(`built from this release's own commit \\(${release}\\)`));
  assert.equal(own.calls, '');
  // A main image reused from an older commit whose Add-on folder is the same holds the same contract.mjs, read there.
  const reused = pair(t, ['0.4.0', older, release]);
  assert.equal(reused.status, 0, reused.stderr);
  assert.match(reused.calls, new RegExp(`contents/addons/plan-board/contract\\.mjs\\?ref=${older}`));
});

test('a tagged release whose pinned version was built from another contract.mjs is still refused, with today\'s message', t => {
  const refused = pair(t, ['0.4.0', older, release], { atImage: '// another release\n' });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, new RegExp(`::error::the pinned Plan board Add-on 0\\.4\\.0 was built from ${older}, whose addons/plan-board/contract\\.mjs differs from this release's.*raise the Add-on's version`));
  // The release commit is named every time, so no caller can leave it out and pass.
  const unnamed = pair(t, ['0.4.0', older]);
  assert.notEqual(unnamed.status, 0);
  assert.match(unnamed.stderr, /::error::no commit for this release/);
});
