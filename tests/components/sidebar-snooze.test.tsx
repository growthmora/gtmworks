import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import RecentChats from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { ToastHost } from '@/app/toast';
import '@/app/globals.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// #3909: a person snoozes their own Conversation from its ⋯ menu (Later today, Tomorrow at 9:00, Next week or a picked
// time), sees it leave the groups for the Snoozed fold, and Unsnoozes it from there; another person's row offers no
// snooze.
test('a person snoozes a Conversation from its menu, sees it under Snoozed and Unsnoozes it; another person\'s row has no Snooze', async () => {
 const posts: { company?: string; person?: string; chats?: string[]; until?: string | null }[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url === '/api/conversation-snooze' && init?.method === 'POST') {
   const body = JSON.parse(String(init.body)) as typeof posts[number];
   posts.push(body);
   return new Response(JSON.stringify({ done: body.chats ?? [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return new Response('{}', { status: 404 });
 }));
 await page.viewport(1440, 900);
 const now = Date.now();
 const chats = [
  { id: 'one', title: 'First plan', at: new Date(now).toISOString() },
  { id: 'two', title: 'Second plan', at: new Date(now - 60000).toISOString() },
  { id: 'other', title: 'Mona plan', owner: 'p-2', ownerName: 'Mona', at: new Date(now - 120000).toISOString() },
 ];
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" admin initial={{ known: true, view: { conversations: { everyone: true } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <RecentChats person="p-1" slug="rs" company="co-1" chats={chats} lead="Lead" admin people={[{ id: 'p-2', name: 'Mona', photo: null }]}/><ToastHost/>
 </SidebarViewProvider></div>);
 const rowOf = (title: string) => [...screen.container.querySelectorAll('.thread-row')].find(row => row.textContent?.includes(title)) as HTMLElement;

 // Open the row's ⋯ menu on another person's Conversation: it offers no Snooze.
 await userEvent.click(screen.getByRole('button', { name: 'More: Mona plan' }));
 expect(screen.getByRole('menuitem', { name: 'Snooze…' }).query()).toBeNull();
 await userEvent.keyboard('{Escape}');

 // Open the snooze dialog from the first row's menu: the three presets are named, with the picked time too.
 const before = Date.now();
 await userEvent.click(screen.getByRole('button', { name: 'More: First plan' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Snooze…' }));
 const dialog = screen.getByRole('dialog', { name: 'Snooze conversation' });
 await expect.element(dialog).toBeVisible();
 await expect.element(dialog.getByRole('button', { name: /Later today/ })).toBeVisible();
 await expect.element(dialog.getByRole('button', { name: 'Tomorrow at 9:00' })).toBeVisible();
 await expect.element(dialog.getByRole('button', { name: /Next week/ })).toBeVisible();
 await expect.element(dialog.getByLabelText('Date and time')).toBeVisible();
 await userEvent.click(dialog.getByRole('button', { name: /Later today/ }));
 const after = Date.now();
 await expect.poll(() => posts.length).toBe(1);
 expect(posts[0]).toMatchObject({ company: 'co-1', person: 'p-1', chats: ['one'] });
 const until = Date.parse(posts[0].until!);
 expect(until).toBeGreaterThanOrEqual(before + 3 * 3600000);
 expect(until).toBeLessThanOrEqual(after + 3 * 3600000);
 await expect.element(dialog).not.toBeInTheDocument();

 // It leaves the groups for the Snoozed group at the end, folded; opening it shows the row and its Unsnooze.
 await expect.poll(() => [...screen.container.querySelectorAll('.thread-group:not([data-group="snoozed"]) .od-truncate')].map(title => title.textContent)).toEqual(['Second plan', 'Mona plan']);
 const fold = screen.container.querySelector('.thread-group[data-group="snoozed"]') as HTMLElement;
 expect(fold.querySelector('.thread-row')).toBeNull();
 const head = screen.getByRole('button', { name: 'Snoozed 1' });
 await expect.element(head).toHaveAttribute('aria-expanded', 'false');
 await userEvent.click(head);
 await expect.element(screen.getByRole('button', { name: 'Unsnooze' })).toBeVisible();
 expect(rowOf('First plan').closest('.thread-group[data-group="snoozed"]')).not.toBeNull();

 // Unsnooze brings it back to the groups and says so.
 await userEvent.click(screen.getByRole('button', { name: 'Unsnooze' }));
 await expect.poll(() => posts.length).toBe(2);
 expect(posts[1]).toMatchObject({ company: 'co-1', person: 'p-1', chats: ['one'], until: null });
 await expect.poll(() => screen.container.querySelector('.thread-group[data-group="snoozed"]')).toBeNull();
 await expect.poll(() => [...screen.container.querySelectorAll('.thread-group .od-truncate')].map(title => title.textContent)).toEqual(['First plan', 'Second plan', 'Mona plan']);
 await expect.element(screen.getByText('Unsnoozed')).toBeVisible();
});
