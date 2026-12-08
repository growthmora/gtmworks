import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { LanguageProvider } from '@/lib/i18n-client';
import Link from '@/lib/link';

// A link prepares its page when the person points at it, focuses it or touches it (#771), and never the page already
// shown (#1565): an Agent's Settings page focuses its own tab as it opens, and that focus made the server draw the whole
// page a second time on every open.
const prefetch = vi.hoisted(() => vi.fn());
// Next.js's own link is an anchor here, with the handlers ours gives it: what is tested is when ours prepares a page.
vi.mock('next/link', () => ({ __esModule: true, default: (props: ComponentProps<'a'> & { prefetch?: boolean, replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'prefetch' && name !== 'replace'))}/>, useLinkStatus: () => ({ pending: false }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch }), usePathname: () => location.pathname }));

const shown = `${location.pathname}${location.search}`;
afterEach(() => { prefetch.mockReset(); history.replaceState(null, '', shown); });

const links = (...hrefs: string[]) => render(<LanguageProvider language="en">{hrefs.map(href => <Link key={href} href={href}>{href}</Link>)}</LanguageProvider>);

test('a link to another page is prepared when focused or pointed at, and a link to the page shown is not', async () => {
 history.replaceState(null, '', '/c/rs-learning/settings?agent=ag-1');
 const view = await links('/c/rs-learning/settings?agent=ag-1', '/c/rs-learning/settings?agent=ag-1&tab=memory', '/c/rs-learning/settings?section=agents');
 // The page shown, focused as an Agent's page focuses its Settings tab, and pointed at: nothing to prepare.
 const own = view.getByRole('link', { name: '/c/rs-learning/settings?agent=ag-1', exact: true });
 (own.element() as HTMLAnchorElement).focus();
 await own.hover();
 expect(prefetch).not.toHaveBeenCalled();
 // Another tab of the same page, and another section: each is prepared, whole.
 (view.getByRole('link', { name: '/c/rs-learning/settings?agent=ag-1&tab=memory' }).element() as HTMLAnchorElement).focus();
 await view.getByRole('link', { name: '/c/rs-learning/settings?section=agents' }).hover();
 expect(prefetch.mock.calls.map(([href]) => href)).toEqual(['/c/rs-learning/settings?agent=ag-1&tab=memory', '/c/rs-learning/settings?section=agents']);
 expect(prefetch.mock.calls.every(([, options]) => options?.kind === 'full')).toBe(true);
});

test('the page shown is the same page whatever the order of its address\'s parameters or its fragment', async () => {
 history.replaceState(null, '', '/c/rs-learning/settings?tab=advanced&agent=ag-1');
 const view = await links('/c/rs-learning/settings?agent=ag-1&tab=advanced#adv-q', '/c/rs-learning/settings?agent=ag-1');
 (view.getByRole('link', { name: '/c/rs-learning/settings?agent=ag-1&tab=advanced#adv-q' }).element() as HTMLAnchorElement).focus();
 expect(prefetch).not.toHaveBeenCalled();
 // One parameter fewer is another page.
 (view.getByRole('link', { name: '/c/rs-learning/settings?agent=ag-1', exact: true }).element() as HTMLAnchorElement).focus();
 expect(prefetch.mock.calls.map(([href]) => href)).toEqual(['/c/rs-learning/settings?agent=ag-1']);
});
