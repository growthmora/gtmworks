import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { cleanup } from 'vitest-browser-react/pure';
import Link, { NavigationFeedback } from '@/lib/link';
import { readAheadHeader } from '@/lib/read-ahead.mjs';

// A link prepares its page when the person points at it, focuses it or touches it (#771), and never the page already
// shown (#1565): an Agent's Settings page focuses its own tab as it opens, and that focus made the server draw the whole
// page a second time on every open.
const prefetch = vi.hoisted(() => vi.fn());
// Next.js's own link is an anchor here, with the handlers ours gives it: what is tested is when ours prepares a page.
vi.mock('next/link', () => ({ __esModule: true, default: (props: ComponentProps<'a'> & { prefetch?: boolean, replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'prefetch' && name !== 'replace'))}/>, useLinkStatus: () => ({ pending: false }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch }), usePathname: () => location.pathname }));

const browserFetch = window.fetch;
const shown = `${location.pathname}${location.search}`;
afterEach(async () => { await cleanup(); vi.unstubAllGlobals(); prefetch.mockReset(); history.replaceState(null, '', shown); });

const links = (...hrefs: string[]) => render(<>{hrefs.map(href => <Link key={href} href={href}>{href}</Link>)}</>);

test('a link to another page is prepared when focused or pointed at, and a link to the page shown is not', async () => {
 history.replaceState(null, '', '/c/rs-learning/agents/ag-1/settings');
 const view = await links('/c/rs-learning/agents/ag-1/settings', '/c/rs-learning/agents/ag-1/memory', '/c/rs-learning/settings?section=agents');
 // The page shown, focused as an Agent's page focuses its Settings tab, and pointed at: nothing to prepare.
 const own = view.getByRole('link', { name: '/c/rs-learning/agents/ag-1/settings', exact: true });
 (own.element() as HTMLAnchorElement).focus();
 await own.hover();
 expect(prefetch).not.toHaveBeenCalled();
 // Another tab of the same page, and another section: each is prepared, whole.
 (view.getByRole('link', { name: '/c/rs-learning/agents/ag-1/memory' }).element() as HTMLAnchorElement).focus();
 await view.getByRole('link', { name: '/c/rs-learning/settings?section=agents' }).hover();
 expect(prefetch.mock.calls.map(([href]) => href)).toEqual(['/c/rs-learning/agents/ag-1/memory', '/c/rs-learning/settings?section=agents']);
 expect(prefetch.mock.calls.every(([, options]) => options?.kind === 'full')).toBe(true);
});

test('the page shown is the same page whatever the order of its address\'s parameters or its fragment', async () => {
 history.replaceState(null, '', '/c/rs-learning/agents/ag-1/settings?view=advanced');
 const view = await links('/c/rs-learning/agents/ag-1/settings?view=advanced#adv-q', '/c/rs-learning/agents/ag-1/settings');
 (view.getByRole('link', { name: '/c/rs-learning/agents/ag-1/settings?view=advanced#adv-q' }).element() as HTMLAnchorElement).focus();
 expect(prefetch).not.toHaveBeenCalled();
 // One parameter fewer is another page.
 (view.getByRole('link', { name: '/c/rs-learning/agents/ag-1/settings', exact: true }).element() as HTMLAnchorElement).focus();
 expect(prefetch.mock.calls.map(([href]) => href)).toEqual(['/c/rs-learning/agents/ag-1/settings']);
});

test('a page read ahead says so to the server, its short request and a person\'s own do not (#5459)', async () => {
 const sent: { ask: string, ahead: string | null }[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: URL, init: RequestInit) => {
  sent.push({ ask: `${new URL(input).pathname} ${init.priority}`, ahead: new Headers(init.headers).get(readAheadHeader) });
  return new Response('');
 }));
 // The requests the pinned Next.js sends (segment-cache/cache.js and fetch-server-response.js): the route's tree, then the whole page.
 const asks = (href: string, priority: RequestPriority, headers = {}) => window.fetch(new URL(href, location.origin), { headers: { rsc: '1', ...headers }, priority });
 prefetch.mockImplementation(async (href: string) => { await asks(href, 'low', { 'next-router-segment-prefetch': '/_tree' }); await asks(href, 'low'); });
 const view = await render(<><NavigationFeedback/><Link href="/c/rs-learning/numbers">Numbers</Link></>);
 await view.getByRole('link', { name: 'Numbers' }).hover();
 await expect.poll(() => sent).toEqual([{ ask: '/c/rs-learning/numbers low', ahead: null }, { ask: '/c/rs-learning/numbers low', ahead: '1' }]);
 // A page a person asked for, with nothing read ahead, carries no mark.
 await asks('/c/rs-learning/work', 'auto');
 expect(sent.at(-1)).toEqual({ ask: '/c/rs-learning/work auto', ahead: null });
});

// #5470: NavigationFeedback puts back the fetch it found as it goes, so it goes before the fake one is taken away.
test('the browser has its own fetch again once a test that faked it is over', () => {
 expect(window.fetch).toBe(browserFetch);
});
