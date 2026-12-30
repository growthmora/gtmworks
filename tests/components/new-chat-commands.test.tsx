import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import AgentChat from '@/app/c/[slug]/chat/[[...agent]]/agent-chat';
import { CallableAgentsProvider } from '@/app/composer-place';
import '@/app/globals.css';
import '@/app/shell.css';

// #4828: "/" in an Agent's new chat lists the Agent on screen's Skills and commands, and a first message may be one. The
// routes are stubbed as gtmworks's own answer them; what each lists and runs is their own tests'.
const { push } = vi.hoisted(() => ({ push: vi.fn<(address: string) => void>() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams(), useSelectedLayoutSegments: () => ['chat'] }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/agent-details-actions', () => ({ pickedAgentDetails: () => Promise.resolve(null) }));

const lead = { id: 'ag-lead', connection_id: 'c-1', name: 'Lead', main: true };
const ads = { id: 'ag-ads', connection_id: 'c-2', name: 'Ads', main: false };
const empty = { state: 'known' as const, example: null };
const skillsOf: Record<string, string> = { 'ag-lead': '/weekly-recap', 'ag-ads': '/launch-report' };
type Asked = { path: string, body: Record<string, string> };
let lists: string[] = []; let ran: Asked[] = [];
/** What the next runs answer, in order: a body, or 'lost' for an answer that never comes. */
let answers: (object | 'lost')[] = [];
let holdList: Promise<void> | null = null;
/** Answers the open list's wait, as the route does: the list again, or nothing changed. */
let moved: ((answer: 'same' | { version: string, skills: string[] }) => void) | null = null; let waits: string[] = [];
beforeEach(() => {
 lists = []; ran = []; answers = []; holdList = null; moved = null; waits = []; push.mockReset(); localStorage.clear();
 vi.stubGlobal('fetch', async (url: unknown, init?: RequestInit) => {
  const address = new URL(String(url), 'http://app.test');
  if (address.pathname === '/api/conversation-commands' && init?.method !== 'POST') {
   const agent = address.searchParams.get('agent')!; const since = address.searchParams.get('since');
   if (since) {
    waits.push(since);
    const answer = await new Promise<'same' | { version: string, skills: string[] }>((resolve, left) => { moved = resolve; init!.signal!.addEventListener('abort', () => left(new DOMException('left', 'AbortError'))); });
    return answer === 'same' ? new Response(null, { status: 204 }) : Response.json({ commands: [{ name: '/plan', description: 'Plan it' }, { name: '/bundles', description: 'Skill bundles' }], plugins: [], version: answer.version, skills: answer.skills.map(name => ({ name, description: 'A Skill', usage: 0 })) });
   }
   lists.push(agent); if (holdList) await holdList;
   return Response.json({ commands: [{ name: '/plan', description: 'Plan it' }, { name: '/bundles', description: 'Skill bundles' }], skills: [{ name: skillsOf[agent], description: 'A Skill', usage: 0 }], plugins: [], version: 'v1' });
  }
  if (init?.method === 'POST' && ['/api/conversation-commands', '/api/conversations'].includes(address.pathname)) {
   const body = JSON.parse(String(init.body)); if (body.intent === 'complete') return Response.json({ items: [], from: 0 });
   ran.push({ path: address.pathname, body });
   const answer = answers.shift() ?? {}; if (answer === 'lost') throw new TypeError('lost');
   return 'error' in answer ? Response.json(answer, { status: 502 }) : Response.json(answer);
  }
  return Response.json({});
 });
});
afterEach(() => { vi.unstubAllGlobals(); });

const chat = (more: Partial<ComponentProps<typeof AgentChat>> = {}) => page.viewport(1440, 900).then(() => render(<div className="gw" style={{ height: 900 }}>
 <AgentChat slug="rs-learning" company="co-1" agent={lead} details={null} writer empty={empty} agents={[{ agent: lead, empty, details: null }, { agent: ads, empty, details: null }]} {...more}/></div>));
type Screen = Awaited<ReturnType<typeof chat>>;
const box = (screen: Screen) => screen.getByRole('textbox', { name: 'Message' });
const option = (screen: Screen, name: RegExp) => screen.getByRole('listbox', { name: 'Commands and Skills' }).getByRole('option', { name });
const send = async (screen: Screen, words: string) => { await box(screen).fill(words); await userEvent.keyboard('{Escape}{Enter}'); };
const note = (name: string) => document.querySelector(`li.turn--note[data-command="${name}"]`);

test('another Agent picked from the chips: "/" asks for that Agent\'s list, and a Skill chosen from the first one\'s is let go', async () => {
 const screen = await chat();
 await box(screen).fill('/week');
 await expect.element(option(screen, /\/weekly-recap/)).toBeVisible();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => document.querySelector('.boxchips .rchip')?.textContent).toContain('/weekly-recap');
 await screen.getByRole('button', { name: 'Ads', exact: true }).click();
 await expect.poll(() => document.querySelector('.boxchips .rchip')).toBeNull();
 // The picked Agent's own list, never the one before it, even while its read is slow.
 let go = () => {}; holdList = new Promise(resolve => { go = resolve; });
 await box(screen).fill(''); await box(screen).fill('/');
 await expect.element(screen.getByText('/launch-report')).toBeVisible();
 await expect.element(screen.getByText('/weekly-recap')).not.toBeInTheDocument();
 go();
 expect(lists[0]).toBe('ag-lead'); expect(new Set(lists.slice(1))).toEqual(new Set(['ag-ads']));
 await screen.unmount();
});

test('a Skill sent first is run on the Agent, in the chat\'s project, and the page moves to its Conversation with the message drawn', async () => {
 answers = [{ state: 'started', name: '/weekly-recap', run: 'turn-1', queued: false, words: '/weekly-recap for March' }];
 const screen = await chat({ project: 'p_launch' });
 await send(screen, '/weekly-recap for March');
 await expect.poll(() => push.mock.calls.length).toBe(1);
 expect(ran.map(each => each.path)).toEqual(['/api/conversation-commands']);
 expect(ran[0].body).toMatchObject({ company: 'co-1', agent: 'ag-lead', project: 'p_launch', text: '/weekly-recap for March' });
 expect(push.mock.calls[0][0]).toBe(`/c/rs-learning/conversations/${ran[0].body.conversation}`);
 await expect.element(screen.getByText('/weekly-recap for March')).toBeVisible();
});

test('a command that answers words says them in the chat, which stays, and the first message then starts the same Conversation', async () => {
 answers = [{ state: 'output', name: '/bundles', output: 'No skill bundles installed.' }, { run: 'turn-1' }];
 const screen = await chat();
 await send(screen, '/bundles');
 await expect.poll(() => note('/bundles')?.textContent).toContain('No skill bundles installed.');
 expect(push).not.toHaveBeenCalled();
 await expect.element(box(screen)).toHaveValue('');
 // Another Agent may still be picked, whose chat has none of it.
 await screen.getByRole('button', { name: 'Ads', exact: true }).click();
 await expect.poll(() => note('/bundles')).toBeNull();
 await screen.getByRole('button', { name: 'Lead', exact: true }).click();
 await expect.poll(() => note('/bundles')).not.toBeNull();
 await send(screen, 'Plan the launch');
 await expect.poll(() => push.mock.calls.length).toBe(1);
 expect(ran[1]).toMatchObject({ path: '/api/conversations', body: { conversation: ran[0].body.conversation, message: 'Plan the launch' } });
});

test('a /loop keeps its Conversation: the page goes there with what it answered', async () => {
 answers = [{ state: 'output', name: '/loop', output: 'Loop set', began: 'its-conversation' }];
 const screen = await chat();
 await send(screen, '/loop 10m check the inbox');
 await expect.poll(() => push.mock.calls.length).toBe(1);
 expect(push.mock.calls[0][0]).toBe(`/c/rs-learning/conversations/${ran[0].body.conversation}`);
});

test('a refused command, one with nothing to act on, a failed one and a lost one keep the words; sent again, the lost one asks under its first key', async () => {
 const refusals = [['/cron list', { state: 'refused', name: '/cron', who: 'manager' }, 'Only Managers and Administrators can run /cron.'], ['/undo', { state: 'refused', name: '/undo', who: 'fresh' }, '/undo has nothing to act on yet. Send a first message, then use it.']] as const;
 const screen = await chat();
 for (const [words, answer, line] of refusals) {
  answers = [answer];
  await send(screen, words);
  await expect.element(screen.getByText(line)).toBeVisible();
  await expect.element(box(screen)).toHaveValue(words);
 }
 ran = []; answers = [{ error: 'conversationHermesFailed' }, 'lost', { state: 'started', name: '/plan', run: 'turn-1', queued: false, words: '/plan a launch week' }];
 for (const times of [1, 2]) {
  await send(screen, '/plan a launch week');
  await expect.poll(() => ran.length).toBe(times);
  await expect.poll(() => document.querySelector('.composer-area [role="alert"]')).not.toBeNull();
  await expect.element(box(screen)).toHaveValue('/plan a launch week');
 }
 // The lost one says it may have run.
 await expect.element(screen.getByText(/may have run/)).toBeVisible();
 expect(push).not.toHaveBeenCalled();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => push.mock.calls.length).toBe(1);
 expect(new Set(ran.map(each => `${each.body.conversation} ${each.body.sendKey}`)).size).toBe(1);
});

test('words that name no command go as a message', async () => {
 answers = [{ state: 'words' }, { run: 'turn-1' }];
 const screen = await chat();
 await send(screen, '/brunch menu');
 await expect.poll(() => push.mock.calls.length).toBe(1);
 expect(ran.map(each => [each.path, each.body.sendKey === ran[0].body.sendKey])).toEqual([['/api/conversation-commands', true], ['/api/conversations', true]]);
 expect(ran[1].body.message).toBe('/brunch menu');
});

test('an "@" in a command\'s words calls no other Agent, as the command runs on this chat\'s own; in a message it does', async () => {
 const screen = await page.viewport(1440, 900).then(() => render(<CallableAgentsProvider agents={[lead, ads]}><div className="gw" style={{ height: 900 }}>
  <AgentChat slug="rs-learning" company="co-1" agent={lead} details={null} writer team empty={empty} agents={[{ agent: lead, empty, details: null }, { agent: ads, empty, details: null }]}/></div></CallableAgentsProvider>));
 const box = () => document.querySelector<HTMLTextAreaElement>('.composer textarea')!;
 const words = screen.getByRole('textbox', { name: 'Message' });
 await words.fill('@Ads plan it');
 await expect.poll(() => box().placeholder).toContain('Ads');
 await words.fill('/');
 await expect.element(option(screen, /\/plan/)).toBeVisible();
 await words.fill('/plan it with @Ads');
 await expect.poll(() => box().placeholder).toContain('Lead');
});

test('a list still open gets a Skill just added, keeps the entry marked, and waits no more once closed', async () => {
 const screen = await chat();
 await box(screen).fill('/');
 await expect.element(option(screen, /\/weekly-recap/)).toBeVisible();
 await expect.poll(() => waits).toEqual(['v1']);
 const marked = () => document.querySelector('[role="option"][aria-selected="true"]')?.textContent;
 await userEvent.keyboard('{ArrowDown}');
 const chosen = marked();
 // Nothing changed for as long as the server holds a wait: the page asks again, and the list stays as it is.
 const answered = performance.now();
 moved!('same');
 await expect.poll(() => waits, { timeout: 5000 }).toEqual(['v1', 'v1']);
 // Never in a loop, however fast the answers come.
 expect(performance.now() - answered).toBeGreaterThan(900);
 moved!({ version: 'v2', skills: ['/aaa-new', '/weekly-recap'] });
 await expect.element(option(screen, /\/aaa-new/)).toBeVisible();
 expect(marked()).toBe(chosen);
 expect(lists).toEqual(['ag-lead']);
 await expect.poll(() => waits).toEqual(['v1', 'v1', 'v2']);
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('listbox', { name: 'Commands and Skills' })).not.toBeInTheDocument();
 await box(screen).fill('words');
 expect(waits).toHaveLength(3);
});

test('a command or a Skill typed with the keyboard on the other language is offered, and Enter puts its own name in (#5334)', async () => {
 const screen = await chat();
 await box(screen).fill('/ةثثن');
 await expect.element(option(screen, /\/weekly-recap/)).not.toBeInTheDocument();
 await box(screen).fill('/صثثن');
 await expect.element(option(screen, /\/weekly-recap/)).toBeVisible();
 await box(screen).fill('/حم');
 await expect.element(option(screen, /\/plan/)).toBeVisible();
 await userEvent.keyboard('{Enter}');
 await expect.element(box(screen)).toHaveValue('/plan ');
});
