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

// #3910: Then by draws a second level of groups under each outer group, each inner group folds under its own chevron,
// and the fold is kept in the person's sidebar view.
test('Then by draws inner groups under each outer group and folds an inner group into the view', async () => {
 const saved: unknown[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url === '/api/sidebar/view' && init?.method === 'PUT') {
   const body = JSON.parse(String(init.body)) as { view?: unknown };
   saved.push(body.view);
   return Response.json({ view: body.view, revision: 2 });
  }
  return new Response('{}', { status: 404 });
 }));
 const now = new Date();
 const local = (day: number, hour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hour).toISOString();
 const chats = [
  { id: 'pin', title: 'Pinned plan', at: local(-2, 9), pinned: true, agent: 'lead' },
  { id: 'lead-today', title: 'Lead today', at: local(0, 8), agent: 'lead' },
  { id: 'lead-yesterday', title: 'Lead yesterday', at: local(-1, 8), agent: 'lead' },
  { id: 'ads-today', title: 'Ads today', at: local(0, 7), agent: 'ads' },
 ];
 const screen = await render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations: { group: 'agent', then: 'day' } }, revision: 1 }} agents={[{ id: 'lead', name: 'Lead' }, { id: 'ads', name: 'Ads' }]} drawn={['conversations']}>
  <RecentChats person="p-1" slug="rs" company="co-1" chats={chats} lead="Lead"/>
 </SidebarViewProvider></div>);
 const outer = () => [...screen.container.querySelectorAll('#sb-conversations > .thread-group')].map(group => [group.getAttribute('data-group'), [...group.querySelectorAll(':scope > .thread-group--inner')].map(inner => [inner.getAttribute('data-group'), [...inner.querySelectorAll('.thread-row .od-truncate')].map(row => row.textContent)])]);
 expect(outer()).toEqual([
  ['pinned', []],
  ['agent:lead', [['today', ['Lead today']], ['yesterday', ['Lead yesterday']]]],
  ['agent:ads', [['today', ['Ads today']]]],
 ]);
 expect(screen.container.querySelector('[data-group="pinned"] .thread-row .od-truncate')?.textContent).toBe('Pinned plan');
 // The view menu offers Then by Day, chosen, and leaves out the first group's own choice.
 await userEvent.click(screen.getByRole('button', { name: 'View options for Conversations' }));
 const menu = screen.getByRole('menu', { name: 'View options for Conversations' });
 await expect.element(menu.getByRole('menuitemradio', { name: 'By Agent' })).toBeChecked();
 await expect.element(menu.getByRole('menuitemradio', { name: 'Day', exact: true })).toBeChecked();
 expect(menu.getByRole('menuitemradio', { name: 'Agent', exact: true }).query()).toBeNull();
 await userEvent.keyboard('{Escape}');
 // Folding Lead's Today group hides its rows, keeps Mira's/Ads's open, and saves the fold in the view.
 const lead = screen.container.querySelector('[data-group="agent:lead"]') as HTMLElement;
 const fold = lead.querySelector<HTMLButtonElement>('button[aria-label="Fold Today"]')!;
 await userEvent.click(fold);
 await expect.poll(() => fold.getAttribute('aria-expanded')).toBe('false');
 expect(fold.getAttribute('aria-label')).toBe('Open Today');
 expect([...lead.querySelectorAll('.thread-group--inner')].map(inner => [inner.getAttribute('data-group'), [...inner.querySelectorAll('.thread-row .od-truncate')].map(row => row.textContent)])).toEqual([['today', []], ['yesterday', ['Lead yesterday']]]);
 expect([...screen.container.querySelectorAll('[data-group="agent:ads"] .thread-row .od-truncate')].map(row => row.textContent)).toEqual(['Ads today']);
 await expect.poll(() => (saved.at(-1) as { conversations?: { folded?: string[] } })?.conversations?.folded).toEqual(['agent:lead>today']);
});
