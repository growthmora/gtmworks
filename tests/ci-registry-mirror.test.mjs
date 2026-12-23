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
// The release reads them the same way (#2822): a release started while Docker Hub's token server is down would fail too.
const workflows = ['.github/workflows/ci.yml', '.github/workflows/release.yml'];
const steps = workflows.flatMap(file => Object.entries(load(readFileSync(file, 'utf8')).jobs)
  .flatMap(([name, { steps: jobSteps = [] }]) => jobSteps.map(step => ({ file, job: `${file} ${name}`, step }))));
const stepsByWorkflow = (uses) => workflows.map(file => [file, steps.filter(step => step.file === file && step.step.uses?.startsWith(uses))]);

test('every builder CI and the release set up boots from the mirror, pinned by digest, and reads Docker Hub through it', () => {
  for (const [file, found] of stepsByWorkflow('docker/setup-buildx-action@')) assert.ok(found.length > 0, `${file} sets a builder up`);
  const builders = steps.filter(({ step }) => step.uses?.startsWith('docker/setup-buildx-action@'));
  for (const { job, step } of builders) {
    assert.match(step.with?.['driver-opts'] ?? '', new RegExp(`^image=${mirrorPattern}/moby/buildkit:[\\w.-]+@sha256:[a-f0-9]{64}$`, 'm'), `${job}'s builder image comes from the mirror, pinned by digest`);
    const config = step.with?.['buildkitd-config-inline'] ?? '';
    assert.match(config, /\[registry\."docker\.io"\]/, `${job}'s builder names Docker Hub's registry`);
    assert.match(config, new RegExp(`mirrors = \\["${mirrorPattern}"\\]`), `${job}'s builder reads Docker Hub through the mirror`);
  }
});

test('the arm64 emulator CI sets up comes from the mirror, pinned by digest, and the release sets up none', () => {
  const release = stepsByWorkflow('docker/setup-qemu-action@')[1][1];
  assert.deepEqual(release.map(({ job }) => job), [], 'the release builds each platform on its own runner');
  const emulators = steps.filter(({ file, step }) => file === '.github/workflows/ci.yml' && step.uses?.startsWith('docker/setup-qemu-action@'));
  assert.ok(emulators.length > 0, 'CI sets up an emulator for the work sandbox browser stage');
  for (const { job, step } of emulators) assert.match(step.with?.image ?? '', new RegExp(`^${mirrorPattern}/tonistiigi/binfmt:[\\w.-]+@sha256:[a-f0-9]{64}$`), `${job}'s emulator image comes from the mirror, pinned by digest`);
});

// The runner image signs its Docker client in to Docker Hub (`~/.docker/config.json`), and Docker Hub refused that
// sign-in from 20:17 UTC on 2026-12-16 (#3573): every pull from Docker Hub with it failed. The release reads Docker Hub
// with no account instead (#3598): its client's config is an empty folder of its own, set once for every job, and the
// only sign-ins written there are its own to the registry it pushes to, never Docker Hub.
test('the release pulls from Docker Hub with no account, signing in only to the registry it pushes to', () => {
  const release = load(readFileSync('.github/workflows/release.yml', 'utf8'));
  assert.equal(release.env?.DOCKER_CONFIG, '/tmp/gtmworks-docker-no-account', 'every job of the release reads Docker Hub with no account');
  const releaseSteps = steps.filter(({ file }) => file === '.github/workflows/release.yml');
  for (const { job, step } of releaseSteps) {
    assert.equal(step.env?.DOCKER_CONFIG, undefined, `${job} keeps the release's Docker config`);
    assert.doesNotMatch(step.run ?? '', /docker login|\.docker\/config\.json/, `${job} signs in to nothing by hand`);
    if (step.uses?.startsWith('docker/login-action@')) assert.equal(step.with?.registry, 'ghcr.io', `${job} signs in to the registry it pushes to, not Docker Hub`);
  }
  for (const [name, job] of Object.entries(release.jobs)) assert.equal(job.env?.DOCKER_CONFIG, undefined, `${name} keeps the release's Docker config`);
});
