import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import RecentChats from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import type { SidebarView } from '@/lib/sidebar.mjs';
import { SavedViewsMenu } from '@/app/conversation-saved-views';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/sidebar-view.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/pq/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// #3911: a person saves two views of the Conversations panel under names, switches between them, renames one, updates it
// with the current choices and deletes the other; each choice is kept in their sidebar view on the server.
test('a person saves, switches, renames, updates and deletes saved views of the Conversations panel', async () => {
 const saves: SidebarView[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url === '/api/sidebar/view' && init?.method === 'PUT') {
   const body = JSON.parse(String(init.body)) as { view: SidebarView; revision: number };
   saves.push(body.view);
   return new Response(JSON.stringify({ revision: body.revision + 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return new Response('{}', { status: 404 });
 }));
 const now = Date.now();
 const chats = [
  { id: 'one', title: 'Alpha plan', line: 'First line preview', at: new Date(now - 1000).toISOString(), agent: 'lead' },
  { id: 'two', title: 'Bravo plan', line: 'Second line preview', at: new Date(now - 2000).toISOString(), agent: 'lead', unread: true },
  { id: 'three', title: 'Charlie plan', line: 'Third line preview', at: new Date(now - 3000).toISOString(), agent: 'lead' },
 ];
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations: { group: 'day', rows: 'one' } }, revision: 1 }} agents={[{ id: 'lead', name: 'Lead' }]} drawn={['conversations']}>
  <RecentChats person="p-1" slug="pq" company="co-1" chats={chats}/>
 </SidebarViewProvider></div>);
 const rows = () => [...screen.container.querySelectorAll('#sb-conversations .thread-row .thread-item__txt > .od-truncate:not(.thread-item__line)')].map(node => node.textContent);
 const menu = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'View options for Conversations' }));
  return screen.getByRole('menu', { name: 'View options for Conversations' });
 };
 const saveView = async (name: string) => {
  await userEvent.click(screen.getByRole('menuitem', { name: 'Save view…' }));
  const dialog = screen.getByRole('dialog', { name: 'Save view' });
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'View name' }).fill(name);
  await userEvent.click(dialog.getByRole('button', { name: 'Save view', exact: true }));
  await expect.element(dialog).not.toBeInTheDocument();
 };

 // Save the default arrangement as Recent.
 let opened = await menu();
 await expect.element(opened.getByRole('menuitem', { name: 'Save view…' })).toBeVisible();
 await saveView('Recent');
 await expect.poll(() => saves.at(-1)?.saved.length).toBe(1);
 expect(saves.at(-1)?.saved[0]).toMatchObject({ name: 'Recent', conversations: { sort: 'activity', group: 'day', rows: 'one', unread: false } });

 // Change every arrangement choice and save that as Unread.
 opened = await menu();
 await userEvent.click(opened.getByRole('menuitemradio', { name: 'Name' }));
 await userEvent.click(opened.getByRole('group', { name: 'Group' }).getByRole('menuitemradio', { name: 'None' }));
 await userEvent.click(opened.getByRole('menuitemradio', { name: 'Two lines' }));
 await userEvent.click(opened.getByRole('menuitemcheckbox', { name: 'Unread only' }));
 await saveView('Unread');
 await expect.poll(() => saves.at(-1)?.saved.length).toBe(2);
 expect(saves.at(-1)?.saved[1]).toMatchObject({ name: 'Unread', conversations: { sort: 'name', group: 'none', rows: 'two', unread: true } });
 expect(await rows()).toEqual(['Bravo plan']);
 expect(screen.container.querySelector('.sb-filterline')?.textContent).toContain('Filtered · 2 hidden');
 expect(screen.container.querySelectorAll('.thread-item--two')).toHaveLength(1);

 // The menu lists both saved views at its top; choosing one applies it.
 opened = await menu();
 expect(opened.getByRole('menuitem', { name: 'Recent' }).query()).not.toBeNull();
 await userEvent.click(opened.getByRole('menuitem', { name: 'Recent' }));
 await expect.poll(rows).toEqual(['Alpha plan', 'Bravo plan', 'Charlie plan']);
 expect(screen.container.querySelectorAll('.thread-item--two')).toHaveLength(0);
 await expect.poll(() => saves.at(-1)?.conversations).toMatchObject({ sort: 'activity', group: 'day', rows: 'one', unread: false });
 opened = await menu();
 await expect.element(opened.getByRole('menuitemradio', { name: 'Last activity' })).toBeChecked();
 await expect.element(opened.getByRole('menuitemradio', { name: 'By day' })).toBeChecked();
 await expect.element(opened.getByRole('menuitemradio', { name: 'One line' })).toBeChecked();
 await expect.element(opened.getByRole('menuitemcheckbox', { name: 'Unread only' })).not.toBeChecked();
 await userEvent.click(opened.getByRole('menuitem', { name: 'Unread' }));
 await expect.poll(rows).toEqual(['Bravo plan']);
 await expect.poll(() => saves.at(-1)?.conversations).toMatchObject({ sort: 'name', group: 'none', rows: 'two', unread: true });

 // Rename Recent to Daily.
 opened = await menu();
 await userEvent.click(opened.getByRole('menuitem', { name: 'Rename view Recent' }));
 const renaming = screen.getByRole('dialog', { name: 'Rename view' });
 await expect.element(renaming).toBeVisible();
 const input = renaming.getByRole('textbox', { name: 'View name' });
 expect(input.element()).toHaveValue('Recent');
 await input.fill('Daily');
 await userEvent.click(renaming.getByRole('button', { name: 'Rename' }));
 await expect.element(renaming).not.toBeInTheDocument();
 await expect.poll(() => saves.at(-1)?.saved.map(view => view.name)).toEqual(['Daily', 'Unread']);

 // Update Daily with the current choices (the Unread arrangement, plus Sort Created).
 opened = await menu();
 await userEvent.click(opened.getByRole('menuitemradio', { name: 'Created' }));
 await userEvent.click(opened.getByRole('menuitem', { name: 'Update view Daily with the current choices' }));
 await expect.poll(() => saves.at(-1)?.saved.find(view => view.name === 'Daily')?.conversations).toMatchObject({ sort: 'created', group: 'none', rows: 'two', unread: true });

 // Delete Unread.
 opened = await menu();
 await userEvent.click(opened.getByRole('menuitem', { name: 'Delete view Unread' }));
 await expect.poll(() => saves.at(-1)?.saved.map(view => view.name)).toEqual(['Daily']);
 opened = await menu();
 expect(opened.getByRole('menuitem', { name: 'Unread' }).query()).toBeNull();
 expect(opened.getByRole('menuitem', { name: 'Daily' }).query()).not.toBeNull();
});

test('a view saved while another device changed the list keeps the arrangement the person saw, not the other device\'s', async () => {
 // The phone has since sorted the list by name: the laptop's save is answered with that view, and is made again on it.
 let kept: { view: unknown; revision: number } = { view: { conversations: { sort: 'name', group: 'agent', rows: 'two' } }, revision: 2 };
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  if (String(input) !== '/api/sidebar/view' || init?.method !== 'PUT') return new Response('{}', { status: 404 });
  const body = JSON.parse(String(init.body)) as { view: SidebarView; revision: number };
  if (body.revision !== kept.revision) return Response.json({ error: 'sidebarViewChanged', ...kept }, { status: 409 });
  kept = { view: body.view, revision: body.revision + 1 };
  return Response.json(kept);
 }));
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations: { group: 'day', rows: 'one' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <RecentChats person="p-1" slug="pq" company="co-1" chats={[{ id: 'one', title: 'Alpha plan', at: new Date().toISOString(), agent: 'lead' }]}/>
 </SidebarViewProvider></div>);
 await userEvent.click(screen.getByRole('button', { name: 'View options for Conversations' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Save view…' }));
 await screen.getByRole('textbox', { name: 'View name' }).fill('My day');
 await userEvent.click(screen.getByRole('dialog').getByRole('button', { name: 'Save view', exact: true }));
 await expect.poll(() => kept.revision).toBe(3);
 const view = kept.view as SidebarView;
 expect(view.saved).toMatchObject([{ name: 'My day', conversations: { sort: 'activity', group: 'day', rows: 'one' } }]);
 expect(view.conversations).toMatchObject({ sort: 'name', group: 'agent', rows: 'two' });
});

// A name is up to 60 characters and need not hold a space: it breaks inside the menu, never pushing a view's Rename,
// Update and Delete out of it.
test('a long one-word view name breaks inside the menu, and the view’s three buttons stay in it', async () => {
 const name = 'Quarterly_report_waiting_for_the_whole_team_2026_final_copy';
 const nothing = () => {};
 const screen = await render(<div className="gw"><div className="sb-viewmenu"><div className="menu more-menu__pop sb-viewpop" role="menu">
  <SavedViewsMenu views={[{ id: 'one', name, conversations: {} as SidebarView['conversations'] }]} close={nothing} save={nothing} apply={nothing} rename={nothing} update={nothing} remove={nothing}/>
 </div></div></div>);
 const menu = screen.container.querySelector<HTMLElement>('.sb-viewpop')!;
 expect(menu.scrollWidth).toBeLessThanOrEqual(menu.clientWidth);
 const remove = screen.getByRole('menuitem', { name: `Delete view ${name}` }).element();
 expect(remove.getBoundingClientRect().right).toBeLessThanOrEqual(menu.getBoundingClientRect().right);
 // Every character of the name is in sight.
 const words = menu.querySelector<HTMLElement>('.sb-savedview__apply .menu__t')!;
 expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
});
