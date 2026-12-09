import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { nowhere, watchApi, watchOutside } from './offline.mjs';

export * from '@playwright/test';

// The browser reaches nothing outside this machine (#266, tests/offline.mjs says what is local): it runs behind a proxy
// nothing answers, which every local name bypasses, and every context it makes names each outside address it tried.
// A test fails naming each host it tried. One a hook tried is kept for the worker, with the test it came after, and
// the worker fails naming it when it ends, so no other test or file takes the blame.
const betweenTests: string[] = [];
let running: string[] | undefined;
let after = 'before the first test';
const note = (host: string) => { if (running) running.push(host); else betweenTests.push(`${host} (between tests, ${after})`); };
const watch = (context: BrowserContext) => watchOutside(context, note);
const message = 'outside requests the browser made (tests/offline-browser.ts)';

// The page reports what broke in it (#2343): the app sends it to POST /api/client-errors (a page that fell to its error
// page, an unhandled rejection, a server action that could not be sent), and Chromium raises what nothing caught. A test
// fails naming an error it did not declare, even when its own assertions passed: a page a person would meet broken is
// this test's failure, not the thing it waited for later. An error that repeats fails every attempt; one only the first
// attempt met fails it, and the retry that passes is reported as flaky with the error named. One a hook's page raised is
// kept for the worker, with the test before it, and fails the worker when it ends.
export type ClientError = { source: string; message: string; path: string };
/** An error a test provokes on purpose: its message, or its source, or both. */
export type ExpectedClientError = string | RegExp | { source?: string | RegExp; message?: string | RegExp };
const same = (seen: string, wanted: string | RegExp) => (typeof wanted === 'string' ? seen === wanted : wanted.test(seen));
const undeclared = (errors: ClientError[], expected: ExpectedClientError[]) => errors.filter(error => !expected.some(wanted =>
  wanted instanceof RegExp || typeof wanted === 'string'
    ? same(error.message, wanted)
    : (!wanted.source || same(error.source, wanted.source)) && (!wanted.message || same(error.message, wanted.message))));
const named = (error: ClientError) => `source: ${error.source}, path: ${error.path}, message: ${error.message}`;
const betweenErrors: ClientError[] = [];
let runningErrors: ClientError[] | undefined;
let runningKeys = new Set<string>();
const betweenKeys = new Set<string>();
// TEMP #2392: what the page held when React found a hydration mismatch.
type Hydration = { server: string | null, atError: string | null, after: string };
let runningHydration: Hydration[] = [];
let hydrationPending: Promise<void>[] = [];
const documentOf = new WeakMap<Page, string>();
// Chromium raises an unhandled rejection as a page error too, and the app reports the same occurrence with its own source
// (`promise`): the app's report is the one kept, so a test declares the source the app names.
const noteError = (error: ClientError, fromPageError = false) => {
  const list = runningErrors ?? betweenErrors;
  const keys = runningErrors ? runningKeys : betweenKeys;
  const key = `${error.source}\n${error.message}\n${error.path}`;
  if (keys.has(key)) return;
  const sameEvent = (seen: ClientError) => seen.message === error.message && seen.path === error.path;
  if (fromPageError) { if (list.some(sameEvent)) return; }
  else {
    const copy = list.findIndex(seen => seen.source === 'page' && sameEvent(seen));
    if (copy >= 0) { keys.delete(`page\n${error.message}\n${error.path}`); list.splice(copy, 1); }
  }
  keys.add(key);
  list.push(error);
};
const noteHydration = (page: Page, error: ClientError) => {
  if (!error.message.includes('#418')) return;
  const hydration: Hydration = { server: documentOf.get(page) ?? null, atError: null, after: '' };
  runningHydration.push(hydration);
  hydrationPending.push((async () => {
    hydration.atError = await page.evaluate(() => (window as unknown as { __hydrationHtml?: string }).__hydrationHtml ?? null).catch(() => null);
    hydration.after = await page.content().catch(() => '');
  })());
};
const pagePath = (page: Page) => { try { return new URL(page.url()).pathname; } catch { return page.url(); } };
const watchErrors = (context: BrowserContext) => {
  const watchPage = (page: Page) => {
    // TEMP #2392: the page as React found it, caught before it recovers.
    page.addInitScript(() => {
      const kept = window as unknown as { __hydrationHtml?: string };
      const keep = (message: unknown) => {
        if (!/#418/.test(String(message)) || kept.__hydrationHtml) return;
        try { kept.__hydrationHtml = document.documentElement.outerHTML; } catch { /* the page is gone */ }
      };
      window.addEventListener('error', event => keep((event as ErrorEvent).message), true);
      window.addEventListener('unhandledrejection', event => keep((event as PromiseRejectionEvent).reason?.message), true);
    });
    page.on('response', response => {
      if (response.request().resourceType() !== 'document' || response.frame() !== page.mainFrame()) return;
      void response.text().then(html => { documentOf.set(page, html); }, () => {});
    });
    page.on('pageerror', error => {
      const seen = { source: 'page', message: error.message, path: pagePath(page) };
      noteHydration(page, seen);
      noteError(seen, true);
    });
    page.on('request', request => {
      try {
        if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/api/client-errors') return;
        const body = request.postDataJSON() as { source?: unknown; message?: unknown; path?: unknown } | null;
        if (typeof body?.message !== 'string' || !body.message) return;
        const seen = { source: typeof body.source === 'string' && body.source ? body.source : 'unknown', message: body.message, path: typeof body.path === 'string' ? body.path : pagePath(page) };
        noteHydration(page, seen);
        noteError(seen);
      } catch { /* a body the app did not write */ }
    });
  };
  context.on('page', watchPage);
  context.pages().forEach(watchPage);
};

export const test = base.extend<{ outsideRequests: string[]; clientErrors: { expect: (...errors: ExpectedClientError[]) => void } }, { outsideBetweenTests: string[]; clientErrorsBetweenTests: ClientError[] }>({
  launchOptions: [async ({ launchOptions }, use) => use({ ...launchOptions, proxy: nowhere }), { scope: 'worker' }],
  outsideBetweenTests: [async ({}, use) => {
    await use(betweenTests);
    expect(betweenTests, message).toEqual([]);
  }, { scope: 'worker' }],
  clientErrorsBetweenTests: [async ({}, use) => {
    await use(betweenErrors);
    expect(betweenErrors.map(named), `the page reported errors between tests, ${after}: ${betweenErrors.map(named).join('; ')} (tests/offline-browser.ts)`).toEqual([]);
  }, { scope: 'worker' }],
  // The browser stays lazy: a worker that opens no page starts none.
  browser: [async ({ browser, outsideBetweenTests, clientErrorsBetweenTests }, use) => {
    void outsideBetweenTests; void clientErrorsBetweenTests; // set up first, so they check once the browser is gone
    browser.on('context', watch);
    browser.on('context', watchErrors);
    await use(browser);
    browser.off('context', watch);
    browser.off('context', watchErrors);
  }, { scope: 'worker' }],
  // The test's own API client runs in this process, where the node guard refuses an outside call; this names it.
  request: [async ({ request }, use) => {
    watchApi(request, note);
    await use(request);
  }, { scope: 'test' }],
  outsideRequests: [async ({}, use, testInfo) => {
    const hosts: string[] = running = [];
    await use(hosts);
    running = undefined;
    after = `after "${testInfo.titlePath.slice(1).join(' › ')}" in ${testInfo.file.split('/tests/').pop()}`;
    expect(hosts, message).toEqual([]);
  }, { auto: true }],
  // The errors this test expects, then the errors the page reported: one nobody declared fails the test, naming it.
  clientErrors: [async ({}, use, testInfo) => {
    const errors: ClientError[] = runningErrors = [];
    const expected: ExpectedClientError[] = [];
    runningKeys = new Set();
    runningHydration = [];
    hydrationPending = [];
    await use({ expect: (...declared) => { expected.push(...declared); } });
    const unexpected = undeclared(errors, expected);
    const test = testInfo.titlePath.slice(1).join(' › ');
    runningErrors = undefined;
    // TEMP #2392: the page's HTML at a hydration mismatch, for the issue's cause.
    await Promise.allSettled(hydrationPending);
    for (const [index, hydration] of runningHydration.entries()) await testInfo.attach(`hydration-${index}`, { body: JSON.stringify(hydration), contentType: 'application/json' });
    expect(unexpected.map(named), `the page reported errors "${test}" did not expect: ${unexpected.map(named).join('; ')} (tests/offline-browser.ts). Declare an error a test provokes with clientErrors.expect(...)`).toEqual([]);
  }, { auto: true }],
});
