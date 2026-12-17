import { test, expect, type Page, type Response } from './offline-browser';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { answersRead, completeFrom, watchAnswers } from '../scripts/pair-answer-whole.mjs';

// #3619: the pair handoff proof (scripts/check-install-pair-handoff.mjs pressTheme) credits a Server Action as
// acknowledged only when its answer reached the tab whole. Playwright's `finished()` never resolved for one, so every
// save read unfinished. The tab now reads each answer itself from a clone (scripts/pair-answer-whole.mjs); here, on a
// local stub that answers a POST carrying `next-action` as the gateway marks it (`X-Pair-Request`), a whole answer is
// complete, one the page lets go of once it has its first rows (as a Settings save does after its value) is complete
// too, and one the connection cut off mid-body is not.

const answers: Record<string, (res: ServerResponse) => void> = {
  // Whole, its length declared.
  whole: res => { res.writeHead(200, { 'content-type': 'text/x-component', 'content-length': 11 }); res.end('hello world'); },
  // `Content-Length: 11`, closed after 5 bytes.
  cut: res => { res.writeHead(200, { 'content-type': 'text/x-component', 'content-length': 11 }); res.write('hello'); setTimeout(() => res.socket?.destroy(), 100); },
  // A streamed answer whose rest comes after the page has stopped reading it.
  streamed: res => { res.writeHead(200, { 'content-type': 'text/x-component' }); res.write('0:{"a":""}\n'); setTimeout(() => res.end('1:{"rest":true}\n'), 400); },
  // A streamed answer the connection cut off before its end.
  'streamed-cut': res => { res.writeHead(200, { 'content-type': 'text/x-component' }); res.write('0:{"a":""}\n'); setTimeout(() => res.socket?.destroy(), 100); },
};

let origin = '';
const server = createServer((req, res) => {
  if (req.method !== 'POST') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>stub</title>'); return; }
  req.resume();
  req.on('end', () => { res.setHeader('x-pair-request', String(req.headers['x-pair-ask'])); answers[new URL(req.url ?? '/', origin).pathname.slice(1)](res); });
});
test.beforeAll(async () => { await new Promise<void>(done => server.listen(0, '127.0.0.1', done)); origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
test.afterAll(async () => { await new Promise(done => server.close(done)); });

/** One Server Action asked from the tab as Next asks it, its answer read by the page (`read` its whole body, `first` only
 * its first chunk, then let go), then judged as pressTheme judges it. */
async function asked(page: Page, kind: string, read: 'read' | 'first') {
  await watchAnswers(page);
  const seen: { status: number, request: string | null, complete?: boolean }[] = [];
  const listen = (response: Response) => { if (response.request().headers()['next-action']) seen.push({ status: response.status(), request: response.headers()['x-pair-request'] ?? null }); };
  page.on('response', listen);
  await page.evaluate(async ({ kind, read }) => {
    try {
      const answer = await fetch(`/${kind}`, { method: 'POST', headers: { 'next-action': 'stub', 'x-pair-ask': kind }, body: '[]' });
      const reader = (answer.body as ReadableStream<Uint8Array>).getReader();
      if (read === 'read') for (;;) { if ((await reader.read()).done) break; }
      else { await reader.read(); await reader.cancel(); }
    } catch { /* a cut-off answer fails the page's read: the page says nothing was saved */ }
  }, { kind, read });
  // Until Playwright saw the answer and the tab's read of every answer has ended, whole or cut.
  await expect.poll(async () => seen.length === 1 && (await answersRead(page)).every(entry => entry.whole !== null)).toBe(true);
  page.off('response', listen);
  return completeFrom(seen, await answersRead(page));
}

test('a Server Action answer is complete only when the tab received all of it, however the page read it', async ({ page }) => {
  await page.goto(origin);
  expect(await asked(page, 'whole', 'read')).toEqual([{ status: 200, request: 'whole', complete: true }]);
  expect(await asked(page, 'cut', 'read')).toEqual([{ status: 200, request: 'cut', complete: false }]);
  // The page has its value from the first rows and lets go; the rest still arrives: no cut, whole.
  expect(await asked(page, 'streamed', 'first')).toEqual([{ status: 200, request: 'streamed', complete: true }]);
  expect(await asked(page, 'streamed-cut', 'first')).toEqual([{ status: 200, request: 'streamed-cut', complete: false }]);
  // Every answer the tab read, in the order they came.
  expect((await answersRead(page)).map(entry => entry.whole)).toEqual([true, false, true, false]);
});
