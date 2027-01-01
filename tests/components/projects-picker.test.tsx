import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { ProjectsProvider } from '@/app/projects';
import SidebarProjects from '@/app/sidebar-projects';
import en from '@/lib/messages/areas/projects.en.json';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/pq/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
// The section's own Conversation rows reach the server's actions, which no browser loads.
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));
afterEach(() => { vi.unstubAllGlobals(); });

// #5472: an Agent with no folder at all has nothing to choose, and the picker says where a folder is made. Inside a folder
// with no folders in it there is nothing to add to "No folders here.".
test('the picker of an Agent with no folder says where one is made, and inside a folder says only that it has none', async () => {
  // Mira has one folder, with none in it; Reach has none.
  vi.stubGlobal('fetch', async (url: string) => {
    const asked = new URL(url, location.href).searchParams;
    if (asked.get('intent') === 'folders') return new Response(JSON.stringify({ folders: asked.get('agent') === 'mira' && !asked.get('folder') ? [{ name: 'tidewater', project: null }] : [] }));
    return new Response(JSON.stringify({ agents: [{ agent: 'mira', name: 'Mira', mark: 'm1', projects: [] }, { agent: 'reach', name: 'Reach', mark: 'm1', projects: [] }] }));
  });
  const screen = await render(<ProjectsProvider company="co-1" slug="pq" person="p-1"><SidebarProjects slug="pq" chats={[]} person="p-1"/></ProjectsProvider>);
  const add = screen.getByRole('button', { name: en.projectOpenFolder });
  await expect.element(add).toBeEnabled();
  await add.click();
  const picker = screen.getByRole('dialog', { name: en.projectOpenFolder });
  await picker.getByRole('button', { name: 'Open tidewater' }).click();
  await expect.element(picker.getByRole('listitem').getByText(/^No folders here/)).toHaveTextContent(en.projectFoldersNone);
  await picker.getByRole('radio', { name: 'Reach' }).click();
  await expect.element(picker.getByRole('listitem').getByText(/^No folders here/)).toHaveTextContent('No folders here. An Administrator or a Manager makes one with New folder, under Files on the Agent’s page.');
});

// The picker's own words for a failed read ask for nothing: Try again stands beside them, so they never say it twice.
test('a folder read that failed says why beside Try again, once', async () => {
  let error = 'projectUnavailable';
  vi.stubGlobal('fetch', async (url: string) => {
    if (new URL(url, location.href).searchParams.get('intent') === 'folders') return new Response(JSON.stringify({ error }), { status: 503 });
    return new Response(JSON.stringify({ agents: [{ agent: 'mira', name: 'Mira', mark: 'm1', projects: [] }] }));
  });
  const screen = await render(<ProjectsProvider company="co-1" slug="pq" person="p-1"><SidebarProjects slug="pq" chats={[]} person="p-1"/></ProjectsProvider>);
  const add = screen.getByRole('button', { name: en.projectOpenFolder });
  await expect.element(add).toBeEnabled();
  await add.click();
  const said = screen.getByRole('dialog', { name: en.projectOpenFolder }).getByRole('alert');
  await expect.poll(() => said.element().textContent).toBe('The folders couldn’t be read. Try again');
  error = 'projectEngineNotReached';
  await said.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => said.element().textContent).toBe('The Engine didn’t answer. Try again');
});
