import type { Page } from '@playwright/test';

// A page's own rule that is timed by `Date.now()` (a hold longer than 400 ms, a debounce of a second) is passed by moving
// the page's clock on, not by waiting for real time to go by (#2753, spec #2749). Only `Date.now` moves, as that is the
// clock such a rule reads; timers run as they did.
export async function moveClockOn(page: Page, ms: number) {
 await page.evaluate(by => { const real = Date.now; Date.now = () => real() + by; }, ms);
}
