import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5171: a Plan board, a Kanban board and a whiteboard are tabs in the strip of the open chats, which stands above every page, over the
// real app: each door a board opens from, the Plan board's own page in its frame, the keys in it and on a whiteboard, two windows,
// what a whiteboard was left at, and a board that is renamed, closed or not the person's any more.
const company = '10000000-0000-0000-0000-000000000001', slug = 'pq-learning', at = `/c/${slug}`, profile = `co-${company.replaceAll('-', '')}`;
const omar = '20000000-0000-0000-0000-000000000001', reviewer = '20000000-0000-0000-0000-000000000003';
const lead = randomUUID(), chat = randomUUID(); const longArabic = 'خطة محتوى الحملة الجديدة لشهر رمضان والعيد وكل ما بعدهما من مواسم التخفيضات والعروض الكبيرة';
let fake: Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({ mode: 'default' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); fake = await laneHermes(); const now = Math.floor(Date.now() / 1000) - 1000;
 fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 fake.settings.sessions.set(`session-${chat}`, { profile, messages: [{ role: 'user', content: 'The plan', timestamp: now }, { role: 'assistant', content: 'Done with it.', timestamp: now + 1 }] }); fake.settings.sessionTitles.set(`${profile}:session-${chat}`, 'The chat');
 fake.settings.kanban.task({ title: 'The default board task', status: 'ready' }); fake.settings.kanban.makeBoard({ slug: 'launch', name: 'Launch' }); fake.settings.kanban.on('launch')!.task({ title: 'Plan the launch', status: 'ready' });
 await laneRunAsync(`do $$ begin update public.people set language='en' where id in ('${omar}','${reviewer}'); delete from public.conversations where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at) values ('${chat}','${company}','${omar}','${lead}','Lead','session-${chat}',to_timestamp(${now}),now()); end $$;`);
});
test.afterAll(async () => { await fake?.close(); });

const strip = (page: Page) => page.getByRole('navigation', { name: 'Open tabs' });
const link = (page: Page, key: string) => page.locator(`.chat-tabs [data-tab="${key}"] > a`);
// The tabs in their order, the open one with a star before it.
const tabs = (page: Page) => strip(page).getByRole('listitem').evaluateAll(all => all.map(one => (one.querySelector('[aria-current="page"]') ? '*' : '') + one.querySelector('.chat-tab__t')!.textContent));
const shows = (page: Page, order: string[]) => expect.poll(() => tabs(page).catch(() => []), { timeout: 20000 }).toEqual(order);
const inner = (page: Page) => page.frameLocator('iframe[name="gw-plan"]');
const planDrawn = async (page: Page, board: string) => { await expect(inner(page).locator('html')).toHaveAttribute('data-wired', 'true', { timeout: 20000 }); await expect(inner(page).locator('main#board')).toHaveAttribute('data-board', board); };
const mapDrawn = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
const ask = async (page: Page, method: string, path: string, body?: object) => {
 const answer = await page.request.fetch(path, { method, headers: { 'content-type': 'application/json', origin: new URL(page.url()).origin }, data: body && JSON.stringify(body) }); const text = await answer.text();
 expect(answer.ok(), `${method} ${path} ${answer.status()} ${text}`).toBe(true); return text ? JSON.parse(text) : null;
};
const plan = (page: Page, method: string, path: string, body?: object) => ask(page, method, `${at}/plan/addon/api/${path}`, body);
const planBoard = async (page: Page, name: string) => (await plan(page, 'POST', 'boards', { name, visibility: 'company' })).id as string;
async function whiteboard(page: Page, title: string, shared = false) {
 const id = (await ask(page, 'POST', '/api/whiteboards', { company })).id as string; const { items } = await ask(page, 'GET', `/api/whiteboards/${id}?company=${company}`);
 const root = items[0].id; await ask(page, 'PATCH', `/api/whiteboards/${id}`, { company, since: 0, acts: [{ op: 'patch', id: root, set: { data: { title } } }, ...['One', 'Two'].map((name, n) => ({ op: 'put', id: randomUUID(), kind: 'topic', parent: root, rank: n + 1, data: { title: name } }))] });
 if (shared) await ask(page, 'POST', `/api/whiteboards/${id}`, { company, do: 'share' }); return id;
}
const wide = async (page: Page, email = 'omar@example.com', path = '/numbers') => { page.setDefaultTimeout(15000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, email, `${at}${path}`); };

test('each kind of board is one tab whichever door it is opened by, and Back, Forward and a reload keep the right one marked', async ({ page }) => {
 test.setTimeout(150000); await wide(page); await expect(page.locator('.chat-tabs')).toHaveCount(0);
 const first = await planBoard(page, 'Spring plan'), second = await planBoard(page, longArabic), map = await whiteboard(page, 'Launch map');
 const list = await plan(page, 'POST', `boards/${first}/lists`, { name: 'Doing' }); const card = (await plan(page, 'POST', `lists/${list.id}/cards`, { name: 'Write the post' })).id as string;
 // A Plan board, from the Plan board's own list inside its frame, which has no tab; a card on it is its board's.
 await page.goto(`${at}/plan`); await expect(inner(page).locator('html')).toHaveAttribute('data-wired', 'true'); await expect(page.locator('.chat-tabs')).toHaveCount(0);
 await inner(page).locator(`a[href$="b/${first}"]`).first().click(); await planDrawn(page, first); await shows(page, ['*Spring plan']); await expect(page).toHaveURL(`${at}/plan/b/${first}`);
 await inner(page).locator(`[data-card="${card}"]`).first().click(); await expect(page).toHaveURL(new RegExp(`/plan/c/${card}`)); await shows(page, ['*Spring plan']);
 await page.reload(); await planDrawn(page, first); await shows(page, ['*Spring plan']);
 // Another board from inside the frame.
 await page.goto(`${at}/plan`); await shows(page, ['Spring plan']); await inner(page).locator(`a[href$="b/${second}"]`).first().click(); await planDrawn(page, second); await shows(page, ['Spring plan', `*${longArabic}`]);
 // The whole of a long name is on hover, and its kind is heard with it.
 await expect(link(page, `plan/b/${second}`)).toHaveAttribute('title', longArabic); await expect(strip(page).getByRole('link', { name: `${longArabic} Plan board` })).toBeVisible();
 expect(await link(page, `plan/b/${second}`).locator('.chat-tab__t').evaluate(title => title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow)).toBe('ellipsis');
 // A Kanban board, from Work's head; another from its switcher; and the whiteboard from its list.
 await inner(page).getByRole('link', { name: 'Kanban' }).click(); await expect(page).toHaveURL(`${at}/work/kanban?board=default`); await shows(page, ['Spring plan', longArabic, '*Default']);
 await page.getByRole('button', { name: /^Boards/ }).click(); await page.getByRole('dialog').getByRole('button', { name: /^Launch/ }).click(); await expect(page).toHaveURL(`${at}/work/kanban?board=launch`); await expect(page.getByRole('article', { name: /Plan the launch/ })).toBeVisible();
 await page.getByRole('navigation', { name: 'Work' }).getByRole('link', { name: 'Whiteboards' }).click(); await shows(page, ['Spring plan', longArabic, 'Default', 'Launch']); await page.locator(`main a[href$="/work/whiteboards/${map}"]`).first().click(); await mapDrawn(page);
 const all = ['Spring plan', longArabic, 'Default', 'Launch', 'Launch map']; const marked = (n: number) => shows(page, all.map((name, one) => one === n ? `*${name}` : name)); await marked(4);

 // Back and Forward, through the frame's own steps too, and a reload.
 await page.goBack(); await expect(page).toHaveURL(`${at}/work/whiteboards`); await shows(page, all); await page.goBack(); await marked(3); await expect(page.getByRole('article', { name: /Plan the launch/ })).toBeVisible();
 await page.goBack(); await marked(2); await expect(page.getByRole('article', { name: /The default board task/ })).toBeVisible();
 await page.goBack(); await planDrawn(page, second); await marked(1); await expect(page).toHaveURL(`${at}/plan/b/${second}`);
 await page.goForward(); await marked(2); await page.goForward(); await marked(3); await expect(page).toHaveURL(`${at}/work/kanban?board=launch`); await page.reload(); await expect(page.getByRole('article', { name: /Plan the launch/ })).toBeVisible(); await marked(3);

 // Every other door goes to the tab there is: Work's own list, the search box, a link, a notification, and a card's address.
 const rail = page.locator('.shell-rail [data-place="work"]'); const work = async (key: string) => { await page.mouse.move(700, 500); await rail.hover(); await page.locator(`.work-list a[href$="${key}"]`).click(); };
 await work(`/plan/b/${first}`); await planDrawn(page, first); await marked(0); await work(`/work/whiteboards/${map}`); await mapDrawn(page); await marked(4);
 await page.keyboard.press('Escape'); await page.keyboard.press('ControlOrMeta+k'); await page.getByRole('combobox').fill('Spring plan'); await page.getByRole('option', { name: /Spring plan/ }).first().click(); await planDrawn(page, first); await marked(0);
 await laneRunAsync(`insert into plan_board.notifications(company_id,person_id,board_id,card_id,actor_id,kind) values ('${company}','${omar}','${first}','${card}','${reviewer}','addedToCard')`);
 await page.goto(`${at}/approvals?view=updates`); await shows(page, all); await page.locator(`main a[href*="/plan/c/${card}"]`).first().click(); await planDrawn(page, first); await marked(0); await expect(page).toHaveURL(new RegExp(`/plan/c/${card}`));
 await page.goto(`${at}/work/kanban?board=default`); await marked(2);

 // A chat and a board: one press each way, and the same from Settings and any other page.
 await page.goto(`${at}/conversations/${chat}`); await expect(page.getByText('Done with it.')).toBeVisible(); await shows(page, [...all, '*The chat']);
 await link(page, `plan/b/${second}`).click(); await planDrawn(page, second); await link(page, `conversations/${chat}`).click(); await expect(page.getByText('Done with it.')).toBeVisible();
 for (const place of ['settings', 'agents', 'approvals', 'numbers']) { await page.goto(`${at}/${place}`); await shows(page, [...all, 'The chat']); }
 await page.goto(`${at}/settings`); await link(page, 'work/kanban?board=launch').click(); await expect(page.getByRole('article', { name: /Plan the launch/ })).toBeVisible(); await page.goto(`${at}/settings`); await link(page, `conversations/${chat}`).click(); await expect(page.getByText('Done with it.')).toBeVisible();
});

test('two Kanban boards are two tabs, each its own after a reload and in two windows at once, and a copied link opens its board', async ({ page, browser }) => {
 test.setTimeout(90000); const task = (one: Page, name: RegExp) => one.getByRole('article', { name }); await wide(page, 'omar@example.com', '/work/kanban?board=launch'); await expect(task(page, /Plan the launch/)).toBeVisible();
 const other = await page.context().newPage(); await other.setViewportSize({ width: 1440, height: 900 }); await other.goto(`${at}/work/kanban?board=default`); await expect(task(other, /The default board task/)).toBeVisible();
 await page.reload(); await expect(task(page, /Plan the launch/)).toBeVisible(); await expect(link(page, 'work/kanban?board=launch')).toHaveAttribute('aria-current', 'page');
 await other.reload(); await expect(task(other, /The default board task/)).toBeVisible(); await expect(link(other, 'work/kanban?board=default')).toHaveAttribute('aria-current', 'page'); await expect(task(page, /Plan the launch/)).toBeVisible();
 // From one tab to the other on the one page, its Task open and closed.
 await task(page, /Plan the launch/).getByRole('link').first().click(); await expect(page.locator('dialog.cw')).toBeVisible(); await expect(link(page, 'work/kanban?board=launch')).toHaveAttribute('aria-current', 'page');
 const copied = page.url(); expect(copied).toMatch(/\?card=[^&]+&board=launch$/);
 await link(page, 'work/kanban?board=default').click(); await expect(task(page, /The default board task/)).toBeVisible(); await expect(page.locator('dialog.cw')).toHaveCount(0); await expect(page).toHaveURL(`${at}/work/kanban?board=default`);
 await page.goBack(); await expect(page.locator('dialog.cw').getByRole('heading', { name: 'Plan the launch' })).toBeVisible();
 // Copied to another browser, signed out: it opens its board and its Task after the sign-in.
 const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
 try { const theirs = await context.newPage(); await signIn(theirs, 'omar@example.com', copied); await expect(theirs.locator('dialog.cw').getByRole('heading', { name: 'Plan the launch' })).toBeVisible(); await shows(theirs, ['*Launch', 'Default']); } finally { await context.close(); await other.close(); }
});

test('the strip\'s keys work in the Plan board\'s frame and on a whiteboard, on an Arabic keyboard too, and type into nothing', async ({ page }) => {
 test.setTimeout(120000); await wide(page); const board = await planBoard(page, 'Keys plan'), map = await whiteboard(page, 'Keys map'); await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('gtmworks.chat-tabs.')) localStorage.removeItem(key); });
 await page.goto(`${at}/work/kanban?board=launch`); await shows(page, ['*Launch']); await page.goto(`${at}/plan/b/${board}`); await planDrawn(page, board); await shows(page, ['Launch', '*Keys plan']); await page.goto(`${at}/work/whiteboards/${map}`); await mapDrawn(page); await shows(page, ['Launch', 'Keys plan', '*Keys map']);
 // On the canvas, with a node chosen: an Arabic keyboard gives another letter for the same key.
 const session = await page.context().newCDPSession(page); const arabic = async (code: string, key: string, number: number, shift = false) => { for (const type of ['keyDown', 'keyUp'] as const) await session.send('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: number, modifiers: 1 + (shift ? 8 : 0), ...type === 'keyDown' ? { text: key } : {} }); };
 const node = page.locator('.wb-node').filter({ hasText: 'One' }); await node.click(); const titles = () => page.locator('.wb-node').allTextContents(); const were = await titles();
 await arabic('BracketLeft', 'ج', 219); await planDrawn(page, board); await shows(page, ['Launch', '*Keys plan', 'Keys map']); await arabic('BracketRight', 'د', 221); await mapDrawn(page); expect(await titles()).toEqual(were);
 // A node being written in keeps its words, and gets no letter of the key.
 await node.dblclick(); await page.keyboard.type('One more'); await arabic('BracketLeft', 'ج', 219); await planDrawn(page, board); await page.keyboard.press('Alt+BracketRight'); await mapDrawn(page); await expect(page.locator('.wb-node').filter({ hasText: 'One more' })).toHaveText(/One more$/);
 // In the frame: on the page, and in a box, whose words stay as they are.
 await page.keyboard.press('Alt+BracketLeft'); await planDrawn(page, board); await inner(page).locator('main#board').click({ position: { x: 600, y: 500 } }); await page.keyboard.press('Alt+BracketLeft'); await shows(page, ['*Launch', 'Keys plan', 'Keys map']);
 await page.keyboard.press('Alt+BracketRight'); await planDrawn(page, board); const name = inner(page).getByLabel('List name').filter({ visible: true }).first();
 await inner(page).getByRole('button', { name: /^\+ Add/ }).first().click(); await name.fill('A list'); await arabic('KeyW', 'ص', 87); await shows(page, ['Launch', '*Keys map']); await mapDrawn(page);
 await arabic('KeyT', 'ف', 84, true); await planDrawn(page, board); await shows(page, ['Launch', '*Keys plan', 'Keys map']); expect((await plan(page, 'GET', `boards/${board}`)).lists?.map((one: { name: string }) => one.name).filter((one: string) => /[صج]/.test(one)) ?? []).toEqual([]);
 // Settings and the others hear them too: from a page with no tab of its own, the first and the last.
 await page.goto(`${at}/settings`); await shows(page, ['Launch', 'Keys plan', 'Keys map']); await page.keyboard.press('Alt+BracketRight'); await shows(page, ['*Launch', 'Keys plan', 'Keys map']);
 await page.goto(`${at}/numbers`); await shows(page, ['Launch', 'Keys plan', 'Keys map']); await page.keyboard.press('Alt+KeyT'); await shows(page, ['Launch', 'Keys plan', 'Keys map', '*New chat']);
});

test('a whiteboard comes back where it was left, and a board left by its tab loses nothing that was being saved', async ({ page }) => {
 test.setTimeout(120000); await wide(page); const board = await planBoard(page, 'Waiting plan'), map = await whiteboard(page, 'Placed map'); const list = await plan(page, 'POST', `boards/${board}/lists`, { name: 'Doing' }); const card = (await plan(page, 'POST', `lists/${list.id}/cards`, { name: 'Post' })).id as string;
 await page.goto(`${at}/plan/b/${board}`); await planDrawn(page, board); await page.goto(`${at}/work/whiteboards/${map}`); await mapDrawn(page);
 const place = () => page.locator('.react-flow__viewport').evaluate(view => { const { a, e, f } = new DOMMatrix(getComputedStyle(view).transform); return [a, e, f]; }); const near = async (was: number[]) => expect.poll(async () => (await place()).flatMap((one, n) => Math.abs(one - was[n]) < (n ? 1.5 : .001) ? [] : [`${one} for ${was[n]}`])).toEqual([]);
 const fit = await place(); await page.mouse.move(700, 500); await page.mouse.wheel(180, 240); await page.keyboard.down('Control'); await page.mouse.wheel(0, 120); await page.keyboard.up('Control'); await expect.poll(async () => (await place())[0]).not.toBe(fit[0]); let left = await place(); await expect.poll(async () => { const now = await place(); const still = now.join() === left.join(); left = now; return still; }).toBe(true);
 // Left for the Plan board with a write of its own just made.
 await link(page, `plan/b/${board}`).click(); await planDrawn(page, board); let letGo = () => {}; const held = new Promise<void>(done => { letGo = done; }); let sent = 0; await page.route('**/plan/addon/api/cards/**', async route => { sent++; await held; await route.continue().catch(() => {}); });
 const face = inner(page).locator(`[data-card="${card}"]`).first(); await face.hover(); await face.locator('.front-complete').click(); await expect.poll(() => sent).toBe(1); await link(page, `work/whiteboards/${map}`).click(); await mapDrawn(page); await near(left); letGo();
 await expect.poll(async () => (await laneRunAsync(`select complete from plan_board.cards where id='${card}'`)).trim(), { timeout: 20000 }).toMatch(/^t/); await page.unrouteAll({ behavior: 'ignoreErrors' });
 await page.reload(); await mapDrawn(page); await near(left);
 // Under a filter, gone from and come back to, a Plan board is under it still.
 await page.goto(`${at}/plan/b/${board}`); await planDrawn(page, board); await page.locator('iframe[name="gw-plan"]').evaluate((frame, to) => { (frame as HTMLIFrameElement).contentWindow!.location.assign(to); }, `${at}/plan/addon/b/${board}?filter=complete:yes`); await expect(page).toHaveURL(/filter=/); await planDrawn(page, board);
 await link(page, `work/whiteboards/${map}`).click(); await mapDrawn(page); await page.goBack(); await planDrawn(page, board); await expect(page).toHaveURL(/filter=/); expect(await page.locator('iframe[name="gw-plan"]').evaluate(frame => (frame as HTMLIFrameElement).contentWindow!.location.search)).toContain('filter='); await page.goForward(); await mapDrawn(page);
 // What was just written on the whiteboard is saved, left at once by a tab.
 await page.locator('.wb-node').filter({ hasText: 'Two' }).dblclick(); await page.keyboard.type('Two, written late'); await link(page, `plan/b/${board}`).click(); await planDrawn(page, board); await expect.poll(async () => JSON.stringify(await ask(page, 'GET', `/api/whiteboards/${map}?company=${company}`)), { timeout: 20000 }).toContain('Two, written late');
});

test('a board renamed is renamed on its tab; one closed, archived or made private loses it; and the Plan board off hides its tabs until it is on', async ({ page, browser }) => {
 test.setTimeout(150000); const context = await browser.newContext(); const admin = await context.newPage();
 try {
  await wide(admin); await wide(page, 'reviewer@example.com'); const [closed, secret, kept] = [await planBoard(admin, 'Closing plan'), await planBoard(admin, 'Private soon'), await planBoard(admin, 'Kept plan')]; const map = await whiteboard(admin, 'Shared map', true);
  for (const path of [`plan/b/${closed}`, `plan/b/${secret}`, `plan/b/${kept}`, 'work/kanban?board=launch', `work/whiteboards/${map}`]) { await page.goto(`${at}/${path}`); await expect(link(page, path)).toHaveAttribute('aria-current', 'page', { timeout: 20000 }); }
  await page.goto(`${at}/numbers`); await shows(page, ['Closing plan', 'Private soon', 'Kept plan', 'Launch', 'Shared map']);
  // A read that fails takes none away.
  await page.route('**/api/sidebar?*', route => route.fulfill({ status: 503, body: '' })); const failed = page.waitForResponse(answer => answer.url().includes('/api/sidebar?') && answer.status() === 503); await failed; await shows(page, ['Closing plan', 'Private soon', 'Kept plan', 'Launch', 'Shared map']); await page.unrouteAll({ behavior: 'ignoreErrors' });
  await plan(admin, 'PATCH', `boards/${kept}`, { name: 'Renamed plan' }); await plan(admin, 'PATCH', `boards/${closed}`, { closed: true }); await plan(admin, 'PATCH', `boards/${secret}`, { visibility: 'private' }); await ask(admin, 'PATCH', '/api/board/boards', { company, board: 'launch', name: 'Liftoff', was: 'Launch' });
  await shows(page, ['Renamed plan', 'Liftoff', 'Shared map']); await ask(admin, 'POST', `/api/whiteboards/${map}`, { company, do: 'private' }); await shows(page, ['Renamed plan', 'Liftoff']);
  await expect(page.getByText(/Closing plan|Private soon|Shared map/)).toHaveCount(0); await page.reload(); await shows(page, ['Renamed plan', 'Liftoff']);
  // Off: its tabs are kept and not drawn, and are back with it.
  const turn = (on: boolean) => laneRunAsync(`insert into public.company_addons (company_id,addon,turned_on,changed_by) values ('${company}','plan-board',${on},'${omar}') on conflict (company_id,addon) do update set turned_on=${on}`);
  try { await turn(false); await page.reload(); await shows(page, ['Liftoff']); } finally { await turn(true); } await page.reload(); await shows(page, ['Renamed plan', 'Liftoff']);
  await ask(admin, 'DELETE', '/api/board/boards', { company, board: 'launch' }); await shows(page, ['Renamed plan']);
  // Another person on this browser finds none of them.
  await page.context().clearCookies(); await signIn(page, 'omar@example.com', `${at}/numbers`); await expect(page.getByRole('heading', { name: 'Numbers' }).first()).toBeVisible(); await expect(page.locator('.chat-tabs')).toHaveCount(0);
 } finally { await context.close(); }
});

test('closing the last tab on a board goes to its kind\'s list; the strip is above every page from its first frame and moves nothing, and a narrow page has none', async ({ page, browser }) => {
 test.setTimeout(150000); await wide(page); const board = await planBoard(page, 'Last plan'), map = await whiteboard(page, 'Last map'); await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('gtmworks.chat-tabs.')) localStorage.removeItem(key); });
 for (const [path, name, list] of [[`plan/b/${board}`, 'Last plan', 'plan'], [`work/whiteboards/${map}`, 'Last map', 'work/whiteboards'], ['work/kanban?board=default', 'Default', 'work/kanban?list=1']]) {
  await page.goto(`${at}/${path}`); await shows(page, [`*${name}`]); await strip(page).getByRole('button', { name: `Close ${name}` }).click(); await expect(page).toHaveURL(`${at}/${list}`); await expect(page.locator('.chat-tabs')).toHaveCount(0);
 }
 // The Kanban boards' list is their switcher: a board chosen in it has its tab.
 await page.getByRole('dialog').getByRole('button', { name: /^Default/ }).click(); await expect(page).toHaveURL(`${at}/work/kanban?board=default`); await shows(page, ['*Default']);
 await page.goto(`${at}/plan/b/${board}`); await shows(page, ['Default', '*Last plan']);
 // The strip is 36 px high on every page from its first frame, names read or not, with the page and Lead's dock under it.
 await page.addInitScript(() => { const seen: number[] = []; (window as unknown as { tops: number[] }).tops = seen; const look = () => { if (document.querySelector('.shell-rail') && document.querySelector('main')) { const strip = document.querySelector('.chat-tabs')?.getBoundingClientRect(); const height = strip ? strip.height : 0; if (seen.at(-1) !== height) seen.push(height); } requestAnimationFrame(look); }; requestAnimationFrame(look); });
 // The names are held until each page has drawn its strip without them.
 let named = () => {}, held = Promise.resolve(); await page.route('**/api/sidebar?*', async route => { await held; await route.continue().catch(() => {}); });
 for (const place of ['agents', 'approvals', 'numbers', 'settings', 'work/whiteboards', 'work/kanban', 'plan', `plan/b/${board}`, `conversations/${chat}`]) {
  held = new Promise(done => { named = done; }); await page.goto(`${at}/${place}`); await expect(strip(page)).toBeVisible(); await expect(link(page, `plan/b/${board}`)).toBeVisible(); named(); await expect(strip(page).getByRole('link', { name: 'Last plan' })).toBeVisible(); expect(await page.evaluate(() => (window as unknown as { tops: number[] }).tops), place).toEqual([36]);
  const all = (await strip(page).boundingBox())!; const under = await page.evaluate(() => { const all = document.querySelector('.chat-tabs')!.getBoundingClientRect(); return [...document.querySelectorAll('.page-head, .chat__top, main, iframe[name="gw-plan"]')].filter(one => one.getBoundingClientRect().height && one.getBoundingClientRect().top < all.bottom - 1).map(one => one.className || one.tagName); }); expect(under, place).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `${place} is no higher than its window`).toBe(true);
  const ask = page.getByRole('button', { name: 'Ask Lead beside this page' }), dock = page.locator('.lead-dock'); if (place !== `conversations/${chat}`) { await ask.click(); await expect(dock).toBeVisible(); await expect.poll(async () => (await dock.boundingBox())!.y, { message: place }).toBeGreaterThanOrEqual(all.y + all.height - 1); await expect(dock.locator('iframe').contentFrame().locator('.chat-tabs')).toHaveCount(0); await ask.click(); await expect(dock).toHaveCount(0); }
 }
 await page.unrouteAll({ behavior: 'ignoreErrors' });
 // An Agent's details start under it too.
 await page.goto(`${at}/conversations/${chat}`); await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible(); const details = page.getByRole('complementary', { name: 'Details: Lead', exact: true }); if (!await details.count()) await page.getByRole('button', { name: /details/i }).first().click(); await expect(details).toBeVisible(); const above = (await strip(page).boundingBox())!; expect((await details.boundingBox())!.y).toBeGreaterThanOrEqual(above.y + above.height - 1);
 const context = await browser.newContext({ viewport: { width: 760, height: 900 } });
 try { const narrow = await context.newPage(); await signIn(narrow, 'omar@example.com', `${at}/work/kanban?board=default`); for (const path of ['work/kanban?board=default', `plan/b/${board}`, `work/whiteboards/${map}`, 'agents']) { await narrow.goto(`${at}/${path}`); await expect(narrow.locator('main, iframe[name="gw-plan"]').first()).toBeVisible(); await expect(narrow.locator('.chat-tabs')).toHaveCount(0); } expect(await narrow.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('gtmworks.chat-tabs.')))).toEqual([]); } finally { await context.close(); }
});
