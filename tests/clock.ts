import type { Page } from '@playwright/test';

// A page's own rule that is timed by `Date.now()` (a hold longer than 400 ms, a debounce of a second) is passed by moving
// the page's clock on, not by waiting for real time to go by (#2753, spec #2749). Only `Date.now` moves, as that is the
// clock such a rule reads; timers run as they did.
export async function moveClockOn(page: Page, ms: number) {
 await page.evaluate(by => { const real = Date.now; Date.now = () => real() + by; }, ms);
}

// The page has drawn two frames: what a render started, such as an exit's class, has reached the page and been seen by it, so a test
// that asserts nothing followed has waited for the render that would have, not for a time (#2753).
export const framesDrawn = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

// A page has drawn what it was going to: every animation that has an end has finished (one that loops for ever, such as a face's breath, never will), so what a test then finds is where the
// page came to rest, and a change that was going to follow one has followed it (#2753).
export const animationsFinished = (page: Page) => page.evaluate(async () => { await Promise.all(document.getAnimations().filter(animation => animation.effect?.getComputedTiming().endTime !== Infinity).map(animation => animation.finished.catch(() => undefined))); });
