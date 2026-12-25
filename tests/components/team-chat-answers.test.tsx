import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ComposerPlaceProvider } from '@/app/composer-place';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import type { ConversationMessage, MessageReaction } from '@/lib/conversations';
import type { Answered } from '@/lib/team-chat-marks.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const copied: string[] = []; vi.mock('@/lib/clipboard', () => ({ writeClipboard: async (words: string) => { copied.push(words); return true; } }));
const drawn: { unmount: () => unknown }[] = [];
afterEach(async () => { for (const one of drawn.splice(0)) await one.unmount(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); copied.length = 0; await page.viewport(1024, 768); });

// #5083: one message of a Team chat answered, and reacted to, as its page draws them. The server's part is
// tests/team-chat-reactions.test.mjs; two Members on a whole stack are tests/team-chat-answers.spec.ts.
const at = (id: number) => new Date(1_790_000_000_000 + id * 60_000).toISOString();
const free = (row: number, more: Partial<MessageReaction> = {}): MessageReaction => ({ row, mine: null, agent: null, others: [], ...more });
const person = (id: number, name: string, body: string, more: Partial<ConversationMessage> = {}): ConversationMessage => ({ id, author: 'person', author_name: name, body, created_at: at(id), ...(name === 'Laila' ? {} : { reaction: free(id) }), ...more });
const agent = (id: number, body: string, more: Partial<ConversationMessage> = {}): ConversationMessage => ({ id, author: 'agent', author_name: 'Mona', body, created_at: at(id), reaction: free(id), ...more });
const long = 'عبد الرحمن محمد عبد العزيز الشناوي المنصوري الإسكندراني';
const chat = [person(1, 'Karim', 'Start with the budget.\nThen the ads.'), agent(2, '## The **plan**\n\nWe start on Sunday.'), person(3, 'Laila', 'Fine by me')];

type Said = { message: string, answers?: number };
async function open({ messages = chat, writer = true, older = [] as ConversationMessage[], refuse = null as string | null, react = null as string | null } = {}) {
 const world = { messages, sent: [] as Said[], reacted: [] as { message: number, reaction: string | null }[], asked: [] as string[], changed: [] as [number, { mine: null, others: { reaction: 'good', name: string }[] }][] };
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  if (url.startsWith('/api/team-chat-live')) return new Response(new ReadableStream<Uint8Array>({ start: () => {} }));
  if (url === '/api/team-chat-react') { world.reacted.push(JSON.parse(String(options?.body))); return react ? Response.json({ error: react }, { status: 502 }) : Response.json({ state: 'kept' }); }
  if (url.startsWith('/api/team-chat-commands')) return Response.json({ commands: [{ name: '/version', description: 'The version' }], skills: [], plugins: [], items: [], from: 0 });
  if (url.startsWith('/api/team-chat') && options?.method === 'POST') { world.sent.push(options.body instanceof FormData ? { message: String(options.body.get('message')), answers: Number(options.body.get('answers')) } : JSON.parse(String(options.body))); return refuse ? Response.json({ error: refuse }, { status: 409 }) : Response.json({ run: 'r-1' }); }
  const end = { writing: false, failedMessage: null, runEnd: null };
  if (url.includes('offset=')) return Response.json({ ...end, messages: older, more: false, nextOffset: 100, reacted: { at: '2026-12-25T10:00:00+00:00', older: [] } });
  if (url.startsWith('/api/team-chat?')) { world.asked.push(url); return Response.json({ ...end, messages: world.messages, more: older.length > 0, nextOffset: world.messages.length, reacted: { at: `2026-12-25T10:00:0${Math.min(world.asked.length, 9)}+00:00`, older: world.changed } }); }
  return Response.json({});
 }));
 const draw = async () => {
  const screen = await render(<div className="gw" style={{ height: 700, display: 'flex' }}><ComposerPlaceProvider place={{ company: 'co-1', owner: false, person: 'p-1' }}>
   <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" writer={writer} writing={false} more={older.length > 0} nextOffset={30}
    record={{ conversation: { id: 'ag-1', agent_id: 'ag-1', agent_name: 'Mona', face: 'ag-1' }, messages, usage: null, pending: false, failed: false, working: null, canStop: false }}/></ComposerPlaceProvider></div>);
  drawn.push(screen);
  Object.assign(screen.container.querySelector<HTMLElement>('.transcript')!.style, { height: '360px', overflowY: 'auto', flex: 'none' });
  return screen;
 };
 return { screen: await draw(), draw, world };
}
const turn = (id: number) => document.querySelector<HTMLElement>(`li:is([data-prompt="${id}"],[data-reply="${id}"])`)!;
const replyTo = (id: number) => turn(id).querySelector<HTMLButtonElement>('[data-answer]')!.click();
const tile = () => document.querySelector('.att--answer')?.querySelector('.att__txt')?.textContent ?? null;
const box = (screen: Awaited<ReturnType<typeof open>>['screen']) => screen.getByRole('textbox', { name: 'Message', exact: true });
const card = (id: number) => turn(id).querySelector<HTMLButtonElement>('.answers__b');
const chips = (id: number) => [...turn(id).querySelectorAll<HTMLElement>('.rx')].map(chip => chip.getAttribute('aria-label'));

test('Reply puts one message over the box, by who wrote it and its first line; another takes its place, and it can be taken off', async () => {
 const { screen, world } = await open();
 replyTo(1);
 await expect.poll(tile).toBe('KarimStart with the budget.');
 expect(document.activeElement).toBe(box(screen).element());
 replyTo(2);
 await expect.poll(tile).toBe('MonaThe plan');
 expect(document.querySelectorAll('.att--answer')).toHaveLength(1);
 // Alone it is no message.
 await userEvent.keyboard('{Enter}');
 expect(world.sent).toEqual([]);
 await screen.getByRole('button', { name: 'Stop replying to Mona' }).click();
 await expect.poll(tile).toBeNull();
});

test('a sent reply names the message by its number, and shows whose it is over its own words at once; Copy takes the words alone', async () => {
 const { screen, world } = await open();
 replyTo(1); await box(screen).fill('Agreed.'); await userEvent.keyboard('{Enter}');
 await expect.poll(() => world.sent).toHaveLength(1);
 expect(world.sent[0]).toMatchObject({ message: 'Agreed.', answers: 1 });
 await expect.poll(tile).toBeNull();
 const mine = [...document.querySelectorAll<HTMLElement>('li[data-author="person"]')].at(-1)!;
 expect(mine.querySelector('.answers__n')!.textContent).toBe('Karim');
 expect(mine.querySelector('.answers__w')!.textContent).toBe('Start with the budget.');
 expect(mine.querySelector('.bubble')!.textContent).toBe('Agreed.');
 mine.querySelector<HTMLButtonElement>('[data-copy]')!.click();
 await expect.poll(() => copied).toEqual(['Agreed.']);
});

test('a reply carries a file and comes back whole after a reload, and one refused stays in the box with why', async () => {
 const { screen, draw, world } = await open({ refuse: 'teamChatAnsweredGone' });
 replyTo(1); await box(screen).fill('--- The message I am answering ---\nmine');
 await expect.poll(() => Object.values(localStorage).join('')).toContain('mine');
 for (const one of drawn.splice(0)) await one.unmount();
 const again = await draw();
 await expect.poll(tile).toBe('KarimStart with the budget.');
 await expect.element(box(again)).toHaveValue('--- The message I am answering ---\nmine');
 await userEvent.upload(again.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(['x'], 'brief.txt', { type: 'text/plain' }));
 await expect.poll(() => document.querySelectorAll('.att')).toHaveLength(2);
 await box(again).click(); await userEvent.keyboard('{Enter}');
 await expect.poll(() => world.sent).toHaveLength(1);
 expect(world.sent[0]).toEqual({ message: '--- The message I am answering ---\nmine', answers: 1 });
 await expect.element(again.getByText('The message you are replying to is no longer in this chat. Remove the reply to send your words.')).toBeVisible();
 expect(tile()).toBe('KarimStart with the budget.');
 await expect.element(box(again)).toHaveValue('--- The message I am answering ---\nmine');
});

test('a press on what a message answers goes to it, an older page read first, and says when it is gone with its line kept', async () => {
 const to: Answered = { id: 1, own: false, name: 'Karim', quote: 'Start with the budget.' };
 const { world } = await open({ messages: [person(60, 'Laila', 'Agreed.', { answers: to }), person(61, 'Karim', 'And this', { answers: { id: 999, own: true, name: '', quote: '**Done** already' } }), ...Array.from({ length: 12 }, (_, n) => agent(70 + n, `Later ${n}`))], older: [person(1, 'Karim', 'Start with the budget.')] });
 expect(world.sent).toEqual([]);
 card(61)!.click();
 await expect.poll(() => turn(61).querySelector('.cite__m')!.textContent).toBe('That message is no longer in this chat.');
 expect(card(61)!.textContent).toContain('Mona'); expect(card(61)!.querySelector('.answers__w')!.textContent).toBe('Done already');
 card(60)!.click();
 await expect.poll(() => turn(1)?.dataset.cited).toBe('');
 expect(document.activeElement).toBe(turn(1));
 await expect.poll(() => turn(60).querySelector('.cite__m')!.textContent).toBe('');
});

test('the picker puts one of the six, changes it and takes it off, each shown at once with its count and never on the reader\'s own message', async () => {
 const { screen, world } = await open({ messages: [chat[0], agent(2, 'Ready', { reaction: free(2, { agent: 'done', others: [{ reaction: 'good', name: 'Karim' }, { reaction: 'good', name: long }, { reaction: 'idea', name: 'Nour' }] }) }), chat[2]] });
 expect(turn(3).querySelector('[data-react]')).toBeNull(); expect(turn(3).querySelector('[data-answer]')).not.toBeNull();
 expect(chips(2)).toEqual([`Good, 2: Karim and ${long}`, 'Idea, 1: Nour', 'Mona reacted: Done']);
 const pick = async (name: string) => { turn(2).querySelector<HTMLButtonElement>('[data-react]')!.click(); await screen.getByRole('button', { name, exact: true }).click(); };
 await pick('Good');
 await expect.poll(() => chips(2)[0]).toBe(`Good, 3: You, Karim, and ${long}`);
 await pick('Idea');
 await expect.poll(() => chips(2)).toEqual([`Good, 2: Karim and ${long}`, 'Idea, 2: You and Nour', 'Mona reacted: Done']);
 await pick('Idea');
 await expect.poll(() => chips(2)[1]).toBe('Idea, 1: Nour');
 expect(world.reacted.map(({ message, reaction }) => [message, reaction])).toEqual([[2, 'good'], [2, 'idea'], [2, null]]);
 turn(1).querySelector<HTMLButtonElement>('[data-react]')!.click();
 await expect.element(screen.getByRole('group', { name: /^React to Karim’s .* message$/ })).toBeVisible();
});

test('who reacted is shown under the pointer, for the keyboard and by a press, and Escape or a press elsewhere puts it away', async () => {
 const { screen } = await open({ messages: [chat[0], agent(2, 'Ready', { reaction: free(2, { mine: 'good', others: [{ reaction: 'good', name: 'Karim' }] }) })] });
 const chip = screen.getByRole('button', { name: 'Good, 2: You and Karim' }); const who = () => [...document.querySelectorAll('.rx-who bdi')].map(name => name.textContent);
 await userEvent.hover(chip); await expect.poll(who).toEqual(['You', 'Karim']);
 await userEvent.unhover(chip); await expect.poll(who).toEqual([]);
 await chip.click(); await userEvent.unhover(chip); await expect.poll(who).toEqual(['You', 'Karim']);
 await userEvent.keyboard('{Escape}'); await expect.poll(who).toEqual([]);
 await chip.click(); await expect.poll(who).toHaveLength(2);
 document.querySelector('.priv-line')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await expect.poll(who).toEqual([]);
 (chip.element() as HTMLElement).focus(); await userEvent.tab(); await userEvent.tab({ shift: true });
 expect(document.activeElement).toBe(chip.element()); await expect.poll(who).toEqual(['You', 'Karim']);
});

test('one that was not kept goes back to what it was and says why; another Member\'s, on an older message too, comes with the next read', async () => {
 const { world, screen } = await open({ react: 'teamChatReactFailed', older: [agent(0, 'The oldest')] });
 turn(2).querySelector<HTMLButtonElement>('[data-react]')!.click(); await screen.getByRole('button', { name: 'Love it' }).click();
 await expect.poll(() => [...document.querySelectorAll('[aria-live="polite"]')].map(line => line.textContent).join('')).toContain('Your reaction was not saved. Try again.');
 await expect.poll(() => chips(2)).toEqual([]);
 await screen.getByRole('button', { name: /earlier/i }).click(); await expect.poll(() => !!turn(0)).toBe(true);
 world.changed = [[0, { mine: null, others: [{ reaction: 'good', name: 'Karim' }] }]];
 world.messages = [chat[0], agent(2, 'Ready', { reaction: free(2, { others: [{ reaction: 'good', name: 'Karim' }] }) }), chat[2]];
 await expect.poll(() => chips(2), { timeout: 9000 }).toEqual(['Good, 1: Karim']);
 expect(chips(0)).toEqual(['Good, 1: Karim']);
 expect(new URL(world.asked.at(-1)!, 'http://x').searchParams.get('reacted')).toMatch(/^2026-12-25T10:00:0\d\+00:00$/);
});

test('a Viewer sees what a message answers and who reacted, and is offered neither', async () => {
 await open({ writer: false, messages: [chat[0], agent(2, 'Ready', { reaction: { row: 2, mine: null, agent: null, others: [{ reaction: 'good', name: 'Karim' }] } }), person(3, 'Laila', 'Fine', { answers: { id: 2, own: true, name: '', quote: 'Ready' } })] });
 expect(chips(2)).toEqual(['Good, 1: Karim']); expect(card(3)!.textContent).toContain('Mona');
 expect(document.querySelector('[data-react],[data-answer]')).toBeNull();
});

test('a command is not sent as a reply, and says how to go on', async () => {
 const { screen, world } = await open();
 replyTo(1); await box(screen).fill('/version now'); await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByText('A command cannot be sent as a reply.')).toBeVisible();
 await screen.getByRole('button', { name: 'Remove the reply' }).last().click();
 await expect.poll(tile).toBeNull(); expect(world.sent).toEqual([]);
});

test('names and lines in either direction stay inside the chat at 390, 900 and 1440 px, and every target is 44 px on a phone', async () => {
 const others = ['good', 'notRight', 'love', 'done', 'looking', 'idea'].flatMap(reaction => [{ reaction: reaction as 'good', name: long }, { reaction: reaction as 'good', name: 'Maximiliana Featherstonehaugh-Cholmondeley of the Marketing Department' }]);
 const messages = [person(1, long, 'ابدأ بالميزانية ثم راجع النتائج مع الفريق كله قبل يوم الأحد القادم من فضلكم جميعاً بدون تأخير'), agent(2, 'Ready', { reaction: free(2, { others, agent: 'love' }) }), person(3, 'Laila', 'Agreed, thank you', { answers: { id: 1, own: false, name: long, quote: 'ابدأ بالميزانية ثم راجع النتائج مع الفريق كله قبل يوم الأحد القادم من فضلكم جميعاً بدون تأخير' } })];
 const { screen } = await open({ messages });
 replyTo(1); await expect.poll(tile).toContain('ابدأ');
 for (const width of [390, 900, 1440]) {
  await page.viewport(width, 760);
  const frame = document.querySelector('.transcript')!.getBoundingClientRect();
  const chip = turn(2).querySelector<HTMLButtonElement>('.rx')!; chip.click(); await expect.poll(() => document.querySelector('.rx-who')).not.toBeNull();
  for (const one of document.querySelectorAll('.answers, .rx, .rx-who, .att--answer')) { const { left, right, width: wide } = one.getBoundingClientRect(); expect(wide).toBeGreaterThan(0); expect(left).toBeGreaterThanOrEqual(frame.left - 1); expect(right).toBeLessThanOrEqual(frame.right + 1); }
  expect(document.querySelector('.transcript')!.scrollWidth).toBeLessThanOrEqual(Math.ceil(frame.width));
  // Nothing is left over in the line beside a name cut short.
  { const line = card(3)!; const from = (inner: Element) => inner.getBoundingClientRect(); const style = getComputedStyle(line);
   expect(from(line).right - from(line.querySelector('.answers__w')!).right).toBeLessThanOrEqual(parseFloat(style.paddingRight) + 2);
   expect(from(line.querySelector('.gw-icon')!).left - from(line).left).toBeLessThanOrEqual(parseFloat(style.paddingLeft) + 2); }
  expect(getComputedStyle(card(3)!.querySelector('.answers__w')!).direction).toBe('rtl');
  chip.click();
  if (width === 390) {
   expect(card(3)!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
   for (const one of turn(2).querySelectorAll<HTMLElement>('.rx--team, [data-react], [data-answer]')) { const grown = -parseFloat(getComputedStyle(one, '::before').top); expect(one.getBoundingClientRect().height + 2 * grown).toBeGreaterThanOrEqual(44); }
  }
 }
 expect(screen).toBeTruthy();
});
