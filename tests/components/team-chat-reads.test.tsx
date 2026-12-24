import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationMessage } from '@/lib/conversations';
import { holdReads } from './held-reads';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #4455 (ADR 0063): a Team chat reads its newest page on a timer and its older pages on a press, and the two answers land in any
// order. The newest page that no longer meets the page drawn takes its place whole (a whole page was missed while the tab was
// hidden); an older page asked from the page that stood there before never joins it, or the transcript has a hole.
const messages = (from: number, to: number): ConversationMessage[] => Array.from({ length: to - from + 1 }, (_, n) => ({ id: from + n, author: 'person', author_name: 'Laila', body: `Message ${from + n}.`, created_at: '2026-12-24T09:00:00.000Z' }));
const answer = (list: ConversationMessage[], more: boolean) => ({ messages: list, writing: false, failedMessage: null, more, runEnd: null, nextOffset: list.length });
const drawn = () => [...document.querySelectorAll('.transcript .turn')].map(turn => Number(/Message (\d+)\./.exec(turn.textContent ?? '')?.[1]));
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, n) => from + n);

test.for([['last', true], ['first', false]] as const)('a page of older messages asked before a newer window took the page\'s place leaves no hole, landing %s', async ([, late]) => {
 const held = holdReads();
 await render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={false} more nextOffset={10}
   record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages: messages(51, 60), usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
 const newest = await held.nth('/api/team-chat?company=co-1&agent=ag-1', 1);
 const button = page.getByRole('button', { name: 'Load earlier messages' });
 await button.click();
 const older = await held.nth('&offset=10', 1);
 if (late) {
  newest.answer(answer(messages(201, 210), true));
  await expect.poll(drawn).toEqual(range(201, 210));
  older.answer(answer(messages(41, 50), true));
 } else {
  older.answer(answer(messages(41, 50), true));
  await expect.poll(drawn).toEqual(range(41, 60));
  newest.answer(answer(messages(201, 210), true));
 }
 await expect.poll(drawn).toEqual(range(201, 210));
 // The way back is read from the window drawn now, and joins it.
 await button.click();
 (await held.nth('&offset=10', 2)).answer(answer(messages(191, 200), false));
 await expect.poll(drawn).toEqual(range(191, 210));
});
