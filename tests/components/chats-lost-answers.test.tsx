import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { archiveConversations, deleteConversation, renameConversation } from '@/app/conversation-archive-actions';
import AllConversations, { type ListPageReader } from '@/app/c/[slug]/conversations/all-conversations';
import { useConversationRename } from '@/app/conversation-rename';
import { ToastHost } from '@/app/toast';
import type { ConversationPage, ListedChat } from '@/lib/all-conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/c/rs/conversations', useSearchParams: () => new URLSearchParams(location.search) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), deleteConversation: vi.fn(), renameConversation: vi.fn(), conversationSessionId: vi.fn() }));

// #4217: an act on a Conversation whose answer never came may have been done, so it is never told as one that changed
// nothing, and the page is read again once the server can be reached; one failed read of the list is not its end.
let reachable = true;
beforeEach(() => { reachable = true; vi.stubGlobal('fetch', vi.fn(async (url: string) => { if (String(url) === '/api/health') { if (!reachable) throw new TypeError('Failed to fetch'); return new Response('{}'); } return Response.json({}); })); });
afterEach(() => { vi.unstubAllGlobals(); vi.mocked(archiveConversations).mockReset(); vi.mocked(deleteConversation).mockReset(); vi.mocked(renameConversation).mockReset(); router.refresh.mockClear(); localStorage.clear(); });
const chat = (id: string, title: string): ListedChat => ({ id, title, line: '', at: '2026-12-20T09:00:00Z', created: '2026-12-20T08:00:00Z', archived: false, status: 'idle', tokens: null, face: { id: 'ag-1', name: 'Mona' } } as unknown as ListedChat);
const listed = (...items: ListedChat[]): ConversationPage => ({ items, next: null, counts: { current: items.length, archived: 0 }, settling: false, agents: [], statuses: {} } as unknown as ConversationPage);
const june = chat('c-june', 'Ads for June'), july = chat('c-july', 'Ads for July');
const shown = (read: ListPageReader, first: ConversationPage | null = listed(june, july)) => render(<div className="gw"><ToastHost/><AllConversations slug="rs" company="co-1" person="p-1" tab="current" first={first} conversationListPage={read}/></div>);
const never = async () => { throw new TypeError('Failed to fetch'); };
const said = () => document.querySelector('.toast')?.textContent ?? '';
const rows = () => [...document.querySelectorAll('.cv-t')].map(row => row.textContent);
const remove = async (screen: Awaited<ReturnType<typeof shown>>, title: string) => {
 await userEvent.click(screen.getByRole('button', { name: `More: ${title}` }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Delete the conversation' }));
 await userEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
};

test('a delete whose answer was lost says it may be done and reads the page again; pressed again, the one already gone is deleted', async () => {
 const screen = await shown(async () => listed(june, july));
 vi.mocked(deleteConversation).mockImplementationOnce(never).mockResolvedValueOnce({ state: 'gone' });
 await remove(screen, 'Ads for June');
 await expect.poll(said).toContain('the conversation may be deleted');
 expect(said()).not.toContain('nothing changed');
 await expect.poll(() => router.refresh.mock.calls.length).toBe(1);
 await remove(screen, 'Ads for June');
 await expect.poll(said).toContain('This conversation is no longer here.');
 expect(rows()).toEqual(['Ads for July']);
});

test('an archive whose answer was lost says it is not clear, and the page is read again only once the server can be reached', async () => {
 reachable = false;
 const screen = await shown(async () => listed(june, july));
 vi.mocked(archiveConversations).mockResolvedValueOnce({ state: 'stops', stops: [] }).mockImplementationOnce(never);
 await userEvent.click(screen.getByRole('button', { name: /Archive.*Ads for June|Ads for June.*[Aa]rchive/ }).first());
 await expect.poll(said).toContain('it is not clear whether this was done');
 // With no network a refresh would leave for the browser's own error page.
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(router.refresh).not.toHaveBeenCalled();
 reachable = true; window.dispatchEvent(new Event('online'));
 await expect.poll(() => router.refresh.mock.calls.length).toBe(1);
});

// #4435: Done in the sidebar asks for the page again, and the person presses Archived before it lands.
test('a page asked for before the person chose Archived does not take them back to Current', async () => {
 const read = vi.fn<ListPageReader>(async (_company, tab) => tab === 'archived' ? listed({ ...july, archived: true }) : listed(june));
 const all = (first: ConversationPage) => <div className="gw"><ToastHost/><AllConversations slug="rs" company="co-1" person="p-1" tab="current" first={first} conversationListPage={read}/></div>;
 const before = location.href;
 try {
  const screen = await render(all(listed(june, july)));
  await userEvent.click(screen.getByRole('button', { name: /^Archived/ }));
  await expect.poll(rows).toEqual(['Ads for July']);
  await screen.rerender(all(listed(june)));
  await expect.element(screen.getByRole('button', { name: /^Archived/ })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => read.mock.calls.map(call => call[1])).toEqual(['archived', 'archived']);
  expect(rows()).toEqual(['Ads for July']);
 } finally { history.replaceState(null, '', before); }
});

function Rename() { const { rename, dialog } = useConversationRename('co-1'); return <><button type="button" onClick={() => rename({ id: 'c-june', title: 'Ads for June' })}>Rename it</button>{dialog}</>; }
test('a rename whose answer was lost keeps the dialog and the name, and says it may be done', async () => {
 vi.mocked(renameConversation).mockImplementationOnce(never);
 const screen = await render(<div className="gw"><ToastHost/><Rename/></div>);
 await userEvent.click(screen.getByRole('button', { name: 'Rename it' }));
 await userEvent.fill(screen.getByRole('textbox'), 'Ads for the summer');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => document.querySelector('#rn-err')?.textContent).toContain('it may be renamed already');
 await expect.element(screen.getByRole('textbox')).toHaveValue('Ads for the summer');
});

test('a search whose read fails offers Try again, which reads it; the list read again by a failed read keeps its rows', async () => {
 let down = true;
 const read = vi.fn<ListPageReader>(async () => down ? never() : listed(june));
 const screen = await shown(read);
 await userEvent.fill(screen.getByRole('searchbox'), 'June');
 const failed = () => document.querySelector('.cv-body [role="alert"]')?.textContent ?? '';
 await expect.poll(failed).toContain('The conversations couldn’t be read.');
 expect(rows(), 'the rows of another search are not shown as this one\'s').toEqual([]);
 down = false;
 await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
 await expect.poll(rows).toEqual(['Ads for June']);
 expect(failed()).toBe('');
 // The same choices read again, by the network coming back after a failure: what was read stays meanwhile.
 down = true;
 await userEvent.fill(screen.getByRole('searchbox'), 'June ');
 await expect.poll(failed).not.toBe('');
 down = false; window.dispatchEvent(new Event('online'));
 await expect.poll(rows).toEqual(['Ads for June']);
});
