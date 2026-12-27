import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ConversationComposer } from '@/app/conversation/composer';
import { readQueue } from '@/app/conversation/queue-store';
import { fakeClock, untilDrawn } from './fake-clock';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-busy', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

// #3535: the queue above the box hands its next message to the Engine once the page sees the Turn before it end, and the
// server refuses the hand-off while it still holds that Turn running (`queueBusy`): it hears of the end a moment after the
// page can, more so on a slow network. The page has already seen the end, so no end comes to wake the queue again; it
// looks again after a wait of its own, and the message goes once the server has the Turn ended too.
const person = 'p-busy', conversation = 'cv-busy';
const queued = { id: 'q-1', key: 'k-1', text: 'Finish the list', at: '2026-12-16T09:00:00Z' };

test('a queued message the server refused because a Turn still ran is handed over again, with no end to wake it (#3535)', async () => {
 localStorage.setItem('gtmworks:queued', JSON.stringify({ person, queues: { [conversation]: { entries: [queued], paused: false } } }));
 const hands: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (String(url) === '/api/conversations' && init?.method === 'POST') {
   const body = JSON.parse(String(init.body)) as Record<string, unknown>;
   hands.push(body);
   // The first hand-off finds the Turn before it still running on the server; the next finds it ended.
   return hands.length === 1 ? Response.json({ error: 'queueBusy' }, { status: 409 }) : Response.json({ run: 'run-2' });
  }
  return Response.json({});
 });
 fakeClock();
 const record = { conversation: { id: conversation, agent_id: 'a-1', agent_name: 'Lead', face: 'c-1' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };
 await render(<><ConversationComposer company="co-1" conversation={record.conversation} record={record} writer asked={() => {}} sending={() => () => false} usage={false}
  turn={{ busy: false, held: false, person }}/></>);
 await untilDrawn(() => hands.length === 1, 'the first hand-off');
 expect(hands[0]).toMatchObject({ message: 'Finish the list', sendKey: 'k-1', idle: true });
 await untilDrawn(() => readQueue(person, conversation).entries[0]?.handing !== true, 'the refusal');
 expect(readQueue(person, conversation).entries.map(entry => entry.text), 'refused, it waits first in line').toEqual(['Finish the list']);

 // No Turn's end comes: the queue looks again after its wait, and the message goes.
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => hands.length === 2, 'the hand-off asked again');
 expect(hands[1]).toMatchObject({ message: 'Finish the list', sendKey: 'k-1', idle: true });
 await untilDrawn(() => readQueue(person, conversation).entries.length === 0, 'the message taken');
});

// #3903: an Administrator and the Conversation's own person may write to the main Agent at one time. A page that has not yet
// heard that the other's reply runs sends its message; the server does not take it, and it waits in the queue above the
// box as one sent a moment later would, with nothing for its person to press.
test('a message the server does not take because another person\'s reply runs waits in the queue and goes after it', async () => {
 const sends: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (String(url) === '/api/conversations' && init?.method === 'POST') {
   sends.push(JSON.parse(String(init.body)) as Record<string, unknown>);
   return sends.length === 1 ? Response.json({ error: 'conversationOthersTurn' }, { status: 409 }) : sends.length === 2 ? Response.json({ error: 'queueBusy' }, { status: 409 }) : Response.json({ run: 'run-3' });
  }
  return Response.json({});
 });
 fakeClock();
 const record = { conversation: { id: conversation, agent_id: 'a-1', agent_name: 'Lead', face: 'c-1' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };
 const page = await render(<><ConversationComposer company="co-1" conversation={record.conversation} record={record} writer asked={() => {}} sending={() => () => false} usage={false}
  turn={{ busy: false, held: false, person }}/></>);
 await page.getByRole('textbox').fill('Add the May numbers');
 await page.getByRole('button', { name: 'Send', exact: true }).click();
 await untilDrawn(() => sends.length === 2, 'the hand-off');
 await untilDrawn(() => readQueue(person, conversation).entries[0]?.handing !== true, 'the refusal');
 expect(readQueue(person, conversation).entries.map(entry => entry.text)).toEqual(['Add the May numbers']);
 expect(document.querySelector('.composer-error'), 'nothing is refused on the page').toBeNull();
 expect(page.getByRole('textbox').element()).toHaveValue('');
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => readQueue(person, conversation).entries.length === 0, 'the message taken');
 expect(sends.map(send => [send.sendKey === sends[0].sendKey, send.idle ?? false])).toEqual([[true, false], [true, true], [true, true]]);
});

// #5389: Stop holds back what waited then, not what its person writes next: with nothing running it goes at once.
test('a message written after a Stop goes at once, and the queue the Stop paused stays as it is', async () => {
 localStorage.setItem('gtmworks:queued', JSON.stringify({ person, queues: { [conversation]: { entries: [queued], paused: true } } }));
 const sends: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (String(url) === '/api/conversations' && init?.method === 'POST') { sends.push(JSON.parse(String(init.body)) as Record<string, unknown>); return Response.json({ run: `run-${sends.length}` }); }
  return Response.json({});
 });
 fakeClock();
 const record = { conversation: { id: conversation, agent_id: 'a-1', agent_name: 'Lead', face: 'c-1' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };
 const page = await render(<><ConversationComposer company="co-1" conversation={record.conversation} record={record} writer asked={() => {}} sending={() => () => false} usage={false}
  turn={{ busy: false, held: false, person }}/></>);
 await page.getByRole('textbox').fill('Leave November out');
 await page.getByRole('button', { name: 'Send', exact: true }).click();
 await untilDrawn(() => sends.length === 1, 'the message sent');
 expect(sends[0]).toMatchObject({ message: 'Leave November out' });
 await untilDrawn(() => readQueue(person, conversation).entries.length === 1, 'the message taken');
 await vi.advanceTimersByTimeAsync(5000);
 expect(sends.length, 'the paused message waits for Resume').toBe(1);
 expect(readQueue(person, conversation)).toMatchObject({ paused: true, entries: [{ text: 'Finish the list' }] });
});
