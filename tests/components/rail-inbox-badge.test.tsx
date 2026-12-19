import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { InboxBadge } from '@/app/shell-rail';

// The Engine board's live stream (#840) is not followed here.
vi.mock('@/app/board-live', () => ({ followBoard: () => () => {} }));

// The rail's Inbox badge (#3701; inventory FEATURES §1 "Inbox count pill … pops when the number rises", #131): a count
// that rises during a visit pops the badge once; the first count, one that falls and one that stays do not.
test('the rail\'s Inbox badge pops when more waits than before, and not on its first count or a fall', async () => {
 // No Company: the badge counts the rows the Shell drew alone, so each draw hands it its count.
 const screen = await render(<div className="gw"><InboxBadge company="" count={1}/></div>);
 const badge = () => document.querySelector('.rail-badge')!;
 await expect.poll(() => badge().textContent).toBe('1');
 expect(badge().classList.contains('is-pop')).toBe(false);
 await screen.rerender(<div className="gw"><InboxBadge company="" count={3}/></div>);
 await expect.poll(() => badge().classList.contains('is-pop')).toBe(true);
 await screen.rerender(<div className="gw"><InboxBadge company="" count={2}/></div>);
 await expect.poll(() => badge().classList.contains('is-pop')).toBe(false);
 expect(badge().textContent).toBe('2');
});
