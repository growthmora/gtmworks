import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
    'caddy:2@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7',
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
  assert.deepEqual(helpers.map(([, name]) => name), ['node_image', 'alpine_image', 'curl_image', 'registry_image', 'caddy_image']);
  for (const [, , image] of helpers) assert.ok(images.includes(image), `${image} is listed as the lib names it`);
  for (const file of ['scripts/ci-install-check.sh', 'scripts/ci-install-lib.sh']) {
    const code = readFileSync(file, 'utf8').split('\n').filter(line => !/^\s*#/.test(line) && !/^[a-z]+_image='/.test(line)).join('\n');
    assert.doesNotMatch(code, /\b(alpine:3|node:22\.14|curlimages\/curl:|registry:2|caddy:2)/, `${file} runs each helper by its pinned name`);
  }
});

// A stand-in `docker` that writes each call on a line of its own and answers `info` once the machine has been started.
// A pull of an image named in `refusePull` is refused that many times first, as Docker Hub refused every install area's
// pulls on run 49889974857 (#3566). A stand-in `sleep` writes each wait, so the retries' waits cost the test nothing.
function withDocker(body, { failMirror = false, failLoad = '', refusePull = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'install-machine-'));
  try {
    writeFileSync(join(dir, 'sleep'), `#!/bin/sh\nprintf '%s\\n' "$1" >> "${dir}/sleeps"\n`);
    chmodSync(join(dir, 'sleep'), 0o755);
    writeFileSync(join(dir, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >> "${dir}/calls"
${Object.entries(refusePull).map(([image, times]) => `case "$*" in *' pull -q ${image}')
  n=$(grep -c -x -F -- "$*" "${dir}/calls"); [ "$n" -gt ${times} ] || { echo 'toomanyrequests: too many failed login attempts' >&2; exit 1; };;
esac`).join('\n')}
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
    const lines = file => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8').trim().split('\n') : []);
    return body({ call, calls: () => lines('calls'), sleeps: () => lines('sleeps') });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const machineImage = 'docker:28.5.1-dind@sha256:ea9d20492ca1caaaba78e68453433895d256173c79281756e88b745647fcbcfd';
const machineRun = image => new RegExp(`^run -d --privileged --name install-docker -e DOCKER_TLS_CERTDIR= -p 127\\.0\\.0\\.1:2375:2375 -v \\S+ ${image.replace(/[.]/g, '\\.')} --registry-mirror=https://mirror\\.gcr\\.io --debug$`);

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

// Every install area failed on run 49889974857 within the same minute (#3566): the machine pulled each image once, the
// first time a `docker run` or `compose up` named it, and Docker Hub refused every anonymous pull while the mirror served
// none either. The runs before and after it passed. `pull` fetches every Docker Hub image the proof runs before the area
// starts, each tried again over minutes, so an incident of a minute fails no area.
const listed = run('images').stdout.trim().split('\n');
const fromDockerHub = listed.filter(image => !/^[a-z0-9.-]+\.[a-z]+(:\d+)?\//.test(image));
const node = 'node:22.14.0-alpine3.21@sha256:9bef0ef1e268f60627da9ba7d7605e8831d5b56ad07487d24d1aa386336d1944';

test('pull fetches every Docker Hub image the proof runs onto the machine, and no other', () => withDocker(({ call, calls }) => {
  const out = call('pull');
  assert.equal(out.status, 0, out.stderr);
  assert.ok(fromDockerHub.includes(node) && fromDockerHub.length > 5, 'the list is the proof\'s images');
  assert.deepEqual(calls().sort(), fromDockerHub.map(image => `--host tcp://127.0.0.1:2375 pull -q ${image}`).sort());
}));

test('pull tries a refused image again, waiting longer each time, and passes once a try gets it', () => withDocker(({ call, calls, sleeps }) => {
  const out = call('pull');
  assert.equal(out.status, 0, out.stderr);
  assert.equal(calls().filter(line => line.endsWith(` pull -q ${node}`)).length, 4, 'three refusals, then the image');
  const waits = sleeps().map(Number);
  assert.equal(waits.length, 3, 'one wait before each try again');
  assert.ok(waits.every((wait, i) => i === 0 || wait > waits[i - 1]), 'each wait is longer than the one before');
}, { refusePull: { [node]: 3 } }));

test('pull fails naming the image no try got, after every try, and still fetches the others', () => withDocker(({ call, calls, sleeps }) => {
  const out = call('pull');
  assert.notEqual(out.status, 0, 'an image the machine never got fails the step');
  assert.match(out.stderr, new RegExp(`install check failed: pull ${node.replace(/[.]/g, '\\.')}`));
  assert.equal(calls().filter(line => line.endsWith(` pull -q ${node}`)).length, 6, 'the first try and five more');
  // The daemon runs with --debug, so the machine's own lines about that image say what the mirror answered.
  assert.ok(calls().includes('logs install-docker'), 'the machine\'s log is read for that image');
  // Minutes, so the try after the last wait falls after an incident like run 49889974857's.
  assert.ok(sleeps().map(Number).reduce((a, b) => a + b, 0) >= 180, 'its waits add up to three minutes or more');
  for (const image of fromDockerHub.filter(image => image !== node)) {
    assert.ok(calls().includes(`--host tcp://127.0.0.1:2375 pull -q ${image}`), `${image} is still pulled`);
  }
}, { refusePull: { [node]: 99 } }));
