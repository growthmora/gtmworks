import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5353: a Plan board and a Kanban board open again where they were left, as far along and with the same card at the top of a list: by
// their tabs, by Back and after a reload, in the Plan board's own page in its frame and in the running app.
const company = '10000000-0000-0000-0000-000000000001', at = '/c/rs-learning', omar = '20000000-0000-0000-0000-000000000001', profile = `co-${company.replaceAll('-', '')}`;
let fake: Awaited<ReturnType<typeof laneHermes>>;
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); fake = await laneHermes();
 await laneRunAsync(`insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;`);
 for (let n = 1; n <= 45; n++) fake.settings.kanban.task({ title: `Finished ${n}`, status: 'done' });
 for (let n = 1; n <= 20; n++) fake.settings.kanban.task({ title: `Open ${n}`, status: 'ready' });
});
test.afterAll(async () => { await fake?.close(); });

type Where = { frame: string | null, along: string, list: string, card: string };
/** How far along the board stands, and the card at the top of a list's view with how much of it is above. */
const stands = (page: Page, where: Where) => page.evaluate(({ frame, along, list, card }) => {
 const inside = frame ? document.querySelector<HTMLIFrameElement>(frame)?.contentDocument : document; const board = inside?.querySelector(along), box = inside?.querySelector(list); if (!board || !box) return null;
 const top = box.getBoundingClientRect().top, first = [...box.querySelectorAll(card)].find(one => one.getBoundingClientRect().bottom > top + 1);
 return { along: Math.round(board.scrollLeft), card: first?.getAttribute('data-card'), above: Math.round(top - (first?.getBoundingClientRect().top ?? 0)) };
}, where);
const scroll = (page: Page, where: Where, left: number, down: number) => page.evaluate(({ where: { frame, along, list }, left, down }) => {
 const inside = (frame ? document.querySelector<HTMLIFrameElement>(frame)!.contentDocument : document)!; inside.querySelector(along)!.scrollLeft = left; inside.querySelector(list)!.scrollTop = down;
}, { where, left, down });

test('a Plan board and a Kanban board open again where they were left, by their tabs, by Back and after a reload', async ({ page }) => {
 test.setTimeout(150000); await page.setViewportSize({ width: 1280, height: 800 }); await signIn(page, 'omar@example.com', `${at}/numbers`);
 const make = async (path: string, data: object) => { const answer = await page.request.post(`${at}/plan/addon/api/${path}`, { data, headers: { origin: new URL(page.url()).origin } }); expect(answer.ok(), await answer.text()).toBe(true); return (await answer.json()).id as string; };
 const board = await make('boards', { name: 'Long plan', visibility: 'company' }); const lists: string[] = [];
 for (const name of ['Ideas', 'Brief', 'Writing', 'Design', 'Review', 'Sent']) lists.push(await make(`boards/${board}/lists`, { name }));
 await laneRunAsync(`insert into plan_board.cards(company_id,board_id,list_id,name,position,created_by) select '${company}','${board}','${lists[4]}','Post '||n,n*1024,'${omar}' from generate_series(1,40) n;`);
 const boards: { path: string, where: Where, drawn: () => Promise<void> }[] = [
  { path: `plan/b/${board}`, where: { frame: 'iframe[name="gw-plan"]', along: '#canvas', list: `[data-cards="${lists[4]}"]`, card: '[data-card]' },
   drawn: () => expect(page.frameLocator('iframe[name="gw-plan"]').locator('#canvas')).toHaveAttribute('aria-busy', 'false', { timeout: 20000 }) },
  { path: 'work/kanban?board=default', where: { frame: null, along: '#board-cols', list: '[data-column="done"] > .col__body', card: '.kcard' },
   drawn: () => expect(page.locator('#board-cols [data-column="done"] .kcard')).toHaveCount(45, { timeout: 20000 }) },
 ];
 for (const { path, where, drawn } of boards) {
  await page.goto(`${at}/${path}`); await drawn(); expect(await stands(page, where)).toMatchObject({ along: 0, above: expect.any(Number) });
  const start = (await stands(page, where))!.card; await scroll(page, where, 500, 1700);
  await expect.poll(async () => (await stands(page, where))!.card).not.toBe(start); const left = await stands(page, where); expect(left!.along).toBe(500);
  const away = async () => { await page.locator('.sidebar, .shell-rail').getByRole('link', { name: 'Numbers' }).first().click(); await expect(page.locator(where.frame ?? where.along)).toHaveCount(0); };
  const ways: [string, () => Promise<unknown>][] = [['its tab', async () => { await away(); await page.locator(`.chat-tabs [data-tab="${path}"] > a`).click(); }], ['Back', async () => { await away(); await page.goBack(); }], ['a reload', () => page.reload()]];
  for (const [way, back] of ways) { await back(); await drawn(); await expect.poll(() => stands(page, where), `${path} by ${way}`).toEqual(left); }
 }
});

test('a Plan board and a Kanban board open again as they were narrowed, by their tabs, by Back and after a reload, and whole once cleared', async ({ page }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1280, height: 800 }); await signIn(page, 'omar@example.com', `${at}/numbers`);
 const make = async (path: string, data: object) => { const answer = await page.request.post(`${at}/plan/addon/api/${path}`, { data, headers: { origin: new URL(page.url()).origin } }); expect(answer.ok(), path).toBe(true); return (await answer.json()).id as string; };
 const board = await make('boards', { name: 'Narrowed plan', visibility: 'company' }), list = await make(`boards/${board}/lists`, { name: 'Ideas' });
 for (const name of ['Brew guide', 'Price list']) await make(`lists/${list}/cards`, { name });
 const plan = page.frameLocator('iframe[name="gw-plan"]');
 const boards = [
  { path: `plan/b/${board}`, cards: plan.locator('#canvas [data-card]:visible'), all: 2, some: 1, open: () => plan.locator('#filter-button').click(), box: plan.locator('#filter-keyword'), words: 'brew', clear: async () => { await plan.locator('#filter-button').click(); await plan.locator('#filter-clear-all').click(); } },
  { path: 'work/kanban?board=default', cards: page.locator('#board-cols .kcard'), all: 65, some: 20, open: () => page.getByRole('button', { name: 'Search tasks' }).click(), box: page.locator('#bf-q'), words: 'open', clear: () => page.locator('.bt-filters').getByRole('button', { name: 'Clear filters' }).click() },
 ];
 for (const { path, cards, all, some, open, box, words, clear } of boards) {
  await page.goto(`${at}/${path}`); await expect(cards).toHaveCount(all, { timeout: 20000 }); await open(); await box.fill(words); await expect(cards).toHaveCount(some);
  const away = async () => { await page.locator('.sidebar, .shell-rail').getByRole('link', { name: 'Numbers' }).first().click(); await expect(cards).toHaveCount(0); };
  const ways: [string, () => Promise<unknown>][] = [['its tab', async () => { await away(); await page.locator(`.chat-tabs [data-tab="${path}"] > a`).click(); }], ['Back', async () => { await away(); await page.goBack(); }], ['a reload', () => page.reload()]];
  for (const [way, back] of ways) { await back(); await expect(cards, `${path} by ${way}`).toHaveCount(some, { timeout: 20000 }); }
  // An address that names a filter wins over the one kept.
  if (path.startsWith('plan/')) { await page.goto(`${at}/${path}?filter=keyword:price`); await expect(cards).toHaveCount(some, { timeout: 20000 }); await expect(cards).toContainText('Price list'); }
  await clear(); await expect(cards).toHaveCount(all); await page.reload(); await expect(cards, `${path} once cleared`).toHaveCount(all, { timeout: 20000 });
 }
});
