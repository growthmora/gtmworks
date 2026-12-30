import type { BrowserContext, ElementHandle, Locator, Page } from '@playwright/test';

// A measure is taken in one step of an element that has stopped (#4772). A test finds an element, then reads its box: while
// it rises, slides or is drawn anew between the two, the box read is of a moment nobody chose, a fraction of a pixel or a
// whole menu off, or there is none (`Cannot read properties of null (reading 'x')`). `motionEnded` (tests/settled.ts) was
// one wait more a spec had to remember before each measure, and of about 330 measures most did not. This file makes the
// wait every measure's own, as tests/wired.ts makes the wait for a control's handlers every act's, so a spec that knows
// nothing of motion measures only what has stopped:
//
// - `locator.boundingBox()`, and a `locator.evaluate(…)` or `evaluateAll(…)` whose function reads a place or a size, first
//   wait until the element is at rest: no finite animation that can move it runs on it or on what holds it (its frame's
//   own element in the page around it too), and its box is the same in two frames running. An endless animation (a breath, a spinner) is none it waits for.
// - An element that is redrawn meanwhile is found again, by the locator, never measured after it left the page.
// - A box is given to a hundredth of a pixel, so 43.99998 px of a 44 px button is 44 (#4362).
//
// An element that never comes to rest fails the measure, naming it and what still moves. A spec whose subject is the motion
// itself (a place read mid-way) says so with `test.use({ measureInMotion: true })` (tests/offline-browser.ts), and one step of a
// spec that follows what moves with `midway(…)`.

/** The longest an element may take to come to rest, in milliseconds: the longest motion of the design system is under one second. */
const patience = 10_000;
// Kept in the page: read as text by Playwright, it holds nothing from this file. It resolves with the element's rest, with
// `gone` when it left the page, or with what still moves when the time is up.
type Rest = { rest: true } | { gone: true } | { moving: string[] };
const untilAtRest = (element: Element, within: number) => new Promise<Rest>(resolve => {
  // What these change is a look, never a place.
  const looks = new Set(['opacity', 'color', 'backgroundColor', 'borderColor', 'boxShadow', 'outlineColor', 'fill', 'stroke', 'strokeDashoffset', 'filter', 'backdropFilter', 'visibility', 'offset', 'computedOffset', 'easing', 'composite']);
  const places = (animation: Animation) => ((animation.effect as KeyframeEffect | null)?.getKeyframes?.() ?? []).some(frame => Object.keys(frame).some(name => !looks.has(name)));
  const moving = () => {
    const found: Animation[] = [];
    for (let node: Element | null = element; node; node = node.parentElement ?? (node.getRootNode() as ShadowRoot).host ?? null) {
      for (const animation of node.getAnimations()) if ((animation.playState === 'running' || animation.pending) && Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity) && places(animation)) found.push(animation);
    }
    return found;
  };
  const named = (animation: Animation) => animation instanceof CSSAnimation ? animation.animationName : animation instanceof CSSTransition ? `transition ${animation.transitionProperty}` : animation.id || 'a script animation';
  // The browser's own frame, kept before any script of the page or a test's fake clock takes its place (`measureAtRest`).
  const own = (window as unknown as { [kept: symbol]: typeof requestAnimationFrame | undefined })[Symbol.for('gtmworks: the browser\'s own frame')] ?? requestAnimationFrame.bind(window);
  // Two of them: what the page moves in a frame of its own, asked for after this one, has moved by the second.
  const frame = () => new Promise<void>(next => { own(() => own(() => next())); });
  const place = () => { const { x, y, width, height } = element.getBoundingClientRect(); return [x, y, width, height]; };
  let over = false;
  AbortSignal.timeout(within).addEventListener('abort', () => { over = true; const still = moving().map(named); resolve({ moving: still.length ? still : ['its place'] }); });
  void (async () => {
    while (!over) {
      if (!element.isConnected) return resolve({ gone: true });
      const animations = moving();
      // A cancelled animation rejects `finished`: it has ended too.
      if (animations.length) { await Promise.all(animations.map(animation => animation.finished.catch(() => {}))); continue; }
      const before = place();
      await frame();
      if (element.isConnected && !moving().length && place().every((value, at) => Math.abs(value - before[at]) < 0.01)) return resolve({ rest: true });
    }
  })();
});

type Handle = ElementHandle<Element>;
const navigated = (error: unknown) => /context was destroyed|Cannot find context|navigat|Execution context/i.test(String((error as Error)?.message ?? error));
/** Waits until the element is at rest, and the frames it is shown in; false when it left the page meanwhile. */
async function atRest(what: string, element: Handle, until: number): Promise<boolean> {
  let held: Handle | null = element;
  while (held) {
    const rest: Rest = await held.evaluate(untilAtRest, Math.max(1, until - Date.now())).catch(error => { if (navigated(error)) return { gone: true as const }; throw error; });
    if ('gone' in rest) return false;
    if ('moving' in rest) throw new Error(`${what} never came to rest to be measured: ${rest.moving.map(one => `"${one}"`).join(', ')} still moved it after ${patience} ms (tests/at-rest.ts)`);
    const frame = await held.ownerFrame();
    held = frame?.parentFrame() ? await frame.frameElement() as Handle : null;
  }
  return true;
}

let inMotion = false;
/** A spec whose subject is the motion turns the wait off for its tests (tests/offline-browser.ts). */
export function measureInMotion(on: boolean) { inMotion = on; }
/** One step that measures what is moving now, on purpose: a finger that follows a card while the board scrolls under it. */
export async function midway<T>(step: () => Promise<T>): Promise<T> {
  const before = inMotion;
  inMotion = true;
  try { return await step(); } finally { inMotion = before; }
}

// What each page's test measured since the pointer was last let go, for the press that is made there (`whereMeasuredIsNow`).
type Box = { x: number, y: number, width: number, height: number };
const measured = new WeakMap<Page, { what: Locator, box: Box }[]>();
/** The pointer was let go: what was measured before is no place to press any more (tests/wired.ts). */
export function pressed(page: Page) { measured.delete(page); }

/**
 * Where a press at a point goes now: the point itself, or, when it lies on something the test measured (`boundingBox()`)
 * that has moved since, the same place on it where it stands now. A test's pointer goes to a place it measured a moment
 * before, and a board drawn anew in between puts the card elsewhere: the press then lands on what is under the old
 * place, and the test says that a drag was lost (#4772). A person's hand follows the card.
 */
export async function whereMeasuredIsNow(page: Page, point: { x: number, y: number }): Promise<{ x: number, y: number }> {
  if (inMotion) return point;
  // The smallest thing measured there is the one meant: a card, not the board that holds it, which was measured too.
  const held = (measured.get(page) ?? []).filter(({ box }) => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height)
    .sort((one, other) => one.box.width * one.box.height - other.box.width * other.box.height)[0];
  if (!held) return point;
  const inside = (at: number, size: number) => Math.min(Math.max(at, 1), Math.max(size - 1, 1));
  const place = (box: Box) => Math.abs(box.x - held.box.x) < 1 && Math.abs(box.y - held.box.y) < 1 ? point
    : { x: box.x + inside(point.x - held.box.x, box.width), y: box.y + inside(point.y - held.box.y, box.height) };
  for (const until = Date.now() + patience; ;) {
    const [element, another] = await held.what.elementHandles();
    if (!element || another) return point;
    try {
      let now = await element.boundingBox();
      if (now && place(now) !== point) now = await held.what.boundingBox();
      // Its list may cut it off there (a card scrolled to, and then the window made larger): the pointer would press what holds
      // the list. A person scrolls to the card first, and so does the press.
      if (now && await element.evaluate(cutOff, place(now)).catch(() => false)) { await element.scrollIntoViewIfNeeded(); now = await held.what.boundingBox(); }
      // Drawn anew meanwhile, what was read is of an element that left the page: the one there now is found and looked at (#5557).
      if (Date.now() < until && await offThePage(element)) continue;
      return now ? place(now) : point;
    } catch (error) {
      if (Date.now() >= until || !await offThePage(element)) throw error;
    } finally { await element.dispose().catch(() => {}); }
  }
}
/** Whether an element was taken off the page. */
const offThePage = (element: ElementHandle<Node>) => element.evaluate(node => !node.isConnected).catch(() => false);
/** In the page: whether something that scrolls or clips around the element, or the window, leaves the point out of sight. */
function cutOff(element: Element, { x, y }: { x: number, y: number }) {
  // One that left the page has no styles to read, and is cut off by nothing.
  if (!element.isConnected || element.contains(document.elementFromPoint(x, y))) return false;
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return true;
  for (let around = element.parentElement; around; around = around.parentElement) {
    const style = getComputedStyle(around), box = around.getBoundingClientRect();
    if (style.overflowX !== 'visible' && (x < box.left || x >= box.right) || style.overflowY !== 'visible' && (y < box.top || y >= box.bottom)) return true;
  }
  return false;
}

const installed = Symbol('measures wait until at rest');
const measures = /\b(getBoundingClientRect|getClientRects|offset(Width|Height|Top|Left)|client(Width|Height))\b/;
const hundredth = (value: number) => Math.round(value * 100) / 100;

function waitOnLocators(page: Page) {
  const prototype = Object.getPrototypeOf(page.locator('html')) as Record<string | symbol, unknown>;
  if (prototype[installed]) return;
  type Measure = (this: Locator, ...args: unknown[]) => Promise<unknown>;
  for (const name of ['boundingBox', 'evaluate', 'evaluateAll']) if (typeof prototype[name] !== 'function') throw new Error(`Playwright's Locator has no ${name}() to wait before (tests/at-rest.ts)`);
  const { boundingBox, evaluate, evaluateAll } = prototype as Record<string, Measure>;
  prototype.boundingBox = async function (this: Locator, options?: { timeout?: number }) {
    if (inMotion) return boundingBox.call(this, options);
    const until = Date.now() + patience;
    for (;;) {
      const element = await this.elementHandle(options) as Handle;
      try {
        if (!await atRest(String(this), element, until)) continue;
        const box = await element.boundingBox();
        // None at all is an element not shown; one that left the page as it was read is found again.
        if (!box && !await element.evaluate(node => node.isConnected).catch(() => false)) continue;
        if (!box) return null;
        const found = { x: hundredth(box.x), y: hundredth(box.y), width: hundredth(box.width), height: hundredth(box.height) };
        measured.set(this.page(), [...measured.get(this.page()) ?? [], { what: this, box: found }]);
        return found;
      } finally { await element.dispose().catch(() => {}); }
    }
  };
  prototype.evaluate = async function (this: Locator, ...args: unknown[]) {
    if (inMotion || !measures.test(String(args[0]))) return evaluate.apply(this, args);
    const until = Date.now() + patience;
    for (;;) {
      const element = await this.elementHandle(args[2] as { timeout?: number } | undefined) as Handle;
      try {
        if (!await atRest(String(this), element, until)) continue;
        // Measured on the element found at rest, not on one found again after it.
        const value = await element.evaluate(args[0] as (node: Element, given: unknown) => unknown, args[1]);
        // One drawn anew between the two answers zeros for a place: what stands there now is measured instead.
        if (await element.evaluate(node => node.isConnected).catch(() => true)) return value;
      } finally { await element.dispose().catch(() => {}); }
    }
  };
  prototype.evaluateAll = async function (this: Locator, ...args: unknown[]) {
    if (!inMotion && measures.test(String(args[0]))) {
      const until = Date.now() + patience;
      for (const element of await this.elementHandles() as Handle[]) { await atRest(String(this), element, until); await element.dispose().catch(() => {}); }
    }
    return evaluateAll.apply(this, args);
  };
  prototype[installed] = true;
}

/** Keeps the browser's own frame in the window, run there before any script of the page. It can run twice in one window (a
 * popup's image, opened from the browser's own copy: `team-chat.spec.ts`), and the first one kept stays. */
export const keepOwnFrame = () => {
  const kept = window as unknown as { [kept: symbol]: typeof requestAnimationFrame };
  kept[Symbol.for('gtmworks: the browser\'s own frame')] ??= requestAnimationFrame.bind(window);
};

/** Makes every measure on the context's pages wait until what it measures is at rest (tests/offline-browser.ts calls it for each context). */
export function measureAtRest(context: BrowserContext) {
  void context.addInitScript(keepOwnFrame);
  context.on('page', waitOnLocators);
  context.pages().forEach(waitOnLocators);
}
