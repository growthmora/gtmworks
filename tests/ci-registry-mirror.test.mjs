import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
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

// The hosted runner's image ships a Docker Hub account of its own in ~/.docker/config.json (ubuntu-26.04 20261129.15.1),
// which every `docker` the runner starts sends with its pulls. From 20:17 UTC on 2026-12-16 Docker Hub refused it
// ("incorrect username or password", then "too many failed login attempts"), and the mirror refused it too
// ("authentication failed"), so the install machine's mirror-first reads fell through to that refusal: every install
// area and an integration shard of `Full suite after merge` failed at their first pull (#3567). A probe on a runner of
// that image proved the same pull goes through with an empty Docker config. CI logs in to no Docker Hub account of its
// own, so each workflow that runs Docker reads its registries as no one, through one empty config named at its top,
// which every step and every `docker` they start (the install machine's client, compose, the browser lane's services)
// inherits; the release's login to ghcr.io writes into that config, never the runner's.
const dockerWorkflows = readdirSync('.github/workflows').map(name => `.github/workflows/${name}`)
  .filter(file => /\bdocker\b|local-db\.sh|\.\/ci\.sh (?!components\b)|supabase start/.test(readFileSync(file, 'utf8')));

test('every workflow that runs Docker reads registries with no account, never the runner image\'s own', () => {
  for (const file of ['.github/workflows/ci.yml', '.github/workflows/release.yml', '.github/workflows/disorder.yml', '.github/workflows/design-compare.yml']) {
    assert.ok(dockerWorkflows.includes(file), `${file} runs Docker`);
  }
  const configs = new Set();
  for (const file of dockerWorkflows) {
    const workflow = load(readFileSync(file, 'utf8'));
    const config = workflow.env?.DOCKER_CONFIG;
    assert.match(config ?? '', /^\/tmp\/[\w-]+$/, `${file} names its own Docker config at its top`);
    configs.add(config);
    for (const [name, job] of Object.entries(workflow.jobs)) {
      assert.equal(job.env?.DOCKER_CONFIG, undefined, `${file} ${name} keeps the workflow's Docker config`);
      for (const step of job.steps ?? []) {
        assert.equal(step.env?.DOCKER_CONFIG, undefined, `${file} ${name} "${step.name ?? step.uses}" keeps the workflow's Docker config`);
        assert.doesNotMatch(step.run ?? '', /~\/\.docker|\$HOME\/\.docker/, `${file} ${name} reads no runner Docker config`);
        if (step.uses?.startsWith('docker/login-action@')) assert.ok(step.with?.registry && !/docker\.io/.test(step.with.registry), `${file} ${name} logs in to no Docker Hub account`);
      }
    }
  }
  assert.equal(configs.size, 1, 'one Docker config, named alike in every workflow');
});
