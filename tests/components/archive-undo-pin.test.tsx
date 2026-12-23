import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import AllConversations from '@/app/c/[slug]/conversations/all-conversations';
import ConversationView from '@/app/c/[slug]/conversations/[id]/conversation';
import { archiveConversations } from '@/app/conversation-archive-actions';
import { ToastHost } from '@/app/toast';
import type { ConversationPage, ListedChat } from '@/lib/all-conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #4324 (code review of #4435): Undo of an archive puts a pinned Conversation back in Pinned from every page that archives
// one, as it does from the side panel: the archive answers which were pinned as it took them, whatever page or tab pinned them,
// and the restore names those. A plain Restore leaves it unpinned (#1479).
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/conversations', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const pins = vi.hoisted(() => new Set<string>());
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(async (_company: string, intent: string, chats: string[]) => intent === 'stops' ? { state: 'stops', stops: [] } : { state: 'done', done: chats, ...(intent === 'archive' ? { pinned: chats.filter(id => pins.has(id)) } : {}) }), deleteConversation: vi.fn(), renameConversation: vi.fn(), conversationSessionId: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
const asked = vi.mocked(archiveConversations);
afterEach(() => { vi.unstubAllGlobals(); asked.mockClear(); pins.clear(); });
const restored = () => asked.mock.calls.filter(call => call[1] === 'restore').map(call => [call[2], call[3] ?? []]);

const chat = (id: string, title: string) => ({ id, title, line: '', at: '2026-12-20T09:00:00Z', created: '2026-12-20T08:00:00Z', archived: false, status: 'idle', tokens: null, face: { id: 'ag-1', name: 'Mona' } }) as unknown as ListedChat;
const listed = (...items: ListedChat[]) => ({ items, next: null, counts: { current: items.length, archived: 0 }, settling: false, agents: [], statuses: {} }) as unknown as ConversationPage;
const all = () => {
 pins.add('c-june');
 const first = listed(chat('c-june', 'Ads for June'), chat('c-july', 'Ads for July'));
 return render(<div className="gw"><ToastHost/><AllConversations slug="rs" company="co-1" person="p-1" tab="current" first={first} conversationListPage={async () => first}/></div>);
};

test('All conversations: Undo of an archive names the pinned Conversation as pinned, one of a row and one of several', async () => {
 const screen = await all();
 await userEvent.click(screen.getByRole('button', { name: /Archive.*Ads for June|Ads for June.*[Aa]rchive/ }).first());
 await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
 await expect.poll(restored).toEqual([[['c-june'], ['c-june']]]);
 await screen.unmount(); asked.mockClear();
 const several = await all();
 await userEvent.click(several.getByRole('button', { name: 'Select several conversations' }));
 for (const box of several.getByRole('checkbox').elements()) await userEvent.click(box);
 await userEvent.click(several.getByRole('button', { name: /^Archive/ }).last());
 await userEvent.click(several.getByRole('button', { name: 'Undo' }));
 await expect.poll(restored).toEqual([[['c-june', 'c-july'], ['c-june']]]);
});

const open = (pinned: boolean, archived = false) => {
 vi.stubGlobal('fetch', async () => Response.json({}));
 if (pinned) pins.add('c-june');
 return render(<div className="gw"><ToastHost/><ConversationView slug="rs" agent={null} details={null} company="co-1" conversation={{ id: 'c-june', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }} title="Ads for June" titled writer person="p-1" archived={archived}>{null}</ConversationView></div>);
};
const press = async (screen: Awaited<ReturnType<typeof open>>, name: string) => {
 await userEvent.click(screen.getByRole('button', { name: 'More: this conversation' }));
 await userEvent.click(screen.getByRole('menuitem', { name, exact: true }));
};
for (const pinned of [true, false]) test(`a chat's head: Undo of an archive names a ${pinned ? 'pinned Conversation as pinned' : 'Conversation that was not pinned as none'}`, async () => {
 const screen = await open(pinned);
 await press(screen, 'Archive the conversation');
 await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
 await expect.poll(restored).toEqual([[['c-june'], pinned ? ['c-june'] : []]]);
});

test('a chat’s head: a plain Restore names no pin', async () => {
 const screen = await open(true, true);
 await press(screen, 'Restore the conversation');
 await expect.poll(restored).toEqual([[['c-june'], []]]);
});
