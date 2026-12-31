#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { apps } from '../lib/app-catalogue.mjs';
import { workSandboxBase } from '../lib/work-sandbox-image.mjs';

// The work sandbox image's own acceptance check (#392). Given a built image, it proves in a container of that image what
// an install owner and an Agent will see:
//   - ffmpeg, Chromium, Node and Python run as the ordinary user and report a version;
//   - a virtual environment, as uvx makes for a Python command server, imports the image's sitecustomize, which is what
//     puts that server's own http.client HTTPS connections through the Company's exit (#2252);
//   - a card that uvx starts runs on the image's Python, and so with that sitecustomize, once uv has downloaded a Python of
//     its own, which it would prefer (#5145);
//   - the program every ready App card starts is at the path the card names, on a home where nobody put anything (#4833);
//   - a page with a line of Arabic, drawn by the image's Chromium, uses an installed Arabic font, joins its letters, has
//     no empty box, and its width is the expected one; the page is captured as a PNG;
//   - ffmpeg writes a short video with Arabic burned in, and its duration reads back as the expected one;
//   - the base image is the pinned one (the built image's layers start with the base's);
//   - no private key, no authorized key and no token is in the image's files or its environment;
//   - the only service that listens is the sshd the Engine's `ssh` backend needs, and it takes a key and no password;
//   - a login the way the Engine opens one starts in the profile's own folder in the work folder, made before the
//     Engine's command needs it (#393);
//   - a command or a command server whose ssh session ends is ended with it, child processes included, and what a finished
//     command left in the background keeps running (sandbox/work-shell);
//   - thirty commands at once over the one connection the Engine shares between a Company's Agents, forty connections
//     opened together, and a connection after thirty that were given up half way, are each taken (sandbox/sshd_config);
//   - a Word file and a sheet with Arabic become PDFs, the sheet's formula worked out, whose text and pages are read back,
//     and a 7z is opened: what an Agent cannot install for itself;
//   - a program an Agent installs for itself is found by its name in the same chat, and by a command that is no login;
//   - the Python libraries Hermes tells an Agent it has (sandbox/requirements.txt) are the versions and wheels of the
//     pinned Engine's own uv.lock and are there at those versions, the office and PDF Skills' own checks pass, a sheet, a
//     Word file and a deck are made and read back, and a version an Agent installs for itself is the one it gets;
//   - a browser an Agent starts from its terminal opens on the Agent's own Screen, with the folder of sign-ins the Screen's
//     Browser button uses (sandbox/chromium), and not on another Agent's;
//   - the Screen's browser opens with its sign-ins after the container it was left open in was replaced;
//   - the image's size on disk is printed, for the README's Install section.
// The install job calls this after it builds the image. Nothing of the image's is left behind, unless --keep is given.
//   node scripts/check-work-sandbox.mjs --image <name:tag>

const { values } = parseArgs({ options: { image: { type: 'string', short: 'i' }, keep: { type: 'boolean', default: false } } });
const image = values.image;
if (!image) {
  console.error('usage: node scripts/check-work-sandbox.mjs --image <image:tag>');
  process.exit(2);
}

// The work user the base image ships and this build keeps, and the port its sshd listens on (the Engine's backend is
// pinned to it). The expected drawing was measured on fonts-noto-core at 48px; a font update may move it a little.
const user = 'pn';
const sshPort = 2222;
const expected = { font: 'Noto Naskh Arabic', width: 211.63, widthTolerance: 0.03, seconds: 2 };

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const name = `gtmworks-work-sandbox-check-${process.pid}`;
const temp = mkdtempSync(join(tmpdir(), 'gtmworks-work-sandbox-'));
let running = false;

/** Runs docker and fails with its answer, as an install owner would see it. */
function docker(args, { input, allowFailure = false } = {}) {
  const result = spawnSync('docker', args, { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) throw new Error(`docker ${args.slice(0, 3).join(' ')}: ${(result.stderr || result.stdout || '').trim()}`);
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** Runs one shell command inside the running container, as the ordinary user unless another is named. */
const inside = (script, { as = user, allowFailure = false, input } = {}) => docker(['exec', '--user', as, '--interactive', name, 'sh', '-c', script], { input, allowFailure });

function say(label, value) {
  console.log(`${label}: ${value}`);
}

/** The sentence a failed check ends on, so a person reads what is wrong, not a stack trace. */
class Failed extends Error {}

try {
  say('work sandbox image', image);

  // The pin: the build file names one base image by tag and digest, and the built image's layers start with the base's.
  const base = workSandboxBase();
  if (docker(['image', 'inspect', base], { allowFailure: true }).status !== 0) {
    say('base', `${base} (pulling it to compare the bytes)`);
    docker(['pull', base]);
  }
  const layers = reference => JSON.parse(docker(['image', 'inspect', '--format', '{{json .RootFS.Layers}}', reference]).stdout);
  const baseLayers = layers(base);
  const imageLayers = layers(image);
  if (imageLayers.length < baseLayers.length || baseLayers.some((layer, at) => imageLayers[at] !== layer)) {
    throw new Failed(`the image's layers do not start with the pinned base's: build it from ${base}`);
  }
  say('base', base);

  // A throwaway keypair only to start the container and try the login; it never enters the image.
  const key = join(temp, 'id');
  const keygen = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'work-sandbox-check', '-f', key], { encoding: 'utf8' });
  if (keygen.error || keygen.status !== 0) throw new Failed(`ssh-keygen is needed to start the container and try the login: ${keygen.error?.message ?? keygen.stderr}`);
  docker(['run', '--detach', '--name', name, '--env', `SSH_AUTHORIZED_KEY=${readFileSync(`${key}.pub`, 'utf8').trim()}`, image]);
  running = true;
  let listening = false;
  for (let attempt = 0; attempt < 150 && !listening; attempt++) {
    const probe = inside('ss -ltn', { allowFailure: true });
    if (probe.status === 0) listening = probe.stdout.includes(`:${sshPort}`);
    else if (/is not running/.test(probe.stderr)) throw new Failed(`the container stopped: ${docker(['logs', name], { allowFailure: true }).stderr.trim() || 'it logged nothing'}`);
    else throw new Failed(`the container cannot run \`ss -ltn\`: ${probe.stderr.trim()}`);
    if (!listening) await sleep(200);
  }
  if (!listening) throw new Failed(`sshd did not listen on ${sshPort} within 30 s; its log says: ${docker(['logs', name], { allowFailure: true }).stderr.trim()}`);

  // Criterion: the ordinary user, and the four tools each running and reporting a version.
  const who = inside('id -un; id -u').stdout.trim().split('\n');
  if (who[0] !== user || who[1] === '0') throw new Failed(`the container runs as ${who[0]} (uid ${who[1]}), not the ordinary user ${user}`);
  const versions = inside([
    "ffmpeg -version | head -n 1",
    'chromium --version',
    'node --version',
    'python3 --version',
  ].join('\n')).stdout.trim().split('\n');
  const [ffmpeg, chromium, node, python] = versions;
  if (!/^ffmpeg version \d+\.\d+/.test(ffmpeg)) throw new Failed(`ffmpeg did not report a version: ${ffmpeg}`);
  if (!/^\S.* \d+(\.\d+){2,}/.test(chromium)) throw new Failed(`Chromium did not report a version: ${chromium}`);
  if (!/^v\d+\.\d+\.\d+/.test(node)) throw new Failed(`Node did not report a version: ${node}`);
  if (!/^Python \d+\.\d+\.\d+/.test(python)) throw new Failed(`Python did not report a version: ${python}`);
  say('user', `${who[0]} (uid ${who[1]})`);
  say('ffmpeg', ffmpeg);
  say('chromium', chromium);
  say('node', node);
  say('python', python);

  // Criterion: a virtual environment imports the image's sitecustomize, which is what makes a Python command server
  // reach the exit as Node's servers do (#2252). It has to sit in the standard library the Python itself reports,
  // because that is the folder a venv, as uvx makes one, keeps on its path.
  const customize = inside([
    'mkdir -p /tmp/check',
    'uv venv --quiet /tmp/check/venv',
    '/tmp/check/venv/bin/python -c "import sitecustomize, sysconfig; print(sitecustomize.__file__); print(sysconfig.get_path(\'stdlib\'))"',
  ].join('\n')).stdout.trim().split('\n');
  if (customize.at(-2) !== `${customize.at(-1)}/sitecustomize.py`) {
    throw new Failed(`a uv virtual environment imports ${customize.at(-2) ?? 'no sitecustomize'}, not the image's ${customize.at(-1)}/sitecustomize.py: a Python command server's HTTPS connection would still fail at the exit`);
  }
  say('python proxy', `sitecustomize imported in a uv virtual environment (${customize.at(-2)})`);

  // Criterion: the program each ready App card starts, run by the very path the card names (#4833). `env` starts the first of
  // its arguments that sets no variable.
  const started = apps.filter(app => app.preset).map(({ name: card, preset }) => ({ card, program: preset.command === 'env' ? preset.args.find(argument => !argument.includes('=')) : preset.command }));
  for (const { card, program } of started) {
    const ran = inside(`'${program}' --version`, { allowFailure: true });
    if (ran.status !== 0) throw new Failed(`the ${card} card starts ${program}, which this image does not run: ${(ran.stderr || ran.stdout).trim()}`);
  }
  say('app cards', started.map(({ card, program }) => `${card} (${program})`).join(', '));

  // Criterion: the cards uvx starts, by the very command and arguments they fill in, once an Agent's work has made uv download
  // a Python (#5145): uv prefers its own over the image's, and its own has no sitecustomize, so the App lists its tools and
  // reaches nothing. In a container of its own, as uv downloads here with no exit beside it: it goes out as this check does,
  // through the machine's proxy and certificates where it has them. `--help` ends each server before it calls anyone.
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || '';
  const roots = process.env.SSL_CERT_FILE ? readFileSync(process.env.SSL_CERT_FILE) : '';
  const byUvx = apps.filter(({ preset }) => preset && [preset.command, ...preset.args].some(word => word.endsWith('/uvx')));
  if (!byUvx.length) throw new Failed('no ready App card starts uvx, so nothing shows which Python one runs on');
  const quoted = words => words.map(word => `'${word.replaceAll("'", `'\\''`)}'`).join(' ');
  const pythons = docker(['run', '--rm', '--interactive', ...(proxy ? ['--network', 'host'] : []), '--env', 'HTTP_PROXY=', '--env', 'http_proxy=',
    '--env', `HTTPS_PROXY=${proxy}`, '--env', `https_proxy=${proxy}`, '--entrypoint', 'sh', image, '-c', [
      'cat > /tmp/roots.pem; if [ -s /tmp/roots.pem ]; then export SSL_CERT_FILE=/tmp/roots.pem; fi',
      'uv python install --quiet 3.11 || exit 1',
      'echo "uv $(uv python find)"',
      'own=$(/usr/local/bin/python3 -c "import sysconfig; print(sysconfig.get_path(\'stdlib\'))")/sitecustomize.py',
      ...byUvx.map(({ key, preset }) => `PYTHONVERBOSE=1 ${quoted([preset.command, ...preset.args, '--help'])} > /tmp/${key}.log 2>&1 < /dev/null || { tail -n 5 /tmp/${key}.log >&2; exit 1; }
if grep -qF "$own" /tmp/${key}.log; then echo "${key} image"; else echo "${key} $(grep -m 1 '^Python 3' /tmp/${key}.log)"; fi`),
    ].join('\n')], { input: roots }).stdout.trim().split('\n');
  if (!/^uv \S+\/uv\/python\//.test(pythons[0])) throw new Failed(`uv does not prefer the Python it downloaded, so this proves nothing: ${pythons[0]}`);
  const strays = byUvx.map(({ key }) => key).filter(key => !pythons.includes(`${key} image`));
  if (strays.length) throw new Failed(`once uv has a Python of its own, a card runs on it, without the image's sitecustomize, and cannot reach its service: ${pythons.filter(line => strays.includes(line.split(' ')[0])).join('; ')}`);
  say('cards uvx starts', `${byUvx.map(({ name: card }) => card).join(', ')}: on the image's Python, with ${pythons[0].slice(3)} there too`);

  // Criterion: an Arabic line, drawn by this Chromium in an installed Arabic font, joined, with the expected width and
  // captured as an image.
  inside('mkdir -p /tmp/check');
  for (const fixture of ['arabic.html', 'arabic.mjs', 'measure-arabic.mjs']) inside(`cat > /tmp/check/${fixture}`, { input: readFileSync(`sandbox/check/${fixture}`, 'utf8') });
  const drawing = inside('node /tmp/check/arabic.mjs').stdout.trim().split('\n').pop();
  let arabic;
  try {
    arabic = JSON.parse(drawing);
  } catch {
    throw new Failed(`Chromium drew no answer for the Arabic page: ${drawing}`);
  }
  const [drawn] = arabic.fonts ?? [];
  const letters = [...arabic.text].filter(letter => letter !== ' ').length;
  if (arabic.fonts?.length !== 1 || drawn.familyName !== expected.font) {
    throw new Failed(`the Arabic line is drawn in ${(arabic.fonts ?? []).map(font => font.familyName).join(', ') || 'no font'}, not ${expected.font}: Arabic fonts are missing from the image`);
  }
  if (drawn.glyphCount < letters) throw new Failed(`only ${drawn.glyphCount} glyphs drew for ${letters} letters, so some are empty boxes`);
  const allowed = expected.width * expected.widthTolerance;
  if (Math.abs(arabic.width - expected.width) > allowed) {
    throw new Failed(`the Arabic line is ${arabic.width.toFixed(2)} px wide, not ${expected.width} ± ${(expected.widthTolerance * 100).toFixed(0)}%: the font or its shaping changed`);
  }
  if (arabic.width >= arabic.unjoined * 0.85) {
    throw new Failed(`the Arabic line is ${arabic.width.toFixed(2)} px wide beside ${arabic.unjoined.toFixed(2)} px for its letters apart: the letters are not joined`);
  }
  const screenshot = join(temp, 'arabic.png');
  docker(['cp', `${name}:/tmp/check/arabic.png`, screenshot]);
  const png = readFileSync(screenshot);
  if (png.subarray(1, 4).toString() !== 'PNG' || statSync(screenshot).size < 5000) throw new Failed(`the Arabic page was not captured: ${screenshot}`);
  say('arabic', `${drawn.familyName} (${drawn.postScriptName}), ${drawn.glyphCount} glyphs, ${arabic.width.toFixed(2)} px wide (expected ${expected.width} ± ${(expected.widthTolerance * 100).toFixed(0)}%), joined`);
  say('arabic screenshot', `PNG, ${statSync(screenshot).size} bytes`);

  // Criterion: a short video with Arabic burned in, and its duration read back.
  const video = inside([
    "font=$(fc-match -f '%{file}' 'Noto Naskh Arabic')",
    '[ -f "$font" ] || { echo "no Arabic font file" >&2; exit 1; }',
    "ffmpeg -nostdin -hide_banner -loglevel error -f lavfi -i color=c=white:s=480x160:d=2 -vf \"drawtext=fontfile=$font:text='مرحبا بالعالم':fontsize=44:fontcolor=black:x=24:y=55\" -c:v libx264 -pix_fmt yuv420p -y /tmp/check/arabic.mp4",
    'ffmpeg -nostdin -hide_banner -loglevel error -f lavfi -i color=c=white:s=480x160:d=2 -c:v libx264 -pix_fmt yuv420p -y /tmp/check/plain.mp4',
    'ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 /tmp/check/arabic.mp4',
    'stat -c %s /tmp/check/arabic.mp4 /tmp/check/plain.mp4',
    "fc-match -f '%{family}\\n' 'Noto Naskh Arabic'",
  ].join('\n')).stdout.trim().split('\n');
  const seconds = Number(video[0]);
  const [arabicBytes, plainBytes] = video.slice(1, 3).map(Number);
  if (!(Math.abs(seconds - expected.seconds) < 0.2)) throw new Failed(`the video is ${video[0]} s long, not ${expected.seconds} s`);
  if (!(arabicBytes > plainBytes && arabicBytes > 1000)) throw new Failed(`the video with Arabic is ${arabicBytes} bytes beside ${plainBytes} with no text: nothing was drawn`);
  say('ffmpeg video', `${seconds.toFixed(3)} s, ${arabicBytes} bytes with Arabic burned in (${plainBytes} bytes with no text), font ${video[3]}`);

  // Criterion: the image's files and environment hold no secret and no key. A file is a key only when ssh-keygen can read
  // it, so a document that shows the words of a header is not one.
  const environment = JSON.parse(docker(['image', 'inspect', '--format', '{{json .Config.Env}}', image]).stdout);
  const tokenShapes = /AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-|sk-ant-|-----BEGIN [A-Z ]*PRIVATE KEY-----|service_role/;
  const leaked = environment.filter(entry => tokenShapes.test(entry.split('=').slice(1).join('=')));
  if (leaked.length) throw new Failed(`the image's environment holds a credential: ${leaked.map(entry => entry.split('=')[0]).join(', ')}`);
  const scan = String.raw`
found=0
for file in $(grep -rIl --binary-files=without-match -E '-----BEGIN ([A-Z]+ )*PRIVATE KEY-----' / --exclude-dir=proc --exclude-dir=sys --exclude-dir=dev --exclude-dir=run 2>/dev/null); do
  if ssh-keygen -y -f "$file" > /dev/null 2>&1; then echo "private key: $file"; found=1; fi
done
for file in $(find /etc /root /home /work /opt/cua-driver /usr/local/bin /usr/local/sbin -xdev -type f \( -name authorized_keys -o -name 'id_*' -o -name 'ssh_host_*' \) 2>/dev/null); do
  echo "key file: $file"; found=1
done
for file in $(find /etc /root /home /work /opt/cua-driver /usr/local/bin /usr/local/sbin -xdev -type f \( -name '*.pem' -o -name '*.key' \) 2>/dev/null); do
  if ssh-keygen -y -f "$file" > /dev/null 2>&1; then echo "private key: $file"; found=1; fi
done
for file in $(grep -rIl --binary-files=without-match -E 'AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|sk-ant-[A-Za-z0-9_-]{20,}' /etc /root /home /work /opt/cua-driver /usr/local/bin /usr/local/sbin 2>/dev/null); do
  echo "token: $file"; found=1
done
echo "secrets=$found"
`;
  const found = docker(['run', '--rm', '--user', '0', '--entrypoint', 'sh', image, '-c', scan]).stdout.trim().split('\n');
  const secrets = found.filter(line => /^(private key|key file|token):/.test(line));
  if (secrets.length || found.at(-1) !== 'secrets=0') throw new Failed(`the image holds a secret or a key: ${secrets.join(', ') || found.at(-1)}`);
  say('secrets', 'none in the image\'s files or environment (the host key is made at start, the public key arrives at run time)');

  // Criterion: nothing listens but the sshd the Engine's `ssh` backend needs, and it takes a key and no password.
  const listeningPorts = [...new Set(inside('ss -ltn').stdout.split('\n').map(line => line.match(/\s(?:\S*):(\d+)\s+\S*:\*/)?.[1]).filter(Boolean).map(Number))].sort((a, b) => a - b);
  if (listeningPorts.length !== 1 || listeningPorts[0] !== sshPort) throw new Failed(`the image listens on ${listeningPorts.join(', ') || 'no port'}; only the Engine's sshd (${sshPort}) should listen`);
  const config = inside('/usr/sbin/sshd -T').stdout;
  for (const setting of ['passwordauthentication no', 'kbdinteractiveauthentication no', 'pubkeyauthentication yes', 'permitrootlogin no']) {
    if (!config.split('\n').includes(setting)) throw new Failed(`sshd's effective configuration does not hold "${setting}"`);
  }
  // A command MCP server's keys (#1021, ADR 0061) and a Skill's own (ADR 0114) reach the sandbox by name: a value sent that
  // way arrives in the session's environment, never in the command, and takes the place of nothing the sandbox sets itself.
  inside('cat > /tmp/check/id && chmod 600 /tmp/check/id', { input: readFileSync(key) });
  const login = inside(`ssh -i /tmp/check/id -p ${sshPort} -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ${user}@127.0.0.1 'id -un'`, { allowFailure: true });
  if (login.status !== 0 || login.stdout.trim() !== user) throw new Failed(`the key that arrived at run time does not log in: ${(login.stderr || login.stdout).trim()}`);
  const names = ['GTMW_KEY_PROOF', 'TENOR_API_KEY', 'HTTP_PROXY', 'HOME', 'PATH'];
  const sent = inside(`GTMW_KEY_PROOF=accepted TENOR_API_KEY=too HTTP_PROXY=no HOME=/no ssh -i /tmp/check/id -p ${sshPort} -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ${names.map(name => `-o SendEnv=${name}`).join(' ')} ${user}@127.0.0.1 'printenv ${names.slice(0, 4).join(' ')}'`, { allowFailure: true });
  if (sent.status !== 0 || sent.stdout.trim() !== 'accepted\ntoo\nhttp://exit:3128\n/home/pn') throw new Failed(`sshd does not pass a key by name, or lets one take the place of its own settings: ${(sent.stderr || sent.stdout).trim()}`);
  const password = inside(`ssh -p ${sshPort} -o PreferredAuthentications=password -o PubkeyAuthentication=no -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null ${user}@127.0.0.1 true`, { allowFailure: true });
  if (password.status === 0 || !/Permission denied/.test(`${password.stderr}${password.stdout}`)) throw new Failed('sshd accepted something other than the key');
  say('ports', `${sshPort} (the Engine's sshd), key login works, password refused`);

  // Criterion: an Agent's start folder is there before the Engine's first command needs it (#393). The Engine's ssh
  // backend opens every command with `builtin cd -- <folder> || exit 126`, and a folder it does not have exits 126, so
  // the login shell makes the profile's own folder in the work folder (sandbox/work-shell).
  inside('cat > /tmp/check/start.sh', { input: `#!/bin/sh\nssh -i /tmp/check/id -p ${sshPort} -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ${user}@127.0.0.1 "bash -c 'builtin cd -- /work/ag-check-profile || exit 126; pwd'"\n` });
  const start = inside('sh /tmp/check/start.sh', { allowFailure: true });
  if (start.status !== 0 || start.stdout.trim() !== '/work/ag-check-profile') {
    throw new Failed(`an Agent's first command does not start in its own folder: ${(start.stderr || start.stdout).trim()}`);
  }
  say('start folder', '/work/ag-check-profile, made before the Engine\'s first command');

  // Criterion: what runs ends with its ssh session (sandbox/work-shell). The Engine ends a command server, and a command it
  // stops or whose time ran out, by ending its ssh client, and sshd signals nothing to a session with no terminal: a server
  // that never stops at the end of its input (`npm exec @delorenj/mcp-server-trello`) used to run for ever, and a stopped
  // command went on to write its files. Each here keeps a child of its own, as `npm exec` does, and that child ignores TERM,
  // so only the KILL that follows ends it. The server has a connection of its own and the command the one the Engine
  // shares, which stays open. A client is ended only after what it runs says it is ready, and the end is polled for, never
  // assumed from elapsed time. What a finished command left in the background is the Agent's on purpose and keeps running.
  // A command's status reaches the Engine, and its text is on its own process's line and this check's client's alone, as
  // the Engine ends the Screen's processes by their text.
  inside('cat > /tmp/check/server.sh', { input: `#!/bin/sh
( trap '' TERM; exec sleep 901 ) &
echo ready
wait
` });
  inside('cat > /tmp/check/orphan.sh', { input: `#!/bin/sh
s="ssh -T -i /tmp/check/id -p ${sshPort} -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ${user}@127.0.0.1"
count() { ps -eo args | grep -c "^sleep $1\\$"; }
$s "builtin cd -- /work/ag-check-profile || exit 126; exec sh /tmp/check/server.sh" > /tmp/check/server.out 2>&1 &
client=$!
tries=0
until grep -q ready /tmp/check/server.out; do
  tries=$((tries + 1))
  [ "$tries" -le 60 ] || { echo "server never ready: $(cat /tmp/check/server.out)"; exit 0; }
  sleep 0.5
done
running=$(count 901)
kill "$client"
c="ssh -T -i /tmp/check/id -p ${sshPort} -o ControlPath=/tmp/check/one -o ControlMaster=auto -o ControlPersist=60 -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ${user}@127.0.0.1"
$c true
$c "bash -c 'builtin cd -- /work/ag-check-profile || exit 126
( trap \"\" TERM; exec sleep 903 ) &
echo ready
wait'" > /tmp/check/command.out 2>&1 &
client=$!
tries=0
until grep -q ready /tmp/check/command.out; do
  tries=$((tries + 1))
  [ "$tries" -le 60 ] || { echo "command never ready: $(cat /tmp/check/command.out)"; exit 0; }
  sleep 0.5
done
running=$running$(count 903)
kill -9 "$client"
status=$($c "bash -c 'builtin cd -- /work/ag-check-profile || exit 126
pgrep -fc text-of-a-command
exit 7'"; echo $?)
$s "bash -c 'builtin cd -- /work/ag-check-profile || exit 126
nohup sleep 902 > /dev/null 2>&1 &
echo started'" > /tmp/check/job.out 2>&1
tries=0
while [ "$(count 901)$(count 903)" != 00 ] && [ "$tries" -lt 60 ]; do tries=$((tries + 1)); sleep 0.5; done
echo "running $running server $(count 901) command $(count 903) background $(count 902) job $(cat /tmp/check/job.out) status" $status
` });
  const orphan = inside('sh /tmp/check/orphan.sh', { allowFailure: true }).stdout.trim();
  if (orphan !== 'running 11 server 0 command 0 background 1 job started status 2 7') {
    throw new Failed(`a command or a command server outlives its ssh session, or a finished command's background job does not: ${orphan}`);
  }
  say('ended session', 'its command and its command server end with it, a child that ignores TERM included; what a finished command left in the background keeps running');

  // Criterion: the Agents of a Company work at the same time (sandbox/sshd_config). The Engine runs every command of theirs
  // over one shared connection; one that sshd refuses runs all the same, on a connection of its own, but ssh writes what
  // happened into the command's own output, where the Engine's file tools read a file's contents. Each command starts on
  // its file and ends only when every one of them has, so all are open at once whatever the machine's speed.
  inside('cat > /tmp/check/many.sh', { input: `#!/bin/bash
o="-i /tmp/check/id -p ${sshPort} -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR"
at=${user}@127.0.0.1
mkdir -p /tmp/check/open /tmp/check/said
ssh $o -o ControlPath=/tmp/check/shared -o ControlMaster=yes -o ControlPersist=60 $at true
for n in $(seq 30); do
  ssh $o -o ControlPath=/tmp/check/shared -o ControlMaster=auto $at "touch /tmp/check/open/$n; for wait in \\$(seq 300); do [ \\$(ls /tmp/check/open | wc -l) -ge 30 ] && break; sleep 0.1; done; echo word" > /tmp/check/said/$n 2>&1 < /dev/null &
done
wait $(jobs -p)
shared=$(cat /tmp/check/said/* | grep -cx word) other=$(cat /tmp/check/said/* | grep -vcx word)
ssh $o -o ControlPath=/tmp/check/shared -O exit $at 2> /dev/null
for n in $(seq 40); do ssh $o $at 'echo word' > /tmp/check/said/$n 2>&1 < /dev/null & done
wait $(jobs -p)
together=$(cat /tmp/check/said/* | grep -cx word)
for n in $(seq 30); do exec 3<> /dev/tcp/127.0.0.1/${sshPort}; read -r -u 3 banner; exec 3>&-; done
sleep 1
echo "shared $shared other $other together $together after $(ssh $o $at 'echo word' 2>&1 < /dev/null)"
` });
  const many = inside('bash /tmp/check/many.sh 2> /dev/null', { allowFailure: true }).stdout.trim();
  if (many !== 'shared 30 other 0 together 40 after word') throw new Failed(`the sandbox refuses the Engine when its Agents work at the same time: ${many}`);
  say('at once', '30 commands on one connection, each answering its own words alone, 40 connections opened together, and none refused after 30 given up');

  // Criterion: the files people send. The Word file is made from a page by the same LibreOffice. The number is one an Arabic
  // line turns round when it is read wrong.
  inside('cat > /tmp/check/invoice.html', { input: '<html dir="rtl" lang="ar"><meta charset="utf-8"><body><p>الإجمالي 1,250.75 جنيه بتاريخ 24/12/2026</p></body></html>' });
  inside('cat > /tmp/check/sales.csv', { input: 'الصنف,السعر,الضعف\nقهوة,315,=B2*2\n' });
  const office = inside([
    'cd /tmp/check',
    'soffice --headless --convert-to docx:"Office Open XML Text" invoice.html > /dev/null 2>&1',
    'soffice --headless --convert-to pdf invoice.docx > /dev/null 2>&1',
    'soffice --headless --infilter="Text - txt - csv (StarCalc):44,34,76,1,,1033,false,true,false,false,false,-1,true" --convert-to xlsx sales.csv > /dev/null 2>&1',
    'soffice --headless --convert-to pdf sales.xlsx > /dev/null 2>&1',
    'pdftoppm -png -r 50 invoice.pdf page',
    'pdftotext invoice.pdf invoice.txt; pdftotext sales.pdf sales.txt',
    'mkdir -p opened && bsdtar -c --format 7zip -f sales.7z sales.csv && bsdtar -xf sales.7z -C opened && cmp sales.csv opened/sales.csv && echo 7z',
    'grep -c -e "1,250.75" -e "24/12/2026" invoice.txt; grep -c 630 sales.txt; ls page*.png | wc -l',
  ].join('\n'), { allowFailure: true }).stdout.trim().replaceAll('\n', ' ');
  if (office !== '7z 1 1 1') throw new Failed(`a Word file, a sheet or a 7z is not worked on as it should be: ${office}`);
  say('files', 'a Word file and a sheet made into PDFs, their Arabic, numbers and formula read back; a 7z opened');

  // Criterion: the Python libraries an Agent finds, for its terminal and its code (sandbox/requirements.txt). A native part
  // that does not load fails at the import.
  const requirements = readFileSync('sandbox/requirements.txt', 'utf8');
  const pins = requirements.split('\n').map(line => line.match(/^([\w.-]+)==([\w.]+)/)?.slice(1)).filter(Boolean);
  // Each version and wheel is the Engine's own, so an upgrade of the Engine that moves one fails here: they are looked for
  // in the uv.lock of the image scripts/engine-template.yml pins, which names each package in lower case with hyphens.
  const engine = readFileSync('scripts/engine-template.yml', 'utf8').match(/^\s*image: (nousresearch\/hermes-agent:\S+)$/m)[1];
  const lock = docker(['run', '--rm', '--entrypoint', 'cat', engine, '/opt/hermes/uv.lock']).stdout;
  const moved = [
    ...pins.filter(([name, version]) => !lock.includes(`name = "${name.toLowerCase().replaceAll(/[_.]/g, '-')}"\nversion = "${version}"\n`)).map(pin => pin.join('==')),
    ...requirements.match(/sha256:[a-f0-9]{64}/g).filter(hash => !lock.includes(`"${hash}"`)),
  ];
  if (moved.length) throw new Failed(`sandbox/requirements.txt is not what the Engine's uv.lock holds (${engine}): ${moved.join(', ')}`);
  inside('cat > /tmp/check/libraries.py', { input: `import importlib.metadata as metadata
import cryptography.hazmat.bindings._rust, defusedxml, docx, httpx, lxml.etree, numpy, openpyxl, pdfplumber, pptx, pypdf, pypdfium2, reportlab, requests, yaml, youtube_transcript_api
wrong = [name + " is " + metadata.version(name) + ", not " + pin for name, pin in ${JSON.stringify(pins)} if metadata.version(name) != pin]
assert not wrong, ", ".join(wrong)
said = "تقرير 1,250.75"
book = openpyxl.Workbook(); book.active.append([said, "=1+1"]); book.save("made.xlsx")
paper = docx.Document(); paper.add_paragraph(said); paper.save("made.docx")
deck = pptx.Presentation(); deck.slides.add_slide(deck.slide_layouts[0]).shapes.title.text = said; deck.save("made.pptx")
assert [cell.value for cell in openpyxl.load_workbook("made.xlsx").active[1]] == [said, "=1+1"]
assert docx.Document("made.docx").paragraphs[0].text == said
assert pptx.Presentation("made.pptx").slides[0].shapes.title.text == said
print("made")
` });
  // The checks are the office and PDF Skills' own words: the first line of each, and what their own environment must import.
  const libraries = inside([
    'cd /tmp/check',
    'python -c "import docx, pptx, openpyxl"',
    'python -c "import pypdf, reportlab, pdfplumber"',
    'python -c "import docx, openpyxl, pptx, reportlab, pypdf, pdfplumber, pypdfium2"',
    'python libraries.py',
  ].join(' && '), { allowFailure: true });
  if (libraries.status !== 0 || libraries.stdout.trim() !== 'made') throw new Failed(`an Agent's Python does not hold the libraries of sandbox/requirements.txt: ${libraries.stderr.trim().split('\n').slice(-3).join(' ')}`);
  say('python libraries', `${pins.length} at their versions; a sheet, a Word file and a deck made and read back`);

  // Criterion: a version an Agent installs for itself wins over the image's. The wheel is made here, so no index is asked.
  inside('cat > /tmp/check/wheel.py', { input: `import zipfile
with zipfile.ZipFile("defusedxml-999.0-py3-none-any.whl", "w") as wheel:
    wheel.writestr("defusedxml/__init__.py", "__version__ = '999.0'\\n")
    wheel.writestr("defusedxml-999.0.dist-info/METADATA", "Metadata-Version: 2.1\\nName: defusedxml\\nVersion: 999.0\\n")
    wheel.writestr("defusedxml-999.0.dist-info/WHEEL", "Wheel-Version: 1.0\\nRoot-Is-Purelib: true\\nTag: py3-none-any\\n")
    wheel.writestr("defusedxml-999.0.dist-info/RECORD", "")
` });
  const version = 'python -c "import defusedxml; print(defusedxml.__version__)"';
  const newer = inside(['cd /tmp/check', 'python wheel.py', 'pip install --quiet --no-index ./defusedxml-999.0-py3-none-any.whl 2> /dev/null', version, 'pip uninstall --quiet --yes defusedxml', version].join(' && '), { allowFailure: true });
  const own999 = newer.stdout.trim().split('\n');
  if (own999[0] !== '999.0' || own999[1] !== pins.find(([name]) => name === 'defusedxml')?.[1]) throw new Failed(`a version an Agent installs for itself does not win over the image's: ${newer.stdout} ${newer.stderr}`.slice(0, 600));
  say('own versions', 'one an Agent installs is the one its Python imports, and the image\'s is there again without it');

  // Criterion: what an Agent installs for itself. The home is made anew here, as a Company's is on its first day.
  inside('cat > /tmp/check/own.sh', { input: `#!/bin/sh
s="ssh -T -i /tmp/check/id -p ${sshPort} -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ${user}@127.0.0.1"
rm -rf /home/${user}/.local
$s 'bash -l -c "export -p"' > /tmp/check/kept.sh
mkdir -p /tmp/check/package/bin
printf '{"name":"check-own-npm","version":"1.0.0","bin":"bin/run"}' > /tmp/check/package/package.json
printf '#!/bin/sh\\necho npm\\n' > /tmp/check/package/bin/run
printf '#!/bin/sh\\necho pip\\n' > /tmp/check/pip
printf '%s\\n' '. /tmp/check/kept.sh' 'cd /tmp/check' 'npm install --silent --global ./package > /dev/null 2>&1' \\
  'install -D pip ~/.local/bin/check-own-pip' check-own-npm check-own-pip > /tmp/check/chat.sh
$s 'bash /tmp/check/chat.sh'
$s 'check-own-npm'
` });
  const own = inside('sh /tmp/check/own.sh', { allowFailure: true }).stdout.trim().replaceAll('\n', ' ');
  if (own !== 'npm pip npm') throw new Failed(`a program an Agent installs for itself is not found by its name: ${own}`);
  say('own programs', 'one that npm put there and one that pip would, found in the same chat and by a command that is no login');

  // Criterion: an Agent's browser on its own Screen (sandbox/work-shell, sandbox/chromium). The Screen is the X server the
  // Engine starts, in the folder it starts it in. The page's title is the window's.
  inside('cat > /tmp/check/screen.sh', { input: `#!/bin/sh
screen=/tmp/hermes-bot-desktop/ag-check
s="ssh -T -i /tmp/check/id -p ${sshPort} -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR ${user}@127.0.0.1"
mkdir -p $screen && xauth -q -f $screen/Xauthority add :20 . $(od -An -N16 -tx1 /dev/urandom | tr -d ' \\n')
printf 'DISPLAY=:20\nXAUTHORITY=%s/Xauthority\nDBUS_SESSION_BUS_ADDRESS=none:\n' $screen > $screen/env
Xvnc :20 -rfbport -1 -rfbunixpath $screen/rfb.sock -SecurityTypes None -auth $screen/Xauthority > /tmp/check/xvnc.log 2>&1 &
until [ -S $screen/rfb.sock ]; do sleep 0.1; done
start() { $s "source /tmp/hermes-snap-$1.sh 2> /dev/null; builtin cd -- /work/$2 || exit 126; chromium 'data:text/html,<title>$2</title>' < /dev/null"; }
start aaaa ag-check; start bbbb ag-other > /tmp/check/bbbb.log 2>&1
start aaaa ag-check | grep -c existing
browser=$(pgrep -o -x chrome); [ "$(ps -o sid= -p "$browser" | tr -d ' ')" = "$browser" ] && echo own session
export DISPLAY=:20 XAUTHORITY=$screen/Xauthority
until xwininfo -root -tree | grep -q 'ag-check'; do sleep 0.2; done
xwininfo -root -tree | grep -c -m 1 'ag-other'
ls -d ~/.hermes/bot-desktop/browser-profile/Default
pkill Xvnc
tries=100; while pgrep -x chrome > /dev/null && [ $tries -gt 0 ]; do sleep 0.1; tries=$((tries - 1)); done
pgrep -c -x chrome; pkill chrome
` });
  const screen = inside('timeout 60 sh /tmp/check/screen.sh', { allowFailure: true });
  if (screen.stdout.trim() !== `1\nown session\n0\n/home/${user}/.hermes/bot-desktop/browser-profile/Default\n0`) throw new Failed(`an Agent's browser does not open on its own Screen, run in a session of its own and end with the Screen: ${screen.stdout} ${screen.stderr}`.slice(0, 600));
  say('Screen', "a browser an Agent starts opens on its own Screen alone, with the Screen's sign-ins, runs in a session of its own and ends with the Screen");

  // Criterion: the Screen's browser after an update (sandbox/entrypoint.sh). The lock is the one a browser left open in the
  // container before this one keeps in the home.
  const profile = `/home/${user}/.hermes/bot-desktop/browser-profile`;
  inside(`mkdir -p ${profile} && ln -sfn the-last-container-42 ${profile}/SingletonLock`);
  docker(['restart', name]);
  const page = inside(`timeout 30 sh -c 'until ss -ltn | grep -q :${sshPort}; do sleep 0.1; done'; timeout 60 chromium --headless --user-data-dir=${profile} --dump-dom 'data:text/html,<p>opened</p>'`, { allowFailure: true });
  if (!page.stdout.includes('<p>opened</p>')) throw new Failed(`the Screen's browser does not open after its container was replaced: ${page.stderr.trim().slice(0, 400)}`);
  say('browser', 'opens with its own folder after the container it was left open in was replaced');

  // Criterion: the size on disk, printed for the README.
  const bytes = Number(docker(['image', 'inspect', '--format', '{{.Size}}', image]).stdout.trim());
  say('image size', `${(bytes / 1e9).toFixed(2)} GB (${bytes} bytes)`);

  console.log('work sandbox: ok');
} catch (error) {
  console.error(`work sandbox: FAILED — ${error instanceof Failed ? error.message : error.stack}`);
  process.exitCode = 1;
} finally {
  if (running && !values.keep) docker(['rm', '--force', name], { allowFailure: true });
  if (running && values.keep) say('container', `kept as ${name}`);
  rmSync(temp, { recursive: true, force: true });
}
