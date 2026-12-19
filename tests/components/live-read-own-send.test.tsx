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

test('the page\'s own send answered while the live read for the next Turn is out sets the Agent working at once', async () => {
 // The live read stays out: the Engine has not told it of any Turn yet.
 const asked: string[] = [];
 vi.stubGlobal('fetch', (url: string) => { asked.push(url); return new Promise<Response>(() => {}); });
 const held: { run: Run | null } = { run: null };
 await render(<Probe seen={run => { held.run = run; }}/>);
 const probe = () => document.querySelector('p')!;
 // The read that looks for the next Turn after one's end: the page follows, but no Agent works until it finds one.
 held.run!.follow(true);
 await expect.poll(() => probe().dataset.following).toBe('true');
 expect(probe().dataset.working).toBe('false');
 // The page's own send is answered with its Turn's name while that read is still out.
 held.run!.follow(false, false, 't-2');
 await expect.poll(() => probe().dataset.working).toBe('true');
 // One live read stays out: the send's Turn is followed once that read ends, not by a second read beside it.
 expect(asked.filter(url => url.startsWith('/api/conversation-live?'))).toHaveLength(1);
});
