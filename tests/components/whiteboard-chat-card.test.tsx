import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { BoardCards } from '@/app/conversation/board-card';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/acme/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => vi.unstubAllGlobals());

// #5246: a board's card in a chat goes by the name the board has in Work and on its tab: its title, or its central topic.
const named = { a: ['Coffee shop', 'Launch map'], b: [null, 'Launch map'], c: [null, null] } as const;
test('a whiteboard nobody has named goes by its central topic on its card in a chat', async () => {
 vi.stubGlobal('fetch', vi.fn(async (url: string) => { const [title, topic] = named[/whiteboards\/(\w)/.exec(url)![1] as keyof typeof named]; return Response.json({ board: { title, topic, shared: true }, items: [] }); }));
 const screen = await render(<BoardCards steps={[{ whiteboard: 'a' }, { whiteboard: 'b' }, { whiteboard: 'c' }]} company="co-1" slug="acme"/>);
 await expect.poll(() => [...screen.container.querySelectorAll('[data-card="whiteboard"] .tcard__t')].map(one => one.textContent)).toEqual(['Coffee shop', 'Launch map', 'Untitled whiteboard']);
 await expect.element(screen.getByRole('region', { name: /Launch map/ })).toBeVisible();
});
