import type { Page } from '@playwright/test';

// Tab pressed until `reached` says the focus is where the test wants it (#2753, spec #2749): what a person does to reach a
// control by keyboard. It fails, naming the control, once the focus has met nothing new for `within`: the page has been gone
// round, or holds the focus. Never on a count of presses, nor on how long the whole way took, which is the machine's: a busy
// one took half a second a press and ran out on the way (#4182). Answers how many presses it took, for a test that holds the
// control's place in the order.
export async function tabUntil(page: Page, reached: () => Promise<boolean>, name: string, within = 15000) {
 // What has the focus, in the Work page's frame too, noted once: whether it is one this walk had not met.
 const met = await page.evaluateHandle(() => new WeakSet<Element>());
 const isNew = () => page.evaluate(met => {
  let now = document.activeElement;
  while (now instanceof HTMLIFrameElement && now.contentDocument?.activeElement) now = now.contentDocument.activeElement;
  if (!now || now === now.ownerDocument.body || met.has(now)) return false;
  met.add(now);
  return true;
 }, met);
 let until = Date.now() + within;
 let presses = 0;
 while (!await reached()) {
  if (await isNew()) until = Date.now() + within;
  if (Date.now() > until) throw new Error(`Tab never reached ${name}: ${presses} presses, and nothing new had the focus for ${within} ms`);
  await page.keyboard.press('Tab');
  presses++;
 }
 await met.dispose();
 return presses;
}
