import { openedMember } from '../opened-row';
import { test, expect, type Page } from '../offline-browser';

import { signIn } from '../sign-in';

// Everything here runs against the production image behind a reverse proxy on https://app.gtmworks.test, an origin with
// no port, as a public install's (#2921).
// What the browser sees is printed ("[evidence] ...") so a failure shows the failing request or error, not a guess.
function watch(page: Page) {
  page.on('console', message => { if (['error', 'warning'].includes(message.type())) console.log(`[evidence] console ${message.type()}: ${message.text()}`); });
  page.on('pageerror', error => console.log(`[evidence] page error: ${error.message}`));
  page.on('requestfailed', request => console.log(`[evidence] request failed: ${request.method()} ${request.url()} ${request.failure()?.errorText}`));
  page.on('response', response => {
    const request = response.request();
    if (request.method() === 'POST' || response.status() >= 400) console.log(`[evidence] ${request.method()} ${response.url()} -> ${response.status()}`);
  });
}

// Next.js keeps an empty role=alert region of its own for screen readers.
const alerts = (page: Page) => page.locator('[role=alert]:not(#__next-route-announcer__)');

test('the page is served over https from the public host name through the proxy', async ({ page }) => {
  watch(page);
  const response = await page.goto('/sign-in');
  expect(response?.headers()['via']).toContain('Caddy');
  expect(new URL(page.url()).protocol).toBe('https:');
  expect(new URL(page.url()).hostname).toBe('app.gtmworks.test');
});

test('a Company page tells the gateway to pass it as it renders, and an API answer keeps its own head', async ({ page }) => {
  watch(page);
  await signIn(page, 'omar@example.com', '/c/rs-learning/home');
  // nginx holds a streamed answer until its end unless the answer says not to (#852): the install's gateway keeps its
  // default (buffering on) at `location /`, and the app's pages carry the refusal instead (next.config.mjs).
  expect((await page.goto('/c/rs-learning/home'))?.headers()['x-accel-buffering']).toBe('no');
  // The live stream sets the same header itself (app/api/conversation-live/route.ts:34), and no other API answer the
  // app writes gains one: the refusal is the pages'.
  expect((await page.goto('/api/health'))?.headers()['x-accel-buffering']).toBeUndefined();
});

test('Make an invite link shows it on the public origin, and the new Person joins through it', async ({ page, context }) => {
  watch(page);
  // Only the Owner makes a link (#950), from the Members settings overlay.
  await signIn(page, 'omar@example.com', '/c/rs-learning/settings?section=members');
  await page.getByRole('button', { name: 'Make an invite link' }).click();
  await page.getByLabel('Person’s name').fill('Proxy Invited');
  await page.getByRole('button', { name: 'Make link' }).click();
  const link = await page.getByRole('textbox',{name:'Invite link for Proxy Invited'}).inputValue();
  expect(link.startsWith('https://app.gtmworks.test/join#code=')).toBe(true);
  await context.clearCookies();
  await page.goto(link);
  // A new Person chooses a password on the link's page before the Company opens (#41, #950).
  await page.getByLabel('Your name').fill('Proxy Invited');
  await page.getByLabel('Email').fill('proxy-invited@example.com');
  await page.getByLabel('Password', { exact: true }).fill('proxy-invited-password');
  await page.getByLabel('Confirm password').fill('proxy-invited-password');
  await page.getByRole('button', { name: 'Join and sign in' }).click();
  // The Company opens on Chats (#3701): its main Agent's Team chat, or a new chat while it has no Agent.
  await expect(page).toHaveURL(/\/c\/rs-learning\/(?:chat|team\/[0-9a-f-]{36})$/);
  await expect(page.locator('.chat')).toBeVisible();
});

test('the old all-companies address is not found through the proxy', async ({ page }) => {
  watch(page);
  // Omar is the Owner of every seeded company; there is no list of companies beyond his own.
  await signIn(page, 'omar@example.com', '/c/rs-learning/settings');
  expect((await page.goto('/all-brands'))?.status()).toBe(404);
});

test('a server action whose request fails shows an error and reports it', async ({ page, clientErrors }) => {
  clientErrors.expect({ source: 'server-action', message: 'Failed to fetch' }); // the aborted save below
  watch(page);
  await signIn(page, 'manager@example.com', '/c/rs-learning/settings?section=members');
  await page.route('**/c/rs-learning/settings*', route => route.request().method() === 'POST' ? route.abort() : route.continue());
  // The failed request is reported to the server's log with where it happened, so a live failure can be read from `docker logs`.
  const reported = page.waitForRequest(request => request.url().endsWith('/api/client-errors') && request.postDataJSON()?.source === 'server-action');
  // A Manager's change of a Viewer's Role in Settings › Members (#1351), a server action; the request is aborted, so
  // nothing changes.
  await openedMember(page.getByRole('main', { name: 'Settings' }), 'مشاهد');
  await page.getByRole('combobox', { name: 'Member role · مشاهد', exact: true }).selectOption('contributor');
  await page.getByRole('button', { name: 'Save · مشاهد' }).click();
  await expect(alerts(page).first()).toBeVisible({ timeout: 10000 });
  expect((await reported).postDataJSON()).toMatchObject({ source: 'server-action', path: '/c/rs-learning/settings' });
});

test('a rejection nobody handled is shown on the page', async ({ page, clientErrors }) => {
  clientErrors.expect({ source: 'promise', message: 'forced failure' });
  await page.goto('/sign-in');
  await expect(alerts(page)).toHaveCount(0);
  // The notice listens once the page's first draw is wired (the root layout says so last, lib/wired.tsx); a rejection
  // forced before that has no listener yet. The rejection is no act of the test's, so the test waits for the page itself.
  await expect(page.locator('html')).toBeWired();
  await page.evaluate(() => { void Promise.reject(new Error('forced failure')); });
  await expect(alerts(page)).toContainText('Something went wrong');
});
