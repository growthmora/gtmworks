// What the component tests' browser did until it connected (#5898). Vitest ends a run whose page never called back with
// "Failed to connect to the browser session ... within the timeout" and nothing of what the page waited for. The
// `components` step (scripts/ci-fast.mjs) turns on Vitest's and Vite's own timeline of the start (DEBUG) and names a file
// for it; here that timeline is taken off the run's output into the file, with the page's requests, WebSockets, console
// and errors and the machine's load between its lines. ci-fast prints the file only when the run ends on that error.

import { appendFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, loadavg } from 'node:os';
import { stripVTControlCharacters } from 'node:util';

// A line of either debug logger when the output is no terminal, as a step's is not: its time, then its namespace.
const timeline = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z (?:vitest:browser|vite:deps)/;
// Vite lists every test file it scans, hundreds of lines: an entry longer than this is cut.
const maxLines = 40;
const entry = (/** @type {string} */ text) => {
  const lines = stripVTControlCharacters(text).trimEnd().split('\n');
  return `${[...lines.slice(0, maxLines), ...(lines.length > maxLines ? [`  ... and ${lines.length - maxLines} more lines`] : [])].join('\n')}\n`;
};
// The tests' own requests and console, thousands of lines, are left out: a session's from its first test on, as one page
// may run tests while another never connects, and everything once Vitest says the last session's start is over.
const firstTest = /^\S+ vitest:browser:pool \[([\w-]+)\] run test /;
const allConnected = 'vitest:browser:pool all sessions are created';

/**
 * @param {string} file
 * @param {Pick<import('playwright').BrowserType, 'launch'>} chromium the object Vitest launches the browser with
 * @param {{ write: (...args: any[]) => boolean }} output where the debug loggers write
 */
export function recordStart(file, chromium, output = process.stderr) {
  let over = false;
  /** @type {Set<string | null | undefined>} */
  const testing = new Set();
  // A file that cannot be written loses the record, not the run.
  const keep = (/** @type {string} */ text, add = appendFileSync) => { if (!over) try { add(file, text); } catch { over = true; } };
  keep('', writeFileSync);
  const say = (/** @type {string} */ text) => keep(`${new Date().toISOString()} ${text.slice(0, 1000)}\n`);
  // Whether a slow start was short of processor time: the load beside the cores it has.
  const sayLoad = () => say(`machine: load ${loadavg()[0].toFixed(1)} on ${availableParallelism()} cores`);
  sayLoad();
  const load = setInterval(sayLoad, 5000).unref();

  const write = output.write.bind(output);
  output.write = (/** @type {any[]} */ ...args) => {
    if (typeof args[0] !== 'string' || !timeline.test(args[0])) return write(...args);
    if (!testing.has(args[0].match(/ \[([\w-]+)\]/)?.[1])) keep(entry(args[0]));
    const session = args[0].match(firstTest)?.[1];
    if (session) testing.add(session);
    if (args[0].includes(allConnected)) { over = true; clearInterval(load); }
    return true;
  };

  let contexts = 0;
  const watch = (/** @type {import('playwright').BrowserContext} */ context) => {
    const name = `page ${++contexts}:`;
    // The page's first request is for Vitest's own page, whose address names the session.
    /** @type {string | null | undefined} */
    let session;
    const sayPage = (/** @type {string} */ text) => { if (!testing.has(session)) say(`${name} ${text}`); };
    context.on('request', request => { session ??= new URL(request.url()).searchParams.get('sessionId'); sayPage(`asked for ${request.url()}`); });
    context.on('requestfinished', request => sayPage(`got ${request.url()}`));
    context.on('requestfailed', request => sayPage(`did not get ${request.url()}: ${request.failure()?.errorText ?? 'no reason given'}`));
    context.on('response', response => { if (response.status() >= 400) sayPage(`was answered ${response.status()} for ${response.url()}`); });
    context.on('console', message => sayPage(`console ${message.type()}: ${message.text()}`));
    context.on('weberror', error => sayPage(`error: ${error.error().stack ?? error.error()}`));
    context.on('page', page => page.on('websocket', socket => {
      sayPage(`opened the WebSocket ${socket.url()}`);
      socket.on('socketerror', error => sayPage(`WebSocket error: ${error}`));
      socket.on('close', () => sayPage(`WebSocket closed: ${socket.url()}`));
    }));
  };
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async options => {
    const browser = await launch(options);
    browser.on('context', watch);
    return browser;
  };
}
