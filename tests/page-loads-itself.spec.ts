import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { doorOf } from './doors';
import { hide, holdsPage } from './held-page';
import { laneHermes } from './lane-hermes';
import { secondWeb } from './second-web';
import { signIn } from './sign-in';

// #5814: a page of the version before is told on its socket that a newer one serves, and loads itself at a quiet moment with what its
// person had: their words and file in the box, the place in what they read, a reply never cut. Told here as the updater tells it, once
// another web process took over. The lane has one build, so each page comes back on the build it was of, and stays: it loads once.
const company = '10000000-0000-0000-0000-000000000001', at = '/c/pq-learning', omar = '20000000-0000-0000-0000-000000000001', profile = `co-${company.replaceAll('-', '')}`, lead = randomUUID();
// A run's own: the lane's web server outlives the fake Hermes a run before it had, and knows a Conversation by its id.
let made = ''; const chat = (g: number) => `c5814000-0000-4000-8000-${made}${String(g).padStart(4, '0')}`;
let fake: Awaited<ReturnType<typeof laneHermes>>;
let second: Awaited<ReturnType<typeof secondWeb>>;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); made = randomUUID().slice(0, 8); fake = await laneHermes();
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at)
   select ('c5814000-0000-4000-8000-${made}'||lpad(g::text,4,'0'))::uuid,'${company}','${omar}','${lead}','Lead','session-${made}-'||g,now()-make_interval(hours=>g) from generate_series(1,70) g;
 end $$;`);
 const said = (g: number, turns: number) => Array.from({ length: turns }, (_, n) => [{ role: 'user', content: `Plan number ${g}, question ${n}`, timestamp: Math.floor(Date.now() / 1000) - g * 3600 + n * 2 }, { role: 'assistant', content: `Answer ${n}. ${'A line of the plan. '.repeat(20)}`, timestamp: Math.floor(Date.now() / 1000) - g * 3600 + n * 2 + 1 }]).flat();
 for (let g = 1; g <= 70; g++) fake.settings.sessions.set(`session-${made}-${g}`, { profile, messages: said(g, g === 1 ? 60 : 1) });
 second = await secondWeb(); expect(await second.take()).toBe('took');
});
test.afterAll(async () => { await second?.settle(); await second?.stop(); await fake?.close(); });

/** The page's document, told apart from the one a load brings, with how often it looked for a quiet moment: each look asks whether
 * leaving would be asked about (lib/quiet-moment.ts). It waits no part of a minute before the first. */
const mark = (page: Page) => page.evaluate(() => { const looks = { count: 0 }; Object.assign(window, { sameDocument: looks }); window.addEventListener('beforeunload', () => { looks.count++; }); Math.random = () => 0; });
const same = (page: Page) => page.evaluate(() => 'sameDocument' in window);
/** Looked, and more often than a page that finds two quiet moments in a row needs, and still the same page. */
const stays = async (page: Page) => { await expect.poll(() => page.evaluate(() => (window as { sameDocument?: { count: number } }).sameDocument?.count ?? 'loaded'), { timeout: 20000 }).toBeGreaterThanOrEqual(4); expect(await same(page)).toBe(true); };
/** Tells the open pages of a version newer still, as each run of the updater does. */
let version = 0; const told = async () => { await second.serves(`gnewer${++version}`); };
const loaded = async (page: Page) => { await expect.poll(() => same(page).catch(() => true), { timeout: 20000 }).toBe(false); };
/** The Device app holds the page over fresh words and choices for an hour (#5796): it stays, and an hour later loads. */
const hourOn = async (page: Page) => { if (await doorOf(page.context()) === 'server') return; await stays(page); await page.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 3_600_000; }); };
const box = (page: Page) => page.getByLabel('Message', { exact: true });
const ready = (page: Page) => expect(box(page)).toHaveAttribute('data-early-enter-taken', '');

test('words and a file not sent yet are back in the box, the chat\'s tab too, and the page loads itself only once', async ({ page }) => {
 test.setTimeout(90000); let loads = 0; page.on('load', () => { loads++; });
 await page.addInitScript(() => { Math.random = () => 0; }); await signIn(page, 'omar@example.com', `${at}/conversations/${chat(2)}`); await ready(page);
 await page.locator('.composer input[type=file]').setInputFiles({ name: 'dvořák.csv', mimeType: 'text/csv', buffer: Buffer.from('week,spend\n1,100\n') });
 await box(page).fill('Read the report'); await expect(page.locator('.att-row')).toContainText('dvořák.csv');
 const tabs = await page.locator('.chat-tabs a').count(); await mark(page); await hide(page); await told(); await hourOn(page); await loaded(page);
 await ready(page); await expect(box(page)).toHaveValue('Read the report'); await expect(page.locator('.att-row')).toContainText('dvořák.csv');
 await expect(page).toHaveURL(new RegExp(`/conversations/${chat(2)}$`)); await expect(page.locator('.chat-tabs a')).toHaveCount(tabs);
 // Still of the old build, told again of the same version as its socket opened: it finds its two quiet moments, and stays.
 await mark(page); await hide(page); const before = loads; await expect.poll(() => page.evaluate(() => (window as { sameDocument?: { count: number } }).sameDocument?.count ?? 'loaded'), { timeout: 20000 }).toBe(2);
 await box(page).fill('Read the report again'); await expect(page.locator('.att-row')).toContainText('dvořák.csv'); expect([await same(page), loads]).toEqual([true, before]);
});

test('a reply that runs is never cut: the page loads once it ended, and the reply is whole', async ({ page }) => {
 test.setTimeout(90000); await signIn(page, 'omar@example.com', `${at}/conversations/${chat(3)}`); await ready(page);
 const words = 'PARTIAL All three \nHOLD\nREPLY All three posts are ready.'; await box(page).fill(words); await box(page).press('Enter');
 const reply = page.locator('.msg[data-author=agent]').last(); await expect(reply).toContainText('All three');
 await mark(page); await hide(page); await told(); await stays(page);
 const live = ([...fake.settings.chat.live.values()] as { stored: string, live: string }[]).find(one => one.stored === `session-${made}-3`)!; fake.settings.chat.release(live.live);
 await loaded(page); await expect(reply).toContainText('All three posts are ready.', { timeout: 20000 });
 await expect(page.locator('.msg[data-author=agent]').filter({ hasText: 'All three' })).toHaveCount(1);
});

test('answers chosen and written on a question\'s card, not confirmed yet, are on it after the load', async ({ page }) => {
 test.setTimeout(90000); await signIn(page, 'omar@example.com', `${at}/conversations/${chat(4)}`); await ready(page);
 await box(page).fill('CALL clarify {"questions":[{"question":"Which plan?","choices":["Starter","Team"]},{"question":"Anything else?"}]}\nREPLY Noted.'); await box(page).press('Enter');
 const card = page.locator('.reply-card--parts'); await expect(card.getByRole('status')).toHaveText('0 of 2 answered', { timeout: 20000 });
 await card.getByRole('button', { name: 'Team' }).click(); await card.getByLabel('Your answer to: Anything else?').fill('Before Friday');
 // The Turn waits on the person, for as long as they like: it does not hold the page.
 await mark(page); await hide(page); await told(); await hourOn(page); await loaded(page);
 await expect(card.getByRole('status')).toHaveText('2 of 2 answered', { timeout: 20000 });
 await expect(card.getByRole('button', { name: 'Team' })).toHaveAttribute('aria-pressed', 'true'); await expect(card.getByLabel('Your answer to: Anything else?')).toHaveValue('Before Friday');
 await card.getByRole('button', { name: 'Confirm and continue' }).click(); await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Noted.', { timeout: 20000 });
});

test('the place in a long Conversation is the same, and one read at its end opens at its end', async ({ page }) => {
 test.setTimeout(90000); await page.setViewportSize({ width: 1280, height: 700 }); await signIn(page, 'omar@example.com', `${at}/conversations/${chat(1)}`); await ready(page);
 // The chat itself: as the server's page arrives, the one still to be shown stands a moment beside its placeholder.
 const view = page.locator('.transcript:not(.sk-hold)'); await expect(view.getByText('Answer 59.')).toBeVisible({ timeout: 20000 });
 // Null while no turn is drawn yet.
 const reads = () => view.evaluate(one => { const top = one.getBoundingClientRect().top; const turn = [...one.querySelectorAll('.turns > li')].find(each => each.getBoundingClientRect().bottom > top); return turn ? [turn.textContent?.slice(0, 40), Math.round(turn.getBoundingClientRect().top - top)] : null; });
 await view.hover(); for (let n = 0; n < 8; n++) await page.mouse.wheel(0, -400);
 // The wheel's own way there ends: where it stands is read until it stands twice alike.
 let left = await reads(); await expect.poll(async () => { const was = String(left); left = await reads(); return left !== null && String(left) === was; }).toBe(true); await expect(view.getByText('Answer 59.')).not.toBeInViewport(); await mark(page); await hide(page); await told(); await loaded(page); await expect.poll(async () => await view.count() ? reads() : null, { timeout: 20000 }).toEqual(left);
 await expect(view.locator('[aria-busy="true"]')).toHaveCount(0); expect(await reads()).toEqual(left);
 // The person's own reload opens it at its last message, as ever.
 await page.reload(); await expect(view.getByText('Answer 59.')).toBeInViewport({ timeout: 20000 });
});

test('the place in All conversations is the same, with the rows Show more added', async ({ page, clientErrors }) => {
 test.setTimeout(90000); await page.setViewportSize({ width: 1280, height: 480 }); await signIn(page, 'omar@example.com', `${at}/conversations`);
 const rows = page.locator('.cv-list .cv-row'), down = () => page.locator('.cvp').evaluate(one => Math.round(one.scrollTop)); await expect(rows).toHaveCount(50, { timeout: 20000 });
 await page.getByRole('main').getByRole('button', { name: 'Show more' }).click(); await expect(rows).toHaveCount(70);
 await page.locator('.cvp').evaluate(one => { one.scrollTop = one.scrollHeight - one.clientHeight - 200; }); const left = await down(); expect(left).toBeGreaterThan(2000);
 await mark(page); await hide(page); await told(); await loaded(page); await expect(rows).toHaveCount(70, { timeout: 20000 }); await expect.poll(down).toBe(left);
 // The list's own read lost on the way: it says so, and Try again reads as far as it reached.
 clientErrors.expect({ source: 'server-action', message: 'Failed to fetch' }); let lost = 0; await page.route(url => url.pathname === `${at}/conversations` || url.pathname === '/api/actions/conversationListPage', route => route.request().method() === 'POST' && !lost++ ? route.abort('failed') : route.fallback());
 await mark(page); await hide(page); await told(); await loaded(page); await page.getByRole('main').getByRole('button', { name: 'Try again' }).click({ timeout: 20000 }); await expect(rows).toHaveCount(70, { timeout: 20000 }); expect(lost).toBeGreaterThan(0);
});

test('a Settings field not saved holds the page, and the page loads once it is saved', async ({ page }) => {
 test.setTimeout(90000); await signIn(page, 'omar@example.com', `${at}/agents/${lead}/settings`);
 const field = page.locator('#set-instr'); await field.fill('You are Lead. Mine.'); const save = page.getByRole('button', { name: 'Save', exact: true }); await expect(save).toBeVisible();
 await mark(page); await hide(page); await told(); await stays(page);
 await save.click(); await loaded(page); await expect(field).toHaveValue('You are Lead. Mine.', { timeout: 20000 });
});

// Last, as it makes a Conversation more.
test('a Team chat\'s reply holds the page while it runs, and a new chat\'s first message until its Conversation is on screen', async ({ page }) => {
 test.setTimeout(90000); await signIn(page, 'omar@example.com', `${at}/team/${lead}`); await ready(page); await expect.poll(() => holdsPage(page)).toBe(false);
 fake.settings.liveHold = true; await box(page).fill('Hold this one'); await box(page).press('Enter');
 const run = () => fake.settings.runs.find(each => String(each.input).includes('Hold this one')); await expect.poll(() => !!run()).toBe(true); await expect(page.getByRole('button', { name: 'Stop Lead' })).toBeVisible();
 expect(await holdsPage(page)).toBe(true); fake.settings.liveHold = false; fake.settings.release(run()!.id); await expect.poll(() => holdsPage(page), { timeout: 20000 }).toBe(false);
 // Taken by the server, its Conversation's page still on its way: no request of the page's writes any more.
 await page.goto(`${at}/chat/${lead}`); await ready(page); let go = () => {}, asked = false; const held = new Promise<void>(resolve => { go = resolve; });
 await page.route(url => url.searchParams.has('_rsc') && /\/conversations\//.test(url.pathname) || url.pathname === '/api/screens/conversation', async route => { asked = true; await held; await route.continue().catch(() => {}); });
 const taken = page.waitForResponse(response => new URL(response.url()).pathname === '/api/conversations' && response.request().method() === 'POST');
 await box(page).fill('REPLY Good morning.'); await box(page).press('Enter'); expect((await taken).ok()).toBe(true); await expect.poll(() => asked).toBe(true);
 expect(new URL(page.url()).pathname).toBe(`${at}/chat/${lead}`); expect(await holdsPage(page)).toBe(true); go();
 await expect(page).toHaveURL(/\/conversations\//, { timeout: 20000 }); await expect.poll(() => holdsPage(page), { timeout: 20000 }).toBe(false);
});
