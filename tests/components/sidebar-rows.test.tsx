import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import RecentChats from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import '@/app/globals.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// #3906: the Conversations panel's Rows choice is One line by default and Two lines when chosen; with Two lines the
// Engine session list's preview sits under the title, muted and cut to one line, in its own direction.
test('Rows starts on One line and Two lines shows the preview under the title in its own direction', async () => {
 vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
 const now = new Date().toISOString();
 const chats = [{ id: 'plan', title: 'Week-2 launch plan', line: 'Open with the spring launch plan day by day', at: now, unread: true }];
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations: { rows: 'one' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <RecentChats person="p-1" slug="rs" company="co-1" chats={chats} lead="Lead"/>
 </SidebarViewProvider></div>);
 const row = () => screen.container.querySelector('.thread-row:has(a[href$="/conversations/plan"])')!;
 const title = () => row().querySelector('.thread-item__txt > .od-truncate')!;
 expect(row().querySelector('.thread-item__line')).toBeNull();
 await userEvent.click(screen.getByRole('button', { name: 'View options for Conversations' }));
 const menu = screen.getByRole('menu', { name: 'View options for Conversations' });
 const one = menu.getByRole('menuitemradio', { name: 'One line' });
 const two = menu.getByRole('menuitemradio', { name: 'Two lines' });
 await expect.element(one).toBeVisible();
 await expect.element(one).toHaveAttribute('aria-checked','true');
 await expect.element(two).toHaveAttribute('aria-checked','false');
 await userEvent.click(two);
 await expect.element(two).toHaveAttribute('aria-checked','true');
 await expect.element(one).toHaveAttribute('aria-checked','false');
 const line = row().querySelector('.thread-item__line')!;
 expect(line.textContent).toBe('Open with the spring launch plan day by day');
 expect(line.getAttribute('dir')).toBe('auto');
 expect(line.classList.contains('od-truncate')).toBe(true);
 expect(getComputedStyle(line).color).not.toBe(getComputedStyle(title()).color);
 expect(getComputedStyle(line).fontWeight).toBe('400');
 expect(row().querySelector('.thread-item--two')).not.toBeNull();
});
