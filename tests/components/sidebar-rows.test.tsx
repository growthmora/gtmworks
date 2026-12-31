import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import RecentChats, { type Chat } from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import '@/app/globals.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/pq/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// #4434 (first #3906): a row is two lines, the title alone, then the Agent's own still face, its name and how it stands, in
// words; under its Agent's head the Agent's last words stand in for both. One line stays a choice.
const minutes = (count: number) => new Date(Date.now() - count * 60000 - 5000).toISOString();
const chats: Chat[] = [
 { id: 'asked', title: 'Three ad angles for the June offer', agent: 'cd', at: minutes(12), asks: true, last: 'Which of the three first?' },
 { id: 'pin-asks', title: 'Budget split', agent: 'gm', at: minutes(41), pinned: true, status: 'waiting' },
 { id: 'pin', title: 'Spring plan', agent: 'gm', at: minutes(200), pinned: true, last: 'Week 3 moved.' },
 { id: 'done', title: 'Pricing page', agent: 'cd', at: minutes(8), unread: true, last: 'Five headlines are ready.' },
 { id: 'list', title: 'Setup list', agent: 'gm', at: minutes(9), unread: true, tasksDone: true },
 { id: 'work', title: 'Review of the numbers', agent: 'long', at: minutes(3), status: 'running' },
 { id: 'hers', title: 'Invoice wording', agent: 'gm', at: minutes(26), owner: 'p-2', ownerName: 'Sara', asks: true },
 { id: 'snoozed', title: 'Survey', agent: 'gm', at: minutes(30), snoozedUntil: tomorrowAt(9) },
];
function tomorrowAt(hour: number) { const at = new Date(); at.setDate(at.getDate() + 1); at.setHours(hour, 0, 0, 0); return at.toISOString(); }
const agents = [{ id: 'gm', name: 'Growth Manager' }, { id: 'cd', name: 'Creative Director' }, { id: 'long', name: 'Distribution, Analytics and Weekly Reporting Lead' }];
const list = async (conversations: object, width = 248) => {
 await page.viewport(1440, 900);
 vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
 const screen = await render(<div className="gw has-rail"><aside className="sidebar is-open" style={{ width, position: 'static' }}><SidebarViewProvider company="co-1" person="p-1" admin initial={{ known: true, view: { conversations: { everyone: true, ...conversations } }, revision: 1 }} agents={agents} drawn={['conversations']}>
  <RecentChats person="p-1" slug="pq" company="co-1" chats={chats} admin people={[{ id: 'p-1', name: 'Nour', photo: null }, { id: 'p-2', name: 'Sara', photo: null }]}/>
 </SidebarViewProvider></aside></div>);
 const row = (id: string) => screen.container.querySelector<HTMLElement>(`.thread-row:has(a[href$="/conversations/${id}"])`)!;
 return { screen, row, name: (id: string) => row(id).querySelector('a')!.textContent, end: (id: string) => row(id).querySelector<HTMLElement>('.thread-end')! };
};

test('a row says who it is and how it stands: the face and name of its Agent, and the standing in words or how long it has lasted', async () => {
 const { screen, row, name, end } = await list({});
 await userEvent.click(screen.getByRole('button', { name: 'Snoozed 1' }));
 expect(name('asked')).toBe('Three ad angles for the June offer, Creative Director, Waiting on you, 12m');
 expect(name('pin-asks')).toBe('Budget split, Growth Manager, Waiting on you, 41m');
 expect(name('pin')).toMatch(/^Spring plan, Growth Manager, (\d+:\d\d [AP]M|Yesterday)$/);
 expect(name('done')).toBe('Pricing page, Creative Director, Finished, 8m');
 expect(name('list')).toBe('Setup list, Growth Manager, Tasks completed');
 expect(name('work')).toBe('Review of the numbers, Distribution, Analytics and Weekly Reporting Lead, Working, 3m');
 expect(name('hers')).toBe('Invoice wording, SSara, Growth Manager, Waiting on Sara');
 expect(name('snoozed')).toBe('Survey, Growth Manager, Tomorrow, 9:00 AM');
 expect(row('pin-asks').querySelector('[data-icon="pin"]'), 'a pinned one that waits keeps a small pin').not.toBeNull();
 expect(row('pin').querySelector('[data-icon="pin"]'), 'its own head says Pinned').toBeNull();
 const face = row('asked').querySelector<HTMLElement>('.fw')!;
 expect(face.getAttribute('aria-hidden')).toBe('true');
 expect(face.querySelector('.dot')).toBeNull();
 expect(face.querySelector('.face')!.getAttribute('data-agent')).toBe('cd');
 expect(face.querySelector('.face')!.classList.contains('face--still')).toBe(true);
 const who = row('asked').querySelector('.thread-item__who')!;
 expect(face.getBoundingClientRect().width).toBe(16);
 expect(who.getBoundingClientRect().left - face.getBoundingClientRect().right).toBe(6);
 // With the keyboard on it Done stands where the standing was, which its name still says.
 const link = screen.getByRole('link', { name: /^Three ad angles/ });
 await userEvent.keyboard('{Tab}');
 (link.element() as HTMLElement).focus();
 expect(end('asked').getBoundingClientRect().width).toBe(1);
 await expect.element(link).toHaveAccessibleName(/Waiting on you, 12m$/);
 (link.element() as HTMLElement).blur();
 // Orange is for what waits on the reader; another person's question is said in the quiet colour.
 const colour = (element: Element) => getComputedStyle(element).color;
 expect(colour(end('asked'))).not.toBe(colour(end('hers')));
 expect(colour(end('hers'))).toBe(colour(end('pin')));
 for (const id of ['asked', 'done', 'work']) expect(colour(end(id).querySelector('.gw-icon')!), id).toBe(colour(end(id)));
 // An Arabic title starts at the row's edge as an English one does.
 const edges = (id: string) => { const { left, right } = row(id).querySelector('.od-truncate')!.getBoundingClientRect(); return [left, right]; };
 expect(edges('work')).toEqual(edges('pin'));
 expect(colour(screen.container.querySelector('[data-group="waiting"] .sb-label')!)).toBe(colour(end('asked')));
});

test('a row is 44 px high, 56 on a phone, and at 248 px the longest Agent name ends in an ellipsis with the standing whole after it', async () => {
 const { row, end } = await list({ group: 'day' });
 for (const [width, high, face] of [[1440, 44, 16], [390, 56, 18]]) {
  await page.viewport(width, 900);
  for (const id of ['asked', 'work', 'hers']) expect(row(id).querySelector('a')!.getBoundingClientRect().height, `${id} at ${width}`).toBe(high);
  expect(row('work').querySelector('.fw')!.getBoundingClientRect().width).toBe(face);
  const who = row('work').querySelector<HTMLElement>('.thread-item__who')!;
  expect(who.scrollWidth).toBeGreaterThan(who.clientWidth);
  expect(getComputedStyle(who).textOverflow).toBe('ellipsis');
  for (const id of ['work', 'asked', 'hers']) {
   const [box, link] = [end(id).getBoundingClientRect(), row(id).querySelector('a')!.getBoundingClientRect()];
   expect(end(id).scrollWidth, `${id} at ${width}`).toBeLessThanOrEqual(end(id).clientWidth);
   expect(box.right).toBeLessThanOrEqual(link.right - 8 + 0.5);
  }
 }
 expect(end('work').textContent).toBe('Working');
});

test('grouped by Agent the last words stand in place of the face and the name, and a pinned row keeps both', async () => {
 const { row } = await list({ group: 'agent' });
 expect(row('asked').querySelector('.thread-item__line')!.textContent).toBe('Which of the three first?');
 expect(row('asked').querySelector('.thread-item__line')!.getAttribute('dir')).toBe('auto');
 expect([row('asked').querySelector('.fw'), row('asked').querySelector('.thread-item__who')]).toEqual([null, null]);
 expect(row('asked').querySelector('.thread-end')!.textContent).toBe('Waiting on you');
 expect(row('pin').querySelector('.thread-item__who')!.textContent).toBe('Growth Manager');
 expect(row('pin').querySelector('.fw')).not.toBeNull();
});

test('One line stays a choice in the view menu: the title and how it stands', async () => {
 const { screen, row } = await list({});
 await userEvent.click(screen.getByRole('button', { name: 'View options for Conversations' }));
 const menu = screen.getByRole('menu', { name: 'View options for Conversations' });
 await expect.element(menu.getByRole('menuitemradio', { name: 'Two lines' })).toBeChecked();
 await userEvent.click(menu.getByRole('menuitemradio', { name: 'One line' }));
 await expect.poll(() => row('asked').querySelector('.thread-item__who')).toBeNull();
 expect(row('asked').querySelector('.thread-item--two')).toBeNull();
 expect(row('asked').querySelector('.thread-end')!.textContent).toBe('Waiting on you, 12m');
 // On a phone too, beside its ⋯, which holds Done.
 await page.viewport(390, 900);
 const [end, more] = [row('hers').querySelector('.thread-end')!, row('hers').querySelector('.thread-more')!].map(one => one.getBoundingClientRect());
 expect(end.width).toBeGreaterThan(20);
 expect(end.right).toBeLessThanOrEqual(more.left + 0.5);
});
