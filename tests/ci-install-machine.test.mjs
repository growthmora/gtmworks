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
    'supabase/postgres:17.12.0.013@sha256:1609fec2bcbc10119c7d67684ac7f8e673c32eab4abdf04e3603bb6cfe844138',
    'nginx:1.30.9-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce',
    'nousresearch/hermes-agent:v1.1.0@sha256:33935c28e77a282086c6e976adb9887221b846fa7f8ef775a93b8b5d47f0c84e',
    'alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab',
    'node:22.14.0-alpine3.21@sha256:9bef0ef1e268f60627da9ba7d7605e8831d5b56ad07487d24d1aa386336d1944',
    'curlimages/curl:8.12.1@sha256:94e9e444bcba979c2ea12e27ae39bee4cd10bc7041a472c4727a558e213744e6',
    'registry:2.8.3@sha256:a3d8aaa63ed8681a604f1dea0aa03f100d5895b6a58ace528858a7b332415373',
    'caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7',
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
// The installer's and the gtmworks command's own helpers are pinned too (#3186): no tag is let through. The proxy
// area's HTTPS proxy is one of the helpers (#3598): it ran as `caddy:2`, off the list, by whatever bytes answered.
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
// The daemon falls back to Docker Hub when the mirror answers that it cannot serve an image, not after a timeout (`fill`, #3654).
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

// #3571: on run 49889974857 every install area failed on its first helper pull, the runner's Docker client sending
// Docker Hub an account it refused ("incorrect username or password", then "too many failed login attempts"), and the
// mirror, handed the same account, refused it too ("authentication failed"), so no pull reached a registry. The machine is
// isolated and every image it pulls is public: its client holds no account, so the mirror serves and Docker Hub answers
// as it does anyone.
test('client gives the machine\'s Docker client a configuration with no account, for the job\'s environment', () => {
  const temp = mkdtempSync(join(tmpdir(), 'install-client-'));
  try {
    const client = () => spawnSync('bash', ['scripts/ci-install-machine.sh', 'client'], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: temp, HOME: '/home/runner' } });
    // No account, credential store or helper; only the runner's own plugin folder, so its `docker compose` stays found.
    const accountFree = { cliPluginsExtraDirs: ['/home/runner/.docker/cli-plugins'] };
    const out = client();
    assert.equal(out.status, 0, out.stderr);
    const dir = join(temp, 'install-docker-config');
    assert.equal(out.stdout, `DOCKER_CONFIG=${dir}\n`, 'one line for $GITHUB_ENV');
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')), accountFree);
    // A second run, on a reused runner, still leaves no account behind.
    writeFileSync(join(dir, 'config.json'), JSON.stringify({ auths: { 'https://index.docker.io/v1/': { auth: 'eDp5' } } }));
    assert.equal(client().status, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')), accountFree);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

// `./ci.sh install` pulls on the host each image its machine lacks (#3624): a cloud session's anonymous pulls from
// Docker Hub hit its rate limit, so a Docker Hub image is read through mirror.gcr.io by the same reference, then tagged
// under the name the install runs it by; Docker Hub answers only what the mirror cannot serve. Another registry's image
// never goes to the mirror, which mirrors Docker Hub alone.
function pulls(images, { refuse = [], present = [], digestBlind = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'install-pull-'));
  try {
    writeFileSync(join(dir, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >> "${dir}/calls"
case "$*" in
  'image inspect '*) case " ${present.join(' ')} " in *" $3 "*) exit 0;; esac
    # A tag makes the image found by its digest too, as Docker's containerd image store does, unless digestBlind.
    ${digestBlind ? '' : `grep -qxF -- "\${3%@*}" "${dir}/tagged" 2> /dev/null && exit 0`}
    exit 1;;
  'tag '*) echo "$3" >> "${dir}/tagged";;
  ${refuse.map(image => `'pull -q ${image}'`).join('|') || "'never'"}) echo 'manifest unknown' >&2; exit 1;;
esac
`);
    chmodSync(join(dir, 'docker'), 0o755);
    const out = spawnSync('bash', ['scripts/ci-install-machine.sh', 'pull', ...images], {
      encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    });
    const calls = existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [];
    return { out, calls: calls.filter(line => !line.startsWith('image inspect ')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const postgres = 'supabase/postgres:17.12.0.013@sha256:1609fec2bcbc10119c7d67684ac7f8e673c32eab4abdf04e3603bb6cfe844138';
const alpine = 'alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab';
const playwright = 'mcr.microsoft.com/playwright:v1.64.1-noble';

test('pull reads a missing Docker Hub image through mirror.gcr.io by the same reference and tags it back under the install\'s name', () => {
  const { out, calls } = pulls([postgres, alpine]);
  assert.equal(out.status, 0, out.stderr);
  // A digest cannot be a tag's target: the tag is the reference without it, and Docker then finds the image by both.
  assert.deepEqual(calls, [
    `pull -q mirror.gcr.io/${postgres}`, `tag mirror.gcr.io/${postgres} supabase/postgres:17.12.0.013`, `tag ${postgres} supabase/postgres:17.12.0.013`,
    `pull -q mirror.gcr.io/library/${alpine}`, `tag mirror.gcr.io/library/${alpine} alpine:3.21`, `tag ${alpine} alpine:3.21`,
  ]);
});

test('pull falls back to Docker Hub by the same reference when the mirror refuses an image', () => {
  const { out, calls } = pulls([postgres], { refuse: [`mirror.gcr.io/${postgres}`] });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(calls, [`pull -q mirror.gcr.io/${postgres}`, `pull -q ${postgres}`]);
});

test('pull fails when neither the mirror nor Docker Hub serves an image', () => {
  const { out } = pulls([postgres], { refuse: [`mirror.gcr.io/${postgres}`, postgres] });
  assert.notEqual(out.status, 0);
});

test('pull never sends another registry\'s image to the mirror, and pulls nothing the host already has', () => {
  const { out, calls } = pulls([playwright, alpine, 'docker.io/library/nginx:1.28.0-alpine'], { present: [alpine] });
  assert.equal(out.status, 0, out.stderr);
  // The image already here is pointed at under its tag, which is what the machine is handed (#3641).
  assert.deepEqual(calls, [
    `pull -q ${playwright}`,
    `tag ${alpine} alpine:3.21`,
    'pull -q mirror.gcr.io/library/nginx:1.28.0-alpine', 'tag mirror.gcr.io/library/nginx:1.28.0-alpine docker.io/library/nginx:1.28.0-alpine',
  ]);
});

// #3636: a classic image store finds the tagged mirror image by its tag but not by the Docker Hub digest (its digest is
// the mirror's), so asking Docker Hub for it spent one anonymous Hub pull per pinned image, the limit the mirror is there
// to spare. `pull` prints instead, for each image, the reference to save: the one given when it resolves on this host,
// or the tag the mirror's image was given, which a save carries into the machine under the install's name.
test('pull asks Docker Hub nothing after the mirror served an image a classic image store cannot find by its digest, and prints its tag to save', () => {
  const { out, calls } = pulls([alpine], { digestBlind: true });
  assert.equal(out.status, 0, out.stderr);
  assert.deepEqual(calls, [`pull -q mirror.gcr.io/library/${alpine}`, `tag mirror.gcr.io/library/${alpine} alpine:3.21`]);
  assert.equal(out.stdout, 'alpine:3.21\n');
});

// #3641: a save by a digest carries no name, so the lane's machine loaded each pinned image untagged and pulled its
// `name:tag@digest` from Docker Hub again. Saved by its tag, pointed at that digest here, the machine's containerd image
// store keeps the image's index digest and finds it by the install's reference.
test('pull prints, in order, the reference to save for each image: a pinned one by its tag, pointed at its digest, any other as given', () => {
  const { out, calls } = pulls([playwright, alpine, postgres], { present: [alpine], refuse: [`mirror.gcr.io/${postgres}`] });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(out.stdout, [playwright, 'alpine:3.21', 'supabase/postgres:17.12.0.013', ''].join('\n'));
  assert.ok(calls.includes(`tag ${alpine} alpine:3.21`), 'the tag names the pinned digest before it is saved');
  // A bare `name@digest` has no tag to save it by, and is printed as given.
  const bare = 'example/tool@sha256:' + 'a'.repeat(64);
  const untagged = pulls([bare], { present: [bare] });
  assert.equal(untagged.out.stdout, `${bare}\n`);
  assert.deepEqual(untagged.calls, []);
});

// #3654: on run 50019470326 the install-previous-archive and install-update areas failed in the same second, each
// machine's `docker compose up` asking mirror.gcr.io for the gateway's nginx and its token request timing out after
// 15 s. Docker 28 falls back from a mirror to Docker Hub only on an answer, never on a timeout (moby
// distribution/errors.go, continueOnError), so the pull failed the area. `fill` pulls each Docker Hub image the proof
// pulls on the machine once it starts, each tried again after a wait when a pull fails, so a mirror that does not answer
// for a moment fails no area; the proof then finds each image already there.
function fills({ failures = {}, waits = '0' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'install-fill-'));
  try {
    // Each image named in `failures` fails that many pulls, then is served.
    writeFileSync(join(dir, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >> "${dir}/calls"
case "$*" in
${Object.entries(failures).map(([image, n]) => `  *' pull -q ${image}')
    echo x >> "${dir}/tries-${n}-$(printf '%s' '${image}' | cksum | cut -d' ' -f1)"
    [ "$(wc -l < "${dir}/tries-${n}-$(printf '%s' '${image}' | cksum | cut -d' ' -f1)")" -gt ${n} ] && exit 0
    echo 'context deadline exceeded' >&2; exit 1;;`).join('\n')}
esac
`);
    chmodSync(join(dir, 'docker'), 0o755);
    const out = spawnSync('bash', ['scripts/ci-install-machine.sh', 'fill'], {
      encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, INSTALL_PULL_WAITS: waits },
    });
    const calls = existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [];
    return { out, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const nginx = 'nginx:1.30.9-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce';

test('fill pulls on the machine each Docker Hub image the proof pulls, by the reference the install names, and no other registry\'s', () => {
  const { out, calls } = fills();
  assert.equal(out.status, 0, out.stderr);
  const dockerHub = run('images').stdout.trim().split('\n').filter(image => !/^(mcr\.microsoft\.com|ghcr\.io)\//.test(image));
  const pulls = calls.filter(line => line.includes(' pull -q '));
  assert.deepEqual(pulls.sort(), dockerHub.map(image => `--host tcp://127.0.0.1:2375 pull -q ${image}`).sort());
  // The fixed older releases' install.sh runs `alpine:3.21` and `node:22.14.0-alpine3.21` by tag alone: each pinned image
  // is found by its tag too, so they pull nothing through the mirror either.
  const tags = calls.filter(line => line.includes(' tag '));
  assert.deepEqual(tags.sort(), dockerHub.map(image => `--host tcp://127.0.0.1:2375 tag ${image} ${image.split('@')[0]}`).sort());
});

test('fill pulls an image again after a pull the mirror left unanswered, and the machine is filled', () => {
  const { out, calls } = fills({ failures: { [nginx]: 2 }, waits: '0 0' });
  assert.equal(out.status, 0, out.stderr);
  assert.equal(calls.filter(line => line.endsWith(` pull -q ${nginx}`)).length, 3, 'two failed pulls, then the one served');
});

test('fill fails, naming the image, when every try of its pull fails', () => {
  const { out, calls } = fills({ failures: { [nginx]: 9 }, waits: '0 0' });
  assert.notEqual(out.status, 0);
  assert.match(out.stderr, new RegExp(`install check failed: the machine could not pull ${nginx.replace(/[.]/g, '\\.')}`));
  assert.equal(calls.filter(line => line.endsWith(` pull -q ${nginx}`)).length, 3, 'one try and one more after each wait');
  assert.ok(!calls.some(line => line.includes(` tag ${nginx} `)), 'an image never pulled is not tagged');
  assert.ok(calls.some(line => line.endsWith(` pull -q ${postgres}`)), 'the other images are still pulled');
});
