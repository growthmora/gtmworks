import { afterEach, expect, test, vi, onTestFinished } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { ToastHost } from '@/app/toast';
import type { ConversationMessage } from '@/lib/conversations';
import { withMarks } from '@/lib/team-chat-marks.mjs';
import { fakeClock, untilDrawn } from './fake-clock';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #4214: what a Team chat says when its reads and sends go wrong: a send whose answer is lost, a chat that can no longer be
// read, a refused send after an unanswered one, and answers that come late. The server is a script of answers.
const at = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const person = (id: number, body: string, minutes = 1): ConversationMessage => ({ id, author: 'person', author_name: 'Laila', body, created_at: at(minutes) });
const agent = (id: number, body: string, minutes = 1): ConversationMessage => ({ id, author: 'agent', author_name: 'Mona', body, created_at: at(minutes) });
type Page = { messages: ConversationMessage[]; writing?: boolean; failedMessage?: number | null; more?: boolean; runEnd?: { unstored: boolean; cause?: string; resets?: string } | null };
const page = ({ messages, writing = false, failedMessage = null, more = false, runEnd = null }: Page) => Response.json({ messages, writing, failedMessage, more, runEnd, nextOffset: messages.length });
function server({ read, send, older }: { read: (run: string | null) => Response | Promise<Response>; send?: (body: Record<string, unknown>) => Response | Promise<Response>; older?: () => Response }) {
 const sent: Record<string, unknown>[] = []; const reads = { count: 0 };
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (String(url).startsWith('/api/team-chat-live')) return new Promise<Response>(() => {});
  if (!String(url).startsWith('/api/team-chat')) return Response.json({});
  if (init?.method === 'POST') { const body = (init.body instanceof FormData ? Object.fromEntries(init.body) : JSON.parse(String(init.body))) as Record<string, unknown>; sent.push(body); return send!(body); }
  if (String(url).includes('offset=')) return older!();
  reads.count += 1; return read(new URL(String(url), location.origin).searchParams.get('run'));
 }));
 return { sent, reads };
}
const shown = (messages: ConversationMessage[], { writing = false, more = false, owner = false } = {}) => render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner, person: 'p-1' }}>
 <TeamChat slug="pq-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={writing} more={more} nextOffset={messages.length}
  record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider><ToastHost/></div>);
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

test('a message just sent stays under its sender\'s name in a read made before the server kept who wrote it', async () => {
 // The server keeps the writer once the Run names its delivery (lib/team-chat-writer-row.ts): the session holds the message first.
 const unnamed = (id: number, body: string): ConversationMessage => ({ ...person(id, body), author_name: '' });
 let held: ConversationMessage[] = [];
 server({ read: () => page({ messages: held }), send: () => { held = [unnamed(1, 'Another Member\'s'), unnamed(2, 'Plan the launch'), agent(3, 'Planned.')]; return Response.json({ state: 'started', run: 'run-1' }, { status: 202 }); } });
 const screen = await shown([]);
 await write(screen, 'Plan the launch');
 await expect.element(screen.getByText('Planned.')).toBeVisible();
 expect([...screen.container.querySelectorAll('.sender--user')].map(one => one.textContent)).toEqual(['Member', 'Laila']);
});

test('a send no answer ever comes to says it may have been sent, and keeps its words', async () => {
 server({ read: () => page({ messages: [] }), send: lost });
 const screen = await shown([]);
 await write(screen, 'Plan the launch');
 await expect.poll(() => screen.container.querySelector('.composer-error')?.textContent, { timeout: 5000 }).toContain('Maybe sent already.');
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
 await untilDrawn(() => reads.count >= 1 && !!screen.container.querySelector('.activity'), 'the Agent writing');
 down = true; const before = reads.count;
 await vi.waitUntil(() => seen().includes('could not be read'), { interval: 1000, timeout: 30000 });
 await untilDrawn(() => seen().includes('The team chat could not be read.'), 'the chat saying it cannot be read');
 expect(reads.count - before, 'one failed read says nothing yet').toBeGreaterThanOrEqual(3);
 expect(screen.container.querySelector('.activity'), 'nobody can say the Agent is writing').toBeNull();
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
 await expect.poll(() => screen.container.querySelector('.activity'), { message: 'the Agent writing' }).not.toBeNull();
 ended = true;
 await expect.poll(seen, { timeout: 8000 }).toContain('The Agent did not answer');
 await write(screen, 'A third one');
 await expect.poll(() => screen.container.querySelector('.composer-error')?.textContent).toContain('The message was not sent.');
 expect(seen()).toContain('The Agent did not answer');
 await expect.poll(() => screen.container.querySelector('.activity'), { timeout: 5000 }).toBeNull();
 // Nor is it taken for open again by the next reads.
 await new Promise(resolve => setTimeout(resolve, 6000));
 expect(screen.container.querySelector('.activity')).toBeNull();
}, 30000);

test('"Load earlier messages" goes for good once the whole history is read', async () => {
 const newest = [person(50, 'Newest question', 2), agent(51, 'Newest answer')];
 const { reads } = server({ read: () => page({ messages: newest, more: true }), older: () => Response.json({ messages: [person(1, 'The very first')], more: false, nextOffset: 3 }) });
 fakeClock();
 const screen = await shown(newest, { more: true });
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

// #4397: a Run that fails before its model call never stores its message, so the page's own copy is all there is of it.
const started = (run: string) => Response.json({ state: 'started', run }, { status: 202 });
const working = (screen: Awaited<ReturnType<typeof shown>>) => screen.container.querySelector('.activity, .composer__send.is-stop');
const rows = (screen: Awaited<ReturnType<typeof shown>>) => [...screen.container.querySelectorAll('.msg')].map(row => row.textContent ?? '');

test('two messages whose Runs both failed unstored each say so, and nobody is writing', async () => {
 let sends = 0;
 server({ read: run => page({ messages: [], runEnd: run && sends === 2 ? { unstored: true, cause: 'keyRefused' } : null }), send: () => started(`run-${++sends}`) });
 const screen = await shown([], { owner: true });
 await write(screen, 'First words'); await expect.poll(() => sends).toBe(1);
 await write(screen, 'Second words');
 await expect.poll(() => screen.container.querySelectorAll('[data-outcome=key-refused]').length, { timeout: 10000 }).toBe(2);
 await expect.poll(() => working(screen), { timeout: 8000 }).toBeNull();
 expect(rows(screen)[0]).toContain('First words'); expect(rows(screen)[1]).toContain('Second words');
 expect(screen.container.querySelectorAll('[data-outcome=key-refused] a')).toHaveLength(2);
}, 30000);

test('a message never stored keeps its place above a newer one, also when the page is opened again', async () => {
 const before = [agent(1, 'Here is the plan', 5)]; let now = before; let ended = false;
 server({ read: run => page({ messages: now, writing: !run && now.length > 1, runEnd: run && ended ? { unstored: true } : null }), send: () => started('run-1') });
 const first = await shown(before);
 await write(first, 'Lost words'); now = [...before, { ...person(2, 'Newer words', 0), author_name: 'Nour' }]; ended = true;
 const marked = (screen: typeof first) => async () => { await expect.poll(() => rows(screen).length, { timeout: 8000 }).toBe(3); await expect.poll(() => rows(screen)[1]).toContain('The Agent did not answer'); };
 await marked(first)();
 expect(rows(first)[1]).toContain('Lost words'); expect(rows(first)[2]).toContain('Newer words'); expect(rows(first)[2]).not.toContain('did not answer');
 await expect.poll(() => working(first), { message: 'the newer message goes on being answered', timeout: 8000 }).not.toBeNull();
 await first.unmount();
 const again = await shown(now);
 await marked(again)();
 expect(rows(again)[1]).toContain('Lost words');
}, 30000);

test('a reload before the Run was read as ended still follows it, and one whose message is stored lets the copy go', async () => {
 let read = (_: string | null): Response => { void _; return page({ messages: [], writing: true }); }; let runs = 0;
 server({ read: run => read(run), send: () => started(`run-${++runs}`) });
 const first = await shown([]);
 await write(first, 'Lost words'); await expect.poll(() => sessionStorage.length).toBe(1);
 await first.unmount();
 read = run => page({ messages: [], runEnd: run === 'run-1' ? { unstored: true, cause: 'noModel' } : null });
 const again = await shown([]);
 await expect.poll(() => rows(again)[0], { timeout: 8000 }).toContain('Ask an Administrator');
 // The same words again are one message, and the session's copy takes the page's place.
 read = run => page({ messages: [person(9, 'Lost words', 0), agent(10, 'Answered', 0)], runEnd: run ? { unstored: false } : null });
 await write(again, 'Lost words');
 await expect.poll(() => rows(again).at(-1), { timeout: 8000 }).toContain('Answered');
 expect(rows(again)).toHaveLength(2); await expect.poll(() => sessionStorage.length).toBe(0);
}, 30000);

test('a reload that finds the message stored already draws it once, before any read answers', async () => {
 let read = (): Response | Promise<Response> => page({ messages: [], writing: true });
 server({ read: () => read(), send: () => started('run-1') });
 const first = await shown([]);
 await write(first, 'Plan the launch'); await expect.poll(() => sessionStorage.length).toBe(1);
 await first.unmount();
 let answer: (response: Response) => void = () => {}; const held = new Promise<Response>(resolve => { answer = resolve; }); let asked = 0;
 read = () => { asked += 1; return held; };
 const messages = [person(1, 'Plan the launch', 0), agent(2, 'Here is the plan', 0)];
 const again = await shown(messages);
 await expect.poll(() => asked).toBeGreaterThan(0);
 expect(rows(again)).toHaveLength(2);
 answer(page({ messages, runEnd: { unstored: false } }));
 await expect.poll(() => sessionStorage.length).toBe(0);
 expect(rows(again)).toHaveLength(2);
}, 20000);

test('a Run that could not be read says nothing of its message', async () => {
 const { reads } = server({ read: () => page({ messages: [], writing: false, runEnd: null }), send: () => started('run-1') });
 const screen = await shown([]);
 await write(screen, 'Still on its way'); const before = reads.count;
 await expect.poll(() => reads.count, { timeout: 10000 }).toBeGreaterThan(before + 2);
 expect(screen.container.querySelector('.msg [role=alert]')).toBeNull();
 expect(working(screen)).not.toBeNull();
}, 20000);

test('a message never stored after an unanswered one leaves nobody writing, though the older one is the newest stored', async () => {
 const messages = [person(1, 'Out of credit', 1)]; let runs = 0;
 // A read that names no Run guesses by the newest message's age that the Agent is writing.
 server({ read: run => run === 'run-1' ? page({ messages, failedMessage: 1, runEnd: { unstored: false, cause: 'noCredit' } }) : run === 'run-2' ? page({ messages, runEnd: { unstored: true, cause: 'noCredit' } }) : page({ messages, writing: runs > 0 }),
  send: () => started(`run-${++runs}`) });
 const screen = await shown([]);
 await write(screen, 'Out of credit');
 await expect.poll(() => rows(screen)[0], { timeout: 8000 }).toContain('has no credit left');
 await write(screen, 'Still out');
 await expect.poll(() => rows(screen)[1], { timeout: 8000 }).toContain('has no credit left');
 await expect.poll(() => working(screen), { timeout: 8000 }).toBeNull();
 await new Promise(resolve => setTimeout(resolve, 6000));
 expect(working(screen)).toBeNull();
 // Nor on the page opened again, which the server drew by the same guess.
 await screen.unmount();
 const again = await shown(messages, { writing: true });
 await expect.poll(() => rows(again)[1]).toContain('has no credit left');
 await expect.poll(() => working(again), { timeout: 8000 }).toBeNull();
}, 40000);

test('a message never stored stays under the one sent just before it, and a refused try again leaves it marked', async () => {
 let messages: ConversationMessage[] = []; let sends = 0; let refused = false;
 server({ read: run => page({ messages, writing: run === 'run-1', runEnd: run === 'run-2' ? { unstored: true, cause: 'keyRefused' } : null }),
  send: () => refused ? Response.json({ error: 'teamChatFailed' }, { status: 502 }) : started(`run-${++sends}`) });
 const screen = await shown([]);
 await write(screen, 'Sent first'); await expect.poll(() => sends).toBe(1);
 await write(screen, 'Sent second'); await expect.poll(() => sends).toBe(2);
 messages = [person(1, 'Sent first', 0), agent(2, 'First answer', 0)];
 await expect.poll(() => rows(screen).at(-1), { timeout: 8000 }).toContain('refused the company');
 expect(rows(screen).map(row => ['Sent first', 'First answer', 'Sent second'].find(words => row.includes(words)))).toEqual(['Sent first', 'First answer', 'Sent second']);
 refused = true;
 await write(screen, 'Sent second');
 await expect.poll(() => screen.container.querySelector('.composer-error')?.textContent).toContain('The message was not sent.');
 expect(rows(screen)).toHaveLength(3); expect(rows(screen)[2]).toContain('refused the company');
}, 30000);

test('a message stored after a reload, whose Run then failed, still says it was not answered', async () => {
 let read = (_: string | null): Response => { void _; return page({ messages: [], writing: true }); };
 server({ read: run => read(run), send: () => started('run-1') });
 const first = await shown([]);
 await write(first, 'Out of credit'); await expect.poll(() => sessionStorage.length).toBe(1);
 await first.unmount();
 const stored = [person(1, 'Out of credit', 0)]; let seenStored = false;
 read = run => { const before = seenStored; seenStored = true; return page({ messages: stored, writing: !before || !run, ...(before && run === 'run-1' ? { failedMessage: 1, runEnd: { unstored: false, cause: 'noCredit' } } : {}) }); };
 const again = await shown([]);
 await expect.poll(() => rows(again)[0], { timeout: 8000 }).toContain('has no credit left');
 expect(rows(again)).toHaveLength(1);
}, 30000);

test('the page opened again names the Run of a stored message: still not answered, and another Member\'s newer one goes on being written', async () => {
 const mine = person(1, 'Out of credit', 1); let messages: ConversationMessage[] = []; let named: (string | null)[] = [];
 // A read that names no Run guesses by the newest message's age that the Agent is writing.
 server({ read: run => { named.push(run); return run === 'run-1' ? page({ messages, failedMessage: 1, runEnd: { unstored: false, cause: 'noCredit' } }) : page({ messages, writing: messages.length > 0 }); }, send: () => { messages = [mine]; return started('run-1'); } });
 const first = await shown([]);
 await write(first, 'Out of credit');
 await expect.poll(() => rows(first)[0], { timeout: 8000 }).toContain('has no credit left');
 await first.unmount();
 const again = await shown(messages, { writing: true });
 await expect.poll(() => rows(again)[0]).toContain('has no credit left');
 await expect.poll(() => working(again)).toBeNull();
 await new Promise(resolve => setTimeout(resolve, 6000));
 expect(working(again), 'the next reads, which name no Run, bring nothing back').toBeNull();
 await again.unmount();
 // Another Member wrote after it: that one is open, and the ended Run never says it is not.
 messages = [mine, { ...person(2, 'Newer words', 0), author_name: 'Nour' }]; named = [];
 const third = await shown(messages, { writing: true });
 let gone = false; const watch = new MutationObserver(() => { gone ||= !working(third); });
 watch.observe(document.body, { subtree: true, childList: true, attributes: true });
 await expect.poll(() => rows(third)[0]).toContain('has no credit left');
 await expect.poll(() => named.slice(0, 2)).toEqual(['run-1', null]);
 await expect.poll(() => named.length, { timeout: 8000 }).toBeGreaterThan(2);
 watch.disconnect();
 expect(gone, 'the Agent was writing all along').toBe(false);
}, 30000);

test('the Run of an answered message is not kept, and that of an older send is let go by the next', async () => {
 let runs = 0; let messages: ConversationMessage[] = []; const named: (string | null)[] = [];
 server({ read: run => { named.push(run); return page({ messages, ...(run === 'run-1' ? { failedMessage: 1, runEnd: { unstored: false } } : run === 'run-2' ? { runEnd: { unstored: false } } : {}) }); }, send: () => started(`run-${++runs}`) });
 const screen = await shown([]);
 await write(screen, 'First words'); await expect.poll(() => runs).toBe(1);
 messages = [person(1, 'First words', 0)];
 await expect.poll(() => rows(screen)[0], { timeout: 8000 }).toContain('The Agent did not answer');
 await write(screen, 'Second words'); await expect.poll(() => runs).toBe(2);
 messages = [...messages, person(2, 'Second words', 0), agent(3, 'Answered', 0)];
 await expect.poll(() => rows(screen).at(-1), { timeout: 8000 }).toContain('Answered');
 await expect.poll(() => sessionStorage.length).toBe(0);
 await screen.unmount(); named.length = 0;
 const again = await shown(messages);
 await expect.poll(() => named.length).toBeGreaterThan(0);
 expect(named[0]).toBeNull(); expect(rows(again)[0]).not.toContain('did not answer');
}, 30000);

test('the Run read as answered when the page opens again never drops the line of another Member\'s newer message', async () => {
 let messages: ConversationMessage[] = []; let done = false;
 server({ read: run => run === 'run-1' ? page({ messages, writing: !done, runEnd: done ? { unstored: false } : null }) : page({ messages, writing: messages.length > 0 }), send: () => { messages = [person(1, 'Plan the launch', 1)]; return started('run-1'); } });
 const first = await shown([]);
 await write(first, 'Plan the launch');
 await expect.poll(() => sessionStorage.getItem('gw-team-sending:p-1:co-1:ag-1:run'), { timeout: 8000 }).toBe('run-1');
 await first.unmount();
 done = true; messages = [...messages, agent(2, 'Here is the plan', 0), { ...person(3, 'Newer words', 0), author_name: 'Nour' }];
 const again = await shown(messages, { writing: true });
 let gone = false; const watch = new MutationObserver(() => { gone ||= !working(again); });
 watch.observe(document.body, { subtree: true, childList: true, attributes: true });
 await expect.poll(() => sessionStorage.length).toBe(0);
 await new Promise(resolve => setTimeout(resolve, 3000));
 watch.disconnect();
 expect(gone).toBe(false); expect(working(again)).not.toBeNull();
}, 20000);

// #5378: what a message the Agent did not answer offers. `answers` is the message it answers, by its number.
const again = (screen: Awaited<ReturnType<typeof shown>>) => screen.getByRole('button', { name: 'Try again' });
const file = () => new File(['Budget'], 'brief.txt', { type: 'text/plain' });
const attach = async (screen: Awaited<ReturnType<typeof shown>>) => userEvent.upload(screen.container.querySelector<HTMLInputElement>('input[type="file"]')!, file());

test('Try again sends a message the Agent did not answer as it was sent: its file, the message it answers and its words', async () => {
 const plan: ConversationMessage = { ...agent(1, 'Here is the plan', 5), reaction: { row: 1, mine: null, agent: null, others: [] } };
 const mine = { ...person(2, 'Shorter, by the brief', 0), files: [{ id: 0, name: 'brief.txt', ref: '@file:brief.txt' }] };
 let messages: ConversationMessage[] = [plan]; let runs = 0;
 const { sent } = server({ read: run => page({ messages, ...(run === 'run-1' ? { failedMessage: 2, runEnd: { unstored: false } } : {}) }), send: () => { runs += 1; messages = runs === 1 ? [plan, mine] : [plan, mine, { ...mine, id: 3 }, agent(4, 'Shorter now', 0)]; return Response.json({ state: 'started', run: `run-${runs}`, refs: ['@file:brief.txt'] }, { status: 202 }); } });
 const screen = await shown(messages);
 await attach(screen);
 await screen.getByRole('button', { name: 'Reply' }).click();
 await write(screen, 'Shorter, by the brief');
 await expect.poll(() => rows(screen)[1], { timeout: 8000 }).toContain('The Agent did not answer. Try again');
 await again(screen).click();
 await expect.poll(() => rows(screen).at(-1), { timeout: 8000 }).toContain('Shorter now');
 expect(sent).toHaveLength(2);
 expect(sent[1]).toMatchObject({ message: 'Shorter, by the brief', answers: '1' }); expect(sent[0]).toMatchObject({ message: 'Shorter, by the brief', answers: '1' });
 expect(await (sent[1].files as File).text()).toBe('Budget'); expect((sent[1].files as File).name).toBe('brief.txt');
 expect(sent[1].sendKey, 'a Run of its own').not.toBe(sent[0].sendKey);
 expect(seen()).not.toContain('did not answer');
}, 30000);

test('Try again stands beside why the Agent did not answer, starts one Run however often its answer is lost, and says why it was refused', async () => {
 let answer = (): Response => started('run-1'); let messages: ConversationMessage[] = [];
 const { sent } = server({ read: run => page({ messages, runEnd: run === 'run-1' ? { unstored: true, cause: 'noCredit' } : null }), send: () => answer() });
 const screen = await shown([]);
 await write(screen, 'Plan the launch');
 await expect.poll(() => rows(screen)[0], { timeout: 8000 }).toContain('has no credit left');
 // Refused: why, and the message still marked.
 answer = () => Response.json({ error: 'teamChatFailed' }, { status: 502 });
 await again(screen).click();
 await expect.element(screen.getByText('The message was not sent. Try again.')).toBeVisible();
 await expect.poll(() => rows(screen)).toHaveLength(1);
 await expect.poll(() => rows(screen)[0]).toContain('has no credit left');
 // Its answer lost twice, then pressed again: the same key throughout.
 answer = lost; await again(screen).click();
 await expect.element(screen.getByText('Maybe sent already. Check the chat before you send it again.')).toBeVisible();
 answer = () => { messages = [person(1, 'Plan the launch', 0), agent(2, 'Planned', 0)]; return started('run-2'); };
 await again(screen).click();
 await expect.poll(() => rows(screen).at(-1), { timeout: 8000 }).toContain('Planned');
 expect(rows(screen)).toHaveLength(2);
 expect(new Set(sent.slice(1).map(body => body.sendKey)).size).toBe(1); expect(sent[1].sendKey).not.toBe(sent[0].sendKey);
}, 30000);

test('after a reload Try again still sends the words of a message and whom it mentions, and a message whose file the tab lost is to be sent again by hand', async () => {
 const messages = [person(1, 'Plan the launch', 0)];
 const { sent } = server({ read: run => page({ messages, ...(run === 'run-1' ? { failedMessage: 1, runEnd: { unstored: false } } : {}) }), send: () => started(sent.length === 1 ? 'run-1' : 'run-2') });
 const first = await shown([]);
 await write(first, 'Plan the launch');
 await expect.poll(() => rows(first)[0], { timeout: 8000 }).toContain('The Agent did not answer. Try again');
 await first.unmount();
 const second = await shown(messages);
 await again(second).click();
 await expect.poll(() => sent.length).toBe(2);
 expect(sent[1]).toMatchObject({ message: 'Plan the launch' });
 await second.unmount(); sessionStorage.clear();
 // What a tab opened anew holds of a message sent with a file: its words and how many files there were, never the file.
 const kept = { message: { ...person(-1, 'By the brief', 0), files: [{ id: 0, name: 'brief.txt' }] }, known: [1], run: 'run-9', end: {}, asked: { key: 'k-9', boxed: 'By the brief', files: 1 } };
 const nour = '20000000-0000-4000-8000-000000000002'; const asks = withMarks('@Nour, is this right?', { to: null, mentions: [{ name: 'Nour', ref: nour }], told: [] });
 const mentions = { message: { ...person(-2, '@Nour, is this right?', 0), mentions: [{ name: 'Nour' }] }, known: [1, -1], run: 'run-10', end: {}, asked: { key: 'k-10', boxed: asks } };
 sessionStorage.setItem('gw-team-sending:p-1:co-1:ag-1', JSON.stringify([kept, mentions]));
 const third = await shown(messages);
 await expect.poll(() => rows(third)[1]).toContain('The Agent did not answer. Send your message again.');
 await expect.poll(() => rows(third)[2]).toContain('The Agent did not answer. Try again');
 await again(third).click();
 await expect.poll(() => sent.length).toBe(3);
 expect(sent[2]).toMatchObject({ message: '@Nour, is this right?', mentions: [nour] });
}, 30000);

test('a Turn a person stopped is not said to be unanswered once the line naming them is read, though the Run was told so first', async () => {
 const asked = person(1, 'Clear the folder'); let told = false;
 const stop: ConversationMessage = { id: 2, author: 'engine', author_name: '', body: '', created_at: at(0), kind: 'stoppedBy', stoppedBy: 'Mona' };
 // The read that names the Run comes before the stop's line is in the session.
 server({ read: run => { if (run) { told = true; return page({ messages: [asked], failedMessage: 1, runEnd: { unstored: false } }); } return page({ messages: told ? [asked, stop] : [] }); },
  send: () => started('run-1') });
 const screen = await shown([]);
 await write(screen, 'Clear the folder');
 await expect.poll(() => seen(), { timeout: 12000 }).toContain('Stopped by Mona');
 await expect.poll(() => seen()).not.toContain('did not answer');
}, 30000);
