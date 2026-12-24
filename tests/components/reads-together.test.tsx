import { afterEach, expect, test, vi } from 'vitest';
import { mostTogether, read } from '@/lib/together.mjs';
import { readsApart } from './reads-apart';

// #4510: the reads a page's parts ask in the same moment go as one request, and each part is given its own answer as it lands.
const part = (name: string) => `/api/settings-parts?company=co-1&part=${name}`;
const sent = (calls: unknown[][]) => calls.map(([address]) => String(address));
const togetherIn = (address: string) => new URL(address, 'http://gtm.test').searchParams.getAll('read');
afterEach(() => { vi.unstubAllGlobals(); });

test('reads asked in the same moment are one request, an address asked twice is read once, and a read asked alone keeps its own address', async () => {
 const fetch = vi.fn(readsApart(address => Response.json({ of: address }, { status: address.includes('projects') ? 403 : 200 }))); vi.stubGlobal('fetch', fetch);
 const abouts = part('abouts'), projects = '/api/projects?company=co-1&person=p-1';
 const answers = await Promise.all([read(abouts), read(projects), read(abouts)]);
 expect(await Promise.all(answers.map(one => one.json()))).toEqual([{ of: abouts }, { of: projects }, { of: abouts }]);
 expect(answers.map(one => one.status), 'a refusal is its own read\'s').toEqual([200, 403, 200]);
 expect(sent(fetch.mock.calls)).toHaveLength(1);
 expect(togetherIn(sent(fetch.mock.calls)[0])).toEqual([abouts, projects]);
 await read(abouts);
 expect(sent(fetch.mock.calls)[1]).toBe(abouts);
 // A read that is not one of those goes at once, whatever is asked beside it.
 void read(abouts); void read('/api/sidebar?company=co-1');
 expect(sent(fetch.mock.calls)[2]).toBe('/api/sidebar?company=co-1');
});

test('an answer is given as it lands, while the others are still being read', async () => {
 let release = () => {}; const held = new Promise<void>(done => { release = done; });
 vi.stubGlobal('fetch', readsApart(async address => { if (address.includes('abouts')) await held; return Response.json({ of: address }); }));
 let slow = false; const first = read(part('abouts')).then(() => { slow = true; });
 await read(part('presence'));
 expect(slow).toBe(false);
 release(); await first;
});

test('a part that leaves takes its own read back, and the request ends once every part has left', async () => {
 let ended = false;
 vi.stubGlobal('fetch', (_address: string, init: RequestInit) => new Promise<Response>((_, reject) => { init.signal!.addEventListener('abort', () => { ended = true; reject(init.signal!.reason); }); }));
 const one = new AbortController(), other = new AbortController();
 const reads = [read(part('abouts'), { signal: one.signal }), read(part('presence'), { signal: other.signal })].map(each => each.then(() => 'answered', () => 'left'));
 await new Promise(done => setTimeout(done, 40));
 one.abort(); expect(await reads[0]).toBe('left'); expect(ended).toBe(false);
 other.abort(); expect(await reads[1]).toBe('left'); expect(ended).toBe(true);
});

// #4691: React's development double mount leaves and asks again in one pass.
test('a part that asks a read just as another part leaves it is given its answer', async () => {
 const fetch = vi.fn(async (address: string, init: RequestInit) => { init.signal?.throwIfAborted(); return Response.json({ of: address }); }); vi.stubGlobal('fetch', fetch);
 const leaves = new AbortController(), left = read(part('abouts'), { signal: leaves.signal }).then(() => 'answered', () => 'left');
 leaves.abort();
 expect(await (await read(part('abouts'))).json()).toEqual({ of: part('abouts') });
 expect(await left).toBe('left');
 expect(sent(fetch.mock.calls)).toEqual([part('abouts')]);
});

test('a server that has no such route, or an answer cut short, has each read ask its own route', async () => {
 const asked: string[] = [];
 for (const together of [() => new Response('{}', { status: 404 }), () => new Response(`0 200 ${JSON.stringify({ of: part('abouts') })}\n1 20`)]) {
  asked.length = 0;
  vi.stubGlobal('fetch', async (address: string) => { asked.push(address); return address.startsWith('/api/reads?') ? together() : Response.json({ of: address }); });
  const answers = await Promise.all([part('abouts'), part('presence')].map(address => read(address).then(one => one.json())));
  expect(answers).toEqual([{ of: part('abouts') }, { of: part('presence') }]);
  expect(asked.at(-1)).toBe(part('presence'));
 }
 expect(asked, 'the read that was answered is not asked again').toHaveLength(2);
});

test('more reads than one request holds go in several', async () => {
 const fetch = vi.fn(readsApart(address => Response.json({ of: address }))); vi.stubGlobal('fetch', fetch);
 const reads = Array.from({ length: mostTogether + 2 }, (_, at) => `/api/agent-screen?company=co-1&agent=ag-${at}`);
 expect(await Promise.all(reads.map(address => read(address).then(async one => (await one.json()).of)))).toEqual(reads);
 expect(sent(fetch.mock.calls).map(address => togetherIn(address).length)).toEqual([mostTogether, 2]);
});

test('an answer that holds a line separator someone pasted is read once', async () => {
 const fetch = vi.fn(readsApart(address => Response.json({ of: address, said: 'one\u2028two\u2029three' }))); vi.stubGlobal('fetch', fetch);
 const answers = await Promise.all([part('abouts'), part('presence')].map(address => read(address).then(one => one.json())));
 expect(answers.map(one => one.said)).toEqual(['one\u2028two\u2029three', 'one\u2028two\u2029three']);
 expect(fetch).toHaveBeenCalledTimes(1);
});
