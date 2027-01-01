import type { APIRequestContext, APIResponse, BrowserContext, Page, Response } from '@playwright/test';
import { placeAt } from '../device/address';
import { deviceCookie } from '../lib/device-screens.mjs';
import { linesType } from '../lib/page-read.mjs';
import { readAheadHeader } from '../lib/read-ahead.mjs';

// One spec goes through both doors unchanged (#5792, tests/doors.ts), so `goto`, `reload`, `goBack`, `goForward` and the wait for `load` promise of a page the
// Device app draws what they promise of the server's: when they answer, the page is there with the frames in it, and its
// status says whether there is such a page. The server's document says both by itself. The Device app's is the same start page at
// every address (app/device/route.ts), so what it draws is waited for, and "not found" is read where the server says it, in
// the answer to the screen's read (lib/screen-answer.ts). A test that asks for a page's address by hand is given that read too, with
// the status and the redirect the server's page has. A page the server drew is left as it is.

// A page whose read a test holds back is not waited for longer than this: what the spec asserts next says what is there.
const patience = 5000;
/** What is asked of a page that may be on its way elsewhere, sign-in most often: what goes with its document may never be answered. */
const soon = (page: Page, asked: Promise<boolean>) => Promise.race([asked.catch(() => false), page.waitForEvent('close', { timeout: patience }).then(() => false, () => false)]);
/** Whether the page is the Device app's, before or after it is drawn. */
const isDevice = () => !!document.querySelector('script[src*="/_next/static/device/"]');
const isDrawn = () => !!document.querySelector('body>:not(script)')
  && [...document.querySelectorAll<HTMLIFrameElement>('iframe[src]')].every(({ contentDocument: inside }) => !inside || inside.readyState === 'complete' && inside.URL !== 'about:blank');
/** An answer that says `status`, and leads `to`, as the server's page would. */
const saying = <Answer extends object>(answer: Answer, status: number, to?: string) => new Proxy(answer, { get(of, name) {
  if (name === 'status') return () => status;
  if (name === 'ok') return () => status < 300;
  if (name === 'headers' && to) return () => ({ location: to });
  const value: unknown = Reflect.get(of, name); return typeof value === 'function' ? value.bind(of) : value;
} });

// From a page the server drew, Next asks for the next one before it loads it as a document, which then takes the place of a `goto` begun
// meanwhile: a page on its way to the Device app is let land first.
function crossing(page: Page) {
  let coming = false;
  page.on('request', request => { const headers = request.headers(); if (headers.rsc && !headers['next-router-prefetch'] && !headers[readAheadHeader] && placeAt(new URL(request.url()))) coming = true; });
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) coming = false; });
  return async () => {
    if (!coming || !(await page.context().cookies()).some(({ name }) => name === deviceCookie)) return;
    await page.waitForEvent('framenavigated', { predicate: frame => frame === page.mainFrame(), timeout: patience }).catch(() => undefined);
    coming = false;
  };
}

/** Waits for what the Device app draws, where the page is its own. */
const drawn = async (page: Page) => {
  if (!await soon(page, page.evaluate(isDevice))) return false;
  await page.waitForFunction(isDrawn, undefined, { timeout: patience }).catch(() => undefined);
  return true;
};

function watchPage(page: Page) {
  const landed = crossing(page);
  const loaded = page.waitForLoadState.bind(page);
  page.waitForLoadState = async (state = 'load', options) => { await loaded(state, options); if (state === 'load') await drawn(page); };
  for (const name of ['goto', 'reload', 'goBack', 'goForward'] as const) {
    const open = page[name].bind(page) as (...given: unknown[]) => Promise<Response | null>;
    Object.assign(page, { [name]: async (...given: unknown[]) => {
      const { waitUntil = 'load' } = (given.at(-1) as { waitUntil?: string } | undefined) ?? {};
      await landed();
      const said: Promise<boolean>[] = [];
      // An answer in lines is a screen that is there, whose parts may be long in coming (lib/screen-answer.ts).
      const hear = (answer: Response) => { if (/\/api\/screens\/(?!frame\?)/.test(answer.url())) said.push(answer.headers()['content-type'] === linesType ? Promise.resolve(false) : soon(page, answer.json().then((body: { kind?: string }) => body.kind === 'missing'))); };
      page.on('response', hear);
      try {
        const answer = await open(...given);
        // One that went on to another page meanwhile (sign-in) has nothing here to wait for.
        if (waitUntil !== 'load' || !await drawn(page)) return answer;
        return answer && await said.at(-1) ? saying(answer, 404) : answer;
      } finally { page.off('response', hear); }
    } });
  }
}

function watchRequests(api: APIRequestContext) {
  const call = api.fetch.bind(api);
  api.fetch = async (...args: Parameters<APIRequestContext['fetch']>): Promise<APIResponse> => {
    const answer = await call(...args), place = (args[1]?.method ?? 'GET') === 'GET' ? placeAt(new URL(answer.url())) : null;
    if (!place || !(await answer.text().catch(() => '')).includes('/_next/static/device/')) return answer;
    const read = await call(place.ask), said = read.ok() ? await read.json() as { kind: string; to?: string } : null;
    if (said?.kind !== 'go') return saying(read, said ? said.kind === 'missing' ? 404 : 200 : read.status());
    return args[1]?.maxRedirects === 0 ? saying(read, 307, said.to) : api.fetch(new URL(said.to!, answer.url()).href, args[1]);
  };
}

/** Follows each context's pages, and the requests a test makes with its session (tests/offline-browser.ts). */
export function openedAsThePage(context: BrowserContext) { context.on('page', watchPage); context.pages().forEach(watchPage); watchRequests(context.request); }
