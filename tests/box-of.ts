// Where a part of a page is, for a test that presses it or compares its place (#4182, #4329, #4422): measured once it is at
// rest and found again if the page draws it anew meanwhile (tests/at-rest.ts, #4772), so there is always a box to press.
import type { Page } from '@playwright/test';

export type Box = { x: number; y: number; width: number; height: number };

/** The box, on the page's screen, of the first part `selector` finds in the page or, given `frame` (its iframe's selector),
 * in the page of that same-origin frame. */
export async function boxOf(page: Page, selector: string, frame?: string): Promise<Box> {
  const box = await (frame ? page.frameLocator(frame) : page).locator(selector).first().boundingBox();
  if (!box) throw new Error(`Nothing to measure: ${frame ? `${frame} › ` : ''}${selector}`);
  return box;
}
