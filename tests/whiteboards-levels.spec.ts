import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import { motionEnded } from './settled';
import { signIn } from './sign-in';

// #5239: the levels of a whiteboard's nodes in the browser with the database: the card at three widths, a level set from the page, the map
// zoomed past where a summary is read, a Viewer and the picture. Each place a level is set from, several at once and what is missing are
// components/whiteboard-levels.test.tsx's; what a level says and its Tasks whiteboard-levels.test.mjs's.
const list = '/c/rs-learning/work/whiteboards'; const company = '10000000-0000-0000-0000-000000000001';
test.beforeAll(({}, testInfo) => { freshSeed(testInfo); });

const call = (page: Page, path: string, method = 'GET', body?: object) => page.evaluate(async ([url, how, sent]) => { const answer = await fetch(url as string, { method: how as string, ...(sent ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) } : {}) }); return { status: answer.status, body: await answer.json().catch(() => null) }; }, [path, method, body] as const);
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 }); const saved = (page: Page) => expect(page.locator('.wb-state')).toHaveText('Saved');
const node = (page: Page, title: string) => page.locator('.wb-node').filter({ has: page.locator('.wb-node__title').getByText(title, { exact: true }) }); const panel = (page: Page, title: string) => page.getByRole('complementary', { name: title });
const english = 'Sell the yearly plan through schools before the new term'; const arabic = 'البيع للأفراد من إعلانات الموسم قبل بداية الفصل الجديد';
const nodes: [string, string, string | null, string][] = [ // title, level, over it, details
 ['400 paying students', 'goal', null, 'Four hundred students pay by the end of March, up from 180 today.\n\n## Measure\nPaid orders, in the shop'],
 [english, 'strategy', '400 paying students', `${'A school buys for **a whole class** at once, so one sale is worth thirty and costs one visit. '.repeat(3)}\n\n## Why\nThe budget is set in January`],
 [arabic, 'strategy', '400 paying students', `${'الفرد بيقرر في **نفس اليوم** لو السعر واضح، والـ API بيقول إن الموسم هو الوقت. '.repeat(3)}\n\n## ليه\nالميزانية جاهزة`],
 ['Private schools first', 'decision', english, '# What we chose\nPrivate schools'], ['قائمة بخمسين مدرسة', 'work', 'Private schools first', 'خمسين مدرسة بأرقامهم في شيت واحد.'], ['A film of the class', 'work', arabic, ''], ['Bare', '', arabic, 'Only a line'],
];
/** A shared board of them, opened. */
async function filled(page: Page) {
 const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; const root = (await call(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id; const ids = new Map(nodes.map(([title]) => [title, randomUUID() as string]));
 const acts = [{ op: 'patch', id: root, set: { data: { title: 'Year' } } }, ...nodes.map(([title, level, over, note], at) => ({ op: 'put', id: ids.get(title), kind: 'topic', parent: over ? ids.get(over) : root, rank: at + 1, data: { title, ...(level && { level }), ...(note && { note }) } }))];
 expect((await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 })).status).toBe(200); await call(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' }); await page.goto(`${list}/${id}`); await ready(page); return { id: id as string, ids };
}
const levelIn = async (id: string) => (await laneRowsAsync<{ level: string | null }>(`select data->>'level' as level from public.whiteboard_items where id='${id}'`))[0]?.level;

for (const [width, height] of [[1440, 900], [900, 900], [390, 844]] as const) test(`at ${width} long Arabic and English stand in their cards, light or dark, and a level is set from the bar and undone`, async ({ browser }, testInfo) => {
 test.setTimeout(120000); const phone = width === 390; const as = { viewport: { width, height }, deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) }; const context = await browser.newContext({ ...as, colorScheme: 'dark' }); const page = await context.newPage(); await signIn(page, 'omar@example.com', list); const at = await filled(page); await saved(page);
 const shot = async (on: Page, name: string) => { const path = testInfo.outputPath(`${name}-${width}.png`); await on.screenshot({ path }); await testInfo.attach(`${name}-${width}`, { path, contentType: 'image/png' }); };
 await page.getByRole('button', { name: 'Fit to screen' }).click(); await expect(page.locator('.wb-node__sum:visible'), 'read at this size, or not drawn').toHaveCount(phone ? 0 : 4); await shot(page, 'levels-dark');
 // Three lines at most, in the direction of its words, nothing over the card's edge, no card over another.
 for (const [title, side] of [[english, 'ltr'], [arabic, 'rtl']]) { const sum = node(page, title).locator('.wb-node__sum'); expect(await sum.evaluate((one: HTMLElement) => [one.offsetHeight / parseFloat(getComputedStyle(one).lineHeight), getComputedStyle(one).direction, one.scrollWidth <= one.clientWidth])).toEqual([3, side, true]); }
 await expect(node(page, 'Private schools first').locator('.wb-node__sum')).toHaveCount(0); await expect(node(page, 'Bare').locator('.wb-node__level, .wb-node__sum')).toHaveCount(0);
 const over = await page.locator('.wb-node').evaluateAll(all => { const boxes = all.map(one => one.getBoundingClientRect()); return boxes.flatMap((a, at) => boxes.slice(at + 1).filter(b => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)).length; }); expect(over, 'cards over each other').toBe(0);
 // Said beside the title in the list a screen reader reads.
 await expect(page.getByRole('treeitem', { name: `Strategy: ${arabic}` })).toHaveCount(1); await expect(page.getByRole('treeitem', { name: /^Bare/ })).toHaveCount(1);
 const press = (title: string) => phone ? node(page, title).locator('.wb-node__title').tap() : node(page, title).locator('.wb-node__title').click();
 const fits = async () => { for (const one of await page.locator('.wb-bar--node button:visible').all()) { const own = (await one.boundingBox())!; expect(own.x, await one.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(0); expect(own.x + own.width, await one.getAttribute('aria-label') ?? '').toBeLessThanOrEqual(phone ? 382 : width); if (phone) expect(Math.min(own.width, own.height)).toBeGreaterThanOrEqual(43.5); } };
 await press('Bare'); await fits(); await page.getByRole('toolbar', { name: 'Node tools' }).getByRole('button', { name: 'Level', exact: true }).click(); const choices = page.getByRole('dialog', { name: 'Level' }); await expect(choices).toBeVisible(); await shot(page, 'levels-choices');
 const box = (await choices.boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width); const none = choices.getByRole('button', { name: 'No level' }); expect(await none.evaluate(one => { const own = one.getBoundingClientRect(); return [own.left + 4, own.right - 4].every(x => one.contains(document.elementFromPoint(x, own.top + own.height / 2))); }), 'no other bar over it').toBe(true); if (phone) for (const one of await choices.getByRole('button').all()) expect((await one.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
 await choices.getByRole('button', { name: /^Decision/ }).click(); await expect(node(page, 'Bare').locator('.wb-node__level')).toHaveText('Decision'); await expect(node(page, 'Bare').locator('.wb-node__sum')).toHaveText('Only a line'); await expect.poll(() => levelIn(at.ids.get('Bare')!)).toBe('decision');
 if (await page.getByRole('dialog', { name: 'Level' }).isVisible()) await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'Undo', exact: true }).click(); await expect(node(page, 'Bare').locator('.wb-node__level')).toHaveCount(0); await expect.poll(() => levelIn(at.ids.get('Bare')!)).toBeNull();
 // Its panel: the level, and what is missing.
 await press(arabic); await expect(page.getByRole('button', { name: 'Turn into Tasks' })).toBeVisible(); await fits(); await page.getByRole('button', { name: 'Open', exact: true }).click(); const side = panel(page, arabic); await expect(side.getByRole('group', { name: 'Level' }).getByRole('button', { name: 'Strategy' })).toHaveAttribute('aria-pressed', 'true'); await expect(side.getByRole('button', { name: 'Write الدليل' })).toBeVisible(); await motionEnded(side, 'the panel'); await shot(page, 'levels-panel');
 if (phone) for (const one of await side.locator('.wb-side__levels button, .wb-side__missing button').all()) { const size = await one.evaluate(element => { const more = getComputedStyle(element, '::before'); return element.getBoundingClientRect().height + (more.position === 'absolute' ? parseFloat(more.top) * -2 : 0); }); expect(size, await one.innerText()).toBeGreaterThanOrEqual(43.5); }
 expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 // The app has one theme (ADR 0070): a browser that asks for a light one is drawn the same card.
 const look = (on: Page) => node(on, english).evaluate(one => [one, ...one.children].map(each => { const css = getComputedStyle(each); return [css.color, css.backgroundColor]; })); const light = await browser.newContext({ ...as, colorScheme: 'light', storageState: await context.storageState() }); const other = await light.newPage(); await other.goto(`${list}/${at.id}`); await ready(other); await other.getByRole('button', { name: 'Fit to screen' }).click(); expect(await look(other)).toEqual(await look(page)); await shot(other, 'levels-light'); await light.close(); await context.close();
});

test('zoomed out past where a summary is read and back, no node moves, and a picture of the board shows the cards', async ({ browser }) => {
 test.setTimeout(120000); const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const page = await context.newPage(); await signIn(page, 'omar@example.com', list); const at = await filled(page); await page.getByRole('button', { name: 'Fit to screen' }).click();
 const places = () => page.locator('.react-flow__node').evaluateAll(all => all.map(one => [(one as HTMLElement).dataset.id, (one as HTMLElement).style.transform, (one as HTMLElement).offsetWidth, (one as HTMLElement).offsetHeight])); const sums = page.locator('.wb-node__sum'); const count = 4; await expect(sums).toHaveCount(count); const seen = page.locator('.wb-node__sum:visible'); const was = await places();
 const until = async (name: string, times: number, left: number) => { for (let time = 0; time < times; time += 1) { const before = await page.locator('.wb-zoom__n').textContent(); await page.getByRole('button', { name }).click(); await expect(page.locator('.wb-zoom__n')).not.toHaveText(before!); await expect.poll(() => page.locator('.react-flow__viewport').evaluate(async one => { const now = one.style.transform; await new Promise(next => requestAnimationFrame(() => requestAnimationFrame(next))); return now === one.style.transform; })).toBe(true); } await expect(seen).toHaveCount(left); return parseInt((await page.locator('.wb-zoom__n').textContent())!, 10); };
 await expect(seen).toHaveCount(count); expect(await until('Zoom out', 3, 0)).toBeLessThan(60); expect(await places()).toEqual(was);
 // Saved while they are not drawn on the screen: the picture has them, since it is as large as the board.
 const save = async () => { await page.getByRole('button', { name: 'Save as picture' }).click(); const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'The whole whiteboard' }).last().click()]); return (await readFile(await file.path())).toString('base64'); };
 const far = await save(); expect(await until('Zoom in', 3, count)).toBeGreaterThanOrEqual(60); expect(await places()).toEqual(was); const near = await save();
 const light = (png: string) => page.evaluate(async data => { const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()); const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const pen = canvas.getContext('2d')!; pen.drawImage(image, 0, 0); let words = 0; const area = pen.getImageData(0, 0, image.width, image.height).data; for (let one = 0; one < area.length; one += 4) if (area[one] > 200 && area[one + 1] > 200 && area[one + 2] > 200) words += 1; return [image.width, image.height, words]; }, png);
 const [a, b] = [await light(far), await light(near)]; expect(a).toEqual(b); // The levels taken away, the same board's picture is smaller and has fewer words: what it lost are the levels and the summaries.
 for (const id of at.ids.values()) expect((await call(page, `/api/whiteboards/${at.id}`, 'PATCH', { company, acts: [{ op: 'patch', id, set: { data: { level: null } } }], since: 0 })).status).toBe(200); await page.reload(); await ready(page); await expect(sums).toHaveCount(0); const bare = await light(await save()); expect(a[1]).toBeGreaterThan(bare[1] * 1.5); expect(a[2]).toBeGreaterThan(bare[2] * 1.3); await context.close();
});

test('a Viewer reads the level, the summary and what is missing, is given nothing that changes them, and is refused by the server', async ({ page, browser }) => {
 test.setTimeout(90000); await signIn(page, 'omar@example.com', list); const at = await filled(page); const context = await browser.newContext(); const viewer = await context.newPage(); await signIn(viewer, 'viewer@example.com', `${list}/${at.id}`); await ready(viewer);
 await expect(node(viewer, english).locator('.wb-node__level')).toHaveText('Strategy'); await expect(node(viewer, english).locator('.wb-node__sum')).toContainText('A school buys for a whole class at once'); await node(viewer, english).locator('button.wb-node__mark').click(); const side = panel(viewer, english); await expect(side.locator('.wb-side__level')).toHaveText('Strategy');
 await expect(side.locator('.wb-side__missing li')).toHaveText(['What we will do', 'Evidence', 'Alternatives', 'Measure']); await expect(side.locator('.wb-side__missing button, .wb-side__levels')).toHaveCount(0); await expect(viewer.getByRole('button', { name: 'Level', exact: true })).toHaveCount(0);
 expect((await call(viewer, `/api/whiteboards/${at.id}`, 'PATCH', { company, acts: [{ op: 'patch', id: at.ids.get(english), set: { data: { level: 'goal' } } }], since: 0 })).status).toBe(403); expect(await levelIn(at.ids.get(english)!)).toBe('strategy'); await context.close();
});
