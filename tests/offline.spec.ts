import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import { test, expect, type BrowserContext, type Page } from './offline-browser';

// The browser reaches nothing outside this machine (#266): every request to an outside host fails, and a test that
// made one fails naming the host. A page of its own, so these need no app page. The failure is the proxy's own, not a
// name that does not resolve, so each request was stopped by the guard before it could reach its address.
const stopped = /^net::ERR_PROXY_CONNECTION_FAILED/;
/** Runs the small Playwright suite in `dir` to its end, passed or failed. */
const suiteOf = (dir: string) => new Promise<{ status: number | null; stdout: string; stderr: string }>(done => {
  const run = execFile(process.execPath, [resolve('node_modules/@playwright/test/cli.js'), 'test'],
    { cwd: dir, encoding: 'utf8', timeout: 120000, env: { ...process.env, NODE_TEST_CONTEXT: undefined, GTMWORKS_OFFLINE_LOG: undefined, GTMWORKS_OFFLINE_LOG_OWNER: undefined, PLAYWRIGHT_JSON_OUTPUT_FILE: undefined } },
    (_, stdout, stderr) => done({ status: run.exitCode, stdout, stderr }));
});
const probe = (page: Page) => page.setContent('<img src="https://outside.example.org/probe.png">').then(() => page.waitForLoadState('load'));

test('a page\'s outside request is aborted and its host is reported', async ({ page, outsideRequests }) => {
  const failed = page.waitForEvent('requestfailed');
  await probe(page);
  expect((await failed).url()).toBe('https://outside.example.org/probe.png');
  expect((await failed).failure()?.errorText).toMatch(stopped);
  expect(outsideRequests.splice(0)).toEqual(['outside.example.org']);
});

test('a context the test opens itself is guarded the same way', async ({ browser, outsideRequests }) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const failed = page.waitForEvent('requestfailed');
    await probe(page);
    expect((await failed).url()).toBe('https://outside.example.org/probe.png');
    expect((await failed).failure()?.errorText).toMatch(stopped);
    expect(outsideRequests.splice(0)).toEqual(['outside.example.org']);
  } finally { await context.close(); }
});

test('an outside WebSocket is closed before it connects, and its host is reported', async ({ page, outsideRequests }) => {
  await page.setContent('<p>socket</p>');
  await page.evaluate(() => new Promise(done => { new WebSocket('wss://socket.example.org/live').onclose = done; }));
  expect(outsideRequests.splice(0)).toEqual(['socket.example.org']);
});

test('a local address that redirects to an outside one is stopped there and reported', async ({ page, outsideRequests }) => {
  const server = createServer((_, response) => response.writeHead(302, { location: 'https://redirected.example.org/probe.png' }).end());
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  try {
    const failed = page.waitForEvent('requestfailed', request => request.url() === 'https://redirected.example.org/probe.png');
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`).catch(() => undefined);
    expect((await failed).failure()?.errorText).toMatch(stopped);
    expect(outsideRequests.splice(0)).toEqual(['redirected.example.org']);
  } finally { server.close(); }
});

test('an outside call of the page\'s API client fails and is reported, also when the test catches it', async ({ page, outsideRequests }) => {
  await expect(page.request.get('https://api-call.example.org/v1')).rejects.toThrow(/ECONNREFUSED/);
  expect(outsideRequests.splice(0)).toEqual(['api-call.example.org']);
});

test('a call of the test\'s own that the server fails to answer fails there, unless the call expects it', async ({ page, request }) => {
  const server = createServer((asked, response) => { asked.resume(); response.writeHead(Number(new URL(asked.url ?? '/', 'http://local').searchParams.get('status'))).end('Unavailable'); });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const at = (status: number) => `http://127.0.0.1:${(server.address() as AddressInfo).port}/notes?status=${status}`;
  try {
    for (const api of [page.request, request]) {
      await expect(api.post(at(503), { data: {} })).rejects.toThrow('POST /notes answered 503: Unavailable');
      await expect(api.fetch(at(500))).rejects.toThrow('GET /notes answered 500: Unavailable');
      expect((await api.post(at(503), { data: {}, failOnStatusCode: false })).status()).toBe(503);
      expect((await api.get(at(409))).status()).toBe(409);
    }
  } finally { server.close(); }
});

test('an outside call of the test\'s own API client fails and is reported', async ({ request, outsideRequests }) => {
  // The node guard writes this refusal to a log of its own, so the run's teardown does not fail on this case's purpose.
  const runLog = process.env.GTMWORKS_OFFLINE_LOG, apart = mkdtempSync(join(tmpdir(), 'offline-own-api-'));
  process.env.GTMWORKS_OFFLINE_LOG = join(apart, 'refused.log');
  try {
    await expect(request.get('https://own-api.example.org/v1')).rejects.toThrow(/refused a connection to own-api\.example\.org/);
    expect(readFileSync(process.env.GTMWORKS_OFFLINE_LOG, 'utf8')).toMatch(/^own-api\.example\.org by /);
  } finally { process.env.GTMWORKS_OFFLINE_LOG = runLog; rmSync(apart, { recursive: true, force: true }); }
  expect(outsideRequests.splice(0)).toEqual(['own-api.example.org']);
});

test('the page\'s API client names an outside redirect target and a relative call on an outside base address', async ({ browser, page, outsideRequests }) => {
  const server = createServer((_, response) => response.writeHead(302, { location: 'https://api-redirected.example.org/v1' }).end());
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const elsewhere = await browser.newContext({ baseURL: 'https://api-base.example.org' });
  try {
    await expect(page.request.get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)).rejects.toThrow(/ECONNREFUSED/);
    await expect(elsewhere.request.get('/v1')).rejects.toThrow(/ECONNREFUSED/);
    expect(outsideRequests.splice(0)).toEqual(['api-redirected.example.org', 'api-base.example.org']);
  } finally { server.close(); await elsewhere.close(); }
});

test('a test\'s own requests to this machine still answer, from its page and its API requests', async ({ page }) => {
  const server = createServer((_, response) => response.end('here'));
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  try {
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    expect(await (await page.request.get(local)).text()).toBe('here');
    await page.goto(local);
    await expect(page.locator('body')).toHaveText('here');
  } finally { server.close(); }
});

test.describe('a hook', () => {
  let opened: BrowserContext;
  test.beforeAll(async ({ browser }) => { opened = await browser.newContext(); await probe(await opened.newPage()); });
  test.afterAll(() => opened.close());
  test('an outside request a beforeAll made is kept for the worker, with the test before it, and fails no test', async ({ outsideBetweenTests }) => {
    expect(outsideBetweenTests.splice(0)).toEqual([expect.stringMatching(/^outside\.example\.org \(between tests, /)]);
  });
});

test('a test that leaves an outside request fails', async ({ page }) => {
  test.fail();
  await probe(page);
});

// What a page reports as broken fails its test (#2343): the app's own client error report and Chromium's uncaught error
// both reach the shared fixture, and one a test did not declare fails it naming the message, the source and the path,
// even when every assertion passed. A real Playwright run of the fixture, as a lane runs it, is the only proof.
test('a page error or a client error nobody declares fails the test naming it, and a declared one passes', async () => {
  test.setTimeout(120000);
  mkdirSync(resolve('test-results'), { recursive: true });
  const dir = mkdtempSync(join(resolve('test-results'), 'page-errors-'));
  try {
    writeFileSync(join(dir, 'playwright.config.ts'), `import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: '.', testMatch: 'errors.spec.ts', workers: 1, retries: 0, outputDir: 'out', reporter: [['json', { outputFile: 'report.json' }]] });
`);
    writeFileSync(join(dir, 'errors.spec.ts'), `import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect } from ${JSON.stringify(resolve('tests/offline-browser'))};

async function withServer(run: (base: string) => Promise<void>) {
 const server = createServer((request, response) => {
  if (request.url === '/api/client-errors') { response.writeHead(204).end(); return; }
  response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><p>page</p>');
 });
 await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
 try { await run(\`http://127.0.0.1:\${(server.address() as AddressInfo).port}\`); } finally { server.close(); }
}

test('throws an error in the page nobody declared', async ({ page }) => {
 const raised = page.waitForEvent('pageerror');
 await page.setContent('<p>page</p>');
 await page.evaluate(() => { setTimeout(() => { throw new Error('undeclared page error'); }); });
 await expect(page.locator('p')).toHaveText('page');
 expect((await raised).message).toBe('undeclared page error');
});

test('reports a client error nobody declared', async ({ page }) => {
 await withServer(async base => {
  await page.goto(\`\${base}/somewhere\`);
  await page.evaluate(async () => {
   await fetch('/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'error-page', message: 'undeclared client error', path: '/somewhere' }) });
  });
 });
});

test('declares the errors it provokes', async ({ page, clientErrors }) => {
 clientErrors.expect('declared page error', { source: 'promise', message: 'declared client error' });
 const raised = page.waitForEvent('pageerror');
 await page.setContent('<p>page</p>');
 await page.evaluate(() => { setTimeout(() => { throw new Error('declared page error'); }); });
 await raised;
 await withServer(async base => {
  await page.goto(\`\${base}/somewhere\`);
  await page.evaluate(async () => {
   await fetch('/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'promise', message: 'declared client error', path: '/somewhere' }) });
  });
 });
});

test('names one occurrence the app and Chromium both report once, with the app\\'s source', async ({ page, clientErrors }) => {
 clientErrors.expect({ source: 'promise', message: 'reported after the page error' }, { source: 'promise', message: 'reported before the page error' });
 const report = (message: string) => page.evaluate(async sent => {
  await fetch('/api/client-errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'promise', message: sent, path: '/somewhere' }) });
 }, message);
 const reject = (message: string) => page.evaluate(async sent => { void Promise.reject(new Error(sent)); }, message);
 await withServer(async base => {
  await page.goto(\`\${base}/somewhere\`);
  // Chromium's page error first, then the app's own report of the same rejection: both sides of the dedupe.
  let raised = page.waitForEvent('pageerror');
  await reject('reported after the page error');
  await raised;
  await report('reported after the page error');
  // And the other order: the app's report first, then the page error of the same rejection.
  await report('reported before the page error');
  raised = page.waitForEvent('pageerror');
  await reject('reported before the page error');
  await raised;
 });
});
`);
    const run = await suiteOf(dir);
    const output = run.stdout + run.stderr;
    expect(existsSync(join(dir, 'report.json')), `playwright ended (${run.status ?? 'killed'}) with no report:\n${output}`).toBe(true);
    const results: { title: string; status: string; errors: string[] }[] = [];
    const walk = (suites: { specs?: { title: string; tests: { results: { status: string; errors?: { message: string }[] }[] }[] }[]; suites?: unknown[] }[] = []) => {
      for (const suite of suites) {
        for (const spec of suite.specs ?? []) for (const each of spec.tests) for (const result of each.results) {
          results.push({ title: spec.title, status: result.status, errors: (result.errors ?? []).map(error => error.message.replace(/\u001b\[[0-9;]*m/g, '')) });
        }
        walk(suite.suites as typeof suites);
      }
    };
    walk(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')).suites);
    const resultOf = (title: string) => results.find(result => result.title === title);
    const page = resultOf('throws an error in the page nobody declared');
    expect(page?.status, output).toBe('failed');
    expect(page!.errors.length, `its assertions passed, so its page's error is the only one:\n${output}`).toBe(1);
    expect(page!.errors[0]).toMatch(/source: page, path: blank, message: undeclared page error/);
    const client = resultOf('reports a client error nobody declared');
    expect(client?.status, output).toBe('failed');
    expect(client!.errors.join('\n')).toMatch(/source: error-page, path: \/somewhere, message: undeclared client error/);
    expect(resultOf('declares the errors it provokes')?.status, output).toBe('passed');
    expect(resultOf("names one occurrence the app and Chromium both report once, with the app's source")?.status, output).toBe('passed');
    expect(run.status).not.toBe(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// A page that holds two elements with one id fails its test (#2554), whatever spec it is in: the id, how many elements
// held it and the page's URL are named, for a page the test left open, a context it closed itself and a frame; a page
// of unique ids passes, as does a test that failed on its own, whose page is not read (a duplicate read before its failure
// adds no second error, #2576), and a page the test closes itself is read just before its close. A real Playwright run of the
// fixture, as the errors' proof above.
test('a page with two elements of one id fails its test naming the id and the page, and a page of unique ids passes', async () => {
  test.setTimeout(120000);
  mkdirSync(resolve('test-results'), { recursive: true });
  const dir = mkdtempSync(join(resolve('test-results'), 'duplicate-ids-'));
  try {
    writeFileSync(join(dir, 'playwright.config.ts'), `import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: '.', testMatch: 'ids.spec.ts', workers: 1, retries: 0, outputDir: 'out', reporter: [['json', { outputFile: 'report.json' }]] });
`);
    writeFileSync(join(dir, 'ids.spec.ts'), `import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect } from ${JSON.stringify(resolve('tests/offline-browser'))};

const pages: Record<string, string> = {
 '/duplicated': '<!doctype html><main><section id="md-jobs">one</section><section id="md-jobs">two</section><p id="once">once</p></main>',
 '/unique': '<!doctype html><main><section id="md-jobs">one</section><section id="md-other">two</section><template><i id="md-jobs"></i></template></main>',
};
async function withServer(run: (base: string) => Promise<void>) {
 const server = createServer((request, response) => { response.writeHead(200, { 'content-type': 'text/html' }).end(pages[request.url ?? ''] ?? '<!doctype html><p>page</p>'); });
 await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
 try { await run(\`http://127.0.0.1:\${(server.address() as AddressInfo).port}\`); } finally { server.close(); }
}

test('a page left open with two elements of one id', async ({ page }) => {
 await withServer(async base => {
  await page.goto(\`\${base}/duplicated\`);
  await expect(page.locator('#once')).toHaveText('once');
 });
});

test('a context the test closes itself', async ({ browser }) => {
 await withServer(async base => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(\`\${base}/duplicated\`);
  await context.close();
 });
});

test('a page the test closes itself', async ({ page }) => {
 await withServer(async base => {
  await page.goto(\`\${base}/duplicated\`);
  await page.close();
 });
});

test('a context closed with a duplicate, then a failure of the test', async ({ browser }) => {
 await withServer(async base => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(\`\${base}/duplicated\`);
  await context.close();
  expect(1, 'its own failure after the close').toBe(2);
 });
});

test('a frame of the page', async ({ page }) => {
 await page.setContent('<iframe srcdoc="<i id=inner></i><i id=inner></i>"></iframe><p id="outer"></p>');
 await expect(page.frameLocator('iframe').locator('i')).toHaveCount(2);
});

test('a page of unique ids', async ({ page }) => {
 await withServer(async base => {
  await page.goto(\`\${base}/unique\`);
  await expect(page.locator('#md-other')).toHaveText('two');
 });
});

test('a test that failed on its own names only its own error', async ({ page }) => {
 await withServer(async base => {
  await page.goto(\`\${base}/duplicated\`);
  expect(1, 'its own failure').toBe(2);
 });
});
`);
    const run = await suiteOf(dir);
    const output = run.stdout + run.stderr;
    expect(existsSync(join(dir, 'report.json')), `playwright ended (${run.status ?? 'killed'}) with no report:\n${output}`).toBe(true);
    const results: { title: string; status: string; errors: string[] }[] = [];
    const walk = (suites: { specs?: { title: string; tests: { results: { status: string; errors?: { message: string }[] }[] }[] }[]; suites?: unknown[] }[] = []) => {
      for (const suite of suites) {
        for (const spec of suite.specs ?? []) for (const each of spec.tests) for (const result of each.results) {
          results.push({ title: spec.title, status: result.status, errors: (result.errors ?? []).map(error => error.message.replace(/\u001b\[[0-9;]*m/g, '')) });
        }
        walk(suite.suites as typeof suites);
      }
    };
    walk(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')).suites);
    const resultOf = (title: string) => results.find(result => result.title === title);
    const left = resultOf('a page left open with two elements of one id');
    expect(left?.status, output).toBe('failed');
    expect(left!.errors.join('\n')).toMatch(/id "md-jobs" on 2 elements at http:\/\/127\.0\.0\.1:\d+\/duplicated/);
    expect(left!.errors.join('\n'), 'an id held once is not named').not.toMatch(/id "once"/);
    const closed = resultOf('a context the test closes itself');
    expect(closed?.status, output).toBe('failed');
    expect(closed!.errors.join('\n')).toMatch(/id "md-jobs" on 2 elements at http:\/\/127\.0\.0\.1:\d+\/duplicated/);
    const pageClosed = resultOf('a page the test closes itself');
    expect(pageClosed?.status, output).toBe('failed');
    expect(pageClosed!.errors.join('\n')).toMatch(/id "md-jobs" on 2 elements at http:\/\/127\.0\.0\.1:\d+\/duplicated/);
    const afterClose = resultOf('a context closed with a duplicate, then a failure of the test');
    expect(afterClose?.status, output).toBe('failed');
    expect(afterClose!.errors.join('\n')).toMatch(/its own failure after the close/);
    expect(afterClose!.errors.join('\n'), 'a test that failed by itself keeps only its own error').not.toMatch(/same id/);
    expect(afterClose!.errors.length, afterClose!.errors.join('\n')).toBe(1);
    const frame = resultOf('a frame of the page');
    expect(frame?.status, output).toBe('failed');
    expect(frame!.errors.join('\n')).toMatch(/id "inner" on 2 elements at about:srcdoc/);
    expect(frame!.errors.join('\n')).not.toMatch(/id "outer"/);
    expect(resultOf('a page of unique ids')?.status, output).toBe('passed');
    const own = resultOf('a test that failed on its own names only its own error');
    expect(own?.status, output).toBe('failed');
    expect(own!.errors.join('\n')).toMatch(/its own failure/);
    expect(own!.errors.join('\n')).not.toMatch(/same id/);
    expect(run.status).not.toBe(0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// A context a test opens and leaves open ends with it (#5377): `browser` lives as long as the worker, and Playwright gives a
// failed test the snapshot of the oldest page still open, so one left behind showed another test's page as the failure's.
// One a `beforeAll` opened stays, and a failed test's own stays until Playwright has read it. A real Playwright run of the
// fixture, as the proofs above.
test('a context a test leaves open is closed with it, and a failure shows its own page', async () => {
  test.setTimeout(120000);
  mkdirSync(resolve('test-results'), { recursive: true });
  const dir = mkdtempSync(join(resolve('test-results'), 'left-contexts-'));
  try {
    writeFileSync(join(dir, 'playwright.config.ts'), `import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: '.', testMatch: 'left.spec.ts', workers: 1, retries: 0, outputDir: 'out', reporter: [['json', { outputFile: 'report.json' }]] });
`);
    writeFileSync(join(dir, 'left.spec.ts'), `import { test, expect, type Browser, type BrowserContext } from ${JSON.stringify(resolve('tests/offline-browser'))};

const opened = async (browser: Browser, words: string) => {
 const context = await browser.newContext();
 await (await context.newPage()).setContent(\`<p>\${words}</p>\`);
 return context;
};

test('leaves a context open', async ({ browser }) => { await opened(browser, 'the page left open'); });

test('fails with a page of its own', async ({ browser }) => {
 test.fail();
 await opened(browser, 'the page of the failure');
 throw new Error('its own failure');
});

test('finds none of the failed test', async ({ browser }) => { expect(browser.contexts()).toHaveLength(0); });

test.describe('a hook', () => {
 let kept: BrowserContext;
 test.beforeAll(async ({ browser }) => { kept = await opened(browser, 'the page of the hook'); });
 test.afterAll(() => kept.close());
 test('leaves one beside the hook', async ({ browser }) => { await opened(browser, 'the page beside it'); });
 test('finds the one the hook opened', async ({ browser }) => {
  expect(browser.contexts()).toEqual([kept]);
  await expect(kept.pages()[0].locator('p')).toHaveText('the page of the hook');
 });
});
`);
    const run = await suiteOf(dir);
    const output = run.stdout + run.stderr;
    expect(existsSync(join(dir, 'report.json')), `playwright ended (${run.status ?? 'killed'}) with no report:\n${output}`).toBe(true);
    type Result = { workerIndex: number; errors: { message: string }[]; attachments: { name: string; path?: string }[] };
    type Suite = { specs?: { title: string; ok: boolean; tests: { results: Result[] }[] }[]; suites?: Suite[] };
    const specsOf = (suites: Suite[] = []): NonNullable<Suite['specs']> => suites.flatMap(suite => [...suite.specs ?? [], ...specsOf(suite.suites)]);
    const specs = specsOf(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')).suites);
    const results = specs.flatMap(spec => spec.tests.flatMap(each => each.results));
    const failure = specs.find(spec => spec.title === 'fails with a page of its own')!.tests[0].results[0];
    const shown = readFileSync(failure.attachments.find(attachment => attachment.name === 'error-context')!.path!, 'utf8');
    // The snapshot's own line: the file quotes the test's source too, which holds the same words.
    expect(shown).toMatch(/- paragraph.*: the page of the failure/);
    expect(specs.map(spec => [spec.title, spec.ok]), JSON.stringify(results.map(result => result.errors))).toEqual([
      ['leaves a context open', true], ['fails with a page of its own', true], ['finds none of the failed test', true],
      ['leaves one beside the hook', true], ['finds the one the hook opened', true],
    ]);
    expect(new Set(results.map(result => result.workerIndex)).size, 'one worker ran them all, so its browser was the same').toBe(1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
