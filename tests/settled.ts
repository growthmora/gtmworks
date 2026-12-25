// The one wait for a region that reads (#2752, spec #2749): a region holds `aria-busy="true"` while a read it owns is open
// and `false` once its answer is drawn (app/settled.tsx), and a test waits for that, never for a time or a count of
// requests. It takes an element, a component test's locator (`screen.getByRole(...)`) or a Playwright locator, and fails
// naming the region when it never settles, or when it never says it reads at all (no `aria-busy`). `scripts/fixed-waits.mjs`
// holds the tests to it: no `waitForTimeout`, no loop bounded by a fixed step count.
//
// A Playwright locator is followed, not the element it first found: a region the server drew as a stand-in and the page
// replaced once hydrated (a Conversation's first messages, `app/conversation/first-preview.tsx`, #3232) is waited for in
// the element that took its place, never in the stand-in, which leaves the page still saying it reads.
//
// A test that moves a fake clock gives `advance`, which is asked for again each time the region is still busy, so the clock
// goes on only as far as the region needs; the limit is real time, not a number of steps.
import type { Locator } from '@playwright/test';

type Region =
  | Element
  | { element(): Element }
  | Locator;
type Options = { timeout?: number, advance?: () => Promise<unknown> };

// The clocks this file reads are the real ones, taken before a test fakes any.
const realNow = performance.now.bind(performance);
// The turn of the page's next task, never a time.
const nextTask = () => new Promise<void>(next => { const channel = new MessageChannel(); channel.port1.onmessage = () => { channel.port1.close(); next(); }; channel.port2.postMessage(0); });
// The limit is a deadline the runtime keeps (`AbortSignal.timeout`), which a test's fake timers never move, not a wait.
const deadline = (within: number) => new Promise<void>(over => AbortSignal.timeout(within).addEventListener('abort', () => over()));

// Runs in the page: resolves with the region's `aria-busy` once it is `false`, or the last value it held when `within` ms
// passed. With `follow`, it also resolves once the region has left the page (`gone`, with the value it last held), so the
// locator is read again for the element that replaced it. It is serialised for Playwright, so it holds nothing from this file.
type Held = { value: string | null, gone?: boolean };
const untilSettled = (element: Element, { within, follow }: { within: number, follow: boolean }) => new Promise<Held>(resolve => {
  const value = () => element.getAttribute('aria-busy');
  if (value() === 'false') return resolve({ value: 'false' });
  if (follow && !element.isConnected) return resolve({ value: value(), gone: true });
  const watches: MutationObserver[] = [];
  const end = (held: Held) => { for (const watch of watches) watch.disconnect(); resolve(held); };
  const busy = new MutationObserver(() => { if (value() === 'false') end({ value: 'false' }); });
  busy.observe(element, { attributes: true, attributeFilter: ['aria-busy'] });
  watches.push(busy);
  if (follow) {
    const page = new MutationObserver(() => { if (!element.isConnected) end({ value: value(), gone: true }); });
    page.observe(element.ownerDocument, { childList: true, subtree: true });
    watches.push(page);
  }
  AbortSignal.timeout(within).addEventListener('abort', () => end({ value: value() }));
});

export async function settled(region: Region, name: string, { timeout = 15000, advance }: Options = {}): Promise<void> {
  const fail = (held: string | null) => new Error(`${name} never settled: its aria-busy is ${held === null ? 'missing, so it never says it reads' : `"${held}"`} after ${timeout} ms`);
  if ('evaluate' in region) {
    // The locator is read again each time its element leaves the page, until the one it finds settles or the time is up.
    // Between the swap's two halves the locator can find none, or both for a moment: Playwright's own error then says so,
    // and the failure still names the region, with the value its last element held.
    const until = realNow() + timeout;
    let last: string | null = null;
    for (;;) {
      // One deadline bounds the locator's lookup and the page's wait together: Playwright's own limit covers only the
      // lookup, so the time it takes is never added to the wait, and a region that settles after the limit fails.
      const within = Math.max(0, Math.floor(until - realNow()));
      const read = region.evaluate(untilSettled, { within, follow: true }, { timeout: within + 1000 }).catch((error: unknown) => {
        throw new Error(`${fail(last).message} (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`);
      });
      read.catch(() => {});
      const held = await Promise.race([read, deadline(within).then((): Held => ({ value: last }))]);
      if (held.value === 'false' && realNow() <= until) return;
      if (held.value === 'false') throw fail(last);
      last = held.value;
      // The limit here ends before the page's own, which began later: the failure asks the page what the region says now, so
      // one that read all along is never called one that never says it reads.
      if (!held.gone || realNow() >= until) throw fail(held.value ?? await region.evaluate(element => element.getAttribute('aria-busy'), undefined, { timeout: 1000 }).catch(() => last));
    }
  }
  const element = 'element' in region ? region.element() : region;
  if (!advance) {
    // The page's own timer may be a test's fake one: the limit is the real clock's.
    const held = await Promise.race([untilSettled(element, { within: timeout, follow: false }).then(held => held.value), deadline(timeout).then(() => element.getAttribute('aria-busy'))]);
    if (held !== 'false') throw fail(held);
    return;
  }
  const until = realNow() + timeout;
  // The region's own change wakes this; each turn of the loop moves the clock on for what it still waits for.
  while (element.getAttribute('aria-busy') !== 'false') {
    if (realNow() > until) throw fail(element.getAttribute('aria-busy'));
    await advance();
    await nextTask();
  }
}

// The one wait for motion to end (#3924, spec #2749): a test that measures an element (its place, its size, its look) reads
// it only once its animations have ended, never mid-way, where a fraction of a pixel rounds a place a pixel off (#2381).
// `motionEnded` waits for the element's finite animations (its subtree's too, with `subtree`) to finish, again for any that
// began meanwhile, and leaves out what never ends: an endless loop (a breath, a spinner) and, with `leaveOut`, finite ones
// a test names as not its subject (an Agent face's blinks, `faceLeftOut` in tests/navigation-measure.ts). Without `subtree`
// it reads the element's own animations only, as `element.getAnimations()` does. It takes an element, a component
// test's locator or a Playwright locator, and fails naming the element and what still moves when the time is up.
// `scripts/fixed-waits.mjs` refuses a test's own copy of this wait.
type Motion = { timeout?: number, subtree?: boolean, leaveOut?: { animations?: string[], transitions?: string, scripts?: string } };
type Moving = { moving: string[] };
// Runs in the page, serialised for Playwright: resolves once nothing it waits for moves, or with what still moves when
// `within` ms passed.
const untilStill = (element: Element, { within, subtree, leaveOut }: { within: number, subtree: boolean, leaveOut: NonNullable<Motion['leaveOut']> }) => new Promise<Moving>(resolve => {
  const target = (animation: Animation) => (animation.effect as KeyframeEffect | null)?.target as Element | null;
  const left = (animation: Animation) => animation instanceof CSSAnimation ? !!leaveOut.animations?.includes(animation.animationName)
    : animation instanceof CSSTransition ? !!leaveOut.transitions && !!target(animation)?.matches(leaveOut.transitions)
      : !!leaveOut.scripts && !!target(animation)?.matches(leaveOut.scripts);
  const moving = () => element.getAnimations({ subtree }).filter(animation => (animation.playState === 'running' || animation.pending)
    && Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity) && !left(animation));
  const named = (animation: Animation) => animation instanceof CSSAnimation ? animation.animationName
    : animation instanceof CSSTransition ? `transition ${animation.transitionProperty}` : animation.id || 'a script animation';
  let over = false;
  AbortSignal.timeout(within).addEventListener('abort', () => { over = true; resolve({ moving: moving().map(named) }); });
  // A cancelled animation rejects `finished`: it has ended too. One that began while the others ran is waited for next.
  const next = () => {
    if (over) return;
    const now = moving();
    if (!now.length) { over = true; resolve({ moving: [] }); return; }
    void Promise.all(now.map(animation => animation.finished.catch(() => {}))).then(next);
  };
  next();
});

export async function motionEnded(element: Region, name: string, { timeout = 15000, subtree = false, leaveOut = {} }: Motion = {}): Promise<void> {
  const fail = (moving: string[], why = '') => new Error(`${name} never stopped moving: ${moving.length ? moving.map(one => `"${one}"`).join(', ') : 'its motion'} still ran after ${timeout} ms${why}`);
  const options = { within: timeout, subtree, leaveOut };
  const read = 'evaluate' in element
    ? element.evaluate(untilStill, options, { timeout: timeout + 2000 }).catch((error: unknown) => {
      throw fail([], ` (${error instanceof Error ? error.message.split('\n')[0] : String(error)})`);
    })
    : untilStill('element' in element ? element.element() : element, options);
  read.catch(() => {});
  // The limit is the real clock's, even when the page's own timers are a test's fake ones. The page answers at `timeout`
  // with what still moves; this later limit only catches a page that never answers at all.
  const held = await Promise.race([read, deadline(timeout + 5000).then(() => null)]);
  if (!held) throw fail([], ' (the page never answered)');
  if (held.moving.length) throw fail(held.moving);
}
