import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect, type Route } from './offline-browser';
import { writesAnswered, writesOut } from './writes';

// #4772: what a spec reads of the database is read once the writes its pages sent are answered (tests/writes.ts). The pages and
// their answers are the test's own.
const origin = 'http://127.0.0.1/';

test('the wait ends as the last write a page sent is answered, and a read is none to wait for', async ({ page }) => {
  const held: { [path: string]: Route } = {};
  await page.route('**/*', route => { const { pathname } = new URL(route.request().url()); if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }); held[pathname] = route; });
  await page.goto(origin);
  await page.evaluate(() => { void fetch('/read'); void fetch('/first', { method: 'POST' }); void fetch('/second', { method: 'DELETE' }); });
  await expect.poll(() => Object.keys(held).length).toBe(3);
  const order: string[] = [];
  const waited = writesAnswered().then(() => order.push('waited'));
  await held['/first'].fulfill({ status: 204 }); order.push('first');
  await held['/second'].fulfill({ status: 204 }); order.push('second');
  await waited;
  expect(order).toEqual(['first', 'second', 'waited']);
  await writesAnswered();
  await held['/read'].fulfill({ status: 204 });
});

test('a write whose page closed is over, and one the test holds back does not hold the test', async ({ page, context }) => {
  await context.route('**/*', route => new URL(route.request().url()).pathname === '/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : undefined);
  await page.goto(origin);
  await Promise.all([page.waitForRequest('**/held'), page.evaluate(() => { void fetch('/held', { method: 'POST' }); })]);
  await writesAnswered();
  expect(writesOut(), 'the held write is still out, and the test went on').toBe(1);
  await page.close();
  await expect.poll(writesOut).toBe(0);
});

test('a write is over once its answer has come, though the page reads no more of it than its status', async ({ page }) => {
  // The answer's head comes, and the rest of it never: what the browser says of an answer whose page has read its status alone.
  const server = createServer((request, response) => {
    if (request.method === 'GET') { response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>'); return; }
    response.writeHead(410, { 'content-type': 'application/json' }).write('{');
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  try {
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    expect(await page.evaluate(async () => (await fetch('/spent', { method: 'POST' })).status)).toBe(410);
    await expect.poll(writesOut).toBe(0);
  } finally { server.closeAllConnections(); server.close(); }
});

test('a write the test holds back is waited for once, not again before each read after it', async ({ page, context }) => {
  await context.route('**/*', route => new URL(route.request().url()).pathname === '/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : undefined);
  await page.goto(origin);
  await Promise.all([page.waitForRequest('**/held'), page.evaluate(() => { void fetch('/held', { method: 'POST' }); })]);
  await writesAnswered();
  // Asked again it answers at once: before anything of the page's own can end the wait, and with no time measured.
  const again = Promise.race([writesAnswered().then(() => 'at once'), page.evaluate(() => 1).then(() => page.evaluate(() => 'waited'))]);
  expect(await again).toBe('at once');
  expect(writesOut()).toBe(1);
});

test('a page is left once the writes sent are answered, and one the test holds back is left behind', async ({ page, context }) => {
  // The server says what is saved, and the write is answered a while after the test has seen it was asked.
  let saved = false;
  const held: Route[] = [];
  await context.route('**/*', route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><p>${saved ? 'saved' : 'as before'}</p>` });
    held.push(route);
  });
  await page.goto(origin);
  for (const leave of [() => page.goto(origin), () => page.reload()]) {
    saved = false;
    await page.evaluate(() => { void fetch('/save', { method: 'POST' }); });
    await expect.poll(() => held.length).toBe(1);
    // The answer comes only once the page has been told to leave.
    const left = leave();
    await page.evaluate(() => 1).catch(() => {});
    saved = true;
    await held.pop()!.fulfill({ status: 204 }).catch(() => {});
    await left;
    await expect(page.locator('p')).toHaveText('saved');
  }
  await page.evaluate(() => { void fetch('/save', { method: 'POST' }); });
  await expect.poll(() => held.length).toBe(1);
  await page.goto(origin);
  await expect(page.locator('p')).toHaveText('saved');
});
