import type { BrowserContext } from '@playwright/test';
import { MOST, seedOf } from './fake-hermes-disorder.mjs';

// The disorderly page (#4455, after the fake Engine's of #2756 and the Plan board's of #3082): under `FAKE_ENGINE_DISORDER=<seed>`
// each answer of gtmworks's own API to a page is held a moment from the seed, and of two reads of one address that are out
// together the newer one is answered first. The fake Engine disorders what the server is told; this disorders what the page
// is told, which is where a screen that draws its reads as they land goes back in time, whichever screen it is: the
// sidebar, the Kanban board, Settings, Numbers. A race then fails on the seed's first run instead of one run in fifty.
//
// It never does what a real network cannot: a request is sent as the page sends it, its answer comes whole and unchanged,
// and only when it comes is chosen. A write's answer and a stream (a chat's live lines) are left as they are. The
// delays are drawn as the fake Engine draws them, from the seed, the address with its ids taken out, and how many came
// before on the page. They are timed by the browser's own deadline, which a test's fake clock never moves.

/** The longest an older answer waits for a newer one, in milliseconds: inside a test's own waits. */
const mostBehind = 1500;

// Runs in the page before any script of its own; serialised by Playwright, so it holds nothing from this file.
const disorderly = ({ seed, most, behind }: { seed: number, most: number, behind: number }) => {
  const real = window.fetch;
  const hash = (text: string) => { let value = 0x811c9dc5; for (let at = 0; at < text.length; at++) { value ^= text.charCodeAt(at); value = Math.imul(value, 0x01000193) >>> 0; } return value; };
  const draw = (state: number) => { let t = (state + 0x6d2b79f5) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const wait = (ms: number) => ms <= 0 ? Promise.resolve() : new Promise<void>(over => AbortSignal.timeout(ms).addEventListener('abort', () => over()));
  const task = () => new Promise<void>(next => { const channel = new MessageChannel(); channel.port1.onmessage = () => { channel.port1.close(); next(); }; channel.port2.postMessage(0); });
  type Out = { taken: Promise<void>, over: () => void };
  const out = new Map<string, Out[]>(); const seen = new Map<string, number>();
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    const asked = new Request(input instanceof Request ? input.url : new URL(String(input), document.baseURI)).url, url = new URL(asked);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method !== 'GET' || url.origin !== location.origin || !url.pathname.includes('/api/') || /(conversation|team-chat)-live$|\/reads$|health$/.test(url.pathname)) return real.call(window, input, init);
    const kind = url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '#').replace(/\d+/g, '#');
    const n = seen.get(kind) ?? 0; seen.set(kind, n + 1);
    const value = draw((seed ^ hash(`page ${kind}#${n}`)) >>> 0);
    let over = () => {}; const mine: Out = { taken: new Promise<void>(done => { over = done; }), over: () => over() };
    const line = out.get(url.href) ?? []; out.set(url.href, [...line, mine]);
    const gone = () => { mine.over(); out.set(url.href, (out.get(url.href) ?? []).filter(one => one !== mine)); };
    return real.call(window, input, init).then(async response => {
      await wait(value < 0.5 ? 0 : Math.round((value - 0.5) * 2 * most));
      // A read of the same address asked since is answered first, and what the page makes of it drawn, before this one lands.
      const newer = () => { const now = out.get(url.href) ?? []; return now.slice(now.indexOf(mine) + 1); };
      await Promise.race([(async () => { for (let next = newer(); next.length; next = newer()) await next.at(-1)!.taken; })(), wait(behind)]);
      const json = response.json.bind(response);
      response.json = async () => { try { return await json(); } finally { void task().then(task).then(gone); } };
      // An answer the page reads some other way, or not at all, holds no older one back for long.
      void wait(100).then(gone);
      return response;
    }, error => { gone(); throw error; });
  };
};

/** Puts the context's pages in disorder when the run has a seed (tests/offline-browser.ts calls it for each context). */
export async function disorderPages(context: BrowserContext, seed = seedOf(process.env.FAKE_ENGINE_DISORDER)) {
  if (seed !== null) await context.addInitScript(disorderly, { seed, most: MOST, behind: mostBehind });
}
