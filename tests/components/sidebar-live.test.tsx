import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { SidebarLive, AgentTile } from '@/app/sidebar-live';
import { LanguageProvider } from '@/lib/i18n-client';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const visibility = (state: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
afterEach(() => visibility('visible'));

// The sidebar: one Agent the reader sees, idle when the page was drawn.
const sidebar = (language: 'en' | 'ar' = 'en') => render(<LanguageProvider language={language}>
 <SidebarLive person="p-1" company="co-1" states={{ reach: 'idle' }}>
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

