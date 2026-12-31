import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// gtmworks's web server (#713, ADR 0060): Next.js serves every page and route through its own custom-server API, and
// this server takes the WebSockets gtmworks carries itself on its own address: the live stream of an Agent's Screen
// (lib/screen-stream.mjs), an open board's live changes (lib/board-stream.mjs, #840), the wake word's listener
// (lib/wake-stream.mjs, #1506), and the sockets of each Company's
// Hermes dashboard (lib/engine-dashboard.mjs, #869) and of its Plan board Add-on (lib/plan-board-gate.mjs, #1366). In development every other upgrade (the hot reload) is Next's, which
// attaches its own handler on the first request and leaves a path it has no route for alone; in production nothing else
// upgrades, so any other upgrade is ended (lib/web-upgrades.mjs).
//   node scripts/web-server.mjs [--dev]      PORT (default 3000) names the port.
// In the release image the app is Next's standalone build at the folder above this file, with no next.config.mjs: the
// build's own resolved config is read from .next/required-server-files.json, as Next's generated server.js embeds it,
// and the server listens on HOSTNAME as that one does. From a checkout it listens on every address, or on the one
// GTMWORKS_WEB_HOST names (a test's own, tests/lane.mjs ownAddress, #5692).
const { builtIdentity } = await import('../lib/build-identity.mjs');
const dev = process.argv.includes('--dev');
const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
const standalone = !dev && !existsSync(join(dir, 'next.config.mjs'));
if (standalone) {
  process.env.NODE_ENV = 'production';
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(JSON.parse(readFileSync(join(dir, '.next/required-server-files.json'), 'utf8')).config);
} else if (!dev && !process.env.NEXT_DEPLOYMENT_ID) {
  // A production server started from a checkout loads next.config.mjs again, which does not know the identity its build
  // was given (#3525, lib/build-identity.mjs): it serves with that one, so its pages and its build's files agree.
  const id = builtIdentity(dir);
  if (id) process.env.NEXT_DEPLOYMENT_ID = id;
}
// What this process is while two versions of gtmworks run (#4495, lib/web-place.mjs), read before anything asks.
const { startsAs } = await import('../lib/takeover.mjs');
const startsWith = await startsAs();
if (startsWith) process.env.GTMWORKS_WEB_ROLE = startsWith;
// A server-side read cut by a reload of the gateway is asked again once (lib/fetch-retry.mjs, #3591), before Next or any
// database client takes the global fetch.
const { installFetchRetry } = await import('../lib/fetch-retry.mjs');
installFetchRetry();
const port = Number.parseInt(process.env.PORT ?? '', 10) || 3000;
const host = standalone ? process.env.HOSTNAME || '0.0.0.0' : process.env.GTMWORKS_WEB_HOST || undefined;
// The browser suite's movable clock (#2753, lib/test-hooks.mjs), before anything reads the time; null on an install.
const { testClock } = await import('../lib/test-hooks.mjs');
const clock = testClock();
const { default: next } = await import('next');
const { screenStreams, screenStreamPath } = await import('../lib/screen-stream.mjs');
const { boardStreams, boardStreamPath } = await import('../lib/board-stream.mjs');
const { wakeStreams, wakeStreamPath } = await import('../lib/wake-stream.mjs');
const { whiteboardStreams, whiteboardStreamPath } = await import('../lib/whiteboards/stream.mjs');
const { webUpgrades } = await import('../lib/web-upgrades.mjs');
const { dashboardSockets } = await import('../lib/engine-dashboard.mjs');
const { planBoardSockets } = await import('../lib/plan-board-gate.mjs');
const { markPeer } = await import('../lib/client-address.mjs');
const { refuseForeignFrames } = await import('../lib/frame-ancestors.mjs');
const { keepRenderedSearch } = await import('../lib/rendered-search.mjs');
const { follows, movedAway } = await import('../lib/holding.mjs');
const { holdingDoor, holdingUpgrades, passesOn } = await import('../lib/holding-door.mjs');
const { handBack } = await import('../lib/takeover.mjs');
const { pageOpenPath, pagesOpen } = await import('../lib/page-open.mjs');
const { holdWhole } = await import('../lib/whole-answer.mjs');
const { drainOnClose } = await import('../lib/graceful-close.mjs');
const { guardUpgrades, packedFiles, requestUrl, webRequests, webUpgrade } = await import('./web-requests.mjs');

// Which files start the Device app (#5783, app/device/route.ts): the build's own, or built as they are asked for in development.
const { builtStart, startsDeviceApp } = await import('../lib/device-files.mjs');
startsDeviceApp(dev ? (await import('../lib/device-dev.mjs')).developedStart(dir) : builtStart(join(dir, '.next')));

const app = next({ dev, dir, port, hostname: host ?? 'localhost' });
await app.prepare();
const nextHandler = dev ? app.getRequestHandler() : packedFiles(dir, app.getRequestHandler());
const { openTurnsAnswer, openTurnsPath, ownerKeyHeader } = await import('../lib/open-turns-read.mjs');
const { isUuid } = await import('../lib/uuid.mjs');
// A page process's owner read is one tiny answer asked on every Company render (#3532, #3755): answered here, before
// Next's routing and proxy, so a render costs the owner one small callback instead of a whole page request's overhead.
/** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response @param {URL} url */
const handleOpenTurns = (request, response, url) => {
 if (request.method !== 'GET' || url.pathname !== openTurnsPath) return false;
 const company = url.searchParams.get('company');
 void openTurnsAnswer({ key: request.headers[ownerKeyHeader] ?? null, company: isUuid(company) ? company : null }).then(({ status, body }) => {
  const text = JSON.stringify(body);
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  response.end(text);
 }, () => {
  const text = '{"error":"failed"}';
  response.writeHead(500, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  response.end(text);
 });
 return true;
};
// Which web process holds the Turns, the Screens and the boards' streams can change while this one runs (#4494): the door
// passes on, or keeps waiting, what is another's (lib/holding-door.mjs).
const handle = holdingDoor(webRequests({ openTurnsPath, openTurns: handleOpenTurns, next: nextHandler }));
// Each request carries its own connection's address, over anything a client sent under that name (lib/client-address.mjs),
// and every response refuses to be framed by another site but a Plan card's embed view (lib/frame-ancestors.mjs, #1954, #1789).
// No answer carries the empty rewritten query Next 16 writes for an intercepted route (lib/rendered-search.mjs, #2886).
// A page process (#3523) sends each answer whole, so one that freezes part-way has sent nothing and the gateway asks A
// (lib/whole-answer.mjs, #3687); the hold comes first, so every wrapper after it writes through it.
const page = () => !follows();
const server = createServer((request, response) => { if (clock?.(requestUrl(request.url)?.pathname, request, response)) return; if (page() && !passesOn(request)) holdWhole(response); markPeer(request); refuseForeignFrames(response, request.url); keepRenderedSearch(response); void handle(request, response); });
// A page process (#3523) takes no WebSocket: every upgrade is refused (lib/web-upgrades.mjs).
const upgrade = webUpgrades({ dev, page, streams: { [screenStreamPath]: screenStreams(), [boardStreamPath]: boardStreams(), [wakeStreamPath]: wakeStreams(), [whiteboardStreamPath]: whiteboardStreams() }, dashboard: dashboardSockets(), planBoard: planBoardSockets() });
// An upgrade this server takes is never seen by Next's own handler, which it attaches to this server on the first
// request and which ends any upgrade on a path an app route matches (a Company's Hermes dashboard, #869).
const pageOpen = pagesOpen({ build: dev ? null : builtIdentity(dir) });
const held = holdingUpgrades((url, request, socket, head) => {
 if ([screenStreamPath, boardStreamPath, wakeStreamPath, whiteboardStreamPath].includes(url.pathname)) return upgrade(url, request, socket, head);
 // A page's socket that no stream of gtmworks's closes itself (a Hermes dashboard's, the Plan board's) ends soon after
 // another process took over, and its page opens it there.
 const moved = movedAway();
 const end = () => { setTimeout(() => socket.destroy(), 500).unref(); };
 moved.addEventListener('abort', end, { once: true });
 socket.once('close', () => moved.removeEventListener('abort', end));
 return upgrade(url, request, socket, head);
});
// An open page's socket to its own build is this process's, whoever holds (lib/page-open.mjs).
guardUpgrades(server, webUpgrade({ upgrade: (url, request, socket, head) => url.pathname === pageOpenPath ? (void pageOpen(request, socket, head), true) : held(url, request, socket, head) }));
const keepAlive = Number.parseInt(process.env.KEEP_ALIVE_TIMEOUT ?? '', 10);
if (Number.isFinite(keepAlive) && keepAlive >= 0) server.keepAliveTimeout = keepAlive;
server.listen(port, host, () => console.log(`gtmworks is listening on ${host ?? '*'}:${port}${dev ? ' (development)' : ''}`));
// Told to stop, it takes no new connection and finishes the requests it began before it exits (lib/graceful-close.mjs,
// #3651): a page a stopping candidate was rendering reaches its visitor, never cut for the gateway to ask again.
const stopping = drainOnClose(server);
// A second signal (a stop after the one that began it) waits for the same drain rather than ending the process at once.
// One that took over from another web process gives back to it first (lib/takeover.mjs).
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { void handBack().catch(() => {}).then(() => stopping.close()).then(() => process.exit(0)); });
