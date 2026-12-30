import { expect, vi } from 'vitest';

// The page's requests held, so a test lands their answers in the order it chooses (#4455): a screen that orders its reads
// (lib/read-order.ts) draws the same whichever lands last, and one that does not shows it on every run, not one in fifty.
// Each request waits for its test to answer it, and `await one.answer(…)` goes on once the page took the answer and drew what it
// made of it, so a test can say that a late answer changed nothing. `nth` waits until the n-th request the words name was made.
export type Held = { url: string, method: string, body: string, answer: (body: unknown, status?: number) => Promise<void>, fail: () => void };
// The page's next task: React draws what an answer changed in a task it asked for before this one.
const nextTask = () => new Promise<void>(next => { const channel = new MessageChannel(); channel.port1.onmessage = () => { channel.port1.close(); next(); }; channel.port2.postMessage(0); });
export function holdReads() {
 const asked: Held[] = [];
 vi.stubGlobal('fetch', (url: string | URL | Request, init?: RequestInit) => new Promise<Response>((done, lost) => {
  asked.push({ url: String(url instanceof Request ? url.url : url), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : '',
   answer: (body, status = 200) => new Promise(taken => {
    const response = new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const json = response.json.bind(response);
    response.json = async () => { const read = await json(); void nextTask().then(nextTask).then(taken); return read; };
    done(response);
   }), fail: () => lost(new TypeError('Failed to fetch')) });
 }));
 const of = (words: string, method = 'GET') => asked.filter(one => one.method === method && one.url.includes(words));
 const nth = async (words: string, n: number, method = 'GET') => {
  await expect.poll(() => of(words, method).length, { message: `${method} ${words} asked ${n} times` }).toBeGreaterThanOrEqual(n);
  return of(words, method)[n - 1];
 };
 return { asked, of, nth };
}
