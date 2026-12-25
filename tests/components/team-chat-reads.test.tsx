import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationMessage } from '@/lib/conversations';
import { fakeClock, untilDrawn } from './fake-clock';
import { holdReads } from './held-reads';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #4455 (ADR 0063): a Team chat reads its newest page on a timer and its older pages on a press, and the two answers land in any
// order. The newest page that no longer meets the page drawn takes its place whole (a whole page was missed while the tab was
// hidden); an older page asked from the page that stood there before never joins it, or the transcript has a hole.
const messages = (from: number, to: number): ConversationMessage[] => Array.from({ length: to - from + 1 }, (_, n) => ({ id: from + n, author: 'person', author_name: 'Laila', body: `Message ${from + n}.`, created_at: '2026-12-24T09:00:00.000Z' }));
const answer = (list: ConversationMessage[], more: boolean) => ({ messages: list, writing: false, failedMessage: null, more, runEnd: null, nextOffset: list.length });
const drawn = () => [...document.querySelectorAll('.transcript .turn')].map(turn => Number(/Message (\d+)\./.exec(turn.textContent ?? '')?.[1]));
const chat = (more: boolean) => <div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
 <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={false} more={more} nextOffset={10}
  record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages: messages(51, 60), usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>;
const newestPage = '/api/team-chat?company=co-1&agent=ag-1';
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, n) => from + n);

test.for([['last', true], ['first', false]] as const)('a page of older messages asked before a newer window took the page\'s place leaves no hole, landing %s', async ([, late]) => {
 const held = holdReads();
 await render(chat(true));
 const newest = await held.nth(newestPage, 1);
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

// #5012: a request whose answer never comes (a phone changed network, a computer slept) held the chat's next read for good.
test('a read that is never answered does not hold the next, and changes nothing when it answers late', async () => {
 fakeClock(); const held = holdReads(); const asked = () => held.of(newestPage).length;
 await render(chat(false));
 await vi.advanceTimersByTimeAsync(0);
 expect(asked()).toBe(1);
 // While its answer may still come it is the only one out.
 await vi.advanceTimersByTimeAsync(4999);
 expect(asked()).toBe(1);
 await vi.advanceTimersByTimeAsync(1);
 expect(asked()).toBe(2);
 const [first, second] = held.of(newestPage);
 await second.answer(answer(messages(201, 210), true));
 await untilDrawn(() => drawn()[0] === 201, 'the second read');
 await first.answer(answer(messages(61, 70), true));
 expect(drawn()).toEqual(range(201, 210));
 // Answers come again: the next read is asked once, five seconds after the last one drawn.
 await vi.advanceTimersByTimeAsync(4999);
 expect(asked()).toBe(2);
 await vi.advanceTimersByTimeAsync(1);
 expect(asked()).toBe(3);
});

test('a page that comes back to the front reads its chat at once, though a read is still out', async () => {
 fakeClock(); const held = holdReads();
 await render(chat(false));
 await vi.advanceTimersByTimeAsync(0);
 expect(held.of(newestPage)).toHaveLength(1);
 const shown = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
 document.dispatchEvent(new Event('visibilitychange'));
 await vi.advanceTimersByTimeAsync(20000);
 expect(held.of(newestPage)).toHaveLength(1);
 shown.mockReturnValue('visible');
 document.dispatchEvent(new Event('visibilitychange'));
 await vi.advanceTimersByTimeAsync(0);
 expect(held.of(newestPage)).toHaveLength(2);
 await held.of(newestPage)[1].answer(answer(messages(51, 61), false));
 await untilDrawn(() => drawn().at(-1) === 61, 'the message of meanwhile');
});

// A network that answers nothing: how many of the chat's reads are out, and the most there were at once.
const noAnswers = () => {
 const reads = { asked: 0, out: 0, most: 0 };
 vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { const late = new AbortController(); setTimeout(() => late.abort(new DOMException('late', 'TimeoutError')), ms); return late.signal; });
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => new Promise<Response>((_, lost) => {
  if (!url.startsWith(newestPage)) return;
  reads.asked++; reads.most = Math.max(reads.most, ++reads.out);
  init?.signal?.addEventListener('abort', () => { reads.out--; lost(init.signal!.reason); }, { once: true });
 }));
 return reads;
};

test('reads that are never answered are let go, and the page then says the chat cannot be read', async () => {
 fakeClock(); const reads = noAnswers();
 await render(chat(false));
 // The third read, asked at ten seconds, is the third to fail.
 await vi.advanceTimersByTimeAsync(29999);
 expect(document.querySelector('[data-outcome="unread"]')).toBeNull();
 await vi.advanceTimersByTimeAsync(1);
 await untilDrawn(() => !!document.querySelector('[data-outcome="unread"]'), 'that the chat cannot be read');
 // A browser opens six connections to one address: the reads never take them all.
 await vi.advanceTimersByTimeAsync(60000);
 expect(reads.most).toBeLessThanOrEqual(5);
});

test('a page that comes back to the front again and again keeps one read out, not one for each time', async () => {
 fakeClock(); const reads = noAnswers();
 await render(chat(false));
 await vi.advanceTimersByTimeAsync(0);
 range(1, 8).forEach(() => document.dispatchEvent(new Event('visibilitychange')));
 expect(reads).toEqual({ asked: 9, out: 1, most: 1 });
 // The last of them times the next, as any read does.
 await vi.advanceTimersByTimeAsync(4999);
 expect(reads.asked).toBe(9);
 await vi.advanceTimersByTimeAsync(1);
 expect(reads.asked).toBe(10);
});
