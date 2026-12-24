import { expect, vi } from 'vitest';

// The page's requests held, so a test lands their answers in the order it chooses (#4455): a screen that orders its reads
// (lib/read-order.ts) draws the same whichever lands last, and one that does not shows it on every run, not one in fifty.
// Each request waits for its test to answer it. `nth` waits until the n-th request the words name was made.
export type Held = { url: string, method: string, body: string, answer: (body: unknown, status?: number) => void, fail: () => void };
export function holdReads() {
 const asked: Held[] = [];
 vi.stubGlobal('fetch', (url: string | URL | Request, init?: RequestInit) => new Promise<Response>((done, lost) => {
  asked.push({ url: String(url instanceof Request ? url.url : url), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : '',
   answer: (body, status = 200) => done(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })), fail: () => lost(new TypeError('Failed to fetch')) });
 }));
 const of = (words: string, method = 'GET') => asked.filter(one => one.method === method && one.url.includes(words));
 const nth = async (words: string, n: number, method = 'GET') => {
  await expect.poll(() => of(words, method).length, { message: `${method} ${words} asked ${n} times` }).toBeGreaterThanOrEqual(n);
  return of(words, method)[n - 1];
 };
 return { asked, of, nth };
}
