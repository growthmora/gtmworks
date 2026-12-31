import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { CallableAgentsProvider, ComposerPlaceProvider } from '@/app/composer-place';
import { followed, whole } from '@/app/conversation/mentions';
import { ShellBell } from '@/app/shell-bell';
import { tellTeamChatSeen, type TeamChatMention } from '@/app/shell-mentions';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationMessage } from '@/lib/conversations';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';
// The bell loads the Plan board's words for a notification when it first shows one (app/plan-notes.ts). Loaded here: on a
// busy runner that first load alone can outlast the second the bell's lines are waited for below.
import '@/addons/plan-board/public/page/note-words.js';
import '@/addons/plan-board/messages/notifications.en.json';
import '@/addons/plan-board/messages/agent.en.json';
import '@/addons/plan-board/messages/board.en.json';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('next/link', () => ({ __esModule: true, default: (props: ComponentProps<'a'>) => <a {...props} onClick={event => { event.preventDefault(); props.onClick?.(event); }}/> }));
const drawn: { unmount: () => unknown }[] = [];
afterEach(async () => { for (const one of drawn.splice(0)) await one.unmount(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); await page.viewport(1024, 768); });

// #5084: a Member mentioned in a Team chat, as its box, its messages and the bell draw them. The server's part is
// tests/team-chat-mentions.test.mjs; several people on a whole stack are tests/team-chat-mentions.spec.ts.
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const long = 'عبد الرحمن محمد عبد العزيز الشناوي';
const readers = [
 { person: id(1), name: 'Laila', shown: 'Laila' }, { person: id(2), name: 'Karim Adel', shown: 'Karim Adel (@karim)' },
 { person: id(3), name: 'Karim Adel', shown: 'Karim Adel (@karim_2)' }, { person: id(4), name: long, shown: long },
];
type Said = { message: string, mentions?: string[] };
async function open({ messages = [] as ConversationMessage[], refuse = null as string | null, agents = [] as string[], landing = Promise.resolve() } = {}) {
 const world = { sent: [] as Said[], read: 0, commands: 0, completed: 0, asked: [] as string[], live: null as ReadableStreamDefaultController<Uint8Array> | null };
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: live => { world.live = live; } }));
  if (url.startsWith('/api/team-chat-readers')) { world.read++; await landing; return Response.json({ readers }); }
  // A POST that asks what can follow the command typed (`intent: 'complete'`) runs nothing.
  if (url.startsWith('/api/team-chat-commands')) { if (options?.method === 'POST') world[JSON.parse(String(options.body)).intent === 'complete' ? 'completed' : 'commands']++; return Response.json({ commands: [{ name: '/version', description: 'The version' }], skills: [], plugins: [], items: [], from: 0 }); }
  if (url.startsWith('/api/team-chat') && options?.method === 'POST') {
   world.sent.push(options.body instanceof FormData ? { message: String(options.body.get('message')), mentions: String(options.body.get('mentions')).split(',') } : JSON.parse(String(options.body)));
   return refuse ? Response.json({ error: refuse }, { status: 409 }) : Response.json({ run: 'r-1' });
  }
  if (url.startsWith('/api/team-chat?')) world.asked.push(url);
  if (url.startsWith('/api/team-chat?')) return Response.json({ writing: false, failedMessage: null, runEnd: null, messages, more: false, nextOffset: messages.length, reacted: null });
  return Response.json({});
 }));
 const draw = async () => {
  const screen = await render(<div className="gw" style={{ height: 700, display: 'flex' }}><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: id(1) }}><CallableAgentsProvider agents={agents.map(name => ({ id: name, connection_id: name, name, status: 'idle' as const }))}>
   <TeamChat slug="pq-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer writing={false} more={false} nextOffset={30}
    record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></CallableAgentsProvider></ComposerPlaceProvider></div>);
  drawn.push(screen); return screen;
 };
 return { screen: await draw(), draw, world };
}
type Screen = Awaited<ReturnType<typeof open>>['screen'];
const box = (screen: Screen) => screen.getByRole('textbox', { name: 'Message', exact: true });
const offered = () => [...document.querySelectorAll('.composer [role="option"] bdi')].map(one => one.textContent);
const mentions = () => [...document.querySelectorAll<HTMLElement>('.bubble--user .mention')].map(one => ({ said: one.textContent, own: one.dataset.own === '' }));
const words = (screen: Screen) => (box(screen).element() as HTMLTextAreaElement).value;

test('"@" lists the Members by name, two of one name told apart, and each picked by keyboard or pointer goes with the message by who they are', async () => {
 const { screen, world } = await open();
 await box(screen).click(); await userEvent.keyboard('Ask @');
 await expect.poll(offered).toEqual(readers.map(one => one.shown));
 expect(document.querySelectorAll('.composer [role="option"] .menu__face')).toHaveLength(4);
 await userEvent.keyboard('kar'); await expect.poll(offered).toEqual(['Karim Adel (@karim)', 'Karim Adel (@karim_2)']);
 await userEvent.keyboard('{ArrowDown}{Enter}');
 await expect.element(box(screen)).toHaveValue('Ask @Karim Adel ');
 await userEvent.keyboard('and @عبد'); await expect.poll(offered).toEqual([long]);
 await screen.getByRole('option').click();
 await userEvent.keyboard('today{Enter}');
 await expect.poll(() => world.sent).toHaveLength(1);
 expect(world.sent[0]).toMatchObject({ message: `Ask @Karim Adel and @${long} today`, mentions: [id(3), id(4)] });
 // Read when the list opened, each time it did, and never for a letter.
 expect(world.read).toBe(2);
 await expect.poll(mentions).toEqual([{ said: '@Karim Adel', own: false }, { said: `@${long}`, own: false }]);
});

test('the Members, who land after the Agents, are first and the first of them is the one Enter takes, unless the person moved to an Agent', async () => {
 let land = () => {}; const { screen } = await open({ agents: ['Mona', 'Omar'], landing: new Promise<void>(done => { land = done; }) });
 const marked = () => document.querySelector('.composer [role="option"][aria-selected="true"] bdi')?.textContent;
 await box(screen).click(); await userEvent.keyboard('@'); await expect.poll(offered).toEqual(['Mona', 'Omar']); expect(marked()).toBe('Mona');
 land(); await expect.poll(offered).toEqual([...readers.map(one => one.shown), 'Mona', 'Omar']); expect(marked()).toBe('Laila');
 await userEvent.keyboard('{Enter}'); expect(words(screen)).toBe('@Laila ');
 let later = () => {}; for (const one of drawn.splice(0)) await one.unmount(); localStorage.clear();
 const again = await open({ agents: ['Mona', 'Omar'], landing: new Promise<void>(done => { later = done; }) });
 await box(again.screen).click(); await userEvent.keyboard('@'); await expect.poll(offered).toHaveLength(2); await userEvent.keyboard('{ArrowDown}'); expect(marked()).toBe('Omar');
 later(); await expect.poll(offered).toHaveLength(6); expect(marked()).toBe('Omar');
});

test('a name typed, or changed after it was picked, mentions nobody; an undo brings the mention back', async () => {
 const { screen, world } = await open();
 await box(screen).fill('Hi @Karim Adel there'); await userEvent.keyboard('{Enter}');
 await expect.poll(() => world.sent).toHaveLength(1); expect(world.sent[0].mentions).toBeUndefined();
 expect(mentions()).toEqual([]);
 await userEvent.keyboard('@kar'); await expect.poll(offered).toHaveLength(2); await userEvent.keyboard('{Tab}');
 // Words put before it move it; a letter taken from it lets it go.
 await userEvent.keyboard('{Home}Dear '); expect(words(screen)).toBe('Dear @Karim Adel ');
 await new Promise(done => setTimeout(done, 700)); // Another burst of typing, so an undo of its own.
 await userEvent.keyboard('{End}{Backspace}{Backspace}'); expect(words(screen)).toBe('Dear @Karim Ade');
 await userEvent.keyboard('{Control>}z{/Control}'); expect(words(screen)).toBe('Dear @Karim Adel ');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => world.sent).toHaveLength(2); expect(world.sent[1]).toMatchObject({ message: 'Dear @Karim Adel ', mentions: [id(2)] });
});

test('one of two people of one name taken out leaves the other mentioned, and a mention put before another keeps both', async () => {
 const { screen, world } = await open();
 await box(screen).click(); await userEvent.keyboard('@kar'); await expect.poll(offered).toHaveLength(2); await userEvent.keyboard('{Enter}@kar'); await expect.poll(offered).toHaveLength(2); await userEvent.keyboard('{ArrowDown}{Enter}');
 expect(words(screen)).toBe('@Karim Adel @Karim Adel ');
 (box(screen).element() as HTMLTextAreaElement).setSelectionRange(0, 12); await userEvent.keyboard('{Delete}'); expect(words(screen)).toBe('@Karim Adel ');
 await userEvent.keyboard('@lai'); await expect.poll(offered).toEqual(['Laila']); await userEvent.keyboard('{Enter}'); expect(words(screen)).toBe('@Laila @Karim Adel ');
 await userEvent.keyboard('{Control>}{End}{/Control}{Enter}');
 await expect.poll(() => world.sent).toHaveLength(1); expect(world.sent[0].mentions).toEqual([id(1), id(3)]);
});

test('a chat read while nobody looks at its tab says so, so a mention there is still told', async () => {
 const { world } = await open(); await expect.poll(() => world.live).not.toBeNull();
 // The Agent's own reaction has the chat read again, in a tab nobody looks at too.
 const again = () => { world.asked.length = 0; world.live!.enqueue(new TextEncoder().encode(`${JSON.stringify({ reacted: true })}\n`)); };
 again(); await expect.poll(() => world.asked).toHaveLength(1); expect(world.asked[0]).not.toContain('hidden');
 const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
 again(); await expect.poll(() => world.asked).toHaveLength(1); expect(world.asked[0]).toContain('&hidden=1');
 state.mockRestore();
});

test('an edit is followed: what is before or after a mention moves it, and what touches it lets it go', () => {
 const was = 'Hi @Mona and @Mona', people = [{ person: 'a', name: 'Mona', at: 3 }, { person: 'b', name: 'Mona', at: 13 }];
 expect(followed(people, was, 'Oh, hi @Mona and @Mona').map(one => one.at)).toEqual([7, 17]);
 expect(followed(people, was, 'Hi @Mona, and @Mona').map(one => one.at)).toEqual([3, 14]);
 // A letter against a name makes another word of it, and taking it away gives the name back.
 const longer = 'Hi @Monas and @Mona', kept = followed(people, was, longer);
 expect(whole(kept, longer).map(one => one.person)).toEqual(['b']);
 expect(whole(followed(kept, longer, was), was)).toEqual(people);
 expect(followed(people, was, 'Hi  and @Mona').map(one => one.person)).toEqual(['b']);
 expect(followed(people, was, '')).toEqual([]);
 // The next "@" is the same letter as the one taken out or put in: the caret says which mention stays, and where.
 const two = [{ person: 'a', name: 'Ahmed', at: 0 }, { person: 'b', name: 'Ahmed', at: 7 }];
 expect(followed(two, '@Ahmed @Ahmed ', '@Ahmed ', 0)).toEqual([{ person: 'b', name: 'Ahmed', at: 0 }]);
 expect(followed(two, '@Ahmed @Ahmed ', '@Ahmed ', 7)).toEqual([{ person: 'a', name: 'Ahmed', at: 0 }]);
 expect(followed([{ person: 'o', name: 'Omar', at: 0 }], '@Omar ', '@@Omar ', 1)).toEqual([{ person: 'o', name: 'Omar', at: 1 }]);
 expect(followed([{ person: 'm', name: 'Mona', at: 0 }, { person: 'o', name: 'Omar', at: 6 }], '@Mona @Omar ', '@Omar ')).toEqual([{ person: 'o', name: 'Omar', at: 0 }]);
});

test('unsent words keep whom they mention through a reload, with a file, and one who may no longer read the chat is refused by the line', async () => {
 const { screen, draw, world } = await open({ refuse: 'teamChatMentionGone' });
 await box(screen).click(); await userEvent.keyboard('@kar'); await expect.poll(offered).toHaveLength(2); await userEvent.keyboard('{ArrowDown}{Enter}look');
 await expect.poll(() => Object.values(localStorage).join('')).toContain(id(3));
 for (const one of drawn.splice(0)) await one.unmount();
 const again = await draw();
 await expect.element(box(again)).toHaveValue('@Karim Adel look');
 await userEvent.upload(again.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(['x'], 'brief.txt', { type: 'text/plain' }));
 await box(again).click(); await userEvent.keyboard('{Enter}');
 await expect.poll(() => world.sent).toEqual([{ message: '@Karim Adel look', mentions: [id(3)] }]);
 await expect.element(again.getByRole('alert')).toBeVisible();
 await expect.element(box(again)).toHaveValue('@Karim Adel look');
 await userEvent.keyboard('{Enter}'); await expect.poll(() => world.sent).toHaveLength(2); expect(world.sent[1].mentions).toEqual([id(3)]);
});

test('a name picked three times for two people is still each one\'s after a reload, and each person is sent once', async () => {
 const { screen, draw, world } = await open(); await box(screen).click();
 for (const second of [false, true, false]) { await userEvent.keyboard('@kar'); await expect.poll(offered).toHaveLength(2); await userEvent.keyboard(`${second ? '{ArrowDown}' : ''}{Enter}`); }
 await expect.poll(() => Object.values(localStorage).join('').split(id(2)).length).toBe(3);
 for (const one of drawn.splice(0)) await one.unmount();
 const again = await draw(); await expect.element(box(again)).toHaveValue('@Karim Adel @Karim Adel @Karim Adel ');
 await box(again).click(); (box(again).element() as HTMLTextAreaElement).setSelectionRange(0, 24); await userEvent.keyboard('{Delete}{Enter}');
 await expect.poll(() => world.sent).toHaveLength(1); expect(world.sent[0].mentions).toEqual([id(2)]);
 await box(again).click(); for (let n = 0; n < 2; n++) { await userEvent.keyboard('@lai'); await expect.poll(offered).toHaveLength(1); await userEvent.keyboard('{Enter}'); }
 await userEvent.keyboard('{Enter}'); await expect.poll(() => world.sent).toHaveLength(2); expect(world.sent[1].mentions).toEqual([id(1)]);
});

test('the list is read again for an "@" typed right after a pick, and for one typed after a send', async () => {
 const { screen, world } = await open(); await box(screen).click();
 await userEvent.keyboard('@lai'); await expect.poll(offered).toEqual(['Laila']); await userEvent.keyboard('{Enter}@'); await expect.poll(() => world.read).toBe(2);
 await userEvent.keyboard('kar'); await expect.poll(offered).toHaveLength(2); expect(world.read).toBe(2);
 await screen.getByRole('button', { name: 'Send' }).click(); await expect.poll(() => world.sent).toHaveLength(1);
 await box(screen).click(); await userEvent.keyboard('@'); await expect.poll(() => world.read).toBe(3);
});

test('a command with a mention waits, with one press that keeps the words and mentions nobody', async () => {
 const { screen, world } = await open();
 await box(screen).click(); await userEvent.keyboard('/version '); await expect.poll(() => world.completed).toBe(1);
 await userEvent.keyboard('@lai'); await expect.poll(offered).toEqual(['Laila']); await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByText('A command cannot be sent with a mention.')).toBeVisible();
 await userEvent.keyboard('{Enter}'); expect([world.sent.length, world.commands]).toEqual([0, 0]);
 await screen.getByRole('button', { name: 'Keep the names, mention nobody' }).click();
 expect(words(screen)).toBe('/version @Laila ');
 await userEvent.keyboard('{Enter}'); await expect.poll(() => world.commands).toBe(1);
});

test('a sent message draws each mention as one, the reader\'s own marked, inside words of the other direction and no wider than a phone', async () => {
 await page.viewport(390, 844);
 const at = new Date(1_790_000_000_000).toISOString();
 await open({ messages: [
  { id: 1, author: 'person', author_name: 'Karim Adel', body: `راجع مع @Laila و @Bartholomew Featherstonehaugh-Cholmondeley ثم @${long} غدًا`, created_at: at, mentions: [{ name: 'Laila', own: true }, { name: 'Bartholomew Featherstonehaugh-Cholmondeley' }, { name: long }] },
  { id: 2, author: 'person', author_name: 'Karim Adel', body: 'I met @Laila', created_at: at },
 ] });
 await expect.poll(mentions).toEqual([{ said: '@Laila (you)', own: true }, { said: '@Bartholomew Featherstonehaugh-Cholmondeley', own: false }, { said: `@${long}`, own: false }]);
 const bubble = document.querySelector<HTMLElement>('.bubble--user')!;
 expect(bubble.dir).toBe('rtl');
 for (const one of bubble.querySelectorAll('.mention')) { const { left, right } = one.getBoundingClientRect(); expect(left).toBeGreaterThanOrEqual(0); expect(right).toBeLessThanOrEqual(390); }
});

// The bell.
const mention = (message: number, more: Partial<TeamChatMention> = {}): TeamChatMention => ({ agent: 'ag-1', agentName: 'Mona', message, by: id(2), name: 'Karim', at: new Date(Date.now() - message * 60_000).toISOString(), read: false, ...more });
async function bell(held: TeamChatMention[], plan?: string) {
 const world = { held, marked: [] as unknown[], reads: 0 };
 const answer = () => Response.json({ unread: world.held.filter(one => !one.read).length, mentions: world.held });
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  if (url.startsWith('/api/team-chat-mentions')) {
   if (options?.method !== 'POST') { world.reads++; return answer(); }
   const body = JSON.parse(String(options.body)); world.marked.push(body);
   world.held = world.held.map(one => body.message === null || one.message === body.message ? { ...one, read: body.read } : one); return answer();
  }
  if (url.includes('/plan/addon/api/notifications')) return Response.json({ unread: 1, notifications: [{ id: 1, kind: 'commented', at: new Date(Date.now() - 90_000).toISOString(), read: false, board: { id: 'b1', name: 'Calendar' }, card: { id: 'c1', name: 'Launch' }, actor: { name: 'Omar' }, about: {} }] });
  return Response.json({});
 }));
 const screen = await render(<div className="gw"><ShellBell slug="acme" plan={plan} mentionsOf="co-1"/></div>); drawn.push(screen);
 return { screen, world };
}
const lines = () => [...document.querySelectorAll('.bell-note__said')].map(one => one.textContent);

test('a Member mentioned has the bell without the Plan board; a line opens the chat at the message and is read, by itself or with all', async () => {
 const { screen, world } = await bell([mention(5), mention(9, { by: id(4), name: long })]);
 await screen.getByRole('button', { name: 'Notifications, 2 unread' }).click();
 await expect.poll(lines).toEqual(['Karim mentioned you in Mona’s team chat', `${long} mentioned you in Mona’s team chat`]);
 const link = screen.getByRole('link', { name: /Karim mentioned you/ });
 expect(link.element().getAttribute('href')).toBe('/c/acme/team/ag-1?message=5');
 await link.click();
 expect(world.marked).toEqual([{ company: 'co-1', read: true, agent: 'ag-1', message: 5 }]);
 await screen.getByRole('button', { name: 'Notifications, 1 unread' }).click();
 await screen.getByRole('button', { name: 'Mark all as read' }).click();
 expect(world.marked[1]).toEqual({ company: 'co-1', read: true, message: null });
 await expect.element(screen.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
});

test('with the Plan board the mentions stand among its notifications by time, under All and Mentions; a chat that shows one has the bell read again', async () => {
 const { screen, world } = await bell([mention(1), mention(9)], 'plan');
 await screen.getByRole('button', { name: 'Notifications, 3 unread' }).click();
 await expect.poll(lines).toEqual(['Karim mentioned you in Mona’s team chat', expect.stringContaining('Omar'), 'Karim mentioned you in Mona’s team chat']);
 const before = world.reads; world.held = world.held.map(one => ({ ...one, read: true }));
 tellTeamChatSeen('ag-2'); tellTeamChatSeen('ag-1');
 await expect.element(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeVisible();
 expect(world.reads).toBe(before + 1);
});

test('a Member nobody mentioned, with no Plan board, has no bell', async () => {
 const { screen, world } = await bell([]);
 await expect.poll(() => world.reads, { timeout: 5000 }).toBe(1);
 expect(screen.container.querySelector('button')).toBeNull();
});

test('a name typed after "@" with the keyboard on the other language is offered, and one that begins with it comes first (#5334)', async () => {
 const { screen } = await open({ agents: ['Arabic Copywriter', 'Copywriter', 'Mona'] });
 await box(screen).click(); await userEvent.keyboard('Ask @نشق'); await expect.poll(offered).toEqual(['Karim Adel (@karim)', 'Karim Adel (@karim_2)']);
 await userEvent.keyboard('{Enter}'); await expect.element(box(screen)).toHaveValue('Ask @Karim Adel ');
 await userEvent.keyboard('and @ؤخح'); await expect.poll(offered).toEqual(['Copywriter', 'Arabic Copywriter']);
 await userEvent.keyboard('{Enter}'); await expect.element(box(screen)).toHaveValue('Ask @Karim Adel and @Copywriter ');
 // And the other way: the keys of «عبد» with the Latin keyboard on.
 await userEvent.keyboard("or @uf]"); await expect.poll(offered).toEqual([long]);
});
