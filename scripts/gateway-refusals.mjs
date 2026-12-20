// Each answer a browser lane's production gateway made itself (#3789, ADR 0071), read from the gateway's error log that
// scripts/lane-gateway.mjs keeps for the lane: the browser suite's teardown (tests/offline-teardown.ts) fails the run
// naming each, so a gateway refusal names itself instead of reading as a flaky page. Apart from lane-gateway.mjs, which
// starts Docker, so the teardown loads no child process (tests/blocking-calls.json).
import { existsSync, readFileSync } from 'node:fs';

// The error log's lines of an answer nginx made itself: the web server could not be reached or named, or its answer's
// head never came whole (too big for the buffer, too slow, cut). A line about a body already on its way is not one: its
// status was sent before.
const refusal = /^(\S+ \S+) \[(?:error|crit|alert|emerg)\] \d+#\d+: (?:\*\d+ )?(.*?(?:while connecting to upstream|while reading response header from upstream|while sending request to upstream|could not be resolved|no live upstreams)[^,]*)(?:,.*?request: "([^"]*)")?/;
/** Each answer the gateway made itself, from its error log: when, the request and nginx's reason. */
export function gatewayRefusals(/** @type {string} */ log) {
 return log.split('\n').flatMap(line => {
  const found = refusal.exec(line);
  return found ? [{ at: found[1], request: found[3] ?? '(no request)', reason: found[2] }] : [];
 });
}
/** The first line a lane's gateway log starts with: the test run it belongs to (GTMWORKS_TEST_RUN, playwright.config.ts). */
export const runLine = (/** @type {string} */ run) => `gtmworks test run ${run}`;

/**
 * Fails naming each answer a lane's gateway made itself in this test run (#3789). A log of another run, or none (a run
 * that started no gateway), is not read.
 * @param {string[]} logs the lanes' gateway logs @param {string|undefined} run this run's GTMWORKS_TEST_RUN
 */
export function assertNoGatewayRefusal(logs, run = process.env.GTMWORKS_TEST_RUN) {
 if (!run) return;
 const found = logs.filter(log => existsSync(log)).flatMap(log => {
  const text = readFileSync(log, 'utf8');
  if (text.split('\n', 1)[0] !== runLine(run)) return [];
  return gatewayRefusals(text).map(({ at, request, reason }) => `${log}: ${at} ${request}: ${reason}`);
 });
 if (found.length) throw new Error(`The production gateway answered ${found.length} request${found.length === 1 ? '' : 's'} itself, never reaching a page (scripts/install-nginx.conf, #3789):\n${found.join('\n')}`);
}
