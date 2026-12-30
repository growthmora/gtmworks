import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ShellTabBar } from '@/app/shell-rail';

// #4908: how many Tasks Agents work on and how many start next is seen on Work from every page, and nothing at zero.
const every = vi.hoisted(() => ({ cards: [] as { column: string }[] }));
vi.mock('@/app/board-read', () => ({ useEveryBoardCards: () => ({ cards: every.cards }), useWaitingCards: () => [] }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => '/c/nile/chat', useSearchParams: () => new URLSearchParams(), useSelectedLayoutSegments: () => [], useParams: () => ({}) }));

test('Work counts the running and ready Tasks of every board, and says both, with nothing drawn at zero', async () => {
 const bar = () => <div className="gw"><ShellTabBar slug="nile" company="c1" role="viewer" work="work/kanban"/></div>;
 const work = () => document.querySelector('[data-place="work"]')!;
 const empty = await render(bar());
 expect(work().querySelector('.rail-badge')).toBeNull(); expect(work().getAttribute('aria-label')).toBe('Work');
 every.cards = ['running', 'running', 'ready', 'blocked', 'done'].map(column => ({ column }));
 await empty.unmount(); await render(bar());
 expect(work().querySelector('.rail-badge')?.textContent).toBe('3'); expect(work().getAttribute('aria-label')).toBe('Work: 2 running, 1 ready');
});
