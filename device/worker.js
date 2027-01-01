// The Device app's service worker (#5796, ADR 0115): it keeps the app's files on the device, so an address of a moved screen opens
// when the install does not answer. It answers two things and lets everything else go to the install untouched: those addresses,
// which the install answers while it can, and the app's own files, each under a name that carries its content. What was read is not
// its to keep (device/kept.ts). One worker is one release: device/vite.config.mts writes its `release` in as it is built, and
// app/device/worker/route.ts serves it.
/* global release */
const { build, start, files, folder, moved } = release;
const ours = 'gtmworks-app:', kept = `${ours}${build}`, startPage = '/device';
const screens = moved.map(path => new RegExp(path));
// An install that takes this long to answer an address answers nobody.
const answerWithin = 5000;
// How many files are asked for side by side, so what the page itself asks for is never held up.
const atOnce = 3;

async function got(address) {
  const answer = await fetch(address, { priority: 'low' });
  if (!answer.ok) throw new Error(`${address} was answered with status ${answer.status}`);
  return answer;
}
/** Whether an answer is the page that starts this release, and no newer one's. */
const startsThis = async answer => answer.ok && (await answer.text()).includes(start);

/** What a page sends as it goes (that a chat is no longer on a screen, a whiteboard's last change) never comes round by this worker: the
 * browser lets go of such a request with its page while it asks a worker that leaves it alone, and it is lost. So every write goes straight to
 * the install. A browser without these routes asks the worker, as before. */
async function writesPass(event) {
  try { await event.addRoutes(['POST', 'PUT', 'PATCH', 'DELETE'].map(requestMethod => ({ condition: { requestMethod }, source: 'network' }))); } catch { /* Not in this browser. */ }
}

self.addEventListener('install', event => event.waitUntil((async () => {
  await writesPass(event);
  const cache = await caches.open(kept), waiting = [...files];
  const bring = async () => { for (let file; (file = waiting.pop());) if (!await cache.match(file)) await cache.put(file, await caches.match(file, { ignoreVary: true }) ?? await got(file)); };
  await Promise.all(Array.from({ length: atOnce }, bring));
  const page = await got(startPage);
  if (!await startsThis(page.clone())) throw new Error('Another release serves by now');
  await cache.put(startPage, page);
  // A page of the release before goes on with the files kept for it, so this one waits for no page to close.
  await self.skipWaiting();
})()));

// The release before is kept too, for the pages still open from it. One that was never brought whole has no start page, and goes.
self.addEventListener('activate', event => event.waitUntil((async () => {
  const older = (await caches.keys()).filter(name => name.startsWith(ours) && name !== kept);
  const whole = await Promise.all(older.map(name => caches.match(startPage, { cacheName: name }))), before = older.filter((_, at) => whole[at]).at(-1);
  await Promise.all(older.filter(name => name !== before).map(name => caches.delete(name)));
  await self.clients.claim();
})()));

/** An address of a moved screen: the install's own answer, and the kept page that starts the app where it gives none. */
async function opened(event) {
  const asked = fetch(event.request);
  const answer = await Promise.race([asked.catch(() => null), new Promise(resolve => setTimeout(resolve, answerWithin, null))]);
  // A gateway with no server behind it answers 502 to 504.
  if (answer && !(answer.status >= 502 && answer.status <= 504)) {
    // The page that starts the app carries the marks this browser's cookies ask for: the newest is the one kept.
    const page = answer.clone();
    event.waitUntil((async () => { if (await startsThis(page.clone())) await (await caches.open(kept)).put(startPage, page); })().catch(() => undefined));
    return answer;
  }
  return await caches.match(startPage, { cacheName: kept }) ?? asked;
}
async function file(event) {
  const held = await caches.match(event.request, { ignoreVary: true });
  if (held) return held;
  const answer = await fetch(event.request);
  if (answer.ok) { const copy = answer.clone(); event.waitUntil((async () => { await (await caches.open(kept)).put(event.request, copy); })().catch(() => undefined)); }
  return answer;
}
self.addEventListener('fetch', event => {
  const { request } = event, { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin || request.method !== 'GET') return;
  if (request.mode === 'navigate') {
    const path = /^\/c\/[^/]+\/(.+?)\/?$/.exec(pathname)?.[1];
    if (path && screens.some(screen => screen.test(path))) event.respondWith(opened(event));
  } else if (pathname.startsWith(folder)) event.respondWith(file(event));
});
