import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import { signIn } from './sign-in';

// #5207: a node of a whiteboard opened beside the map, in the browser with the database, a second person and a Viewer, on a phone too. What
// the panel holds and keeps is components/whiteboard-node.test.tsx's; an Agent at the same node and the board beside a chat
// whiteboards-agent.spec.ts's; its Task and Plan card whiteboards-work.spec.ts's.
const list = '/c/rs-learning/work/whiteboards'; const company = '10000000-0000-0000-0000-000000000001';
test.beforeAll(({}, testInfo) => { freshSeed(testInfo); });

const call = (page: Page, path: string, method = 'GET', body?: object) => page.evaluate(async ([url, how, sent]) => { const answer = await fetch(url as string, { method: how as string, ...(sent ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) } : {}) }); return { status: answer.status, body: await answer.json().catch(() => null) }; }, [path, method, body] as const);
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 }); const saved = (page: Page) => expect(page.locator('.wb-state')).toHaveText('Saved');
const node = (page: Page, title: string) => page.locator('.wb-node').filter({ has: page.locator('.wb-node__title').getByText(title, { exact: true }) }); const panel = (page: Page, title: string) => page.getByRole('complementary', { name: title });
const english = 'Raise the prices of the monthly plan before the new term'; const arabic = 'مراجعة أسعار الاشتراك السنوي قبل بداية الفصل الجديد';
const longEnglish = `# Why\n\nThe costs of the API went up by **12%** since March, and the monthly plan is the only one that loses money on a heavy user. ${'Every student who asks more than two hundred questions costs more than they pay. '.repeat(4)}\n\n## How\n\n1. Tell the current students\n2. Change the price page\n\n- [ ] Write the message\n- [x] Agree on the number\n\n| Plan | Now | New |\n|---|---|---|\n| Monthly | 200 | 240 |\n\n[The sheet](https://example.com/sheet)`;
const longArabic = `# لماذا\n\n${'تكلفة الـ API زادت 12% من شهر مارس، والاشتراك السنوي ما زال على سعره القديم. '.repeat(4)}\nThe old price stays for whoever paid.\n\n- [ ] كتابة الرسالة للطلبة الحاليين\n- [ ] تعديل صفحة الأسعار\n- [x] الاتفاق على الرقم\n\nنعرف أنها نجحت لو بقي 90% من الطلبة بعد شهر.`;
/** A shared board: Plan, over the two nodes with long details, over a node with none. */
async function filled(page: Page) {
 const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; const root = (await call(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id; const [one, two] = [randomUUID(), randomUUID()];
 const acts = [{ op: 'patch', id: root, set: { data: { title: 'Pricing' } } }, { op: 'put', id: one, kind: 'topic', parent: root, rank: 1, data: { title: english, note: longEnglish, link: 'https://example.com/plan' } }, { op: 'put', id: two, kind: 'topic', parent: root, rank: 2, data: { title: arabic, note: longArabic } }, { op: 'put', id: randomUUID(), kind: 'topic', parent: two, rank: 1, data: { title: 'Bare' } }];
 expect((await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 })).status).toBe(200); await call(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' }); await page.goto(`${list}/${id}`); await ready(page); return { id: id as string, root: root as string, one, two };
}
const noteOf = async (id: string) => (await laneRowsAsync<{ note: string | null }>(`select data->>'note' as note from public.whiteboard_items where id='${id}'`))[0]?.note;

for (const [width, height] of [[1440, 900], [900, 900], [390, 844]] as const) test(`at ${width} a node opens by each door, another in its place, a to-do is ticked and undone, and a second person's change arrives in it`, async ({ browser }, testInfo) => {
 test.setTimeout(150000); const phone = width === 390; const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const page = await context.newPage(); await signIn(page, 'omar@example.com', list); const at = await filled(page); await saved(page);
 const shot = async (name: string) => { const path = testInfo.outputPath(`${name}-${width}.png`); await page.screenshot({ path }); await testInfo.attach(`${name}-${width}`, { path, contentType: 'image/png' }); };
 const press = (title: string) => phone ? node(page, title).locator('.wb-node__title').tap() : node(page, title).locator('.wb-node__title').click(); const map = page.getByRole('tree', { name: 'Mind map' }); const still = (title: string) => expect.poll(async () => { const at = (await panel(page, title).boundingBox())!; return Math.round(at.x + at.width); }, 'slid in to the end of the page').toBe(width);
 const covers = async () => (await page.locator('.wb').evaluate(one => getComputedStyle(one).visibility)) === 'hidden';

 // Each door, and nothing asked of the server as it opens.
 const asked: string[] = []; page.on('request', request => asked.push(`${request.method()} ${new URL(request.url()).pathname}`));
 // Closed, the node is still the chosen one: tapped again at once it would be a double tap, which writes its title.
 const doors: [string, () => Promise<void>][] = [['mark', () => node(page, english).locator('button.wb-node__mark').click()], ['bar', async () => { await press(english); await page.getByRole('button', { name: 'Open', exact: true }).click(); }],
  ['menu', async () => { if (phone) await page.keyboard.press('Shift+F10'); else await node(page, english).locator('.wb-node__title').click({ button: 'right' }); await page.getByRole('menuitem', { name: 'Open', exact: true }).click(); }], ['keys', async () => { await page.keyboard.press('Shift+Enter'); }]];
 for (const [name, door] of doors) {
  asked.length = 0; await door(); await expect(panel(page, english)).toBeFocused(); await still(english); expect(asked.filter(one => /_next|whiteboards/.test(one)), `${name}: ${asked.join()}`).toEqual([]); testInfo.annotations.push({ type: `requests as it opens, by the ${name}`, description: `${asked.length}: ${asked.join(', ')}` });
  if (name === 'keys') break; await (name === 'bar' ? panel(page, english).getByRole('button', { name: 'Close' }).click() : page.keyboard.press('Escape')); await expect(panel(page, english)).toHaveCount(0); await expect(map).toBeFocused();
 }
 await shot('node-english');
 const box = (await panel(page, english).boundingBox())!;
 if (phone) {
  // The whole screen down to the app's tab bar, as a Task's window is, and everything pressed a finger wide.
  const bar = (await page.getByRole('navigation').filter({ hasText: 'Inbox' }).filter({ visible: true }).boundingBox())!; expect([box.x, box.y, box.width]).toEqual([0, 0, 390]); expect(Math.abs(box.y + box.height - bar.y)).toBeLessThanOrEqual(1); expect(await covers()).toBe(true);
  for (const one of await panel(page, english).locator('button:visible, a:visible').all()) { const size = await one.evaluate(element => { const own = element.getBoundingClientRect(); const more = getComputedStyle(element, '::before'); const by = more.position === 'absolute' ? parseFloat(more.top) * -2 : 0; return Math.min(own.height + by, 999); }); expect(size, await one.innerText()).toBeGreaterThanOrEqual(43.5); }
 } else if (!await covers()) {
  // The map beside it pans, zooms and keeps the node clear of the panel.
  const own = (await node(page, english).boundingBox())!; expect(own.x + own.width).toBeLessThanOrEqual(box.x); const view = page.locator('.react-flow__viewport'); const was = await view.getAttribute('style'); await page.mouse.move(box.x / 2, height - 200); await page.mouse.wheel(0, 40); await expect(view).not.toHaveAttribute('style', was!);
  // The map is still once it has zoomed all the way in: a press on a node still gliding may land beside it.
  const scale = () => view.evaluate(one => new DOMMatrix(getComputedStyle(one).transform).a); const from = await scale(); await page.getByRole('button', { name: 'Zoom in' }).click(); await expect.poll(scale).toBeCloseTo(from * 1.2, 3);
 }
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

 // Another node in its place: from the map where there is room for both, and by the ways in the panel.
 if (await covers()) { await panel(page, english).getByRole('button', { name: 'Pricing', exact: true }).click(); await panel(page, 'Pricing').getByRole('button', { name: arabic }).click(); await expect(panel(page, arabic)).toBeFocused(); }
 else { await press(arabic); await expect(panel(page, arabic)).toBeVisible(); await expect(map).toBeFocused(); }
 await still(arabic); await expect(panel(page, english)).toHaveCount(0); expect(await panel(page, arabic).getByText('The old price stays').evaluate(one => getComputedStyle(one).direction)).toBe('ltr'); expect(await panel(page, arabic).getByText('لماذا', { exact: true }).evaluate(one => getComputedStyle(one).direction)).toBe('rtl'); await shot('node-arabic');

 // A tick is one change, and one Undo takes it back.
 const more = panel(page, arabic).getByRole('button', { name: 'Show more' }); if (await more.isVisible()) await more.click(); const todo = panel(page, arabic).getByRole('checkbox', { name: 'تعديل صفحة الأسعار' }); await todo.click(); await expect(todo).toBeChecked(); await expect.poll(() => noteOf(at.two)).toBe(longArabic.replace('- [ ] تعديل', '- [x] تعديل'));
 if (phone) { await panel(page, arabic).getByRole('button', { name: 'Close' }).click(); await page.getByRole('button', { name: 'Undo', exact: true }).click(); await press(arabic); await page.getByRole('button', { name: 'Open', exact: true }).click(); } else await page.keyboard.press('Control+z');
 await expect.poll(() => noteOf(at.two)).toBe(longArabic);

 // A second person writes in the same node: it is there with no reload.
 const theirs = await browser.newContext(); const other = await theirs.newPage(); await signIn(other, 'manager@example.com', `${list}/${at.id}`); await ready(other); await node(other, arabic).locator('button.wb-node__mark').click(); await panel(other, arabic).getByRole('button', { name: 'Edit details' }).click(); await panel(other, arabic).getByRole('textbox', { name: 'Details' }).fill('قررنا: 10% فقط\n- [ ] Tell everyone'); await panel(other, arabic).getByRole('button', { name: 'Done' }).click();
 await expect(panel(page, arabic)).toContainText('قررنا: 10% فقط', { timeout: 10000 }); await expect(panel(page, arabic).getByRole('checkbox', { name: 'Tell everyone' })).toBeVisible();
 // And deletes it: the panel closes and says so.
 await other.keyboard.press('Escape'); await other.keyboard.press('Delete'); await expect(panel(page, arabic)).toHaveCount(0, { timeout: 10000 }); await expect(page.getByText(`“${arabic}” was deleted, so its details closed.`)).toBeVisible(); await theirs.close(); await context.close();
});

test('what is being written outlives a lost connection and a reload, and somebody else\'s change meanwhile is said', async ({ page, browser }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list); const at = await filled(page); const words = 'خطة جديدة\n- [ ] first step'; const side = panel(page, 'Bare'); const field = side.getByRole('textbox', { name: 'Details' });
 await node(page, 'Bare').click(); await page.keyboard.press('Shift+Enter'); await side.getByRole('button', { name: 'Add details' }).click(); await page.context().setOffline(true); await field.fill(words); await page.context().setOffline(false); await page.reload(); await ready(page);
 await node(page, 'Bare').click(); await page.keyboard.press('Shift+Enter'); await expect(field).toHaveValue(words); const bare = (await laneRowsAsync<{ id: string }>(`select id from public.whiteboard_items where board_id='${at.id}' and data->>'title'='Bare'`))[0].id;
 const context = await browser.newContext(); const other = await context.newPage(); await signIn(other, 'manager@example.com', `${list}/${at.id}`); expect((await call(other, `/api/whiteboards/${at.id}`, 'PATCH', { company, acts: [{ op: 'patch', id: bare, set: { data: { note: 'theirs' } } }], since: 0 })).status).toBe(200);
 await expect(side.getByRole('alert')).toContainText('Somebody changed this while you were writing', { timeout: 10000 }); await expect(field).toHaveValue(words);
 // Done with no connection, it is saved when there is one.
 await page.context().setOffline(true); await side.getByRole('button', { name: 'Done' }).click(); await expect(side.getByRole('checkbox', { name: 'first step' })).toBeVisible(); await expect(page.locator('.wb-state')).toContainText('Offline', { timeout: 15000 }); await page.context().setOffline(false); await saved(page); expect(await noteOf(bare)).toBe(words);
 // As long as a node's details may be, in Arabic.
 const long = 'سعر '.repeat(2500).trim().padEnd(10_000, 'ض'); await side.getByRole('button', { name: 'Edit details' }).click(); await field.fill(long); await side.getByRole('button', { name: 'Done' }).click(); await expect.poll(async () => [...(await noteOf(bare) ?? '')].length).toBe(10_000); expect(await noteOf(bare)).toBe(long); await context.close();
});

test('a Viewer opens a node and reads all of it, is given nothing that changes it, and is refused by the server', async ({ page, browser }) => {
 test.setTimeout(90000); await signIn(page, 'omar@example.com', list); const at = await filled(page); const context = await browser.newContext({ reducedMotion: 'reduce' }); const viewer = await context.newPage(); await signIn(viewer, 'viewer@example.com', `${list}/${at.id}`); await ready(viewer);
 await node(viewer, english).locator('button.wb-node__mark').click(); const side = panel(viewer, english); await expect(side).toBeFocused(); expect(await side.evaluate(one => one.getAnimations().length), 'no slide with reduced motion').toBe(0); await expect(side.getByRole('table')).toHaveCount(1); await expect(side.getByRole('checkbox', { name: 'Write the message' })).toHaveAttribute('aria-disabled', 'true');
 for (const name of [/details$/, /link$/i, /^Make a/]) await expect(side.getByRole('button', { name })).toHaveCount(0); expect((await call(viewer, `/api/whiteboards/${at.id}`, 'PATCH', { company, acts: [{ op: 'patch', id: at.one, set: { data: { note: 'x' } } }], since: 0 })).status).toBe(403); expect(await noteOf(at.one)).toBe(longEnglish); await context.close();
});

// A node being written in breaks its lines where it is read: its box drew the words wider than the words that size the
// node, so the last word went to a line the node had no room for and the line before it was hidden.
test('words written in a node stand whole in the box that holds them', async ({ page }) => {
 await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', list);
 const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; await page.goto(`${list}/${id}`); await ready(page);
 const field = page.getByRole('textbox', { name: 'Text of the node' }); await expect(field).toBeFocused();
 const hidden = () => field.evaluate((box: HTMLTextAreaElement) => box.scrollHeight - box.clientHeight);
 expect(await hidden(), 'its placeholder').toBeLessThanOrEqual(0);
 for (const words of ['Launch plan', 'Weekly newsletter', 'خطة الإطلاق launch plan']) { await field.fill(words); expect(await hidden(), words).toBeLessThanOrEqual(0); }
});
