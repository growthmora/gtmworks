import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ConversationComposer } from '@/app/conversation/composer';
import { LanguageProvider } from '@/lib/i18n-client';
import { readQueue } from '@/app/conversation/queue-store';
import { untilDrawn } from './fake-clock';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/conversations/cv-key', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

// #3696: a message whose send answer was lost may have started its Turn on the Engine, so the same message sent again goes
// with its first key, which the server answers with the Turn it started (lib/conversation-start.mjs). Sent again while
// that Turn still runs on the page (its end not yet come, as on a slow network), it waits in the queue above the box: the
// queue hands it over under that same key, never one of its own, so the Engine runs it once. A spoken message said again
// in a live voice conversation goes this way too (app/conversation-composer.tsx sendSpoken).
const person = 'p-key', conversation = 'cv-key';
const record = { conversation: { id: conversation, agent_id: 'a-1', agent_name: 'Lead', face: 'c-1' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };
const composer = (busy: boolean) => <LanguageProvider language="en"><ConversationComposer company="co-1" conversation={record.conversation} record={record} writer asked={() => {}} sending={() => () => false} usage={false}
 turn={{ busy, held: false, person }}/></LanguageProvider>;

test('a message whose answer was lost, sent again while a Turn runs, is queued and handed over under its first key (#3696)', async () => {
 const sends: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (String(url) === '/api/conversations' && init?.method === 'POST') {
   sends.push(JSON.parse(String(init.body)) as Record<string, unknown>);
   // The first send reaches the server, which starts its Turn, and its answer is lost on the way back.
   if (sends.length === 1) throw new TypeError('Failed to fetch');
   return Response.json({ run: 'run-1', again: true });
  }
  return Response.json({});
 });
 const screen = await render(composer(false));
 const box = screen.getByPlaceholder('Write to Lead…');
 await box.fill('Plan the launch');
 await userEvent.keyboard('{Enter}');
 await untilDrawn(() => sends.length === 1, 'the first send');
 // Not sent, as far as the page knows: the words stay in the box.
 await expect.element(box).toHaveValue('Plan the launch');
 const first = sends[0].sendKey;

 // The Turn the Engine started for it now runs on the page: the same words sent again wait in the queue.
 await screen.rerender(composer(true));
 await userEvent.click(box);
 await userEvent.keyboard('{Enter}');
 await untilDrawn(() => readQueue(person, conversation).entries.length === 1, 'the message queued');
 expect(readQueue(person, conversation).entries[0]).toMatchObject({ text: 'Plan the launch', key: first });
 expect(sends, 'queued, nothing more is sent while the Turn runs').toHaveLength(1);

 // The Turn ends: the queue hands it over under its first key, which the server answers with that Turn.
 await screen.rerender(composer(false));
 await untilDrawn(() => sends.length === 2, 'the hand-off');
 expect(sends[1]).toMatchObject({ message: 'Plan the launch', sendKey: first, idle: true });
 await untilDrawn(() => readQueue(person, conversation).entries.length === 0, 'the message taken');
});
