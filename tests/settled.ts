// The one wait for a region that reads (#2752, spec #2749): a region holds `aria-busy="true"` while a read it owns is open
// and `false` once its answer is drawn (app/settled.tsx), and a test waits for that, never for a time or a count of
// requests. It takes an element, a component test's locator (`screen.getByRole(...)`) or a Playwright locator, and fails
// naming the region when it never settles, or when it never says it reads at all (no `aria-busy`). `scripts/fixed-waits.mjs`
// holds the tests to it: no `waitForTimeout`, no loop bounded by a fixed step count.
//
// A test that moves a fake clock gives `advance`, which is asked for again each time the region is still busy, so the clock
// goes on only as far as the region needs; the limit is real time, not a number of steps.
import type { Page } from '@playwright/test';

type Region =
  | Element
  | { element(): Element }
  | { evaluate<R, A>(run: (element: Element, argument: A) => R | Promise<R>, argument: A, options?: { timeout?: number }): Promise<R> };
type Options = { timeout?: number, advance?: () => Promise<unknown> };

// The clocks this file reads are the real ones, taken before a test fakes any.
const realNow = performance.now.bind(performance);
// The turn of the page's next task, never a time.
const nextTask = () => new Promise<void>(next => { const channel = new MessageChannel(); channel.port1.onmessage = () => { channel.port1.close(); next(); }; channel.port2.postMessage(0); });
// The limit is a deadline the runtime keeps (`AbortSignal.timeout`), which a test's fake timers never move, not a wait.
const deadline = (within: number) => new Promise<void>(over => AbortSignal.timeout(within).addEventListener('abort', () => over()));

// Runs in the page: resolves with the region's `aria-busy` once it is `false`, or the last value it held when `within` ms
// passed. It is serialised for Playwright, so it holds nothing from this file.
const untilSettled = (element: Element, within: number) => new Promise<string | null>(resolve => {
  const value = () => element.getAttribute('aria-busy');
  if (value() === 'false') return resolve('false');
  const watch = new MutationObserver(() => { if (value() === 'false') { watch.disconnect(); resolve('false'); } });
  watch.observe(element, { attributes: true, attributeFilter: ['aria-busy'] });
  AbortSignal.timeout(within).addEventListener('abort', () => { watch.disconnect(); resolve(value()); });
});

export async function settled(region: Region, name: string, { timeout = 15000, advance }: Options = {}): Promise<void> {
  const fail = (held: string | null) => new Error(`${name} never settled: its aria-busy is ${held === null ? 'missing, so it never says it reads' : `"${held}"`} after ${timeout} ms`);
  if ('evaluate' in region) {
    const held = await region.evaluate(untilSettled, timeout, { timeout: timeout + 5000 });
    if (held !== 'false') throw fail(held);
    return;
  }
  const element = 'element' in region ? region.element() : region;
  if (!advance) {
    // The page's own timer may be a test's fake one: the limit is the real clock's.
    const held = await Promise.race([untilSettled(element, timeout), deadline(timeout).then(() => element.getAttribute('aria-busy'))]);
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

// A page has drawn what it was going to: every animation it started has finished, so what a test then finds is where the
// page came to rest, and a change that was going to follow one has followed it (#2753).
export const animationsFinished = (page: Page) => page.evaluate(async () => { await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => undefined))); });
