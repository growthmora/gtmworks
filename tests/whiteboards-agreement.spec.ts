import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { motionEnded } from './settled';
import { signIn } from './sign-in';

// #5241 (ADR 0095): who agreed to a node of a whiteboard, in the browser with the database: agreeing, changing after, the earlier
// words, keeping and stopping with a reason at three widths; a change and an agreement at once; what a page may say of itself; and a
// Viewer. What a state is worked out from is whiteboard-agreement.test.mjs's, the rights supabase/tests/whiteboard_marks.sql's, and
// each press and word of the panel components/whiteboard-agreement.test.tsx's.
const list = '/c/rs-learning/work/whiteboards'; const company = '10000000-0000-0000-0000-000000000001'; const [omar, manager] = ['20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002'];
test.beforeAll(({}, testInfo) => { freshSeed(testInfo); });

type Item = { id: string, data: { title?: string }, marks?: { id: number, how: string, by: string, at: string, title?: string }[] };
const call = (page: Page, path: string, method = 'GET', body?: object) => page.evaluate(async ([url, how, sent]) => { const answer = await fetch(url as string, { method: how as string, ...(sent ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) } : {}) }); return { status: answer.status, body: await answer.json().catch(() => null) }; }, [path, method, body] as const);
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
const node = (page: Page, title: string) => page.locator('.wb-node').filter({ has: page.locator('.wb-node__title').getByText(title, { exact: true }) }); const panel = (page: Page, title: string) => page.getByRole('complementary', { name: title });
const english = 'Private schools before the public ones'; const arabic = 'مفيش خصومات قبل نهاية الموسم'; const goal = 'Forty schools on the yearly plan';
const nodes: [string, string, string | null, string][] = [
 [goal, 'goal', null, 'Forty schools pay for the whole year.\n\n## Why\nThey stay for **three years**, and the visit is one.\n\n- [ ] Ask Nour for the list'], [english, 'strategy', goal, 'They decide in a week.'],
 [arabic, 'decision', goal, 'الخصم بيخلّي **الكل** يستنى الموسم الجاي.\n\n## ليه\nالسنة اللي فاتت ٦٠٪ استنوا.'], ['قايمة بخمسين مدرسة', 'work', english, ''], ['A thought', '', goal, ''],
];
/** A shared board of them, opened. */
async function filled(page: Page) {
 const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; const root = (await call(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id; const ids = new Map(nodes.map(([title]) => [title, randomUUID() as string]));
 const acts = [{ op: 'patch', id: root, set: { data: { title: 'Year' } } }, ...nodes.map(([title, level, over, note], at) => ({ op: 'put', id: ids.get(title), kind: 'topic', parent: over ? ids.get(over) : root, rank: at + 1, data: { title, ...(level && { level }), ...(note && { note }) } }))];
 expect((await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 })).status).toBe(200); await call(page, `/api/whiteboards/${id}`, 'POST', { company, do: 'share' }); await page.goto(`${list}/${id}`); await ready(page); return { id: id as string, ids, root: root as string };
}
const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };

for (const [width, height] of [[1440, 900], [900, 900], [390, 844]] as const) test(`at ${width} a node is agreed to, changed after, its earlier words read, kept on its day and stopped with a reason`, async ({ browser }, testInfo) => {
 test.setTimeout(150000); const phone = width === 390; const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const page = await context.newPage(); await signIn(page, 'omar@example.com', list); const at = await filled(page);
 const shot = async (name: string) => { const path = testInfo.outputPath(`${name}-${width}.png`); await page.screenshot({ path }); await testInfo.attach(`${name}-${width}`, { path, contentType: 'image/png' }); };
 const open = async (title: string) => { await page.getByRole('button', { name: 'Fit to screen' }).click(); const name = node(page, title).locator('.wb-node__title'); await (phone ? name.tap() : name.click()); await page.getByRole('button', { name: 'Open', exact: true }).click(); const side = panel(page, title); await expect(side).toBeVisible(); await motionEnded(side, 'the panel'); return side.getByRole('region', { name: 'Agreement' }); };
 const close = async () => { await page.keyboard.press('Escape'); await expect(page.locator('.wb-side')).toHaveCount(0); }; const state = (title: string) => node(page, title).locator('.wb-node__state');
 const fits = async (box: ReturnType<Page['getByRole']>) => { for (const one of await box.locator('button:visible, input:visible, select:visible').all()) { const own = (await one.boundingBox())!; expect(own.x).toBeGreaterThanOrEqual(0); expect(own.x + own.width).toBeLessThanOrEqual(width); if (phone) expect(own.height, await one.innerText()).toBeGreaterThanOrEqual(43.5); } };
 await expect(page.locator('.wb-node__state')).toHaveText(['Proposed', 'Proposed', 'Proposed']);
 const look = page.getByRole('button', { name: /^Needs a look: / }); await expect(look).toHaveCount(0);

 // Agreed in English, and the words changed after: proposed, with what was agreed a press away.
 let box = await open(goal); await fits(box); await box.getByRole('button', { name: 'Agree', exact: true }).click(); await expect(box.locator('.wb-agree__now')).toContainText(/^Agreed Agreed by .+, /); await expect(box.locator('.wb-agree__now')).toBeFocused(); await expect(box.locator('.wb-agree__owned')).toContainText('Look again on'); await expect(page.getByRole('status').getByRole('button', { name: 'Undo' })).toBeVisible(); await shot('agreed');
 const side = panel(page, goal); await side.getByRole('checkbox', { name: 'Ask Nour for the list' }).click(); await expect(page.locator('.wb-state')).toHaveText('Saved'); await expect(box.locator('.wb-agree__now b')).toHaveText('Agreed');
 await side.getByRole('button', { name: 'Edit details' }).click(); await side.getByRole('textbox', { name: 'Details' }).fill('Fifty schools pay for the whole year.'); await side.getByRole('button', { name: 'Done' }).click(); await expect(box.locator('.wb-agree__now')).toContainText('Changed since it was agreed.'); await box.getByRole('button', { name: 'Read what was agreed' }).click();
 await expect(box.locator('.wb-agree__words b').getByText('three years', { exact: true })).toBeVisible(); await fits(box); await shot('changed'); await close(); await expect(state(goal)).toHaveText('Proposed');

 // Agreed in Arabic, and its day come: the button over the map goes to it, and it is kept.
 box = await open(arabic); await box.getByRole('button', { name: 'Agree', exact: true }).click(); await expect(box.locator('.wb-agree__now b')).toHaveText('Agreed'); await box.getByRole('button', { name: 'Change person or day' }).click(); await expect(box.getByRole('combobox', { name: 'Looked after by' })).toHaveAttribute('aria-busy', 'false'); await box.getByRole('combobox', { name: 'Looked after by' }).selectOption(manager); await box.getByLabel('Look again on').fill(today()); await fits(box); await shot('person');
 await box.getByRole('button', { name: 'Done' }).click(); await expect(box.locator('.wb-agree__now b')).toHaveText('Needs a look'); await expect(box.getByRole('button', { name: 'Change person or day' })).toBeFocused(); await close(); await expect(state(arabic)).toHaveText('Needs a look'); await expect(look).toHaveAccessibleName('Needs a look: 1'); await page.getByRole('button', { name: 'Fit to screen' }).click(); await shot('map');
 await look.click(); box = panel(page, arabic).getByRole('region', { name: 'Agreement' }); await motionEnded(panel(page, arabic), 'the panel'); await fits(box); await shot('look'); await box.getByRole('button', { name: 'Keep it' }).click(); await expect(box.locator('.wb-agree__now')).toContainText(/^Agreed Kept by /); await expect(look).toHaveCount(0);
 await box.getByRole('button', { name: 'Earlier (2)' }).click(); await expect(box.locator('.wb-agree__all li')).toHaveCount(2); await expect(box.locator('.wb-agree__all strong, .wb-agree__all b').getByText('الكل').first()).toBeVisible(); expect(await box.locator('.wb-agree__all .wb-agree__words p').first().evaluate(one => getComputedStyle(one).direction)).toBe('rtl'); await shot('earlier'); await close();

 // Not this, with why; its work goes on.
 box = await open(english); await box.getByRole('button', { name: 'Not this' }).click(); await expect(box.getByLabel('Why? You can leave this empty.')).toBeFocused(); await page.keyboard.type('الحكومية بتدفع أسرع السنة دي'); await fits(box); await box.getByRole('button', { name: 'Stop it' }).click(); await expect(box.locator('.wb-agree__now')).toContainText(/^Stopped .*الحكومية بتدفع أسرع السنة دي$/); await expect(box.getByText('1 piece of work under it is still open.')).toBeVisible(); await shot('stopped'); await close();
 await expect(state(english)).toHaveText('Stopped'); await expect(page.getByRole('treeitem', { name: `Strategy: ${english}. Stopped` })).toHaveCount(1); await page.getByRole('button', { name: 'Fit to screen' }).click(); await shot('map-stopped'); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 // The state and the level on one line, inside the card, and no card over another.
 expect(await page.locator('.wb-node[data-state]').evaluateAll(all => all.every(one => { const [box, word] = [one, one.querySelector('.wb-node__state')!].map(each => each.getBoundingClientRect()); return word.left >= box.left && word.right <= box.right && (word as DOMRect).height <= 30; }))).toBe(true);
 await page.reload(); await ready(page); await expect(page.locator('.wb-node__state')).toHaveText(['Proposed', 'Stopped', 'Agreed']);
 // A copy starts with everything proposed.
 const copy = (await call(page, `/api/whiteboards/${at.id}`, 'POST', { company, do: 'copy', name: 'Copy' })).body; const items = (await call(page, `/api/whiteboards/${copy.id}?company=${company}`)).body.items as Item[]; expect([items.length, items.some(one => one.marks)]).toEqual([6, false]);
 await context.close();
});

test('who agreed and when are the server\'s, a page that agrees while another changes the words agrees to none it did not see, and a Viewer is refused', async ({ page, browser }) => {
 test.setTimeout(120000); await signIn(page, 'omar@example.com', list); const at = await filled(page); const id = at.ids.get(goal)!; const marks = `/api/whiteboards/${at.id}/marks`; const read = async () => ((await call(page, `/api/whiteboards/${at.id}?company=${company}`)).body.items as Item[]).find(one => one.id === id)!;
 const words = nodes[0]; const saw = (title: string, mark: number | null) => ({ title, note: words[3], level: 'goal', mark });
 // Another person's name and another time are not taken from the page.
 const named = await call(page, marks, 'POST', { company, node: id, do: 'agree', saw: saw(goal, null), person: manager, person_id: manager, by: manager, owner: manager, at: '2001-01-01T00:00:00Z' }); expect(named.status).toBe(200);
 const [first] = (await read()).marks!; expect([first.by, Date.now() - Date.parse(first.at) < 60000]).toEqual([omar, true]); expect(await laneRowsAsync(`select person_id,owner_id from public.whiteboard_marks where item_id='${id}'`)).toEqual([{ person_id: omar, owner_id: omar }]);

 // Both at once, from two people's pages: each mark that is kept is of the words its person saw.
 const other = await (await browser.newContext()).newPage(); await signIn(other, 'manager@example.com', `${list}/${at.id}`); await ready(other); let title = goal; const came: number[] = [];
 for (let time = 0; time < 12; time += 1) {
  const before = await read(); const mark = before.marks![0].id; const next = `Forty schools ${time}`;
  const [agreed, changed] = await Promise.all([call(other, marks, 'POST', { company, node: id, do: 'agree', saw: saw(title, mark) }), call(page, `/api/whiteboards/${at.id}`, 'PATCH', { company, acts: [{ op: 'patch', id, set: { data: { title: next } } }], since: 0 })]);
  expect(changed.status).toBe(200); expect([200, 409]).toContain(agreed.status); came.push(agreed.status); const after = await read(); expect(after.data.title).toBe(next);
  if (agreed.status === 200) { expect(after.marks!.length).toBe(before.marks!.length + 1); expect(after.marks![0].title, 'the words that were seen').toBe(title); } else { expect(agreed.body.error).toBe('whiteboardNodeChanged'); expect(after.marks!.length, 'nothing is kept').toBe(before.marks!.length); }
  title = next;
 }
 // And held to it: the change has the board and is not done yet when the agreement comes, which waits for it and is refused.
 const last = (await read()).marks!; const changing = laneRunAsync(`do $$ begin perform 1 from public.whiteboards where id='${at.id}' for update; update public.whiteboard_items set data=jsonb_set(data,'{title}','"Sixty schools"') where id='${id}'; perform pg_sleep(3); end $$`); await expect.poll(async () => (await laneRowsAsync<{ n: number }>("select count(*)::int as n from pg_stat_activity where query like 'do $$ begin perform 1 from public.whiteboards%' and wait_event='PgSleep'"))[0].n).toBe(1);
 const waited = await call(other, marks, 'POST', { company, node: id, do: 'agree', saw: saw(title, last[0].id) }); await changing; title = 'Sixty schools'; expect([waited.status, waited.body.error]).toEqual([409, 'whiteboardNodeChanged']); expect((await read()).marks).toHaveLength(last.length); expect((await read()).data.title).toBe(title);
 test.info().annotations.push({ type: 'at once', description: came.join(' ') });
 const viewer = await (await browser.newContext()).newPage(); await signIn(viewer, 'viewer@example.com', `${list}/${at.id}`); await ready(viewer); expect((await call(viewer, marks, 'POST', { company, node: id, do: 'agree', saw: saw(title, (await read()).marks![0].id) })).status).toBe(403); expect((await call(viewer, `${marks}?company=${company}`)).status).toBe(403);
 await node(viewer, title).locator('button.wb-node__mark').click(); const box = viewer.getByRole('region', { name: 'Agreement' }); await expect(box.locator('.wb-agree__now b')).toHaveText('Proposed'); await expect(box.locator('.wb-agree__owned')).toContainText('Looked after by'); await expect(box.getByRole('button', { name: /^(Agree|Not this|Stop it|Keep it|Change person or day)$/ })).toHaveCount(0); await expect(box.getByRole('button', { name: /^Earlier/ })).toBeVisible();
 // A private board's are its maker's alone.
 await call(page, `/api/whiteboards/${at.id}`, 'POST', { company, do: 'unshare' }); if ((await laneRowsAsync<{ shared: boolean }>(`select shared from public.whiteboards where id='${at.id}'`))[0].shared) await laneRunAsync(`update public.whiteboards set shared=false where id='${at.id}'`); expect((await call(other, `/api/whiteboards/${at.id}?company=${company}`)).status).toBe(404); expect((await call(other, marks, 'POST', { company, node: id, do: 'agree', saw: saw(title, null) })).status).toBe(404);
});

test('the marks of 300 nodes come with the board in its one request', async ({ page }) => {
 test.setTimeout(120000); await signIn(page, 'omar@example.com', list); const { id } = (await call(page, '/api/whiteboards', 'POST', { company })).body; const root = (await call(page, `/api/whiteboards/${id}?company=${company}`)).body.items[0].id as string; const levels = ['goal', 'strategy', 'decision'];
 const acts = Array.from({ length: 300 }, (_, at) => ({ op: 'put', id: randomUUID() as string, kind: 'topic', parent: root, rank: at + 1, data: { title: `Decision ${at} on the schools of the north`, level: levels[at % 3], note: `We begin with number ${at}, for it pays by the year.\n\n## Why\n${'They stay for three years and ask for one visit. '.repeat(6)}` } }));
 expect((await call(page, `/api/whiteboards/${id}`, 'PATCH', { company, acts, since: 0 })).status).toBe(200); const size = () => page.evaluate(async url => { const words = await (await fetch(url)).arrayBuffer(); const zipped = await new Response(new Blob([words]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(); return [words.byteLength, zipped.byteLength]; }, `/api/whiteboards/${id}?company=${company}`); const before = await size();
 await laneRunAsync(`insert into public.whiteboard_marks(company_id,board_id,item_id,how,person_id,title,note,level,owner_id,look_on) select company_id,board_id,id,'agreed','${omar}',data->>'title',data->>'note',data->>'level','${omar}',current_date+90 from public.whiteboard_items where board_id='${id}' and data->>'level' is not null`); const after = await size();
 const asked: string[] = []; page.on('request', one => { if (one.url().includes(`/api/whiteboards/${id}`)) asked.push(one.url()); }); await page.goto(`${list}/${id}`); await ready(page); await expect(page.locator('.wb-node__state').first()).toHaveText('Agreed'); expect(asked.filter(url => url.includes('/marks'))).toEqual([]);
 test.info().annotations.push({ type: 'size', description: `${before.join(' / ')} bytes before, ${after.join(' / ')} after (whole / gzipped)` }); console.log(`300 nodes: ${before.join(' / ')} bytes before, ${after.join(' / ')} after (whole / gzipped)`); expect(after[1]).toBeLessThan(before[1] * 2.5);
});
