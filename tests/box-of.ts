// Where a part of a page is, for a test that presses it or compares its place (#4182, #4329, #4422). Playwright's
// `boundingBox()` finds the part in one step and measures it in another: a page that draws the part again in between leaves
// the one it found with no box, and the test ends in `Cannot read properties of null`. Found and measured in one task of the
// page's, the part is always the one the page shows.
import type { Page } from '@playwright/test';

export type Box = { x: number; y: number; width: number; height: number };

/** The box, on the page's screen, of the first part `selector` finds in the page or, given `frame` (its iframe's selector),
 * in the page of that same-origin frame. */
export const boxOf = (page: Page, selector: string, frame?: string): Promise<Box> => page.evaluate(({ selector, frame }) => {
  const around = frame ? document.querySelector<HTMLIFrameElement>(frame) : null;
  const part = (frame ? around?.contentDocument : document)?.querySelector(selector);
  if (!part) throw new Error(`Nothing to measure: ${frame ? `${frame} › ` : ''}${selector}`);
  const box = part.getBoundingClientRect(), from = around?.getBoundingClientRect();
  return { x: box.x + (from ? from.x + around!.clientLeft : 0), y: box.y + (from ? from.y + around!.clientTop : 0), width: box.width, height: box.height };
}, { selector, frame });
