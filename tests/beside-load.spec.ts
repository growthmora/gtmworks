import { test, expect, type Page } from './fresh-seed';
import { at, besideKey, besideSeed, chats, drawn, guest, guestSide, host, lead, lettersIn, planBoard, shows, tab, tabbed, whiteboard, wide, type Fake } from './beside-pages';

// #5172 (ADR 0094): what a second page costs, over the real app: what is about the window is asked once, each page adds only what it
// follows itself, a closed side gives everything back, and a board stays quick to drag while an answer is written beside it. The
// figures are printed, as the pull request gives them; the ticket's own limits (ready within 1.25 times, 50 frames a second) were measured on
// one quiet machine, and what is checked here leaves a shared runner room.
let fake: Fake;
test.describe.configure({ mode: 'default' });
test.beforeAll(async ({}, testInfo) => { fake = await besideSeed(testInfo); });
test.afterEach(() => { fake.settings.livePace = 10; });
test.afterAll(async () => { await fake?.close(); });

/** What a window holds open and asks again, from here on: its requests on their way for over two seconds, which no plain read is, its
 * sockets, and each path with how often it is asked. `go` opens another page: Chromium drops what the page before had open without a word. */
function watch(page: Page) {
 const out = new Map<object, { path: string, since: number }>(), sockets = new Set<object>(); let asked: string[] = []; const path = (url: string) => new URL(url).pathname;
 page.on('request', one => { out.set(one, { path: path(one.url()), since: Date.now() }); asked.push(path(one.url())); }); page.on('requestfinished', one => { out.delete(one); }); page.on('requestfailed', one => { out.delete(one); });
 page.on('websocket', one => { sockets.add(one); one.on('close', () => sockets.delete(one)); });
 const polls = () => asked.filter(one => one === '/api/sidebar').length;
 return {
  go: (address: string) => { out.clear(); sockets.clear(); return page.goto(address); },
  open: () => [...out.values()].filter(one => one.path !== '/api/sidebar' && Date.now() - one.since > 2000).map(one => one.path).sort(), sockets: () => sockets.size,
  /** Over three polls of the side panel, once the first reads are over. */
  async over() { asked = []; await expect.poll(polls, { timeout: 40000 }).toBeGreaterThanOrEqual(1); asked = []; await expect.poll(polls, { timeout: 40000 }).toBeGreaterThanOrEqual(3); const counts: Record<string, number> = {}; for (const one of asked) counts[one] = (counts[one] ?? 0) + 1; return counts; },
 };
}
/** What the page's JavaScript holds once what nobody holds is let go of, in MB: of the window and every frame in it. */
async function held(page: Page) {
 const session = await page.context().newCDPSession(page); await session.send('Performance.enable'); for (let n = 0; n < 3; n++) await session.send('HeapProfiler.collectGarbage');
 const { metrics } = await session.send('Performance.getMetrics'); await session.detach(); return metrics.find(one => one.name === 'JSHeapUsedSize')!.value / 1024 / 1024;
}
const median = (all: number[]) => [...all].sort((one, other) => one - other)[Math.floor(all.length / 2)];

test('with two pages what is about the window is asked once and each adds only what it follows, and a closed side gives its streams back', async ({ page }) => {
 test.setTimeout(180000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); const map = await whiteboard(page, 'Load map'); const seen = watch(page);
 await seen.go(`${at}/work/whiteboards/${map}`); await drawn.map(page); const board = { asked: await seen.over(), open: seen.open(), sockets: seen.sockets() };
 await seen.go(`${at}/conversations/${chats[0]}`); await drawn.chat(page); const chat = { asked: await seen.over(), open: seen.open(), sockets: seen.sockets() };
 await besideKey(page, tab(page, `work/whiteboards/${map}`).locator('a')); await drawn.map(guest(page)); const both = { asked: await seen.over(), open: seen.open(), sockets: seen.sockets() };
 console.log(`a chat alone ${JSON.stringify(chat)}\na whiteboard alone ${JSON.stringify(board)}\nthe two ${JSON.stringify(both)}`);
 expect(both.asked['/api/sidebar'], 'the side panel\'s poll is the window\'s').toBeLessThanOrEqual(chat.asked['/api/sidebar'] + 1);
 for (const [path, times] of Object.entries(both.asked)) expect(times, path).toBeLessThanOrEqual(Math.max(chat.asked[path] ?? 0, 0) + (path === '/api/sidebar' ? 0 : board.asked[path] ?? 0) + 1);
 // What the two follow is what each follows alone; what both would follow of the window's is followed once.
 const more = (open: string[], than: string[]) => { const left = [...than]; return open.filter(one => { const at = left.indexOf(one); if (at >= 0) left.splice(at, 1); return at < 0; }); };
 expect(more(both.open, [...chat.open, ...board.open])).toEqual([]);
 expect(both.sockets).toBeLessThanOrEqual(chat.sockets + board.sockets);
 await page.getByRole('button', { name: 'Close the side of Load map' }).click(); await shows(page, []); await expect.poll(() => ({ open: more(seen.open(), chat.open), sockets: Math.max(0, seen.sockets() - chat.sockets) }), { timeout: 3000 }).toEqual({ open: [], sockets: 0 });
});

test('opened and closed twenty times, the window holds no more than it did', async ({ page }) => {
 test.setTimeout(240000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); const board = await planBoard(page, 'Load plan', ['A card']); const map = await whiteboard(page, 'Many times'); for (const one of [`plan/b/${board.id}`, `work/whiteboards/${map}`, `conversations/${chats[0]}`]) await tabbed(page, one); await drawn.chat(page);
 const gone = page.locator('.side--guest'); const turn = async (n: number) => { const one = n % 2 ? `plan/b/${board.id}` : `work/whiteboards/${map}`; await besideKey(page, tab(page, one).locator('a')); await (n % 2 ? drawn.plan(guest(page), board.id) : drawn.map(guest(page))); await page.getByRole('button', { name: /^Close the side of/ }).last().click(); await expect(gone).toHaveCount(0); };
 // The first of each brings its code, which the window keeps for the next.
 const before = await held(page); await turn(0); await turn(1); const once = await held(page); await turn(0); await turn(1); const again = await held(page); const each: number[] = []; for (let n = 2; n < 22; n++) { await turn(n); if (n % 5 === 1) each.push(await held(page)); }
 console.log(`held before ${before.toFixed(1)} MB, after one of each ${once.toFixed(2)} MB, after the next ${again.toFixed(2)} MB, then every five ${each.map(one => one.toFixed(2)).join(', ')} MB`);
 // Each reading against one before it, in MB (#5925): the window goes on filling its caches for about ten turns, so a share of what it held after the first says
 // nothing of a side. A side kept costs it 3 to 9 MB; ten turns past the tenth add 0.1 to 0.2, which is V8 compiling what runs often, Playwright's own code in the page too.
 const room = 1, [, tenth, , twentieth] = each; expect(again - once, 'a side closed').toBeLessThanOrEqual(room); expect(twentieth - tenth, 'the last ten of the twenty').toBeLessThanOrEqual(room);
});

test('the page beside is ready about as soon as the same page alone', async ({ page }) => {
 test.setTimeout(240000); await wide(page, `conversations/${chats[0]}`); await drawn.chat(page); const map = await whiteboard(page, 'Quick map'); const board = await planBoard(page, 'Quick plan', ['A card']);
 const pages = [[`work/whiteboards/${map}`, '.wb-flow[data-ready]'], [`plan/b/${board.id}`, `main#board[data-board="${board.id}"] .card`], [`conversations/${chats[1]}`, '.msg[data-author=agent]']] as const;
 for (const [address] of pages) await tabbed(page, address);
 // Both by the page's own clock: from the address asked for, or the key pressed, to the frame in which what it shows can be used.
 await page.addInitScript(() => {
  const at = window as unknown as { ready: (what: string, beside: boolean) => Promise<number>, pressed: number }; if (window !== window.top) return; addEventListener('keydown', () => { at.pressed = performance.now(); }, true);
  at.ready = (what, beside) => new Promise(done => { const look = () => { let doc: Document | null | undefined = beside ? document.querySelector<HTMLIFrameElement>('iframe[name="gw-side"]')?.contentDocument : document; const wired = doc?.documentElement?.dataset.wired === 'true'; if (what.startsWith('main#board')) doc = doc?.querySelector<HTMLIFrameElement>('iframe[name="gw-plan"]')?.contentDocument; if (wired && doc?.querySelector(what)) done(performance.now() - (beside ? at.pressed : 0)); else requestAnimationFrame(look); }; look(); });
 });
 const ready = (what: string, beside: boolean) => page.evaluate(([what, beside]) => (window as unknown as { ready: (what: string, beside: boolean) => Promise<number> }).ready(what, beside), [what, beside] as const);
 // One kind's figure swings with the runner's other work; the three together do not.
 const all = { alone: 0, beside: 0 };
 for (const [address, what] of pages) {
  const alone: number[] = [], beside: number[] = [];
  for (let n = 0; n < 7; n++) {
   await page.goto(`${at}/${address}`, { waitUntil: 'commit' }); alone.push(Math.round(await ready(what, false)));
   await page.goto(`${at}/conversations/${chats[0]}`); await drawn.chat(page); await besideKey(page, tab(page, address).locator('a')); beside.push(Math.round(await ready(what, true))); await page.getByRole('button', { name: /^Close the side of/ }).last().click(); await expect(guestSide(page)).toHaveCount(0);
  }
  console.log(`${address.split('/').slice(0, 2).join('/')}: alone ${alone.join(', ')} ms, beside ${beside.join(', ')} ms: ${(median(beside) / median(alone)).toFixed(2)}`); expect.soft(median(beside), address).toBeLessThanOrEqual(median(alone) * 3); all.alone += median(alone); all.beside += median(beside);
 }
 expect(all.beside, 'the three together').toBeLessThanOrEqual(all.alone * 2);
});

test('a node of a board of 200 is dragged smoothly while an answer is written beside it', async ({ page }) => {
 test.setTimeout(120000); await wide(page, `team/${lead}`); await drawn.team(page); const map = await whiteboard(page, 'Big map', Array.from({ length: 199 }, (_, n) => `Node ${n}`)); await tabbed(page, `work/whiteboards/${map}`); await drawn.map(page); await page.goto(`${at}/team/${lead}`); await drawn.team(page); await besideKey(page, tab(page, `work/whiteboards/${map}`).locator('a')); await drawn.map(guest(page));
 const were = fake.settings.reply; fake.settings.reply = () => Array.from({ length: 300 }, (_, n) => `word${n}`).join(' '); fake.settings.livePace = 40; await lettersIn(host(page)).fill('All of it'); await lettersIn(host(page)).press('Enter'); await expect(host(page).locator('.msg[data-author=agent] .bubble').last()).toContainText('word2', { timeout: 20000 });
 const node = guest(page).locator('.wb-node').filter({ hasText: /^Node/ }).first(); const box = (await node.boundingBox())!; const x = box.x + box.width / 2, y = box.y + box.height / 2;
 await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 10, y + 10, { steps: 3 });
 const frames = page.evaluate(() => new Promise<number[]>(done => { const gaps: number[] = []; let last = performance.now(); const until = last + 3000; const look = (now: number) => { gaps.push(now - last); last = now; if (now < until) requestAnimationFrame(look); else done(gaps.slice(1)); }; requestAnimationFrame(look); }));
 let over = false; void frames.then(() => { over = true; }); for (let n = 0; !over; n++) await page.mouse.move(x + 40 + 60 * Math.sin(n / 12), y + 40 + 40 * Math.cos(n / 12)); const gaps = await frames; await page.mouse.up(); fake.settings.reply = were;
 const rate = 1000 / (gaps.reduce((sum, one) => sum + one, 0) / gaps.length); console.log(`${gaps.length} frames, ${rate.toFixed(1)} a second, the longest ${Math.max(...gaps).toFixed(0)} ms`); expect(rate).toBeGreaterThanOrEqual(30);
});
