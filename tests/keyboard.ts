import type { Page } from '@playwright/test';

// Tab pressed until `reached` says the focus is where the test wants it (#2753, spec #2749): what a person does to reach a
// control by keyboard. The limit is real time, never a count of presses; it fails naming the control. Answers how many
// presses it took, for a test that holds the control's place in the order.
export async function tabUntil(page: Page, reached: () => Promise<boolean>, name: string, within = 15000) {
 const until = Date.now() + within;
 let presses = 0;
 while (!await reached()) {
  if (Date.now() > until) throw new Error(`Tab never reached ${name} within ${within} ms`);
  await page.keyboard.press('Tab');
  presses++;
 }
 return presses;
}
