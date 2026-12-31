import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed } from './fresh-seed';
import { signIn } from './sign-in';

// #5148 (ADR 0053): the right-click menu of a whiteboard with the browser's own right-click, clipboard and touch, and the database.
// What it holds for each kind of thing is components/whiteboard-menu.test.tsx's; beside a chat, whiteboards-agent.spec.ts's.
const list = '/c/pq-learning/work/whiteboards'; const company = '10000000-0000-0000-0000-000000000001';
test.beforeAll(({}, testInfo) => { freshSeed(testInfo); });

type Item = { id: string, kind: string, x: number, y: number, data: Record<string, string> };
const call = (page: Page, path: string, method = 'GET', body?: object) => page.evaluate(async ([url, how, sent]) => { const answer = await fetch(url as string, { method: how as string, ...(sent ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) } : {}) }); return { status: answer.status, body: await answer.json().catch(() => null) }; }, [path, method, body] as const);
const items = async (page: Page) => (await call(page, `/api/whiteboards/${page.url().split('/').at(-1)}?company=${company}`)).body.items as Item[];
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 }); const saved = (page: Page) => expect(page.locator('.wb-state')).toHaveText('Saved');
const thing = (page: Page, words: string) => page.locator('.react-flow__node').filter({ hasText: words }); const menu = (page: Page) => page.getByRole('menu'); const item = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });
const middle = async (page: Page, words: string) => { const box = (await thing(page, words).boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
/** A shared board with a node and a sticky note. */
async function filled(page: Page) {
 const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; await page.goto(`${list}/${id}`); await ready(page); const root = (await items(page))[0].id; const branch = randomUUID();
 const acts = [{ op: 'patch', id: root, set: { data: { title: 'Coffee shop' } } }, { op: 'put', id: branch, kind: 'topic', parent: root, rank: 1, data: { title: 'Menu' } }, { op: 'put', id: randomUUID(), kind: 'topic', parent: branch, rank: 1, data: { title: 'Beans' } }, { op: 'put', id: randomUUID(), kind: 'note', x: -60, y: 110, data: { title: 'Call the baker', w: 140, h: 120 } }];
 expect((await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 })).status).toBe(200); await call(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' }); await page.reload(); await ready(page); return id as string;
}

test('what the empty board\'s menu puts lands where it was opened, nearer and further, and a copied note is pasted there', async ({ page }) => {
 test.setTimeout(90000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'multi@example.com', list); await filled(page); const was = JSON.stringify(await items(page));
 const near = async (words: string, to: { x: number, y: number }) => { await expect.poll(async () => { const at = await middle(page, words); return Math.hypot(at.x - to.x, at.y - to.y); }).toBeLessThan(5); };
 // A right-click held and moved, on a thing and on the board, is no drag and writes nothing.
 for (const from of [await middle(page, 'Call the baker'), { x: 1000, y: 600 }]) { await page.mouse.move(from.x, from.y); await page.mouse.down({ button: 'right' }); await page.mouse.move(from.x + 60, from.y + 40, { steps: 4 }); await page.mouse.up({ button: 'right' }); await expect(menu(page)).toBeVisible(); await page.keyboard.press('Escape'); await expect(menu(page)).toHaveCount(0); await expect(page.getByRole('tree')).toBeFocused(); }
 await saved(page); expect(JSON.stringify(await items(page))).toBe(was);
 for (const [zoom, times, words, spot] of [['Zoom in', 2, 'Put when near', { x: 1080, y: 640 }], ['Zoom out', 5, 'Put when far', { x: 420, y: 240 }]] as const) {
  for (let time = 0; time < times; time += 1) { const before = await page.locator('.wb-zoom__n').textContent(); await page.getByRole('button', { name: zoom }).click(); await expect(page.locator('.wb-zoom__n')).not.toHaveText(before!); await expect.poll(() => page.locator('.react-flow__viewport').evaluate(async one => { const now = one.style.transform; await new Promise(next => requestAnimationFrame(() => requestAnimationFrame(next))); return now === one.style.transform; })).toBe(true); }
  await page.mouse.click(spot.x, spot.y, { button: 'right' }); await item(page, 'Sticky note').click(); await page.keyboard.type(words); await page.keyboard.press('Escape'); await near(words, spot);
 }
 await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); const note = await middle(page, 'Call the baker'); await page.mouse.click(note.x, note.y); await page.keyboard.press('Control+c'); const to = { x: 1060, y: 260 }; await page.mouse.click(to.x, to.y, { button: 'right' }); await item(page, 'Paste').click();
 await expect(thing(page, 'Call the baker')).toHaveCount(2); await expect.poll(async () => { const box = (await thing(page, 'Call the baker').last().boundingBox())!; return Math.hypot(box.x + box.width / 2 - to.x, box.y + box.height / 2 - to.y); }).toBeLessThan(5); await saved(page); expect((await items(page)).filter(one => one.kind === 'note')).toHaveLength(4);
});

test('a finger\'s long press opens the same menu and moves nothing, and a finger still drags', async ({ browser }, testInfo) => {
 test.setTimeout(90000); const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }); const page = await context.newPage(); await signIn(page, 'multi@example.com', list); await filled(page);
 const client = await context.newCDPSession(page); const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', spot?: { x: number, y: number }, ago = 0) => client.send('Input.dispatchTouchEvent', { type, touchPoints: spot ? [spot] : [], timestamp: Date.now() / 1000 - ago });
 const place = async () => { const { x, y } = (await items(page)).find(one => one.kind === 'note')!; return [x, y]; }; const was = await place(); const at = await middle(page, 'Call the baker');
 // A finger that trembles as it rests is still resting.
 await touch('touchStart', at); await touch('touchMove', { x: at.x + 5, y: at.y + 4 }); await touch('touchMove', { x: at.x + 7, y: at.y + 3 }); await expect(menu(page)).toBeVisible();
 // It moves and rests again before it lifts: its moves are told as made 100 ms ago. Lifted as it moves it is a flick, and the browser gives no click for a tap that comes while a flick runs (#5374).
 for (let step = 1; step <= 4; step += 1) await touch('touchMove', { x: at.x + step * 8, y: at.y + step * 8 }, 0.1); await touch('touchEnd');
 await expect(menu(page)).toBeVisible(); await expect(item(page, 'Duplicate')).toBeVisible(); const box = (await menu(page).boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390); expect(box.y + box.height).toBeLessThanOrEqual(844);
 for (const one of await page.getByRole('menuitem').all()) expect((await one.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
 await page.screenshot({ path: testInfo.outputPath('whiteboard-menu-390.png') }); await testInfo.attach('whiteboard-menu-390', { path: testInfo.outputPath('whiteboard-menu-390.png'), contentType: 'image/png' });
 await item(page, 'Color').tap(); await page.getByRole('button', { name: 'Red', exact: true }).tap(); await saved(page); await expect.poll(async () => (await items(page)).find(one => one.kind === 'note')!.data.color).toBe('red'); expect(await place()).toEqual(was);
 const from = await middle(page, 'Call the baker'); await touch('touchStart', from); for (let step = 1; step <= 6; step += 1) await touch('touchMove', { x: from.x - step * 6, y: from.y + step * 6 }); await touch('touchEnd'); await expect.poll(async () => (await place())[0]).toBeLessThan(was[0] - 10); await expect(menu(page)).toHaveCount(0); await context.close();
});

test('a Viewer of a shared board folds from the menu for themselves, and is given none where nothing can be done', async ({ page, browser }) => {
 await signIn(page, 'multi@example.com', list); const id = await filled(page); const context = await browser.newContext(); const viewer = await context.newPage(); await signIn(viewer, 'viewer@example.com', `${list}/${id}`); await ready(viewer); const was = JSON.stringify(await items(viewer));
 await thing(viewer, 'Menu').click({ button: 'right' }); await expect(viewer.getByRole('menuitem')).toHaveText([/^Open/, /^Fold branch/]); await item(viewer, 'Fold branch').click(); await expect(thing(viewer, 'Beans')).toHaveCount(0);
 await thing(viewer, 'Call the baker').click({ button: 'right' }); await expect(viewer.getByRole('menu')).toHaveCount(0); expect(JSON.stringify(await items(viewer))).toBe(was); await context.close();
});
