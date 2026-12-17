import { afterEach, expect, test, vi } from 'vitest';
import { act, useState, type ComponentProps, type ComponentType } from 'react';
import { render } from 'vitest-browser-react';
import { SidebarLive, AgentTile } from '@/app/sidebar-live';
import { LanguageProvider } from '@/lib/i18n-client';
import { useReportRun, type WatchedRun } from '@/lib/live-runs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { refresh.mockClear(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const visibility = (state: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
afterEach(() => visibility('visible'));

// The sidebar: one Agent the reader sees, idle when the page was drawn.
const sidebar = (language: 'en' | 'ar' = 'en') => render(<LanguageProvider language={language}>
 <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}>
  <ul><li><AgentTile agent="reach" href="/c/rs/chat/reach" named={['Reach', 'Runs the ads.']} title="Reach"><bdi>Reach</bdi></AgentTile></li></ul>
 </SidebarLive>
</LanguageProvider>);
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

test('asleep and stuck have their own words in Arabic', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let next = 'asleep';
 vi.stubGlobal('fetch', async () => answer({ reach: next }));
 const screen = await sidebar('ar');
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · نايم' })).toBeVisible();
 expect(screen.container.querySelector('.agent-tile .dot')?.className).toBe('dot dot--asleep');
 next = 'stuck';
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(screen.getByRole('link', { name: 'Reach · Runs the ads. · وقف' })).toBeVisible();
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

test('one poll carries the Agents\' states', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const asked = vi.fn();
 vi.stubGlobal('fetch', async () => { asked(); return answer({ reach: 'waiting' }); });
 const screen = await sidebar('en');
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
 const drawn = (agents: string[]) => <LanguageProvider language="en">
  <SidebarLive person="p-1" company="co-1" agents={agents} states={Object.fromEntries(agents.map(agent => [agent, 'idle' as const]))}>
   <ul><li><AgentTile agent="reach" href="/c/rs/chat/reach" named={['Reach', 'Runs the ads.']} title="Reach"><bdi>Reach</bdi></AgentTile></li></ul>
  </SidebarLive>
 </LanguageProvider>;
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
 const page = (Part: ComponentType) => <LanguageProvider language="en">
  <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'working' }}>
   <Suspense fallback={<p>Loading</p>}><Part/></Suspense>
  </SidebarLive>
 </LanguageProvider>;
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
 const screen = await render(<LanguageProvider language="en">
  <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'working' }}>
   <ul><li><AgentTile agent="reach" href="/c/rs/chat/reach" named={['Reach', 'Runs the ads.']} title="Reach"><bdi>Reach</bdi></AgentTile></li></ul>
   <Chat/>
  </SidebarLive>
 </LanguageProvider>);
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
