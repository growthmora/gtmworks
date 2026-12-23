import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { BoardCardBody } from '@/app/board-card';
import type { BoardCard } from '@/app/board-read';

// #4216: how long ago a Task was made is counted on while the Kanban board stays open with nothing changing on it: the
// board is not read then, so its tiles keep their own time.
const made = Date.parse('2026-11-02T09:00:00Z');
const card: BoardCard = { id: 't_0a4c0003', title: 'Meta Ads', column: 'todo', symbol: null, agent: null, comments: 0, createdAt: made / 1000 };
afterEach(() => { vi.useRealTimers(); });

test('a Task on a board nothing changes on says how long ago it was made as time passes (#4216)', async () => {
 vi.useFakeTimers({ now: made + 10_000, toFake: ['Date', 'setInterval', 'clearInterval'] });
 const screen = await render(<BoardCardBody card={card} href="#t"/>);
 const age = () => screen.container.querySelector('.kt-age');
 expect(age()?.textContent).toBe('10 sec. ago');
 await vi.advanceTimersByTimeAsync(5 * 60_000);
 await vi.waitFor(() => expect(age()?.textContent).toBe('5 min. ago'));
 expect(age()?.getAttribute('title')).toBe('Made 5 min. ago');
 await vi.advanceTimersByTimeAsync(3 * 3_600_000);
 await vi.waitFor(() => expect(age()?.textContent).toBe('3 hr. ago'));
 await screen.unmount();
 expect(vi.getTimerCount(), 'no tile drawn, no timer kept').toBe(0);
});
