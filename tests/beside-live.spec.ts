import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from './fresh-seed';
import { askedBy, whiteboardTool } from './fake-whiteboards.mjs';
import { webOriginOf } from './lane.mjs';
import { ask, at, besideKey, besideSeed, chatRow, chats, company, drawn, edge, guest, guestSide, host, lead, lettersIn, omar, plan, planBoard, profile, sessionOf, shows, sides, tab, tabbed, titles, whiteboard, wide, type Fake, type Scope } from './beside-pages';

// #5172 (ADR 0094): two pages beside each other are both live, over the real app: an answer that is written while the other is worked in,
// each key in the side in use alone, no word lost and no Agent stopped as they open, change places and close, and what comes back.
test.use({ permissions: ['microphone', 'clipboard-read', 'clipboard-write'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
let fake: Fake;
test.describe.configure({ mode: 'default' });
test.beforeAll(async ({}, testInfo) => { fake = await besideSeed(testInfo); });
test.afterEach(() => { fake.settings.livePace = 10; for (const chat of fake.settings.chat.live.values()) fake.settings.chat.release(chat.live); });
test.afterAll(async () => { await fake?.close(); });

const node = (scope: Scope, title: string) => scope.locator(`.wb-node:has(.wb-node__title:text-is("${title}"))`);
const nodes = async (page: Page, map: string) => (await ask(page, 'GET', `/api/whiteboards/${map}?company=${company}`)).items.map((one: { data: { title?: string } }) => one.data.title).filter(Boolean).sort() as string[];
const agentAdds = async (map: string, title: string) => { const session = sessionOf(0); const answer = await whiteboardTool('whiteboard_change', { board: map, acts: [{ do: 'add', to: 'root', title }] }, { address: webOriginOf(), key: fake.settings.key, profile, turn: `${session}:other`, by: askedBy({ sessions: [session], author: `gtmworks:${omar}:${randomUUID()}`, began: Date.now() / 1000 }) }); expect(answer.success, JSON.stringify(answer)).toBe(true); };

test('an answer is written word by word in one side while the board in the other is worked in, and what the Agent changes there shows without a reload', async ({ page }) => {
 test.setTimeout(120000); await wide(page, `team/${lead}`); await drawn.team(page); const map = await whiteboard(page, 'Live map'); await tabbed(page, `work/whiteboards/${map}`); await drawn.map(page); await page.goto(`${at}/team/${lead}`); await drawn.team(page);
 await besideKey(page, tab(page, `work/whiteboards/${map}`).locator('a')); await drawn.map(guest(page)); await shows(page, ['Lead · Team', '*Live map']);
 const words = Array.from({ length: 60 }, (_, n) => `word${n}`); const were = fake.settings.reply; fake.settings.reply = () => words.join(' '); fake.settings.livePace = 150;
 await lettersIn(host(page)).fill('Tell me all of it'); await lettersIn(host(page)).press('Enter'); const answer = host(page).locator('.msg[data-author=agent] .bubble').last(); await expect(answer).toContainText('word2', { timeout: 20000 });
 const read = async () => ((await answer.textContent()) ?? '').match(/word\d+/g)?.length ?? 0; const before = await read();
 // The person writes on the board meanwhile, and the Agent adds to it.
 await node(guest(page), 'One').dblclick(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('One, written while it answers'); await page.keyboard.press('Enter'); await expect(node(guest(page), 'One, written while it answers')).toBeVisible();
 await agentAdds(map, 'From the Agent'); await expect(node(guest(page), 'From the Agent')).toBeVisible({ timeout: 10000 }); const during = await read(); expect(during, 'more words came meanwhile').toBeGreaterThan(before); expect(during, 'it was still being written').toBeLessThan(60);
 await expect(answer).toContainText('word59', { timeout: 30000 }); await shows(page, ['Lead · Team', '*Live map']); await expect.poll(() => nodes(page, map)).toContain('One, written while it answers'); fake.settings.reply = were;
 // The same with the board as the open page and the chat in the frame, on a Kanban board.
 await page.goto(`${at}/work/kanban?board=default`); await drawn.kanban(page); await besideKey(page, tab(page, `team/${lead}`).locator('a')); await drawn.team(guest(page)); fake.settings.kanban.task({ title: 'Added by the Agent', status: 'ready' }); await expect(host(page).getByRole('article', { name: 'Added by the Agent' })).toBeVisible({ timeout: 20000 });
});

test('a key acts in the side in use alone: Space, Delete, Ctrl+Z, / and the microphone\'s, with a whiteboard beside a chat, whichever is the open page', async ({ page }) => {
 test.setTimeout(150000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); const map = await whiteboard(page, 'Keys map', ['One', 'Two']); const chat = `conversations/${chats[0]}`, board = `work/whiteboards/${map}`; await tabbed(page, board); await drawn.map(page);
 await node(page, 'One').click(); await page.keyboard.press('Tab'); await page.keyboard.type('Inner'); await page.keyboard.press('Enter'); await expect(node(page, 'Inner')).toBeVisible(); await expect.poll(() => nodes(page, map)).toContain('Inner');
 for (const open of ['chat', 'board'] as const) await test.step(`${open} is the open page`, async () => {
  await page.goto(`${at}/${open === 'chat' ? chat : board}`); const [chats, maps] = open === 'chat' ? [host(page), guest(page)] : [guest(page), host(page)]; await (open === 'chat' ? drawn.chat(page) : drawn.map(page)); await besideKey(page, tab(page, open === 'chat' ? board : chat).locator('a')); await drawn.map(maps); await drawn.chat(chats);
  const names = async () => (await maps.locator('.wb-node__title').allTextContents()).sort(); const was = await names(); const box = lettersIn(chats), one = node(maps, 'One');
  // On the board, with a node chosen: the chat hears none of them.
  await box.click(); await box.fill('Kept words'); await one.click(); await shows(page, open === 'chat' ? [titles[0], '*Keys map'] : ['*Keys map', titles[0]]);
  await page.keyboard.press('Delete'); await expect(one).toHaveCount(0); await page.keyboard.press('ControlOrMeta+z'); await expect(one).toBeVisible(); await page.keyboard.press('Control+Shift+Space');
  // A letter on a node writes in it, and Space folds the branch under it.
  await one.click(); await page.keyboard.press('/'); await expect(maps.getByRole('textbox', { name: 'Text of the node' })).toHaveValue('/'); await page.keyboard.press('Escape'); await one.click(); await page.keyboard.press('Space'); await expect(node(maps, 'Inner')).toHaveCount(0); await page.keyboard.press('Space'); await expect(node(maps, 'Inner')).toBeVisible();
  await expect(box).toHaveValue('Kept words'); await expect(chats.locator('.composer.is-rec')).toHaveCount(0); await expect(chats.locator('.composer [role="listbox"], .composer .menu')).toHaveCount(0); await expect.poll(names).toEqual(was);
  // In the chat: the board hears none, though a node of it is chosen still.
  await box.click(); await page.keyboard.press('End'); await page.keyboard.press('Space'); await page.keyboard.type('and more'); await expect(box).toHaveValue('Kept words and more'); await page.keyboard.press('ControlOrMeta+z'); await expect(box).not.toHaveValue('Kept words and more');
  await box.fill('ab'); await page.keyboard.press('Home'); await page.keyboard.press('Delete'); await expect(box).toHaveValue('b'); await box.fill(''); await page.keyboard.press('/'); await expect(box).toHaveValue('/'); await expect(chats.getByRole('option').first()).toBeVisible(); await page.keyboard.press('Escape'); await box.fill('');
  await page.keyboard.press('Control+Shift+Space'); await expect(chats.locator('.composer.is-rec')).toBeVisible(); await page.keyboard.press('Escape'); await expect(chats.locator('.composer.is-rec')).toHaveCount(0); await expect.poll(names).toEqual(was); await expect(maps.locator('.wb-bar')).not.toHaveCount(0);
  // With the board in the frame, a key pressed with the focus on nothing (an empty part of the strip) is the side's in use.
  if (open === 'chat') { await one.click(); const strip = (await page.locator('.chat-tabs').boundingBox())!; await page.mouse.click(strip.x + strip.width - 160, strip.y + 14); await page.keyboard.press('Delete'); await expect(one).toHaveCount(0); await page.keyboard.press('ControlOrMeta+z'); await expect(one).toBeVisible(); await expect(box).toHaveValue(''); }
  // With the chat in the frame, words typed that way are its message's, and the board hears none (#5263).
  else { await box.click(); const strip = (await page.locator('.chat-tabs').boundingBox())!; await page.mouse.click(strip.x + strip.width - 160, strip.y + 14); await page.keyboard.type('also'); await expect(box).toHaveValue('also'); await box.fill(''); await expect.poll(names).toEqual(was); }
  // The window's own keys work from either side: the search box, and Lead's dock.
  await one.click(); await page.keyboard.press('ControlOrMeta+k'); await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0);
 });
});

test('opening, swapping, sharing and closing lose no word, stop no Agent and lose nothing a board was saving', async ({ page }) => {
 test.setTimeout(150000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); const map = await whiteboard(page, 'Saved map'); const board = await planBoard(page, 'Saved plan', ['A card', 'Another']); for (const one of [`work/whiteboards/${map}`, `plan/b/${board.id}`]) await tabbed(page, one);
 await page.goto(`${at}/conversations/${chats[0]}`); await drawn.chat(page); const box = lettersIn(host(page)); await box.fill('HOLD\nREPLY All of it is here.'); await box.press('Enter'); const running = () => [...fake.settings.chat.live.values()].some(one => one.stored === sessionOf(0) && one.running); await expect.poll(running, { timeout: 20000 }).toBe(true); await box.fill('Written in the first');
 // A second chat beside it, written in too; swapped, shared, and each still as it was left.
 await besideKey(page, chatRow(page, 1)); await drawn.chat(guest(page), 1); const other = lettersIn(guest(page)); await other.click(); await other.fill('Written in the second'); const hold = await page.evaluateHandle(() => [document.querySelector('.side--host .composer__input'), (document.querySelector('iframe[name="gw-side"]') as HTMLIFrameElement).contentDocument!.querySelector('.composer__input')]);
 await page.getByRole('button', { name: 'Swap the sides' }).first().click(); await shows(page, [titles[1], `*${titles[0]}`]); await edge(page).press('Shift+ArrowLeft'); await edge(page).press('Home'); await edge(page).dblclick(); await expect(box).toHaveValue('Written in the first'); await expect(other).toHaveValue('Written in the second');
 expect(await page.evaluate(([one, two]) => one!.isConnected && two!.isConnected, hold), 'neither page was drawn again').toBe(true); expect(running()).toBe(true);
 // The frame's side closed: its words wait in its own tab. Then the window's own closed: the other takes the window with its words.
 await page.getByRole('button', { name: `Close the side of ${titles[1]}` }).click(); await shows(page, []); await expect(box).toHaveValue('Written in the first'); await besideKey(page, chatRow(page, 1)); await drawn.chat(guest(page), 1); await expect(other).toHaveValue('Written in the second');
 await page.getByRole('button', { name: `Close the side of ${titles[0]}` }).click(); await expect(page).toHaveURL(`${at}/conversations/${chats[1]}`); await shows(page, []); await drawn.chat(page, 1); await expect(box).toHaveValue('Written in the second'); await expect(tab(page, `conversations/${chats[0]}`)).toBeVisible(); expect(running(), 'the Agent works on').toBe(true);
 await tab(page, `conversations/${chats[0]}`).locator('a').click(); await expect(box).toHaveValue('Written in the first'); fake.settings.chat.release([...fake.settings.chat.live.values()].find(one => one.stored === sessionOf(0) && one.running)!.live); await expect(page.locator('.msg[data-author=agent]').last()).toContainText('All of it is here.', { timeout: 20000 });
 // A whiteboard's words, still being written as its side closes; and a write of the Plan board's held on its way.
 await besideKey(page, tab(page, `work/whiteboards/${map}`).locator('a')); await drawn.map(guest(page)); await node(guest(page), 'Two').dblclick(); await page.keyboard.press('End'); await page.keyboard.type(', and late words'); await page.getByRole('button', { name: 'Close the side of Saved map' }).click(); await shows(page, []); await expect.poll(() => nodes(page, map), { timeout: 15000 }).toContain('Two, and late words');
 await besideKey(page, tab(page, `plan/b/${board.id}`).locator('a')); await drawn.plan(guest(page), board.id); let letGo = () => {}; const held = new Promise<void>(done => { letGo = done; }); let sent = 0; await page.route('**/plan/addon/api/cards/**', async route => { sent++; await held; await route.continue().catch(() => {}); });
 const complete = async (card: string) => { const face = guest(page).frameLocator('iframe[name="gw-plan"]').locator(`[data-card="${card}"]`).first(); await face.hover(); await face.locator('.front-complete').click(); };
 await complete(board.cards[0]); await expect.poll(() => sent).toBe(1); await complete(board.cards[1]); expect(sent, 'the second waits for the first').toBe(1); await page.getByRole('button', { name: 'Close the side of Saved plan' }).click(); await shows(page, []); await expect(page.locator('iframe[name="gw-side"]:visible')).toHaveCount(0); letGo();
 for (const card of board.cards) await expect.poll(async () => JSON.stringify(await plan(page, 'GET', `cards/${card}`)), { timeout: 15000 }).toMatch(/"complete":true/); await expect(page.locator('iframe[name="gw-side"]'), 'and then its side is gone').toHaveCount(0);
});

test('a reload brings both back with their sides and share, a copied link opens its one page, and Back and Forward undo a change in the side it was made in', async ({ page }) => {
 test.setTimeout(120000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); const map = await whiteboard(page, 'Back map'); await tabbed(page, `work/whiteboards/${map}`); await drawn.map(page); await tabbed(page, 'work/kanban?board=default'); await drawn.kanban(page); await page.goto(`${at}/conversations/${chats[0]}`); await drawn.chat(page);
 await besideKey(page, tab(page, 'work/kanban?board=default').locator('a')); await drawn.kanban(guest(page)); await page.getByRole('button', { name: 'Swap the sides' }).first().click(); await edge(page).press('Shift+ArrowRight'); await edge(page).press('Shift+ArrowRight'); const share = Number(await edge(page).getAttribute('aria-valuenow')); expect(share).toBeGreaterThan(50);
 await page.reload(); await shows(page, ['Default', `*${titles[0]}`]); await drawn.chat(page); await drawn.kanban(guest(page)); await expect(edge(page)).toHaveAttribute('aria-valuenow', String(share)); await expect(page).toHaveURL(`${at}/conversations/${chats[0]}`);
 const other = await page.context().newPage(); await other.setViewportSize({ width: 1440, height: 900 }); await other.goto(page.url()); await drawn.chat(other); expect(await sides(other)).toEqual([]); await other.close();
 // A board in the frame's side, then a chat in the window's: each Back undoes one, in its side, and the other stays.
 await tab(page, `work/whiteboards/${map}`).locator('a').click(); await shows(page, ['*Back map', titles[0]]); await drawn.map(guest(page)); await chatRow(page, 1).click(); await shows(page, ['Back map', `*${titles[1]}`]); await drawn.chat(page, 1);
 await page.goBack(); await shows(page, ['Back map', `*${titles[0]}`]); await drawn.chat(page); await drawn.map(guest(page)); await page.goBack(); await shows(page, ['*Default', titles[0]]); await drawn.kanban(guest(page)); await drawn.chat(page);
 await page.goForward(); await shows(page, ['*Back map', titles[0]]); await drawn.map(guest(page)); await page.goForward(); await shows(page, ['Back map', `*${titles[1]}`]); await drawn.chat(page, 1); await drawn.map(guest(page));
 // A page that stands alone takes the window, and Back brings the two again.
 await page.goto(`${at}/numbers`); expect(await sides(page)).toEqual([]); await page.goBack(); await shows(page, ['Back map', `*${titles[1]}`]); await expect(guestSide(page)).toHaveRole('region');
});
