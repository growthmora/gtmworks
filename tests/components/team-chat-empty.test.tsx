import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #3978: a Team chat shows its starters only before the first message, and keeps the starters' 8px gap above the composer at
// 390 and 1440. #4442: nothing is drawn between its transcript and its message box, whether a Turn runs or not; the live line
// says whose work runs.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));

const record = (messages: ConversationRecord['messages'] = []): ConversationRecord => ({
 conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
});
const chat = (options: { writer?: boolean, writing?: boolean, messages?: ConversationRecord['messages'], name?: string } = {}) => {
 const { writer = true, writing = false, messages = [], name = 'Mona' } = options;
 return render(<ComposerPlaceProvider place={{ company: 'co-1', owner: false }}>
  <div className="gw" style={{ height: 900 }}>
   <main className="convo-page" style={{ height: 900 }}>
    <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name }} personName="Laila" record={record(messages)} writer={writer} writing={writing} more={false} nextOffset={0}/>
   </main>
  </div>
 </ComposerPlaceProvider>);
};

// The transcript ends where the message box's area begins: no strip between them, and no gap left in its place.
const nothingBetween = () => {
 const area = document.querySelector('.composer-area')!;
 expect(area.previousElementSibling?.className).toBe('transcript');
 expect(area.getBoundingClientRect().top).toBe(area.previousElementSibling!.getBoundingClientRect().bottom);
};

for (const writer of [true, false]) test(`with nothing running, no strip stands above the message box (writer = ${writer})`, async () => {
 const screen = await chat({ writer });
 await expect.element(screen.getByText('Everyone who works with Mona reads this chat.')).toBeVisible();
 nothingBetween();
 expect(document.querySelector('.activity')).toBeNull();
});

for (const [width, height] of [[390, 844], [1440, 900]] as const) for (const name of ['Mona', 'منى']) for (const writer of [true, false])
 test(`a running Turn draws the live line with the Agent's name, and no strip (${name}, writer = ${writer}, ${width} × ${height})`, async () => {
  await page.viewport(width, height);
  const screen = await chat({ writer, writing: true, name });
  const line = screen.getByRole('status').filter({ hasText: 'Writing the reply…' });
  await expect.element(line).toBeVisible();
  // No live Turn is drawn yet, so the line itself names the Agent, in sight.
  expect(document.querySelector('.turn[data-live]')).toBeNull();
  const who = line.getByText(name, { exact: true });
  await expect.element(who).toBeVisible();
  expect(who.element().getBoundingClientRect().width).toBeGreaterThan(8);
  nothingBetween();
  expect(document.querySelectorAll('.composer__send.is-stop')).toHaveLength(writer ? 1 : 0);
  await page.viewport(1440, 900);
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
