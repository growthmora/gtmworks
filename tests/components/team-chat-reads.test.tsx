import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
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

// #4455 (ADR 0063): a Team chat reads its newest page on a timer and its older pages by itself (#5142: these chats are too short to scroll), and the two
// answers land in any order. The newest page that no longer meets the page drawn, nor do the few pages before it (#5161), takes its place whole (the
// tab was hidden for long); an older page asked from the page that stood there before never joins it, or the transcript has a hole.
const messages = (from: number, to: number): ConversationMessage[] => Array.from({ length: to - from + 1 }, (_, n) => ({ id: from + n, author: 'person', author_name: 'Laila', body: `Message ${from + n}.`, created_at: '2026-12-24T09:00:00.000Z' }));
const answer = (list: ConversationMessage[], more: boolean) => ({ messages: list, writing: false, failedMessage: null, more, runEnd: null, nextOffset: list.length });
const drawn = () => [...document.querySelectorAll('.transcript .turn')].map(turn => Number(/Message (\d+)\./.exec(turn.textContent ?? '')?.[1]));
const chat = (more: boolean, from = 51) => <div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
 <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={false} more={more} nextOffset={10}
  record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages: from > 60 ? [] : messages(from, 60), usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>;
const newestPage = '/api/team-chat?company=co-1&agent=ag-1';
// The reads of the newest page: an older page's address begins as theirs does.
const newestOf = (held: ReturnType<typeof holdReads>) => held.of(newestPage).filter(one => !one.url.includes('&offset='));
const firstNewest = async (held: ReturnType<typeof holdReads>) => { await expect.poll(() => newestOf(held).length).toBeGreaterThan(0); return newestOf(held)[0]; };
const olderAnswer = (list: ConversationMessage[], more: boolean) => ({ ...answer(list, more), nextOffset: 10 + list.length });
// The three pages before a newest page of 201 to 210, none of which reaches the messages drawn (#5161): `nth` is the first one's place among the reads of its offset.
const neverMet = async (held: ReturnType<typeof holdReads>, nth: number) => {
 await (await held.nth('&offset=10', nth)).answer({ ...answer(messages(191, 200), true), nextOffset: 110 });
 await (await held.nth('&offset=110', 1)).answer({ ...answer(messages(181, 190), true), nextOffset: 120 });
 await (await held.nth('&offset=120', 1)).answer({ ...answer(messages(171, 180), true), nextOffset: 130 });
};
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, n) => from + n);

test.for([['last', true], ['first', false]] as const)('a page of older messages asked before a newer window took the page\'s place leaves no hole, landing %s', async ([, late]) => {
 const held = holdReads();
 await render(chat(true));
 const newest = await firstNewest(held);
 const older = await held.nth('&offset=10', 1);
 if (late) {
  newest.answer(answer(messages(201, 210), true));
  await neverMet(held, 2);
  await expect.poll(drawn).toEqual(range(201, 210));
  older.answer(olderAnswer(messages(41, 50), true));
 } else {
  older.answer(olderAnswer(messages(41, 50), true));
  await expect.poll(drawn).toEqual(range(41, 60));
  newest.answer(answer(messages(201, 210), true));
  await neverMet(held, 2);
 }
 await expect.poll(drawn).toEqual(range(201, 210));
 // The way back is read from the window drawn now, and joins it.
 (await held.nth('&offset=10', 3)).answer(olderAnswer(messages(191, 200), false));
 await expect.poll(drawn).toEqual(range(191, 210));
});

// #5161: one Turn of more than fifty rows pushes the last message seen off the newest page, and its reply alone took the transcript's place.
test('a reply after a Turn longer than a page is laid under the transcript, with the question it answers', async () => {
 const held = holdReads();
 await render(chat(false, 31));
 await (await firstNewest(held)).answer(answer(messages(62, 62), true));
 const back = await held.nth('&offset=1', 1);
 expect(drawn(), 'nothing goes while the page before is read').toEqual(range(31, 60));
 await back.answer({ ...answer(messages(59, 61), true), nextOffset: 90 });
 await expect.poll(drawn).toEqual(range(31, 62));
});

test('a page before the newest that could not be read leaves the transcript, and the next read lays both', async () => {
 fakeClock(); const held = holdReads();
 await render(chat(false, 31));
 await vi.advanceTimersByTimeAsync(0);
 await newestOf(held)[0].answer(answer(messages(62, 62), true));
 held.of('&offset=1')[0].fail();
 await vi.advanceTimersByTimeAsync(0);
 expect(drawn()).toEqual(range(31, 60));
 await vi.advanceTimersByTimeAsync(5000);
 await newestOf(held)[1].answer(answer(messages(62, 62), true));
 await held.of('&offset=1')[1].answer({ ...answer(messages(59, 61), true), nextOffset: 90 });
 await untilDrawn(() => drawn().at(-1) === 62, 'the reply');
 expect(drawn()).toEqual(range(31, 62));
});

test('a chat opened in the middle of a long Turn keeps the history it loaded when the reply lands', async () => {
 const held = holdReads();
 await render(chat(true, 61));
 const newest = await firstNewest(held);
 await (await held.nth('&offset=10', 1)).answer({ ...answer(messages(31, 60), false), nextOffset: 90 });
 await expect.poll(drawn).toEqual(range(31, 60));
 await newest.answer(answer(messages(62, 62), true));
 await (await held.nth('&offset=1', 2)).answer({ ...answer(messages(59, 61), true), nextOffset: 90 });
 await expect.poll(drawn).toEqual(range(31, 62));
});

test('pages before the newest that can never be read do not keep a reply off the page', async () => {
 fakeClock(); const held = holdReads();
 await render(chat(false, 31));
 await vi.advanceTimersByTimeAsync(0);
 for (const n of [0, 1, 2]) {
  await newestOf(held)[n].answer(answer(messages(62, 62), true));
  held.of('&offset=1')[n].fail();
  await vi.advanceTimersByTimeAsync(0);
  expect(drawn()).toEqual(range(31, 60));
  await vi.advanceTimersByTimeAsync(5000);
 }
 await newestOf(held)[3].answer(answer(messages(62, 62), true));
 await untilDrawn(() => drawn().join() === '62', 'the reply');
 expect(document.querySelector('[data-outcome="unread"]')).toBeNull();
});

// #5017: an older page whose answer never comes kept the button on its loading words until a reload.
test('a page of older messages that is never answered says so, and a press loads it', async () => {
 fakeClock(); const held = holdReads(); const older = () => held.of('&offset=10');
 await render(chat(true));
 const button = () => document.querySelector<HTMLButtonElement>('.transcript .note .link-btn')!;
 const loading = () => button().getAttribute('aria-disabled') === 'true';
 await untilDrawn(() => older().length === 1 && loading(), 'that the older page is loading');
 // A slow answer may still come.
 await vi.advanceTimersByTimeAsync(19999);
 expect(loading()).toBe(true);
 await vi.advanceTimersByTimeAsync(1);
 await untilDrawn(() => document.querySelector('.transcript .note')!.textContent!.includes('That did not load.'), 'that the older page could not be loaded');
 expect(loading()).toBe(false);
 await vi.advanceTimersByTimeAsync(20000);
 expect(older(), 'not asked for again by itself').toHaveLength(1);
 button().click();
 await untilDrawn(() => older().length === 2, 'the press');
 await older()[1].answer(answer(messages(41, 50), false));
 await untilDrawn(() => drawn()[0] === 41, 'the older page');
 expect(drawn()).toEqual(range(41, 60));
});

// #5017: `AbortSignal.any` came in Firefox 124, and the app is built from Firefox 120 (`browserslist`).
test('a browser with no AbortSignal.any reads what arrived in an open chat, and its older messages', async () => {
 vi.spyOn(AbortSignal, 'any').mockImplementation(() => { throw new TypeError('AbortSignal.any is not a function'); });
 const held = holdReads();
 await render(chat(true));
 await (await firstNewest(held)).answer(answer(messages(51, 61), true));
 await expect.poll(drawn).toEqual(range(51, 61));
 await (await held.nth('&offset=10', 1)).answer(answer(messages(41, 50), false));
 await expect.poll(drawn).toEqual(range(41, 61));
});

// #5012: a request whose answer never comes (a phone changed network, a computer slept) held the chat's next read for good.
test('a read that is never answered does not hold the next, and changes nothing when it answers late', async () => {
 fakeClock(); const held = holdReads(); const asked = () => newestOf(held).length;
 await render(chat(false));
 await vi.advanceTimersByTimeAsync(0);
 expect(asked()).toBe(1);
 // While its answer may still come it is the only one out.
 await vi.advanceTimersByTimeAsync(4999);
 expect(asked()).toBe(1);
 await vi.advanceTimersByTimeAsync(1);
 expect(asked()).toBe(2);
 const [first, second] = newestOf(held);
 await second.answer(answer(messages(60, 70), true));
 await untilDrawn(() => drawn().at(-1) === 70, 'the second read');
 await first.answer(answer(messages(51, 61), false));
 expect(drawn()).toEqual(range(51, 70));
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
