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

test('the arm64 emulator CI and the release set up comes from the mirror, pinned by digest', () => {
  for (const [file, found] of stepsByWorkflow('docker/setup-qemu-action@')) assert.ok(found.length > 0, `${file} sets an emulator up`);
  const emulators = steps.filter(({ step }) => step.uses?.startsWith('docker/setup-qemu-action@'));
  for (const { job, step } of emulators) assert.match(step.with?.image ?? '', new RegExp(`^${mirrorPattern}/tonistiigi/binfmt:[\\w.-]+@sha256:[a-f0-9]{64}$`), `${job}'s emulator image comes from the mirror, pinned by digest`);
});

// The runner image's own Docker Hub sign-in (`~/.docker/config.json`, user `githubactions`) went bad at 20:17 UTC on
// 2026-12-16: Docker Hub answered every pull "incorrect username or password", then "too many failed login attempts",
// and every install area and `integration (1)` failed, the install machine's mirror included, since its daemon sends the
// client's sign-in to the mirror too (#3573). The same pulls with no account succeeded on the same runners. So the
// workflows that read Docker Hub without signing in themselves read it with no account at all, as the release's check
// of the Plan board image already does; the release itself signs in to push and keeps its own.
const anonymousWorkflows = ['.github/workflows/ci.yml', '.github/workflows/design-compare.yml', '.github/workflows/disorder.yml'];

test('the workflows that pull without signing in pull from Docker Hub with no account, not the runner image\'s', () => {
  for (const file of anonymousWorkflows) {
    const workflow = load(readFileSync(file, 'utf8'));
    const config = workflow.env?.DOCKER_CONFIG;
    assert.equal(typeof config, 'string', `${file} sets DOCKER_CONFIG for every job`);
    assert.match(config, /^\/tmp\/[\w.-]+$/, `${file}'s DOCKER_CONFIG is a directory of its own, outside the checkout and the runner's home`);
    const jobs = Object.values(workflow.jobs);
    const scopedEnvs = jobs.flatMap(({ steps: jobSteps = [], env = {} }) => [env, ...jobSteps.map(step => step.env ?? {})]);
    for (const env of scopedEnvs) assert.ok(!('DOCKER_CONFIG' in env), `${file} does not set DOCKER_CONFIG back for one job or step`);
    for (const { uses = '' } of jobs.flatMap(({ steps: jobSteps = [] }) => jobSteps)) {
      assert.ok(!uses.startsWith('docker/login-action@'), `${file} signs in nowhere, so the no-account directory stays empty`);
    }
  }
});
