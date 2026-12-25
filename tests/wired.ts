import { expect as baseExpect, type BrowserContext, type ElementHandle, type Frame, type Locator, type Page } from '@playwright/test';
import { pressed, whereMeasuredIsNow } from './at-rest';

// A click, a press or typing on a control the server drew does nothing before the page's scripts have wired it: the press
// is lost and the test fails one run in many (#1418, #2720, #3091, #3271, #3275). Each of those was fixed by one more wait
// a spec had to remember; this file makes the wait every act's own (#3226), so a spec that knows nothing of hydration acts
// only on a wired control. It is the one place that knows how a page says so:
//
// - The page's root element is drawn `data-wired="false"`, and the page's scripts set it to `true` once its first draw has
//   its handlers: the app's root layout (lib/wired.tsx) and the Plan board's last module (addons/plan-board/public/page/
//   wired.js). A page that never draws it (a static page, a card's embed) has no scripts to wait for.
// - React leaves its props on each element it hydrates (`__reactProps$…`), and a part the server streamed in after the
//   first draw hydrates on its own, inside its Suspense boundary's comments: an element waits for its own props, or, when
//   React does not draw it (raw HTML, a library's node, one a script added), for the element React holds it in, unless
//   it lies in a boundary React has not hydrated yet.
//
// Every act a test takes through a locator, a page or a frame (click, dblclick, tap, check, uncheck, hover, focus, fill,
// press, type and pressSequentially, selectOption, setInputFiles, dispatchEvent, dragTo) waits for its target first,
// within the act's own time limit; the page's keyboard waits for the element that has the focus, and its mouse for the
// element under the pointer. Playwright's `force` acts at once, as it skips the act's other checks. A spec whose subject
// is a press made before the page is wired (its scripts held on purpose) says so with `test.use({ actBeforeWired: true })`
// (tests/offline-browser.ts), and waits for the page itself with `expect(locator).toBeWired()`.
//
// Every browser spec uses the guarded test (tests/offline.test.mjs), whose browser installs this on each context it opens.

type Wiring = 'wired' | 'unwired' | 'none';

/**
 * Runs in the page, so it holds nothing from this file: whether each element has its handlers, waiting for them until
 * `within` ms passed. React's mark is a property, not an attribute, so no change in the page tells when it comes: it is
 * read again at each frame the page draws, and the deadline is one the runtime keeps.
 */
const untilWired = (found: Node | Element[] | null, within: number) => new Promise<Wiring>(resolve => {
  const elements = (Array.isArray(found) ? found : found ? [found] : []).filter((node): node is Element => node.nodeType === Node.ELEMENT_NODE);
  if (!elements.length) return resolve('none');
  const wired = (element: Element) => {
    if (element.ownerDocument.documentElement.getAttribute('data-wired') === 'false') return false;
    // `top` is the child, on the way up, of the nearest element React holds.
    let top: Element = element;
    for (let node: Element | null = element; node; top = node, node = node.parentElement) {
      if (!Object.getOwnPropertyNames(node).some(name => name.startsWith('__reactProps$'))) continue;
      if (node === element) return true;
      // Under an element React holds, a server-drawn part it has not hydrated yet lies inside a boundary it has not
      // reached: between the boundary's opening comment (`<!--$-->`, `<!--$?-->`, `<!--$!-->`; `<!--&-->` for an
      // Activity) and its closing one (`<!--/$-->`, `<!--/&-->`). Anything else there is no element React draws: raw
      // HTML, a library's own node, or one a script added, wired with the element that holds it.
      let depth = 0;
      for (let sibling = top.previousSibling; sibling; sibling = sibling.previousSibling) {
        if (sibling.nodeType !== Node.COMMENT_NODE) continue;
        const data = (sibling as Comment).data;
        if (data === '/$' || data === '/&') depth++;
        else if (data.startsWith('$') || data === '&') { if (depth === 0) return false; depth--; }
      }
      return true;
    }
    // No element React holds: not a React page, or one the root element already said is wired.
    return true;
  };
  const over = AbortSignal.timeout(within);
  over.addEventListener('abort', () => resolve(elements.every(wired) ? 'wired' : 'unwired'));
  const look = () => {
    if (elements.every(wired)) return resolve('wired');
    if (over.aborted || elements.some(element => !element.isConnected)) return resolve('unwired');
    requestAnimationFrame(look);
  };
  look();
});

/** How long the page waits for one read before the target is found again: a control a streamed part swaps in is followed. */
const lookFor = 1000;
// An act's deadline from its time limit, where 0 is none (Infinity).
const deadlineOf = (timeout: number) => (timeout ? Date.now() + timeout : Infinity);
// The time limit an act with none of its own has: its page's default, else its context's, as Playwright reads it. This
// configuration sets no actionTimeout, so with neither set it has none, and waits up to the test's own limit.
const pageLimits = new WeakMap<Page, number>();
const contextLimits = new WeakMap<BrowserContext, number>();
const limitOf = (page: Page) => pageLimits.get(page) ?? contextLimits.get(page.context()) ?? 0;
/** What is left of a deadline as a Playwright time limit, where 0 is none. */
const leftOf = (until: number) => (until === Infinity ? 0 : Math.max(1, until - Date.now()));
// A target read while its page navigates is read again in the page that follows.
const navigated = (error: unknown) => /context was destroyed|Cannot find context|navigat/i.test(String((error as Error)?.message ?? error));
const never = (what: string, until: number) => new Error(`${what} was never wired: the page's scripts never gave it its handlers within ${until === Infinity ? 'the test\'s time limit' : 'the act\'s time limit'} (tests/wired.ts)`);

/** Waits until every element the locator finds is wired, finding them again as the page swaps them. */
async function locatorWired(target: Locator, until: number) {
  for (;;) {
    if (Date.now() >= until) throw never(String(target), until);
    await target.first().waitFor({ state: 'attached', timeout: leftOf(until) });
    const state = await target.evaluateAll(untilWired, Math.min(lookFor, leftOf(until) || lookFor)).catch(error => {
      if (navigated(error)) return 'unwired' as const;
      throw error;
    });
    if (state === 'wired') return;
  }
}

/** Waits until the element `find` reads is wired; nothing to wait for when it reads none. */
async function handleWired(what: string, find: () => Promise<ElementHandle | null>, until: number) {
  for (;;) {
    if (Date.now() >= until) throw never(what, until);
    const element = await find().catch(error => { if (navigated(error)) return undefined; throw error; });
    if (element === null) return;
    // A navigation cut the read short; the next read waits for the new document's context, so it reads again at once.
    if (element === undefined) continue;
    const state = await element.evaluate(untilWired, lookFor).catch(error => { if (navigated(error)) return 'unwired' as const; throw error; });
    await element.dispose().catch(() => {});
    if (state !== 'unwired') return;
  }
}

/** The element under a point of the page, inside the frame it shows when that is a frame. */
async function elementAt(page: Page, x: number, y: number) {
  let frame = page.mainFrame();
  for (;;) {
    const handle = await frame.evaluateHandle(([px, py]) => document.elementFromPoint(px, py), [x, y]);
    const element = handle.asElement();
    if (!element) { await handle.dispose(); return null; }
    const inner = await element.contentFrame();
    if (!inner) return element;
    const [left, top] = await element.evaluate(node => { const box = node.getBoundingClientRect(); return [box.left + node.clientLeft, box.top + node.clientTop]; });
    await element.dispose();
    x -= left; y -= top; frame = inner;
  }
}

/** The element the keyboard types into: the focused one, inside the frame that holds the focus. */
async function focused(page: Page) {
  let frame = page.mainFrame();
  for (;;) {
    const handle = await frame.evaluateHandle(() => document.activeElement);
    const element = handle.asElement();
    if (!element) { await handle.dispose(); return null; }
    const inner = await element.contentFrame();
    if (!inner) return element;
    await element.dispose();
    frame = inner;
  }
}

// Where each page's pointer is, when an act of this file's own moved it last: a locator's click, hover or drag moves it
// to a place this file does not know, so `mouse.down()` after one makes no wait of its own (that act waited already).
const pointers = new WeakMap<Page, { x: number, y: number } | null>();
const moving = new Set(['click', 'dblclick', 'tap', 'check', 'uncheck', 'hover', 'dragAndDrop']);

// A spec whose subject is a press before the page is wired turns the wait off for its tests (tests/offline-browser.ts).
let atOnce = false;
export function actBeforeWired(on: boolean) { atOnce = on; }

type ActOptions = { timeout?: number, force?: boolean } | undefined;
/** Waits for the targets of an act, and gives the act what is left of its time limit. */
async function beforeAct(frame: Frame, act: string, selectors: string[], options: ActOptions) {
  if (moving.has(act)) pointers.set(frame.page(), null);
  if (atOnce || options?.force) return options;
  // One deadline for the wait and the act: the act's own limit, or the one its page gives it.
  const until = deadlineOf(options?.timeout ?? limitOf(frame.page()));
  for (const selector of selectors) await locatorWired(frame.locator(selector), until);
  return until === Infinity ? options : { ...options, timeout: leftOf(until) };
}

// Each act of a frame, with the place of its options among the arguments after its selector. A locator's act and a page's
// are both a frame's: `locator.click()` is `frame.click(selector)`.
const acts = { click: 0, dblclick: 0, tap: 0, check: 0, uncheck: 0, hover: 0, focus: 0, fill: 1, press: 1, type: 1, selectOption: 1, setInputFiles: 1, dispatchEvent: 2 } as const;
const installed = Symbol('acts wait until wired');
type Act = (this: Frame, ...args: unknown[]) => Promise<unknown>;

function waitInFrames(frame: Frame) {
  const prototype = Object.getPrototypeOf(frame) as Record<string | symbol, unknown>;
  if (prototype[installed]) return;
  for (const [name, at] of Object.entries(acts)) {
    const act = prototype[name] as Act;
    if (typeof act !== 'function') throw new Error(`Playwright's Frame has no ${name}() to wait before (tests/wired.ts)`);
    prototype[name] = async function (this: Frame, selector: string, ...rest: unknown[]) {
      const options = await beforeAct(this, name, [selector], rest[at] as ActOptions);
      if (options !== rest[at]) rest[at] = options;
      return act.call(this, selector, ...rest);
    };
  }
  const drag = prototype.dragAndDrop as Act;
  if (typeof drag !== 'function') throw new Error('Playwright\'s Frame has no dragAndDrop() to wait before (tests/wired.ts)');
  prototype.dragAndDrop = async function (this: Frame, source: string, target: string, options?: ActOptions) {
    return drag.call(this, source, target, await beforeAct(this, 'dragAndDrop', [source, target], options));
  };
  {
    const expects = prototype._expect as (this: Frame, expression: string, options: Record<string, unknown>) => Promise<{ matches: boolean }>;
    if (typeof expects !== 'function') throw new Error('no _expect');
    prototype._expect = async function (this: Frame, expression: string, options: Record<string, unknown>) {
      const at = new Error().stack ?? '';
      const answer = await expects.call(this, expression, options);
      const not = !!options.isNot, gone = (expression === 'to.have.count' && options.expectedNumber === 0 && !not) || (expression === 'to.be.hidden' && !not) || (expression === 'to.be.visible' && not) || (expression === 'to.be.attached' && not) || (expression === 'to.be.detached' && !not);
      if (gone && answer.matches !== not) {
        await new Promise(done => setTimeout(done, 800));
        const again = await expects.call(this, expression, { ...options, timeout: 1 }).then(one => one.matches !== not, () => null);
        const line = /tests\/[\w./-]+\.spec\.ts:\d+/.exec(at)?.[0] ?? at.split('\n').slice(2, 9).join(' < ');
if (again !== true) console.log(`ABSENT ${again === false ? 'BACK' : 'LOST'} | ${line} | ${expression} | ${String(options.selector).slice(0, 200)}`);
      }
      return answer;
    };
  }
  prototype[installed] = true;
}

function waitOnPage(page: Page) {
  waitInFrames(page.mainFrame());
  const pageDefault = page.setDefaultTimeout.bind(page);
  page.setDefaultTimeout = timeout => { pageLimits.set(page, timeout); pageDefault(timeout); };
  const { keyboard, mouse } = page;
  for (const name of ['down', 'press', 'type', 'insertText'] as const) {
    const act = keyboard[name].bind(keyboard) as (...args: unknown[]) => Promise<void>;
    (keyboard as unknown as Record<string, unknown>)[name] = async (...args: unknown[]) => {
      if (!atOnce) await handleWired('the focused element', () => focused(page), deadlineOf(limitOf(page)));
      return act(...args);
    };
  }
  // Where the pointer is: a press with no place of its own (`mouse.down()`) is made there.
  pointers.set(page, { x: 0, y: 0 });
  const move = mouse.move.bind(mouse);
  mouse.move = async (x, y, options) => { pointers.set(page, { x, y }); return move(x, y, options); };
  const down = mouse.down.bind(mouse);
  mouse.down = async options => {
    const pointer = pointers.get(page);
    if (!atOnce && pointer) await handleWired(`the element at ${pointer.x}, ${pointer.y}`, () => elementAt(page, pointer.x, pointer.y), deadlineOf(limitOf(page)));
    // What was measured there may have moved since (tests/at-rest.ts, #4772): the pointer goes to it, then presses.
    const there = pointer && await whereMeasuredIsNow(page, pointer);
    if (there && there !== pointer) await mouse.move(there.x, there.y);
    return down(options);
  };
  const up = mouse.up.bind(mouse);
  mouse.up = async options => { pressed(page); return up(options); };
  for (const name of ['click', 'dblclick'] as const) {
    const act = mouse[name].bind(mouse);
    mouse[name] = async (x: number, y: number, options?: Parameters<typeof act>[2]) => {
      if (!atOnce) await handleWired(`the element at ${x}, ${y}`, () => elementAt(page, x, y), deadlineOf(limitOf(page)));
      const there = await whereMeasuredIsNow(page, { x, y });
      pressed(page);
      pointers.set(page, there);
      return act(there.x, there.y, options);
    };
  }
}

/** Makes every act on the context's pages wait until its target is wired (tests/offline-browser.ts calls it for each context). */
export function actWhenWired(context: BrowserContext) {
  const contextDefault = context.setDefaultTimeout.bind(context);
  context.setDefaultTimeout = timeout => { contextLimits.set(context, timeout); contextDefault(timeout); };
  context.on('page', waitOnPage);
  context.pages().forEach(waitOnPage);
}

/**
 * `expect(locator).toBeWired()`: every element the locator finds has its handlers, waited for within `timeout` (the test's
 * own limit when none is given). For a spec whose subject is the page's wiring; any other spec's acts wait for it already.
 * `.not.toBeWired()` reads it once, as it is now, and passes only on an element found and not wired yet.
 */
export const expect = baseExpect.extend({
  async toBeWired(target: Locator, options: { timeout?: number } = {}) {
    const name = 'toBeWired';
    if (this.isNot) {
      const state = await target.evaluateAll(untilWired, 0);
      // A locator that finds nothing is not a control waiting for its handlers: `.not` fails on it too.
      return { name, pass: state !== 'unwired', message: () => `${target} is ${state === 'wired' ? 'wired' : state === 'none' ? 'not on the page' : 'not wired yet'} (tests/wired.ts)` };
    }
    try {
      await locatorWired(target, deadlineOf(options.timeout ?? 0));
      return { name, pass: true, message: () => `${target} is wired (tests/wired.ts)` };
    } catch (error) {
      return { name, pass: false, message: () => String((error as Error).message) };
    }
  },
});
