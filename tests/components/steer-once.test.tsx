import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ConversationComposer } from '@/app/conversation/composer';
import { readQueue } from '@/app/conversation/queue-store';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-steer', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

// #4235: a queued message steered into the running Turn stays kept until the Agent took it.
const person = 'p-steer', conversation = 'cv-steer';
const queued = { id: 'q-1', key: 'k-1', text: 'Make it shorter', at: '2026-12-16T09:00:00Z' };
const record = { conversation: { id: conversation, agent_id: 'a-1', agent_name: 'Lead', face: 'c-1' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };
async function steered() {
 localStorage.setItem('gtmworks:queued', JSON.stringify({ person, queues: { [conversation]: { entries: [queued], paused: false } } }));
 vi.stubGlobal('fetch', async () => Response.json({}));
 let answer: (failure: string | null) => void = () => {};
 const steer = vi.fn((_text: string, _key?: string) => new Promise<string | null>(resolve => { answer = resolve; }));
 const screen = await render(<ConversationComposer company="co-1" conversation={record.conversation} record={record} writer asked={() => {}} sending={() => () => false} usage={false}
  steer={{ stop: async () => null, steer }} turn={{ busy: true, held: false, person }}/>);
 await userEvent.click(screen.getByText('1 queued'));
 await userEvent.click(screen.getByRole('button', { name: 'More for queued message 1' }));
 await userEvent.click(screen.getByRole('menuitem', { name: /Steer with this/ }));
 await expect.poll(() => steer.mock.calls).toEqual([['Make it shorter', 'k-1']]);
 return { answered: (failure: string | null) => answer(failure) };
}
const kept = () => readQueue(person, conversation).entries.map(({ text, handing, doubt }) => ({ text, handing, doubt }));

test('it is kept, on its way, until the Agent took it, and leaves the queue then', async () => {
 const { answered } = await steered();
 // A page closed here finds it again.
 expect(kept()).toEqual([{ text: 'Make it shorter', handing: true, doubt: undefined }]);
 answered(null);
 await expect.poll(kept).toEqual([]);
});

test('refused, it is back in the queue', async () => {
 const refused = await steered();
 refused.answered('steerNotRunning');
 await expect.poll(kept).toEqual([{ text: 'Make it shorter', handing: undefined, doubt: undefined }]);
});

test('with no answer it is "Maybe sent", never handed on as the next message', async () => {
 const lost = await steered();
 lost.answered('steerMaybeSent');
 await expect.poll(kept).toEqual([{ text: 'Make it shorter', handing: undefined, doubt: true }]);
});
