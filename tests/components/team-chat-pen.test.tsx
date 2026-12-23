import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #2080 (ADR 0041 item 2): a Team chat's header has a pen beside the Agent's name that opens a new private Conversation with
// that Agent, a Viewer has none, and the chat says at its top that the team reads it.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));

const record: ConversationRecord = { conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
const chat = (writer: boolean, owner = false) => render(<ComposerPlaceProvider place={{ company: 'co-1', owner }}><TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" record={record} writer={writer} writing={false} more={false} nextOffset={0}/></ComposerPlaceProvider>);

for (const [pen, line] of [['New private conversation with Mona', 'Everyone who works with Mona reads this chat.']] as const) test(`a writer's Team chat has a pen beside the Agent's name, and says the team reads it,`, async () => {
 const screen = await chat(true);
 const link = screen.getByRole('link', { name: pen });
 await expect.element(link).toBeVisible();
 await expect.element(link).toHaveAttribute('href', '/c/rs-learning/chat/ag-1');
 // Beside the name, in the header: the pen follows the title's pill in the same bar.
 const bar = document.querySelector('.chat__top')!;
 expect(bar.contains(link.element())).toBe(true);
 expect(bar.querySelector('.head-pill')!.contains(link.element())).toBe(false);
 await expect.element(screen.getByText(line)).toBeVisible();
});

test('a Viewer\'s Team chat has no pen', async () => {
 const screen = await chat(false);
 await expect.element(screen.getByText('Everyone who works with Mona reads this chat.')).toBeVisible();
 expect(document.querySelector('.head-pen')).toBeNull();
 expect(document.querySelector('a[href="/c/rs-learning/chat/ag-1"][aria-label^="New private"]')).toBeNull();
});

test.each([true, false])('the Team chat draws no live line and no Stop when nothing runs (writer = %s)', async writer => {
 const screen = await chat(writer);
 await expect.element(screen.getByText('Everyone who works with Mona reads this chat.')).toBeVisible();
 expect(screen.container.querySelector('.activity, .composer__send.is-stop')).toBeNull();
});

test('a Member can attach a file without being offered Administrator commands', async () => {
 const screen = await chat(true);
 await expect.element(screen.getByRole('button', { name: 'Attach', exact: true })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Commands', exact: true })).not.toBeInTheDocument();
});

test('the Administrator can open the command list directly from the Team chat', async () => {
 const screen = await chat(true, true);
 await expect.element(screen.getByRole('button', { name: 'Attach', exact: true })).toBeVisible();
 await screen.getByRole('button', { name: 'Commands', exact: true }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('/');
 await expect.element(screen.getByRole('listbox')).toBeVisible();
});
