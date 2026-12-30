import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { testClockPath } from '../lib/test-hooks.mjs';

// The browser suite runs one lane per Playwright worker (#69). Every lane is a whole stack of its own: a local Supabase
// stack seeded exactly as supabase/seed.sql builds it (scripts/local-db.sh with LANE=n) and an app server with its
// worker on port 3000+n (scripts/web.sh). One lane's tests change its data only, so files that share the seeded people
// and companies run at the same time without seeing each other. Lane 0 is the stack every other script uses.
// GTMWORKS_TEST_LANES sets how many lanes run (default 1, at most maxLanes); each worker takes the lane of its parallel
// index. This file is also the one place that names the stack's ports (#225, #1621).

export const maxLanes = 7;
export const lanes = Math.max(1, Number.parseInt(process.env.GTMWORKS_TEST_LANES || '1', 10) || 1);
export const lane = Number.parseInt(process.env.TEST_PARALLEL_INDEX || '0', 10) || 0;
/** The app's address for a lane: its gateway's, the production nginx in front of the web server (scripts/lane-gateway.mjs,
 * #3789), as an install's own address is its gateway's. */
export const originOf = (n = lane) => `http://127.0.0.1:${3000 + n}`;
/** The port the lane's web server itself listens on behind that gateway (scripts/web.sh), as `web:3000` is an install's. */
export const webPortOf = (n = lane) => 3100 + n;
/** The lane's web server itself, for a test-only door no install has (lib/test-hooks.mjs answers a loopback caller only,
 * and a request through the gateway arrives from its network): never for a page or an API a person reaches. */
export const webOriginOf = (n = lane) => `http://127.0.0.1:${webPortOf(n)}`;
/** The lane's gateway's error log (scripts/lane-gateway.mjs): every answer nginx made itself is named there. */
export const gatewayLogOf = (n = lane) => `playwright-report/gateway${n ? `-${n}` : ''}.log`;
/** The Supabase project directory of a lane; lane 0 is the checkout itself. */
export const workdirOf = n => resolve(`supabase/.temp/lanes/${n}`);
/** The server log a lane's app writes, read by tests that check what reached the log. */
export const serverLogOf = (n = lane) => `playwright-report/server${n ? `-${n}` : ''}.log`;
/** The lane's Supabase project id, which names its containers, volumes and network (scripts/local-db.sh writes it). */
export const projectOf = (n = lane) => `repo${n ? `-lane-${n}` : ''}`;
/** The lane's database container and the script that puts its seeded data back (scripts/local-db.sh writes it). */
export const dbContainerOf = (n = lane) => `supabase_db_${projectOf(n)}`;
export const seedSnapshotOf = (n = lane) => resolve(`supabase/.temp/lanes/${n}/seed-data.sql`);
export const appOrigin = originOf();
/**
 * How far ahead of the machine's clock the lane's web server runs, in ms (lib/test-hooks.mjs `testClock`): a spec moves it
 * on (tests/server-time.ts `moveServerClockOn`), never back, so every later spec on the lane meets a server that far
 * ahead. A fake Engine keeps the same time (#3153): a reset or a deadline it names on the machine's clock would read as
 * already past to a server 16 s ahead, and a rate limit's retry at its reset would never be scheduled.
 */
export const laneClock = { offset: 0 };
/** Reads the lane server's offset into `laneClock`, in a Playwright worker only; 0 when the server does not answer. */
export async function readLaneClock() {
 if (process.env.TEST_WORKER_INDEX === undefined) return laneClock.offset;
 const answer = await fetch(`${webOriginOf()}${testClockPath}`, { signal: AbortSignal.timeout(2000) }).then(got => got.ok ? got.json() : null).catch(() => null);
 laneClock.offset = typeof answer?.offset === 'number' && answer.offset >= 0 ? answer.offset : 0;
 return laneClock.offset;
}
/** The bundled Hermes a lane's app and worker are given (scripts/web.sh, #342): a spec starts its fake Hermes there. */
export const hermesHostOf = (n = lane) => `127.0.0.${110 + n}`;
/** Where a lane's app reads the newest gtmworks (scripts/web.sh, #442): a spec starts its fake release source there. */
export const updateHostOf = (n = lane) => `127.0.0.${120 + n}`;
/** Where a lane's Plan board Add-on runs (scripts/web.sh, #1366): only the lane's app calls it, through its gate. */
export const planBoardHostOf = (n = lane) => `127.0.0.${130 + n}`;
/** Where a lane's app finds the Plan board's photo library (scripts/web.sh, #1382) and its map's tiles (:8647) and place search (:8648, #1389): a spec starts its fake there. */
export const photosHostOf = (n = lane) => `127.0.0.${140 + n}`;
/** Where a lane's Plan board sends its email (playwright.config.ts, #1396): a spec starts its mail catcher there. */
export const mailHostOf = (n = lane) => `127.0.0.${150 + n}`;
/** The domain a lane's install receives Plan board email at, and the secret its mail service hands messages over with. */
export const receivingDomain = 'in.e2e.example.com';
export const receivingSecret = 'e2e-receiving-secret-0123456789abcdef';
/** The Plan board's gate key the browser suite gives each lane (playwright.config.ts), so a spec can write a push's mark (#1799). */
export const planBoardKey = 'e2e0'.repeat(16);

// Lane 0's ports by role, as supabase/config.toml sets them. The path is from the repository root: Playwright compiles
// this file to CommonJS, where import.meta does not exist.
const portKeys = {
 api: 'api.port', db: 'db.port', shadow: 'db.shadow_port', pooler: 'db.pooler.port', studio: 'studio.port',
 mail: 'local_smtp.port', analytics: 'analytics.port',
};
export function stackPortsOf(config) {
 const found = {};
 let section = '';
 for (const line of config.split('\n')) {
  section = line.match(/^\[([^\]]+)\]$/)?.[1] ?? section;
  const port = line.match(/^(port|shadow_port) = (\d+)$/);
  if (port) found[`${section}.${port[1]}`] = Number(port[2]);
 }
 return Object.fromEntries(Object.entries(portKeys).map(([role, key]) => {
  if (!(key in found)) throw new Error(`supabase/config.toml sets no ${key}`);
  return [role, found[key]];
 }));
}
export const stackPorts = stackPortsOf(readFileSync('supabase/config.toml', 'utf8'));
// Each lane moves every port by 100 (24321 -> 24421 for lane 1), as local-db.sh writes them.
export const portOf = (role, n = lane) => stackPorts[role] + 100 * n;
const ports = Object.values(stackPorts);
// Every port any lane's stack binds. The range lies below ephemeralPorts, the ports the kernel hands an outgoing
// connection and Docker gives a container published without a host port (#1621): a socket the hosted runner's own agents
// opened before the job (run 47563414007 found them on 54378 and 54450, then inside the old 54320-54929) held a lane's
// port, and Docker cannot bind a port a connected socket holds (run 47565798322 proved it on the runner's kernel). No
// reservation helps there: net.ipv4.ip_local_reserved_ports moves nothing already bound (#225 reserved the old range).
export const stackPortRange = `${Math.min(...ports)}-${Math.max(...ports) + 100 * (maxLanes - 1)}`;
/**
 * The ports of the production-shaped suite (scripts/proxy-stack.sh, playwright.proxy.config.ts), in the range above but
 * on no lane's port (a lane's are x20-x29). Its Caddy serves https on proxyPort, never on 443 (#2921): a listener on 443
 * on one of the hosted runner's addresses made Caddy's bind of :443 fail (run 48948852146). The browser still reaches
 * the public origin with no port, through the tunnel on proxyTunnelPort (scripts/proxy-tunnel.mjs).
 */
export const proxyPort = 24443;
export const proxyTunnelPort = 24444;
/** Linux's default net.ipv4.ip_local_port_range, which the hosted runner keeps (run 47565798322 printed it). */
export const ephemeralPorts = '32768-60999';
/** The inbox of lane n's stack; cloud:up prints lane 0's whatever lane the shell names (#1651). */
export const mailOf = (n = lane) => `http://127.0.0.1:${portOf('mail', n)}`;
export const mail = mailOf();
export const inbox = `${mail}/api/v1/messages`;
// `npx supabase db query` and `supabase status` in the tests reach this lane's stack.
if (lane > 0) process.env.SUPABASE_WORKDIR = workdirOf(lane);

// A free loopback port, found by binding one and letting go: for a test's stub server to listen on (#2555). Until that
// server listens, the kernel can hand the port to another test file's `listen(0)`: a program that can listen on another
// loopback address takes ownAddress() instead (#5627).
export const freePort = () => new Promise(resolve => {
 const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});
let addressesTaken = 0;
/**
 * A loopback address no other test process is handed, for a program told its address before it starts (#5627). The host
 * is this process's own, from its PID (at most 22 bits, so 127.64.0.0 to 127.127.255.255, never a lane's 127.0.0.x), and
 * the port lies below ephemeralPorts, so no `listen(0)`, on every address or on one, is given it. Each call gives another.
 */
export const ownAddress = () => {
 const host = `127.${64 + (process.pid >> 16 & 63)}.${process.pid >> 8 & 255}.${process.pid & 255}`, port = 8700 + addressesTaken++;
 return { host, port, address: `http://${host}:${port}` };
};
