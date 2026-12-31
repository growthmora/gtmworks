import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { AgentConversations } from '@/app/agent-conversations';
import AllConversations from '@/app/c/[slug]/conversations/all-conversations';
import Library from '@/app/c/[slug]/[[...section]]/library';
import { BranchedFrom } from '@/app/conversation/reply-row';
import type { ConversationPage, ListedChat } from '@/lib/all-conversations';

// A chat renamed in another tab: the parts that read its name once take the one its sidebar row says.
// The poll's rows, subscribed to as the real ones are: a part the compiler keeps drawn still hears a new read.
const poll = vi.hoisted(() => {
 let chats: { id: string, title: string }[] | undefined; const listeners = new Set<() => void>();
 return { read: () => chats, said: (next: typeof chats) => { chats = next; listeners.forEach(listener => listener()); }, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
});
vi.mock('@/app/sidebar-live', async original => { const { useSyncExternalStore } = await import('react'); return { ...await original<typeof import('@/app/sidebar-live')>(), useSidebarChats: () => useSyncExternalStore(poll.subscribe, poll.read) }; });
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/conversations', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), deleteConversation: vi.fn(), renameConversation: vi.fn(), conversationSessionId: vi.fn(), markConversations: vi.fn() }));
afterEach(() => { poll.said(undefined); vi.unstubAllGlobals(); });

const read = 'Ad copy';
const listed = { items: [{ id: 'cv-1', title: read, line: '', at: '2026-12-20T09:00:00Z', created: '2026-12-20T08:00:00Z', archived: false, status: 'idle', tokens: null, face: { id: 'ag-1', name: 'Lead' } } as unknown as ListedChat], next: null, counts: { current: 1, archived: 0 }, settling: false, agents: [], statuses: {} } as unknown as ConversationPage;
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
 const listedAs = async (chats: ReturnType<typeof poll.read>, title: string) => { poll.said(chats); await name().toContain(title); };
 await listedAs([{ id: 'cv-1', title: 'March sale' }], 'March sale');
 // A row whose session has no title yet says its Agent's name, and a chat the list does not hold has no row: the read's stays.
 await listedAs([{ id: 'cv-1', title: 'Lead' }], read);
 await listedAs([{ id: 'cv-2', title: 'Another chat' }], read);
});
