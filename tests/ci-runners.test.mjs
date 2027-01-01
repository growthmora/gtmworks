import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { ephemeralPorts, maxLanes, ownAddress, portOf, proxyPort, proxyTunnelPort, stackPortRange, stackPorts } from './lane.mjs';
import { portHolders } from '../scripts/ci-runner.mjs';

// Every job runs on GitHub's free standard runners (#37, decision 0038): the PC runs no gtmworks job any more (#334).
// The old runner's name is assembled from pieces so this file does not match a search for it.
const piece = (...parts) => parts.join('');

const dir = '.github/workflows';
const workflows = readdirSync(dir).filter(name => /\.ya?ml$/.test(name))
 .map(name => ({ path: `${dir}/${name}`, text: readFileSync(`${dir}/${name}`, 'utf8') }))
 .map(file => ({ ...file, yaml: load(file.text) }));
const jobs = workflows.flatMap(({ path, yaml }) => Object.entries(yaml.jobs ?? {}).map(([name, job]) => ({ path, name, job, yaml })));
const ci = workflows.find(file => file.path === `${dir}/ci.yml`).yaml;


function triggers(yaml) {
 // js-yaml reads `on` as a string key; a YAML 1.1 parser would read it as true.
 const on = yaml.on ?? yaml[true];
 if (typeof on === 'string') return [on];
 if (Array.isArray(on)) return on;
 return Object.keys(on ?? {});
}

test('the scan sees every workflow', () => {
 const paths = workflows.map(file => file.path);
 for (const path of ['ci.yml', 'design-compare.yml', 'release.yml', 'release-tag.yml']) assert.ok(paths.includes(`${dir}/${path}`), path);
});

test('no workflow names the paid runner', () => {
 const pattern = new RegExp(piece('ubi', 'cloud'), 'i');
 for (const { path, text } of workflows) assert.equal(pattern.test(text), false, path);
});

test('every job runs on a GitHub-hosted ubuntu runner, but the release arm64 builds on ubuntu-24.04-arm and the Desktop program\'s Windows installer on windows-latest', () => {
 for (const { path, yaml } of workflows) assert.ok(Object.keys(yaml.jobs ?? {}).length > 0, `${path} has jobs`);
 // A job that calls another workflow (`Full suite after merge` calls CI, #2800) runs on that workflow's own jobs' runners.
 for (const job of jobs) {
  if (job.job.uses) assert.equal(job.job.uses, './.github/workflows/ci.yml', `${job.path} ${job.name}`);
  // The installer is built and its program started on the system it is for (#5782); the runner is as free as the others.
  else if ([`${dir}/desktop.yml installer`, `${dir}/release.yml desktop-installer`].includes(`${job.path} ${job.name}`)) assert.equal(job.job['runs-on'], 'windows-latest');
  else if (job.job['runs-on'] === '${{ matrix.runner }}') {
   assert.equal(job.path, `${dir}/release.yml`, `${job.path} ${job.name}`);
   assert.ok(job.job.strategy?.matrix?.include?.length > 0, `${job.path} ${job.name}`);
   for (const entry of job.job.strategy.matrix.include) assert.equal(entry.runner, entry.arch === 'arm64' ? 'ubuntu-24.04-arm' : 'ubuntu-latest', `${job.path} ${job.name} ${entry.arch}`);
  } else assert.equal(job.job['runs-on'], 'ubuntu-latest', `${job.path} ${job.name}`);
 }
});

// Hermes and T3 Code keep no CI ledger, health report, cross-runner proof or PC routing, so neither does gtmworks (#334).
test('no ledger, CI health, lane-proof or PC-routing job is left, nor the scripts behind them (#334)', () => {
 const names = jobs.map(({ path, name }) => `${path} ${name}`);
 for (const removed of ['ledger', 'lane-proof', 'lane-proof-compare']) assert.ok(!names.includes(`${dir}/ci.yml ${removed}`), removed);
 assert.ok(!workflows.some(({ path }) => path === `${dir}/ci-health.yml`), 'ci-health.yml');
 for (const { path, text } of workflows) {
  for (const word of ['CI_RUNNER', 'ci-ledger.mjs', 'ledger-', 'ci-health', 'lane-proof', 'move-ports', 'ci-runner.mjs cleanup', 'ci-runner.mjs lanes']) {
   assert.equal(text.includes(word), false, `${path} names ${word}`);
  }
 }
 for (const path of ['scripts/ci-ledger.mjs', 'scripts/ci-ledger-node.mjs', 'scripts/ci-health.mjs']) assert.equal(existsSync(path), false, path);
 assert.doesNotMatch(readFileSync('ci.sh', 'utf8'), /lane-proof|self-hosted/);
});

test('the release and publish workflows run on GitHub\'s standard runners', () => {
 const release = jobs.filter(({ path }) => [`${dir}/release.yml`, `${dir}/release-tag.yml`].includes(path));
 assert.ok(release.length >= 2);
 for (const { path, name, job } of release) {
  if (job['runs-on'] === '${{ matrix.runner }}') {
   assert.equal(path, `${dir}/release.yml`, `${path} ${name}`);
   assert.deepEqual(job.strategy.matrix.include.map(({ arch, runner }) => [arch, runner]), [['amd64', 'ubuntu-latest'], ['arm64', 'ubuntu-24.04-arm']], `${path} ${name}`);
  } else assert.equal(job['runs-on'], name === 'desktop-installer' ? 'windows-latest' : 'ubuntu-latest', `${path} ${name}`);
 }
});

test('no workflow runs on pull_request_target', () => {
 for (const { path, text, yaml } of workflows) {
  assert.equal(triggers(yaml).includes('pull_request_target'), false, path);
  assert.equal(text.includes('pull_request_target'), false, path);
 }
});

test('a workflow a pull request starts reads no secret but GITHUB_TOKEN', () => {
 const pullRequest = workflows.filter(({ yaml }) => triggers(yaml).includes('pull_request'));
 assert.ok(pullRequest.some(file => file.path === `${dir}/ci.yml`), 'ci.yml runs on pull_request');
 const secret = /\bsecrets\b(?!\.GITHUB_TOKEN\b)/;
 for (const { path, text } of pullRequest) {
  const found = text.split('\n').flatMap((line, index) => secret.test(line) ? [`${path}:${index + 1}: ${line.trim()}`] : []);
  assert.deepEqual(found, [], path);
 }
});

// The local Supabase stack starts through ci.sh (database, images, integration, budgets) or
// scripts/local-db.sh.
const startsSupabase = step => /\bci\.sh\b.*\b(database|images|integration|budgets)\b|\blocal-db\.sh\b/.test(step.run ?? '');
const supabaseJobs = jobs.filter(({ job }) => (job.steps ?? []).some(startsSupabase));
const label = ({ path, name }) => `${path} ${name}`;

test('the jobs that start the local Supabase stack are found', () => {
 for (const name of [`${dir}/ci.yml database`, `${dir}/ci.yml integration`, `${dir}/ci.yml budgets`]) {
  assert.ok(supabaseJobs.map(label).includes(name), name);
 }
});

// A port the kernel hands an outgoing connection, or Docker a container published without a host port, can be held by
// a socket the hosted runner's agents opened before the job started, and Docker cannot bind it then (#1621): every
// stack port lies below that range, where nothing on the runner is given one, and no job reserves ports any more.
test('every port the stack and each of its lanes binds lies below the kernel\'s range for outgoing connections (#1621)', () => {
 const [low, high] = stackPortRange.split('-').map(Number);
 const [ephemeral] = ephemeralPorts.split('-').map(Number);
 assert.ok(low >= 1024 && high < ephemeral, `${stackPortRange} below ${ephemeralPorts}`);
 // scripts/local-db.sh moves every one of these lines by 100 per lane.
 const lines = [...readFileSync('supabase/config.toml', 'utf8').matchAll(/^(?:port|shadow_port) = (\d+)$/gm)].map(match => Number(match[1]));
 assert.equal(lines.length, Object.keys(stackPorts).length);
 const inside = port => port >= low && port <= high;
 for (let n = 0; n < maxLanes; n++) {
  for (const base of lines) assert.ok(inside(base + 100 * n), `${base + 100 * n} (lane ${n}) in ${stackPortRange}`);
  for (const role of Object.keys(stackPorts)) assert.ok(inside(portOf(role, n)), `${role} of lane ${n} in ${stackPortRange}`);
 }
});

// The production-shaped suite's proxy bound :443, and a listener the runner held on 443 failed the bind (#2921, run
// 48948852146): Caddy serves on a port of the stacks' own range instead, on loopback, and names the holders when it fails.
// The public origin keeps no port: the browser reaches app.gtmworks.test:443 through a tunnel to Caddy's port.
test('the proxy suite binds ports of the stacks\' range that no lane binds, never 443, and keeps a portless origin (#2921)', () => {
 const [low, high] = stackPortRange.split('-').map(Number);
 for (const port of [proxyPort, proxyTunnelPort]) {
  assert.ok(port >= low && port <= high, `${port} in ${stackPortRange}`);
  for (let n = 0; n < maxLanes; n++) for (const role of Object.keys(stackPorts)) assert.notEqual(portOf(role, n), port, `${role} of lane ${n}`);
 }
 assert.notEqual(proxyPort, proxyTunnelPort);
 const config = readFileSync('playwright.proxy.config.ts', 'utf8');
 assert.match(config, /baseURL: `https:\/\/\$\{host\}`/);
 assert.match(config, /proxy: \{ server: `http:\/\/127\.0\.0\.1:\$\{proxyTunnelPort\}`/);
 assert.match(config, /env: \{ PROXY_PORT: String\(proxyPort\), PROXY_TUNNEL_PORT: String\(proxyTunnelPort\) \}/);
 const stack = readFileSync('scripts/proxy-stack.sh', 'utf8');
 assert.match(stack, /^\$host:\$port \{\n\tbind 127\.0\.0\.1\n/m);
 assert.match(stack, /APP_ORIGIN="https:\/\/\$host"/);
 assert.match(stack, /node scripts\/proxy-tunnel\.mjs "\$host" "\$tunnel_port" "\$port" > "\$work\/tunnel\.out" &/);
 // Nothing binds 443: Caddy's site names its own port, and every health check is sent on to it.
 for (const line of stack.split('\n').filter(line => /^\s*curl\b/.test(line))) assert.match(line, /--connect-to "\$host:443:127\.0\.0\.1:\$port" "https:\/\/\$host\//, line);
 assert.match(stack, /not_started\(\) \{[^\n]*node scripts\/ci-runner\.mjs holders/);
 // Both ports come from the config, never written in the script: with `port=443` here every check above still passed
 // (#2939, late review of #2969).
 assert.match(stack, /^port=\$\{PROXY_PORT:\?/m);
 assert.match(stack, /^tunnel_port=\$\{PROXY_TUNNEL_PORT:\?/m);
 // The browser's proxy address above is the tunnel's own default (#5634).
 assert.match(stack, /^export PROXY_TUNNEL_HOST=\$\{PROXY_TUNNEL_HOST:-127\.0\.0\.1\}$/m);
});

// The stack, its Docker, Supabase and health checks stood in for, so its own steps run here (#2939): what the script
// does once Caddy and the app answer is the tunnel's start, and that alone is real.
// Every docker call is written to `calls` in the stand-ins' folder; `failMirror` makes a pull from mirror.gcr.io fail.
function stackStandIns({ failMirror = false } = {}) {
 const bin = mkdtempSync(join(tmpdir(), 'proxy-stack-'));
 const stub = (name, body) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
 // `docker image ls -q` names the image; `docker exec … cat root.crt` gives a certificate; `docker logs -f` ends at once.
 // A call made with a client config of its own and no Docker Hub login in it is written with `no-account (<its context>): `
 // before it; `docker context show` names $STAND_IN_CONTEXT, `default` when unset.
 stub('docker', `account=; if [[ -n \${DOCKER_CONFIG:-} ]] && ! grep -qs auths "$DOCKER_CONFIG/config.json"; then account="no-account ($(sed -n 's/.*"currentContext": *"\\([^"]*\\)".*/\\1/p' "$DOCKER_CONFIG/config.json" 2>/dev/null | grep . || echo default)): "; fi; echo "$account$*" >> '${join(bin, 'calls')}'; case "$*" in 'context show') echo "\${STAND_IN_CONTEXT:-default}";; ${failMirror ? "'pull -q mirror.gcr.io/'*) exit 1;; " : ''}'image ls'*) echo image;; 'exec gtmworks-proxy-caddy'*) echo certificate;; esac; exit 0`);
 stub('npx', 'printf \'API_URL="http://127.0.0.1:1"\\nSERVICE_ROLE_KEY="service"\\nJWT_SECRET="secret-secret-secret-secret-secret"\\n\'');
 stub('curl', 'exit 0');
 return bin;
}
// `tunnel` is the tunnel's address: one no other test file can take before it listens, unless a test names another (#5634).
const runStack = (bin, tunnel = ownAddress(), env = {}) => new Promise(done => {
 const child = spawn('bash', ['scripts/proxy-stack.sh'], { env: { ...process.env, ...env, PATH: `${bin}:${process.env.PATH}`, PROXY_PORT: '24999', PROXY_TUNNEL_HOST: tunnel.host, PROXY_TUNNEL_PORT: String(tunnel.port) } });
 let out = '';
 child.stdout.on('data', chunk => { out += chunk; });
 child.stderr.on('data', chunk => { out += chunk; });
 const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
 child.on('close', status => { clearTimeout(timer); done({ status, out }); });
});
test('the proxy stack reports ready on the tunnel\'s own ready line (#2939)', async () => {
 const bin = stackStandIns();
 try {
  const { status, out } = await runStack(bin);
  assert.equal(status, 0, out);
  assert.match(out, /proxy tunnel: app\.gtmworks\.test:443 -> 127\.0\.0\.1:24999, on 127\.[\d.]+:\d+\n[\s\S]*PROXY STACK READY/);
 } finally { rmSync(bin, { recursive: true, force: true }); }
});

// Docker Hub refused the stack's pull of `caddy:2` ("authentication required") on run 49889974857, and the whole
// `integration (1)` shard failed before a test ran (#3565): the runner's own Docker client config holds a Docker Hub login
// Docker Hub refuses, sent with every pull. Caddy is pulled and run with an empty client config, so anonymously, pinned
// by digest and read through Google's mirror of Docker Hub first (#2817, #3164); Docker Hub by the same digest, so the
// same bytes, when the mirror cannot answer.
const escaped = text => text.replace(/[.()]/g, '\\$&');
const caddyRun = (image, context = 'default') => new RegExp(`^${escaped(`no-account (${context}): run -d --name gtmworks-proxy-caddy`)} .* ${escaped(image)}$`, 'm');
for (const failMirror of [false, true]) {
 test(`the proxy stack's Caddy is pinned by digest and comes from ${failMirror ? 'Docker Hub when the mirror cannot answer' : 'the mirror'} (#3565)`, async () => {
  const bin = stackStandIns({ failMirror });
  try {
   const { status, out } = await runStack(bin);
   assert.equal(status, 0, out);
   const calls = readFileSync(join(bin, 'calls'), 'utf8');
   const [, caddy] = readFileSync('scripts/proxy-stack.sh', 'utf8').match(/^caddy_image='(caddy:[\d.]+@sha256:[a-f0-9]{64})'$/m) ?? [];
   assert.ok(caddy, 'scripts/proxy-stack.sh pins caddy_image by version and digest');
   assert.match(calls, new RegExp(`^${escaped(`no-account (default): pull -q mirror.gcr.io/library/${caddy}`)}$`, 'm'));
   assert.match(calls, caddyRun(failMirror ? caddy : `mirror.gcr.io/library/${caddy}`));
   assert.doesNotMatch(calls, /caddy:2(\s|$)/m, 'no unpinned caddy:2 is run');
  } finally { rmSync(bin, { recursive: true, force: true }); }
 });
}

// Without the login, Caddy still starts on the daemon the rest of the stack reads its certificate from and removes it on
// (CodeRabbit on #3596): the client's selected context is kept, so a machine on a context of its own does not leave Caddy
// and its volume on the default daemon.
test('the proxy stack pulls and runs Caddy on the selected Docker context, without its login (#3565)', async () => {
 const bin = stackStandIns();
 try {
  const { status, out } = await runStack(bin, undefined, { STAND_IN_CONTEXT: 'remote' });
  assert.equal(status, 0, out);
  const calls = readFileSync(join(bin, 'calls'), 'utf8');
  assert.match(calls, /^no-account \(remote\): pull -q mirror\.gcr\.io\/library\/caddy:/m);
  assert.match(calls, /^no-account \(remote\): run -d --name gtmworks-proxy-caddy /m);
 } finally { rmSync(bin, { recursive: true, force: true }); }
});

// Another process on the tunnel's port answered the old check, so the stack said ready while the browser's traffic went
// to that process (late review of #2969): the tunnel exits on EADDRINUSE, and the stack does not start and names holders.
test('the proxy stack does not report ready when another process holds the tunnel\'s port (#2939)', async () => {
 const { createServer } = await import('node:net');
 const bin = stackStandIns();
 const other = createServer(socket => socket.end());
 await new Promise(done => other.listen(0, '127.0.0.1', done));
 try {
  const { status, out } = await runStack(bin, { host: '127.0.0.1', port: other.address().port });
  assert.doesNotMatch(out, /PROXY STACK READY/);
  assert.notEqual(status, 0, out);
  assert.match(out, /what holds a port in/);
 } finally {
  other.close();
  rmSync(bin, { recursive: true, force: true });
 }
});

// A child's first line on stdout, or a failure that names how it ended and what it wrote to stderr (#2939): a tunnel that
// exited before its ready line (EADDRINUSE on its port) left the wait open, the stand-in Caddy never closed, and the
// test process stayed alive.
function firstLine(child, ms = 10_000) {
 let stderr = '';
 child.stderr.on('data', chunk => { stderr += chunk; });
 return new Promise((done, fail) => {
  const failed = reason => { clearTimeout(timer); fail(new Error(`${reason}; stderr: ${stderr || '(none)'}`)); };
  const timer = setTimeout(() => failed(`no line within ${ms} ms`), ms);
  child.stdout.once('data', line => { clearTimeout(timer); done(String(line)); });
  child.once('error', error => failed(`it failed to start: ${error.message}`));
  child.once('exit', (code, signal) => failed(`it exited (${signal ?? code}) before its first line`));
 });
}

test('the wait for a child\'s first line fails, with its stderr, when it exits first or stays silent (#2939)', async () => {
 const exits = spawn(process.execPath, ['-e', 'console.error("listen EADDRINUSE"); process.exit(1)'], { stdio: ['ignore', 'pipe', 'pipe'] });
 await assert.rejects(firstLine(exits), /exited \(1\) before its first line; stderr: listen EADDRINUSE/);
 const silent = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: ['ignore', 'pipe', 'pipe'] });
 try { await assert.rejects(firstLine(silent, 200), /no line within 200 ms/); } finally { silent.kill(); }
});

// The tunnel opens only the public origin's port 443, on Caddy's own port, and refuses any other address.
test('the proxy tunnel carries CONNECT app.gtmworks.test:443 to its Caddy port and refuses anything else (#2921)', async () => {
 const { createServer, connect } = await import('node:net');
 const caddy = createServer(socket => socket.end('caddy answered'));
 await new Promise(done => caddy.listen(0, '127.0.0.1', done));
 const listen = ownAddress();
 const tunnel = spawn(process.execPath, ['scripts/proxy-tunnel.mjs', 'app.gtmworks.test', String(listen.port), String(caddy.address().port)], { env: { ...process.env, PROXY_TUNNEL_HOST: listen.host }, stdio: ['ignore', 'pipe', 'pipe'] });
 try {
  await firstLine(tunnel);
  const ask = request => new Promise((done, fail) => {
   let text = '';
   const socket = connect(listen.port, listen.host, () => socket.write(request)).on('data', chunk => { text += chunk; }).on('end', () => done(text)).on('error', fail);
  });
  assert.match(await ask('CONNECT app.gtmworks.test:443 HTTP/1.1\r\n\r\n'), /^HTTP\/1\.1 200 Connection Established\r\n\r\ncaddy answered$/);
  assert.match(await ask('CONNECT example.org:443 HTTP/1.1\r\n\r\n'), /^HTTP\/1\.1 403/);
  assert.match(await ask('CONNECT app.gtmworks.test:80 HTTP/1.1\r\n\r\n'), /^HTTP\/1\.1 403/);
 } finally {
  tunnel.kill();
  caddy.close();
 }
});

test('no job reserves ports or changes the runner\'s port range: the stack needs neither (#1621)', () => {
 for (const { path, text } of workflows) assert.doesNotMatch(text, /ip_local_(reserved_ports|port_range)/, path);
});

test('the scripts accept exactly the lanes tests/lane.mjs names ports for', () => {
 const accepted = (file, variable) => {
  const pattern = new RegExp(readFileSync(file, 'utf8').match(new RegExp(`\\[\\[ \\$${variable} =~ (\\S+) \\]\\]`))[1]);
  return Array.from({ length: 12 }, (_, n) => n).filter(n => pattern.test(String(n)));
 };
 const from = (first, last) => Array.from({ length: last - first + 1 }, (_, n) => first + n);
 assert.deepEqual(accepted('scripts/local-db.sh', 'lane'), from(0, maxLanes - 1));
 assert.deepEqual(accepted('scripts/web.sh', 'lane'), from(0, maxLanes - 1));
 assert.deepEqual(accepted('ci.sh', 'lanes'), from(1, maxLanes));
});

const script = resolve('scripts/ci-runner.mjs');
const cli = args => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('the command line prints the holders, and refuses what it does not know', () => {
 assert.match(cli(['holders']).stdout, new RegExp(`^what holds a port in ${stackPortRange}:\n`));
 for (const args of [['reserved-ports'], ['lanes', 'github-hosted'], ['move-ports', '640'], ['cleanup'], ['prune']]) assert.equal(cli(args).status, 2, args.join(' '));
});

// What holds a port in the stack's range (#1621): a socket or a container, named when a stack does not start.
test('the holders of the stack\'s ports are the sockets and containers inside its range', () => {
 const sockets = [
  'tcp   LISTEN 0      4096         0.0.0.0:24322      0.0.0.0:*     users:(("docker-proxy",pid=4521,fd=7))',
  'tcp   ESTAB  0      0          10.1.0.20:24522  140.82.112.21:443   users:(("Runner.Worker",pid=2215,fd=310))',
  'tcp   ESTAB  0      0          10.1.0.20:41234  140.82.112.21:443   users:(("Runner.Worker",pid=2215,fd=311))',
  'tcp   LISTEN 0      4096       127.0.0.1:3000       0.0.0.0:*     users:(("node",pid=90,fd=20))',
  'udp   UNCONN 0      0               [::]:24929         [::]:*     users:(("someone",pid=7,fd=3))',
  'tcp   ESTAB  0      0          127.0.0.1:5432     127.0.0.1:24530',
 ].join('\n');
 const containers = [
  'supabase_db_repo 0.0.0.0:24322->5432/tcp',
  'supabase_rest_repo 3000/tcp',
  'some_tool 0.0.0.0:24519-24521->80-82/tcp',
  'elsewhere 0.0.0.0:8080->80/tcp, 0.0.0.0:32769->9000/tcp',
  '',
 ].join('\n');
 assert.equal(portHolders({ sockets, containers }), [
  `what holds a port in ${stackPortRange}:`,
  'sockets:',
  '  tcp   LISTEN 0      4096         0.0.0.0:24322      0.0.0.0:*     users:(("docker-proxy",pid=4521,fd=7))',
  '  tcp   ESTAB  0      0          10.1.0.20:24522  140.82.112.21:443   users:(("Runner.Worker",pid=2215,fd=310))',
  '  udp   UNCONN 0      0               [::]:24929         [::]:*     users:(("someone",pid=7,fd=3))',
  'containers:',
  '  supabase_db_repo 0.0.0.0:24322->5432/tcp',
  '  some_tool 0.0.0.0:24519-24521->80-82/tcp',
  '',
 ].join('\n'));
 assert.equal(portHolders({ sockets: '', containers: '' }), `what holds a port in ${stackPortRange}:\nsockets: none\ncontainers: none\n`);
 assert.equal(portHolders({ sockets: null, containers: null }),
  `what holds a port in ${stackPortRange}:\nsockets: unknown, ss did not run\ncontainers: unknown, docker ps did not run\n`);
});

// The failure path itself: scripts/local-db.sh with a `supabase start` that cannot bind its database's port, a `sudo`
// that may not run without a password, and the runner's sockets and containers.
test('a stack that does not start says what holds the stack\'s ports (#1621)', t => {
 const bin = mkdtempSync(join(tmpdir(), 'gtmworks-holders-'));
 t.after(() => rmSync(bin, { recursive: true, force: true }));
 const tool = (name, body) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
 tool('npx', 'echo \'failed to bind host port 0.0.0.0:24322/tcp: address already in use\' >&2; exit 3');
 tool('sudo', 'exit 1');
 tool('ss', '[[ $* == -Htanpu ]] && echo \'tcp ESTAB 0 0 10.1.0.20:24322 140.82.112.21:443 users:(("Runner.Worker",pid=2215,fd=310))\'');
 tool('docker', 'case $1 in volume) exit 1;; ps) echo \'other 0.0.0.0:24324->8025/tcp\';; esac');
 const run = spawnSync('bash', ['scripts/local-db.sh'], { env: { ...process.env, LANE: '0', PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
 assert.equal(run.status, 3, 'the CLI\'s own exit status');
 assert.match(run.stderr, /address already in use/);
 assert.match(run.stdout, new RegExp([
  `what holds a port in ${stackPortRange}:`, 'sockets:',
  '  tcp ESTAB 0 0 10\\.1\\.0\\.20:24322 140\\.82\\.112\\.21:443 users:\\(\\("Runner\\.Worker",pid=2215,fd=310\\)\\)',
  'containers:', '  other 0\\.0\\.0\\.0:24324->8025/tcp', ''].join('\n')));
});
