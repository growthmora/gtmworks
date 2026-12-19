import { test, expect, type Page, type Route } from './fresh-seed';
import { signIn } from './sign-in';

// #3226: an act waits until the control it acts on is wired, with nothing in the spec asking for it (tests/wired.ts). The
// server draws a control before the page's scripts give it its handler, and a press in between was lost: a Settings ›
// Models row's head stayed closed (#2720, #3271, #3275) and a Plan board top-bar button opened no menu (#3091). Each spec
// that met it gained a wait of its own; this one holds the page's scripts on purpose, presses as soon as the control
// shows, and lets the scripts go only once the press is under way: the press waits for them and takes effect. Before the
// wait was every act's own, the press landed on the bare control and was lost.
const company = '/c/rs-learning';
const addon = `${company}/plan/addon`;

/** Holds every request `match` names until `release` is called, then lets each go on. */
async function hold(page: Page, match: RegExp | string) {
  let release = () => {};
  const arrived = new Promise<void>(resolve => { release = resolve; });
  await page.route(match, async (route: Route) => { await arrived; await route.continue(); });
  return release;
}

test('a Settings › Models row\'s head clicked as the page shows, before its scripts arrive, opens the row', async ({ page }) => {
  await signIn(page, 'omar@example.com', `${company}/home`);
  // The page's scripts only: Turbopack writes its stylesheets beside them, and a held stylesheet holds every frame (#2886).
  const release = await hold(page, /\/_next\/static\/chunks\/[^?]*\.js(\?|$)/);
  await page.goto(`${company}/settings?section=models`, { waitUntil: 'commit' });
  const head = page.locator('#md-effort-head');
  await expect(head).toBeVisible();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(head, 'the page\'s scripts are held, so the head has no handler yet').not.toBeWired();
  const clicked = head.click();
  release();
  await clicked;
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#md-effort-body')).toBeVisible();
});

test('a Plan board top-bar menu pressed as the board shows, before its menus\' module arrives, opens', async ({ page }) => {
  await signIn(page, 'reviewer@example.com', `${company}/home`);
  const made = await page.request.post(`${addon}/api/boards`, { data: { name: 'Pressed early', visibility: 'company' } });
  expect(made.ok(), await made.text()).toBe(true);
  const board = (await made.json()).id as string;
  // page/menus.js wires the top bar's buttons. The page asks for no module by its own name since its modules were bundled
  // (#3452): menus.js is written into the chunk built/common.js (addons/plan-board/assets.mjs), which the board's script
  // imports, so holding that chunk holds the menus and every module after them. A hold on page/menus.js held nothing,
  // and the check below passed only when it ran before the page's scripts had (#3673).
  // The board is opened on its own, out of gtmworks's frame: inside the Work page gtmworks's head stands for the board's
  // top bar, which is not drawn there (#3702), and the Add-on's own top bar is the one its menus wire.
  const release = await hold(page, /\/built\/common\.js(\?|$)/);
  await page.goto(`${addon}/b/${board}`, { waitUntil: 'commit' });
  const inner = page;
  await expect(inner.locator('#board-name')).toHaveText('Pressed early');
  const account = inner.locator('#tb-account');
  await expect(account).toBeVisible();
  await expect(account, 'the menus\' module is held, so the button has no handler yet').not.toBeWired();
  const pressed = account.click();
  release();
  await pressed;
  await expect(account).toHaveAttribute('aria-expanded', 'true');
  await expect(inner.locator('#menu-pop')).toBeVisible();
});
