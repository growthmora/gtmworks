import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #3903: once more than one person has written in a Conversation, each person's message shows its writer's name and
// profile photo to the owner and every Administrator who reads it, as a Team chat names a writer; a Conversation only
// one person wrote in looks as it did.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const at = '2026-06-10T09:41:00Z';
const talk = (messages: ConversationRecord['messages']): ConversationRecord => ({
 conversation: { id: 'cv-writers', agent_id: null, agent_name: 'Lead', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
});
const transcript = (record: ConversationRecord) => render(<div className="gw"><div className="chat"><ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></div>);
const reply = { id: 2, author: 'agent' as const, author_name: 'Lead', body: 'Here is the plan.', created_at: at };
const mona = { id: 1, author: 'person' as const, author_id: 'person-mona', author_name: 'Mona', author_photo: '/api/profile/photo/person-mona?v=a', body: 'Plan the week.', created_at: at };
const omar = { id: 3, author: 'person' as const, author_id: 'person-omar', author_name: 'Omar', author_photo: '/api/profile/photo/person-omar?v=b', body: 'Add the launch note.', created_at: at };

test('a Conversation two people wrote in shows each writer\'s name and photo over their message', async () => {
 const screen = await transcript(talk([mona, reply, omar]));
 const rows = [...screen.container.querySelectorAll('.turn--user .sender')];
 expect(rows.map(row => row.querySelector('bdi')?.textContent)).toEqual(['Mona', 'Omar']);
 expect(rows.map(row => row.querySelector('img')?.getAttribute('src'))).toEqual(['/api/profile/photo/person-mona?v=a', '/api/profile/photo/person-omar?v=b']);
 await expect.element(screen.getByText('Add the launch note.')).toBeVisible();
});

test('a Conversation only one person wrote in draws no sender row over their messages', async () => {
 const screen = await transcript(talk([mona, reply, { ...mona, id: 3, body: 'And the budget.' }]));
 expect(screen.container.querySelectorAll('.turn--user .sender')).toHaveLength(0);
 await expect.element(screen.getByText('And the budget.')).toBeVisible();
});
