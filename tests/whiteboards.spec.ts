import type { Browser, Page } from '@playwright/test';
import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import { signIn } from './sign-in';
import { expectDarkContrast } from './contrast';
import { motionEnded } from './settled';

// #5050 (ADR 0091): a whiteboard whole in the browser, two people and the database for real. What each key does on the map is
// tests/components/whiteboard-map.test.tsx's, and what the database refuses is supabase/tests/whiteboards.sql's.
const list = '/c/rs-learning/work/whiteboards';
test.beforeAll(({}, testInfo) => { freshSeed(testInfo); });

const items = (page: Page) => page.locator('[role="treeitem"]').evaluateAll(all => all.map(one => `${'·'.repeat(Number(one.ariaLevel) - 1)}${one.ariaLabel}`));
const nodeOf = (page: Page, title: string) => page.locator('.wb-node', { has: page.locator('.wb-node__title').getByText(title, { exact: true }) });
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
const saved = (page: Page) => expect(page.locator('.wb-state')).toHaveText('Saved');
/** Where a node is, once the map has stopped moving. */
const still = async (page: Page, title: string) => { const node = nodeOf(page, title); let was = ''; await expect.poll(async () => { const now = JSON.stringify(await node.boundingBox()); const same = now === was; was = now; return same; }, { intervals: [120] }).toBe(true); const box = JSON.parse(was) as { x: number, y: number, width: number, height: number }; return { ...box, at: { x: box.x + box.width / 2, y: box.y + box.height / 2 } }; };
async function make(page: Page) { await page.getByRole('button', { name: 'New whiteboard' }).click(); await expect(page).toHaveURL(/\/work\/whiteboards\/[0-9a-f-]{36}$/); await ready(page); await expect(page.getByRole('textbox', { name: 'Text of the node' })).toBeFocused(); return new URL(page.url()).pathname; }
async function asPerson(browser: Browser, email: string, path: string, options = {}) { const context = await browser.newContext(options); const page = await context.newPage(); await signIn(page, email, path); return page; }
async function drag(page: Page, from: { x: number, y: number }, to: { x: number, y: number }) { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 }); await page.mouse.move(to.x, to.y, { steps: 4 }); }

test('a board is made, three levels are built by keyboard, a branch is dragged, undone, kept across a reload, shared, and a second person sees a change arrive', async ({ page, browser }) => {
 test.setTimeout(180000);
 await signIn(page, 'multi@example.com', list);
 await expect(page.getByText('A whiteboard is a mind map you build together')).toBeVisible();
 const path = await make(page);
 await page.keyboard.type('Launch'); await page.keyboard.press('Tab'); await page.keyboard.type('Audience'); await page.keyboard.press('Tab'); await page.keyboard.type('Students'); await page.keyboard.press('Enter');
 await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter'); await page.keyboard.type('Channels'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); await page.keyboard.type('Budget'); await page.keyboard.press('Enter');
 const built = ['Launch', '·Audience', '··Students', '·Channels', '·Budget'];
 expect(await items(page)).toEqual(built);

 // Dropped on another node, which is marked before the drop, a branch hangs under it, whole.
 const channels = await still(page, 'Channels'); const audience = await still(page, 'Audience');
 await drag(page, audience.at, channels.at); await expect(nodeOf(page, 'Channels')).toHaveAttribute('data-target', 'true'); await page.mouse.up();
 await expect.poll(() => items(page)).toEqual(['Launch', '·Channels', '··Audience', '···Students', '·Budget']);
 await page.keyboard.press('Control+z'); await expect.poll(() => items(page)).toEqual(built);
 // Never into its own branch: over its own child nothing is marked, and it stays a main branch.
 const from = await still(page, 'Audience'); const child = await still(page, 'Students');
 await drag(page, from.at, child.at); await expect(page.locator('.wb-node[data-target]')).toHaveCount(0); await page.mouse.up(); await expect.poll(() => items(page)).toEqual(built);
 await page.keyboard.press('Control+z');

 // Dropped on the page it stays where it was put, its branch with it, until Tidy up.
 const before = await still(page, 'Budget'); const kid = await still(page, 'Students'); const top = await still(page, 'Audience');
 await drag(page, top.at, { x: top.at.x + 60, y: top.at.y - 120 }); await page.mouse.up();
 const put = await still(page, 'Audience'); const along = await still(page, 'Students'); const root = await still(page, 'Budget');
 expect(Math.abs(along.x - put.x - (kid.x - top.x))).toBeLessThan(1); expect(Math.abs(along.y - put.y - (kid.y - top.y))).toBeLessThan(1);
 expect(put.y - root.y).toBeLessThan(top.y - before.y - 60);
 await saved(page); await page.reload(); await ready(page); expect(await items(page)).toEqual(built);
 const again = await still(page, 'Audience'); const againBudget = await still(page, 'Budget'); expect(Math.abs(again.y - againBudget.y - (put.y - root.y))).toBeLessThan(2);
 await page.getByRole('button', { name: 'Tidy up' }).click(); await expect(page.getByRole('button', { name: 'Tidy up' })).toHaveAttribute('aria-disabled', 'true');

 // Nobody else reads it, an Administrator neither: the page a board that does not exist has.
 const other = await asPerson(browser, 'omar@example.com', path);
 const missing = other.getByRole('heading', { name: /not found|could not be found|does not exist/i }).first(); await expect(missing).toBeVisible(); const words = await missing.textContent();
 await other.goto(`${list}/00000000-0000-4000-8000-000000000000`); await expect(missing).toHaveText(words ?? '');
 await page.getByRole('button', { name: 'Share' }).click(); await page.getByRole('button', { name: /^The Company/ }).click(); await expect(page.getByRole('button', { name: 'Shared', exact: true })).toBeVisible();
 await other.goto(list); await other.getByRole('link', { name: 'Launch' }).click(); await expect(other).toHaveURL(new RegExp(`${path}$`)); await ready(other);
 // Only its maker says who sees it.
 await expect(other.getByRole('button', { name: /^Share/ })).toHaveCount(0);

 // A change arrives within two seconds, and no page reads the whole board again for it.
 const whole: string[] = []; other.on('request', request => { if (request.method() === 'GET' && request.url().includes('/api/whiteboards/')) whole.push(request.url()); });
 await nodeOf(page, 'Channels').click(); await page.keyboard.press('Tab'); await page.keyboard.type('Arrives'); await page.keyboard.press('Enter');
 const sent = Date.now(); await expect(nodeOf(other, 'Arrives')).toBeVisible({ timeout: 2000 }); expect(Date.now() - sent).toBeLessThan(2000);
 // Two people in different nodes at once both keep their words; in the same node the last saved stays and both see it.
 await nodeOf(page, 'Budget').click(); await nodeOf(other, 'Students').click();
 await Promise.all([(async () => { await page.keyboard.type('Budget by one'); await page.keyboard.press('Enter'); })(), (async () => { await other.keyboard.type('Students by another'); await other.keyboard.press('Enter'); })()]);
 for (const one of [page, other]) { await expect(nodeOf(one, 'Budget by one')).toBeVisible(); await expect(nodeOf(one, 'Students by another')).toBeVisible(); }
 await nodeOf(page, 'Channels').click(); await nodeOf(other, 'Channels').click();
 await page.keyboard.type('First saved'); await page.keyboard.press('Enter'); await saved(page); await other.keyboard.type('Last saved'); await other.keyboard.press('Enter');
 for (const one of [page, other]) await expect(nodeOf(one, 'Last saved')).toBeVisible();
 expect(whole).toEqual([]);
 // Undo takes back this person's own: not the words the other wrote over them.
 await page.keyboard.press('Control+z'); await expect(nodeOf(page, 'Last saved')).toBeVisible(); await expect(nodeOf(page, 'Budget by one')).toHaveCount(0);

 // Out of sight a page holds no connection, and catches up when it is shown.
 const show = (state: string) => other.evaluate(now => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now }); document.dispatchEvent(new Event('visibilitychange')); }, state);
 const socket = other.waitForEvent('websocket', { predicate: one => one.url().includes('/api/whiteboards/events') });
 await show('hidden'); await nodeOf(page, 'Last saved').click(); await page.keyboard.type('While away'); await page.keyboard.press('Enter'); await saved(page);
 await expect(nodeOf(other, 'Last saved')).toBeVisible(); await show('visible'); await socket; await expect(nodeOf(other, 'While away')).toBeVisible();

 // With no connection the change is kept in the page, and saved once it is back.
 await page.context().setOffline(true); await page.keyboard.press('Tab'); await page.keyboard.type('Kept'); await page.keyboard.press('Enter'); await expect(page.locator('.wb-state')).toContainText('Offline');
 await page.context().setOffline(false); await saved(page); await expect(nodeOf(other, 'Kept')).toBeVisible();

 // Made private again, it is gone for the other, whose page is open on it.
 await page.getByRole('button', { name: 'Shared', exact: true }).click(); await page.getByRole('button', { name: /^Only you/ }).click();
 await expect(other.locator('.wb')).toHaveCount(0, { timeout: 15000 }); await expect(missing).toBeVisible();
 // The board has its own address: Back and Forward go between it and the list.
 const listed = page.getByRole('main').getByRole('link', { name: 'Launch' });
 await page.getByRole('link', { name: 'All whiteboards' }).click(); await expect(listed).toBeVisible(); await page.goBack(); await ready(page); await expect(page).toHaveURL(new RegExp(`${path}$`)); await page.goForward(); await expect(listed).toBeVisible();
});

test('a board is renamed, duplicated, found, archived with Undo, restored, and deleted for good only once archived, after asking', async ({ page }) => {
 await signIn(page, 'manager@example.com', list); await make(page); await page.keyboard.type('Autumn'); await page.keyboard.press('Enter'); await saved(page);
 await page.getByRole('link', { name: 'All whiteboards' }).click();
 const row = (name: string) => page.locator('.wbl-row', { has: page.getByRole('link', { name, exact: true }) }); const menu = async (name: string, act: string) => { await row(name).getByRole('button', { name: `More for ${name}` }).click(); await page.getByRole('menuitem', { name: act }).click(); };
 await expect(row('Autumn')).toContainText('Private'); await expect(row('Autumn')).toContainText('1 node');
 await menu('Autumn', 'Rename'); await page.getByRole('textbox', { name: 'Name of the whiteboard' }).fill('خطة الخريف'); await page.keyboard.press('Enter'); await expect(row('خطة الخريف')).toBeVisible();
 await menu('خطة الخريف', 'Duplicate'); await expect(row('Copy of خطة الخريف')).toBeVisible();
 // Search reads Arabic as people write it, and the central topic too.
 const search = page.getByRole('searchbox', { name: 'Search whiteboards' }); await search.fill('خطه'); await expect(page.locator('.wbl-row')).toHaveCount(2); await search.fill('nothing like it'); await expect(page.getByText('No whiteboard matches')).toBeVisible(); await search.fill('');
 await row('Copy of خطة الخريف').getByRole('button').click(); await expect(page.getByRole('menuitem', { name: 'Delete for good' })).toHaveCount(0); await page.getByRole('menuitem', { name: 'Archive' }).click();
 await expect(row('Copy of خطة الخريف')).toHaveCount(0); await page.getByRole('button', { name: 'Undo' }).click(); await expect(row('Copy of خطة الخريف')).toBeVisible();
 await menu('Copy of خطة الخريف', 'Archive'); await page.getByRole('button', { name: 'Archived', exact: true }).click(); await menu('Copy of خطة الخريف', 'Restore'); await page.getByRole('button', { name: 'Current', exact: true }).click(); await menu('Copy of خطة الخريف', 'Archive');
 await page.getByRole('button', { name: 'Archived', exact: true }).click(); await menu('Copy of خطة الخريف', 'Delete for good');
 const ask = page.getByRole('dialog', { name: /Delete .* for good/ }); await ask.getByRole('button', { name: 'Cancel' }).click(); await expect(row('Copy of خطة الخريف')).toBeVisible();
 await menu('Copy of خطة الخريف', 'Delete for good'); await ask.getByRole('button', { name: 'Delete for good' }).click(); await expect(page.getByText('No archived whiteboards.')).toBeVisible();
 await expect.poll(() => laneRowsAsync(`select count(*) from public.whiteboards where title like 'Copy of%'`)).toEqual([{ count: 0 }]);
});

test('a Viewer reads a shared board and changes nothing, and every Member has the tab', async ({ page, browser }) => {
 await signIn(page, 'omar@example.com', '/c/rs-learning/work/kanban'); const tabs = page.getByRole('navigation', { name: 'Work' }); await tabs.getByRole('link', { name: 'Whiteboards' }).click(); await expect(page).toHaveURL(new RegExp(`${list}$`)); await expect(tabs.getByRole('link', { name: 'Whiteboards' })).toHaveAttribute('aria-current', 'page');
 const path = await make(page); await page.keyboard.type('For all'); await page.keyboard.press('Tab'); await page.keyboard.type('One'); await page.keyboard.press('Enter');
 await page.getByRole('button', { name: 'Share' }).click(); await page.getByRole('button', { name: /^The Company/ }).click(); await saved(page);
 const viewer = await asPerson(browser, 'viewer@example.com', list); await expect(viewer.getByRole('button', { name: 'New whiteboard' })).toHaveCount(0); await expect(viewer.getByRole('button', { name: /^More for/ })).toHaveCount(0);
 await viewer.getByRole('link', { name: 'For all' }).click(); await ready(viewer); await expect(viewer.getByText('Read only')).toBeVisible();
 await nodeOf(viewer, 'One').click(); await viewer.keyboard.type('x'); await viewer.keyboard.press('Delete'); expect(await items(viewer)).toEqual(['For all', '·One']);
 for (const name of ['Add child', 'Edit text', 'Delete node', 'Undo']) await expect(viewer.getByRole('button', { name })).toHaveCount(0);
 const [{ company_id: company }] = await laneRowsAsync(`select company_id from public.whiteboards where id='${path.split('/').at(-1)}'`);
 expect((await viewer.request.patch(`/api/whiteboards/${path.split('/').at(-1)}`, { data: { company, acts: [{ op: 'board', set: { title: 'Mine' } }], since: 0 } })).status()).toBe(403);
});

test('on a phone a map is read, moved by touch, and built from buttons a finger wide', async ({ browser }) => {
 test.setTimeout(90000);
 const page = await asPerson(browser, 'multi@example.com', list, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
 await page.getByRole('button', { name: 'New whiteboard' }).tap(); await ready(page); await page.keyboard.type('Phone'); await page.keyboard.press('Enter');
 await page.getByRole('button', { name: 'Add child' }).tap(); await page.keyboard.type('First'); await page.keyboard.press('Enter'); await page.getByRole('button', { name: 'Add sibling' }).tap(); await page.keyboard.type('Second'); await page.keyboard.press('Enter');
 await page.getByRole('button', { name: 'Edit text' }).tap(); await page.keyboard.type(' too'); await page.keyboard.press('Enter'); expect(await items(page)).toEqual(['Phone', '·First', '·Second too']);
 const small = await page.locator('.wb-btn:visible, .wb-name__title > button').evaluateAll(all => all.flatMap(one => { const { width, height } = one.getBoundingClientRect(); return width >= 44 && height >= 44 ? [] : [`${one.ariaLabel ?? one.textContent}: ${width}x${height}`]; })); expect(small).toEqual([]);
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
 // A finger on the page moves the map, and on a node moves the node.
 const touch = await page.context().newCDPSession(page); const swipe = async (from: { x: number, y: number }, by: { x: number, y: number }) => { const at = (part: number) => [{ x: from.x + by.x * part, y: from.y + by.y * part }]; await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) }); for (const part of [0.25, 0.5, 0.75, 1]) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(part) }); await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
 const first = await still(page, 'First'); await swipe({ x: 60, y: 300 }, { x: 0, y: 80 }); const moved = await still(page, 'First'); expect(Math.abs(moved.y - first.y - 80)).toBeLessThan(12);
 await swipe(moved.at, { x: 20, y: -90 }); await expect(page.getByRole('button', { name: 'Tidy up' })).not.toHaveAttribute('aria-disabled', 'true');
 await nodeOf(page, 'First').tap(); await page.getByRole('button', { name: 'Delete node' }).tap(); expect(await items(page)).toEqual(['Phone', '·Second too']);
});

test('the words of a filled map and of the list keep 4.5:1 on every colour, at 1440, 900 and 390', async ({ page }) => {
 await signIn(page, 'manager@example.com', list); await make(page); await page.keyboard.type('Colours'); await page.keyboard.press('Enter');
 // Nine main branches: each of the eight colours, and the first again.
 await page.evaluate(text => { const data = new DataTransfer(); data.setData('text/plain', text); document.querySelector('[role="tree"]')?.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })); }, Array.from({ length: 9 }, (_, index) => `Branch ${index}\n  Under ${index}`).join('\n'));
 await expect(page.locator('.wb-node')).toHaveCount(19); expect(new Set(await page.locator('.wb-node[data-depth="1"]').evaluateAll(all => all.map(one => (one as HTMLElement).dataset.color)))).toHaveProperty('size', 8);
 for (const width of [1440, 900, 390]) { await page.setViewportSize({ width, height: 844 }); await motionEnded(page.locator('.app-content'), 'the board', { subtree: true }); await expectDarkContrast(page); }
 await saved(page); await page.getByRole('link', { name: 'All whiteboards' }).click(); await expect(page.locator('.wbl-row').first()).toBeVisible();
 // The shell fades a view in as it is entered (app/shell/base.css): its colours are read once it is whole.
 await motionEnded(page.locator('.app-content'), 'the list', { subtree: true }); await expectDarkContrast(page);
});

test('the canvas is loaded by an open whiteboard and by no other page', async ({ page }) => {
 test.setTimeout(120000);
 const heavy: string[] = []; page.on('response', async response => { if (response.request().resourceType() !== 'script') return; const text = await response.text().catch(() => ''); if (text.includes('react-flow__viewport')) heavy.push(new URL(page.url()).pathname); });
 await signIn(page, 'omar@example.com', '/c/rs-learning/chats');
 for (const path of ['/c/rs-learning/work/kanban', '/c/rs-learning/plan', list]) { await page.goto(path); await page.waitForLoadState('networkidle'); }
 expect(heavy).toEqual([]);
 await make(page); expect(heavy.length).toBeGreaterThan(0);
});
