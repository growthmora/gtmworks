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
