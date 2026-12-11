import { test, expect } from './fresh-seed';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { appOrigin } from './lane.mjs';
import { signIn } from './sign-in';
import { hydrated } from './hydrated';

// #2392: a page whose server-drawn tree reaches the browser in pieces must hydrate without React error #418, however
// late a piece comes. The Shell is an async server component, so Next sends its tree as a row of its own after the
// page's HTML; when the page's scripts ran before that row had arrived, React drew the workspace div again, found the
// page's own HTML inside it and fell back to drawing the whole page in the browser (#418). A loaded CI met it by
// chance, so this holds the HTML back at every row of the page's flight data in turn (a proxy of the test's own, in
// front of the app) and fails on any error the page reports: tests/offline-browser.ts fails a test naming it.
const cuts = 24;
const held = 700;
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
        const marks = [...body.matchAll(/<script>self\.__next_f\.push\(\[1,/g)].map(mark => mark.index!);
        const at = cut >= marks.length ? body.length : marks[cut];
        const sent = { ...answer.headers, 'x-flight-rows': String(marks.length), 'transfer-encoding': 'chunked' };
        delete sent['content-length'];
        res.writeHead(200, sent);
        res.write(body.slice(0, at));
        setTimeout(() => res.end(body.slice(at)), held);
      });
    });
    up.on('error', () => { res.statusCode = 502; res.end(); });
    req.pipe(up);
  });
  await new Promise<void>(done => proxy!.listen(0, target.hostname, done));
  return `http://${target.hostname}:${(proxy.address() as AddressInfo).port}`;
}

for (const [name, path] of [
  ['the board', '/c/rs-learning'],
  ['Settings, with its parts streaming in', '/c/rs-learning/settings?section=models'],
  ['the Plan board', '/c/rs-learning/plan'],
] as const) {
  test(`${name} hydrates with no error however late the rows of its page arrive`, async ({ page }) => {
    test.setTimeout(300_000);
    await signIn(page, 'omar@example.com', path);
    const origin = await listen();
    // The session cookie is the address's, not the port's: the same person is signed in through the proxy.
    let rows = 0;
    for (let at = 1; at < Math.min(cuts, rows || cuts); at += 2) {
      cut = at;
      const answer = await page.goto(`${origin}${path}`);
      expect(new URL(page.url()).origin, `cut ${at}: the page stayed on the proxy`).toBe(origin);
      rows = Number(answer?.headers()['x-flight-rows'] ?? 0);
      expect(rows, `cut ${at}: the page has flight rows`).toBeGreaterThan(0);
      await hydrated(page.locator('[data-workspace]').first());
      // A recoverable error is reported as the root commits; the page's report reaches the test's fixture after it.
      await page.waitForTimeout(300);
      // #2564: a second section#md-jobs was seen once while Settings › Models streamed in; no id is drawn twice at any row.
      const twice = await page.evaluate(() => { const seen = new Set<string>(); const dupes = new Set<string>(); for (const { id } of document.querySelectorAll('[id]')) { if (seen.has(id)) dupes.add(id); seen.add(id); } return [...dupes]; });
      expect(twice, `cut ${at}: ids drawn twice`).toEqual([]);
    }
    expect(rows, 'more than one row, so the sweep held something back').toBeGreaterThan(2);
  });
}
