// What the component tests' browser did until it connected (#5898). Vitest ends a run whose page never called back with
// "Failed to connect to the browser session ... within the timeout" and nothing of what the page waited for. The
// `components` step (scripts/ci-fast.mjs) turns on Vitest's and Vite's own timeline of the start (DEBUG) and names a file
// for it; here that timeline is taken off the run's output into the file, with the page's requests, WebSockets, console
// and errors and the machine's load between its lines. ci-fast prints the file only when the run ends on that error.

import { appendFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { stripVTControlCharacters } from 'node:util';

// A line of either debug logger when the output is no terminal, as a step's is not: its time, then its namespace.
const timeline = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z (?:vitest:browser|vite:deps)/;
// Vite lists every test file it scans, hundreds of lines: an entry longer than this is cut.
const longest = 40;
const entry = (/** @type {string} */ text) => {
  const lines = stripVTControlCharacters(text).trimEnd().split('\n');
  return `${[...lines.slice(0, longest), ...(lines.length > longest ? [`  ... and ${lines.length - longest} more lines`] : [])].join('\n')}\n`;
};
// Vitest's own last word on the start. From there on the tests' own requests and console, thousands of lines, are left out.
const started = 'vitest:browser:pool all sessions are created';

/**
 * @param {string} file
 * @param {Pick<import('playwright').BrowserType, 'launch'>} chromium the object Vitest launches the browser with
 * @param {{ write: (...args: any[]) => boolean }} output where the debug loggers write
 */
export function recordStart(file, chromium, output = process.stderr) {
  let over = false;
  writeFileSync(file, '');
  const keep = (/** @type {string} */ text) => { if (!over) appendFileSync(file, text); };
  const say = (/** @type {string} */ text) => keep(`${new Date().toISOString()} ${text.slice(0, 1000)}\n`);
  // Whether a slow start was short of processor time: the load beside the cores it has.
  const load = setInterval(() => say(`machine: load ${loadavg()[0].toFixed(1)}`), 5000).unref();

  const write = output.write.bind(output);
  output.write = (/** @type {any[]} */ ...args) => {
    if (typeof args[0] !== 'string' || !timeline.test(args[0])) return write(...args);
    keep(entry(args[0]));
    if (args[0].includes(started)) { over = true; clearInterval(load); }
    return true;
  };

  let contexts = 0;
  const watch = (/** @type {import('playwright').BrowserContext} */ context) => {
    const name = `page ${++contexts}:`;
    context.on('request', request => say(`${name} asked for ${request.url()}`));
    context.on('requestfinished', request => say(`${name} got ${request.url()}`));
    context.on('requestfailed', request => say(`${name} did not get ${request.url()}: ${request.failure()?.errorText ?? 'no reason given'}`));
    context.on('response', response => { if (response.status() >= 400) say(`${name} was answered ${response.status()} for ${response.url()}`); });
    context.on('console', message => say(`${name} console ${message.type()}: ${message.text()}`));
    context.on('weberror', error => say(`${name} error: ${error.error().stack ?? error.error()}`));
    context.on('page', page => page.on('websocket', socket => {
      say(`${name} opened the WebSocket ${socket.url()}`);
      socket.on('socketerror', error => say(`${name} WebSocket error: ${error}`));
      socket.on('close', () => say(`${name} WebSocket closed: ${socket.url()}`));
    }));
  };
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async options => {
    const browser = await launch(options);
    browser.on('context', watch);
    return browser;
  };
}
