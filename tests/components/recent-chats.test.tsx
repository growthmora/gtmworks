import { expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import RecentChats, { ChatCounts, type Chat } from '@/app/recent-chats';
import { startedHere } from '@/app/conversation-places';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { markConversations } from '@/app/conversation-archive-actions';
import { FailureNotice } from '@/lib/failure-notice';
import { useAtWork } from '@/app/conversation/left-at';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/pq/home', useSearchParams: () => new URLSearchParams(), unstable_isUnrecognizedActionError: () => false }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));

const drawn = (company: string, chats: { id: string, title: string, at: string }[] | null, person = 'p-1') => <>
 <RecentChats person={person} slug="pq" company={company} chats={chats}/>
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

// #4072: a Viewer cannot write, so their empty list says why it stays empty.
test('an empty list says there is no chat yet, and to a Viewer that their account is view-only', async () => {
 const writer = await render(<RecentChats person="p-1" slug="pq" company="co-w" chats={[]}/>);
 await expect.element(writer.getByText('No chats yet')).toBeVisible();
 await writer.unmount();
 const viewer = await render(<RecentChats person="p-1" slug="pq" company="co-v" chats={[]} writer={false}/>);
 await expect.element(viewer.getByText('No chats here. Your account is view-only.')).toBeVisible();
 await viewer.unmount();
});

// #4138: a chat that answers while its menu is open moves up, or from Yesterday to Today. The row took the menu with it.
// #4434: its rows keep their places while the pointer or the keyboard is on the list too, and settle when it leaves; what a
// row says of itself is drawn at once.
const byDay = (chats: Chat[]) => <SidebarViewProvider company="co-m" person="p-1" initial={{ known: true, view: { conversations: { group: 'day' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
 <button type="button">Elsewhere</button><RecentChats person="p-1" slug="pq" company="co-m" chats={chats}/>
</SidebarViewProvider>;
const chatsAt = (at: Date, extra: Partial<Chat> = {}): Chat[] => [{ id: 'c-1', title: 'Plan the launch week', at: at.toISOString(), ...extra }, { id: 'c-2', title: 'Ad copy', at: yesterday().toISOString() }];
const yesterday = () => { const day = new Date(); day.setDate(day.getDate() - 1); return day; };
const heads = () => [...document.querySelectorAll('.thread-head .sb-label')].map(head => head.textContent);

test('the list holds still while a chat\'s menu is open and while the keyboard is on it, and settles once it leaves', async () => {
 for (const close of [() => userEvent.keyboard('{Escape}'), (heading: Element) => userEvent.click(heading)]) {
  const screen = await render(byDay(chatsAt(yesterday())));
  await expect.poll(heads).toEqual(['Yesterday']);
  const link = screen.getByRole('link', { name: /^Plan the launch week/ });
  (link.element() as HTMLElement).focus();
  await userEvent.keyboard('{Shift>}{F10}{/Shift}{End}');
  await expect.element(screen.getByRole('menuitem', { name: 'Done' })).toHaveFocus();
  await screen.rerender(byDay(chatsAt(new Date())));
  await expect.element(screen.getByRole('menuitem', { name: 'Done' })).toHaveFocus();
  expect(heads()).toEqual(['Yesterday']);
  await close(screen.getByRole('heading', { name: 'Conversations' }).element());
  await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
  // The menu gave the focus back to its row, so the keyboard is still on the list.
  await expect.element(link).toHaveFocus();
  expect(heads()).toEqual(['Yesterday']);
  (screen.getByRole('button', { name: 'Elsewhere' }).element() as HTMLElement).focus();
  await expect.poll(heads).toEqual(['Today', 'Yesterday']);
  await screen.unmount();
 }
});

test('the rows keep their places while the pointer is on the list, each still says how it stands, and they settle when it leaves', async () => {
 const screen = await render(byDay(chatsAt(yesterday())));
 await expect.poll(heads).toEqual(['Yesterday']);
 await userEvent.hover(screen.getByRole('link', { name: /^Ad copy/ }));
 await screen.rerender(byDay(chatsAt(new Date(), { asks: true })));
 await expect.element(screen.getByRole('link', { name: /^Plan the launch week.*Waiting on you/ })).toBeVisible();
 expect(heads()).toEqual(['Yesterday']);
 await userEvent.hover(screen.getByRole('button', { name: 'Elsewhere' }));
 await expect.poll(heads).toEqual(['Today', 'Yesterday']);
 // A row that leaves the list while the pointer is on it leaves its place.
 await userEvent.hover(screen.getByRole('link', { name: /^Ad copy/ }));
 await screen.rerender(byDay(chatsAt(new Date()).slice(0, 1)));
 await expect.poll(heads).toEqual(['Today']);
 await screen.unmount();
});

// #5302: a chat is started and left again before the sidebar's next read lists it, the pointer on the row pressed.
test('a chat just started and left before the list was told of it takes its place at once, the pointer still on the list', async () => {
 const page = (current: string, chats: Chat[]) => <SidebarViewProvider company="co-s" person="p-1" initial={{ known: true, view: { conversations: { group: 'day' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <button type="button">Elsewhere</button><RecentChats person="p-1" slug="pq" company="co-s" current={current} chats={chats}/>
 </SidebarViewProvider>;
 const [started, old] = chatsAt(new Date());
 const long: Chat = { id: 'c-4', title: 'Answered after a year', at: new Date().toISOString() };
 const other: Chat = { id: 'c-3', title: 'Sent by another device', at: new Date().toISOString() };
 startedHere('c-1');
 const screen = await render(page('c-1', [old]));
 await userEvent.hover(screen.getByRole('link', { name: /^Ad copy/ }));
 await screen.rerender(page('c-4', [old]));
 await screen.rerender(page('c-2', [old]));
 await screen.rerender(page('c-2', [started, other, long, old]));
 await expect.element(screen.getByRole('link', { name: /^Plan the launch week/ })).toBeVisible();
 // One started elsewhere, and an old one opened here that the list did not hold, wait until the reader leaves the list.
 expect(screen.getByRole('link', { name: /^Answered after a year/ }).query()).toBeNull();
 expect(screen.getByRole('link', { name: /^Sent by another device/ }).query()).toBeNull();
 await userEvent.hover(screen.getByRole('button', { name: 'Elsewhere' }));
 await expect.element(screen.getByRole('link', { name: /^Sent by another device/ })).toBeVisible();
 await screen.unmount();
});

// #5250: a page left open across an update. Every server action is refused as the running build refuses one it does not
// know, and the read mark the page makes by itself still goes through, by its route, with no notice.
test('newer activity in the open chat is marked read on a page of an older build, and no notice is drawn', async () => {
 const marks: { company: string, person: string, chats: string[], shown: Record<string, string> }[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  if (new Headers(init?.headers).has('next-action')) return new Response('Server action not found.', { status: 409, headers: { 'x-nextjs-action-not-found': '1' } });
  if (String(input) !== '/api/conversation-read') return Response.json({});
  const body = JSON.parse(String(init?.body)); marks.push(body);
  return Response.json({ done: body.chats });
 }));
 vi.mocked(markConversations).mockImplementation(async () => { await window.fetch('/c/pq/conversations/c-1', { method: 'POST', headers: { 'next-action': 'gone' } }); throw new Error('not found'); });
 try {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 26, 9, minute)).toISOString();
  const page = (minute: number, unread: boolean) => { const chats = [{ id: 'c-1', title: 'Plan', at: at(minute), unread }]; return <><FailureNotice/><ChatCounts person="p-1" company="co-old" current="c-1" chats={chats}/><RecentChats person="p-1" slug="pq" company="co-old" current="c-1" chats={chats}/></>; };
  const screen = await render(page(1, false));
  await expect.poll(() => marks).toEqual([{ company: 'co-old', person: 'p-1', chats: ['c-1'], shown: { 'c-1': at(1) } }]);
  await screen.rerender(page(2, true));
  await expect.poll(() => marks.length).toBe(2);
  await screen.rerender(page(3, true));
  await expect.poll(() => marks.map(one => one.shown['c-1'])).toEqual([at(1), at(2), at(3)]);
  expect(markConversations).not.toHaveBeenCalled();
  expect(screen.container.querySelector('.failure-notice')).toBeNull();
  await screen.unmount();
 } finally { vi.unstubAllGlobals(); vi.mocked(markConversations).mockReset(); }
});

// #5387: the read a leaving makes is timed as the server gets it, so it would take what the Turn came to just after.
test('a chat left while its Turn is at work is not read by leaving it, and one whose Turn has ended is', async () => {
 const marks: string[][] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  if (String(input) !== '/api/conversation-read') return Response.json({});
  const { chats } = JSON.parse(String(init?.body)); marks.push(chats);
  return Response.json({ done: chats });
 }));
 const Open = ({ chat, working }: { chat: string, working: boolean }) => { useAtWork(chat, working); return null; };
 const at = new Date().toISOString(); const chats = [{ id: 'c-1', title: 'Plan', at }, { id: 'c-2', title: 'Prices', at }];
 const page = (chat: string, working: boolean) => <><Open key={chat} chat={chat} working={working}/><ChatCounts person="p-1" company="co-left" current={chat} chats={chats}/><RecentChats person="p-1" slug="pq" company="co-left" current={chat} chats={chats}/></>;
 try {
  const screen = await render(page('c-1', false));
  await screen.rerender(page('c-1', true));
  await screen.rerender(page('c-2', false));
  await expect.poll(() => marks).toEqual([['c-1'], ['c-2']]);
  // Opened again while it is still at work, and left once it has ended.
  await screen.rerender(page('c-1', true));
  await screen.rerender(page('c-1', false));
  await screen.rerender(page('c-2', false));
  await expect.poll(() => marks.slice(2)).toEqual([['c-2', 'c-1'], ['c-1', 'c-2']]);
  await screen.unmount();
 } finally { vi.unstubAllGlobals(); }
});
