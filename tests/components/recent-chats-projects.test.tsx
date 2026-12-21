import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import RecentChats from '@/app/recent-chats';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));
// The projects read as a test sets it (#3972): whether it landed, the projects it shows, and whether a read failed first.
const projectsRead = vi.hoisted(() => ({ landed: true, shown: [] as { key: string, agent: string, name: string, conversations: string[] }[], missed: false }));
vi.mock('@/app/projects', async (actual) => ({ ...await actual<typeof import('@/app/projects')>(),
 useProjects: () => ({ company: 'co-p', slug: 'rs', read: projectsRead.landed ? { agents: [] } : null, refresh: async () => {}, act: async () => ({ ok: false, error: '' }), projectOf: () => null, find: () => null, openIdea: () => {} }),
 useShownProjects: () => projectsRead.landed ? projectsRead.shown : [],
 useProjectsMissed: () => projectsRead.missed }));

const drawn = (company: string, chats: { id: string, title: string, at: string }[] | null, person = 'p-1') => <>
 <RecentChats person={person} slug="rs" company={company} chats={chats} lead="Lead"/>
</>;

// #3972: while the projects are read again, a Conversation the last read placed under a project stays out of the list,
// for the reader that read held it only; once a read fails it is listed again.
test('a project\'s Conversation stays out of the list while the projects are read again, for that reader only', async () => {
 const now = new Date().toISOString();
 const chats = [{ id: 'c-1', title: 'Keep the place', at: now }, { id: 'c-2', title: 'Plan the launch', at: now }];
 Object.assign(projectsRead, { landed: true, shown: [{ key: 'a-1 p_launch', agent: 'a-1', name: 'launch', conversations: ['c-2'] }], missed: false });
 const read = await render(drawn('co-p', chats));
 await expect.element(read.getByText('Keep the place')).toBeVisible();
 expect(read.container.textContent).not.toContain('Plan the launch');
 read.unmount();
 Object.assign(projectsRead, { landed: false, shown: [] });
 const again = await render(drawn('co-p', chats));
 await expect.element(again.getByText('Keep the place')).toBeVisible();
 expect(again.container.textContent, 'held out while read again').not.toContain('Plan the launch');
 again.unmount();
 const someoneElse = await render(drawn('co-p', chats, 'p-2'));
 await expect.element(someoneElse.getByText('Plan the launch'), { timeout: 5000 }).toBeVisible();
 someoneElse.unmount();
 projectsRead.missed = true;
 const failed = await render(drawn('co-p', chats));
 await expect.element(failed.getByText('Plan the launch')).toBeVisible();
 failed.unmount();
 Object.assign(projectsRead, { landed: true, shown: [], missed: false });
});
