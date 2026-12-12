// What a browser test waits on to say something did NOT happen (#2753): a page has done what a word or an answer made it do
// once nothing it asked for is still on its way and it has drawn two frames since, never after a fixed time.
// `framesDrawn` alone is for what the page does in the same task as a drawn change; `pageRequests(page).quiet()` is for
// what a request's answer makes it do. A request the page holds open for good (a stream) is never quiet: wait on the
// stream's own word there instead.
import { expect, type Page, type Request } from '@playwright/test';

/** Two frames drawn: what the page does in the same task as a change is drawn by then. */
export const framesDrawn = (page: Page) => page.evaluate(() => new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn))));

/** Counts the page's requests from now, those `which` takes when given (leave out one the page holds open, as a Screen's
 * picture): `quiet()` waits until every one that began has ended, then for two frames. */
export function pageRequests(page: Page, which: (url: URL) => boolean = () => true) {
  const open = new Set<Request>();
  // A request of a document the page is leaving never ends, also one it began after the new document was asked for: the
  // new document asks again for what it needs. So what is open is forgotten once the new document is in. A move inside the
  // document (a route of its own) asks for no document, and leaves what is open alone.
  let leaving = false;
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) leaving = true;
    if (which(new URL(request.url()))) open.add(request);
  });
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame() && leaving) { leaving = false; open.clear(); }
  });
  const ended = (request: Request) => { open.delete(request); };
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  return {
    quiet: async (name = 'the page') => {
      await expect.poll(() => [...open].map(request => request.url()), { message: `${name}: every request it began has ended` }).toEqual([]);
      await framesDrawn(page);
    },
  };
}
