import { afterEach, expect, test, vi, onTestFinished } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ComposerPlaceProvider } from '@/app/conversation-composer';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationMessage } from '@/lib/conversations';
import { fakeClock, untilDrawn } from './fake-clock';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

// #4214: what a Team chat says when its reads and sends go wrong: a send whose answer is lost, a chat that can no longer be
// read, a refused send after an unanswered one, and answers that come late. The server is a script of answers.
const at = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const person = (id: number, body: string, minutes = 1): ConversationMessage => ({ id, author: 'person', author_name: 'Laila', body, created_at: at(minutes) });
const agent = (id: number, body: string, minutes = 1): ConversationMessage => ({ id, author: 'agent', author_name: 'Mona', body, created_at: at(minutes) });
type Page = { messages: ConversationMessage[]; writing?: boolean; failedMessage?: number | null; more?: boolean };
const page = ({ messages, writing = false, failedMessage = null, more = false }: Page) => Response.json({ messages, writing, failedMessage, more, nextOffset: messages.length });
function server({ read, send, older }: { read: () => Response | Promise<Response>; send?: (body: Record<string, unknown>) => Response | Promise<Response>; older?: () => Response }) {
 const sent: Record<string, unknown>[] = []; const reads = { count: 0 };
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/team-chat-live')) return new Promise<Response>(() => {});
  if (!String(url).startsWith('/api/team-chat')) return Response.json({});
  if (init?.method === 'POST') { const body = JSON.parse(String(init.body)) as Record<string, unknown>; sent.push(body); return send!(body); }
  if (String(url).includes('offset=')) return older!();
  reads.count += 1; return read();
 }));
 return { sent, reads };
}
const shown = (messages: ConversationMessage[], { writing = false, more = false } = {}) => render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
 <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={writing} more={more} nextOffset={messages.length}
  record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
const seen = () => document.body.textContent ?? '';
const write = async (screen: Awaited<ReturnType<typeof shown>>, words: string) => { await userEvent.fill(screen.getByRole('textbox', { name: 'Message' }), words); await userEvent.keyboard('{Enter}'); };
const lost = () => { throw new TypeError('Failed to fetch'); };

test('a send whose answer was lost is asked again under its key, and is one message, never "not sent"', async () => {
 let held: ConversationMessage[] = []; let tries = 0;
 const { sent } = server({ read: () => page({ messages: held }), send: () => { tries += 1; if (tries === 1) { held = [person(1, 'Plan the launch')]; return lost(); } return Response.json({ state: 'started', run: 'run-1' }, { status: 202 }); } });
 const screen = await shown([]);
 await write(screen, 'Plan the launch');
 await expect.poll(() => sent.length, { timeout: 5000 }).toBe(2);
 expect(sent[1].sendKey).toBe(sent[0].sendKey);
 await expect.poll(() => (screen.getByRole('textbox', { name: 'Message' }).element() as HTMLTextAreaElement).value).toBe('');
 expect(screen.container.querySelector('.composer-error')).toBeNull();
});

test('a send no answer ever comes to says it may have been sent, and keeps its words', async () => {
 server({ read: () => page({ messages: [] }), send: lost });
 const screen = await shown([]);
 await write(screen, 'Plan the launch');
 await expect.poll(() => screen.container.querySelector('.composer-error')?.textContent, { timeout: 5000 }).toContain('This message may have been sent already.');
 expect((screen.getByRole('textbox', { name: 'Message' }).element() as HTMLTextAreaElement).value).toBe('Plan the launch');
});

test('a send off the network was not sent, and says so at once (#4240)', async () => {
 const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); onTestFinished(() => online.mockRestore());
 const { sent } = server({ read: () => page({ messages: [] }), send: lost });
 const screen = await shown([]);
 await write(screen, 'Plan the launch');
 await expect.poll(() => screen.container.querySelector('.composer-error')?.textContent).toContain('The message was not sent. Try again.');
 expect(sent).toHaveLength(1);
});

test('a chat that can no longer be read says so in place of "writing", and reads on once it can', async () => {
 let down = false; const messages = [person(1, 'Plan the launch')];
 const { reads } = server({ read: () => down ? Response.json({ error: 'teamChatUnread' }, { status: 503 }) : page({ messages, writing: true }) });
 fakeClock();
 const screen = await shown(messages, { writing: true });
 await vi.advanceTimersByTimeAsync(10);
 await untilDrawn(() => reads.count >= 1 && !!screen.container.querySelector('.team-work'), 'the Agent writing');
 down = true; const before = reads.count;
 await vi.waitUntil(() => seen().includes('could not be read'), { interval: 1000, timeout: 30000 });
 await untilDrawn(() => seen().includes('The team chat could not be read.'), 'the chat saying it cannot be read');
 expect(reads.count - before, 'one failed read says nothing yet').toBeGreaterThanOrEqual(3);
 expect(screen.container.querySelector('.team-work'), 'nobody can say the Agent is writing').toBeNull();
 expect(screen.container.querySelector('.composer__send.is-stop')).toBeNull();
 expect(seen(), 'what was read stays').toContain('Plan the launch');
 down = false;
 (screen.getByRole('button', { name: 'Try again' }).element() as HTMLButtonElement).click();
 await untilDrawn(() => !seen().includes('could not be read'), 'the line gone');
});

test('a refused send leaves the turn before it as not answered, with nobody writing', async () => {
 const messages = [agent(1, 'Here is the plan')]; let ended = false; let told = false;
 // The read that names the Run says it ended with no reply; one that names none only guesses, by the message's age.
 server({ read: () => { if (!ended) return page({ messages, writing: true }); const first = !told; told = true; return page({ messages: [...messages, person(2, 'And the budget')], writing: !first, failedMessage: first ? 2 : null }); },
  send: body => body.message === 'And the budget' ? Response.json({ state: 'started', run: 'run-2' }, { status: 202 }) : Response.json({ error: 'teamChatFailed' }, { status: 502 }) });
 const screen = await shown(messages);
 await write(screen, 'And the budget');
 await expect.poll(() => screen.container.querySelector('.composer__input')?.getAttribute('aria-busy')).toBe('false');
 ended = true;
 await expect.poll(seen, { timeout: 8000 }).toContain('did not answer this turn');
 await write(screen, 'A third one');
 await expect.poll(() => screen.container.querySelector('.composer-error')?.textContent).toContain('The message was not sent.');
 expect(seen()).toContain('did not answer this turn');
 await expect.poll(() => screen.container.querySelector('.team-work'), { timeout: 5000 }).toBeNull();
 // Nor is it taken for open again by the next reads.
 await new Promise(resolve => setTimeout(resolve, 6000));
 expect(screen.container.querySelector('.team-work')).toBeNull();
}, 30000);

test('"Load earlier messages" goes for good once the whole history is read', async () => {
 const newest = [person(50, 'Newest question', 2), agent(51, 'Newest answer')];
 const { reads } = server({ read: () => page({ messages: newest, more: true }), older: () => Response.json({ messages: [person(1, 'The very first')], more: false, nextOffset: 3 }) });
 fakeClock();
 const screen = await shown(newest, { more: true });
 (screen.getByRole('button', { name: 'Load earlier messages' }).element() as HTMLButtonElement).click();
 await untilDrawn(() => seen().includes('The very first'), 'the first message');
 const before = reads.count;
 await vi.waitUntil(() => reads.count >= before + 2, { interval: 1000, timeout: 30000 });
 await untilDrawn(() => seen().includes('The very first'), 'the history kept');
 expect(screen.container.textContent).not.toContain('Load earlier messages');
});

test('a read asked before one already drawn changes nothing when it answers late', async () => {
 const old = [person(1, 'Plan the launch', 3)]; const now = [...old, agent(2, 'Here is the plan', 2)];
 let slow = (_: Response) => { void _; }; let calls = 0;
 server({ read: () => { calls += 1; return calls === 1 ? new Promise<Response>(resolve => { slow = resolve; }) : page({ messages: now }); },
  send: () => Response.json({ error: 'teamChatFailed' }, { status: 502 }) });
 vi.stubGlobal('fetch', ((inner: typeof fetch) => (url: string, init?: RequestInit) => String(url) === '/api/team-chat-stop' ? Promise.resolve(Response.json({ state: 'stopped' })) : inner(url, init))(fetch));
 const screen = await shown(old, { writing: true });
 await expect.poll(() => calls).toBe(1);
 // A Stop reads the chat again at once, while the first poll is still out.
 await userEvent.click(screen.getByRole('button', { name: /^Stop/ }));
 await expect.poll(seen).toContain('Here is the plan');
 slow(page({ messages: [person(0, 'Older still', 9), ...old] }));
 await new Promise(resolve => setTimeout(resolve, 100));
 const drawn = [...screen.container.querySelectorAll('.msg')].map(row => row.textContent);
 expect(drawn.at(-1)).toContain('Here is the plan');
 expect(seen()).not.toContain('Older still');
});
