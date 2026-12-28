import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { test, expect, type Page } from './fresh-seed';
import { at, besideKey, besideSeed, carry, chatRow, chats, drawn, guest, half, host, lead, lettersIn, mark, planBoard, sessionOf, shows, sides, tab, tabbed, titles, whiteboard, wide, workList, type Fake, type Scope } from './beside-pages';

// #5172 (ADR 0094): a chat or a board opens beside the page that is open, over the real app: every kind beside every other by each way there
// is, the half that is marked over a page that keeps the pointer, and where a press goes while two are open.
const t = cataloguesOf('addons/plan-board/messages').en;
let fake: Fake;
test.describe.configure({ mode: 'default' });
test.beforeAll(async ({}, testInfo) => { fake = await besideSeed(testInfo); });
test.afterAll(async () => { await fake?.close(); });

type Kind = { page: string, name: string, drawn: (scope: Scope) => Promise<void>, row: (page: Page) => Promise<ReturnType<Page['locator']>> };
const inWork = (key: string) => async (page: Page) => { await workList(page); const row = page.locator(`.work-list a[data-beside="${key}"]`); await expect(row).toBeVisible(); return row; };
let made: Kind[] | null = null;
async function kinds(page: Page): Promise<Kind[]> {
 if (made) return made;
 const board = await planBoard(page, 'Spring plan', ['Write the post']), map = await whiteboard(page, 'Launch map');
 return made = [
  { page: `conversations/${chats[0]}`, name: titles[0], drawn: scope => drawn.chat(scope), row: async one => chatRow(one, 0) },
  { page: `team/${lead}`, name: 'Lead · Team', drawn: drawn.team, row: async one => one.locator(`.agent-tile[href$="/team/${lead}"]`) },
  { page: 'work/kanban?board=default', name: 'Default', drawn: scope => drawn.kanban(scope), row: inWork('work/kanban') },
  { page: `plan/b/${board.id}`, name: 'Spring plan', drawn: scope => drawn.plan(scope, board.id), row: inWork(`plan/b/${board.id}`) },
  { page: `work/whiteboards/${map}`, name: 'Launch map', drawn: drawn.map, row: inWork(`work/whiteboards/${map}`) },
 ];
}
// Each page has its tab first, so there is a tab and, for a board, a row beside Work.
async function every(page: Page) { const all = await kinds(page); for (const one of all) { await tabbed(page, one.page); await one.drawn(page); } return all; }

// Twenty pairs: every kind opens beside each of the other four, and by each of the four ways.
for (const ways of [['row', 'tab'], ['menu', 'key']] as const) test(`each kind of board and of chat opens beside each other kind, by its ${ways.join(' and its ')}`, async ({ page }) => {
 test.setTimeout(240000); await wide(page, `conversations/${chats[0]}`); const all = await every(page);
 for (const [k, opened] of all.entries()) for (const way of ways) {
  const open = all[(k + 1 + ['row', 'tab', 'menu', 'key'].indexOf(way)) % 5]; await page.goto(`${at}/${open.page}`); await open.drawn(page); await expect(page.locator('html')).toHaveAttribute('data-wired', 'true'); await shows(page, []);
  await test.step(`${opened.name} beside ${open.name} by ${way}`, async () => {
   // The list of Chats is beside a chat alone, so a chat's row is pressed and carried from there, and its tab stands for it elsewhere.
   const listed = opened.page.startsWith('conversations/') || opened.page.startsWith('team/') ? await page.locator('#sb-recent').isVisible() : true; const row = way !== 'tab' && listed ? await opened.row(page) : tab(page, opened.page).locator('a');
   if (way === 'row' || way === 'tab') { await carry(page, row, await half(page, 'left')); await expect(mark(page)).toHaveAttribute('data-at', 'left'); await expect(mark(page)).toHaveText('Open on the left'); await page.mouse.up(); await expect(mark(page)).toHaveCount(0); await shows(page, [`*${opened.name}`, open.name]); }
   else {
    if (way === 'key') await besideKey(page, row);
    else if (row === undefined || await row.evaluate(one => !!one.closest('.work-list'))) { await row.hover(); await row.locator('xpath=..').locator('.work-list__beside').click(); }
    else { await row.click({ button: 'right' }); await page.getByRole('menuitem', { name: /^Open beside/ }).click(); }
    await shows(page, [open.name, `*${opened.name}`]);
   }
   await opened.drawn(guest(page)); await open.drawn(page); await expect(page).toHaveURL(`${at}/${open.page}`); await expect(page.getByRole('status').filter({ hasText: new RegExp(`(${opened.name}|Kanban board) opened on the (left|right)`) })).toHaveCount(1);
   // Closed, it leaves its tab.
   await page.getByRole('button', { name: `Close the side of ${opened.name}` }).click(); await shows(page, []); await expect(page.locator('iframe[name="gw-side"]')).toHaveCount(0); await expect(tab(page, opened.page)).toBeVisible();
  });
 }
});

test('the marked half follows the pointer over the Plan board, a page an Agent made and a whiteboard, and Escape or a drop on the strip changes nothing', async ({ page }) => {
 test.setTimeout(120000); await wide(page, `conversations/${chats[0]}`); const [, , kanban, plan, map] = await every(page);
 fake.settings.sessions.get(sessionOf(2))!.messages.push({ role: 'assistant', content: 'Here it is.\n```html title="page.html"\n<!doctype html><title>Made page</title><style>main{height:560px;background:var(--card)}</style><main><h2>Made page</h2></main>\n```', timestamp: Math.floor(Date.now() / 1000) });
 const made = { name: titles[2], page: `conversations/${chats[2]}`, drawn: async (scope: Scope) => { const page = scope.locator('iframe.apage').last(); await expect(page.contentFrame().locator('iframe').contentFrame().getByRole('heading', { name: 'Made page' })).toBeVisible({ timeout: 25000 }); } };
 for (const under of [plan, map, made]) {
  await page.goto(`${at}/${under.page}`); await under.drawn(page); const link = tab(page, kanban.page).locator('a');
  await carry(page, link, await half(page, 'right')); await expect(mark(page)).toHaveAttribute('data-at', 'right'); await expect(mark(page)).toHaveText('Open on the right');
  const left = await half(page, 'left'); await page.mouse.move(left.x, left.y, { steps: 4 }); await expect(mark(page)).toHaveAttribute('data-at', 'left'); await page.mouse.move(left.x + 20, left.y + 300, { steps: 4 }); await expect(mark(page)).toHaveAttribute('data-at', 'left');
  // On the strip nothing is marked, and nothing opens; nor after Escape.
  const strip = (await page.locator('.chat-tabs').boundingBox())!; await page.mouse.move(strip.x + strip.width - 120, strip.y + 12, { steps: 4 }); await expect(mark(page)).toHaveCount(0); await page.mouse.up(); await expect(page.locator('.side-drop')).toHaveCount(0); expect(await sides(page)).toEqual([]);
  await carry(page, link, await half(page, 'right')); await expect(mark(page)).toHaveCount(1); await page.keyboard.press('Escape'); await page.mouse.up(); await expect(page.locator('.side-drop')).toHaveCount(0); expect(await sides(page)).toEqual([]); await expect(page).toHaveURL(`${at}/${under.page}`);
  await carry(page, link, await half(page, 'right')); await expect(mark(page)).toHaveCount(1); await page.mouse.up(); await shows(page, [under.name, '*Default']); await drawn.kanban(guest(page));
 }
});

test('two pages at the most: a third takes the place of the side it is dropped on, whose page keeps its tab, and one already open changes sides', async ({ page }) => {
 test.setTimeout(120000); await wide(page, `conversations/${chats[0]}`); const [chat, team, kanban, plan, map] = await every(page); await page.goto(`${at}/${chat.page}`); await chat.drawn(page);
 await besideKey(page, tab(page, map.page).locator('a')); await shows(page, [chat.name, `*${map.name}`]); await map.drawn(guest(page));
 // On the right, the frame's side.
 await carry(page, tab(page, kanban.page), await half(page, 'right')); await expect(mark(page)).toHaveText(`Open here instead of ${map.name}`); await page.mouse.up(); await shows(page, [chat.name, '*Default']); await drawn.kanban(guest(page)); await expect(tab(page, map.page)).toBeVisible();
 // On the left, the window's own.
 await carry(page, tab(page, plan.page), await half(page, 'left')); await expect(mark(page)).toHaveText(`Open here instead of ${chat.name}`); await page.mouse.up(); await shows(page, [`*${plan.name}`, 'Default']); await plan.drawn(page); await expect(page).toHaveURL(`${at}/${plan.page}`); await expect(tab(page, chat.page)).toBeVisible(); await drawn.kanban(guest(page));
 // One of the two on the other's side: they change places. On its own, nothing.
 await carry(page, tab(page, kanban.page), await half(page, 'left')); await expect(mark(page)).toHaveText('Swap the two sides'); await page.mouse.up(); await shows(page, ['*Default', plan.name]);
 await carry(page, tab(page, kanban.page), await half(page, 'left')); await expect(mark(page)).toHaveText('Leave it here'); await page.mouse.up(); await shows(page, ['*Default', plan.name]);
 await expect(page.locator('.chat-tabs [data-tab]')).toHaveCount(5); await expect(tab(page, team.page)).toBeVisible();
});

test('a board pressed while a message is being written takes the board\'s place and the chat stays with its words; a chat takes the chat\'s; a page on screen is gone to', async ({ page }) => {
 test.setTimeout(120000); await wide(page, `conversations/${chats[0]}`); const [chat, , kanban, plan, map] = await every(page); await page.goto(`${at}/${chat.page}`); await chat.drawn(page); await besideKey(page, tab(page, plan.page).locator('a')); await plan.drawn(guest(page));
 const box = lettersIn(host(page)); await box.click(); await box.fill('Half a message'); await shows(page, [`*${chat.name}`, plan.name]);
 // A press on the board's empty background gives the board the keyboard: Ctrl+C then copies the card under the pointer (#5455).
 const beside = guest(page).frameLocator('iframe[name="gw-plan"]'), canvas = beside.locator('#canvas'), room = (await canvas.boundingBox())!;
 await page.mouse.click(room.x + room.width / 2, room.y + room.height - 40); await beside.locator('[data-card]').first().hover(); await page.keyboard.press('ControlOrMeta+c'); await expect(beside.locator('#status')).toHaveText(t.cardCopied); await expect(box).toHaveValue('Half a message');
 // From the strip, from the list beside Work, and from the search box.
 await tab(page, map.page).locator('a').click(); await shows(page, [chat.name, `*${map.name}`]); await map.drawn(guest(page)); await expect(box).toHaveValue('Half a message');
 await box.click(); await (await kanban.row(page)).click(); await shows(page, [chat.name, '*Default']); await drawn.kanban(guest(page)); await expect(box).toHaveValue('Half a message');
 await box.click(); await page.keyboard.press('ControlOrMeta+k'); await page.getByRole('combobox', { name: 'Search' }).fill('Spring plan'); await page.getByRole('option', { name: /Spring plan/ }).first().click(); await shows(page, [chat.name, `*${plan.name}`]); await plan.drawn(guest(page)); await expect(box).toHaveValue('Half a message');
 // The search box's Work opens the board looked at last, in the board's place. The Kanban's row, its board on screen, is only moved.
 await box.click(); await page.keyboard.press('ControlOrMeta+k'); await page.getByRole('combobox', { name: 'Search' }).fill('Work'); await page.locator('[role="option"]').filter({ hasText: /^Work/ }).first().click(); await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0); await expect.poll(async () => (await sides(page))[0]).toBe(chat.name); await expect(box).toHaveValue('Half a message');
 await tab(page, kanban.page).locator('a').click(); await shows(page, [chat.name, '*Default']); await drawn.kanban(guest(page)); for (const [side, order] of [['left', ['*Default', chat.name]], ['right', [chat.name, '*Default']]] as const) { await carry(page, await kanban.row(page), await half(page, side)); await expect(mark(page)).toHaveText('Swap the two sides'); await page.mouse.up(); await shows(page, [...order]); }
 await tab(page, plan.page).locator('a').click(); await plan.drawn(guest(page));
 // A chat, with the board in use, takes the chat's side; its words wait for it.
 await chatRow(page, 1).click(); await shows(page, [`*${titles[1]}`, plan.name]); await drawn.chat(page, 1); await expect(page).toHaveURL(`${at}/conversations/${chats[1]}`); await plan.drawn(guest(page)); await tab(page, chat.page).locator('a').click(); await shows(page, [`*${chat.name}`, plan.name]); await expect(box).toHaveValue('Half a message');
 // One of the two pressed again is gone to, and drawn no second time.
 const frames = page.frames().length; await tab(page, plan.page).locator('a').click(); await shows(page, [chat.name, `*${plan.name}`]); await tab(page, chat.page).locator('a').click(); await shows(page, [`*${chat.name}`, plan.name]); expect(page.frames()).toHaveLength(frames);
 // Two boards: the next opens in the side used last.
 await page.goto(`${at}/${map.page}`); await map.drawn(page); await besideKey(page, tab(page, plan.page).locator('a')); await plan.drawn(guest(page)); await tab(page, kanban.page).locator('a').click(); await shows(page, [map.name, '*Default']); await drawn.kanban(guest(page));
 await page.locator('.wb-node').first().click(); await shows(page, [`*${map.name}`, 'Default']); await tab(page, chat.page).locator('a').click(); await shows(page, [`*${chat.name}`, 'Default']); await chat.drawn(page);
 // A link inside the page beside is pressed there: the same rule.
 await guest(page).getByRole('navigation', { name: 'Work' }).getByRole('link', { name: 'Whiteboards' }).click(); await guest(page).locator(`main a[href$="/${map.page}"]`).first().click(); await shows(page, [chat.name, `*${map.name}`]); await map.drawn(guest(page)); await expect(page).toHaveURL(`${at}/${chat.page}`);
});

test('dragging inside a page is as it was: a Task, a Plan card, a whiteboard\'s node, a tab along the strip and a chat onto the message box', async ({ page }) => {
 test.setTimeout(150000); await wide(page, `conversations/${chats[0]}`, 1920); const [chat, , kanban, plan, map] = await every(page); const moved = async (from: ReturnType<Page['locator']>, to: ReturnType<Page['locator']>) => { const a = (await from.boundingBox())!, b = (await to.boundingBox())!; await page.mouse.move(a.x + 30, a.y + 12); await page.mouse.down(); await page.mouse.move(a.x + 40, a.y + 20, { steps: 3 }); await page.mouse.move(b.x + b.width / 2, b.y + Math.min(90, b.height * 0.7), { steps: 10 }); await expect(page.locator('.side-drop')).toHaveCount(0); await page.mouse.up(); };
 // The Kanban board in the window and the Plan board in the frame, then a whiteboard.
 await page.goto(`${at}/${kanban.page}`); await kanban.drawn(page); await besideKey(page, tab(page, plan.page).locator('a')); await plan.drawn(guest(page)); await page.getByRole('separator', { name: 'Edge between the two pages' }).press('End'); const column = page.locator('.side--host .col[data-column="todo"]'); const task = host(page).getByRole('article', { name: 'The default board task' });
 await task.scrollIntoViewIfNeeded(); await moved(task, column); await expect(column).toContainText('The default board task');
 const inner = guest(page).frameLocator('iframe[name="gw-plan"]'); const lists = inner.locator('[data-list]'); await moved(inner.locator('[data-card]').filter({ hasText: 'Write the post' }).first(), lists.nth(1)); await expect(lists.nth(1)).toContainText('Write the post');
 await tab(page, map.page).locator('a').click(); await map.drawn(guest(page)); const node = guest(page).locator('.wb-node').filter({ hasText: 'One' }); const was = (await node.boundingBox())!; await page.mouse.move(was.x + 8, was.y + 8); await page.mouse.down(); await page.mouse.move(was.x + 60, was.y + 120, { steps: 8 }); await expect(page.locator('.side-drop')).toHaveCount(0); await page.mouse.up(); await expect.poll(async () => Math.round((await node.boundingBox())!.y - was.y)).not.toBe(0);
 // A tab along the strip moves and opens nothing.
 const order = () => page.locator('.chat-tabs [data-tab]').evaluateAll(all => all.map(one => (one as HTMLElement).dataset.tab)); const pair = await sides(page); await tab(page, map.page).dragTo(tab(page, chat.page), { targetPosition: { x: 8, y: 14 } }); await expect.poll(order).toEqual([map.page, ...(await order()).filter(one => one !== map.page)]); expect(await sides(page)).toEqual(pair);
 // A chat over a message box is linked there, in either side, as it is with one page open.
 await page.goto(`${at}/${chat.page}`); await chat.drawn(page); for (const beside of [false, true]) {
  if (beside) { await besideKey(page, tab(page, map.page).locator('a')); await map.drawn(guest(page)); }
  const field = (await page.locator('.side--host .composer').boundingBox())!; await carry(page, chatRow(page, beside ? 2 : 1), { x: field.x + 80, y: field.y + 20 }); await expect(page.locator('.drop[data-drop=chat]')).toContainText('Drop to link this conversation'); await expect(mark(page)).toHaveCount(0); await page.mouse.up(); await expect(page.locator('.composer .att')).toHaveCount(beside ? 2 : 1);
 }
 await expect(page).toHaveURL(`${at}/${chat.page}`);
 // A file from outside goes to the message box as before, with no half marked.
 const transfer = await page.evaluateHandle(() => { const data = new DataTransfer(); data.items.add(new File(['Cans sold: 41'], 'sales.txt', { type: 'text/plain' })); return data; }); const composer = page.locator('.side--host .composer');
 for (const type of ['dragenter', 'dragover', 'drop']) await composer.dispatchEvent(type, { dataTransfer: transfer }); await expect(page.locator('.side-drop')).toHaveCount(0); await expect(page.locator('.composer .att')).toHaveCount(3);
 // A press on a row that is not a drag opens it.
 await chatRow(page, 1).click(); await shows(page, [`*${titles[1]}`, map.name]);
});
