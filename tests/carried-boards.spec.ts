import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test, expect, laneRunAsync, type Page } from './fresh-seed';
import { carriedOf } from '../lib/carried-boards.mjs';
import { ask, at, besideKey, besideSeed, chats, company, drawn, guest, host, lead, lettersIn, plan, planBoard, sessionOf, tab, tabbed, whiteboard, wide, type Fake, type Scope } from './beside-pages';

// #5173: what a chat's message carries of the board beside it, over the real app: the chip, taken off and put back; a Task and a node
// dropped into the box and added from their menus; the same with the two sides changed; what waits its turn; the sent chips; and who may
// name which board. What the Agent was sent is read from the fake Engine's own session. The block's own form is tests/carried-boards.test.mjs,
// the server's checks tests/carried-check.test.mjs.
let fake: Fake;
test.describe.configure({ mode: 'default' });
test.beforeAll(async ({}, testInfo) => { fake = await besideSeed(testInfo); await mkdir('test-results/screenshots', { recursive: true }); });
test.afterAll(async () => { await fake?.close(); });

const chat = `conversations/${chats[0]}`;
const box = (scope: Scope) => lettersIn(scope), chips = (scope: Scope) => scope.locator('.boxchips--carried'), sees = (scope: Scope) => chips(scope).locator('[data-carried="board"]');
const things = (scope: Scope) => chips(scope).locator('[data-carried="task"], [data-carried="node"]');
const heard = () => [...fake.settings.sessions.values()].flatMap((session: { messages: { role: string, content: unknown }[] }) => session.messages).filter(message => message.role === 'user').map(message => String(message.content));
/** Sends words no other message says, and answers what the Engine was given of them. */
async function send(scope: Scope, words = `Look ${randomUUID().slice(0, 8)}`) {
 fake.settings.reply = () => `Seen: ${words}`; await box(scope).fill(words); await box(scope).press('Enter');
 await expect(scope.locator('li[data-author=agent]').filter({ hasText: `Seen: ${words}` })).toHaveCount(1, { timeout: 30000 });
 const text = heard().findLast(one => one.includes(words))!; return { words, text, ...{ carries: carriedOf(text).carries } };
}
const raw = /boards this message carries|reference material|Open beside this chat|Put into this message/;
/** The chat with a board beside it, on the right. */
async function with_(page: Page, key: string, from = chat) { await tabbed(page, key); await page.goto(`${at}/${from}`); await expect(box(page)).toBeVisible(); await expect(page.locator('html')).toHaveAttribute('data-wired', 'true'); await besideKey(page, tab(page, key).locator('a')); }
const items = async (page: Page, board: string) => (await ask(page, 'GET', `/api/whiteboards/${board}?company=${company}`)).items as { id: string, data: { title?: string, x?: number, y?: number }, parent?: string, rank?: number }[];
/** Holds what is under the pointer and carries it to the middle of the message box. */
async function hold(page: Page, from: ReturnType<Page['locator']>, to: { x: number, y: number }) {
 const spot = (await from.boundingBox())!; const x = spot.x + spot.width / 2, y = spot.y + spot.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 9, y + 4, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 10 });
}
const middle = async (one: ReturnType<Page['locator']>) => { const spot = (await one.boundingBox())!; return { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 }; };
/** The page's next read of the board beside its chat, whole: what its box says of it is known from then on. */
const boardRead = async (page: Page) => { const answer = await page.waitForResponse(one => one.url().includes('/api/carried-board?')); await answer.finished(); };
const node = (scope: Scope, name: string) => scope.locator('.react-flow__node').filter({ hasText: name });

test('each kind of board beside a private chat is seen by its name, the message carries its kind and id, and nobody reads the line it travels in', async ({ page }) => {
 test.setTimeout(150000); await wide(page, chat); const map = await whiteboard(page, 'Launch map'); const board = await planBoard(page, 'Spring plan', ['Write the post']);
 await plan(page, 'POST', `boards/${board.id}/members`, { agent: lead, role: 'member' });
 const sent = await send(page); expect(sent.text, 'with no board beside, the message is the words alone').toBe(sent.words);
 for (const [kind, id, name, key] of [['whiteboard', map, 'Launch map', `work/whiteboards/${map}`], ['kanban', 'default', 'Default', 'work/kanban?board=default'], ['plan', board.id, 'Spring plan', `plan/b/${board.id}`]] as const) {
  await with_(page, key); await expect(sees(host(page))).toHaveText(`Sees${name}`); await expect(sees(host(page))).toHaveAttribute('data-state', 'sees');
  const { words, text, carries } = await send(host(page)); expect(carries).toEqual([{ board: { kind, id, name } }]); expect(text.startsWith(`${words}\n\n`)).toBe(true); expect(text, 'nothing of what is on it').not.toMatch(/Write the post|default board task|"One"/);
  const row = host(page).locator('li').filter({ hasText: words }).first(); await expect(row.locator('.msg-carried .file-chip')).toHaveText(name); await expect(sees(host(page)), 'the next message carries it too').toBeVisible();
  if (kind === 'whiteboard') await page.screenshot({ path: 'test-results/screenshots/carried-boards-sees.png' });
 }
 await page.reload(); await drawn.chat(host(page)); await expect(host(page).locator('.msg-carried .file-chip')).toHaveCount(3); await expect(page.locator('body')).not.toContainText(raw); await expect(guest(page).locator('body')).not.toContainText(raw);
});

test('the chip taken off is off for that chat and that board until the + menu puts it back, and the message then says nothing of it', async ({ page }) => {
 test.setTimeout(120000); await wide(page, chat); const map = await whiteboard(page, 'Off map'), other = await whiteboard(page, 'Other map'); await with_(page, `work/whiteboards/${map}`); const side = host(page);
 await expect(sees(side)).toHaveText('SeesOff map'); await sees(side).getByRole('button', { name: 'Don’t show Off map to the Agent' }).press('Enter'); await expect(sees(side)).toHaveCount(0); await expect(box(side)).toBeFocused();
 const without = await send(side); expect(without.text).toBe(without.words);
 const again = boardRead(page); await page.reload(); await again; await drawn.map(guest(page)); await expect(box(side)).toBeVisible(); await expect(sees(side)).toHaveCount(0);
 // Another board, and the same one beside another chat, are seen.
 await tabbed(page, `work/whiteboards/${other}`); await with_(page, `work/whiteboards/${other}`); await expect(sees(side)).toHaveText('SeesOther map');
 await with_(page, `work/whiteboards/${map}`, `conversations/${chats[1]}`); await expect(sees(side)).toHaveText('SeesOff map');
 await with_(page, `work/whiteboards/${map}`); await drawn.map(guest(page)); await expect(sees(side)).toHaveCount(0);
 await side.locator('.composer__btn[aria-haspopup="menu"]').press('Enter'); await side.getByRole('menuitem', { name: 'Let the Agent see Off map' }).press('Enter'); await expect(sees(side)).toHaveText('SeesOff map');
 expect((await send(side)).carries).toHaveLength(1);
 // What /plan writes is a message, so the board stays with it; a command that writes none says nothing of a board.
 await box(side).fill('/'); await expect(side.getByRole('option', { name: /\/plan/ }).first()).toBeVisible(); await box(side).fill('/title Launch'); await expect(sees(side)).toHaveCount(0);
 // A goal's words are a message too; what only acts on the goal is none (#5585).
 for (const [typed, count] of [['/goal ship it', 1], ['/goal pause', 0], ['/blueprint morning-brief', 1], ['/blueprint', 0]] as const) { await box(side).fill(typed); await expect(sees(side), typed).toHaveCount(count); }
 const word = randomUUID().slice(0, 8); await box(side).fill(`/plan ${word}`); await expect(sees(side)).toHaveText('SeesOff map'); await box(side).press('Enter');
 const row = side.locator('li').filter({ hasText: `/plan ${word}` }).first(); await expect(row.locator('.msg-carried .file-chip')).toHaveText('Off map'); await expect.poll(() => carriedOf(heard().findLast(one => one.includes(word)) ?? '').carries).toHaveLength(1);
 await page.reload(); await expect(row.locator('.msg-carried .file-chip')).toHaveText('Off map', { timeout: 20000 }); await expect(side).not.toContainText(raw);
});

test('a node dropped onto the box goes into the message and stays where it was on the board; Escape and a drop elsewhere change nothing; two of the same words are told apart', async ({ page }) => {
 test.setTimeout(150000); await wide(page, chat); const map = await whiteboard(page, 'Drop map', ['Colours', 'Colours', 'Shapes']); await with_(page, `work/whiteboards/${map}`); const side = host(page), inner = guest(page); await drawn.map(inner); await expect(sees(side)).toBeVisible();
 const before = await items(page, map); const spot = async () => (await node(inner, 'Shapes').boundingBox())!; const was = await spot(); const twins = before.filter(one => one.data.title === 'Colours');
 const same = async () => { await expect.poll(async () => { const now = await spot(); return Math.abs(now.x - was.x) + Math.abs(now.y - was.y); }).toBeLessThan(2); expect(await items(page, map)).toEqual(before); };
 // Held over the box, which says what a drop does; Escape ends it.
 await hold(page, node(inner, 'Shapes'), await middle(box(side))); await expect(side.locator('[data-drop="carried"]')).toContainText('Add to the message'); await expect(side.locator('[data-drop="carried"]')).toContainText('Shapes'); await page.screenshot({ path: 'test-results/screenshots/carried-boards-drop.png' });
 await page.keyboard.press('Escape'); await expect(side.locator('[data-drop="carried"]')).toHaveCount(0); await page.mouse.up(); await same(); await expect(things(side)).toHaveCount(0);
 // Let go over the chat, not its box.
 const chatBox = (await side.boundingBox())!; await hold(page, node(inner, 'Shapes'), { x: chatBox.x + chatBox.width / 2, y: chatBox.y + 200 }); await page.mouse.up(); await same(); await expect(things(side)).toHaveCount(0);
 await hold(page, node(inner, 'Shapes'), await middle(box(side))); await page.mouse.up(); await expect(things(side)).toHaveText(['Node:Shapes']); await same();
 await hold(page, inner.locator(`.react-flow__node[data-id="${twins[1].id}"]`), await middle(box(side))); await page.mouse.up(); await expect(things(side)).toHaveCount(2); await same();
 // The same one again is already there.
 await hold(page, node(inner, 'Shapes'), await middle(box(side))); await page.mouse.up(); await expect(side.getByText('Already in your message: Shapes')).toHaveCount(1); await expect(things(side)).toHaveCount(2);
 // Kept with the words through a reload.
 await box(side).fill('Half a thought'); await page.reload(); await expect(things(side)).toHaveCount(2, { timeout: 20000 }); await expect(sees(side)).toBeVisible();
 const { carries } = await send(side); const board = { kind: 'whiteboard', id: map, name: 'Drop map' }; expect(carries).toEqual([{ board }, { board, thing: { id: before.find(one => one.data.title === 'Shapes')!.id, words: 'Shapes' } }, { board, thing: { id: twins[1].id, words: 'Colours' } }]);
 await expect(things(side)).toHaveCount(0); await same();
});

test('a Task dropped onto the box moves in no column and no order, five at the most, and its menu and the Task window add it by keyboard', async ({ page }) => {
 test.setTimeout(150000); const five = Array.from({ length: 5 }, (_, n) => fake.settings.kanban.task({ title: `Carried ${n}`, status: 'todo' })); await wide(page, chat); await with_(page, 'work/kanban?board=default'); const side = host(page), inner = guest(page); await drawn.kanban(inner); await expect(sees(side)).toBeVisible();
 const order = () => inner.locator('#board-cols .kcard[data-card]').evaluateAll(all => all.map(one => `${one.closest('.col')?.getAttribute('data-column')} ${one.getAttribute('data-card')}`)); const before = await order(); const task = inner.getByRole('article', { name: 'The default board task' });
 await hold(page, task, await middle(box(side))); await expect(side.locator('[data-drop="carried"]')).toBeVisible(); await page.keyboard.press('Escape'); await page.mouse.up(); await expect(things(side)).toHaveCount(0);
 await hold(page, task, await middle(box(side))); await page.mouse.up(); await expect(things(side)).toHaveText(['Task:The default board task']); await expect(inner.locator('.kcard--ghost')).toHaveCount(0); expect(await order()).toEqual(before);
 for (const n of [0, 1, 2, 3]) { const card = inner.getByRole('article', { name: `Carried ${n}` }); await card.click({ button: 'right' }); await inner.getByRole('menuitem', { name: 'Add to the message' }).press('Enter'); await expect(things(side)).toHaveCount(n + 2); }
 await inner.getByRole('article', { name: 'Carried 4' }).click({ button: 'right' }); await inner.getByRole('menuitem', { name: 'Add to the message' }).click(); await expect(page.getByText('A message takes up to 5 Tasks and nodes. Take one out first.').first()).toBeVisible(); await expect(things(side)).toHaveCount(5);
 await things(side).last().getByRole('button', { name: 'Take out Carried 3' }).press('Enter'); await expect(things(side)).toHaveCount(4); await expect(box(side)).toBeFocused();
 const { carries } = await send(side, `Tasks ${randomUUID().slice(0, 6)}`); expect(carries.slice(1).map(one => one.thing?.words)).toEqual(['The default board task', 'Carried 0', 'Carried 1', 'Carried 2']); expect(carries[2].thing?.id).toBe((five[0] as { id: string }).id); expect(await order()).toEqual(before);
 // A press on the sent chip opens the board at that Task; one deleted since says so.
 await side.locator('.msg-carried').last().getByRole('button', { name: 'Open Carried 0 on Default' }).click(); await expect(inner.getByRole('dialog').filter({ hasText: 'Carried 0' }).first()).toBeVisible({ timeout: 20000 });
});

test('with the sides changed, the board in the window and the chat in the frame, a node is dropped and added the same, and a press on its sent chip finds it', async ({ page }) => {
 test.setTimeout(150000); await wide(page, chat); const map = await whiteboard(page, 'Turned map', ['Alpha', 'Beta']); await tabbed(page, `work/whiteboards/${map}`); await drawn.map(page); await besideKey(page, tab(page, chat).locator('a')); const side = guest(page), inner = host(page); await drawn.chat(side); await drawn.map(inner); await expect(sees(side)).toHaveText('SeesTurned map');
 const before = await items(page, map); await hold(page, node(inner, 'Alpha'), await middle(page.locator('.side--guest .side-frame').contentFrame().locator('.composer__input'))); await expect(side.locator('[data-drop="carried"]')).toBeVisible(); await page.mouse.up(); await expect(things(side)).toHaveText(['Node:Alpha']); expect(await items(page, map)).toEqual(before);
 await node(inner, 'Beta').click({ button: 'right' }); await inner.getByRole('menuitem', { name: 'Add to the message' }).click(); await expect(things(side)).toHaveCount(2);
 await expect(sees(side)).toBeVisible(); const { words, carries } = await send(side); expect(carries).toHaveLength(3); await expect(side.locator('li').filter({ hasText: words }).first().locator('.msg-carried .file-chip')).toHaveCount(3); await node(inner, 'Alpha').click(); await side.locator('li').filter({ hasText: words }).first().getByRole('button', { name: 'Open Beta on Turned map' }).click();
 await expect(node(inner, 'Beta').locator('[data-chosen], .is-chosen, [aria-selected="true"]').or(inner.locator('.wb-bar--node')).first()).toBeVisible(); await expect(page).not.toHaveURL(/node=/);
 // Deleted after it was sent, the board leaves its chip and its name. The chat is on its own page by then: a deleted board's own page closes, and what is beside it too.
 await page.goto(`${at}/${chat}`); const row = page.locator('li').filter({ hasText: words }).first(); await expect(row.getByRole('button', { name: 'Open the board Turned map' })).toBeVisible();
 await laneRunAsync(`delete from public.whiteboards where id='${map}'`); await row.getByRole('button', { name: 'Open the board Turned map' }).click(); await expect(page.locator('.toast').filter({ hasText: 'Turned map is gone' }).first()).toBeVisible(); await expect(row.locator('.msg-carried .file-chip')).toHaveCount(3);
 // Asked for again, the message goes without the board that is gone.
 const had = heard().length; fake.settings.reply = () => 'Said again.'; await page.getByRole('button', { name: 'Regenerate' }).last().click(); await expect(page.locator('li[data-author=agent]').filter({ hasText: 'Said again.' })).toHaveCount(1, { timeout: 30000 }); expect(heard().length).toBeLessThanOrEqual(had); expect(heard().findLast(one => one.includes(words))).toBe(words);
});

test('a message that waits its turn carries the board it was sent beside, whichever took its place since', async ({ page }) => {
 test.setTimeout(150000); await wide(page, chat); const first = await whiteboard(page, 'First map'), second = await whiteboard(page, 'Second map'); await tabbed(page, `work/whiteboards/${second}`); await with_(page, `work/whiteboards/${first}`); const side = host(page); await expect(sees(side)).toHaveText('SeesFirst map');
 await box(side).fill('DELAY 60\nREPLY the long answer'); await box(side).press('Enter'); const live = () => ([...fake.settings.chat.live.values()] as { stored: string, live: string, running: boolean }[]).find(one => one.stored === sessionOf(0)); await expect.poll(() => live()?.running === true, { timeout: 20000 }).toBe(true); await expect(side.getByRole('button', { name: 'Stop Lead' })).toBeVisible();
 await box(side).fill('This waits'); await box(side).press('Enter'); await expect(side.getByRole('region', { name: 'Queued messages' })).toContainText('This waits');
 await box(side).click(); await tab(page, `work/whiteboards/${second}`).locator('a').click(); await expect(sees(side)).toHaveText('SeesSecond map'); fake.settings.chat.release(live()!.live);
 await expect.poll(() => heard().filter(one => one.startsWith('This waits')).map(one => carriedOf(one).carries.map(each => each.board.id)), { timeout: 30000 }).toEqual([[first]]);
});

test('a Plan board the Agent is not on is never "seen": who may add it there does from the chip, by the board\'s own way, and one taken off loses it by the next message', async ({ page }) => {
 test.setTimeout(150000); await wide(page, chat); const board = await planBoard(page, 'Closed plan'); await with_(page, `plan/b/${board.id}`); const side = host(page);
 await expect(sees(side)).toHaveAttribute('data-state', 'agentOff'); await expect(sees(side)).toContainText('Lead is not on Closed plan'); await expect(sees(side)).not.toContainText('Sees'); const without = await send(side); expect(without.text).toBe(without.words); await page.screenshot({ path: 'test-results/screenshots/carried-boards-off.png' });
 expect((await plan(page, 'GET', `boards/${board.id}/members`)).members.some((one: { id: string }) => one.id === lead)).toBe(false);
 await sees(side).getByRole('button', { name: 'Add Lead' }).press('Enter'); await expect(sees(side)).toHaveText('SeesClosed plan'); expect((await send(side)).carries).toEqual([{ board: { kind: 'plan', id: board.id, name: 'Closed plan' } }]);
 // Taken off with the chip still drawn: the message is not sent, its words stay, and the chip says why.
 // The Turn before is over on the page, so the words are sent now: while one runs they wait in the queue instead (#5302).
 await box(side).fill('Not without you'); await expect(side.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
 await plan(page, 'DELETE', `boards/${board.id}/members/${lead}`); await box(side).press('Enter'); await expect(side.getByText('Not sent: the Agent was taken off the board beside this chat.')).toBeVisible(); await expect(box(side)).toHaveValue('Not without you'); await expect(sees(side)).toHaveAttribute('data-state', 'agentOff');
 expect(heard().filter(one => one.includes('Not without you'))).toEqual([]);
});

test('in a Team chat a board is named only when everyone there may see it: a private whiteboard has no chip, a shared one has', async ({ page }) => {
 test.setTimeout(120000); await wide(page, `team/${lead}`); const closed = await whiteboard(page, 'Secret map'), open = await whiteboard(page, 'Open map', ['Alpha']); await ask(page, 'POST', `/api/whiteboards/${open}`, { company, do: 'share' });
 const read = boardRead(page); await with_(page, `work/whiteboards/${closed}`, `team/${lead}`); await read; const side = host(page); await drawn.map(guest(page)); await expect(sees(side)).toHaveCount(0); await node(guest(page), 'One').click({ button: 'right' }); await guest(page).getByRole('menuitem', { name: 'Add to the message' }).click(); await expect(page.getByText('Not everyone in this chat can see that board').first()).toBeVisible(); await expect(things(side)).toHaveCount(0);
 const without = await send(side); expect(without.text).not.toContain('Secret map'); expect(without.carries).toEqual([]);
 await with_(page, `work/whiteboards/${open}`, `team/${lead}`); await expect(sees(side)).toHaveText('SeesOpen map'); await drawn.map(guest(page)); await node(guest(page), 'Alpha').click({ button: 'right' }); await guest(page).getByRole('menuitem', { name: 'Add to the message' }).click(); await expect(things(side)).toHaveCount(1);
 const { words, carries } = await send(side); expect(carries.map(one => one.thing?.words ?? one.board.name)).toEqual(['Open map', 'Alpha']); await expect(side.locator('li').filter({ hasText: words }).first().locator('.msg-carried .file-chip')).toHaveText(['Open map', 'Alpha']);
});

test('on a phone no board is beside a chat, so nothing is said of one', async ({ page }) => {
 await wide(page, chat, 390); await expect(box(page)).toBeVisible(); const { words, text } = await send(page); expect(text).toBe(words); await expect(chips(page)).toHaveCount(0);
});
