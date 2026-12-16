import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ConversationComposer } from '@/app/conversation/composer';
import { LanguageProvider } from '@/lib/i18n-client';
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
 await render(<LanguageProvider language="en"><ConversationComposer company="co-1" conversation={record.conversation} record={record} writer asked={() => {}} sending={() => () => false} usage={false}
  turn={{ busy: false, held: false, person }}/></LanguageProvider>);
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
