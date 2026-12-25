import { randomUUID } from 'node:crypto';
import { test, expect, laneRunAsync, type Page } from './fresh-seed';
import { faultsIn, measureLayout } from './layout-walk';
import { motionEnded } from './settled';
import { at, besideKey, besideSeed, carry, chatRow, chats, company, drawn, edge, guest, half, host, lead, lettersIn, mark, omar, planBoard, profile, shows, sides, tab, titles, whiteboard, wide, type Fake, type Scope } from './beside-pages';

// #5172 (ADR 0094): the room two pages take, over the real app: each laid out for its own width with nothing cut or lying over anything,
// what steps aside for the two and what is said when they do not fit, Lead's dock over them, the edge and the sides by keyboard, the
// pairs kept in the search box, a page that is gone or could not be loaded, a phone and a touch screen.
let fake: Fake;
test.describe.configure({ mode: 'default' });
test.beforeAll(async ({}, testInfo) => { fake = await besideSeed(testInfo); });
test.afterAll(async () => { await fake?.close(); });

type Kind = { name: string, page: string, drawn: (scope: Scope) => Promise<void>, menu: (page: Page, scope: Scope) => Promise<ReturnType<Page['locator']>> };
async function kinds(page: Page): Promise<Kind[]> {
 const board = await planBoard(page, 'Spring plan', ['Write the brief', 'Book the hall']), map = await whiteboard(page, 'Launch map');
 return [
  { name: 'a chat', page: `conversations/${chats[0]}`, drawn: scope => drawn.chat(scope), menu: async (_, scope) => { await lettersIn(scope).fill('/'); return scope.getByRole('listbox').first(); } },
  { name: 'the Kanban', page: 'work/kanban?board=default', drawn: scope => drawn.kanban(scope), menu: async (_, scope) => { await scope.getByRole('article', { name: 'The default board task' }).click({ button: 'right' }); return scope.getByRole('menu').first(); } },
  { name: 'the Plan board', page: `plan/b/${board.id}`, drawn: scope => drawn.plan(scope, board.id), menu: async (_, scope) => { const inner = scope.frameLocator('iframe[name="gw-plan"]'); await inner.locator('#views-button').click(); return inner.locator('#views-menu'); } },
  { name: 'a whiteboard', page: `work/whiteboards/${map}`, drawn: scope => drawn.map(scope), menu: async (_, scope) => { await scope.locator('.wb-node').first().click({ button: 'right' }); return scope.getByRole('menu').first(); } },
  { name: 'a Team chat', page: `team/${lead}`, drawn: scope => drawn.team(scope), menu: async (_, scope) => { await lettersIn(scope).fill('/'); return scope.getByRole('listbox').first(); } },
 ];
}
// The Plan board's own parts, as its own walk measures them (tests/layout-walk.spec.ts); elsewhere, the whole page.
const planParts = '.board-head, .list-pager, .filter-banner, .board .list-head, .board .list-foot, .view-bar, #views-menu, #filter-panel, [role="menu"]';
async function faults(page: Page) {
 const found: string[] = [];
 for (const frame of page.frames()) {
  if (!frame.url().startsWith('http') || !await frame.evaluate(() => !!document.body && (window === window.top || (window.frameElement as HTMLElement | null)?.checkVisibility() === true)).catch(() => false)) continue;
  const top = frame === page.mainFrame(), plan = frame.name() === 'gw-plan';
  for (const fault of faultsIn(await frame.evaluate(measureLayout, { phone: false, parts: plan ? planParts : top ? '.sides, .chat-tabs, .shell-rail' : '.sides', beyond: ':not(*)' }))) found.push(`${top ? 'window' : frame.name()}: ${fault}`);
 }
 return found;
}

test('each kind of page, in either side, at 1440px, 1920px and the least share of each, cuts nothing and lays nothing over anything, and its menu is whole', async ({ page }) => {
 test.setTimeout(240000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); const all = await kinds(page); for (const one of all.slice(1)) { await page.goto(`${at}/${one.page}`); await expect(tab(page, one.page)).toBeVisible(); }
 for (const [n, open] of all.entries()) { const other = all[(n + 1) % all.length]; await test.step(`${open.name} with ${other.name} beside it`, async () => {
  await page.setViewportSize({ width: 1440, height: 900 }); await page.goto(`${at}/${open.page}`); await open.drawn(page); await besideKey(page, tab(page, other.page).locator('a')); await other.drawn(guest(page));
  for (const width of [1440, 1920]) { await page.setViewportSize({ width, height: 900 }); for (const key of ['middle', 'Home', 'End']) {
   if (key === 'middle') await edge(page).dblclick(); else await edge(page).press(key); await motionEnded(page.locator('.sides'), 'the two pages', { subtree: true });
   expect.soft(await faults(page), `${open.name}, ${other.name}, ${width}, ${key}`).toEqual([]);
   // A menu of the page whose side is at its least.
   if (width === 1440 && key !== 'middle') { const small = key === 'Home' ? open : other, scope = key === 'Home' ? host(page) : guest(page); const menu = await small.menu(page, scope); await expect(menu).toBeVisible(); await motionEnded(menu, 'the menu'); expect.soft(await faults(page), `the menu of ${small.name}`).toEqual([]);
    await page.keyboard.press('Escape'); await expect(menu).toBeHidden(); if (await lettersIn(scope).count()) await lettersIn(scope).fill(''); }
  } }
  await page.getByRole('button', { name: /^Close the side of/ }).last().click(); await shows(page, []);
 }); }
});

test('the Agents\' strip steps aside until there is one page again, a window with no room opens a tab and says why, and one made narrower shows the side used last', async ({ page }) => {
 test.setTimeout(120000); await wide(page, `conversations/${chats[0]}`, 1440); await drawn.chat(page); const strip = page.locator('.astrip'); await expect(strip).toBeVisible();
 await besideKey(page, chatRow(page, 1)); await shows(page, [titles[0], `*${titles[1]}`]); await expect(strip).toBeHidden(); await expect(page.locator('#sidebar')).toBeVisible(); expect(await page.locator('.sides').evaluate(all => all.clientWidth)).toBeGreaterThanOrEqual(1100);
 for (const at of ['left', 'right']) expect(await page.locator(`.side[data-at="${at}"]`).evaluate(side => side.clientWidth)).toBeGreaterThanOrEqual(360);
 // Narrower, the side in use is seen, the other keeps its words; with the room again, both are back.
 await lettersIn(guest(page)).fill('Kept beside'); await page.setViewportSize({ width: 1100, height: 900 }); await expect.poll(() => sides(page)).toEqual([]); await expect(lettersIn(guest(page))).toBeVisible(); await expect(lettersIn(host(page))).toBeHidden();
 await page.setViewportSize({ width: 1440, height: 900 }); await shows(page, [titles[0], `*${titles[1]}`]); await lettersIn(host(page)).click(); await page.setViewportSize({ width: 1100, height: 900 }); await expect(lettersIn(host(page))).toBeVisible(); await expect(lettersIn(guest(page))).toBeHidden(); await page.setViewportSize({ width: 1440, height: 900 }); await shows(page, [`*${titles[0]}`, titles[1]]); await expect(lettersIn(guest(page))).toHaveValue('Kept beside');
 await page.getByRole('button', { name: `Close the side of ${titles[1]}` }).click(); await shows(page, []); await expect(strip).toBeVisible();
 // No room at all: the words are said as it is held, and after.
 await page.setViewportSize({ width: 1100, height: 900 }); await carry(page, chatRow(page, 2), await half(page, 'right')); await expect(mark(page)).toHaveText('Open in a tab: the window is too narrow for two pages'); await page.mouse.up(); await expect(page).toHaveURL(`${at}/conversations/${chats[2]}`); await expect(page.locator('.toast')).toContainText('The window is too narrow for two pages, so it opened in a tab'); await expect(tab(page, `conversations/${chats[0]}`)).toBeVisible(); expect(await sides(page)).toEqual([]);
});

test('Lead\'s dock opens over the end of the right side and takes no side\'s place', async ({ page }) => {
 await wide(page, `conversations/${chats[0]}`, 1920); await drawn.chat(page); await besideKey(page, chatRow(page, 1)); await drawn.chat(guest(page), 1); const widths = () => page.evaluate(() => [...document.querySelectorAll('.side')].map(side => (side as HTMLElement).offsetWidth)); const was = await widths();
 await page.keyboard.press('ControlOrMeta+j'); const dock = page.locator('.lead-dock'); await expect(dock).toBeVisible(); await motionEnded(dock, 'the dock'); expect(await widths()).toEqual(was); await shows(page, [titles[0], `*${titles[1]}`]);
 const [box, right] = [(await dock.boundingBox())!, (await page.locator('.side[data-at="right"]').boundingBox())!]; expect(box.x).toBeGreaterThan(right.x); expect(Math.abs(box.x + box.width - right.x - right.width)).toBeLessThanOrEqual(16);
 await page.keyboard.press('ControlOrMeta+j'); await expect(dock).toBeHidden(); await expect(lettersIn(guest(page))).toBeVisible();
});

test('by the keyboard alone: a tab\'s menu, Alt+Enter, the edge and each side\'s head; each side is a region by its page\'s name and a screen reader is told', async ({ page }) => {
 await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); await page.goto(`${at}/conversations/${chats[1]}`); await drawn.chat(page, 1); const said = page.locator('.sides > [role="status"]');
 await tab(page, `conversations/${chats[0]}`).locator('a').focus(); await page.keyboard.press('Shift+F10'); await expect(page.getByRole('menuitem', { name: 'Open beside' })).toBeFocused(); await page.keyboard.press('Enter'); await shows(page, [titles[1], `*${titles[0]}`]); await expect(said).toHaveText(`${titles[0]} opened on the right`);
 for (const n of [0, 1]) await expect(page.getByRole('region', { name: titles[n], exact: true })).toBeVisible();
 await besideKey(page, chatRow(page, 1)); await expect(said).toHaveText(`${titles[1]} is already open on the left`); await shows(page, [`*${titles[1]}`, titles[0]]);
 await expect(edge(page)).toHaveAttribute('aria-orientation', 'vertical'); const value = async () => Number(await edge(page).getAttribute('aria-valuenow')); expect(await value()).toBe(50); await edge(page).focus(); await page.keyboard.press('ArrowLeft'); await expect.poll(value).toBeLessThan(50); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await expect.poll(value).toBeGreaterThan(50);
 await page.keyboard.press('Home'); await expect.poll(async () => [await value(), await page.locator('.side[data-at="left"]').evaluate(one => Math.round(one.getBoundingClientRect().width))]).toEqual([Number(await edge(page).getAttribute('aria-valuemin')), 360]); await page.keyboard.press('End'); await expect.poll(value).toBe(Number(await edge(page).getAttribute('aria-valuemax')));
 const box = (await edge(page).boundingBox())!; await page.mouse.move(box.x + box.width / 2, 500); await page.mouse.down(); await page.mouse.move(box.x - 200, 500, { steps: 6 }); await page.mouse.up(); await expect.poll(value).toBeLessThan(Number(await edge(page).getAttribute('aria-valuemax'))); await edge(page).dblclick(); await expect.poll(value).toBe(50);
 for (const [name, order] of [['Swap the sides', [titles[0], titles[1]]], [`Open ${titles[1]} alone`, []]] as const) { const button = page.getByRole('button', { name }).first(); await button.focus(); await page.keyboard.press('Enter'); await expect.poll(async () => (await sides(page)).map(one => one!.replace('*', ''))).toEqual([...order]); }
 await expect(page).toHaveURL(`${at}/conversations/${chats[1]}`);
});

test('the search box keeps a pair, lists it by its two pages, opens both with their share, removes it, holds ten, and opens the one that is left of a pair whose other page is gone', async ({ page }) => {
 test.setTimeout(150000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); await page.goto(`${at}/conversations/${chats[2]}`); await drawn.chat(page, 2); await page.goto(`${at}/conversations/${chats[0]}`); await drawn.chat(page); const map = await whiteboard(page, 'Pair map'); const box = page.getByRole('dialog', { name: 'Search' }), search = async (words = '') => { await page.keyboard.press('ControlOrMeta+k'); await expect(box).toBeVisible(); if (words) await page.keyboard.type(words); };
 await search('save this'); await expect(box.getByRole('option', { name: 'Save this pair' })).toHaveCount(0); await page.keyboard.press('Escape'); await page.goto(`${at}/work/whiteboards/${map}`); await drawn.map(page); await besideKey(page, tab(page, `conversations/${chats[0]}`).locator('a')); await shows(page, ['Pair map', `*${titles[0]}`]); await edge(page).press('End'); const share = await edge(page).getAttribute('aria-valuenow');
 await search('save this'); await box.getByRole('option', { name: 'Save this pair' }).click(); await expect(page.locator('.toast')).toContainText('The pair is saved'); await edge(page).dblclick(); await page.goto(`${at}/numbers`); await search(); const pair = box.getByRole('option', { name: `Pair map and ${titles[0]}` }); await expect(pair).toBeVisible(); await page.keyboard.type('pair map'); await expect(pair).toBeVisible(); await pair.click();
 await expect.poll(async () => (await sides(page)).map(one => one!.replace('*', ''))).toEqual(['Pair map', titles[0]]); await expect(edge(page)).toHaveAttribute('aria-valuenow', share!);
 // Ten at the most, and one is removed.
 const key = await page.evaluate(() => Object.keys(localStorage).find(one => localStorage.getItem(one)?.includes('"pairs"'))!); await page.evaluate(({ key, list }) => { const kept = JSON.parse(localStorage.getItem(key)!); kept.pairs = [...kept.pairs, ...list.map(id => ({ left: `conversations/${id}`, right: 'work/kanban?board=default', share: 0.5 }))]; localStorage.setItem(key, JSON.stringify(kept)); }, { key, list: [chats[1], ...Array.from({ length: 8 }, () => randomUUID() as string)] }); await page.reload(); await drawn.map(host(page)); await drawn.chat(guest(page));
 await besideKey(page, tab(page, `conversations/${chats[2]}`).locator('a')); await expect.poll(() => sides(page)).toContain(`*${titles[2]}`); await search('save this'); await box.getByRole('option', { name: 'Save this pair' }).click(); await expect(page.locator('.toast').last()).toContainText('You have 10 saved pairs'); await search('budget and default'); await box.getByRole('button', { name: `Remove the saved pair ${titles[1]} and Default` }).click(); await expect(page.locator('.toast').last()).toContainText('Saved pair removed'); await expect(box.getByRole('option', { name: `${titles[1]} and Default` })).toHaveCount(0); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
 // The whiteboard is deleted: its pair opens the chat alone and says so.
 await page.goto(`${at}/numbers`); await laneRunAsync(`delete from public.whiteboards where id='${map}'`); await page.reload(); await search(titles[0]); await box.getByRole('option', { name: new RegExp(`and ${titles[0]}`) }).first().click(); await expect(page.locator('.toast').last()).toContainText('One page of this pair is not here any more'); await expect(page).toHaveURL(`${at}/conversations/${chats[0]}`); expect(await sides(page)).toEqual([]);
});

test('a side whose page is gone says so, one that could not be loaded offers to try again, and the other goes on working', async ({ page, context }) => {
 test.setTimeout(120000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); const map = await whiteboard(page, 'Gone map'); await page.goto(`${at}/work/whiteboards/${map}`); await drawn.map(page); await page.goto(`${at}/conversations/${chats[0]}`); await drawn.chat(page);
 let fails = true; await context.route(`**/work/whiteboards/${map}`, route => fails && route.request().isNavigationRequest() ? route.abort() : route.continue());
 await besideKey(page, tab(page, `work/whiteboards/${map}`).locator('a')); const failed = page.locator('.side--guest [role="alert"]'); await expect(failed).toContainText('Gone map could not be loaded'); await lettersIn(host(page)).fill('Still working'); await expect(lettersIn(host(page))).toHaveValue('Still working'); fails = false; await failed.getByRole('button', { name: 'Try again' }).click(); await drawn.map(guest(page)); await expect(failed).toHaveCount(0);
 await laneRunAsync(`delete from public.whiteboards where id='${map}'`); await page.reload(); await drawn.chat(page); await expect(guest(page).getByRole('heading', { name: /not found/i })).toBeVisible({ timeout: 20000 }); await lettersIn(host(page)).fill('REPLY It goes on.'); await lettersIn(host(page)).press('Enter'); await expect(host(page).locator('.msg[data-author=agent]').last()).toContainText('It goes on.', { timeout: 20000 });
});

test('a phone has one page, no strip and no "Open beside"; on a touch screen with the room the menu opens beside, and a finger scrolls the list', async ({ browser }) => {
 test.setTimeout(120000); const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); await wide(phone, `conversations/${chats[0]}`, 390); await drawn.chat(phone); await expect(phone.locator('.chat-tabs')).toHaveCount(0); await expect(phone.getByRole('menuitem', { name: 'Open beside' })).toHaveCount(0); expect(await sides(phone)).toEqual([]);
 await phone.getByRole('button', { name: /menu|chats/i }).first().tap().catch(() => {}); await expect(phone.getByText('Open beside')).toHaveCount(0); await phone.close();
 // Enough chats for the list to scroll.
 const many = Array.from({ length: 40 }, () => randomUUID()); many.forEach((id, n) => { fake.settings.sessions.set(`session-${id}`, { profile, messages: [{ role: 'user', content: `Chat ${n}`, timestamp: 1700000000 + n }] }); fake.settings.sessionTitles.set(`${profile}:session-${id}`, `Chat ${n}`); });
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at) values ${many.map(id => `('${id}','${company}','${omar}','${lead}','Lead','session-${id}',now()-interval '1 day',now())`).join(',')}`);
 const touch = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true }); await wide(touch, `conversations/${chats[0]}`); await drawn.chat(touch); await expect(touch.locator('#sb-recent a.thread-item').nth(12)).toBeAttached();
 const list = await touch.evaluateHandle(() => { let at = document.querySelector('#sb-recent'); while (at && !(/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight + 1)) at = at.parentElement; return at!; });
 const row = (await touch.locator('#sb-recent a.thread-item').nth(4).boundingBox())!, client = await touch.context().newCDPSession(touch); const x = row.x + 40, y = row.y + 10; await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); for (let n = 1; n <= 10; n++) await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + n, y: y - n * 15 }] }); await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
 await expect.poll(() => list.evaluate(node => (node as Element).scrollTop)).toBeGreaterThan(50); await expect(touch.locator('.side-drop')).toHaveCount(0); expect(await sides(touch)).toEqual([]); await expect(touch).toHaveURL(`${at}/conversations/${chats[0]}`);
 await list.evaluate(node => { (node as Element).scrollTop = 0; }); await chatRow(touch, 1).locator('xpath=ancestor::*[.//button][1]').locator('.thread-more').tap(); await touch.getByRole('menuitem', { name: 'Open beside' }).tap(); await shows(touch, [titles[0], `*${titles[1]}`]); await touch.close();
});
