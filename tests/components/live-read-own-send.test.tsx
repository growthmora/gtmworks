import { afterEach, expect, test, vi } from 'vitest';
import { useEffect } from 'react';
import { render } from 'vitest-browser-react';
import { useEngineRun } from '@/app/conversation/engine-run';

// #3741: a Turn ended and the live read that looks for the next one is still out when the page's own send (a message the
// queue handed over, a live voice call's spoken one) is answered. The Agent is working on it from that answer, as on any
// send of the page: a read of the session that holds the sent message, landing before the live read finds its Turn, must
// not draw the Agent as done, or a live voice call is told the Agent is done while its own Turn runs and never says its reply.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { vi.unstubAllGlobals(); });

type Run = ReturnType<typeof useEngineRun>;
function Probe({seen}:{seen:(run:Run)=>void}) {
 const run = useEngineRun('co-1', 'cv-own', false, async () => 'read', () => {});
 useEffect(() => { seen(run); });
 return <p data-working={String(run.working)} data-following={String(run.following)}/>;
}

// A live read the test answers line by line, and ends.
function liveReads() {
 const reads: { push: (line: object) => void, end: () => void }[] = [];
 const asked: string[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  asked.push(url);
  if (!url.startsWith('/api/conversation-live?')) return new Promise<Response>(() => {});
  let push: (line: object) => void = () => {}; let end = () => {};
  const stream = new ReadableStream<Uint8Array>({ start: controller => { push = line => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`)); end = () => controller.close(); } });
  reads.push({ push: line => push(line), end: () => end() });
  return Promise.resolve(new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } }));
 });
 return { reads, asked };
}

test('the page\'s own send answered while the live read for the next Turn is out sets the Agent working at once, until its Turn ends', async () => {
 const { reads, asked } = liveReads();
 const held: { run: Run | null } = { run: null };
 await render(<Probe seen={run => { held.run = run; }}/>);
 const probe = () => document.querySelector('p')!;
 // The read that looks for the next Turn after one's end: the page follows, but no Agent works until it finds one.
 held.run!.follow(true);
 await expect.poll(() => probe().dataset.following).toBe('true');
 expect([reads.length, probe().dataset.working]).toEqual([1, 'false']);
 // The page's own send is answered with its Turn's name while that read is still out.
 held.run!.follow(false, false, 't-2');
 await expect.poll(() => probe().dataset.working).toBe('true');
 // One live read stays out: the send's Turn is followed once that read ends, not by a second read beside it.
 expect(asked.filter(url => url.startsWith('/api/conversation-live?'))).toHaveLength(1);
 // That read found no Turn; the next one asks for the send's Turn by its name, and the Agent works on until it ends.
 reads[0].push({ end: 'none' }); reads[0].end();
 await expect.poll(() => reads.length).toBe(2);
 expect(asked.at(-1)).toContain('turn=t-2');
 expect(probe().dataset.working).toBe('true');
 reads[1].push({ run: 't-2', steps: [], now: null });
 reads[1].push({ end: 'ended', run: 't-2' }); reads[1].end();
 await expect.poll(() => probe().dataset.working).toBe('false');
 // After the end the page looks for a next Turn, and finds none: nothing is left working or followed.
 await expect.poll(() => reads.length).toBe(3);
 reads[2].push({ end: 'none' }); reads[2].end();
 await expect.poll(() => probe().dataset.following).toBe('false');
 expect(probe().dataset.working).toBe('false');
});

// #4665: a sidebar poll sent before a Turn's end still names that Turn as open, so the page looks for it again: while the read of
// a rate limit's waiting retry is open, or once the person cancelled the retry and its end was told. No Turn is found open, so
// the line that says why there is no reply stays, with what Try again sends; it goes once a Turn is found.
const cancelled = { end: 'ended', run: 'r-1', outcome: 'stopped', cause: 'rateLimit', resetsAt: '2030-01-01T09:00:00.000Z' };
for (const when of ['while the retry waits', 'after its end was told'] as const) test(`a late sidebar poll ${when} keeps the line that says why a cancelled retry has no reply, until a Turn is found`, async () => {
 const { reads } = liveReads();
 const held: { run: Run | null } = { run: null };
 const none = async (read: number) => { await expect.poll(() => reads.length).toBe(read + 1); reads[read].push({ end: 'none' }); reads[read].end(); };
 await render(<Probe seen={run => { held.run = run; }}/>);
 held.run!.follow(true);
 await expect.poll(() => reads.length).toBe(1);
 reads[0].push({ retry: { run: 'r-1', in: 600_000 } });
 await expect.poll(() => held.run!.retry?.run).toBe('r-1');
 if (when === 'while the retry waits') held.run!.follow(false, true);
 reads[0].push(cancelled); reads[0].end();
 await none(1);
 await expect.poll(() => held.run!.following).toBe(false);
 if (when === 'after its end was told') { held.run!.follow(false, true); await expect.poll(() => held.run!.following).toBe(true); await none(2); await expect.poll(() => held.run!.following).toBe(false); }
 expect(held.run!.unfinished).toMatchObject({ run: 'r-1', cause: 'rateLimit' });
 expect(held.run!.retry).toBeNull();
 expect(document.querySelector('p')!.dataset.working).toBe('false');
 const last = reads.length;
 held.run!.follow(false, true);
 await expect.poll(() => reads.length).toBe(last + 1);
 reads[last].push({ run: 'r-2', steps: [], now: null });
 await expect.poll(() => held.run!.view?.run).toBe('r-2');
 expect(held.run!.unfinished).toBeNull();
});
