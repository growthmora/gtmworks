import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type BrowserContext, type Page } from './fresh-seed';
import { chooseDoor } from './doors';
import { hide } from './held-page';
import { laneHermes } from './lane-hermes';
import { secondWeb } from './second-web';
import { signIn } from './sign-in';

// #5796: the Device app while the install does not answer, and as a new release comes. How a page knows that it is cut off is
// tests/components/install-reach.test.tsx; what is kept of a read, and for whom, tests/components/device-kept.test.tsx.
const company = '10000000-0000-0000-0000-000000000001', at = '/c/pq-learning', omar = '20000000-0000-0000-0000-000000000001', profile = `co-${company.replaceAll('-', '')}`, lead = randomUUID();
// A run's own: the lane's web server outlives the fake Hermes a run before it had, and knows a Conversation by its id.
let made = ''; const chat = (g: number) => `c5796000-0000-4000-8000-${made}${String(g).padStart(4, '0')}`;
let fake: Awaited<ReturnType<typeof laneHermes>>;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); made = randomUUID().slice(0, 8); fake = await laneHermes();
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at)
   select ('c5796000-0000-4000-8000-${made}'||lpad(g::text,4,'0'))::uuid,'${company}','${omar}','${lead}','Lead','session-${made}-'||g,now()-make_interval(hours=>g) from generate_series(1,6) g;
 end $$;`);
 for (let g = 1; g <= 6; g++) fake.settings.sessions.set(`session-${made}-${g}`, { profile, messages: [{ role: 'user', content: `Plan number ${g}`, timestamp: Math.floor(Date.now() / 1000) - g * 3600 }, { role: 'assistant', content: `The answer to plan ${g}.`, timestamp: Math.floor(Date.now() / 1000) - g * 3600 + 1 }] });
});
test.afterAll(async () => { await fake?.close(); });
test.beforeEach(async ({ context }) => { await chooseDoor(context, 'device'); });

const box = (page: Page) => page.getByLabel('Message', { exact: true });
const ready = (page: Page) => expect(box(page)).toHaveAttribute('data-early-enter-taken', '');
const line = (page: Page) => page.locator('.reach-line');
const row = (page: Page, g: number) => page.getByRole('main').locator(`a[href*="${chat(g)}"]`).first();
const answer = (page: Page, g: number) => page.locator('.msg[data-author=agent]').getByText(`The answer to plan ${g}.`);
/** The files are on the device, and what was read so far is kept: of this many addresses. */
const settled = async (page: Page, reads: number) => {
 await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
 await expect.poll(() => page.evaluate(async () => { const names = (await caches.keys()).filter(name => name.startsWith('gtmworks-reads:')); return names.length ? (await (await caches.open(names[0])).keys()).filter(({ url }) => url.includes('/api/screens/')).length : 0; })).toBeGreaterThanOrEqual(reads);
};
/** The install stopped: nothing listens at its address any more, and the computer is on its network still. */
const stopped = (context: BrowserContext) => context.route('**/*', route => route.abort('connectionrefused'));
/** The error page's own word, where there is nothing to show. */
const unread = { source: 'error-page', message: /could not be read$/ };
/** What the Engine holds of a person's words in a Conversation. */
const inEngine = (g: number, words: string) => fake.settings.sessions.get(`session-${made}-${g}`)!.messages.filter(message => message.role === 'user' && String(message.content).includes(words)).length;

test('cut off for two minutes while a reply runs and a draft is written, the app says so and goes on; back, the reply is whole, the draft is there and a message sent meanwhile stands once in the Engine', async ({ page, context }) => {
 test.setTimeout(120000); await page.clock.install(); await signIn(page, 'omar@example.com', `${at}/conversations/${chat(2)}`); await expect(answer(page, 2)).toBeVisible();
 await page.goto(`${at}/conversations`); await expect(row(page, 1)).toBeVisible(); await row(page, 1).click(); await expect(page).toHaveURL(new RegExp(chat(1))); await ready(page); await settled(page, 4);
 await box(page).fill('PARTIAL All three \nHOLD\nREPLY All three posts are ready.'); await box(page).press('Enter');
 const reply = page.locator('.msg[data-author=agent]').last(); await expect(reply).toContainText('All three', { timeout: 20000 });
 await box(page).fill('And next week?');

 await context.setOffline(true); await expect(line(page)).toContainText('No connection since');
 const live = ([...fake.settings.chat.live.values()] as { stored: string, live: string }[]).find(one => one.stored === `session-${made}-1`)!; fake.settings.chat.release(live.live);
 await page.locator('a[href$="/conversations"]').first().click(); await expect(page).toHaveURL(/\/conversations$/); await expect(row(page, 2)).toBeVisible();
 await page.clock.runFor(60_000);
 await row(page, 2).click(); await expect(answer(page, 2)).toBeVisible(); await expect(line(page)).toContainText('Last read at');
 await box(page).fill('REPLY Seen.'); await box(page).press('Enter'); await expect(page.getByText('REPLY Seen.').first()).toBeVisible();
 await page.goBack(); await expect(row(page, 1)).toBeVisible(); await row(page, 1).click(); await expect(box(page)).toHaveValue('And next week?');
 await page.clock.runFor(60_000); await expect(line(page)).toContainText('No connection since'); expect(inEngine(2, 'Seen.')).toBe(0);

 await context.setOffline(false); await expect(line(page)).toHaveCount(0, { timeout: 20000 });
 await expect(page.locator('.msg[data-author=agent]').filter({ hasText: 'All three posts are ready.' })).toHaveCount(1, { timeout: 20000 });
 await expect(box(page)).toHaveValue('And next week?');
 // It went with its chat closed, from the one on screen.
 await expect.poll(() => inEngine(2, 'Seen.'), { timeout: 20000 }).toBe(1);
 await page.goBack(); await row(page, 2).click(); await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Seen.', { timeout: 20000 });
 await page.reload(); await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Seen.', { timeout: 20000 }); expect(inEngine(2, 'Seen.')).toBe(1);
});

test('with the install stopped, a new window opens a Conversation read before, marked as last read, and reads it again once the install is back', async ({ page, context, clientErrors }) => {
 test.setTimeout(90000); clientErrors.expect(unread); await signIn(page, 'omar@example.com', `${at}/conversations/${chat(3)}`); await expect(answer(page, 3)).toBeVisible(); await settled(page, 2);
 await page.close(); await stopped(context);
 const fresh = await context.newPage(); await fresh.goto(`${at}/conversations/${chat(3)}`);
 await expect(answer(fresh, 3)).toBeVisible({ timeout: 20000 }); await expect(line(fresh)).toContainText('No connection since'); await expect(line(fresh)).toContainText('Last read at');
 // One never read has nothing to show, and says so.
 const other = await context.newPage(); await other.goto(`${at}/conversations/${chat(5)}`); await expect(other.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 20000 }); await expect(line(other)).toContainText('No connection since');
 await context.unroute('**/*');
 await expect(line(fresh)).toHaveCount(0, { timeout: 40000 }); await expect(answer(fresh, 3)).toBeVisible();
 await expect(answer(other, 5)).toBeVisible({ timeout: 40000 }); await expect(line(other)).toHaveCount(0);
});

test('a new build during a draft does not load the page, which offers it; once the message is sent and answered the page takes it', async ({ page }) => {
 test.setTimeout(90000); const second = await secondWeb();
 try {
  expect(await second.take()).toBe('took');
  await signIn(page, 'omar@example.com', `${at}/conversations/${chat(4)}`); await ready(page); await settled(page, 2);
  await box(page).fill('REPLY On it.');
  // Each look for a quiet moment asks whether leaving would be asked about (lib/quiet-moment.ts). It waits no part of a minute before the first.
  await page.evaluate(() => { const looks = { count: 0 }; Object.assign(window, { looks }); window.addEventListener('beforeunload', () => { looks.count++; }); Math.random = () => 0; });
  const looks = () => page.evaluate(() => (window as { looks?: { count: number } }).looks?.count ?? 'loaded');
  await hide(page); await second.serves('gnewer'); await expect(page.getByRole('button', { name: 'Load it now' })).toBeVisible({ timeout: 20000 });
  // More often than a page that finds two quiet moments in a row needs, and still the same page.
  await expect.poll(looks, { timeout: 20000 }).toBeGreaterThanOrEqual(4); await expect(box(page)).toHaveValue('REPLY On it.');
  // What the page holds cannot be handed over the load: pressed, the line has the browser ask first, and a person who stays loses nothing.
  await page.evaluate(() => { const set = Storage.prototype.setItem; Object.assign(window, { mend: () => { Storage.prototype.setItem = set; } }); Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
  const asked: string[] = []; page.once('dialog', ask => { asked.push(ask.type()); void ask.dismiss(); });
  await page.getByRole('button', { name: 'Load it now' }).click({ noWaitAfter: true }); await expect.poll(() => asked).toEqual(['beforeunload']);
  expect(await looks()).not.toBe('loaded'); await expect(box(page)).toHaveValue('REPLY On it.'); await page.evaluate(() => (window as unknown as { mend: () => void }).mend());
  await box(page).press('Enter'); await expect.poll(() => looks().catch(() => 0), { timeout: 30000 }).toBe('loaded');
  await expect(page.locator('.msg[data-author=agent]').last()).toContainText('On it.', { timeout: 20000 }); await ready(page); await expect(box(page)).toHaveValue(''); expect(inEngine(4, 'On it.')).toBe(1);
 } finally { await second.settle(); await second.stop(); }
});

test('after signing out, and for another person on the same browser, nothing read before is shown', async ({ page, context, clientErrors }) => {
 test.setTimeout(120000); clientErrors.expect(unread); await signIn(page, 'omar@example.com', `${at}/conversations/${chat(6)}`); await expect(answer(page, 6)).toBeVisible(); await settled(page, 2);
 const shows = async () => { await stopped(context); const fresh = await context.newPage(); await fresh.goto(`${at}/conversations/${chat(6)}`); await expect(answer(fresh, 6).or(fresh.getByRole('heading', { name: 'Could not load this page' }))).toBeVisible({ timeout: 20000 }); const text = await fresh.locator('body').innerText(); await fresh.close(); await context.unroute('**/*'); return text.includes('plan 6') || text.includes('Plan number'); };
 // Another person's session takes this one's place with no signing out.
 const other = await context.browser()!.newContext(); const theirs = await other.newPage(); await signIn(theirs, 'manager@example.com', `${at}/conversations`);
 const session = (await other.cookies()).filter(({ name }) => name.startsWith('sb-')); await other.close(); const mine = (await context.cookies()).filter(({ name }) => name.startsWith('sb-'));
 await context.clearCookies({ name: /^sb-/ }); await context.addCookies(session); expect(await shows()).toBe(false);
 await context.clearCookies({ name: /^sb-/ }); await context.addCookies(mine); expect(await shows()).toBe(true);
 // Signed out as a person signs out.
 await page.goto(`${at}/settings?section=account`); await page.getByRole('button', { name: 'Log out', exact: true }).click(); await expect(page).toHaveURL(/sign-in/);
 expect(await page.evaluate(async () => [(await caches.keys()).filter(name => name.startsWith('gtmworks-reads:')), Object.keys(sessionStorage).filter(key => key.startsWith('gw-conversation:'))])).toEqual([[], []]);
 expect(await shows()).toBe(false);
});
