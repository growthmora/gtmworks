// Why a component test file did not load (#5075). The page that imports it says only "Failed to fetch dynamically imported
// module"; Playwright knows the reason, so vitest.config.mts has each module request that failed or was refused written to
// the run's output. Only modules: a screen's own requests are refused and dropped by tests on purpose, hundreds in a run.

// Chromium drops the requests it has pending when an address of the machine appears or goes, those to localhost
// included, and no launch option turns that off. `./ci.sh fast` keeps its own such tests apart (scripts/ci-fast.mjs, `networkTests`).
const reasons = { 'net::ERR_NETWORK_CHANGED': ' (a network interface of this machine came or went, as when a Docker network is made or removed; run the component tests again without it)' };

/** @param {import('playwright').BrowserContext} context @param {(line: string) => void} write */
export function watchModules(context, write = line => process.stderr.write(line)) {
  const say = (/** @type {import('playwright').Request} */ request, /** @type {string} */ why) => {
    if (request.resourceType() === 'script') write(`component tests: the module ${request.url()} did not load: ${why}\n`);
  };
  context.on('requestfailed', request => { const why = request.failure()?.errorText ?? 'no reason given'; say(request, why + (reasons[/** @type {keyof typeof reasons} */ (why)] ?? '')); });
  context.on('response', response => { if (response.status() >= 400) say(response.request(), `status ${response.status()}`); });
}
