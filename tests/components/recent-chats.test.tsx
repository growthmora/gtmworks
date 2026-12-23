import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import RecentChats from '@/app/recent-chats';
import { agentRenamed, agentsRead } from '@/app/agent-renames';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

const drawn = (company: string, chats: { id: string, title: string, at: string }[] | null, person = 'p-1') => <>
 <RecentChats person={person} slug="rs" company={company} chats={chats} lead="Lead"/>
</>;

// #776: a page whose read of the Conversations failed keeps the ones the sidebar showed; a Company never shown, or another reader, gets no list and a line that says so.
test('a failed read of the chats keeps the ones shown last for that Company', async () => {
 const first = await render(drawn('co-1', [{ id: 'c-1', title: 'Plan the launch week', at: new Date().toISOString() }]));
 await expect.element(first.getByText('Plan the launch week')).toBeVisible();
 // Each unmount is async and wraps act: awaiting it keeps the next render's act from overlapping it (#3974).
 await first.unmount();
 const next = await render(drawn('co-1', null));
 await expect.element(next.getByText('Plan the launch week')).toBeVisible();
 await next.unmount();
 // Another account signed in from another tab: this reader's list is never theirs.
 const someoneElse = await render(drawn('co-1', null, 'p-2'));
 await expect.element(someoneElse.getByText('Your chats couldn’t be read just now.')).toBeVisible();
 expect(someoneElse.container.textContent).not.toContain('Plan the launch week');
 await someoneElse.unmount();
 const other = await render(drawn('co-2', null));
 await expect.element(other.getByText('Your chats couldn’t be read just now.')).toBeVisible();
 await other.unmount();
});

// #3974: a second RecentChats test in this file renders too.
test('a second test in the same file renders the chats', async () => {
 const r = await render(drawn('co-9', [{ id: 'c-1', title: 'x', at: new Date().toISOString() }]));
 await expect.element(r.getByText('x')).toBeVisible();
 await r.unmount();
});

// #3173: a name saved for the main Agent at Settings' own address shows in the empty list at once.
test('a name saved for the main Agent shows in the empty list at once', async () => {
 const screen = await render(<RecentChats person="p-1" slug="rs" company="co-10" chats={[]} lead="Lead" leadId="lead-1"/>);
 await expect.element(screen.getByText(/As soon as you write to Lead/)).toBeVisible();
 agentRenamed('lead-1', 'Chief');
 await expect.element(screen.getByText(/As soon as you write to Chief/)).toBeVisible();
 agentsRead(['lead-1']);
 await screen.unmount();
});

// #4072: a Viewer cannot write, so their empty list does not tell them to.
test('an empty list tells a writer where a chat will show, and a Viewer only that there is none', async () => {
 const writer = await render(<RecentChats person="p-1" slug="rs" company="co-w" chats={[]} lead="Lead"/>);
 await expect.element(writer.getByText('No chats yet. As soon as you write to Lead, you’ll find it here.')).toBeVisible();
 await writer.unmount();
 const viewer = await render(<RecentChats person="p-1" slug="rs" company="co-v" chats={[]} lead="Lead" writer={false}/>);
 await expect.element(viewer.getByText('No chats here. Your account is view-only.')).toBeVisible();
 expect(viewer.container.textContent).not.toContain('As soon as you write');
 await viewer.unmount();
});

// #4138: a chat that answers while its menu is open moves up, or from Yesterday to Today. The row took the menu with it.
test('the list holds still while a chat\'s menu is open, and is drawn as it is now once the menu closes', async () => {
 const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
 const chats = (at: Date) => [{ id: 'c-1', title: 'Plan the launch week', at: at.toISOString() }, { id: 'c-2', title: 'Ad copy', at: yesterday.toISOString() }];
 const screen = await render(drawn('co-m', chats(yesterday)));
 await expect.element(screen.getByRole('heading', { name: 'Yesterday' })).toBeVisible();
 (screen.getByRole('link', { name: /^Plan the launch week/ }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Shift>}{F10}{/Shift}{End}');
 await expect.element(screen.getByRole('menuitem', { name: 'Done' })).toHaveFocus();
 await screen.rerender(drawn('co-m', chats(new Date())));
 await expect.element(screen.getByRole('menuitem', { name: 'Done' })).toHaveFocus();
 await expect.element(screen.getByRole('heading', { name: 'Today' })).not.toBeInTheDocument();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(screen.getByRole('heading', { name: 'Today' })).toBeVisible();
 await screen.unmount();
});

// #4162: the row drawn again under Today is a new one, and the focus its menu gave back was on the old one.
test('a row that moved while its menu was open has the focus once the menu closes, by Escape or by a press outside', async () => {
 const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
 const chats = (at: Date) => [{ id: 'c-1', title: 'Plan the launch week', at: at.toISOString() }, { id: 'c-2', title: 'Ad copy', at: yesterday.toISOString() }];
 for (const close of [() => userEvent.keyboard('{Escape}'), (heading: Element) => userEvent.click(heading)]) {
  const screen = await render(drawn('co-n', chats(yesterday)));
  const link = screen.getByRole('link', { name: /^Plan the launch week/ });
  await expect.element(link).toBeVisible();
  (link.element() as HTMLElement).focus();
  await userEvent.keyboard('{Shift>}{F10}{/Shift}');
  await expect.element(screen.getByRole('menu')).toBeVisible();
  await screen.rerender(drawn('co-n', chats(new Date())));
  await close(screen.getByRole('heading', { name: 'Conversations' }).element());
  await expect.element(screen.getByRole('heading', { name: 'Today' })).toBeVisible();
  await expect.element(link).toHaveFocus();
  await screen.unmount();
 }
});
