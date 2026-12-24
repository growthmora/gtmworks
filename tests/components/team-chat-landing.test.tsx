import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #4775: a Team chat reply read word by word blinked as it ended, as its stored copy rose in from nothing where the live words
// stood. The stored copy is drawn as it stands; a reply no live words stood for still rises in.
const at = () => new Date().toISOString();
const person = (id: number, body: string): ConversationMessage => ({ id, author: 'person', author_name: 'Laila', body, created_at: at() });
const agent = (id: number, body: string): ConversationMessage => ({ id, author: 'agent', author_name: 'Mona', body, created_at: at() });

/** The Team chat's page over a live read the test writes and a session the test holds. */
async function open(first: ConversationMessage[]) {
 let messages = first; let writing = true; let stream!: ReadableStreamDefaultController<Uint8Array>;
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: controller => { stream = controller; } }));
  if (url.startsWith('/api/team-chat')) return Response.json({ messages, writing, failedMessage: null, more: false, runEnd: null, nextOffset: messages.length });
  return Response.json({});
 }));
 const screen = await render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
  <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing more={false} nextOffset={first.length}
   record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages: first, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
 await vi.waitUntil(() => !!stream);
 // Every reply that rose in at any moment, not only as the page ends up: the older one's class could come back later.
 const rose = new Set<string>();
 const note = () => { for (const turn of screen.container.querySelectorAll('.turn--agent.msg-in')) rose.add(turn.querySelector('.bubble')?.textContent ?? ''); };
 const watch = new MutationObserver(note); watch.observe(screen.container, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
 return {
  screen, rose: () => { note(); return [...rose]; },
  // Lines sent together come in one chunk, as a busy server sends a Turn's end with the next Turn's first lines.
  live: (...sent: unknown[]) => stream.enqueue(new TextEncoder().encode(sent.map(line => `${JSON.stringify(line)}\n`).join(''))),
  holds: (next: ConversationMessage[], stillWriting = false) => { messages = next; writing = stillWriting; },
  liveTurn: () => screen.container.querySelector('li[data-live]'),
 };
}

test('a reply read word by word is drawn as it stands when its Turn ends, and stays still as the next one lands', async () => {
 const asked = [person(1, 'Plan the launch')];
 const chat = await open(asked);
 chat.live({ run: 'a', steps: [], now: null }, { delta: 'Here is ' }, { delta: 'the plan' });
 await expect.poll(() => chat.liveTurn()?.textContent).toContain('Here is the plan');
 // The Turn queued behind it begins on the same chunk as its end.
 const first = [...asked, agent(2, 'Here is the plan'), person(3, 'And the budget')];
 chat.holds(first, true);
 chat.live({ end: 'ended', run: 'a' }, { run: 'b', steps: [], now: null }, { delta: 'The budget is split' });
 await expect.poll(() => chat.liveTurn()?.textContent).toContain('The budget is split');
 await expect.element(chat.screen.getByText('Here is the plan')).toBeVisible();
 expect(chat.rose(), 'the first reply took its live words\' place').toEqual([]);
 chat.holds([...first, agent(4, 'The budget is split')]);
 chat.live({ end: 'ended', run: 'b' });
 await expect.poll(chat.liveTurn).toBeNull();
 await expect.element(chat.screen.getByText('The budget is split')).toBeVisible();
 expect(chat.rose(), 'nor does either rise once the second landed').toEqual([]);
});

test('a reply no live words stood for rises in as it lands', async () => {
 const asked = [person(1, 'Plan the launch')];
 const chat = await open(asked);
 // The Turn is followed, but not a word of its reply was read before its end.
 chat.live({ run: 'a', steps: [], now: null });
 await expect.poll(chat.liveTurn).not.toBeNull();
 chat.holds([...asked, agent(2, 'Here is the plan')]);
 chat.live({ end: 'ended', run: 'a' });
 await expect.element(chat.screen.getByText('Here is the plan')).toBeVisible();
 expect(chat.rose()).toEqual(['Here is the plan']);
});

test('a Routine\'s result stored just after a reply read word by word rises in, and the reply stays still', async () => {
 const asked = [person(1, 'Plan the launch')];
 const chat = await open(asked);
 chat.live({ run: 'a', steps: [], now: null }, { delta: 'Here is the plan' });
 await expect.poll(() => chat.liveTurn()?.textContent).toContain('Here is the plan');
 chat.holds([...asked, agent(2, 'Here is the plan'), { ...agent(3, 'Two new leads today'), kind: 'routine' }]);
 chat.live({ end: 'ended', run: 'a' });
 await expect.element(chat.screen.getByText('Two new leads today')).toBeVisible();
 expect(chat.rose()).toEqual(['Two new leads today']);
});
