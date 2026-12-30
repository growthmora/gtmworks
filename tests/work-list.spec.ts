import { test, expect, freshSeed, laneRunAsync } from './fresh-seed';
import type { APIRequestContext, Browser } from '@playwright/test';
import { signIn } from './sign-in';

// #5147: from a chat, a board opened lately is one press away, by the list that opens beside the rail as the pointer rests on
// Work. What is in it is what the Plan board and the whiteboards say this person may see; its keys, its closing and its place are
// tests/components/work-list.test.tsx's.
const company = '10000000-0000-0000-0000-000000000001'; const slug = 'rs-learning'; const chat = `/c/${slug}/chat`; const addon = `/c/${slug}/plan/addon`;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => { freshSeed(testInfo); });

async function signedIn(browser: Browser, email: string) {
 const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await context.newPage(); await signIn(page, email, chat);
 const open = async (board: string) => { await page.goto(`/c/${slug}/work/whiteboards/${board}`); await expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 }); };
 const work = page.locator('.shell-rail [data-place=work]'); const list = page.getByRole('menu', { name: 'Work', exact: true });
 // The names in the list, once the boards have been read.
 const listed = async (path = chat) => { await page.goto(path); await page.mouse.move(700, 450); await expect(work).toBeVisible(); await page.waitForLoadState('networkidle'); await work.hover(); await expect(list).toBeVisible(); return list.locator('.work-list__n'); };
 return { context, page, request: page.request, open, work, list, listed };
}
const made = async (request: APIRequestContext, title: string, shared = true) => {
 const { id } = await (await request.post('/api/whiteboards', { data: { company } })).json() as { id: string };
 expect((await request.patch(`/api/whiteboards/${id}`, { data: { company, acts: [{ op: 'board', set: { title } }], since: 0 } })).status()).toBe(200);
 if (shared) await done(request, id, 'share'); return id;
};
const done = async (request: APIRequestContext, id: string, what: string) => expect((await request.post(`/api/whiteboards/${id}`, { data: { company, do: what } })).ok()).toBe(true);
const plan = async (request: APIRequestContext, name: string) => { const { id } = await (await request.post(`${addon}/api/boards`, { data: { name, visibility: 'company' } })).json() as { id: string }; expect((await request.get(`${addon}/b/${id}`)).status()).toBe(200); return id; };

test('from a chat a whiteboard and a Plan board opened lately are one press away, and the Plan board is not loaded on the way to the whiteboard', async ({ browser }, testInfo) => {
 test.setTimeout(120000);
 const { context, page, request, open, list, listed } = await signedIn(browser, 'omar@example.com');
 try {
  const board = await plan(request, 'Launch plan'); const coffee = await made(request, 'Coffee shop'); await open(coffee);
  // What the Plan board's page and its files are; the app's own bell asks its API on every page (app/shell-bell.tsx).
  const loaded: string[] = []; const boards: string[] = [];
  page.on('request', one => { const { pathname, search } = new URL(one.url()); if (pathname.endsWith('/recent-boards') || pathname === '/api/whiteboards') boards.push(pathname + search); else if (pathname.startsWith(`/c/${slug}/plan`) && !pathname.startsWith(`${addon}/api/`)) loaded.push(pathname); });
  await page.goto(chat); await page.waitForLoadState('networkidle'); expect(boards, 'a page that is only opened asks for none').toEqual([]); loaded.length = 0;
  const names = await listed(); await expect(names).toHaveText(['Coffee shop', 'Launch plan']); expect(boards).toHaveLength(2);
  await page.screenshot({ path: testInfo.outputPath('work-list-1440.png') }); await testInfo.attach('work-list-1440', { path: testInfo.outputPath('work-list-1440.png'), contentType: 'image/png' });
  loaded.length = 0;
  await list.getByRole('menuitem', { name: 'Coffee shop' }).click();
  await expect(page).toHaveURL(new RegExp(`/work/whiteboards/${coffee}$`)); await expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 }); expect(loaded).toEqual([]);
  await listed(); await list.getByRole('menuitem', { name: 'Launch plan' }).click(); await expect(page).toHaveURL(new RegExp(`/plan/b/${board}$`));
  // On the Plan board itself another board opens in it.
  const second = await plan(request, 'Second plan'); await page.mouse.move(700, 450); await page.locator('.shell-rail [data-place=work]').hover(); await list.getByRole('menuitem', { name: 'Second plan' }).click(); await expect(page.frameLocator('iframe[name="gw-plan"]').getByText('Second plan').first()).toBeVisible({ timeout: 20000 }); expect(page.url()).toContain(second);
  // The keyboard: from Work to the list and through it.
  await page.goto(chat); await page.waitForLoadState('networkidle'); await page.locator('.shell-rail [data-place=work]').focus(); await page.keyboard.press('ArrowRight'); await page.keyboard.press('End'); await expect(list.getByRole('menuitem', { name: 'Whiteboards' })).toBeVisible(); await page.keyboard.press('Escape'); await expect(list).toHaveCount(0);
 } finally { await context.close(); }
});

test('the list holds only what the person opened and may still see, a Viewer\'s too, and nothing of the Plan board while it is off', async ({ browser }) => {
 test.setTimeout(150000);
 const owner = await signedIn(browser, 'omar@example.com'), viewer = await signedIn(browser, 'viewer@example.com');
 try {
  const [stays, archived, deleted, unshared, theirs] = await Promise.all(['Stays', 'Archived after', 'Deleted after', 'Private after', 'Never opened here'].map(title => made(owner.request, title)));
  for (const board of [archived, deleted, unshared, stays]) await viewer.open(board);
  await expect(await viewer.listed()).toHaveText(['Stays', 'Private after', 'Deleted after', 'Archived after']);
  await done(owner.request, archived, 'archive'); await done(owner.request, unshared, 'private'); await done(owner.request, deleted, 'archive'); expect((await owner.request.delete(`/api/whiteboards/${deleted}?company=${company}`)).ok()).toBe(true);
  await expect(await viewer.listed()).toHaveText(['Stays']); expect(theirs).toBeTruthy();
  // The Plan's boards too: one closed and one made private leave the list, and one left open stays.
  const [opens, closed, hidden] = [await plan(owner.request, 'Open plan'), await plan(owner.request, 'Closed plan'), await plan(owner.request, 'Hidden plan')];
  for (const board of [opens, closed, hidden]) expect((await viewer.request.get(`${addon}/b/${board}`)).status()).toBe(200);
  await expect(await viewer.listed()).toHaveText(['Hidden plan', 'Closed plan', 'Open plan', 'Stays']);
  for (const [board, data] of [[closed, { closed: true }], [hidden, { visibility: 'private' }]] as const) expect((await owner.request.patch(`${addon}/api/boards/${board}`, { data })).status()).toBe(200);
  await expect(await viewer.listed()).toHaveText(['Open plan', 'Stays']);
  // Another person signed in on the same browser: what this one opened is not theirs to be shown.
  await viewer.context.clearCookies(); await signIn(viewer.page, 'manager@example.com', chat);
  const answered = viewer.page.waitForResponse(answer => answer.url().includes('/recent-boards')); const names = await viewer.listed(); await answered; await expect(names).toHaveCount(0);
  // The Plan board off: neither its place nor its boards.
  await laneRunAsync(`update public.company_addons set turned_on=false where company_id='${company}' and addon='plan-board'`);
  await owner.open(stays); await expect(await owner.listed()).toHaveText(['Stays']); await expect(owner.list.getByRole('menuitem')).toHaveCount(3); await expect(owner.list.getByRole('menuitem').first()).toHaveText('Kanban');
 } finally {
  await laneRunAsync(`update public.company_addons set turned_on=true where company_id='${company}' and addon='plan-board'`);
  await Promise.all([owner.context.close(), viewer.context.close()]);
 }
});

test('a touch screen has no list: a tap on Work goes to Work, whose head has the three places', async ({ browser }) => {
 for (const viewport of [{ width: 1024, height: 768 }, { width: 390, height: 844 }]) {
  const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true }); const page = await context.newPage(); await signIn(page, 'omar@example.com', chat); await page.waitForLoadState('networkidle');
  await page.locator('.shell-rail [data-place=work]:visible, .shell-tabbar [data-place=work]:visible').tap(); await expect(page).toHaveURL(new RegExp(`/c/${slug}/plan`)); await expect(page.getByRole('menu', { name: 'Work', exact: true })).toHaveCount(0);
  await page.goto(`/c/${slug}/work/kanban`); await expect(page.locator('.work-tabs').getByRole('link')).toHaveText(['Plan', 'Kanban', 'Whiteboards']); await context.close();
 }
});
