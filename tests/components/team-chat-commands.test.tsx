import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationMessage } from '@/lib/conversations';
import { keepDraft } from '@/lib/unsent-draft';
import { withCites } from '@/lib/cites.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

// #4476 (ADR 0090): "/" in a Team chat's box, over a server that is a script of answers: what each answer of the command's
// route leaves in the box and in the chat. The route itself is tests/team-chat-commands.test.mjs, the whole way
// tests/team-chat.spec.ts.
type Answer = () => Response | Promise<Response>;
function server(run: Answer, { chat = (): Response => Response.json({ messages: [], writing: false, more: false, nextOffset: 0 }) } = {}) {
 const commands: Record<string, unknown>[] = []; const messages: Record<string, unknown>[] = []; const reads: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  const path = String(url);
  if (path.startsWith('/api/team-chat-commands')) {
   if (init?.method !== 'POST') { reads.push(path); return Response.json({ commands: [{ name: '/version', description: 'The version' }], skills: [{ name: '/launch-report', description: 'Write the launch report', usage: 0 }], plugins: [] }); }
   const body = JSON.parse(String(init.body)) as Record<string, unknown>;
   if (body.intent === 'complete') return Response.json({ items: [], from: 0 });
   commands.push(body); return run();
  }
  if (path.startsWith('/api/team-chat-live')) return new Promise<Response>(() => {});
  if (path === '/api/team-chat' && init?.method === 'POST') { messages.push(JSON.parse(String(init.body)) as Record<string, unknown>); return Response.json({ state: 'started', run: 'run-1' }, { status: 202 }); }
  return path.startsWith('/api/team-chat') ? chat() : Response.json({});
 }));
 return { commands, messages, reads };
}
const shown = (messages: ConversationMessage[] = []) => render(<div className="gw"><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
 <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={false} more={false} nextOffset={messages.length}
  record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
type Screen = Awaited<ReturnType<typeof shown>>;
const box = (screen: Screen) => screen.getByRole('textbox', { name: 'Message' });
const words = (screen: Screen) => (box(screen).element() as HTMLTextAreaElement).value;
const type = async (screen: Screen, text: string) => { await userEvent.fill(box(screen), text); await userEvent.keyboard('{Escape}{Enter}'); };

test('"/" lists the commands and Skills the server answers for this Agent, read again each time it opens', async () => {
 const { reads } = server(() => Response.json({}));
 const screen = await shown();
 await userEvent.fill(box(screen), '/');
 await expect.element(screen.getByRole('option', { name: /\/launch-report/ })).toBeVisible();
 await expect.element(screen.getByRole('option', { name: /\/version/ })).toBeVisible();
 expect(reads).toEqual(['/api/team-chat-commands?company=co-1&agent=ag-1']);
 // "?" is words here: its help tells of a private chat's "@".
 await userEvent.fill(box(screen), '?');
 expect(document.querySelector('[data-help]')).toBeNull();
 await userEvent.fill(box(screen), '/');
 await expect.poll(() => reads.length).toBe(2);
});

test('a Skill that ran is the Member\'s own message, in the words the server draws it by, and the box is empty', async () => {
 const { commands, messages } = server(() => Response.json({ state: 'started', name: '/launch-report', run: 'run-7', words: '/launch-report for March' }));
 const screen = await shown();
 await type(screen, '/launch-report for   March');
 await expect.element(screen.getByText('/launch-report for March', { exact: true })).toBeVisible();
 expect(words(screen)).toBe('');
 expect(screen.container.querySelector('.msg[data-author=person] .sender--user')?.textContent).toBe('Laila');
 expect(commands).toEqual([{ company: 'co-1', agent: 'ag-1', text: '/launch-report for   March', sendKey: expect.any(String) }]);
 expect(messages).toEqual([]);
});

test('a command\'s words are one quiet line of the thread, in an empty chat too, and no message', async () => {
 const { messages } = server(() => Response.json({ state: 'output', name: '/version', output: 'Hermes 1.1.0' }));
 const screen = await shown();
 await type(screen, '/version');
 await expect.element(screen.getByText('Hermes 1.1.0')).toBeVisible();
 expect(words(screen)).toBe('');
 expect(screen.container.querySelector('.msg[data-author=person]')).toBeNull();
 expect(messages).toEqual([]);
});

test('words that name no command go as a message, under the same key', async () => {
 const { commands, messages } = server(() => Response.json({ state: 'words' }));
 const screen = await shown();
 await type(screen, '/etc is full');
 await expect.poll(() => messages.length).toBe(1);
 expect(messages[0]).toMatchObject({ message: '/etc is full', sendKey: commands[0].sendKey });
});

test('a command above the Role, or that does not fit a team chat, says so and keeps the words', async () => {
 let who = 'manager'; server(() => Response.json({ state: 'refused', name: '/cron', who }));
 const screen = await shown();
 await type(screen, '/cron list');
 await expect.element(screen.getByText('Only Managers and Administrators can run /cron.')).toBeVisible();
 expect(words(screen)).toBe('/cron list');
 await screen.unmount(); localStorage.clear(); who = 'team';
 const again = await shown();
 await type(again, '/cron list');
 await expect.element(again.getByText('/cron is not run in a team chat. Use it in a private conversation.')).toBeVisible();
 expect(words(again)).toBe('/cron list');
});

for (const [name, run, says] of [
 ['while the Agent works', () => Response.json({ error: 'teamChatCommandBusy' }, { status: 409 }), 'The Agent is working, and this command runs only once it has finished. Your words are still in the box.'],
 ['with the Engine down', () => Response.json({ error: 'teamChatCommandUnreached' }, { status: 503 }), 'The Agent’s engine could not be reached, so nothing ran. Try again in a moment.'],
 ['when no answer came', () => { throw new TypeError('Failed to fetch'); }, null],
] as [string, Answer, string | null][]) test(`a command ${name} says what happened, keeps the typed words and is asked once`, async () => {
 const { commands, messages } = server(run);
 const screen = await shown();
 await type(screen, '/plan the launch week');
 await expect.poll(() => screen.container.querySelector('.composer-error')?.textContent).toContain(says ?? 'may have run');
 expect(words(screen)).toBe('/plan the launch week');
 expect(commands).toHaveLength(1);
 expect(messages).toEqual([]);
 expect(screen.container.querySelector('.msg[data-author=person]')).toBeNull();
});

test('a message that carries words selected in a reply is never run as a command: a command waits for them to go, other words are sent', async () => {
 const { commands, messages } = server(() => Response.json({ state: 'output', name: '/version', output: 'Hermes 1.1.0' }));
 const cite = [{ reply: 4, at: 0, quote: 'The report is ready', comment: '' }];
 keepDraft('p-1', 'team-chat:co-1:ag-1', withCites('/launch-report', cite), []);
 const screen = await shown();
 await expect.poll(() => words(screen)).toBe('/launch-report');
 await userEvent.click(box(screen)); await userEvent.keyboard('{Escape}{Enter}');
 await expect.element(screen.getByRole('button', { name: 'Remove the cites' })).toBeVisible();
 await userEvent.fill(box(screen), '/home is the page I mean'); await userEvent.keyboard('{Escape}{Enter}');
 await expect.poll(() => messages.map(one => one.message)).toEqual([withCites('/home is the page I mean', cite)]);
 expect(commands).toEqual([]);
});
