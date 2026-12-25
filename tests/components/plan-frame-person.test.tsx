import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { PlanBoardFrame } from '@/app/c/[slug]/plan/[[...path]]/plan-frame';
import { drawnForHeader } from '@/lib/drawn-for.mjs';

vi.mock('@/app/shell-bell', () => ({ ShellBell: () => null }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/acme/plan', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { vi.unstubAllGlobals(); });

// A Guest's Plan board has no Shell around it: the frame itself says whom the page was drawn for, so a write sent through
// it after another person signed in on the browser is refused as any other page's is (lib/drawn-for.mjs, proxy.ts).
const written = async (sent: ReturnType<typeof vi.fn>) => { await window.fetch('/c/acme/plan/addon/api/cards/1/comments', { method: 'POST' }); return new Headers(sent.mock.lastCall?.[1]?.headers).get(drawnForHeader); };
test('a Guest\'s Plan board names the Guest on each write sent through it, while it is open; a visitor\'s names nobody', async () => {
 const sent = vi.fn(async () => new Response('{}'));
 vi.stubGlobal('fetch', sent);
 const frame = { title: 'Plan board', frame: '/c/acme/plan', addon: '/c/acme/plan/addon', page: '', alone: true };
 const visitor = await render(<PlanBoardFrame {...frame}/>);
 expect(await written(sent)).toBeNull();
 await visitor.unmount();
 const guest = await render(<PlanBoardFrame {...frame} soloBell={{ slug: 'acme', plan: 'plan', person: 'guest-1' }}/>);
 expect(await written(sent)).toBe('guest-1');
 await guest.unmount();
 expect(await written(sent)).toBeNull();
});
