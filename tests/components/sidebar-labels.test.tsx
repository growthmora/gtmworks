import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import RecentChats from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { ConversationLabelsProvider } from '@/app/conversation-labels';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

type Label = { id: string; name: string; color: string };
// #3908: a person makes a label, puts Conversations under it from a row's menu, sees the small coloured marks, groups
// and filters by the label in the view menu, and renames and deletes it.
test('a person makes, marks, groups, filters, renames and deletes their own coloured labels', async () => {
 const state: { labels: Label[]; marks: Record<string, string[]> } = { labels: [], marks: {} };
 const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith('/api/conversation-labels')) return new Response('{}', { status: 404 });
  if (init?.method === 'POST') {
   const body = JSON.parse(String(init.body)) as { act: string; id?: string; name?: string; color?: string; conversation?: string; marked?: boolean };
   if (body.act === 'make' && body.name && body.color) state.labels.push({ id: `l${state.labels.length + 1}`, name: body.name, color: body.color });
   if (body.act === 'rename' && body.id && body.name) { const label = state.labels.find(one => one.id === body.id); if (label) label.name = body.name; }
   if (body.act === 'delete' && body.id) {
    state.labels = state.labels.filter(one => one.id !== body.id);
    for (const key of Object.keys(state.marks)) state.marks[key] = state.marks[key].filter(id => id !== body.id);
   }
   if (body.act === 'mark' && body.id && body.conversation) {
    const set = new Set(state.marks[body.conversation] ?? []);
    if (body.marked) set.add(body.id); else set.delete(body.id);
    state.marks[body.conversation] = [...set];
   }
   return json(state);
  }
  return json(state);
 }));
 const now = new Date().toISOString();
 const chats = [
  { id: 'one', title: 'First plan', at: now },
  { id: 'two', title: 'Second plan', at: now },
  { id: 'three', title: 'Third plan', at: now },
 ];
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations: { group: 'label' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <ConversationLabelsProvider company="co-1" person="p-1"><RecentChats person="p-1" slug="rs" company="co-1" chats={chats} lead="Lead"/></ConversationLabelsProvider>
 </SidebarViewProvider></div>);
 const sidebar = () => screen.container.querySelector('.sidebar') ?? screen.container;
 const rowOf = (title: string) => [...screen.container.querySelectorAll('.thread-row')].find(row => row.textContent?.includes(title)) as HTMLElement;

 // Make a label from the first row's ⋯ menu and put that Conversation under it.
 await userEvent.click(screen.getByRole('button', { name: 'More: First plan' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Labels…' }));
 const dialog = screen.getByRole('dialog', { name: 'Labels' });
 await expect.element(dialog).toBeVisible();
 await dialog.getByRole('textbox', { name: 'New label' }).fill('Client');
 await userEvent.click(dialog.getByRole('radio', { name: 'Jade' }));
 await userEvent.click(dialog.getByRole('button', { name: 'Make label' }));
 const client = dialog.getByRole('checkbox', { name: 'Client' });
 await expect.element(client).toBeVisible();
 await userEvent.click(client);
 await expect.element(client).toBeChecked();
 await userEvent.click(dialog.getByRole('button', { name: 'Done' }));
 await expect.element(dialog).not.toBeInTheDocument();
 expect(rowOf('First plan').querySelector('.thread-label-mark')?.getAttribute('aria-label')).toBe('Client');

 // Label a second Conversation from its menu too.
 await userEvent.click(screen.getByRole('button', { name: 'More: Second plan' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Labels…' }));
 const second = screen.getByRole('dialog', { name: 'Labels' });
 await userEvent.click(second.getByRole('checkbox', { name: 'Client' }));
 await expect.element(second.getByRole('checkbox', { name: 'Client' })).toBeChecked();
 await userEvent.click(second.getByRole('button', { name: 'Done' }));
 expect(rowOf('Second plan').querySelector('.thread-label-mark')?.getAttribute('aria-label')).toBe('Client');

 // Group by label: both labelled ones under the label, the other under No label.
 await expect.poll(() => [...screen.container.querySelectorAll('.thread-group')].map(group => [group.getAttribute('data-group'), [...group.querySelectorAll('.thread-row')].map(row => row.querySelector('.od-truncate')?.textContent)]))
  .toEqual([['label:l1', ['First plan', 'Second plan']], ['label:', ['Third plan']]]);
 await expect.poll(() => screen.container.querySelector('.thread-group .sb-label')?.textContent).toBe('Client');

 // The view menu offers Group by label and Filter by labels; choosing Client filters the list and says what it hid.
 await userEvent.click(screen.getByRole('button', { name: 'View options for Conversations' }));
 const menu = screen.getByRole('menu', { name: 'View options for Conversations' });
 await expect.element(menu.getByRole('menuitemradio', { name: 'By label' })).toBeChecked();
 await userEvent.click(menu.getByRole('menuitemcheckbox', { name: 'Client' }));
 await expect.poll(() => [...screen.container.querySelectorAll('.thread-group')].map(group => group.getAttribute('data-group'))).toEqual(['label:l1']);
 expect(sidebar().textContent).toContain('Filtered · 1 hidden');
 await userEvent.keyboard('{Escape}');

 // Rename and then delete the label from a row's dialog.
 await userEvent.click(screen.getByRole('button', { name: 'More: First plan' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Labels…' }));
 const again = screen.getByRole('dialog', { name: 'Labels' });
 await userEvent.click(again.getByRole('button', { name: 'Rename Client' }));
 const rename = again.getByRole('textbox', { name: 'Label name' });
 await rename.fill('Clients');
 await userEvent.keyboard('{Enter}');
 await expect.element(again.getByRole('checkbox', { name: 'Clients' })).toBeVisible();
 await userEvent.click(again.getByRole('button', { name: 'Delete Clients' }));
 await userEvent.click(again.getByRole('button', { name: 'Delete label' }));
 await expect.poll(() => state.labels.length).toBe(0);
 await expect.element(again.getByText('No labels yet. Make one to group and filter your Conversations.')).toBeVisible();
 await userEvent.click(again.getByRole('button', { name: 'Done' }));
 await expect.poll(() => screen.container.querySelectorAll('.thread-label-mark').length).toBe(0);
});
