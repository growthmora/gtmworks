import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { AgentAboutsProvider } from '@/app/agent-abouts';
import { AppsSheetProvider } from '@/app/apps-sheet';
import { ProjectsProvider } from '@/app/projects';
import { RailMore } from '@/app/shell-rail';
import { SidebarLive } from '@/app/sidebar-live';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { readsApart } from './reads-apart';

// What every page of a Company pays before it shows anything of its own: the Shell's reads. Each asks every Agent's
// profile on the one Engine process, so each is asked once, and only when something on the page shows it. A page used to ask
// the projects twice, the apps twice for a count in a closed menu, and the Abouts again on every press.
const at = vi.hoisted(() => ({ path: '/c/rs/agents' }));
vi.mock('next/navigation', () => ({ usePathname: () => at.path, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {} }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/>, pageBeingOpened: () => null }));
const lead = '30000000-0000-0000-0000-000000000001', states = {}, ids = [lead];
const chats = [{ id: 'cv-1', at: '', title: 'Launch' }, { id: 'cv-2', at: '', title: 'Budget' }];
let polledChats: unknown[] = chats;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); at.path = '/c/rs/agents'; polledChats = chats; });

function server() {
 const asked: string[] = [];
 vi.stubGlobal('fetch', readsApart(async (url: string) => {
  const read = new URL(url, 'http://gtm.test'); const part = read.searchParams.get('part') ?? (read.searchParams.get('kept') ? 'kept' : '');
  asked.push(`${read.pathname.replace('/api/', '')}${part && ` ${part}`}`);
  if (read.pathname === '/api/sidebar') return Response.json({ agents: {}, chats: polledChats });
  if (read.pathname === '/api/projects') return Response.json({ agents: [] });
  if (part === 'abouts') return Response.json({ data: { state: 'found', abouts: {} } });
  if (read.pathname === '/api/company-apps') return Response.json({ apps: [], person: 'p-1', ...part === 'kept' ? { kept: true } : {} });
  return new Response('{}', { status: 404 });
 }));
 return asked;
}
const shell = (page: ReactNode) => <AgentAboutsProvider company="co-1" person="p-1"><SidebarLive company="co-1" person="p-1" agents={ids} states={states}>
 <AppsSheetProvider company="co-1" slug="rs" person="p-1" owner><ProjectsProvider company="co-1" slug="rs" person="p-1" chats={chats}>
  <SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: null, revision: 0 }} agents={[]} drawn={['agents', 'conversations']} admin><RailMore slug="rs" role="owner"/>{page}</SidebarViewProvider>
 </ProjectsProvider></AppsSheetProvider></SidebarLive></AgentAboutsProvider>;
const poll = async (asked: string[]) => { const before = asked.length; await vi.advanceTimersByTimeAsync(5000); await vi.waitFor(() => expect(asked.slice(before)).toContain('sidebar')); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); };

test('a page opened asks each of the Shell\'s lists once, the apps not at all, and a press to another page asks none again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const asked = server();
 const screen = await render(shell(<main>Agents</main>));
 await vi.waitFor(() => expect([...asked].sort()).toEqual(['projects', 'settings-parts abouts']));
 // The sidebar's first poll tells the Conversations the page was drawn with: nothing is asked for them again.
 await poll(asked);
 at.path = '/c/rs/numbers'; await screen.rerender(shell(<main>Numbers</main>));
 await poll(asked);
 expect(asked.filter(read => read !== 'sidebar').sort()).toEqual(['projects', 'settings-parts abouts']);
 // A Conversation started since is another list: the projects are read for it.
 polledChats = [{ id: 'cv-3', at: '', title: 'New' }, ...chats];
 await poll(asked);
 await vi.waitFor(() => expect(asked.filter(read => read === 'projects')).toHaveLength(2));
});

test('the apps are asked once the person points at the menu that counts them', async () => {
 const asked = server();
 const screen = await render(shell(<main>Agents</main>));
 expect(asked.filter(read => read.startsWith('company-apps'))).toEqual([]);
 const more = screen.getByRole('button', { name: 'More sections' });
 await more.hover();
 await vi.waitFor(() => expect(asked.filter(read => read.startsWith('company-apps')).sort()).toEqual(['company-apps', 'company-apps kept']));
 await more.click();
 await expect.element(screen.getByRole('menuitem', { name: /Connect apps/ })).toHaveTextContent('Connect apps0 connected');
 expect(asked.filter(read => read.startsWith('company-apps'))).toHaveLength(2);
});
