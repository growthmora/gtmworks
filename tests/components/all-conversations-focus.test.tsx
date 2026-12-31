import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import AllConversations from '@/app/c/[slug]/conversations/all-conversations';
import { ToastHost } from '@/app/toast';
import type { ConversationPage, ListedChat } from '@/lib/all-conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// What has the keyboard on All conversations leaves with its own act: Select and its bar take turns, and a row goes with
// its archive or delete. The keyboard goes to what stands in its place, never to the page.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/conversations', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(async (_company: string, intent: string, chats: string[]) => intent === 'stops' ? { state: 'stops', stops: [] } : { state: 'done', done: chats }), deleteConversation: vi.fn(async () => ({ state: 'done' })), renameConversation: vi.fn(), conversationSessionId: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));

const chat = (id: string, title: string) => ({ id, title, line: '', at: '2026-12-20T09:00:00Z', created: '2026-12-20T08:00:00Z', archived: false, status: 'idle', tokens: null, face: { id: 'ag-1', name: 'Mona' } }) as unknown as ListedChat;
const all = () => {
 const items = [chat('c-june', 'Ads for June'), chat('c-july', 'Ads for July'), chat('c-may', 'Ads for May')];
 const first = { items, next: null, counts: { current: items.length, archived: 0 }, settling: false, agents: [], statuses: {} } as unknown as ConversationPage;
 return render(<div className="gw"><ToastHost/><AllConversations slug="pq" company="co-1" person="p-1" tab="current" first={first} conversationListPage={async () => first}/></div>);
};
const press = async (element: Element) => { (element as HTMLElement).focus(); await userEvent.keyboard('{Enter}'); };
const focused = () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent;

test('All conversations: Select, Cancel and archiving several keep the keyboard on the screen', async () => {
 const screen = await all();
 const select = () => screen.getByRole('button', { name: 'Select several conversations' });
 await press(select().element());
 await expect.poll(focused).toBe('Select all shown');
 await press(screen.getByRole('button', { name: 'Cancel', exact: true }).element());
 await expect.poll(focused).toBe('Select several conversations');
 await press(select().element());
 await userEvent.click(screen.getByRole('checkbox').first());
 await press(screen.getByRole('button', { name: /^Archive/ }).last().element());
 await expect.poll(focused).toBe('Select several conversations');
});

test('All conversations: a row that leaves by its own act gives the keyboard to the next row', async () => {
 const screen = await all();
 const row = (title: string) => screen.getByRole('link', { name: new RegExp(title) }).element();
 await press(screen.getByRole('button', { name: /Archive.*Ads for June|Ads for June.*[Aa]rchive/ }).element());
 await expect.poll(() => document.activeElement === row('Ads for July')).toBe(true);
 await press(screen.getByRole('button', { name: /More.*Ads for July|Ads for July.*[Mm]ore/ }).element());
 await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
 await userEvent.click(screen.getByRole('dialog').getByRole('button', { name: /^Delete/ }));
 await expect.poll(() => document.activeElement === row('Ads for May')).toBe(true);
});

test('All conversations: Undo on the archive’s toast gives the keyboard to the row it brought back', async () => {
 const screen = await all();
 await press(screen.getByRole('button', { name: /Archive.*Ads for June|Ads for June.*[Aa]rchive/ }).element());
 await press(screen.getByRole('button', { name: 'Undo' }).element());
 await expect.poll(() => document.activeElement === screen.getByRole('link', { name: /Ads for June/ }).element()).toBe(true);
});
