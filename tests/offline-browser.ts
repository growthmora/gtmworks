import { test as base, expect, type APIRequestContext, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { nowhere, watchApi, watchOutside } from './offline.mjs';
import { disorderPages } from './page-disorder';
import { measureAtRest, measureInMotion } from './at-rest';
import { actBeforeWired, actWhenWired } from './wired';
import { watchWrites } from './writes';
import { openedAsThePage } from './device-opened';

export * from '@playwright/test';
// Every act waits until its target is wired (#3226): `expect` adds `toBeWired()` for a spec whose subject is the wiring.
export { expect } from './wired';

// The browser reaches nothing outside this machine (#266, tests/offline.mjs says what is local): it runs behind a proxy
// nothing answers, which every local name bypasses, and every context it makes names each outside address it tried.
// A test fails naming each host it tried. One a hook tried is kept for the worker, with the test it came after, and
// the worker fails naming it when it ends, so no other test or file takes the blame.
const betweenTests: string[] = [];
let running: string[] | undefined;
let after = 'before the first test';
const note = (host: string) => { if (running) running.push(host); else betweenTests.push(`${host} (between tests, ${after})`); };
const watch = (context: BrowserContext) => watchOutside(context, note);
// Under a disorder run's seed the pages' own reads come late and in either order too (#4455, tests/page-disorder.ts).
const disorder = (context: BrowserContext) => void disorderPages(context);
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
const pagePath = (page: Page) => { try { return new URL(page.url()).pathname; } catch { return page.url(); } };
const watchErrors = (context: BrowserContext) => {
  const watchPage = (page: Page) => {
    page.on('pageerror', error => noteError({ source: 'page', message: error.message, path: pagePath(page) }, true));
    page.on('request', request => {
      try {
        if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/api/client-errors') return;
        const body = request.postDataJSON() as { source?: unknown; message?: unknown; path?: unknown } | null;
        if (typeof body?.message !== 'string' || !body.message) return;
        noteError({ source: typeof body.source === 'string' && body.source ? body.source : 'unknown', message: body.message, path: typeof body.path === 'string' ? body.path : pagePath(page) });
      } catch { /* a body the app did not write */ }
    });
  };
  context.on('page', watchPage);
  context.pages().forEach(watchPage);
};

// A page never holds two elements with one id (#2554). A duplicate makes a locator by id or by label match twice (a strict
// mode violation that fails one run in many), and an `aria-labelledby` or a `label for` point at the wrong one. The
// Settings → Models page once drew `section#md-jobs` twice for a moment (#2504, run 48637185563). So every test, with no
// opt-in, has the pages it used read for an id two elements share, in each of the page's frames: when a context the test
// opened is closed (the test's own `page` is closed by Playwright before a fixture's teardown runs, so the context's
// close is where its pages are still open), when a page is closed by the test itself (#2576: its context has no document
// of it left to read), and, for the contexts still open, when the test ends. A page a test already failed on is not read:
// its page may be the broken thing, and a test that failed for its own reason keeps only its own error, even when a
// duplicate was read before it failed. A duplicate fails the test naming the id, how many elements held it, the page's
// URL and the frame.
type DuplicateId = { id: string; count: number; url: string };
const duplicateIdsOnPage = () => {
  const counts = new Map<string, number>();
  for (const element of document.querySelectorAll('[id]')) if (element.id) counts.set(element.id, (counts.get(element.id) ?? 0) + 1);
  return [...counts].filter(([, count]) => count > 1).map(([id, count]) => ({ id, count }));
};
const withinMs = <T>(wait: Promise<T>, ms: number, otherwise: T) =>
  Promise.race([wait, new Promise<T>(done => AbortSignal.timeout(ms).addEventListener('abort', () => done(otherwise)))]);
const openContexts = new Set<BrowserContext>();
// A context a test opened and left open ends with it (#5377). `browser` lives as long as the worker, and Playwright gives a
// failed test the snapshot of the oldest page still open, so a page left behind was shown as a later test's failure, and
// went on polling the lane. Playwright reads a failed test's page after its fixtures end, so that one's wait here until the
// next test starts.
const leftByFailed = new Set<BrowserContext>();
let runningTest: TestInfo | undefined;
let runningDuplicates: Map<string, DuplicateId> | undefined;
const alreadyFailed = () => !!runningTest?.status && runningTest.status !== 'passed';
const readPageDuplicateIds = async (page: Page) => {
  if (!runningDuplicates || alreadyFailed()) return;
  for (const frame of page.frames()) {
    // A page that is gone, crashed or too busy to answer is not a duplicate: the test's own steps say what happened to it.
    const found = await withinMs(frame.evaluate(duplicateIdsOnPage).catch(() => []), 3000, []);
    for (const { id, count } of found) runningDuplicates?.set(`${frame.url()}\n${id}`, { id, count, url: frame.url() });
  }
};
const readDuplicateIds = async (context: BrowserContext) => { for (const page of context.pages()) await readPageDuplicateIds(page); };
// A page the test closes itself has no document left when its context closes, so it is read just before its own close.
const watchPageClose = (page: Page) => {
  const close = page.close.bind(page);
  page.close = async (...args: Parameters<Page['close']>) => { await readPageDuplicateIds(page); return close(...args); };
};
const watchDuplicateIds = (context: BrowserContext) => {
  openContexts.add(context);
  context.on('close', () => openContexts.delete(context));
  context.on('page', watchPageClose);
  context.pages().forEach(watchPageClose);
  const close = context.close.bind(context);
  context.close = async (...args: Parameters<BrowserContext['close']>) => { await readDuplicateIds(context); return close(...args); };
};

// A call a test makes itself that the server fails to answer (a 5xx) fails the test at that call, naming it. Some 300 calls
// that only set a test up never read their answer, so a fault of the server's (a deadlock the database ended, answered 503)
// showed lines later as a count that did not match, passed on the retry and was taken for the test's (#4772). A test whose
// subject is such an answer says so in the call, with Playwright's own `failOnStatusCode: false`.
const serverFaultsAreSaid = (api: APIRequestContext) => {
  const call = api.fetch.bind(api);
  api.fetch = async (...args: Parameters<APIRequestContext['fetch']>) => {
    const answer = await call(...args);
    if (answer.status() < 500 || args[1]?.failOnStatusCode === false) return answer;
    const body = (await answer.text().catch(() => '')).slice(0, 300);
    throw new Error(`${args[1]?.method ?? 'GET'} ${new URL(answer.url()).pathname} answered ${answer.status()}: ${body || 'nothing'}. The server failed to answer a call the test made: its own log says why. A test that expects this answer passes failOnStatusCode: false (tests/offline-browser.ts)`);
  };
};
const watchContextApi = (context: BrowserContext) => serverFaultsAreSaid(context.request);
const duplicateNamed = ({ id, count, url }: DuplicateId) => `id "${id}" on ${count} elements at ${url}`;

export const test = base.extend<{ outsideRequests: string[]; duplicateIds: void; leftContexts: void; clientErrors: { expect: (...errors: ExpectedClientError[]) => void }; actBeforeWired: boolean; wiredActs: void; measureInMotion: boolean; restingMeasures: void }, { outsideBetweenTests: string[]; clientErrorsBetweenTests: ClientError[] }>({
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
    browser.on('context', watchDuplicateIds);
    browser.on('context', actWhenWired);
    browser.on('context', disorder);
    browser.on('context', measureAtRest);
    browser.on('context', watchWrites);
    browser.on('context', openedAsThePage);
    browser.on('context', watchContextApi);
    await use(browser);
    browser.off('context', watch);
    browser.off('context', watchErrors);
    browser.off('context', watchDuplicateIds);
    browser.off('context', actWhenWired);
    browser.off('context', disorder);
    browser.off('context', measureAtRest);
    browser.off('context', watchWrites);
    browser.off('context', openedAsThePage);
    browser.off('context', watchContextApi);
  }, { scope: 'worker' }],
  // Every act of a test waits until the control it acts on is wired (tests/wired.ts, #3226). A spec whose subject is a press
  // made before then, its page's scripts held on purpose, turns that off with `test.use({ actBeforeWired: true })`.
  actBeforeWired: [false, { option: true }],
  wiredActs: [async ({ actBeforeWired: atOnce }, use) => {
    actBeforeWired(atOnce);
    await use();
    actBeforeWired(false);
  }, { auto: true }],
  // Every measure of a test waits until what it measures is at rest (tests/at-rest.ts, #4772). A spec whose subject is the
  // motion itself turns that off with `test.use({ measureInMotion: true })`.
  measureInMotion: [false, { option: true }],
  restingMeasures: [async ({ measureInMotion: moving }, use) => {
    measureInMotion(moving);
    await use();
    measureInMotion(false);
  }, { auto: true }],
  // The test's own API client runs in this process, where the node guard refuses an outside call; this names it.
  request: [async ({ request }, use) => {
    watchApi(request, note);
    serverFaultsAreSaid(request);
    await use(request);
  }, { scope: 'test' }],
  // Set up before the fixtures below, so it ends after them: a test one of them fails keeps its pages for Playwright to read.
  // What was open before the test (a `beforeAll`'s) stays open.
  leftContexts: [async ({}, use, testInfo) => {
    await Promise.all([...leftByFailed].map(context => context.close()));
    leftByFailed.clear();
    const before = new Set(openContexts);
    await use();
    const left = [...openContexts].filter(context => !before.has(context));
    if (testInfo.status === 'passed') await Promise.all(left.map(context => context.close()));
    else for (const context of left) leftByFailed.add(context);
  }, { auto: true }],
  outsideRequests: [async ({}, use, testInfo) => {
    const hosts: string[] = running = [];
    await use(hosts);
    running = undefined;
    after = `after "${testInfo.titlePath.slice(1).join(' › ')}" in ${testInfo.file.split('/tests/').pop()}`;
    expect(hosts, message).toEqual([]);
  }, { auto: true }],
  // The pages the test used hold no id twice (#2554): the contexts it closed read themselves above, and the ones still open are read now.
  duplicateIds: [async ({}, use, testInfo) => {
    const found = runningDuplicates = new Map<string, DuplicateId>();
    runningTest = testInfo;
    await use();
    for (const context of [...openContexts]) await readDuplicateIds(context);
    const failedOnItsOwn = alreadyFailed();
    runningDuplicates = undefined;
    runningTest = undefined;
    if (failedOnItsOwn) return;
    const duplicates = [...found.values()].map(duplicateNamed);
    expect(duplicates, `the page held elements with the same id in "${testInfo.titlePath.slice(1).join(' › ')}": ${duplicates.join('; ')} (tests/offline-browser.ts)`).toEqual([]);
  }, { auto: true }],
  // The errors this test expects, then the errors the page reported: one nobody declared fails the test, naming it.
  clientErrors: [async ({}, use, testInfo) => {
    const errors: ClientError[] = runningErrors = [];
    const expected: ExpectedClientError[] = [];
    runningKeys = new Set();
    await use({ expect: (...declared) => { expected.push(...declared); } });
    const unexpected = undeclared(errors, expected);
    const test = testInfo.titlePath.slice(1).join(' › ');
    runningErrors = undefined;
    expect(unexpected.map(named), `the page reported errors "${test}" did not expect: ${unexpected.map(named).join('; ')} (tests/offline-browser.ts). Declare an error a test provokes with clientErrors.expect(...)`).toEqual([]);
  }, { auto: true }],
});
