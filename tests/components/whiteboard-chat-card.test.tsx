import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { drawnBeside } from '@/app/beside-board';
import { BoardCards } from '@/app/conversation/board-card';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/acme/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => vi.unstubAllGlobals());

// #5246: a board's card in a chat goes by the name the board has in Work and on its tab: its title, or its central topic.
const named = { a: ['Coffee shop', 'Launch map'], b: [null, 'Launch map'], c: [null, null] } as const;
test('a whiteboard nobody has named goes by its central topic on its card in a chat', async () => {
 vi.stubGlobal('fetch', vi.fn(async (url: string) => { const [title, topic] = named[/whiteboards\/(\w)/.exec(url)![1] as keyof typeof named]; return Response.json({ board: { title, topic, shared: true }, proposed: [] }); }));
 const screen = await render(<BoardCards steps={[{ whiteboard: 'a' }, { whiteboard: 'b' }, { whiteboard: 'c' }]} company="co-1" slug="acme"/>);
 await expect.poll(() => [...screen.container.querySelectorAll('[data-card="whiteboard"] .tcard__t')].map(one => one.textContent)).toEqual(['Coffee shop', 'Launch map', 'Untitled whiteboard']);
 await expect.element(screen.getByRole('region', { name: /Launch map/ })).toBeVisible();
});

// #5242: of what the reply wrote, its card counts what waits for a yes now, by the reader's own read, and opens on the first of it.
const n = (at: number) => `2000000${at}-0000-4000-8000-000000000000`;
const step = (board: string, ...things: number[]) => ({ whiteboard: board, whiteboardThings: things.map(at => n(at).slice(0, 8)) });
test('the card counts what the reply wrote that waits for a yes, and opens on the first of it', async () => {
 const now = { proposed: [n(9), n(3), n(1)] }; 
 vi.stubGlobal('fetch', vi.fn(async () => Response.json({ board: { title: 'Launch', shared: false }, proposed: now.proposed })));
 const screen = await render(<BoardCards steps={[step(n(7), 1, 2), step(n(7), 3)]} company="co-1" slug="acme"/>); const card = screen.getByRole('region', { name: /Launch/ });
 await expect.element(card.getByRole('status')).toHaveTextContent('Whiteboard · only you · 2 nodes wait for a yes');
 await expect.element(card.getByRole('link', { name: 'Open' })).toHaveAttribute('href', `/c/acme/work/whiteboards/${n(7)}?node=${n(3)}`);
 // The person agreed to one on the board beside the chat, and closed it.
 now.proposed = [n(3), n(2), n(1)]; const away = drawnBeside(`work/whiteboards/${n(7)}`); await expect.element(card.getByRole('status')).toHaveTextContent('Whiteboard · only you · 3 nodes wait for a yes');
 now.proposed = [n(1)]; away();
 await expect.element(card.getByRole('status')).toHaveTextContent('Whiteboard · only you · 1 node waits for a yes');
});
test('a card of a board the reader may not read counts nothing on it and leads nowhere', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'whiteboardNotFound' }, { status: 404 })));
 const screen = await render(<BoardCards steps={[step(n(8), 1, 2)]} company="co-1" slug="acme"/>);
 await expect.element(screen.getByRole('status')).toHaveTextContent('You cannot open this whiteboard, or it was deleted'); expect(screen.getByRole('link').elements()).toEqual([]);
});

test('a read on its way when the reply wrote more is not taken for what it wrote', async () => {
 const waiting: ((ids: string[]) => void)[] = [];
 vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(done => waiting.push(ids => done(Response.json({ board: { title: 'Launch', shared: false }, proposed: ids }))))));
 const screen = await render(<BoardCards steps={[step(n(6), 1)]} company="co-1" slug="acme"/>); await expect.poll(() => waiting.length).toBe(1);
 await screen.rerender(<BoardCards steps={[step(n(6), 1), step(n(6), 2)]} company="co-1" slug="acme"/>); await expect.poll(() => waiting.length).toBe(2);
 waiting[1]([n(1), n(2)]); waiting[0]([n(1)]); await expect.element(screen.getByRole('status')).toHaveTextContent('Whiteboard · only you · 2 nodes wait for a yes');
});
