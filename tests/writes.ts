import type { BrowserContext, Page, Request } from '@playwright/test';

// What a test reads of the database after an act is read once the act was answered (#4772). A route acts on the Engine, then
// writes its Activity line, then answers: a test that waited for the Engine's side of it, or for the page's first word, and
// then read the line once, read it in between one run in many (#4123, `kanban-task-recovery`; `main-agent-makes-agent`).
// A write is over when its answer has come, so `laneRowsAsync` and `laneRunAsync` (tests/fresh-seed.ts) wait until the
// writes the test's own pages sent are answered, with nothing in the spec asking for it. A read of the page is none to
// wait for, and neither is a write the server goes on with after its answer: a spec polls for that one (`expect.poll`).

//
// A page is left the same way (#4772): a test that saw the Engine's side of an act (`expect.poll` over the fake's own record)
// and went on at once to the next page, or read this one again, left while the route still had its word to say, and the next
// page was drawn from before the act and stayed so (`agent-archive`, seed 20261225-1; 54 places were written like it). So
// `goto`, `reload`, `goBack` and `goForward` wait for the writes first, as a person waits for the page to say it is done. A
// spec whose subject is leaving in the middle holds its write, which is then waited for once and left.

/** The longest a write is waited for, in milliseconds: one the test itself holds back is read beside, as it was before. */
const patience = 2000;
const out = new Map<Request, BrowserContext>();
/** Who waits for the writes to end: two reads of the database at once each have a place. */
const waiting = new Set<() => void>();
/** The writes a read of the database gave up on once: each is waited for that one time, not again before every read after it. */
const givenUp = new WeakSet<Request>();
const awaited = () => [...out.keys()].some(request => !givenUp.has(request));
// A service worker's request has no page.
const pageOf = (request: Request) => { try { return request.frame().page(); } catch { return null; } };
const over = (request: Request) => { if (out.delete(request) && !awaited()) { const all = [...waiting]; waiting.clear(); for (const done of all) done(); } };

/** Follows the writes the context's pages send (tests/offline-browser.ts calls it for each context). */
export function watchWrites(context: BrowserContext) {
  // The page's own report of an error is no act of the test's.
  context.on('request', request => { if (!['GET', 'HEAD'].includes(request.method()) && !request.url().endsWith('/api/client-errors')) out.set(request, context); });
  // Its answer has come once it begins: a page that reads only its status (`if (!response.ok) return`) leaves the rest, and the
  // browser then never says that the request finished, so every later read of the database waited its full time (#4772).
  context.on('response', response => over(response.request()));
  context.on('requestfailed', over);
  // A page that closes is told of none of its requests' ends.
  const watchClose = (page: Page) => { page.on('close', () => { for (const [request, of] of [...out]) if (of === context && pageOf(request) === page) over(request); }); };
  const leaveAnswered = (page: Page) => {
    for (const name of ['goto', 'reload', 'goBack', 'goForward'] as const) {
      const leave = page[name].bind(page) as (...given: unknown[]) => Promise<unknown>;
      Object.assign(page, { [name]: async (...given: unknown[]) => { await writesAnswered(); return leave(...given); } });
    }
  };
  const watchPage = (page: Page) => { watchClose(page); leaveAnswered(page); };
  context.on('page', watchPage);
  context.pages().forEach(watchPage);
  context.on('close', () => { for (const [request, of] of [...out]) if (of === context) over(request); });
}

/** How many writes the pages of the test sent are still out. */
export const writesOut = () => out.size;
/** Resolves once every write a page of the test sent is answered. */
export async function writesAnswered() {
  if (!awaited()) return;
  await Promise.race([
    new Promise<void>(done => { waiting.add(done); }),
    new Promise<void>(done => AbortSignal.timeout(patience).addEventListener('abort', () => { for (const request of out.keys()) givenUp.add(request); done(); })),
  ]);
}
