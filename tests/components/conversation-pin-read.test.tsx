import { beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import RecentChats, { ChatCounts } from '@/app/recent-chats';
import { PlacePanel } from '@/app/inbox';
import { ShellPlace } from '@/app/shell-place';
import { markConversations } from '@/app/conversation-archive-actions';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { ToastHost } from '@/app/toast';
import { TabTitle, useStandingCount } from '@/app/unread-count';

vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const at_ = vi.hoisted(() => ({ path: '/c/pq-learning/home', segments: [] as string[] }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => at_.path, useSelectedLayoutSegments: () => at_.segments }));
vi.mock('@/app/conversation-archive-actions', () => ({
 archiveConversations: vi.fn(),
 markConversations: vi.fn(async (_company: string, _mark: string, chats: string[]) => ({ state: 'done', done: chats })),
}));

const company = '10000000-0000-0000-0000-000000000001';
const now = Date.now();
const at = (minutes: number) => new Date(now - minutes * 60000).toISOString();
const chats = [
 { id: 'cv-new', title: 'Ad copy for the March sale', at: at(1), unread: true },
 { id: 'cv-mid', title: 'Launch-week emails', at: at(5), unread: true },
 { id: 'cv-old', title: 'Stockist outreach list', at: at(60 * 24 * 5), pinned: true },
];
// By day, where the head counts what is unread; by status the groups carry their own counts (#4434).
const list = (listed: typeof chats | { id: string, title: string, at: string, unread: boolean }[], current?: string) => <SidebarViewProvider company={company} person="p-1" initial={{ known: true, view: { conversations: { group: 'day' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
 <ChatCounts person="p-1" company={company} chats={listed} current={current}/><RecentChats person="p-1" slug="pq-learning" company={company} chats={listed} current={current}/><TabTitle/><ToastHost/>
</SidebarViewProvider>;
const draw = (current?: string) => render(list(chats, current));
const mark = vi.mocked(markConversations);
beforeEach(() => { at_.path = '/c/pq-learning/home'; at_.segments = []; mark.mockClear(); mark.mockImplementation(async (_company, _kind, chats) => ({ state: 'done', done: chats })); document.title = 'gtmworks'; });

test('a pinned Conversation sits in Pinned above the days; an unread one has the dot, and the head and the title count them', async () => {
 const screen = await draw();
 const groups = [...document.querySelectorAll('.thread-group')].map(group => [group.querySelector('.sb-label')?.textContent, [...group.querySelectorAll('a .od-truncate')].map(title => title.textContent)]);
 expect(groups[0]).toEqual(['Pinned', ['Stockist outreach list']]);
 await expect.element(screen.getByText('2 unread', { exact: true })).toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Mark all 2 as read' })).toBeVisible();
 expect(screen.getByRole('link', { name: /Ad copy/ }).element().className).toContain('is-unread');
 await vi.waitFor(() => expect(document.title).toBe('(2) gtmworks'));
});

test('the open Conversation is never unread, its own menu cannot mark it unread, and opening it reads it', async () => {
 // The page marks it by its own route, not by the action a press uses (#5250).
 const sent = vi.spyOn(window, 'fetch').mockImplementation(async () => Response.json({ done: ['cv-new'] }));
 const screen = await draw('cv-new');
 await expect.element(screen.getByText('1 unread', { exact: true })).toBeInTheDocument();
 expect(screen.getByRole('link', { name: /Ad copy/ }).element().className).not.toContain('is-unread');
 await vi.waitFor(() => expect(sent.mock.calls.filter(([to]) => to === '/api/conversation-read').map(([, init]) => JSON.parse(String(init?.body)))[0]).toEqual({ company, person: 'p-1', chats: ['cv-new'], shown: { 'cv-new': at(1) } }));
 await screen.getByRole('button', { name: 'More: Ad copy for the March sale' }).click();
 const here = screen.getByRole('menuitem', { name: /Mark as unread/ });
 await expect.element(here).toHaveAttribute('aria-disabled', 'true');
 expect(here.element().textContent).toContain('You are in this conversation');
 sent.mockRestore();
});

test('Pin, Mark as unread and Mark all as read change the list at once, each with Undo', async () => {
 const screen = await draw();
 await screen.getByRole('button', { name: 'More: Launch-week emails' }).click();
 await screen.getByRole('menuitem', { name: /^Pin/ }).click();
 expect(mark).toHaveBeenLastCalledWith(company, 'pin', ['cv-mid'], true, {});
 await vi.waitFor(() => expect([...document.querySelectorAll('[data-group="pinned"] a')].map(link => link.getAttribute('href'))).toEqual(['/c/pq-learning/conversations/cv-mid', '/c/pq-learning/conversations/cv-old']));
 await expect.element(screen.getByText('Pinned', { exact: true }).last()).toBeInTheDocument();
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(mark).toHaveBeenLastCalledWith(company, 'pin', ['cv-mid'], false, {});

 await screen.getByRole('button', { name: 'More: Stockist outreach list' }).click();
 await screen.getByRole('menuitem', { name: /Mark as unread/ }).click();
 expect(mark).toHaveBeenLastCalledWith(company, 'read', ['cv-old'], false, {});
 await expect.element(screen.getByText('3 unread', { exact: true })).toBeInTheDocument();

 await screen.getByRole('button', { name: 'Mark all 3 as read' }).click();
 // A read takes the activity time each was shown with (#3028).
 expect(mark).toHaveBeenLastCalledWith(company, 'read', ['cv-new', 'cv-mid', 'cv-old'], true, { 'cv-new': at(1), 'cv-mid': at(5), 'cv-old': at(60 * 24 * 5) });
 await expect.element(screen.getByText('3 marked as read')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: /Mark all/ })).not.toBeInTheDocument();
 await vi.waitFor(() => expect(document.title).toBe('gtmworks'));
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(mark).toHaveBeenLastCalledWith(company, 'read', ['cv-new', 'cv-mid', 'cv-old'], false, {});
 await expect.element(screen.getByText('3 unread', { exact: true })).toBeInTheDocument();
});

// #4434: while the keyboard is on the list its rows keep their places, but what the person did themselves shows at once, and
// the focus goes with the row.
test('a row pinned by the keyboard goes to Pinned at once with the focus on it', async () => {
 const screen = await draw();
 (screen.getByRole('link', { name: /^Ad copy/ }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Shift>}{F10}{/Shift}');
 await expect.element(screen.getByRole('menuitem', { name: /^Pin/ })).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 await vi.waitFor(() => expect([...document.querySelectorAll('[data-group="pinned"] a')].map(link => link.getAttribute('href'))).toEqual(['/c/pq-learning/conversations/cv-new', '/c/pq-learning/conversations/cv-old']));
 await expect.element(screen.getByRole('link', { name: /^Ad copy/ })).toHaveFocus();
});

test('Mark all as read reads every unread Conversation the list shows, 500 at a time, and Undo puts back all of them', async () => {
 const many = Array.from({ length: 501 }, (_, n) => ({ id: `cv-${n}`, title: `Conversation ${n}`, at: at(n + 1), unread: true }));
 const screen = await render(list(many));
 await screen.getByRole('button', { name: 'Mark all 501 as read' }).click();
 await expect.element(screen.getByText('501 marked as read')).toBeVisible();
 expect(mark.mock.calls.filter(call => call[1] === 'read' && call[3] === true).map(call => call[2].length)).toEqual([500, 1]);
 await expect.element(screen.getByRole('button', { name: /Mark all/ })).not.toBeInTheDocument();
});

test('when one part of Mark all as read fails, the line says how many changed, and Undo puts back those', async () => {
 const many = Array.from({ length: 501 }, (_, n) => ({ id: `cv-${n}`, title: `Conversation ${n}`, at: at(n + 1), unread: true }));
 mark.mockImplementation(async (_company, _kind, chats) => (chats.length === 1 ? { state: 'refused' } : { state: 'done', done: chats }));
 const screen = await render(list(many));
 await screen.getByRole('button', { name: 'Mark all 501 as read' }).click();
 await expect.element(screen.getByText("500 changed; the rest didn't. Try again.")).toBeVisible();
 await expect.element(screen.getByText('1 unread', { exact: true })).toBeInTheDocument();
 mark.mockClear();
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(mark.mock.calls.map(call => [call[1], call[2].length, call[3]])).toEqual([['read', 500, false]]);
});

test('a part the action changed only some of says how many changed, not that all did', async () => {
 mark.mockImplementation(async (_company, _kind, chats) => ({ state: 'done', done: chats.slice(1) }));
 const screen = await draw();
 await screen.getByRole('button', { name: 'Mark all 2 as read' }).click();
 await expect.element(screen.getByText("1 changed; the rest didn't. Try again.")).toBeVisible();
 await expect.element(screen.getByText('1 unread', { exact: true })).toBeInTheDocument();
 mark.mockClear();
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(mark.mock.calls.map(call => [call[1], call[2], call[3]])).toEqual([['read', ['cv-mid'], false]]);
});

// #5463: Inbox's own panel stands in the list's place, and the counts stay: what the person just marked too. Another
// Company's page counts its own.
test('the counts stay on Inbox, where the list is not drawn, and another Company starts from its own', async () => {
 const Menu = () => { const { waiting, finished } = useStandingCount(); return <output>{waiting} waiting, {finished} finished</output>; };
 const page = (of: string, listed: typeof chats) => <SidebarViewProvider company={of} person="p-1" initial={{ known: true, view: { conversations: { group: 'day' } }, revision: 1 }} agents={[]} drawn={['conversations']}>
  <ChatCounts person="p-1" company={of} chats={listed}/><PlacePanel inbox={<p>Inbox panel</p>}><RecentChats person="p-1" slug="pq-learning" company={of} chats={listed}/></PlacePanel><TabTitle/><Menu/><ToastHost/>
 </SidebarViewProvider>;
 const screen = await render(page(company, chats));
 await vi.waitFor(() => expect(document.title).toBe('(2) gtmworks'));
 await screen.getByRole('button', { name: 'More: Launch-week emails' }).click();
 await screen.getByRole('menuitem', { name: /Mark as read/ }).click();
 await vi.waitFor(() => expect(document.title).toBe('(1) gtmworks'));
 at_.path = '/c/pq-learning/approvals';
 await screen.rerender(page(company, chats));
 await expect.element(screen.getByText('Inbox panel')).toBeVisible();
 expect(document.querySelector('.thread-item')).toBeNull();
 expect(document.title).toBe('(1) gtmworks');
 await expect.element(screen.getByRole('status').filter({ hasText: 'waiting' })).toHaveTextContent('0 waiting, 1 finished');
 // Opened on Inbox, with no list drawn at all, another Company counts its own.
 await screen.rerender(page('20000000-0000-0000-0000-000000000002', [{ id: 'cv-other', title: 'Price list', at: at(2), unread: true }, ...chats]));
 await vi.waitFor(() => expect(document.title).toBe('(3) gtmworks'));
 await screen.rerender(<TabTitle/>);
 await vi.waitFor(() => expect(document.title).toBe('gtmworks'));
 // The open one is never counted, also before a list has said anything of it.
 at_.segments = ['conversations', 'cv-new'];
 await screen.rerender(<ShellPlace lead={undefined} chatAgents={{}}><ChatCounts person="p-1" company="co-open" chats={chats}/><TabTitle/></ShellPlace>);
 await vi.waitFor(() => expect(document.title).toBe('(1) gtmworks'));
});

// #5470: Inbox takes the list away in the draw that leaves the chat, and the chat is read as it is left all the same.
test('a chat left for Inbox is read as it is left, and one left for another page is drawn read in the list at once', async () => {
 const reads: string[][] = [];
 const sent = vi.spyOn(window, 'fetch').mockImplementation(async (to, init) => {
  if (to !== '/api/conversation-read') return Response.json({});
  const { chats } = JSON.parse(String(init?.body)); reads.push(chats);
  return Response.json({ done: chats });
 });
 const page = () => <SidebarViewProvider company={company} person="p-1" initial={{ known: true, view: { conversations: { group: 'day' } }, revision: 1 }} agents={[]} drawn={['conversations']}><ShellPlace lead={undefined} chatAgents={{}}>
  <ChatCounts person="p-1" company={company} chats={chats}/><PlacePanel inbox={<p>Inbox panel</p>}><RecentChats person="p-1" slug="pq-learning" company={company} chats={chats}/></PlacePanel><TabTitle/>
 </ShellPlace></SidebarViewProvider>;
 const go = (path: string, segments: string[]) => { at_.path = `/c/pq-learning/${path}`; at_.segments = segments; };
 try {
  go('conversations/cv-old', ['conversations', 'cv-old']);
  const screen = await render(page());
  await expect.poll(() => reads).toEqual([['cv-old']]);
  go('approvals', ['approvals']);
  await screen.rerender(page());
  await expect.element(screen.getByText('Inbox panel')).toBeVisible();
  await expect.poll(() => reads).toEqual([['cv-old'], ['cv-old']]);
  // Another page keeps the list: the chat left has no dot there, over the same read of the chats.
  go('conversations/cv-new', ['conversations', 'cv-new']);
  await screen.rerender(page());
  await expect.poll(() => reads.at(-1)).toEqual(['cv-new']);
  go('home', ['home']);
  await screen.rerender(page());
  await expect.poll(() => screen.getByRole('link', { name: /Ad copy/ }).element().className).not.toContain('is-unread');
  await vi.waitFor(() => expect(document.title).toBe('(1) gtmworks'));
 } finally { sent.mockRestore(); }
});
