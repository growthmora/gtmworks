import { expect, test, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ChatMore } from '@/app/conversation/head';
import { ToastHost } from '@/app/toast';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// Archive from the chat's head, then Undo on its toast by keyboard: the Undo leaves with its toast, and the keyboard
// goes back to the menu the archive was made from, never to the page.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/conversations/c-june', useSearchParams: () => new URLSearchParams(), unstable_isUnrecognizedActionError: () => false }));
vi.mock('@/app/conversation/chat-view', async original => ({ ...await original<typeof import('@/app/conversation/chat-view')>(), useView: () => ({ slug: 'pq', live: { subscribe: () => () => {}, get: () => undefined }, store: { subscribe: () => () => {}, view: () => ({}) } }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(async (_company: string, intent: string, chats: string[]) => intent === 'stops' ? { state: 'stops', stops: [] } : { state: 'done', done: chats }), markConversations: vi.fn() }));

function Head() {
 const [archived, setArchived] = useState(false);
 return <ChatMore slug="pq" company="co-1" conversation={{ id: 'c-june', agent_id: 'ag-1', agent_name: 'Lead' } as ComponentProps<typeof ChatMore>['conversation']} title="Ads for June" unnamed={false} archived={archived} changed={setArchived}/>;
}

test('the chat’s head: Undo on the archive’s toast gives the keyboard back to the chat’s menu', async () => {
 const screen = await render(<div className="gw"><ToastHost/><div className="chat__top"><Head/></div></div>);
 const more = screen.getByRole('button', { name: 'More: this conversation' }).element() as HTMLElement;
 more.focus();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('menuitem', { name: 'Archive' })).toBeVisible();
 (screen.getByRole('menuitem', { name: 'Archive' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => document.querySelector('.toast__act')).not.toBeNull();
 (document.querySelector('.toast__act') as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => document.querySelector('.toast')?.textContent).toContain('Restored');
 await expect.poll(() => document.activeElement === more).toBe(true);
});
