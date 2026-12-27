import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import RecentChats from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import '@/app/globals.css';
import '@/app/shell.css';

const archive = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive, confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

// #3905, #4434: Group by status puts Waiting on you above Pinned, then Finished, Working and Recent, and a row's Done button
// and menu Done archive it; Done is a named button the keyboard reaches, shown under the pointer or the focus.
test('Group by status orders the panel by what needs the person, and Done archives a row from its named button and its menu', async () => {
 await page.viewport(1440, 900);
 const now = new Date().toISOString();
 const chats = [
  { id: 'pin', title: 'Pinned plan', at: now, pinned: true },
  { id: 'wait', title: 'Wait plan', at: now, status: 'waiting' as const, unread: true },
  { id: 'work', title: 'Work plan', at: now, status: 'running' as const, unread: true },
  { id: 'unread', title: 'Unread plan', at: now, unread: true },
  { id: 'idle', title: 'Quiet plan', at: now, status: 'idle' as const },
 ];
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations: { group: 'status' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <RecentChats person="p-1" slug="rs" company="co-1" chats={chats}/>
 </SidebarViewProvider></div>);
 const groups = [...screen.container.querySelectorAll('.thread-group')].map(group => [group.getAttribute('data-group'), [...group.querySelectorAll('a .od-truncate')].map(title => title.textContent)]);
 expect(groups).toEqual([['waiting', ['Wait plan']], ['pinned', ['Pinned plan']], ['finished', ['Unread plan']], ['working', ['Work plan']], ['recent', ['Quiet plan']]]);
 expect([...screen.container.querySelectorAll('.thread-head')].map(head => head.textContent)).toEqual(['Waiting on you 1', 'Pinned 1', 'Finished 1', 'Working 1', 'Recent 1']);
 const row = screen.container.querySelector('.thread-row:has(a[href$="/conversations/idle"])') as HTMLElement;
 const done = row.querySelector<HTMLButtonElement>('.thread-done')!;
 expect(done.textContent).toBe('Done');
 const seen = () => Math.min(...[done, done.parentElement!].map(one => Number(getComputedStyle(one).opacity)));
 expect(seen()).toBe(0);
 done.focus();
 expect(document.activeElement).toBe(done);
 expect(seen()).toBe(1);
 await userEvent.click(done);
 expect(archive).toHaveBeenLastCalledWith([{ id: 'idle', title: 'Quiet plan' }]);
 await userEvent.click(screen.getByRole('button', { name: 'More: Quiet plan' }));
 const item = screen.getByRole('menuitem', { name: 'Done' });
 await expect.element(item).toBeVisible();
 await userEvent.click(item);
 expect(archive).toHaveBeenCalledTimes(2);
});

// #5385: nothing goes on in a chat whose answer never came until its person sends again.
test('a chat whose answer never came stands under Waiting on you and says No reply on its row, in the waiting colour', async () => {
 await page.viewport(1440, 900);
 const now = new Date().toISOString();
 const chats = [{ id: 'wait', title: 'Wait plan', at: now, asks: true }, { id: 'failed', title: 'Failed plan', at: now, unread: true, unanswered: true }, { id: 'unread', title: 'Unread plan', at: now, unread: true }];
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations: { group: 'status' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <RecentChats person="p-1" slug="rs" company="co-1" chats={chats}/>
 </SidebarViewProvider></div>);
 expect([...screen.container.querySelectorAll('.thread-head')].map(head => head.textContent)).toEqual(['Waiting on you 2', 'Finished 1']);
 const end = (id: string) => screen.container.querySelector<HTMLElement>(`.thread-row:has(a[href$="/conversations/${id}"]) .thread-end`)!;
 expect(end('failed').textContent).toBe('No reply');
 expect(end('failed').querySelector('[data-icon="alert"]')).not.toBeNull();
 expect(getComputedStyle(end('failed')).color).toBe(getComputedStyle(end('wait')).color);
 await expect.element(screen.getByRole('link', { name: /^Failed plan[ ,]+No reply$/ })).toBeVisible();
});
