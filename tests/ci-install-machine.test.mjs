import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';

// The install machine (#608): every image the install proof runs from a registry is listed once in
// scripts/ci-install-machine.sh, which `./ci.sh install` loads from the host, and the script starts and removes CI's
// isolated Docker machine wherever a job does.
const run = (...args) => spawnSync('bash', ['scripts/ci-install-machine.sh', ...args], { encoding: 'utf8' });

test('the images are the install\'s pinned images and the checks\' helpers, each once, never one the run builds', () => {
  const out = run('images');
  assert.equal(out.status, 0, out.stderr);
  const images = out.stdout.trim().split('\n');
  for (const image of [
    'supabase/postgres:17.6.1.136@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00',
    'nginx:1.28.0-alpine@sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284',
    'nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002',
    'alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab',
    'node:22.14.0-alpine3.21@sha256:9bef0ef1e268f60627da9ba7d7605e8831d5b56ad07487d24d1aa386336d1944',
    'curlimages/curl:8.12.1@sha256:94e9e444bcba979c2ea12e27ae39bee4cd10bc7041a472c4727a558e213744e6',
    'registry:2.8.3@sha256:a3d8aaa63ed8681a604f1dea0aa03f100d5895b6a58ace528858a7b332415373',
    'mcr.microsoft.com/playwright:v1.64.1-noble',
  ]) assert.ok(images.includes(image), `${image} is listed`);
  for (const image of images) {
    assert.doesNotMatch(image, /^gtmworks/, 'the run builds its own images');
    assert.doesNotMatch(image, /\$/, 'a variable is no image');
  }
  // The update areas install fixed commits whose own compose files still start the mailbox this release removes (#956).
  assert.ok(images.includes('axllent/mailpit:v1.27.10@sha256:b1f1be18af530d939a11ee8820b379e0c88eeec204d904bfad68862adced3a5a'),'the older releases\' mailbox is listed');
  assert.deepEqual(images, [...new Set(images)].sort(), 'each once, in order');
});

// CI's install machine resolves Docker Hub tags through mirror.gcr.io first (#3159), so an image the proof runs from
// Docker Hub by tag alone runs whatever bytes the registry that answers holds; a digest fixes them (#3164). The checks'
// helpers are named once each, in scripts/ci-install-lib.sh, and the proof's files run them by those names only.
// The installer's and the gtmworks command's own helpers are pinned too (#3186): no tag is let through.
test('every Docker Hub image the proof lists is pinned by digest', () => {
  const images = run('images').stdout.trim().split('\n');
  const dockerHub = images.filter(image => !/^[a-z0-9.-]+\.[a-z]+(:\d+)?\//.test(image));
  for (const image of dockerHub) {
    assert.match(image, /^[\w./-]+:[\w.-]+@sha256:[a-f0-9]{64}$/, `${image} is pinned by digest`);
  }
  const lib = readFileSync('scripts/ci-install-lib.sh', 'utf8');
  const helpers = [...lib.matchAll(/^([a-z]+_image)='([^']+)'$/gm)];
  assert.deepEqual(helpers.map(([, name]) => name), ['node_image', 'alpine_image', 'curl_image', 'registry_image']);
  for (const [, , image] of helpers) assert.ok(images.includes(image), `${image} is listed as the lib names it`);
  for (const file of ['scripts/ci-install-check.sh', 'scripts/ci-install-lib.sh']) {
    const code = readFileSync(file, 'utf8').split('\n').filter(line => !/^\s*#/.test(line) && !/^[a-z]+_image='/.test(line)).join('\n');
    assert.doesNotMatch(code, /\b(alpine:3|node:22\.14|curlimages\/curl:|registry:2)/, `${file} runs each helper by its pinned name`);
  }
});

// A stand-in `docker` that writes each call on a line of its own and answers `info` once the machine has been started.
function withDocker(body, { failMirror = false, failLoad = '' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'install-machine-'));
  try {
    writeFileSync(join(dir, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >> "${dir}/calls"
case "$*" in *' info') grep -q -- '--name install-docker' "${dir}/calls";; ${failMirror ? "'pull -q mirror.gcr.io/'*) exit 1;;" : ''} ${failLoad ? `*' load --input '*/${failLoad}) touch "${dir}/load-$$"; echo 'unexpected EOF' >&2; exit 1;;` : ''} esac
# A load ends only once both loads have started, so loads run one after the other never finish (#411).
case "$*" in *' load --input '*)
  touch "${dir}/load-$$"
  for _ in $(seq 1 50); do [ "$(ls "${dir}" | grep -c '^load-')" -ge 2 ] && exit 0; sleep 0.1; done
  echo 'the other load never started' >&2; exit 1;;
esac
`);
    chmodSync(join(dir, 'docker'), 0o755);
    const call = (...args) => spawnSync('bash', ['scripts/ci-install-machine.sh', ...args], {
      encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: '/runner-temp' },
    });
    const calls = () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : []);
    return body({ call, calls });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const machineImage = 'docker:28.5.1-dind@sha256:ea9d20492ca1caaaba78e68453433895d256173c79281756e88b745647fcbcfd';
const machineRun = image => new RegExp(`^run -d --privileged --name install-docker -e DOCKER_TLS_CERTDIR= -p 127\\.0\\.0\\.1:2375:2375 -v \\S+ ${image.replace(/[.]/g, '\\.')} --registry-mirror=https://mirror\\.gcr\\.io$`);

// The machine reads Docker Hub through Google's mirror of it, as CI's builders do (#2817): on run 49057692723 Docker
// Hub answered 502 to the machine's pull of the pinned proxy image and `install-sandbox-rollback` failed on it (#3159).
// The daemon falls back to Docker Hub when the mirror cannot serve an image.
test('start removes what a reused runner kept, starts the machine from the mirror, pinned by digest, on 127.0.0.1:2375 reading Docker Hub through the mirror, and waits for it', () => withDocker(({ call, calls }) => {
  const out = call('start');
  assert.equal(out.status, 0, out.stderr);
  const [leftover, pull, machine, ...waits] = calls();
  assert.equal(leftover, 'rm -fv install-docker', 'an earlier run\'s machine goes first');
  // Docker Hub's 502s and token-server outages fail no install area through this pull (#3164, #2817).
  assert.equal(pull, `pull -q mirror.gcr.io/library/${machineImage}`);
  assert.match(machine, machineRun(`mirror.gcr.io/library/${machineImage}`));
  assert.ok(waits.length > 0 && waits.every(line => line === '--host tcp://127.0.0.1:2375 info'), 'it waits for the machine');
}));

test('start falls back to Docker Hub by the same digest when the mirror cannot answer', () => withDocker(({ call, calls }) => {
  const out = call('start');
  assert.equal(out.status, 0, out.stderr);
  const machine = calls().find(line => line.startsWith('run '));
  assert.match(machine, machineRun(machineImage));
}, { failMirror: true }));

test('stop removes the machine and is no failure when there is none', () => withDocker(({ call, calls }) => {
  const out = call('stop');
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(calls(), ['rm -fv install-docker']);
}));

// The run's two images, loaded into the machine at once (#411, #2485), the app image under the tag the compose file's
// `web` service names. #3293: a download that ended early left a cut-short archive (`unexpected EOF`); the load then
// fails, after both loads have ended and without the tag. Since #3305 the install machine action checks each archive's
// digest before the load and downloads a cut-short one again, so the load sees a whole archive.
const webImage = readFileSync('docker-compose.install.yml', 'utf8').match(/^  web:\n(?:    .*\n)*?    image: (\S+)$/m)[1];
test('load loads both images into the machine at once and tags the app image as the compose file\'s web image', () => withDocker(({ call, calls }) => {
  const out = call('load');
  // The stand-in's loads each wait for the other to start: a load run after the other would fail here.
  assert.equal(out.status, 0, out.stderr);
  const lines = calls();
  assert.deepEqual(lines.slice(0, 2).sort(), [
    '--host tcp://127.0.0.1:2375 load --input /runner-temp/gtmworks-image.tar',
    '--host tcp://127.0.0.1:2375 load --input /runner-temp/gtmworks-sandbox-image.tar',
  ]);
  assert.deepEqual(lines.slice(2), [`--host tcp://127.0.0.1:2375 tag gtmworks:ci ${webImage}`]);
}));

for (const cut of ['gtmworks-image.tar', 'gtmworks-sandbox-image.tar']) {
  test(`load fails on a cut-short ${cut}, once both loads have ended, and tags nothing`, () => withDocker(({ call, calls }) => {
    const out = call('load');
    assert.notEqual(out.status, 0, 'the cut-short archive fails the load');
    assert.match(out.stderr, /unexpected EOF/);
    const lines = calls();
    assert.equal(lines.filter(line => line.includes(' load --input ')).length, 2, 'both loads ran to their end');
    assert.equal(lines.some(line => line.includes(' tag ')), false, 'nothing is tagged');
  }, { failLoad: cut }));
}

// #3576: the runner's own Docker client sent a Docker Hub credential with every pull the proof asked the machine for,
// and the daemon handed it to the mirror too: Docker Hub refused it ("incorrect username or password", then "too many
// failed login attempts") and the mirror, which takes no Docker Hub credential, answered "authentication failed", so
// every install area failed at its first pinned image (runs 49889974857, 49897477171). The install jobs' client is
// given a config of its own that holds no credential, before the machine starts: the machine then pulls anonymously,
// and the mirror serves the pinned digests.
test('client writes a config with no registry credential under RUNNER_TEMP and names it as DOCKER_CONFIG', () => {
  const temp = mkdtempSync(join(tmpdir(), 'install-client-'));
  try {
    const out = spawnSync('bash', ['scripts/ci-install-machine.sh', 'client'], {
      encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: temp, DOCKER_CONFIG: '' },
    });
    assert.equal(out.status, 0, out.stderr);
    assert.equal(out.stdout, `DOCKER_CONFIG=${temp}/install-docker-config\n`, 'one line for GITHUB_ENV');
    assert.deepEqual(JSON.parse(readFileSync(join(temp, 'install-docker-config', 'config.json'), 'utf8')), {}, 'no auths, no store, no helpers');
    // A second run on a reused runner writes the same empty config again.
    writeFileSync(join(temp, 'install-docker-config', 'config.json'), '{"auths":{"https://index.docker.io/v1/":{"auth":"eDp5"}}}');
    assert.equal(spawnSync('bash', ['scripts/ci-install-machine.sh', 'client'], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: temp } }).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(temp, 'install-docker-config', 'config.json'), 'utf8')), {});
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('the install machine action gives every later step of its job that client before the machine starts', () => {
  const steps = load(readFileSync('.github/actions/install-machine/action.yml', 'utf8')).runs.steps;
  const client = steps.findIndex(step => (step.run ?? '').trim() === 'bash scripts/ci-install-machine.sh client >> "$GITHUB_ENV"');
  const start = steps.findIndex(step => (step.run ?? '').trim() === 'bash scripts/ci-install-machine.sh start');
  assert.ok(client >= 0, 'the action sets the client');
  assert.ok(client < start, 'before the machine starts, so no pull of the job sends a credential');
});

// A failed proof prints what the daemon hid: each endpoint it moved past, with that endpoint's own error.
test('pulls prints the daemon\'s endpoint errors and is no failure without a machine', () => withDocker(({ call, calls }) => {
  const out = call('pulls');
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, '', 'a machine with no log prints nothing');
  assert.deepEqual(calls(), ['logs install-docker']);
}));

test('pulls keeps only the lines where the daemon moved past an endpoint or failed a pull, the mirror\'s own error among them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'install-pulls-'));
  // The lines run 49900256305's machine wrote (#3576), around ones the filter leaves out.
  const mirror = 'level=info msg="Attempting next endpoint for pull after error: Get \\"https://mirror.gcr.io/v2/library/registry/manifests/sha256:a3d8\\": unauthorized: authentication failed"';
  const hub = 'level=error msg="Handler for POST /v1.51/images/create returned error: unauthorized: incorrect username or password"';
  try {
    writeFileSync(join(dir, 'docker'), `#!/bin/sh\ncat <<'LOG' >&2\nlevel=info msg="Daemon has completed initialization"\n${mirror}\nlevel=info msg="API listen on [::]:2375"\n${hub}\nLOG\n`);
    chmodSync(join(dir, 'docker'), 0o755);
    const out = spawnSync('bash', ['scripts/ci-install-machine.sh', 'pulls'], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } });
    assert.equal(out.status, 0, out.stderr);
    assert.deepEqual(out.stdout.trim().split('\n'), [mirror, hub]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
