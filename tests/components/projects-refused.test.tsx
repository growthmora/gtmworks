import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import RecentChats from '@/app/recent-chats';
import { ProjectsProvider } from '@/app/projects';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

// #3980: the projects read names the page's reader, and a read refused for another session leaves the projects shown
// kept under this reader's key as it was.
test('a projects read refused for another session leaves the kept projects as they were', async () => {
 const key = 'gw-projects-shown:p-1:co-p';
 const kept = JSON.stringify([{ agent: 'a-1', conversations: ['c-2'] }]);
 localStorage.setItem(key, kept);
 const asked = vi.fn();
 let land: (response: Response) => void = () => {};
 const answer = new Promise<Response>(resolve => { land = resolve; });
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/projects')) { asked(url); return answer; }
  return new Response('{}', { status: 404 });
 });
 const now = new Date().toISOString();
 const screen = await render(<ProjectsProvider company="co-p" slug="rs" person="p-1">
  <RecentChats person="p-1" slug="rs" company="co-p" chats={[{ id: 'c-1', title: 'Keep the place', at: now }, { id: 'c-2', title: 'Plan the launch', at: now }]} lead="Lead"/>
 </ProjectsProvider>);
 await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
 expect(asked.mock.calls[0][0]).toBe('/api/projects?company=co-p&person=p-1');
 land(new Response(JSON.stringify({ error: 'readerChanged' }), { status: 409 }));
 await new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)));
 expect(localStorage.getItem(key)).toBe(kept);
 await screen.unmount();
 vi.unstubAllGlobals();
});
