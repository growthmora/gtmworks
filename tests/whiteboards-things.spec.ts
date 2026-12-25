import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync } from './fresh-seed';
import { signIn } from './sign-in';
import { expectDarkContrast } from './contrast';
import { motionEnded } from './settled';

// #5052 (ADR 0092): what is placed anywhere on a whiteboard, in the browser with the database and the images' store for real. What
// each act does to a board is tests/whiteboard-loose.test.mjs's; who reads an image, tests/whiteboard-images.test.mjs's.
const list = '/c/rs-learning/work/whiteboards'; const company = '10000000-0000-0000-0000-000000000001';
const arabic = 'دعوة الجيران وطلبة الجامعة لفنجان قهوة مجاني طول الأسبوع الأول من الافتتاح في وسط البلد'; const english = 'Invite the neighbours and the students of the university for a free cup, every morning of the opening week';
test.use({ viewport: { width: 1440, height: 900 } });
test.beforeAll(({}, testInfo) => { freshSeed(testInfo); });

type Item = { id: string, kind: string, parent: string | null, x: number, y: number, data: Record<string, string> & { w?: number } };
const boardOf = (page: Page) => page.url().split('/').at(-1)!;
const call = (page: Page, path: string, method = 'GET', body?: object) => page.evaluate(async ([url, how, sent]) => { const answer = await fetch(url as string, { method: how as string, ...(sent ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) } : {}) }); return { status: answer.status, body: await answer.json().catch(() => null) }; }, [path, method, body] as const);
const items = async (page: Page) => (await call(page, `/api/whiteboards/${boardOf(page)}?company=${company}`)).body.items as Item[];
const titled = async (page: Page, words: string) => (await items(page)).find(one => one.data.title === words);
const read = (page: Page) => page.locator('[role="treeitem"]').evaluateAll(all => all.map(one => `${'·'.repeat(Number(one.ariaLevel) - 1)}${one.ariaLabel}`));
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
const saved = (page: Page) => expect(page.locator('.wb-state')).toHaveText('Saved');
const thing = (page: Page, words: string) => page.locator('.react-flow__node').filter({ hasText: words });
const tool = (page: Page, name: string) => page.getByRole('toolbar', { name: 'Things to place' }).getByRole('button', { name, exact: false }).first();
const middle = async (page: Page, words: string) => { const box = (await thing(page, words).first().boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
async function drag(page: Page, from: { x: number, y: number }, to: { x: number, y: number }) { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 }); await page.mouse.move(to.x, to.y, { steps: 4 }); }
async function make(page: Page) { const made = await call(page, '/api/whiteboards', 'POST', { company }); await page.goto(`${list}/${made.body.id}`); await ready(page); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); return made.body.id as string; }
/** A board filled with every kind, long words in both scripts among them. */
async function filled(page: Page) {
 const id = await make(page); const root = (await items(page))[0].id; const n = (at: number) => `${String(at).padStart(8, '0')}-0000-4000-8000-${id.slice(-12)}`; const put = (at: number, kind: string, more: object) => ({ op: 'put', id: n(at), kind, ...more });
 const acts = [{ op: 'patch', id: root, set: { data: { title: 'Coffee shop' } } }, put(1, 'topic', { parent: root, rank: 1, data: { title: 'Menu', color: 'green' } }), put(2, 'topic', { parent: root, rank: 2, data: { title: arabic, color: 'purple' } }), put(3, 'topic', { parent: n(1), rank: 1, data: { title: english } }),
  put(4, 'frame', { x: -160, y: 260, data: { title: 'Opening week', w: 700, h: 300 } }), put(5, 'note', { x: -130, y: 310, data: { title: `${english}\n${arabic}`, w: 200, h: 200, color: 'yellow' } }), put(6, 'note', { x: 100, y: 310, data: { title: arabic, w: 200, h: 200, color: 'pink' } }),
  put(7, 'shape', { x: 330, y: 330, data: { shape: 'rounded', title: 'Print the flyers', w: 180, h: 90, color: 'blue' } }), put(8, 'shape', { x: 600, y: 260, data: { shape: 'circle', title: 'Done?', w: 140, h: 140 } }), put(9, 'shape', { x: 590, y: 440, data: { shape: 'diamond', title: 'جاهزين؟', w: 180, h: 130, color: 'orange' } }),
  put(10, 'text', { x: 330, y: 460, data: { title: 'Plain words', w: 200 } }), put(11, 'arrow', { data: { from: n(7), to: n(8), title: 'then' } }), put(12, 'arrow', { data: { from: n(3), to: n(6) } })];
 expect((await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 })).status).toBe(200); await page.reload(); await ready(page); return id;
}

test('each kind is put by a click where it should go, and by keyboard; an arrow joins two, and goes and comes back with them', async ({ page }) => {
 test.setTimeout(120000); await signIn(page, 'multi@example.com', list); await make(page);
 // By a click where it should go: its middle is where it was pressed, and it is ready to be written in.
 const writing = () => expect(page.getByRole('textbox', { name: 'Text', exact: true })).toBeFocused(); const spots = [['Sticky note', 'Call the baker', 300, 520], ['Text', 'Loose words', 560, 720], ['Frame', 'Week one', 900, 260]] as const;
 for (const [name, words, x, y] of spots) { await tool(page, name).click(); await expect(page.getByText('Press where it should go')).toBeVisible(); await page.mouse.click(x, y); await writing(); await page.keyboard.type(words); await page.keyboard.press(name === 'Frame' ? 'Enter' : 'Escape'); await expect(thing(page, words)).toBeVisible();
  if (name === 'Sticky note') { const note = await middle(page, words); expect(Math.abs(note.x - x) + Math.abs(note.y - y)).toBeLessThan(6); }
 }
 // The four shapes share one button.
 for (const [at, shape] of ['Rectangle', 'Rounded rectangle', 'Circle', 'Diamond'].entries()) { await tool(page, 'Shapes').click(); await page.getByRole('button', { name: shape, exact: true }).click(); await page.mouse.click(1000, 420 + at * 110); await writing(); await page.keyboard.type(`S${at}`); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }
 await page.keyboard.press('Escape');
 // An arrow between a node of the map and a note, with words of its own; it follows them, goes with one and comes back with both.
 await tool(page, 'Arrow').click(); await page.locator('.react-flow__node-topic').first().click(); { const note = await middle(page, 'Call the baker'); await page.mouse.click(note.x, note.y + 20); } await saved(page);
 const arrow = async () => (await items(page)).filter(one => one.kind === 'arrow'); await expect.poll(async () => (await arrow()).length).toBe(1);
 await expect(page.locator('[role="treeitem"][aria-label^="Arrow from"]')).toHaveAttribute('aria-label', /Arrow from .* to Call the baker/);
 const line = page.locator('.wb-arrow, [data-arrow]').first(); const was = await line.evaluate(one => one.outerHTML);
 { const note = await middle(page, 'Call the baker'); await drag(page, note, { x: note.x + 60, y: note.y - 60 }); await page.mouse.up(); } await expect.poll(() => line.evaluate(one => one.outerHTML)).not.toBe(was);
 await page.keyboard.press('Delete'); await saved(page); await expect.poll(async () => (await arrow()).length).toBe(0); await expect(thing(page, 'Call the baker')).toHaveCount(0);
 await page.keyboard.press('Control+z'); await expect(thing(page, 'Call the baker')).toBeVisible(); await saved(page); await expect.poll(async () => (await arrow()).length).toBe(1);

 // By keyboard, with nothing chosen: in the middle of what is in sight.
 const before = (await read(page)).length;
 for (const [key, words] of [['n', 'Typed note'], ['s', 'Typed shape'], ['t', 'Typed text'], ['f', 'Typed frame']]) { await page.getByRole('tree').focus(); await page.keyboard.press('Escape'); await page.keyboard.press(key); await page.keyboard.type(words); await page.keyboard.press(key === 'f' ? 'Enter' : 'Escape'); await page.keyboard.press('Escape'); }
 expect((await read(page)).length).toBe(before + 4); expect((await read(page)).join('\n')).toMatch(/Sticky note: Typed note[\s\S]*/); await saved(page);
 expect((await items(page)).map(one => one.kind).sort()).toEqual(['arrow', 'frame', 'frame', 'note', 'note', 'shape', 'shape', 'shape', 'shape', 'shape', 'text', 'text', 'topic']);
});

test('a frame moves what lies in it and leaves it when deleted; a note is resized, dropped on a node, and Tidy up moves nothing loose', async ({ page }) => {
 test.setTimeout(120000); await signIn(page, 'multi@example.com', list); await filled(page);
 const inside = ['Print the flyers', 'Plain words', arabic]; const at = async () => Object.fromEntries((await items(page)).filter(one => one.kind !== 'topic' && one.kind !== 'arrow').map(one => [one.id, [one.x, one.y]])); const before = await at(); const start = await items(page);
 const title = (await page.locator('.wb-frame').getByText('Opening week', { exact: true }).boundingBox())!; await drag(page, { x: title.x + 8, y: title.y + 6 }, { x: title.x + 68, y: title.y - 24 }); await page.mouse.up(); await expect.poll(async () => JSON.stringify(await at()) !== JSON.stringify(before)).toBe(true); await saved(page);
 const after = await at(); const frame = start.find(one => one.kind === 'frame')!; const by = [after[frame.id][0] - before[frame.id][0], after[frame.id][1] - before[frame.id][1]]; expect(by[0]).toBeGreaterThan(20);
 for (const one of start.filter(each => ['note', 'shape', 'text'].includes(each.kind))) { const within = !['Done?', 'جاهزين؟'].includes(one.data.title); expect([after[one.id][0] - before[one.id][0], after[one.id][1] - before[one.id][1]].map(Math.round), one.data.title).toEqual(within ? by.map(Math.round) : [0, 0]); }
 expect(inside.length).toBe(3);
 // Read by a screen reader frame by frame, each with its kind.
 const said = await read(page); expect(said).toContain('Frame: Opening week'); expect(said).toContain('·Rounded rectangle: Print the flyers'); expect(said).toContain('Diamond: جاهزين؟');
 // Deleted, the frame leaves what lay in it, and one undo brings it back.
 await page.locator('.wb-frame').getByText('Opening week', { exact: true }).click(); await page.keyboard.press('Delete'); await saved(page); await expect.poll(async () => (await items(page)).length).toBe(start.length - 1); await page.keyboard.press('Control+z'); await saved(page);

 // Resized by a corner, a note's words and a shape's wrap and shrink to fit, and never under a size that is read.
 const card = (words: string, not = 'nothing') => page.locator('.wb-card').filter({ hasText: words }).filter({ hasNotText: not }).first(); const size = (words: string, not?: string) => card(words, not).evaluate(one => { const inner = one.querySelector<HTMLElement>('.wb-card__words')!; return { font: parseFloat(getComputedStyle(inner).fontSize), fits: inner.scrollHeight <= inner.clientHeight + 1 && inner.scrollWidth <= inner.clientWidth + 1 }; });
 const pull = async (words: string, to: { x: number, y: number }, not?: string) => { await card(words, not).click(); const corner = (await page.locator('[data-corner=cornerBottomRight]').boundingBox())!; const from = { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 }; await drag(page, from, { x: from.x + to.x, y: from.y + to.y }); await page.mouse.up(); await saved(page); };
 const large = await size(arabic, 'Invite'); await pull(arabic, { x: -60, y: -60 }, 'Invite'); await expect.poll(async () => (await items(page)).find(one => one.kind === 'note' && one.data.title === arabic)!.data.w).toBeLessThan(150); await expect.poll(async () => (await size(arabic, 'Invite')).font).toBeLessThan(large.font); expect((await size(arabic, 'Invite')).font).toBeGreaterThanOrEqual(12);
 const wide = await size('Print the flyers'); await pull('Print the flyers', { x: -90, y: -40 }); await expect.poll(async () => (await titled(page, 'Print the flyers'))!.data.w).toBeLessThan(100); const small = await size('Print the flyers'); expect(small.font).toBeLessThan(wide.font); expect(small.font).toBeGreaterThanOrEqual(12); expect(small.fits).toBe(true);
 // English and Arabic in one note each read their own way: a line of each begins at its own side.
 const sides = await card('Invite').evaluate(one => { const words = one.querySelector('.wb-card__text')!; const text = document.createTreeWalker(words, NodeFilter.SHOW_TEXT).nextNode() as Text; const box = words.getBoundingClientRect(); const cut = text.data.indexOf('\n'); const at = (from: number, to: number) => { const range = document.createRange(); range.setStart(text, from); range.setEnd(text, to); const lines = [...range.getClientRects()]; return lines[lines.length - 1]; }; const last = { english: at(0, cut), arabic: at(cut + 1, text.data.length) }; return { english: [last.english.left - box.left, box.right - last.english.right], arabic: [last.arabic.left - box.left, box.right - last.arabic.right] }; });
 expect(sides.english[0]).toBeLessThan(sides.english[1]); expect(sides.arabic[1]).toBeLessThan(sides.arabic[0]);

 // Tidy up arranges the map alone.
 const menu = await middle(page, 'Menu'); await drag(page, menu, { x: menu.x + 40, y: menu.y - 60 }); await page.mouse.up(); await saved(page); const loose = await at(); await page.getByRole('button', { name: 'Tidy up' }).click(); await expect(page.getByRole('button', { name: 'Tidy up' })).toHaveAttribute('aria-disabled', 'true'); await saved(page); expect(await at()).toEqual(loose);

 // Dropped on a node of the map, which is marked first, a sticky note becomes its child, words and colour kept.
 const note = await page.locator('.react-flow__node', { has: page.locator('.wb-note-card') }).filter({ hasText: 'Invite' }).boundingBox(); await drag(page, { x: note!.x + 20, y: note!.y + 20 }, await middle(page, 'Menu')); await expect(page.locator('.wb-node[data-target]')).toHaveCount(1); await page.mouse.up(); await saved(page);
 const child = (await items(page)).find(one => one.data.title?.startsWith(english) && one.data.color === 'yellow')!; expect([child.kind, child.parent]).toEqual(['topic', (await titled(page, 'Menu'))!.id]);
});

test('several are chosen by a box, moved, aligned, spaced, copied to another board, duplicated, ordered and deleted as one', async ({ page }) => {
 test.setTimeout(120000); await signIn(page, 'multi@example.com', list); await make(page); const id = boardOf(page);
 const put = (title: string, x: number, y: number) => ({ op: 'put', id: randomUUID(), kind: 'shape', x, y, data: { shape: 'rectangle', title, w: 120, h: 60 } }); await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts: [put('One', -300, 160), put('Two', -120, 190), put('Three', 200, 170)], since: 0 }); await page.reload(); await ready(page); await page.keyboard.press('Escape');
 const where = async () => { const all = await items(page); return ['One', 'Two', 'Three'].map(title => { const one = all.find(each => each.data.title === title)!; return [one.x, one.y]; }); }; const more = (name: string) => page.getByRole('toolbar', { name: 'Node tools' }).getByRole('button', { name, exact: true });
 const [one, three] = [await middle(page, 'One'), await middle(page, 'Three')];
 await tool(page, 'Select several').click(); await drag(page, { x: one.x - 120, y: one.y - 60 }, { x: three.x + 120, y: three.y + 80 }); await page.mouse.up(); await expect(page.locator('[role="treeitem"][aria-selected="true"]')).toHaveCount(3);
 await more('Align').click(); await page.getByRole('button', { name: 'Align top' }).click(); await saved(page); await expect.poll(async () => new Set((await where()).map(([, y]) => y)).size).toBe(1);
 await more('Align').click(); await page.getByRole('button', { name: 'Space evenly across' }).click(); await saved(page); await expect.poll(async () => { const [a, b, c] = (await where()).map(([x]) => x); return Math.abs(b - a - (c - b)); }).toBeLessThan(1);
 const before = await where(); await drag(page, await middle(page, 'Two'), { x: three.x - 80, y: three.y + 160 }); await page.mouse.up(); await saved(page); const after = await where(); const by = after.map(([x, y], at) => [Math.round(x - before[at][0]), Math.round(y - before[at][1])].join()); expect(new Set(by).size).toBe(1); expect(by[0]).not.toBe('0,0');
 // Duplicated, then the copies deleted as one, and one undo brings all back.
 await page.keyboard.press('Control+d'); await saved(page); await expect.poll(async () => (await items(page)).length).toBe(7); await page.keyboard.press('Delete'); await saved(page); await expect.poll(async () => (await items(page)).length).toBe(4); await page.keyboard.press('Control+z'); await saved(page); await expect.poll(async () => (await items(page)).length).toBe(7);
 // Copied to another board of the Company, all of it.
 await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); await page.keyboard.press('Control+a'); await page.keyboard.press('Control+c'); await make(page); await page.getByRole('tree').focus(); await page.keyboard.press('Control+v'); await saved(page); await expect.poll(async () => (await items(page)).map(each => each.data.title ?? '').sort()).toEqual(['', 'One', 'One', 'Three', 'Three', 'Two', 'Two']);
});

test('several lines pasted are offered as a note for each, and an image pasted or dropped is placed and read back', async ({ page }) => {
 test.setTimeout(90000); await signIn(page, 'multi@example.com', list); await make(page);
 const paste = (what: { text?: string, png?: string }) => page.getByRole('tree').evaluate((tree, { text, png }) => { const data = new DataTransfer(); if (text) data.setData('text/plain', text); if (png) data.items.add(new File([Uint8Array.from(atob(png), one => one.charCodeAt(0))], 'shop.png', { type: 'image/png' })); (tree as HTMLElement).focus(); tree.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); }, what);
 await paste({ text: 'Beans\nMilk\nCups' }); await expect(page.getByText('You pasted 3 lines')).toBeVisible(); await page.getByRole('button', { name: 'A note for each' }).click(); await saved(page); await expect.poll(async () => (await items(page)).filter(one => one.kind === 'note').map(one => one.data.title).sort()).toEqual(['Beans', 'Cups', 'Milk']);
 const png = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 120; canvas.height = 80; const pen = canvas.getContext('2d')!; pen.fillStyle = '#ff0000'; pen.fillRect(0, 0, 120, 80); return canvas.toDataURL('image/png').split(',')[1]; });
 await page.keyboard.press('Escape'); await paste({ png }); await expect(page.locator('.wb-image img')).toHaveCount(1); await expect.poll(() => page.locator('.wb-image img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(120); await saved(page);
 // Picked with the tool, it goes where the board is pressed; dropped, where it is dropped.
 const file = { name: 'cup.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }; const spot = { x: 420, y: 300 }; await tool(page, 'Image').click(); await expect(page.getByText('Press where it should go')).toBeVisible(); const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.mouse.click(spot.x, spot.y)]); await chooser.setFiles(file); await expect(page.locator('.wb-image img')).toHaveCount(2); await saved(page);
 const near = async (count: number, at: { x: number, y: number }) => { const boxes = await Promise.all((await page.locator('.react-flow__node-image').all()).map(one => one.boundingBox())); expect(boxes).toHaveLength(count); expect(boxes.some(box => box && Math.abs(box.x + box.width / 2 - at.x) + Math.abs(box.y + box.height / 2 - at.y) < 6), JSON.stringify([boxes, at])).toBe(true); }; await near(2, spot);
 const land = { x: 1000, y: 640 }; await page.locator('.wb').evaluate((home, { data, at }) => { const carried = new DataTransfer(); carried.items.add(new File([Uint8Array.from(atob(data), one => one.charCodeAt(0))], 'plate.png', { type: 'image/png' })); home.querySelector('.react-flow__pane')!.dispatchEvent(new DragEvent('drop', { dataTransfer: carried, bubbles: true, cancelable: true, clientX: at.x, clientY: at.y })); }, { data: png, at: land }); await expect(page.locator('.wb-image img')).toHaveCount(3); await saved(page); await near(3, land);
 const image = (await items(page)).find(one => one.kind === 'image')!; const address = `/api/whiteboards/${boardOf(page)}/images/${image.data.image}?company=${company}`;
 // Read by nobody who may not read the board: the same answer an image that does not exist has.
 expect(await page.evaluate(async url => (await fetch(url)).status, address)).toBe(200); const other = await page.context().browser()!.newContext(); const outside = await other.newPage(); await signIn(outside, 'omar@example.com', list); expect(await outside.evaluate(async url => (await fetch(url)).status, address)).toBe(404); await other.close();
 expect((await laneRowsAsync<{ n: number }>(`select count(*)::int as n from storage.objects where name like '%${image.data.image}%'`))[0].n).toBe(1);
});

test('the whole board, and one frame, are saved as a PNG that shows what the board shows, at twice the size', async ({ browser }) => {
 test.setTimeout(120000); const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); const page = await context.newPage(); await signIn(page, 'multi@example.com', list); await filled(page);
 const save = async (name: string) => { await page.getByRole('button', { name: 'Save as picture' }).click(); const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name }).last().click()]); expect(file.suggestedFilename()).toMatch(/\.png$/); return (await readFile(await file.path())).toString('base64'); };
 // The colours in the picture, by the place on the board each thing has.
 const look = (png: string, spots: { x: number, y: number }[]) => page.evaluate(async ([data, at]) => { const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()); const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const pen = canvas.getContext('2d')!; pen.drawImage(image, 0, 0); let words = 0; const area = pen.getImageData(0, 0, image.width, image.height).data; for (let one = 0; one < area.length; one += 4) if (area[one] > 235 && area[one + 1] > 235 && area[one + 2] > 235) words += 1; return { w: image.width, h: image.height, words, colors: (at as { x: number, y: number }[]).map(spot => [...pen.getImageData(spot.x, spot.y, 1, 1).data].slice(0, 3)) }; }, [png, spots] as const);
 const frame = await save('Opening week'); const picture = await look(frame, [{ x: 60, y: 110 }]); expect(picture.w).toBeGreaterThanOrEqual(1400); expect(picture.w).toBeLessThan(1700); expect(picture.h).toBeGreaterThanOrEqual(600);
 const whole = await look(await save('The whole whiteboard'), []); expect(whole.w).toBeGreaterThan(picture.w); expect(whole.h).toBeGreaterThan(picture.h); expect(whole.words, 'words are drawn in it').toBeGreaterThan(2000);
 // The yellow note's own colour is in the frame's picture, as on the board.
 const yellow = await page.locator('.wb-note-card').first().evaluate(one => getComputedStyle(one).backgroundColor); const found = await page.evaluate(async ([data, color]) => { const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()); const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const pen = canvas.getContext('2d')!; pen.drawImage(image, 0, 0); const want = color.match(/\d+/g)!.slice(0, 3).map(Number); const all = pen.getImageData(0, 0, image.width, image.height).data; let n = 0; for (let one = 0; one < all.length; one += 4) if (want.every((part, at) => Math.abs(all[one + at] - part) < 3)) n += 1; return n; }, [frame, yellow] as const);
 expect(found).toBeGreaterThan(400 * 400 / 2);
 // Its words, Arabic among them, are where and as they are on the page: the ink of the pink note, here and there.
 const pink = page.locator('.wb-note-card').filter({ hasNotText: 'Invite' }); const kept = (await items(page)).find(one => one.kind === 'note' && one.data.title === arabic)!; const framed = (await items(page)).find(one => one.kind === 'frame')!; expect(await page.locator('.react-flow__viewport').evaluate(one => new DOMMatrix(getComputedStyle(one).transform).a)).toBe(1);
 const ink = (png: string, at: { x: number, y: number }) => page.evaluate(async ([data, { x, y }]) => { const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()); const canvas = document.createElement('canvas'); canvas.width = canvas.height = 380; const pen = canvas.getContext('2d')!; pen.drawImage(image, -x - 10, -y - 10); const all = pen.getImageData(0, 0, 380, 380).data; let n = 0; const box = [380, 380, 0, 0]; for (let one = 0; one < all.length; one += 4) if (all[one] < 110) { const at = one / 4; const [left, top] = [at % 380, Math.floor(at / 380)]; n += 1; box[0] = Math.min(box[0], left); box[1] = Math.min(box[1], top); box[2] = Math.max(box[2], left); box[3] = Math.max(box[3], top); } return { n, box }; }, [png, at] as const);
 const drawn = await ink(frame, { x: (kept.x - framed.x + 8) * 2, y: (kept.y - framed.y + 44) * 2 }); const shown = await ink((await pink.screenshot()).toString('base64'), { x: 0, y: 0 });
 expect(shown.n).toBeGreaterThan(2000); expect(Math.abs(drawn.n / shown.n - 1), JSON.stringify([drawn, shown])).toBeLessThan(0.08); for (const [side, at] of shown.box.entries()) expect(Math.abs(drawn.box[side] - at), JSON.stringify([drawn, shown])).toBeLessThanOrEqual(3);
 await context.close();
});

test('a board too large for one picture says so, and offers its frames', async ({ page }) => {
 await signIn(page, 'multi@example.com', list); const id = await filled(page); expect((await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts: [{ op: 'put', id: randomUUID(), kind: 'note', x: 30000, y: 0, data: { title: 'Far away', w: 180, h: 180 } }], since: 0 })).status).toBe(200); await page.reload(); await ready(page);
 await page.getByRole('button', { name: 'Save as picture' }).click(); await page.getByRole('button', { name: 'The whole whiteboard' }).click(); await expect(page.getByRole('alert').filter({ hasText: 'too large for one picture. Save its frames one by one' })).toBeVisible();
 const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'Opening week' }).last().click()]); expect(file.suggestedFilename()).toBe('Opening week.png');
});

test('every kind one person puts, takes back and does again is seen by another who has the board open, without a reload', async ({ page, browser }) => {
 test.setTimeout(120000); await signIn(page, 'multi@example.com', list); const id = await make(page); expect((await call(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' })).status).toBe(200);
 const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const other = await context.newPage(); await signIn(other, 'omar@example.com', `${list}/${id}`); await ready(other); const kinds = ['note', 'shape', 'text', 'frame', 'image', 'arrow']; const seen = () => Promise.all(kinds.map(kind => other.locator(`.react-flow__node-${kind}`).count()));
 for (const [name, words, x, y] of [['Sticky note', 'A note', 320, 300], ['Shapes', 'A shape', 1000, 300], ['Text', 'Some text', 320, 700], ['Frame', 'A frame', 1000, 640]] as const) { await tool(page, name).click(); if (name === 'Shapes') await page.getByRole('button', { name: 'Circle', exact: true }).click(); await page.mouse.click(x, y); await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toBeFocused(); await page.keyboard.type(words); await page.keyboard.press(name === 'Frame' ? 'Enter' : 'Escape'); await page.keyboard.press('Escape'); }
 const png = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = 60; canvas.height = 40; return canvas.toDataURL('image/png').split(',')[1]; }); await tool(page, 'Image').click(); const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.mouse.click(620, 640)]); await chooser.setFiles({ name: 'shop.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }); await expect(page.locator('.wb-image img')).toHaveCount(1);
 await thing(page, 'A note').click(); { const shape = await middle(page, 'A shape'); await page.keyboard.down('Shift'); await expect(page.locator('.wb-marquee')).toBeVisible(); await page.mouse.click(shape.x, shape.y); await page.keyboard.up('Shift'); } await expect(page.locator('[role="treeitem"][aria-selected="true"]')).toHaveCount(2); await tool(page, 'Arrow').click(); await expect.poll(seen).toEqual([1, 1, 1, 1, 1, 1]);
 // Taken back one after another, and done again, there too.
 const press = async (name: string) => { const button = page.getByRole('button', { name, exact: true }); await expect(async () => { if (await button.getAttribute('aria-disabled') !== 'true') await button.click(); await expect(button).toHaveAttribute('aria-disabled', 'true', { timeout: 100 }); }).toPass({ timeout: 20000 }); await saved(page); };
 await press('Undo'); await expect.poll(seen).toEqual([0, 0, 0, 0, 0, 0]); await press('Redo'); await expect.poll(seen).toEqual([1, 1, 1, 1, 1, 1]); await expect(thing(other, 'A shape')).toBeVisible(); expect((await items(other)).filter(one => one.kind !== 'topic').map(one => one.data.title ?? '').sort()).toEqual(['', 'A frame', 'A note', 'A shape', 'Some text', 'shop']);
 await context.close();
});

for (const [width, height] of [[1440, 900], [900, 900], [390, 844]] as const) test(`a filled board is read, moved, edited, added to and deleted from at ${width}`, async ({ browser }, testInfo) => {
 test.setTimeout(120000); const phone = width === 390; const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, reducedMotion: 'reduce', ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const page = await context.newPage(); await signIn(page, 'multi@example.com', list); await filled(page);
 await page.getByRole('button', { name: 'Fit to screen' }).click(); await page.screenshot({ path: testInfo.outputPath(`whiteboard-filled-${width}.png`) }); await testInfo.attach(`whiteboard-filled-${width}`, { path: testInfo.outputPath(`whiteboard-filled-${width}.png`), contentType: 'image/png' });
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
 // As it opens, which on a phone is at a size that is read.
 if (phone) { await page.reload(); await ready(page); }
 const press = (spot: { x: number, y: number }) => phone ? page.touchscreen.tap(spot.x, spot.y) : page.mouse.click(spot.x, spot.y);
 // Every word keeps 4.5:1 on its colour, with a node chosen, whose tools are then written out.
 await press(await middle(page, 'Menu')); await expect(page.getByRole('button', { name: 'Add child' })).not.toHaveAttribute('aria-disabled'); await expectDarkContrast(page);
 if (phone) { await page.getByRole('button', { name: 'Zoom out' }).click(); await motionEnded(page.locator('.wb'), 'the board', { subtree: true }); } const at = await middle(page, 'Print the flyers'); await press(at); await expect(page.locator('[role="treeitem"][aria-selected="true"]')).toHaveAttribute('aria-label', /Print the flyers/);
 for (const button of await page.locator('.wb-bar--node button:visible').all()) { const box = (await button.boundingBox())!; if (phone) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.5); expect(box.x + box.width).toBeLessThanOrEqual(width); }
 await page.getByRole('toolbar', { name: 'Node tools' }).getByRole('button', { name: 'Edit text' }).click(); await page.keyboard.press('Control+a'); await page.keyboard.type('Flyers printed'); await page.keyboard.press('Escape'); await saved(page); expect((await titled(page, 'Flyers printed'))?.kind).toBe('shape');
 if (phone) { const from = await middle(page, 'Flyers printed'); const was = (await titled(page, 'Flyers printed'))!; const client = await context.newCDPSession(page); const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', spot?: { x: number, y: number }) => client.send('Input.dispatchTouchEvent', { type, touchPoints: spot ? [spot] : [] }); await touch('touchStart', from); for (let step = 1; step <= 6; step += 1) await touch('touchMove', { x: from.x - step * 6, y: from.y - step * 6 }); await touch('touchEnd'); await expect.poll(async () => (await titled(page, 'Flyers printed'))!.x).toBeLessThan(was.x - 10); await saved(page); }
 const count = (await items(page)).length; await page.getByRole('toolbar', { name: 'Node tools' }).getByRole('button', { name: 'Delete' }).click(); await saved(page); await expect.poll(async () => (await items(page)).length).toBe(count - 2);
 await tool(page, 'Sticky note').click(); await press({ x: width / 2, y: height / 2 }); await expect(page.getByRole('textbox', { name: 'Text', exact: true })).toBeFocused(); await page.keyboard.type('Added here'); await page.keyboard.press('Escape'); await saved(page); expect((await titled(page, 'Added here'))?.kind).toBe('note'); await context.close();
});

test('a Viewer reads what is placed on a shared board and changes nothing', async ({ page, browser }) => {
 await signIn(page, 'multi@example.com', list); const id = await filled(page); await call(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' });
 const context = await browser.newContext(); const viewer = await context.newPage(); await signIn(viewer, 'viewer@example.com', `${list}/${id}`); await ready(viewer); await expect(thing(viewer, 'Print the flyers')).toBeVisible();
 await expect(viewer.getByRole('toolbar', { name: 'Things to place' })).toHaveCount(0); const was = JSON.stringify(await items(viewer)); await drag(viewer, await middle(viewer, 'Print the flyers'), { x: 200, y: 200 }); await viewer.mouse.up(); await viewer.keyboard.press('Delete');
 // What a person does shows before it is saved: here nothing went, and nothing is left to save.
 await expect(thing(viewer, 'Print the flyers')).toBeVisible(); expect(JSON.stringify(await items(viewer))).toBe(was);
 expect((await call(viewer, `/api/whiteboards/${id}`, 'PATCH', { company, acts: [{ op: 'put', id: randomUUID(), kind: 'note', x: 0, y: 0, data: { title: 'x' } }], since: 0 })).status).toBe(403); await context.close();
});
