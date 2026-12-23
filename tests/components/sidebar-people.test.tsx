import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import RecentChats from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

// #3904: an Administrator's stored People/Person choice lists everyone's Conversations and offers both choices; a
// non-Administrator is offered neither and their list stays their own.
test('only an Administrator sees People and Group by Person, and a stored person choice does not change a non-Administrator\'s list', async () => {
 const now = new Date().toISOString();
 const people = [{ id: 'p-1', name: 'Omar', photo: null }, { id: 'p-2', name: 'Mona', photo: '/api/profile/photo/p-2?v=one' }];
 const chats = [
  { id: 'own', title: 'My own chat', at: now, owner: 'p-1' },
  { id: 'mona', title: 'Mona chat', at: now, owner: 'p-2', ownerName: 'Mona', ownerPhoto: '/api/profile/photo/p-2?v=one' },
 ];
 const stored = (admin: boolean) => ({ known: true, view: { conversations: { group: 'person', everyone: true, ...(admin ? {} : { people: ['p-2'] }) } }, revision: 1 });
 const as = (admin: boolean) => <SidebarViewProvider company="co-1" person="p-1" initial={stored(admin)} agents={[]} drawn={['conversations']} admin={admin}>
  <RecentChats person="p-1" slug="rs" company="co-1" chats={chats} lead="Lead" admin={admin} people={people}/>
 </SidebarViewProvider>;
 const member = await render(as(false));
 await expect.element(member.getByText('My own chat')).toBeVisible();
 expect(member.container.textContent).not.toContain('Mona chat');
 await member.getByRole('button', { name: 'View options for Conversations' }).click();
 const memberMenu = member.getByRole('menu', { name: 'View options for Conversations' });
 expect(memberMenu.getByRole('menuitemradio', { name: 'By person' }).query()).toBeNull();
 expect(memberMenu.getByRole('menuitemcheckbox', { name: 'Everyone' }).query()).toBeNull();
 expect(memberMenu.getByRole('menuitemcheckbox', { name: 'Me' }).query()).toBeNull();
 await member.unmount();
 const admin = await render(as(true));
 await expect.element(admin.getByText('Mona chat')).toBeVisible();
 expect(admin.container.querySelector('.thread-group--person .sb-label')?.textContent).toContain('Omar');
 // Her head has said whose they are, so her rows do not say it again; in a group of everyone's they do (#4434).
 expect(admin.container.querySelector('[data-group="person:p-2"] .thread-head img')?.getAttribute('src')).toBe('/api/profile/photo/p-2?v=one');
 expect(admin.container.querySelector('[data-group="person:p-2"] .thread-owner')).toBeNull();
 await admin.getByRole('button', { name: 'View options for Conversations' }).click();
 const adminMenu = admin.getByRole('menu', { name: 'View options for Conversations' });
 await expect.element(adminMenu.getByRole('menuitemradio', { name: 'By person' })).toBeVisible();
 await expect.element(adminMenu.getByRole('menuitemcheckbox', { name: 'Everyone' })).toBeVisible();
 await expect.element(adminMenu.getByRole('menuitemcheckbox', { name: 'Me' })).toBeVisible();
 await adminMenu.getByRole('menuitemradio', { name: 'By status' }).click();
 await expect.poll(() => admin.container.querySelector('[data-group="recent"] .thread-owner img')?.getAttribute('src')).toBe('/api/profile/photo/p-2?v=one');
});
