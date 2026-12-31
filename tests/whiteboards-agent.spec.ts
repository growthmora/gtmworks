import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { fakeHermes } from './fake-hermes.mjs';
import { askedBy, whiteboardTool } from './fake-whiteboards.mjs';
import { laneHermes } from './lane-hermes';
import { webOriginOf } from './lane.mjs';
import { signIn } from './sign-in';

// #5051 (ADR 0092): an Agent draws and changes a whiteboard while the person watches, by gtmworks's own route and under the right
// of whoever wrote the message. The fake Engine runs the tools (fake-whiteboards.mjs); the plugin's own code is
// plugin-whiteboards.test.mjs's, and the run on the pinned Engine docs/engine-probes/whiteboards.md's.
const company = '10000000-0000-0000-0000-000000000001'; const [omar, manager] = ['20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002'];
const profile = `co-${company.replaceAll('-', '')}`; const lead = randomUUID(); const outline = '- Menu\n  - Coffee\n    - Beans\n    - Milk\n  - Bakery\n- Marketing\n  - Opening campaign for the students and the people downtown\n- Team\n  - Barista';
let fake: Awaited<ReturnType<typeof fakeHermes>>;
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({}, testInfo) => {
 freshSeed(testInfo); fake = await laneHermes(); fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id in ('${omar}','${manager}'); update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Mona',true,'${profile}'); end $$;`);
});
const live = () => [...fake.settings.chat.live.values()] as { live: string, stored: string, running: boolean }[];
test.afterEach(() => { for (const chat of live()) fake.settings.chat.release(chat.live); fake.settings.liveSteps = () => []; });
test.afterAll(async () => { await fake?.close(); });

const send = async (page: Page, text: string) => { const box = page.getByLabel('Message', { exact: true }); await box.fill(text); await box.press('Enter'); };
// A reply's card is there while it is written and once more as the reply is kept, so a press waits for the kept one.
const card = (page: Page) => page.locator('[data-reply] [data-card=whiteboard]').last(); const node = (page: Page, title: string) => page.locator('.wb-node').filter({ has: page.locator('.wb-node__title').getByText(title, { exact: true }) });
const ready = (page: Page) => expect(page.locator('.wb-flow[data-ready]')).toBeVisible({ timeout: 30000 });
const ids = async (page: Page, board: string) => page.evaluate(async url => Object.fromEntries((await (await fetch(url)).json()).items.map((one: { id: string, data: { title?: string } }) => [one.data.title ?? '', one.id])) as Record<string, string>, `/api/whiteboards/${board}?company=${company}`);
async function chat(page: Page, email = 'omar@example.com', person = omar) {
 const conversation = randomUUID(); const session = `gtmworks-${randomUUID()}`; await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${person}','${lead}','Mona','${session}')`);
 fake.settings.sessions.set(session, { profile, messages: [] }); await signIn(page, email, `/c/pq-learning/conversations/${conversation}`); return session;
}
/** Asks for a board as a person does; what the tool is given comes with the words, for the fake Engine has no model. */
const draw = async (page: Page, title: string) => { await send(page, `Draw me a strategy for a coffee shop\nCALL whiteboard_make ${JSON.stringify({ title, outline })}\nREPLY Here is your whiteboard.`); await expect(card(page)).toContainText(title, { timeout: 30000 }); return (await card(page).getByRole('link').getAttribute('href'))!.split('/').at(-1)!; };

test('the board opens beside the chat; what the Agent adds arrives while the person writes to it and moves a node, and one press takes the turn back', async ({ page }, testInfo) => {
 test.setTimeout(150000); await page.setViewportSize({ width: 1440, height: 900 }); const session = await chat(page); const board = await draw(page, 'Coffee shop');
 await expect(card(page)).toContainText('only you'); expect(await laneRowsAsync(`select made_by,shared from public.whiteboards where id='${board}'`)).toEqual([{ made_by: omar, shared: false }]);
 const at = page.url(); await card(page).getByRole('link', { name: 'Open' }).click(); await ready(page); expect(page.url()).toBe(at); const pane = page.getByRole('complementary', { name: 'Whiteboard' }); await expect(pane).toBeVisible();
 // Three levels, and no node over another.
 const boxes = await page.locator('.wb-node').evaluateAll(all => all.map(one => { const { x, y, width, height } = one.getBoundingClientRect(); return { x, y, r: x + width, b: y + height }; })); expect(boxes.length).toBe(10);
 for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(a.r <= b.x || b.r <= a.x || a.b <= b.y || b.b <= a.y).toBe(true);

 // The Agent works on: the person writes in a node of their own meanwhile, which it is refused, and the rest is done.
 const named = await ids(page, board); await node(page, 'Bakery').dblclick(); await expect(page.getByRole('textbox', { name: 'Text of the node' })).toBeFocused(); await page.keyboard.press('End'); await page.keyboard.type(' and cakes');
 const box = page.getByLabel('Message', { exact: true }); const acts = [{ do: 'add', to: 'root', title: 'Money', ref: 'money', color: 'pink' }, { do: 'add', to: 'money', title: 'Rent' }, { do: 'edit', id: named.Bakery, title: 'No bakery' }, { do: 'edit', id: named.Milk, title: 'Oat milk' }];
 // Sent from outside the field, so the node stays open: the words go as another page of the person's would send them.
 const turn = `${session}:other`; const other = await whiteboardTool('whiteboard_change', { board, acts }, { address: webOriginOf(), key: fake.settings.key, profile, turn, by: askedBy({ sessions: [session], author: `gtmworks:${omar}:${randomUUID()}`, began: Date.now() / 1000 }) });
 expect(other.refused).toMatchObject([{ ask: 3, reason: 'beingWritten' }]);
 await expect(node(page, 'Rent')).toBeVisible({ timeout: 5000 }); await expect(pane.locator('.wb-agent')).toContainText('Mona'); await expect(pane.locator('.wb-agent')).toContainText('is changing this whiteboard'); await expect(page.getByRole('textbox', { name: 'Text of the node' })).toHaveValue('Bakery and cakes');
 await page.keyboard.press('Enter'); await expect(node(page, 'Bakery and cakes')).toBeVisible();

 // A Turn that is still open: the message box is the person's, and so are the nodes.
 await send(page, `And the opening\nCALL whiteboard_change ${JSON.stringify({ board, acts: [{ do: 'add', to: named.Marketing, title: 'Opening day' }, { do: 'add', to: named.Marketing, title: 'Flyers' }, { do: 'add', kind: 'note', title: 'Ask the bank' }, { do: 'edit', id: named.Marketing, part: 'Why', text: 'Nobody knows us yet' }] })}\nHOLD\nREPLY Added.`);
 await expect(node(page, 'Opening day')).toBeVisible({ timeout: 20000 }); expect(live().some(one => one.stored === session && one.running)).toBe(true);
 const noted = () => laneRowsAsync(`select data->>'note' as note from public.whiteboard_items where board_id='${board}' and id='${named.Marketing}'`); expect(await noted()).toEqual([{ note: '## Why\nNobody knows us yet' }]);
 await box.fill('Make it shorter, please'); const team = (await node(page, 'Team').boundingBox())!; await page.mouse.move(team.x + 10, team.y + 10); await page.mouse.down(); await page.mouse.move(team.x + 40, team.y + 90, { steps: 6 }); await page.mouse.up(); await expect.poll(async () => (await node(page, 'Team').boundingBox())!.y).toBeGreaterThan(team.y + 30); await expect(box).toHaveValue('Make it shorter, please'); await box.fill('');
 // The right-click menu (#5148) is whole beside the chat too, over the board's bars.
 { const spot = (await pane.locator('.wb-bar--zoom').boundingBox())!; await page.mouse.click(spot.x + spot.width, spot.y - 12, { button: 'right' }); const menu = page.getByRole('menu'); await expect(menu).toBeVisible(); const at = (await menu.boundingBox())!; expect(at.x + at.width).toBeLessThanOrEqual(1440); expect(at.y + at.height).toBeLessThanOrEqual(900);
  expect(await menu.getByRole('menuitem').evaluateAll(all => all.every(one => { const { x, y, width, height } = one.getBoundingClientRect(); return one.contains(document.elementFromPoint(x + width / 2, y + height / 2)); }))).toBe(true); await page.keyboard.press('Escape'); await expect(menu).toHaveCount(0); }
 await page.screenshot({ path: testInfo.outputPath('board-beside-chat-1440.png') }); await testInfo.attach('board-beside-chat-1440', { path: testInfo.outputPath('board-beside-chat-1440.png'), contentType: 'image/png' });
 fake.settings.chat.release(live().find(one => one.stored === session)!.live); await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Added.', { timeout: 20000 });

 // Who added it, in the node's details; and one press takes back that turn alone, but for what a person changed since.
 await node(page, 'Opening day').click(); await pane.getByRole('button', { name: 'Open', exact: true }).click(); const details = page.getByRole('complementary', { name: 'Opening day' }); await expect(details.getByText(/^Added by .Mona.$/)).toBeVisible();
 // Beside the chat there is no room for both (#5207): it lies over the board and closes back to it, the pane and the chat as they were.
 const whole = (await pane.locator('.wb-beside').boundingBox())!; await expect.poll(() => details.boundingBox()).toEqual(whole); await expect(box).toBeVisible(); await page.screenshot({ path: testInfo.outputPath('node-beside-chat-1440.png') }); await testInfo.attach('node-beside-chat-1440', { path: testInfo.outputPath('node-beside-chat-1440.png'), contentType: 'image/png' });
 await page.keyboard.press('Escape'); await expect(details).toHaveCount(0); await expect(pane.getByRole('tree')).toBeFocused(); await expect(node(page, 'Opening day')).toBeVisible();
 await node(page, 'Flyers').dblclick(); await page.keyboard.press('Control+a'); await page.keyboard.type('Flyers in Arabic'); await page.keyboard.press('Enter'); await expect(pane.locator('.wb-state')).toHaveText('Saved');
 const undo = pane.getByRole('button', { name: /^Undo what .?Mona.? did$/ }); await expect(undo).toBeVisible({ timeout: 15000 }); await undo.click();
 await expect(node(page, 'Opening day')).toHaveCount(0); await expect(pane.getByText('Ask the bank')).toHaveCount(0); await expect(node(page, 'Flyers in Arabic')).toBeVisible(); await expect(page.getByText('Undone, but for 1 thing changed since')).toBeVisible(); await expect.poll(async () => (await noted())[0].note ?? '').toBe(''); await expect(node(page, 'Rent')).toBeVisible(); await expect(undo).toHaveCount(0);
 await pane.getByRole('button', { name: 'Close' }).click(); await expect(pane).toHaveCount(0); await expect(page.locator('[data-card=whiteboard]').first().getByRole('link')).toBeFocused();
});

test('the edge beside a board gives it more room: the board keeps its zoom and its middle, the message its words, and the width kept is the one it opens at', async ({ page }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await chat(page); await draw(page, 'Coffee shop'); await card(page).getByRole('link', { name: 'Open' }).click(); await ready(page);
 const box = page.getByLabel('Message', { exact: true }); await box.fill('Make it shorter, please'); await box.evaluate(node => { (window as unknown as { box: unknown }).box = node; });
 const edge = page.getByRole('separator', { name: 'Width beside the chat' });
 // The zoom, and where the middle of the board's box lies on the board.
 const sight = () => page.evaluate(() => { const home = document.querySelector<HTMLElement>('.wb')!; const at = new DOMMatrix(getComputedStyle(home.querySelector('.react-flow__viewport')!).transform); return { zoom: at.a, middle: Math.round((home.clientWidth / 2 - at.e) / at.a), top: Math.round(at.f), wide: home.clientWidth }; });
 const before = await sight(); const x = (await edge.boundingBox())!.x + 4; await page.mouse.move(x, 450); await page.mouse.down();
 for (const by of [120, -60, 180, -90]) { await page.mouse.move(x + by, 450, { steps: 5 }); await expect.poll(async () => { const { middle, zoom, top } = await sight(); return Math.abs(middle - before.middle) <= 1 && zoom === before.zoom && top === before.top; }).toBe(true); }
 await page.mouse.up(); const kept = Number(await edge.getAttribute('aria-valuenow')); expect((await sight()).wide).toBeGreaterThan(before.wide);
 // The last drag asked for more than there is: the chat keeps its 360 px.
 expect(await page.evaluate(() => document.querySelector('.convo')!.clientWidth - document.getElementById('made')!.offsetWidth)).toBe(360);
 await expect(box).toHaveValue('Make it shorter, please'); expect(await box.evaluate(node => (window as unknown as { box: unknown }).box === node)).toBe(true);
 await page.reload(); await expect(card(page)).toBeVisible({ timeout: 30000 });
 await page.evaluate(() => { const seen: number[] = []; Object.assign(window, { widths: seen }); const look = () => { const wide = document.getElementById('made')?.offsetWidth; if (wide && !seen.includes(wide)) seen.push(wide); requestAnimationFrame(look); }; look(); });
 await card(page).getByRole('link', { name: 'Open' }).click(); await ready(page); expect(await page.evaluate(() => (window as unknown as { widths: number[] }).widths)).toEqual([kept]); await edge.dblclick(); await expect.poll(async () => (await sight()).wide).toBe(before.wide);
});

for (const [width, height] of [[900, 900], [390, 844]] as const) test(`at ${width} the card opens the board's own page, where nodes arrive without a reload and the turn is taken back`, async ({ browser }, testInfo) => {
 test.setTimeout(120000); const phone = width === 390; const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, ...(phone ? { hasTouch: true, isMobile: true } : {}) }); const page = await context.newPage(); const session = await chat(page); const title = 'Opening plan of the coffee shop downtown with all the preparations it needs before the first week'; const board = await draw(page, title);
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); await page.screenshot({ path: testInfo.outputPath(`card-${width}.png`) }); await testInfo.attach(`card-${width}`, { path: testInfo.outputPath(`card-${width}.png`), contentType: 'image/png' });
 await card(page).getByRole('link', { name: 'Open' }).click(); await expect(page).toHaveURL(new RegExp(`/work/whiteboards/${board}$`)); await ready(page); await page.evaluate(() => { (window as unknown as { same: boolean }).same = true; });
 const run = { address: webOriginOf(), key: fake.settings.key, profile, turn: `${session}:next`, by: askedBy({ sessions: [session], author: `gtmworks:${omar}:${randomUUID()}`, began: Date.now() / 1000 }) }; await whiteboardTool('whiteboard_change', { board, acts: [{ do: 'add', to: 'root', title: 'Money' }] }, run);
 await expect(page.locator('[role=treeitem][aria-label="Money"]')).toHaveCount(1, { timeout: 5000 }); expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true); await expect(page.locator('.wb-agent')).toContainText('is changing this whiteboard');
 const undo = page.getByRole('button', { name: /^Undo what .?Mona.? did$/ }); await expect(undo).toBeVisible({ timeout: 15000 }); const box = (await undo.boundingBox())!; expect(box.x + box.width).toBeLessThanOrEqual(width); if (phone) expect(box.height).toBeGreaterThanOrEqual(43.5);
 await page.screenshot({ path: testInfo.outputPath(`agent-board-${width}.png`) }); await testInfo.attach(`agent-board-${width}`, { path: testInfo.outputPath(`agent-board-${width}.png`), contentType: 'image/png' }); await undo.click(); await expect(page.locator('[role=treeitem][aria-label="Money"]')).toHaveCount(0); await context.close();
});

test('in a Team chat the board is its writer\'s: they open it from the card, and another Member is told no more than that they cannot', async ({ page, browser }) => {
 test.setTimeout(120000); await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', `/c/pq-learning/team/${lead}`);
 const began = Date.now() / 1000; let board = '';
 fake.settings.liveSteps = () => [{ tool: 'whiteboard_make', args: { title: 'Private plan of Omar', outline }, result: async (run: { author?: string, id: string }) => { const answer = await whiteboardTool('whiteboard_make', { title: 'Private plan of Omar', outline }, { address: webOriginOf(), key: fake.settings.key, profile, turn: run.id, by: askedBy({ sessions: ['bot'], author: run.author, began }) }); board = answer.whiteboard; return JSON.stringify(answer); } }];
 await send(page, 'Draw me a strategy for a coffee shop'); await expect(card(page)).toContainText('Private plan of Omar', { timeout: 30000 }); expect(await laneRowsAsync(`select made_by,shared from public.whiteboards where id='${board}'`)).toEqual([{ made_by: omar, shared: false }]);
 await card(page).getByRole('link', { name: 'Open' }).click(); await ready(page); await expect(node(page, 'Beans')).toBeVisible(); fake.settings.liveSteps = () => [];
 const context = await browser.newContext(); const other = await context.newPage(); await signIn(other, 'manager@example.com', `/c/pq-learning/team/${lead}`); await expect(card(other)).toContainText('You cannot open this whiteboard, or it was deleted'); await expect(card(other)).not.toContainText('Private plan'); await expect(card(other).getByRole('link')).toHaveCount(0);
 // Their own message opens it to the Agent no more than to them, whatever it says.
 const claimed = await whiteboardTool('whiteboard_read', { board }, { address: webOriginOf(), key: fake.settings.key, profile, turn: 'next', by: askedBy({ sessions: ['bot'], author: `gtmworks:${manager}:${randomUUID()}`, began: Date.now() / 1000 }) }); expect(claimed).toMatchObject({ success: false, error: 'whiteboardNotFound' }); await context.close();
});

test('asked by a Viewer the Agent reads a shared board and changes none', async ({ page }) => {
 const viewer = '20000000-0000-0000-0000-000000000004'; const by = (person: string) => ({ address: webOriginOf(), key: fake.settings.key, profile, turn: randomUUID(), by: askedBy({ sessions: ['bot'], author: `gtmworks:${person}:${randomUUID()}`, began: Date.now() / 1000 + 60 }) });
 const made = await whiteboardTool('whiteboard_make', { title: 'Shared plan', outline }, by(omar)); await laneRunAsync(`update public.whiteboards set shared=true where id='${made.whiteboard}'`);
 expect((await whiteboardTool('whiteboard_read', { board: made.whiteboard }, by(viewer))).outline).toContain('- Beans'); expect((await whiteboardTool('whiteboard_change', { board: made.whiteboard, acts: [{ do: 'rename', title: 'x' }] }, by(viewer))).success).toBe(false); expect((await whiteboardTool('whiteboard_make', { title: 'x', outline: '- y' }, by(viewer))).success).toBe(false); await page.close();
});

test('an Agent leaves alone a node whose note is being written, also after the tab was out of sight, and its archiving is taken back with the rest of its turn', async ({ page }) => {
 await page.setViewportSize({ width: 1440, height: 900 }); await signIn(page, 'omar@example.com', '/c/pq-learning/work/whiteboards'); const turn = randomUUID();
 const uses = (args: object, name = 'whiteboard_change') => whiteboardTool(name, args, { address: webOriginOf(), key: fake.settings.key, profile, turn, by: askedBy({ sessions: ['bot'], author: `gtmworks:${omar}:${randomUUID()}`, began: Date.now() / 1000 + 60 }) });
 const { whiteboard: board } = await uses({ title: 'Opening', outline }, 'whiteboard_make'); await page.goto(`/c/pq-learning/work/whiteboards/${board}`); await ready(page); const named = await ids(page, board); const change = (title: string, note?: string) => uses({ board, key: randomUUID(), acts: [{ do: 'edit', id: named.Beans, title, note }] });
 // Open and only read (#5207), the node is the Agent's to change, and the change is there as it comes.
 await node(page, 'Beans').click(); await page.getByRole('button', { name: 'Open', exact: true }).click(); const details = page.getByRole('complementary', { name: 'Beans' }); await expect(details).toBeFocused(); expect((await change('Beans', '# Why\n- [ ] Ask the roaster')).refused).toBeUndefined(); await expect(details.getByRole('checkbox', { name: 'Ask the roaster' })).toBeVisible({ timeout: 5000 });
 await details.getByRole('button', { name: 'Edit details' }).click(); await details.getByRole('textbox', { name: 'Details' }).fill('From the roaster'); await expect.poll(async () => (await change('Beans')).refused?.[0]?.reason).toBe('beingWritten');
 // Out of sight the page holds no connection; back in sight it says again which node is being written in.
 const sight = (state: string) => page.evaluate(now => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now }); document.dispatchEvent(new Event('visibilitychange')); }, state); await sight('hidden'); await expect.poll(async () => (await change('Beans')).refused?.length ?? 0).toBe(0); await sight('visible'); await expect.poll(async () => (await change('Beans')).refused?.[0]?.reason).toBe('beingWritten');
 await details.getByRole('button', { name: 'Done' }).click(); await expect(details).toContainText('From the roaster'); await expect(page.locator('.wb-state')).toHaveText('Saved'); await expect.poll(async () => (await change('Beans')).refused?.length ?? 0).toBe(0);

 expect((await uses({ board, acts: [{ do: 'rename', title: 'Old plan' }, { do: 'archive' }] })).success).toBe(true); await expect(page.locator('.wb-state')).toHaveText('Archived'); await expect(page.locator('.wb-name')).toContainText('Old plan');
 await page.getByRole('button', { name: /^Undo what .?Mona.? did$/ }).click({ timeout: 15000 }); await expect(page.locator('.wb-state')).toHaveText('Saved'); await expect(page.locator('.wb-name')).not.toContainText('Old plan'); expect(await laneRowsAsync(`select archived_since from public.whiteboards where id='${board}'`)).toEqual([{ archived_since: null }]);
});
