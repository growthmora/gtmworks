import { afterEach, expect, test, vi } from 'vitest';
import { act, useEffect, useState, type ComponentProps, type ComponentType } from 'react';
import { render } from 'vitest-browser-react';
import { SidebarLive, SidebarRegion, AgentTile, askForTabs, useAgentLost, useSidebarBoards, useSidebarRefresh } from '@/app/sidebar-live';
import { ShellPlace } from '@/app/shell-place';
import { ToastHost } from '@/app/toast';
import { useReportRun, type WatchedRun } from '@/lib/live-runs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

const refresh = vi.hoisted(() => vi.fn());
const segments = vi.hoisted(() => ({ now: [] as string[] }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh }), usePathname: () => '/c/pq/home', useSearchParams: () => new URLSearchParams(), useSelectedLayoutSegments: () => segments.now }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { refresh.mockClear(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const visibility = (state: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
afterEach(() => visibility('visible'));

// The sidebar: one Agent the reader sees, idle when the page was drawn.
const sidebar = () => render(<>
 <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}>
  <ul><li><AgentTile agent="reach" href="/c/pq/chat/reach" named={['Reach', 'Runs the ads.']} title="Reach"><bdi>Reach</bdi></AgentTile></li></ul>
 </SidebarLive>
</>);
const answer = (agents: Record<string, string>) => new Response(JSON.stringify({ agents }));

test('an Agent that fails while the page shows looks stuck in the sidebar within 5 seconds, with no page move', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const asked = vi.fn<(url: string) => void>();
 vi.stubGlobal('fetch', async (url: string) => { asked(url); return answer({ reach: 'stuck' }); });
 const screen = await sidebar();
 const tile = screen.getByRole('link', { name: 'Reach · Runs the ads. · Idle' });
 await expect.element(tile).toBeVisible();
 await vi.advanceTimersByTimeAsync(5000);
 expect(asked.mock.calls[0][0]).toBe('/api/sidebar?company=co-1&person=p-1');
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Stuck' })).toBeVisible();
 expect(screen.container.querySelector('.agent-tile .dot')?.className).toBe('dot dot--stuck');
});

test('a hidden tab asks nothing, and asks again once it shows', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const asked = vi.fn();
 vi.stubGlobal('fetch', async () => { asked(); return answer({ reach: 'working' }); });
 visibility('hidden');
 const screen = await sidebar();
 await vi.advanceTimersByTimeAsync(15000);
 expect(asked).not.toHaveBeenCalled();
 visibility('visible');
 await vi.advanceTimersByTimeAsync(5000);
 expect(asked).toHaveBeenCalledTimes(1);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Working' })).toBeVisible();
});

// #4436: an answer left unread keeps its request open for as long as the page lives.
test('an answer that lands after the sidebar has gone is read to its end, and drawn nowhere', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const landed = answer({ reach: 'stuck' });
 let land = () => {};
 vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { land = () => resolve(landed); }));
 const screen = await sidebar();
 await vi.advanceTimersByTimeAsync(5000);
 await screen.unmount();
 land();
 await vi.waitFor(() => expect(landed.bodyUsed).toBe(true));
 expect(refresh).not.toHaveBeenCalled();
});

test('one poll carries the Agents\' states', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const asked = vi.fn();
 vi.stubGlobal('fetch', async () => { asked(); return answer({ reach: 'waiting' }); });
 const screen = await sidebar();
 await vi.advanceTimersByTimeAsync(5000);
 expect(asked).toHaveBeenCalledTimes(1);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Waiting on you' })).toBeVisible();
});


// #1433: an Administrator hides an Agent from the reader, or shows them one, while their page is open. The poll answers
// the Agents they see now; a list that differs from the one drawn draws the page again, once, so the hidden Agent's
// tile goes and the shown one's comes, with no reload.
test('an Agent shown to the reader while the page is open draws the page again, once', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const states = ['idle', 'working', 'stuck'];
 vi.stubGlobal('fetch', async () => answer({ reach: states.shift() ?? 'stuck', seo: 'idle' }));
 const screen = await sidebar();
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
 // The same answer again asks for nothing more: a draw that still lists the old Agents is not asked for again and again.
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Working' })).toBeVisible();
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Stuck' })).toBeVisible();
 expect(refresh).toHaveBeenCalledTimes(1);
});

test('an Agent hidden from the reader while the page is open draws the page again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 vi.stubGlobal('fetch', async () => answer({}));
 await sidebar();
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
});

test('the Agents the page was drawn with, answered again, draw nothing again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 vi.stubGlobal('fetch', async () => answer({ reach: 'working' }));
 const screen = await sidebar();
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Working' })).toBeVisible();
 expect(refresh).not.toHaveBeenCalled();
});

test('Agents asked for again after the answer came back to the drawn ones draw the page again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 // The first draw asked for fails (the page keeps Reach alone); the Administrator turns the switch back, then on again.
 const answers: Record<string, string>[] = [{ reach: 'idle', seo: 'idle' }, { reach: 'working' }, { reach: 'stuck', seo: 'idle' }];
 vi.stubGlobal('fetch', async () => answer(answers.shift() ?? { reach: 'stuck', seo: 'idle' }));
 const screen = await sidebar();
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Working' })).toBeVisible();
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
});

test('a draw that lists other Agents than the ones asked for asks again for them', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 // The page drawn again after the first ask lists Reach and Ads (the switch moved twice meanwhile); the poll then answers
 // Reach and SEO again, which that draw does not show.
 vi.stubGlobal('fetch', async () => answer({ reach: 'idle', seo: 'idle' }));
 const drawn = (agents: string[]) => <>
  <SidebarLive person="p-1" company="co-1" agents={agents} states={Object.fromEntries(agents.map(agent => [agent, 'idle' as const]))}>
   <ul><li><AgentTile agent="reach" href="/c/pq/chat/reach" named={['Reach', 'Runs the ads.']} title="Reach"><bdi>Reach</bdi></AgentTile></li></ul>
  </SidebarLive>
 </>;
 const screen = await render(drawn(['reach']));
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
 await screen.rerender(drawn(['reach', 'ads']));
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
});

test('a draw that did not show the Agents answered is asked for again a minute later, not every 5 seconds', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 // The page keeps drawing Reach alone (its read failed) while the poll answers Reach and SEO.
 const asked = vi.fn();
 vi.stubGlobal('fetch', async () => { asked(); return answer({ reach: 'idle', seo: 'idle' }); });
 await sidebar();
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
 // The poll asks again only after it handled its last answer: with 12 asked, 11 answers were handled, one draw asked for.
 while (asked.mock.calls.length < 12) { const before = asked.mock.calls.length; await vi.advanceTimersByTimeAsync(5000); await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(before + 1)); }
 expect(refresh).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
});

// #2856: a part of the page that streams in late (the Agent details panel in its own Suspense boundary) is put together
// in the browser only after the page around it is. When the sidebar's store moved meanwhile (a Turn ended and the sidebar
// asked at once), that part must first be put together with the state the server drew it with, then follow the store,
// never read the moved state while matching the server's copy, which React refuses (#418) and draws again from nothing.
test('a part streamed in late is put together with the state the server drew, then follows the store that moved meanwhile', async () => {
 const { hydrateRoot } = await import('react-dom/client');
 const { renderToReadableStream } = await import('react-dom/server');
 const { Suspense, lazy, act } = await import('react');
 const { useAgentState } = await import('@/app/sidebar-live');
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 vi.stubGlobal('fetch', async () => answer({ reach: 'idle' }));
 const State = () => <p data-testid="state">{useAgentState('reach')}</p>;
 let release = () => {};
 const Late = lazy(() => new Promise<{ default: typeof State }>(done => { release = () => done({ default: State }); }));
 const page = (Part: ComponentType) => <>
  <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'working' }}>
   <Suspense fallback={<p>Loading</p>}><Part/></Suspense>
  </SidebarLive>
 </>;
 const stream = await renderToReadableStream(page(State));
 await stream.allReady;
 const container = document.createElement('div'); document.body.append(container);
 container.innerHTML = await new Response(stream).text();
 expect(container.querySelector('[data-testid=state]')?.textContent).toBe('working');
 const refused: unknown[] = [];
 const root = await act(async () => hydrateRoot(container, page(Late), { onRecoverableError: error => { refused.push(error); } }));
 try {
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  await act(async () => { release(); });
  await expect.poll(() => container.querySelector('[data-testid=state]')?.textContent).toBe('idle');
  expect(refused).toEqual([]);
 } finally { act(() => root.unmount()); container.remove(); }
});

// #3558: the chat hears a watched Run end a moment before the server does, so the read the sidebar asks for as it ends can
// still answer the Agent working. After the done moment the tile is idle, not working, and the sidebar asks again soon;
// a Run started after it shows working again.
test('a read that still holds a watched Run that ended draws the tile idle after the done moment, and a new Run working', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let server = 'working';
 const asked = vi.fn();
 vi.stubGlobal('fetch', async () => { asked(); return answer({ reach: server }); });
 let watch: (run: WatchedRun) => void = () => {};
 function Chat() { const [run, setRun] = useState<WatchedRun>('working'); watch = next => setRun(next); useReportRun('reach', run); return null; }
 const screen = await render(<>
  <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'working' }}>
   <ul><li><AgentTile agent="reach" href="/c/pq/chat/reach" named={['Reach', 'Runs the ads.']} title="Reach"><bdi>Reach</bdi></AgentTile></li></ul>
   <Chat/>
  </SidebarLive>
 </>);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Working' })).toBeVisible();
 // The Run ends well; the read asked at once still answers it working, as the server has not heard yet.
 await act(async () => { watch('well'); });
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Done' })).toBeVisible();
 await expect.poll(() => asked.mock.calls.length).toBe(1);
 // The done moment passes (1.6 s from its frame): the tile is idle, not working from the read that held the ended Run.
 await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)); await vi.advanceTimersByTimeAsync(1700); });
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Idle' })).toBeVisible();
 // It asked again soon, not at the next 5 s poll; the server now says idle.
 expect(asked.mock.calls.length).toBeGreaterThanOrEqual(2);
 server = 'idle';
 await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Idle' })).toBeVisible();
 // A Run started after it is working again, from the server's read alone.
 server = 'working';
 await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Working' })).toBeVisible();
});

// #3994: an Agent hidden while its chat is open keeps the page where it is and says the person no longer has access;
// the page's chat reads useAgentLost for it; an answer without hidden (a deleted Agent) still redraws it, as the test
// above keeps (#3028).
test('an Agent hidden while its chat is open keeps the page and tells it, while a deleted one still draws it again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 segments.now = ['chat', 'reach'];
 const asked: string[] = [];
 vi.stubGlobal('fetch', async (url: string) => { asked.push(url); return new Response(JSON.stringify({ agents: {}, hidden: true })); });
 const lost = () => document.querySelector('[data-lost]')?.getAttribute('data-lost');
 function Chat() { return <p data-lost={String(useAgentLost('reach'))}/>; }
 await render(<ShellPlace lead="reach" chatAgents={{}}><SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}><Chat/></SidebarLive></ShellPlace>);
 await expect.poll(lost).toBe('false');
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(lost).toBe('true');
 expect(asked[0]).toBe('/api/sidebar?company=co-1&person=p-1&watch=reach');
 expect(refresh).not.toHaveBeenCalled();
});

test('a page open after its session ended says so once two polls in a row do, with Sign in, and lets the line go when they answer again (#4225)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let status = 401;
 vi.stubGlobal('fetch', async () => status === 200 ? answer({ reach: 'idle' }) : new Response('{"error":"sidebarRefused"}', { status }));
 const screen = await render(<>
  <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}><p>Page</p></SidebarLive><ToastHost/>
 </>);
 const line = screen.getByText('You are signed out, so this page is not updating. What you wrote is kept.');
 await vi.advanceTimersByTimeAsync(5000);
 // One refusal may be the auth server's moment.
 await expect.element(line).not.toBeInTheDocument();
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(line).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
 // Signed in again in another tab.
 status = 200;
 await vi.advanceTimersByTimeAsync(6000);
 await expect.element(line).not.toBeInTheDocument();
});

test('a page open after another account signed in on the browser says so, with Reload (#4225)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 vi.stubGlobal('fetch', async () => new Response('{"error":"readerChanged"}', { status: 409 }));
 const screen = await render(<>
  <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}><p>Page</p></SidebarLive><ToastHost/>
 </>);
 await vi.advanceTimersByTimeAsync(10000);
 await expect.element(screen.getByText('Another account is signed in, so this page no longer works.')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('a page open after its person was removed from the Company says so, with Reload', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 vi.stubGlobal('fetch', async () => new Response('{"error":"sidebarRefused"}', { status: 404 }));
 const screen = await render(<>
  <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}><p>Page</p></SidebarLive><ToastHost/>
 </>);
 await vi.advanceTimersByTimeAsync(10000);
 await expect.element(screen.getByText('You are no longer a member of this company.')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('a page drawn for another Role than the reader has now is drawn again once, and one drawn for theirs is not', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let role = 'manager'; let polls = 0;
 vi.stubGlobal('fetch', async () => { polls++; return Response.json({ agents: { reach: 'idle' }, role }); });
 const drawn = (as: string) => <SidebarLive person="p-1" company="co-1" agents={['reach']} role={as} states={{ reach: 'idle' }}><p>Page</p></SidebarLive>;
 const screen = await render(drawn('manager'));
 const next = async () => { const before = polls; await vi.advanceTimersByTimeAsync(5000); await vi.waitFor(() => expect(polls).toBe(before + 1)); };
 await next(); await next();
 expect(refresh).not.toHaveBeenCalled();
 role = 'viewer';
 await next(); await next();
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
 await screen.rerender(drawn('viewer'));
 await next(); await next();
 expect(refresh).toHaveBeenCalledTimes(1);
});

afterEach(() => { segments.now = []; });
test('the Plan board\'s page is not drawn again for another Role while it is open, and the next page is (#4431)', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let polls = 0;
 vi.stubGlobal('fetch', async () => { polls++; return Response.json({ agents: { reach: 'idle' }, role: 'viewer' }); });
 const next = async () => { const before = polls; await vi.advanceTimersByTimeAsync(5000); await vi.waitFor(() => expect(polls).toBe(before + 1)); };
 const page = () => <ShellPlace lead="reach" chatAgents={{}}><SidebarLive person="p-1" company="co-1" agents={['reach']} role="contributor" states={{ reach: 'idle' }}><p>Page</p></SidebarLive></ShellPlace>;
 segments.now = ['plan', 'b', 'board-1'];
 const screen = await render(page());
 await next(); await next(); await next();
 expect(refresh).not.toHaveBeenCalled();
 segments.now = ['home'];
 await screen.rerender(page());
 await next();
 await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
});

// #5014: the next read waited for the last one's answer, so one whose answer never came (a phone changed network, a computer
// slept) left the sidebar as it was until a reload.
test('a read that is never answered does not hold the next one, and changes nothing when it is answered late', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let late = () => {}; const landed = answer({ reach: 'stuck' });
 const asked = vi.fn<(url: string) => Promise<Response>>(async () => answer({ reach: 'working' }));
 asked.mockImplementationOnce(() => new Promise<Response>(resolve => { late = () => resolve(landed); }));
 vi.stubGlobal('fetch', asked);
 const screen = await render(<SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}>
  <SidebarRegion aria-label="Agents"><AgentTile agent="reach" href="/c/pq/chat/reach" named={['Reach', 'Runs the ads.']} title="Reach"><bdi>Reach</bdi></AgentTile></SidebarRegion>
 </SidebarLive>);
 await vi.advanceTimersByTimeAsync(5000);
 expect(asked).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(5000);
 expect(asked).toHaveBeenCalledTimes(2);
 const working = screen.getByRole('link', { name: 'Reach · Runs the ads. · Working' });
 await expect.element(working).toBeVisible();
 // The one still out is no longer waited for: the region is settled with the newer answer.
 await expect.element(screen.getByRole('region', { name: 'Agents' })).toHaveAttribute('aria-busy', 'false');
 late();
 await vi.waitFor(() => expect(landed.bodyUsed).toBe(true));
 await act(async () => {});
 await expect.element(working).toBeVisible();
});

test('reads never answered are let go at their limit, so only a few are out at once', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 // The browser's own timeout runs on the real clock: here it runs on the page's.
 vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { const stop = new AbortController(); setTimeout(() => stop.abort(new DOMException('Timed out', 'TimeoutError')), ms); return stop.signal; });
 let out = 0; let most = 0; const asked = vi.fn();
 vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise<Response>((_answer, refuse) => {
  asked(); most = Math.max(most, ++out); init.signal!.addEventListener('abort', () => { out--; refuse(init.signal!.reason); });
 }));
 await sidebar();
 // One every five seconds for two minutes, none put off by an older one that ended at its limit.
 while (asked.mock.calls.length < 24) { const before = asked.mock.calls.length; await vi.advanceTimersByTimeAsync(5000); await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(before + 1)); }
 expect(most).toBeLessThanOrEqual(4);
});

test('on a server slower than the poll, the regions settle as an answer is drawn, though the next read is out', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const land: ((state: string) => void)[] = [];
 vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { land.push(state => resolve(answer({ reach: state }))); }));
 const screen = await render(<SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}>
  <SidebarRegion aria-label="Agents"><AgentTile agent="reach" href="/c/pq/chat/reach" named={['Reach', 'Runs the ads.']} title="Reach"><bdi>Reach</bdi></AgentTile></SidebarRegion>
 </SidebarLive>);
 const region = screen.getByRole('region', { name: 'Agents' });
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(region).toHaveAttribute('aria-busy', 'true');
 await vi.advanceTimersByTimeAsync(5000);
 expect(land).toHaveLength(2);
 land[0]('working');
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Working' })).toBeVisible();
 await expect.element(region).toHaveAttribute('aria-busy', 'false');
 land[1]('stuck');
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · Stuck' })).toBeVisible();
});

// #5792: the Device app draws a page whole at once, so its parts' effects run before the sidebar's own, which starts the poll.
test('what a part of the page asks for as it is first drawn is asked at once, not at the next poll', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const asked = vi.fn<(url: string) => void>(), board = 'work/kanban?board=launch';
 vi.stubGlobal('fetch', async (url: string) => { asked(url); return Response.json({ agents: { reach: 'idle' }, boards: { [board]: 'Launch' } }); });
 function Tab() {
  const ask = useSidebarRefresh();
  useEffect(() => { askForTabs([], [board]); ask?.(); return () => askForTabs([], []); }, [ask]);
  return <p>{useSidebarBoards()?.[board] ?? 'Not named yet'}</p>;
 }
 const screen = await render(<SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}><Tab/></SidebarLive>);
 // Before a wait, which moves the poll's own clock on.
 expect(asked.mock.calls).toEqual([[`/api/sidebar?company=co-1&person=p-1&boards=${encodeURIComponent(board)}`]]);
 await expect.element(screen.getByText('Launch', { exact: true })).toBeVisible();
});
