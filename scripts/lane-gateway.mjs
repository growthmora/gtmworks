// A browser test lane's front door (#3789, ADR 0071): the install's own gateway, the very nginx image and the very file
// production serves through (docker-compose.install.yml's `gateway`, scripts/install-nginx.conf, mounted unchanged), in
// front of the lane's web server, so every page test passes every limit and rule of the gateway a person meets: header
// and body sizes, timeouts, socket upgrades, the headers it sets and strips. One file, two users; no copy to drift.
//
// The gateway listens on the lane's own address (tests/lane.mjs originOf, 127.0.0.1:3000+n), as an install's publishes
// 127.0.0.1:3000; the web server listens behind it on webPortOf (scripts/web.sh). The file names the web server `web:3000`
// and asks the network's own resolver for it, as the install's network answers it: a network of the lane's own has a
// second container of the same image under the name `web`, which only passes each connection on to the lane's web server
// on this machine (stream mode, nothing read or changed).
//
// The lane's Supabase is reached through it too (#3791), as on an install: the lane's own Auth, REST and Storage containers
// join the gateway's network under the names the file asks for (`auth`, `rest`, `storage`), so the file's /auth/v1,
// /rest/v1 and /storage/v1 locations, their rewrites, headers and limits, answer on the lane's address
// (tests/lane-gateway.test.mjs). The browser and the web server reach Supabase there (scripts/web.sh), and the lane's Auth
// names the lane's address as its tokens' issuer (scripts/local-db.sh, #3814), as an install's does. Realtime stays out: the gateway routes no /realtime/v1, as an
// install runs no Realtime and the app opens no channel.
//
// Every answer nginx makes itself (a 502 or 504: a header too big for its buffer, the web server unreachable or too
// slow) writes one line in its error log, kept in gatewayLogOf; an answer of the web server's own, a 500 included,
// writes none. The browser suite's teardown (tests/offline-teardown.ts) fails the run naming each such line, so a gateway
// refusal names itself instead of reading as a flaky page (scripts/gateway-refusals.mjs reads it).
//
// Usage (scripts/web.sh, GTMWORKS_LANE_GATEWAY=true): node scripts/lane-gateway.mjs <lane> <gateway port> <web port> <web pid>
// GTMWORKS_LANE_GATEWAY_HOST publishes it on another loopback address than 127.0.0.1 (a test's own, #5634).
// It starts the gateway once the web server listens, and removes it when stopped (SIGTERM, SIGINT) or when the web
// server's process ends; a gateway left by a killed run is removed at the next start.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { present } from './docker-image.mjs';
import { runLine } from './gateway-refusals.mjs';
import { gatewayLogOf, projectOf } from '../tests/lane.mjs';

const root = resolve(import.meta.dirname, '..');
const compose = () => readFileSync(join(root, 'docker-compose.install.yml'), 'utf8');
/** The gateway's image as the install pins it. */
export const gatewayImage = (text = compose()) => {
 const image = /^ {2}gateway:\n {4}image: (nginx:\S+)$/m.exec(text)?.[1];
 if (!image) throw new Error('docker-compose.install.yml pins no gateway image');
 return image;
};
/** The install's gateway entrypoint (docker-compose.install.yml): it writes whom nginx believes, then starts it. */
export const gatewayEntrypoint = 'sh /gtmworks/gateway-real-ip.sh /etc/nginx/gtmworks-real-ip.conf; exec /docker-entrypoint.sh "$@"';
/** The names of a lane's gateway, its `web` and their network. */
export const namesOf = (/** @type {number} */ lane) => ({ network: `gtmworks-lane-${lane}-gateway`, gateway: `gtmworks-lane-${lane}-gateway`, web: `gtmworks-lane-${lane}-web` });
/**
 * The lane's Supabase containers the gateway reaches, each with the name the gateway's file asks for: the Supabase CLI's
 * own container names for the lane's project (tests/lane.mjs projectOf). GTMWORKS_LANE_SUPABASE names another project
 * (a test's gateway on a lane no stack serves); empty, none is joined.
 * @param {number} lane @returns {[string, string][]}
 */
export const supabaseOf = (lane, project = process.env.GTMWORKS_LANE_SUPABASE ?? projectOf(lane)) => project ? [['auth', `supabase_auth_${project}`], ['rest', `supabase_rest_${project}`], ['storage', `supabase_storage_${project}`]] : [];
/** The `web` container's whole nginx file: each connection on its port 3000 passed on to the lane's web server. */
export const forwardConf = (/** @type {number} */ webPort) => `events {}\nstream {\n    server {\n        listen 3000;\n        proxy_pass host.docker.internal:${webPort};\n    }\n}\n`;

/**
 * The `docker run` arguments of a lane's two containers: the gateway with the install's own mounts, entrypoint and
 * command, published on the lane's address (`gatewayHost`, 127.0.0.1 when not given); `web` with the forwarding file.
 * @param {{lane:number,gatewayHost?:string,gatewayPort:number,image:string,forwardFile:string}} lane
 */
export function runArgs({ lane, gatewayHost = '127.0.0.1', gatewayPort, image, forwardFile }) {
 const names = namesOf(lane);
 return {
  web: ['run', '-d', '--rm', '--name', names.web, '--network', names.network, '--network-alias', 'web', '--add-host', 'host.docker.internal:host-gateway',
   '-v', `${forwardFile}:/etc/nginx/nginx.conf:ro`, '--entrypoint', 'nginx', image, '-g', 'daemon off;'],
  gateway: ['run', '--rm', '--name', names.gateway, '--network', names.network, '-p', `${gatewayHost}:${gatewayPort}:8080`,
   '-v', `${join(root, 'scripts/install-nginx.conf')}:/etc/nginx/conf.d/default.conf:ro`,
   '-v', `${join(root, 'scripts/install-gateway-real-ip.sh')}:/gtmworks/gateway-real-ip.sh:ro`,
   '--entrypoint', 'sh', image, '-ec', gatewayEntrypoint, 'gateway', 'nginx', '-g', 'daemon off;'],
 };
}

const docker = (/** @type {string[]} */ ...args) => spawnSync('docker', args, { encoding: 'utf8' });
/** Removes a lane's containers and network, a killed run's included; the lane's Supabase containers leave it first. */
export function removeLane(/** @type {number} */ lane) {
 const names = namesOf(lane);
 docker('rm', '-f', names.gateway, names.web);
 for (const [, container] of supabaseOf(lane)) docker('network', 'disconnect', '-f', names.network, container);
 docker('network', 'rm', names.network);
}
/** Joins the lane's Supabase containers to its gateway's network under the names the gateway asks for; the first refusal. */
export function joinSupabase(/** @type {number} */ lane) {
 for (const [alias, container] of supabaseOf(lane)) {
  const joined = docker('network', 'connect', '--alias', alias, namesOf(lane).network, container);
  if (joined.status !== 0) return joined;
 }
 return null;
}
const listens = (/** @type {number} */ port) => new Promise(done => {
 const socket = connect(port, '127.0.0.1');
 socket.once('connect', () => { socket.destroy(); done(true); });
 socket.once('error', () => done(false));
});
const alive = (/** @type {number} */ pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function main(/** @type {string[]} */ argv) {
 const [lane, gatewayPort, webPort, webPid] = argv.map(Number);
 if (![lane, gatewayPort, webPort, webPid].every(Number.isInteger)) { console.error('Usage: node scripts/lane-gateway.mjs <lane> <gateway port> <web port> <web pid>'); process.exit(2); }
 const log = join(root, gatewayLogOf(lane));
 const folder = mkdtempSync(join(tmpdir(), `gtmworks-lane-${lane}-gateway-`));
 let stopping = false;
 /** @type {import('node:child_process').ChildProcess|null} */ let gateway = null;
 const stop = (/** @type {number} */ code) => { stopping = true; gateway?.kill(); removeLane(lane); rmSync(folder, { recursive: true, force: true }); process.exit(code); };
 process.on('SIGTERM', () => stop(0));
 process.on('SIGINT', () => stop(0));
 removeLane(lane);
 const image = present(gatewayImage());
 const forwardFile = join(folder, 'nginx.conf');
 writeFileSync(forwardFile, forwardConf(webPort));
 mkdirSync(dirname(log), { recursive: true });
 const out = openSync(log, 'w');
 writeFileSync(out, `${runLine(process.env.GTMWORKS_TEST_RUN ?? 'none')}\n`);
 // The gateway starts once the web server answers, so a page asked before (Playwright's wait for the lane) is never one
 // nginx refused: every refusal in the log is a test's.
 while (!(await listens(webPort))) {
  if (!alive(webPid)) stop(1);
  await new Promise(done => setTimeout(done, 200));
 }
 const args = runArgs({ lane, gatewayHost: process.env.GTMWORKS_LANE_GATEWAY_HOST || undefined, gatewayPort, image, forwardFile });
 const made = docker('network', 'create', namesOf(lane).network);
 const web = made.status === 0 ? joinSupabase(lane) ?? docker(...args.web) : made;
 if (web.status !== 0) { console.error(`the lane's gateway did not start: ${web.stderr.trim()}`); stop(1); }
 // nginx's access log (its stdout) is not kept; its error log (stderr) is the lane's gateway log.
 gateway = spawn('docker', args.gateway, { stdio: ['ignore', 'ignore', out] });
 closeSync(out);
 gateway.on('exit', code => { if (!stopping) { console.error(`the lane's gateway stopped (exit ${code}); its log: ${log}`); stop(1); } });
 const watch = setInterval(() => { if (!alive(webPid)) { clearInterval(watch); stop(0); } }, 1000);
}

if (resolve(process.argv[1] ?? '') === join(root, 'scripts/lane-gateway.mjs')) main(process.argv.slice(2)).catch(error => { console.error(error); process.exit(1); });
