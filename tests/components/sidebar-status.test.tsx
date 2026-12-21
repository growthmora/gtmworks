import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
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

// #3905: Group by status puts Waiting on you, Working, Unread and Everything else under Pinned, and a row's Done button
// and menu Done archive it; Done is a named button the keyboard reaches, shown under the pointer or the focus.
test('Group by status orders the panel by what needs the person, and Done archives a row from its named button and its menu', async () => {
 const now = new Date().toISOString();
 const chats = [
  { id: 'pin', title: 'Pinned plan', at: now, pinned: true, status: 'waiting' as const },
  { id: 'wait', title: 'Wait plan', at: now, status: 'waiting' as const, unread: true },
  { id: 'work', title: 'Work plan', at: now, status: 'running' as const, unread: true },
  { id: 'unread', title: 'Unread plan', at: now, unread: true },
  { id: 'idle', title: 'Quiet plan', at: now, status: 'idle' as const },
 ];
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations: { group: 'status' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <RecentChats person="p-1" slug="rs" company="co-1" chats={chats} lead="Lead"/>
 </SidebarViewProvider></div>);
 const groups = [...screen.container.querySelectorAll('.thread-group')].map(group => [group.getAttribute('data-group'), [...group.querySelectorAll('a .od-truncate')].map(title => title.textContent)]);
 expect(groups).toEqual([['pinned', ['Pinned plan']], ['waiting', ['Wait plan']], ['working', ['Work plan']], ['unread', ['Unread plan']], ['other', ['Quiet plan']]]);
 expect([...screen.container.querySelectorAll('.thread-group .sb-label')].map(label => label.textContent)).toEqual(['Pinned', 'Waiting on you', 'Working', 'Unread', 'Everything else']);
 const row = screen.container.querySelector('.thread-row:has(a[href$="/conversations/idle"])') as HTMLElement;
 const done = row.querySelector<HTMLButtonElement>('.thread-done')!;
 expect(done.textContent).toBe('Done');
 expect(getComputedStyle(done).opacity).toBe('0');
 done.focus();
 expect(document.activeElement).toBe(done);
 expect(getComputedStyle(done).opacity).toBe('1');
 await userEvent.click(done);
 expect(archive).toHaveBeenLastCalledWith([{ id: 'idle', title: 'Quiet plan' }]);
 await userEvent.click(screen.getByRole('button', { name: 'More: Quiet plan' }));
 const item = screen.getByRole('menuitem', { name: 'Done' });
 await expect.element(item).toBeVisible();
 await userEvent.click(item);
 expect(archive).toHaveBeenCalledTimes(2);
});
