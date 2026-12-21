import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ComposerPlaceProvider } from '@/app/conversation-composer';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #3978: a Team chat hides its empty Goal and Running strips, shows its starters only before the first message, and keeps
// the starters' 8px gap above the composer at 390 and 1440.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));

const record = (messages: ConversationRecord['messages'] = []): ConversationRecord => ({
 conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
});
const chat = (options: { writer?: boolean, writing?: boolean, messages?: ConversationRecord['messages'] } = {}) => {
 const { writer = true, writing = false, messages = [] } = options;
 return render(<ComposerPlaceProvider place={{ company: 'co-1', owner: false }}>
  <div className="gw" style={{ height: 900 }}>
   <main className="convo-page" style={{ height: 900 }}>
    <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" record={record(messages)} writer={writer} writing={writing} more={false} nextOffset={0}/>
   </main>
  </div>
 </ComposerPlaceProvider>);
};

for (const writer of [true, false]) test(`an empty Goal and zero Running render no work strip (writer = ${writer})`, async () => {
 const screen = await chat({ writer });
 await expect.element(screen.getByText('Everyone who works with Mona reads this chat.')).toBeVisible();
 expect(document.querySelector('.team-work')).toBeNull();
 expect(document.body.textContent).not.toMatch(/Goal · None shared|Running now · 0/);
});

test('a running Turn draws Running now · 1 and no Goal strip', async () => {
 const screen = await chat({ writer: false, writing: true });
 const work = screen.getByRole('region', { name: 'Mona’s work' });
 await expect.element(work).toBeVisible();
 await expect.element(work).toHaveTextContent('Running now · 1');
 expect(work.element().textContent).not.toContain('Goal');
});

test('starters show for a writer on an empty conversation', async () => {
 const screen = await chat();
 const starters = screen.getByRole('group', { name: 'Start from' });
 await expect.element(starters).toBeVisible();
 expect([...document.querySelectorAll('.chat-starters__btn')].map(button=>button.textContent)).toEqual(['Set priorities', 'Plan a campaign', 'Review a draft']);
});

test('starters are gone once the conversation has a message, and for a Viewer', async () => {
 const withMessage = await chat({ messages: [{ id: 1, author: 'person', author_name: 'Laila', body: 'Hello', created_at: '2026-12-21T09:00:00Z' }] });
 await expect.element(withMessage.getByText('Hello')).toBeVisible();
 expect(document.querySelector('.chat-starters')).toBeNull();
});

test('a Viewer has no starters on an empty conversation', async () => {
 const viewer = await chat({ writer: false });
 await expect.element(viewer.getByText('Everyone who works with Mona reads this chat.')).toBeVisible();
 expect(document.querySelector('.chat-starters')).toBeNull();
});

for (const [width, height] of [[390, 844], [1440, 900]] as const) test(`the starters sit 8px above the composer at ${width} × ${height}`, async () => {
 await page.viewport(width, height);
 const screen = await chat();
 await expect.element(screen.getByRole('group', { name: 'Start from' })).toBeVisible();
 const buttons = [...document.querySelectorAll('.chat-starters__btn')];
 const last = buttons.at(-1)!.getBoundingClientRect();
 const starters = document.querySelector('.chat-starters')!.getBoundingClientRect();
 const composer = document.querySelector('.composer')!.getBoundingClientRect();
 expect(Math.round(composer.top - last.bottom)).toBe(8);
 expect(Math.round(composer.top - starters.bottom)).toBe(0);
 await page.viewport(1440, 900);
});
