import { test, expect } from './fresh-seed';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { appOrigin } from './lane.mjs';
import { signIn } from './sign-in';

// #2392: a page whose server-drawn tree reaches the browser in pieces must hydrate without React error #418, however
// late a piece comes. The Shell is an async server component, so Next sends its tree as a row of its own after the
// page's HTML; when the page's scripts ran before that row had arrived, React drew the workspace div again, found the
// page's own HTML inside it and fell back to drawing the whole page in the browser (#418). A loaded CI met it by
// chance, so this holds the rest of the HTML back before each of the page's first 23 scripts in turn (fewer on a page with fewer; a proxy of the test's own, in
// front of the app) and fails on any error the page reports: tests/offline-browser.ts fails a test naming it.
// Next 15 wrote each flight row as a script of its own, and the cuts were made after each; Next 16 sends a page's rows
// that are ready together, in one script, so the cuts are made before every script of the page, the page's own code and
// its flight row alike: whatever runs first, the rest arrives late (#2886).
// The most places cut at, and how long the rest of the page waits after the place it was cut at.
const mostPlaces = 24;
const heldMs = 700;
let proxy: Server | undefined;
let cut = -1;
test.afterEach(() => { proxy?.closeAllConnections(); proxy?.close(); proxy = undefined; });

async function listen() {
  const target = new URL(appOrigin);
  proxy = createServer((req, res) => {
    const headers = { ...req.headers, host: target.host };
    delete headers['accept-encoding'];
    const up = request({ host: target.hostname, port: target.port, method: req.method, path: req.url, headers }, answer => {
      const html = String(answer.headers['content-type'] ?? '').includes('text/html') && answer.statusCode === 200 && cut >= 0;
      if (!html) { res.writeHead(answer.statusCode ?? 502, answer.headers); answer.pipe(res); return; }
      const chunks: Buffer[] = [];
      answer.on('data', (chunk: Buffer) => chunks.push(chunk));
      answer.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const marks = [...body.matchAll(/<script[\s>]/g)].map(mark => mark.index!);
        const at = cut >= marks.length ? body.length : marks[cut];
        const sent = { ...answer.headers, 'x-cut-places': String(marks.length), 'transfer-encoding': 'chunked' };
        delete sent['content-length'];
        res.writeHead(200, sent);
        res.write(body.slice(0, at));
        setTimeout(() => res.end(body.slice(at)), heldMs);
      });
    });
    up.on('error', () => { res.statusCode = 502; res.end(); });
    req.pipe(up);
  });
  await new Promise<void>(done => proxy!.listen(0, target.hostname, done));
  return `http://${target.hostname}:${(proxy.address() as AddressInfo).port}`;
}

for (const [name, path] of [
  ['the board', '/c/rs-learning/work/kanban'],
  ['Settings', '/c/rs-learning/settings'],
  ['Settings › Models, with its parts streaming in', '/c/rs-learning/settings?section=models'],
  ['the Plan board', '/c/rs-learning/plan'],
] as const) {
  test(`${name} hydrates with no error however late the rows of its page arrive`, async ({ page }) => {
    test.setTimeout(300_000);
    await signIn(page, 'omar@example.com', path);
    const origin = await listen();
    // The session cookie is the address's, not the port's: the same person is signed in through the proxy.
    let places = 0;
    for (let at = 1; at < (places || mostPlaces) && at < mostPlaces; at++) {
      cut = at;
      const answer = await page.goto(`${origin}${path}`);
      expect(new URL(page.url()).origin, `cut ${at}: the page stayed on the proxy`).toBe(origin);
      // The page asked for is the page drawn (the board's old and home addresses redirect or draw another page).
      expect(new URL(page.url()).pathname, `cut ${at}: the page was not redirected`).toBe(new URL(path, origin).pathname);
      await expect(page.locator('main').first(), `cut ${at}: the page is drawn`).toBeVisible();
      places = Number(answer?.headers()['x-cut-places'] ?? 0);
      expect(places, `cut ${at}: the page has scripts`).toBeGreaterThan(0);
      // A page that fell back to drawing in the browser reports #418 as its root commits, before its controls have handlers.
      await expect(page.locator('[data-workspace]').first(), `cut ${at}: the page hydrated`).toBeWired();
    }
    expect(places, 'more than one script, so the sweep held something back').toBeGreaterThan(2);
  });
}
