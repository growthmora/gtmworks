import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { ComposerPlaceProvider } from '@/app/composer-place';
import { ConversationTurns } from '@/app/conversation-thread';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { addCommandNote, notePlace } from '@/lib/command-notes';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// What is sent while an Agent writes stands under the reply being written, where the person looks, and never over it.
const at = () => new Date().toISOString();
const person = (id: number, body: string, more: Partial<ConversationMessage> = {}): ConversationMessage => ({ id, author: 'person', author_name: 'Laila', body, created_at: at(), ...more });
const agent = (id: number, body: string): ConversationMessage => ({ id, author: 'agent', author_name: 'Mona', body, created_at: at() });
const waits = 'It’ll read this after the current reply';
/** The thread from top to bottom: each turn by the first of `words` in it, the live one in brackets, and one that waits marked. */
const thread = (container: HTMLElement, words: string[]) => [...container.querySelectorAll<HTMLElement>('ol.turns > li')].map(turn => {
 const text = turn.textContent ?? ''; const said = words.find(word => text.includes(word)) ?? text;
 return `${turn.hasAttribute('data-live') ? `[${said}]` : said}${text.includes(waits) ? ' (waits)' : ''}`;
});

test('a command\'s line that comes while a Turn runs stands under its reply, live and stored, and one that came before it over it', async () => {
 const conversation = { id: 'cv-below', agent_id: null, agent_name: 'Mona', face: 'c-2' };
 const show = (messages: ConversationMessage[], reply: string) => <div className="gw chat"><ConversationTurns slug="pq-learning" company="co-1" writer={false} asked={() => {}}
  record={{ conversation, messages, usage: { input: 0, output: 0 }, pending: !!reply, failed: false, working: null, canStop: false }} live={{ view: reply ? { run: 'r-1', steps: [], now: null } : null, reply, working: !!reply }}/></div>;
 const note = (output: string, messages: ConversationMessage[], running: boolean) => addCommandNote(conversation.id, { name: '/btw', output, ...notePlace(messages, running) });
 const words = ['Earlier', 'Before it', 'Ask one', 'First reply', 'During it', 'Waiting one', 'Ask two', 'Second reply'];
 const past = [agent(1, 'Earlier')];
 note('Before it', past, false);
 // The message the Turn answers is on its way, under an id of the page's own; another waits behind the Turn.
 const live = [...past, person(-1, 'Ask one', { kind: 'sending' }), person(-2, 'Waiting one', { kind: 'sending', behind: true })];
 const { container, rerender } = await render(show(live, 'First reply'));
 expect(thread(container, words)).toEqual(['Earlier', 'Before it', 'Ask one', '[First reply]', 'Waiting one (waits)']);
 note('During it', live, true);
 await expect.poll(() => thread(container, words)).toEqual(['Earlier', 'Before it', 'Ask one', '[First reply]', 'During it', 'Waiting one (waits)']);
 // Stored, the message has another id, and the reply is one of several rows: the line stays under them, and over the next message.
 const stored = [...past, person(2, 'Ask one'), person(3, 'Ask one, steered', { steer: true }), agent(4, 'First reply')];
 await rerender(show(stored, ''));
 expect(thread(container, ['Ask one, steered', ...words])).toEqual(['Earlier', 'Before it', 'Ask one', 'Ask one, steered', 'First reply', 'During it']);
 await rerender(show([...stored, person(5, 'Ask two')], 'Second reply'));
 expect(thread(container, ['Ask one, steered', ...words])).toEqual(['Earlier', 'Before it', 'Ask one', 'Ask one, steered', 'First reply', 'During it', 'Ask two', '[Second reply]']);
});

test('Team chat messages sent while the Agent writes wait under its reply, each over its own once its Turn begins, after a reload too', async () => {
 const first = [person(1, 'Plan the week')];
 let messages = first; let writing = true; let stream!: ReadableStreamDefaultController<Uint8Array>; let runs = 0;
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: controller => { stream = controller; } }));
  if (url === '/api/team-chat' && init?.method === 'POST') return Response.json({ state: 'started', run: `run-${++runs}` }, { status: 202 });
  if (url.startsWith('/api/team-chat')) return Response.json({ messages, writing, failedMessage: null, more: false, runEnd: null, nextOffset: messages.length });
  return Response.json({});
 }));
 const live = (...sent: unknown[]) => stream.enqueue(new TextEncoder().encode(sent.map(line => `${JSON.stringify(line)}\n`).join('')));
 const chat = () => <div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="pq-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing more={false} nextOffset={messages.length}
   record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>;
 let screen = await render(chat());
 const words = ['Plan the week', 'The week', 'The budget', 'And the posts', 'And the venue'];
 const drawn = () => thread(screen.container, words);
 const send = async (text: string) => { await screen.getByRole('textbox', { name: 'Message' }).fill(text); await screen.getByRole('button', { name: 'Send', exact: true }).click(); };
 await vi.waitUntil(() => !!stream);
 live({ run: 'a', steps: [], now: null, began: Date.now() }, { delta: 'The week' });
 await expect.poll(drawn).toEqual(['Plan the week', '[The week]']);
 await send('The budget'); await send('And the posts');
 await expect.poll(drawn).toEqual(['Plan the week', '[The week]', 'The budget (waits)', 'And the posts (waits)']);

 // The page opened again in the middle draws the same.
 await screen.unmount(); stream = undefined!; screen = await render(chat());
 await vi.waitUntil(() => !!stream);
 live({ run: 'a', steps: [], now: null, began: Date.now() }, { delta: 'The week' });
 await expect.poll(drawn).toEqual(['Plan the week', '[The week]', 'The budget (waits)', 'And the posts (waits)']);

 // The next Turn's first line comes before any read holds its message: "The budget" is over it all the same.
 messages = [...first, agent(2, 'The week')];
 live({ end: 'ended', run: 'a' }, { run: 'b', steps: [], now: null, began: Date.now() }, { delta: 'About 400' });
 await expect.poll(drawn).toEqual(['Plan the week', 'The week', 'The budget', expect.stringMatching(/^\[.*About 400.*\]$/), 'And the posts (waits)']);
 // One sent during it goes last, and once a read holds "And the posts" as its Turn begins, only that one still waits.
 await send('And the venue');
 await expect.poll(() => drawn().at(-1)).toBe('And the venue (waits)');
 messages = [...messages, person(3, 'The budget'), agent(4, 'About 400'), person(5, 'And the posts')];
 live({ end: 'ended', run: 'b' }, { run: 'c', steps: [], now: null, began: Date.now() }, { delta: 'Three posts' });
 await expect.poll(drawn).toEqual(['Plan the week', 'The week', 'The budget', expect.stringContaining('About 400'), 'And the posts', expect.stringMatching(/^\[.*Three posts.*\]$/), 'And the venue (waits)']);
 writing = false;
});

test('a Team chat message sent while nobody is answered stands over its reply from the first word', async () => {
 let stream!: ReadableStreamDefaultController<Uint8Array>;
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: controller => { stream = controller; } }));
  if (url === '/api/team-chat' && init?.method === 'POST') return Response.json({ state: 'started', run: 'run-1' }, { status: 202 });
  if (url.startsWith('/api/team-chat')) return Response.json({ messages: [], writing: false, failedMessage: null, more: false, runEnd: null, nextOffset: 0 });
  return Response.json({});
 }));
 const screen = await render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="pq-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={false} more={false} nextOffset={0}
   record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
 await vi.waitUntil(() => !!stream);
 for (const text of ['Plan the week', 'And the budget']) { await screen.getByRole('textbox', { name: 'Message' }).fill(text); await screen.getByRole('button', { name: 'Send', exact: true }).click(); }
 stream.enqueue(new TextEncoder().encode(`${JSON.stringify({ run: 'a', steps: [], now: null, began: Date.now() })}\n${JSON.stringify({ delta: 'The week' })}\n`));
 // Two sent at once: the first is answered, the second waits.
 await expect.poll(() => thread(screen.container, ['Plan the week', 'And the budget', 'The week'])).toEqual(['Plan the week', '[The week]', 'And the budget (waits)']);
});
