// What a browser test waits on to say something did NOT happen (#2753): a page has done what a word or an answer made it do
// once nothing it asked for is still on its way and it has drawn two frames since, never after a fixed time.
// `framesDrawn` alone is for what the page does in the same task as a drawn change; `pageRequests(page).quiet()` is for
// what a request's answer makes it do. A request the page holds open for good (a stream) is never quiet: wait on the
// stream's own word there instead.
import { expect, type Page, type Request } from '@playwright/test';

/** Two frames drawn: what the page does in the same task as a change is drawn by then. */
export const framesDrawn = (page: Page) => page.evaluate(() => new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn))));

let bindings = 0;

/** Counts the page's requests from now, those `which` takes when given (leave out one the page holds open, as a Screen's
 * picture): `quiet()` waits until every one that began has ended, then for two frames. */
export async function pageRequests(page: Page, which: (url: URL) => boolean = () => true) {
  const open = new Set<Request>();
  // A request of a document the page is leaving never ends, and Playwright never says it failed: also one the old document
  // begins as it unloads, after the new document was asked for and even after it came in. The new document asks again
  // for what it needs, and only once its first script runs, after the old one's last. So what is open is forgotten then,
  // when this file's own script tells it, ahead of the page's. A move inside the document asks for no new one.
  const started = `pageRequestsDocumentStarted${++bindings}`;
  let leaving = false;
  await page.exposeBinding(started, source => {
    if (source.frame === page.mainFrame() && leaving) { leaving = false; open.clear(); }
  });
  await page.addInitScript(name => { (window as unknown as Record<string, () => void>)[name]?.(); }, started);
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) leaving = true;
    if (which(new URL(request.url()))) open.add(request);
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
