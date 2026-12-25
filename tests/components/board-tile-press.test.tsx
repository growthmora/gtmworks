import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import type { MouseEvent } from 'react';
import { BoardCardBody, BoardCardTile } from '@/app/board-card';
import type { BoardCard } from '@/app/board-read';
import '@/app/globals.css';
import '@/app/board.css';

// #5185: the marks of a Task's tile stand above the title's link, which covers the tile, for their tooltips. A press on one
// is a press on the Task all the same.
const card: BoardCard = { id: 't_0a4c0085', title: 'Meta Ads', column: 'todo', symbol: null, agent: null, comments: 3, linked: 2, priority: 2, createdAt: 1_780_000_000,
 progress: { done: 1, total: 4 }, warnings: { count: 1, severity: 'warning', kinds: {} } } as BoardCard;
const marks = ['.kt-pri', '.kt-warn', '.kt-comments', '.kt-links', '.kt-age', '.kt-prog'];
const open = vi.fn(), flip = vi.fn();
const pressed = (event: MouseEvent<HTMLAnchorElement>) => { event.preventDefault(); open(event.currentTarget.textContent, event.shiftKey, event.ctrlKey); };
beforeEach(() => { open.mockClear(); flip.mockClear(); });

test('a press on any mark of a Task opens it once, with the keys held, and the box that chooses it is its own', async () => {
 const screen = await render(<div className="gw"><article className="kcard card" style={{ width: 260 }}><BoardCardBody card={card} href="#task" open={pressed} pick={{ chosen: false, label: 'Choose Meta Ads', flip }}/></article></div>);
 for (const mark of marks) {
  const found = screen.container.querySelector<HTMLElement>(mark)!;
  expect(found.title || found.getAttribute('aria-label'), mark).toBeTruthy();
  await userEvent.click(found);
  expect(open.mock.calls, mark).toEqual([['Meta Ads', false, false]]);
  open.mockClear();
 }
 await userEvent.click(screen.container.querySelector('.kt-age')!, { modifiers: ['Shift'] });
 expect(open.mock.calls).toEqual([['Meta Ads', true, false]]);
 open.mockClear();
 await userEvent.click(screen.getByRole('link', { name: 'Meta Ads' }));
 expect(open).toHaveBeenCalledTimes(1);
 (screen.getByRole('checkbox', { name: 'Choose Meta Ads' }).element() as HTMLElement).click();
 expect(flip).toHaveBeenCalledTimes(1);
 expect(open).toHaveBeenCalledTimes(1);
});

test('in Inbox, where the title is a plain link, a press on a mark follows it', async () => {
 const screen = await render(<div className="gw"><BoardCardTile card={card} href="#task-in-inbox" columnName={() => 'Todo'}/></div>);
 try {
  await userEvent.click(screen.container.querySelector('.kt-comments')!);
  await expect.poll(() => location.hash).toBe('#task-in-inbox');
 } finally { history.replaceState(history.state, '', location.pathname + location.search); }
});
