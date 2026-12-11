import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

// CI reads Docker Hub's images through Google's mirror of it (#2817). Docker Hub's token server answered 504 at
// 20:05 UTC on 2026-12-11 and timed out a minute before, and both main runs failed `image` on it: one while booting the
// builder (its own image comes from Docker Hub), one while reading the work sandbox's base. The mirror serves the same
// bytes by the same digest, and a base still falls back to Docker Hub when the mirror cannot answer.

const mirror = 'mirror.gcr.io';
const mirrorPattern = mirror.replaceAll('.', '\\.');
const { jobs } = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
const steps = Object.entries(jobs).flatMap(([job, { steps: jobSteps = [] }]) => jobSteps.map(step => ({ job, step })));

test('every builder CI sets up boots from the mirror, pinned by digest, and reads Docker Hub through it', () => {
  const builders = steps.filter(({ step }) => step.uses?.startsWith('docker/setup-buildx-action@'));
  assert.ok(builders.length > 0, 'CI sets a builder up');
  for (const { job, step } of builders) {
    assert.match(step.with?.['driver-opts'] ?? '', new RegExp(`^image=${mirrorPattern}/moby/buildkit:[\\w.-]+@sha256:[a-f0-9]{64}$`, 'm'), `${job}'s builder image comes from the mirror, pinned by digest`);
    const config = step.with?.['buildkitd-config-inline'] ?? '';
    assert.match(config, /\[registry\."docker\.io"\]/, `${job}'s builder names Docker Hub's registry`);
    assert.match(config, new RegExp(`mirrors = \\["${mirrorPattern}"\\]`), `${job}'s builder reads Docker Hub through the mirror`);
  }
});

test('the arm64 emulator CI sets up comes from the mirror, pinned by digest', () => {
  const emulators = steps.filter(({ step }) => step.uses?.startsWith('docker/setup-qemu-action@'));
  assert.ok(emulators.length > 0, 'CI sets an emulator up');
  for (const { job, step } of emulators) assert.match(step.with?.image ?? '', new RegExp(`^${mirrorPattern}/tonistiigi/binfmt:[\\w.-]+@sha256:[a-f0-9]{64}$`), `${job}'s emulator image comes from the mirror, pinned by digest`);
});
