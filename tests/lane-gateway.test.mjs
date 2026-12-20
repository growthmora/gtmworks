import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gatewayEntrypoint, gatewayImage, namesOf, runArgs } from '../scripts/lane-gateway.mjs';
import { assertNoGatewayRefusal, gatewayRefusals, runLine } from '../scripts/gateway-refusals.mjs';
import { freePort, projectOf } from './lane.mjs';
import { LOCAL_ANON_KEY } from '../lib/settings.mjs';

// #3789: the browser suite reaches each lane through the install's own gateway (scripts/lane-gateway.mjs): the image, the
// file and the start the install uses (docker-compose.install.yml), so a limit of the gateway fails a test as it fails a
// person, and an answer nginx made itself names itself in the run's teardown. The case that runs the gateway needs
// Docker: on CI a missing daemon fails it; elsewhere it is skipped, saying why.

const root = resolve(import.meta.dirname, '..');
const compose = readFileSync(join(root, 'docker-compose.install.yml'), 'utf8');
const service = /^ {2}gateway:\n([\s\S]*?)^ {2}\S/m.exec(compose)?.[1] ?? '';

test('the lane gateway runs the install gateway: its image, its file and real-ip script mounted where it mounts them, and its entrypoint and command', () => {
 assert.match(service, /^ {4}image: nginx:\S+@sha256:/m);
 const args = runArgs({ lane: 2, gatewayPort: 3002, image: gatewayImage(), forwardFile: '/x/nginx.conf' }).gateway;
 assert.ok(args.includes(gatewayImage()));
 assert.ok(service.includes(`image: ${gatewayImage()}`), 'the same pinned image');
 for (const [file, at] of [['scripts/install-nginx.conf', '/etc/nginx/conf.d/default.conf'], ['scripts/install-gateway-real-ip.sh', '/gtmworks/gateway-real-ip.sh']]) {
  assert.ok(service.includes(`- ./${file}:${at}:ro`), `the install mounts ${file}`);
  assert.ok(args.includes(`${join(root, file)}:${at}:ro`), `the lane mounts ${file} unchanged, from the tree`);
 }
 const entrypoint = /entrypoint: \[sh, -ec, '(.*)', gateway\]/.exec(service)?.[1]?.replaceAll('$$', '$');
 assert.equal(entrypoint, gatewayEntrypoint, 'the install\'s entrypoint, word for word');
 assert.match(service, /command: \[nginx, -g, daemon off;\]/);
 assert.deepEqual(args.slice(args.indexOf('--entrypoint')), ['--entrypoint', 'sh', gatewayImage(), '-ec', gatewayEntrypoint, 'gateway', 'nginx', '-g', 'daemon off;']);
 assert.ok(args.includes('127.0.0.1:3002:8080'), 'published on the lane\'s own loopback address, as the install publishes 127.0.0.1:3000');
 assert.match(service, /ports: \[127\.0\.0\.1:3000:8080\]/);
 assert.ok(args.includes(namesOf(2).network));
});

// Lines nginx 1.28 wrote: the first for the header of #3788, the others for every other answer it makes itself.
const log = `${runLine('r1')}
2026/12/20 09:28:20 [notice] 1#1: start worker process 22
2026/12/20 09:28:28 [error] 22#22: *7 upstream sent too big header while reading response header from upstream, client: 172.19.0.1, server: , request: "GET /c/acme/team HTTP/1.1", upstream: "http://172.19.0.2:3000/c/acme/team", host: "127.0.0.1:3000"
2026/12/20 09:29:00 [error] 22#22: *9 connect() failed (111: Connection refused) while connecting to upstream, client: 172.19.0.1, server: , request: "GET /sign-in HTTP/1.1", upstream: "http://172.19.0.2:3000/sign-in", host: "127.0.0.1:3000"
2026/12/20 09:29:05 [error] 22#22: *11 upstream timed out (110: Operation timed out) while reading response header from upstream, client: 172.19.0.1, server: , request: "POST /api/x HTTP/1.1", upstream: "http://172.19.0.2:3000/api/x", host: "127.0.0.1:3000"
2026/12/20 09:29:06 [error] 22#22: *12 upstream prematurely closed connection while reading upstream, client: 172.19.0.1, server: , request: "GET /api/conversation-live HTTP/1.1", upstream: "http://172.19.0.2:3000/api/conversation-live", host: "127.0.0.1:3000"
2026/12/20 09:29:07 [info] 22#22: *13 client prematurely closed connection while reading response header from upstream, client: 172.19.0.1, server: , request: "GET /home HTTP/1.1"
`;

test('an answer the gateway made itself is named by its request and reason; a body cut after its head and a client leaving are not', () => {
 assert.deepEqual(gatewayRefusals(log).map(({ request, reason }) => `${request} | ${reason}`), [
  'GET /c/acme/team HTTP/1.1 | upstream sent too big header while reading response header from upstream',
  'GET /sign-in HTTP/1.1 | connect() failed (111: Connection refused) while connecting to upstream',
  'POST /api/x HTTP/1.1 | upstream timed out (110: Operation timed out) while reading response header from upstream',
 ]);
});

test('the teardown fails naming each refusal of this run, and reads no log of another run or none', () => {
 const folder = mkdtempSync(join(tmpdir(), 'lane-gateway-'));
 try {
  const ours = join(folder, 'gateway.log'), theirs = join(folder, 'gateway-1.log');
  writeFileSync(ours, log); writeFileSync(theirs, log.replace(runLine('r1'), runLine('r0')));
  assert.throws(() => assertNoGatewayRefusal([ours, theirs, join(folder, 'gateway-2.log')], 'r1'), error => {
   const message = /** @type {Error} */ (error).message;
   assert.match(message, /answered 3 requests itself/);
   assert.match(message, /gateway\.log: 2026\/12\/20 09:28:28 GET \/c\/acme\/team HTTP\/1\.1: upstream sent too big header/);
   assert.doesNotMatch(message, /gateway-1\.log/);
   return true;
  });
  assert.doesNotThrow(() => assertNoGatewayRefusal([theirs], 'r1'));
  assert.doesNotThrow(() => assertNoGatewayRefusal([ours], undefined));
  writeFileSync(ours, `${runLine('r1')}\n2026/12/20 09:28:20 [notice] 1#1: start worker process 22\n`);
  assert.doesNotThrow(() => assertNoGatewayRefusal([ours], 'r1'));
 } finally { rmSync(folder, { recursive: true, force: true }); }
});

const reachable = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
const skip = reachable ? false : process.env.CI ? false : 'Docker is not reachable here';
// A lane no browser run uses, so its names and its log are this test's own.
const lane = 9;
const logFile = join(root, 'playwright-report/gateway-9.log');
// #3791: the lane's Supabase is reached through its gateway. Lane 9 has no stack, so the gateway joins lane 0's
// (scripts/local-db.sh) when it runs; without it the Supabase case is skipped, saying why.
const stack = projectOf(0);
const stackRuns = !skip && spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', `supabase_auth_${stack}`], { encoding: 'utf8' }).stdout.trim() === 'true';
/** @type {import('node:http').Server} */ let web;
/** @type {import('node:child_process').ChildProcess} */ let gateway;
let gatewayPort = 0;
/** What the stand-in web server was last asked: its headers. */
let asked = /** @type {import('node:http').IncomingHttpHeaders} */ ({});

before(async () => {
 if (skip) return;
 // The stand-in web server: `/big` answers a header past the gateway's 32k buffer (#3788), `/fail` answers its own 500.
 web = createServer((request, answer) => {
  asked = request.headers;
  if (request.url === '/big') answer.setHeader('x-big', 'a'.repeat(40000));
  if (request.url === '/fail') answer.statusCode = 500;
  answer.end('the page');
 });
 const webPort = /** @type {number} */ (await freePort());
 gatewayPort = /** @type {number} */ (await freePort());
 // Every address, as a lane's web server listens (scripts/web-server.mjs): the gateway's `web` reaches it from Docker.
 await new Promise(done => web.listen(webPort, '0.0.0.0', () => done(null)));
 gateway = spawn(process.execPath, [join(root, 'scripts/lane-gateway.mjs'), String(lane), String(gatewayPort), String(webPort), String(process.pid)], { cwd: root, env: { ...process.env, GTMWORKS_TEST_RUN: 'lane-gateway-test', GTMWORKS_LANE_SUPABASE: stackRuns ? stack : '' }, stdio: ['ignore', 'inherit', 'inherit'] });
 for (const end = Date.now() + 120000; ; await new Promise(done => setTimeout(done, 250))) {
  if (gateway.exitCode !== null) throw new Error(`the lane gateway ended (${gateway.exitCode})`);
  if (Date.now() > end) throw new Error('the lane gateway never answered');
  if (await fetch(`http://127.0.0.1:${gatewayPort}/`).then(got => got.ok, () => false)) break;
 }
});
after(async () => {
 if (skip) return;
 if (gateway && gateway.exitCode === null) { const ended = new Promise(done => gateway.once('exit', done)); gateway.kill('SIGTERM'); await ended; }
 web?.close();
 rmSync(logFile, { force: true });
});

test('a header too big for the production gateway fails as it fails a person, and the teardown names it; the web server\'s own 500 is not named', { skip }, async () => {
 const fine = await fetch(`http://127.0.0.1:${gatewayPort}/`, { headers: { 'cf-connecting-ip': '6.6.6.6' } });
 assert.equal(fine.status, 200);
 assert.equal(await fine.text(), 'the page');
 assert.equal(asked['cf-connecting-ip'], undefined, 'the gateway\'s own rules reach the web server: an address a client claims is dropped');
 assert.equal(asked.host, `127.0.0.1:${gatewayPort}`, 'the Host the browser named, as the app compares Origin with it');
 const big = await fetch(`http://127.0.0.1:${gatewayPort}/big`);
 assert.equal(big.status, 502);
 assert.match(await big.text(), /<center>nginx\/[\d.]+<\/center>/, 'nginx\'s own error page');
 assert.equal((await fetch(`http://127.0.0.1:${gatewayPort}/fail`)).status, 500);
 // nginx writes its error line as it answers; the log reaches the file through the Docker client.
 for (const end = Date.now() + 10000; Date.now() < end && !readFileSync(logFile, 'utf8').includes('/big'); await new Promise(done => setTimeout(done, 100)));
 assert.throws(() => assertNoGatewayRefusal([logFile], 'lane-gateway-test'), /answered 1 request itself[\s\S]*GET \/big HTTP\/1\.1: upstream sent too big header/);
});

test('a lane\'s Supabase is reached through its gateway: a sign-in through /auth/v1/token, then a read through /rest/v1/ with its token (#3791)', { skip: skip || (!stackRuns && 'the local Supabase stack is not running (scripts/local-db.sh)') }, async () => {
 const signIn = await fetch(`http://127.0.0.1:${gatewayPort}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: LOCAL_ANON_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'omar@example.com', password: 'local-seed-password' }) });
 assert.equal(signIn.status, 200, await signIn.clone().text());
 assert.equal(signIn.headers.get('x-frame-options'), 'SAMEORIGIN', 'the gateway\'s own /auth/v1 location answered, with its frame headers');
 const { access_token: token } = await signIn.json();
 assert.ok(token, 'Auth gave a session');
 const read = await fetch(`http://127.0.0.1:${gatewayPort}/rest/v1/companies?select=slug`, { headers: { apikey: LOCAL_ANON_KEY, authorization: `Bearer ${token}` } });
 assert.equal(read.status, 200);
 assert.equal(read.headers.get('x-frame-options'), 'SAMEORIGIN', 'through the gateway\'s /rest/v1 location');
 const companies = await read.json();
 assert.ok(Array.isArray(companies) && companies.some(company => company.slug === 'rs-learning'), 'the signed-in Administrator reads the Companies');
 const storage = await fetch(`http://127.0.0.1:${gatewayPort}/storage/v1/bucket`, { headers: { apikey: LOCAL_ANON_KEY, authorization: `Bearer ${token}` } });
 assert.notEqual(storage.status, 502, 'Storage answered, not the gateway');
});

test('a stopped lane gateway removes its containers and network, freeing the lane\'s address', { skip }, async () => {
 const ended = new Promise(done => gateway.once('exit', done));
 gateway.kill('SIGTERM');
 assert.equal(await ended, 0);
 const left = spawnSync('docker', ['ps', '-a', '--format', '{{.Names}}', '--filter', `name=gtmworks-lane-${lane}-`], { encoding: 'utf8' }).stdout.trim();
 assert.equal(left, '');
 if (stackRuns) assert.doesNotMatch(spawnSync('docker', ['inspect', '-f', '{{json .NetworkSettings.Networks}}', `supabase_auth_${stack}`], { encoding: 'utf8' }).stdout, new RegExp(namesOf(lane).network), 'the stack left the lane\'s network');
 assert.notEqual(spawnSync('docker', ['network', 'inspect', namesOf(lane).network], { stdio: 'ignore' }).status, 0);
 assert.equal(await fetch(`http://127.0.0.1:${gatewayPort}/`).then(() => 'answered', () => 'nothing listens'), 'nothing listens');
});
