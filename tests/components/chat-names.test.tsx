import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { AgentConversations } from '@/app/agent-conversations';
import AllConversations from '@/app/c/[slug]/conversations/all-conversations';
import Library from '@/app/c/[slug]/[[...section]]/library';
import { BranchedFrom } from '@/app/conversation/reply-row';
import { SidebarLive } from '@/app/sidebar-live';
import { userEvent } from 'vitest/browser';
import type { ConversationPage, ListedChat } from '@/lib/all-conversations';

// A chat renamed in another tab: the parts that read its name once take the one its sidebar row says.
// The poll's rows, subscribed to as the real ones are: a part the compiler keeps drawn still hears a new read.
const poll = vi.hoisted(() => {
 let chats: { id: string, title: string }[] | undefined; const listeners = new Set<() => void>();
 return { read: () => chats, said: (next: typeof chats) => { chats = next; listeners.forEach(listener => listener()); }, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
});
vi.mock('@/app/sidebar-live', async original => { const { useSyncExternalStore } = await import('react'); const real = await original<typeof import('@/app/sidebar-live')>(); return { ...real, useSidebarChats: () => { const polled = real.useSidebarChats(); return useSyncExternalStore(poll.subscribe, poll.read) ?? polled; } }; });
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/conversations', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), deleteConversation: vi.fn(), renameConversation: vi.fn(), conversationSessionId: vi.fn(), markConversations: vi.fn() }));
afterEach(() => { poll.said(undefined); vi.unstubAllGlobals(); vi.useRealTimers(); });

const read = 'Ad copy';
const listedAs = (title: string) => ({ items: [{ id: 'cv-1', title, line: '', at: '2026-12-20T09:00:00Z', created: '2026-12-20T08:00:00Z', archived: false, status: 'idle', tokens: null, face: { id: 'ag-1', name: 'Lead' } } as unknown as ListedChat], next: null, counts: { current: 1, archived: 0 }, settling: false, agents: [], statuses: {} }) as unknown as ConversationPage;
const listed = listedAs(read);
const answers = async (url: string) => Response.json(url.includes('part=agentConversations') ? url.includes('kept=1') ? { kept: false } : { data: { state: 'found', conversations: [{ id: 'cv-1', title: read }] }, readAt: 1 }
 : url.includes('/files/library') ? { files: [{ key: 'f1', name: 'brief.txt', kind: 'document', image: false, at: '2026-12-20T09:00:00Z', agent: { id: 'ag-1', name: 'Lead' }, origin: { type: 'conversation', id: 'cv-1', name: read }, waiting: false, archived: false }], agents: [], partial: false } : {});

const parts: [string, () => ReactNode, string][] = [
 ['the Agent panel’s Conversations card', () => <div className="ag-panel"><AgentConversations company="co-1" agent="ag-1" agentName="Lead" slug="pq" writer asked={1}/></div>, '.agent-convo__link'],
 ['All conversations', () => <AllConversations slug="pq" company="co-1" person="p-1" tab="current" first={listed} conversationListPage={async () => listed}/>, '.cv-t'],
 ['the Library’s “From” line', () => <Library slug="pq"/>, '.lib-origin'],
 ['a branch’s “Branched from” line', () => <ul><BranchedFrom slug="pq" from={{ conversation: 'cv-1', title: read }} agent="Lead" at="9:00"/></ul>, '.turn-note b'],
];

for (const [what, part, at] of parts) test(`${what} names a chat as its sidebar row does`, async () => {
 vi.stubGlobal('fetch', answers);
 const screen = await render(<div className="gw">{part()}</div>);
 const name = () => expect.poll(() => screen.container.querySelector(at)?.textContent ?? '');
 await name().toContain(read);
 const says = async (chats: ReturnType<typeof poll.read>, title: string) => { poll.said(chats); await name().toContain(title); };
 await says([{ id: 'cv-1', title: 'March sale' }], 'March sale');
 // A row whose session has no title yet says its Agent's name, and a chat the list does not hold has no row: the read's stays.
 await says([{ id: 'cv-1', title: 'Lead' }], read);
 await says([{ id: 'cv-2', title: 'Another chat' }], read);
});

test('All conversations asks about deleting a chat by the name it shows', async () => {
 poll.said([{ id: 'cv-1', title: 'March sale' }]);
 const screen = await render(<div className="gw"><AllConversations slug="pq" company="co-1" person="p-1" tab="current" first={listed} conversationListPage={async () => listed}/></div>);
 await userEvent.click(screen.getByRole('button', { name: /March sale/ }).last());
 await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
 await expect.poll(() => document.querySelector('dialog[open]')?.textContent).toContain('March sale');
 expect(document.querySelector('dialog[open]')?.textContent).not.toContain(read);
});

// A rename made in this tab draws the page again (router.refresh), which hands the sidebar new states: its older rows are
// let go there and then, with any read of them still out, so they never stand over the name just read.
test('a rename made here is not taken back by the sidebar’s older row, nor by a read of it still out', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let said = read, holding = false, asked = 0; let land: () => void = () => {};
 vi.stubGlobal('fetch', async (url: string) => {
  if (!url.startsWith('/api/sidebar')) return answers(url);
  const title = said; asked++;
  if (holding) await new Promise<void>(resolve => { land = resolve; });
  return Response.json({ agents: { 'ag-1': 'idle' }, chats: [{ id: 'cv-1', title }] });
 });
 const drawn = (title: string) => <div className="gw"><SidebarLive company="co-1" person="p-1" agents={['ag-1']} states={{ 'ag-1': 'idle' }}><AllConversations slug="pq" company="co-1" person="p-1" tab="current" first={listedAs(title)} conversationListPage={async () => listedAs(title)}/></SidebarLive></div>;
 const screen = await render(drawn(read));
 const name = () => screen.container.querySelector('.cv-t')?.textContent;
 await vi.advanceTimersByTimeAsync(5000); await expect.poll(() => asked).toBe(1);
 holding = true; await vi.advanceTimersByTimeAsync(5000); await expect.poll(() => asked).toBe(2);
 holding = false; said = 'March sale';
 await screen.rerender(drawn('March sale'));
 expect(name()).toBe('March sale');
 land(); await vi.advanceTimersByTimeAsync(100);
 expect(name()).toBe('March sale');
 await vi.advanceTimersByTimeAsync(5000); await expect.poll(() => asked).toBeGreaterThan(2);
 expect(name()).toBe('March sale');
});

// A page drawn again for any reason lets the sidebar's rows go until its next read (app/sidebar-live). A part whose own
// read is older than those rows, and is not read again with the page, would take its old name back until then.
for (const [what, part, at] of parts) test(`${what} keeps the list’s name while a page drawn again waits for the list`, async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let asked = 0;
 vi.stubGlobal('fetch', async (url: string) => {
  if (!url.startsWith('/api/sidebar')) return answers(url);
  asked++; return Response.json({ agents: { 'ag-1': 'idle' }, chats: [{ id: 'cv-1', title: 'March sale' }] });
 });
 const drawn = () => <div className="gw"><SidebarLive company="co-1" person="p-1" agents={['ag-1']} states={{ 'ag-1': 'idle' }}>{part()}</SidebarLive></div>;
 const screen = await render(drawn());
 const name = () => screen.container.querySelector(at)?.textContent ?? '';
 await expect.poll(name).toContain(read);
 await vi.advanceTimersByTimeAsync(5000); await expect.poll(name).toContain('March sale');
 await screen.rerender(drawn());
 expect(name()).toContain('March sale');
 await vi.advanceTimersByTimeAsync(5000); await expect.poll(() => asked).toBe(2);
 expect(name()).toContain('March sale');
});

// A part's own read can land after the list's, as the panel card's can: it is paired with the list's name all the same.
test('a read that lands after the list’s keeps the list’s name over a page drawn again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 let asked = 0; let land: () => void = () => {};
 const held = new Promise<void>(resolve => { land = resolve; });
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/sidebar')) { asked++; return Response.json({ agents: { 'ag-1': 'idle' }, chats: [{ id: 'cv-1', title: 'March sale' }] }); }
  await held; return answers(url);
 });
 // A card no case above has read, so its read is still to land.
 const part = () => <div className="ag-panel"><AgentConversations company="co-late" agent="ag-late" agentName="Lead" slug="pq" writer asked={1}/></div>;
 const drawn = () => <div className="gw"><SidebarLive company="co-1" person="p-1" agents={['ag-1']} states={{ 'ag-1': 'idle' }}>{part()}</SidebarLive></div>;
 const screen = await render(drawn());
 const name = () => screen.container.querySelector('.agent-convo__link')?.textContent ?? '';
 await vi.advanceTimersByTimeAsync(5000); await expect.poll(() => asked).toBe(1);
 expect(name()).toBe('');
 land(); await expect.poll(name).toContain('March sale');
 await screen.rerender(drawn());
 expect(name()).toContain('March sale');
});
