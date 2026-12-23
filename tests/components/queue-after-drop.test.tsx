import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ConversationComposer } from '@/app/conversation/composer';
import { changeQueue, queueActs, readQueue } from '@/app/conversation/queue-store';
import { fakeClock, untilDrawn } from './fake-clock';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-drop', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

// #4175: the network drops as the Turn before a queued message ends. The hand-off gets no answer, and no Turn's end comes to
// wake the queue, so it looks again by itself: after a wait, and at once when the browser is back on its network.
const person = 'p-drop', conversation = 'cv-drop';
const queued = { id: 'q-1', key: 'k-1', text: 'Finish the list', at: '2026-12-16T09:00:00Z' };
const waiting = () => localStorage.setItem('gtmworks:queued', JSON.stringify({ person, queues: { [conversation]: { entries: [queued], paused: false } } }));
const record = { conversation: { id: conversation, agent_id: 'a-1', agent_name: 'Lead', face: 'c-1' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };
const shown = () => render(<ConversationComposer company="co-1" conversation={record.conversation} record={record} writer asked={() => {}} sending={() => () => false} usage={false}
 turn={{ busy: false, held: false, person }}/>);
// The server answers the first `lost` hand-offs with nothing at all, then as it does one it took before.
function handedTo(lost: number) {
 const hands: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (String(url) !== '/api/conversations' || init?.method !== 'POST') return Response.json({});
  hands.push(JSON.parse(String(init.body)) as Record<string, unknown>);
  if (hands.length <= lost) throw new TypeError('Failed to fetch');
  return Response.json({ run: 'run-2', again: true });
 });
 return hands;
}

test('a queued message whose hand-off got no answer is asked again after a wait, under its key, until the server answers', async () => {
 waiting(); const hands = handedTo(2); fakeClock();
 await shown();
 await untilDrawn(() => hands.length === 1, 'the first hand-off');
 await untilDrawn(() => readQueue(person, conversation).entries[0]?.unsure === true, 'no answer');
 await vi.advanceTimersByTimeAsync(1000);
 await untilDrawn(() => hands.length === 2, 'asked again');
 await untilDrawn(() => readQueue(person, conversation).entries[0]?.unsure === true, 'no answer again');
 await vi.advanceTimersByTimeAsync(2000);
 await untilDrawn(() => hands.length === 3, 'asked a third time');
 expect(hands.map(body => [body.sendKey, body.again])).toEqual([['k-1', undefined], ['k-1', true], ['k-1', true]]);
 await untilDrawn(() => readQueue(person, conversation).entries.length === 0, 'the message taken');
});

test('a browser off its network hands nothing over, and the message goes once, as a first asking, when it is back', async () => {
 waiting(); const hands = handedTo(0);
 const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
 await shown();
 await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
 expect(hands).toEqual([]);
 expect(readQueue(person, conversation).entries).toEqual([queued]);
 online.mockReturnValue(true); window.dispatchEvent(new Event('online'));
 await expect.poll(() => hands.map(body => [body.sendKey, body.again])).toEqual([['k-1', undefined]]);
 await expect.poll(() => readQueue(person, conversation).entries).toEqual([]);
});

test('the closed panel says "Maybe sent" when no message left in it goes on its own', async () => {
 waiting(); changeQueue(person, conversation, queue => queueActs.doubt(queue, 'q-1'));
 handedTo(0);
 const screen = await shown();
 await expect.element(screen.getByText('1 queued')).toBeVisible();
 await expect.element(screen.getByText('Maybe sent')).toBeVisible();
 // One that goes on its own is what the closed panel is about.
 changeQueue(person, conversation, queue => queueActs.pause(queueActs.add(queue, 'And the next one')));
 await expect.element(screen.getByText('2 queued')).toBeVisible();
 await expect.element(screen.getByText('Maybe sent')).not.toBeInTheDocument();
});
