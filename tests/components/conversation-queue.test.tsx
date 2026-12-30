import { useContext } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ConversationComposer } from '@/app/conversation/composer';
import { ChatSay } from '@/app/conversation/request-box';
import type { MessageBoxHandle } from '@/app/conversation-composer';
import { QueuePanel, type QueuePanelActs } from '@/app/conversation/queue';
import { changeQueue, nextUp, queueActs, readQueue, useQueue } from '@/app/conversation/queue-store';
import { untilDrawn } from './fake-clock';
import '@/app/tokens.css';
import '@/app/shell.css';

// #1500: the queue above the box, on its own (design-reference-conversation: 3-steer-queue-shelf, the queue panel). The
// person's browser keeps it beside their unsent draft; the panel draws it and changes it. Handing a message to the Engine,
// Edit in the box and Stop are the composer's, proven in tests/conversation-queue.spec.ts.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/conversations/c1', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Harness({ person, conversation, busy, held, acts }: { person: string, conversation: string, busy: boolean, held: boolean, acts: QueuePanelActs }) {
 const [queue, change] = useQueue(person, conversation);
 return <QueuePanel queue={queue} change={change} busy={busy} held={held} agent="Ads" editing={null} acts={acts}/>;
}
// The panel sits above the box with the thread above it, and a row's menu opens upward: the harness leaves it room.
type Mocked = ReturnType<typeof vi.fn<(...args: any[]) => void>>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Acts = { edit: Mocked, sendNow: Mocked, resume: Mocked, steer?: Mocked };
const panel = async ({ person = 'p1', conversation = 'c1', busy = true, held = false, acts = { edit: vi.fn(), sendNow: vi.fn(), resume: vi.fn() } as Acts }: { person?: string, conversation?: string, busy?: boolean, held?: boolean, acts?: Acts } = {}) => {
 const screen = await render(<div className="gw" style={{ paddingTop: 320 }}><><Harness person={person} conversation={conversation} busy={busy} held={held} acts={acts}/></></div>);
 return { screen, acts };
};
const queued = (...texts: string[]) => { for (const text of texts) changeQueue('p1', 'c1', queue => queueActs.add(queue, text)); };
const words = () => readQueue('p1', 'c1').entries.map(entry => entry.text);
// The words an element holds now, from a locator or the element itself; '' when it is not drawn.
const text = (at: { query: () => Element | null } | Element | null) => ((at instanceof Element || !at ? at : at.query())?.textContent ?? '');
const rows = (screen: { container: HTMLElement }) => [...screen.container.querySelectorAll('.qrow__text')].map(row => row.textContent);

test('nothing queued draws nothing; two queued read "2 queued" with the next one, and open into numbered rows in sending order', async () => {
 const { screen } = await panel();
 expect(screen.container.querySelector('.queue')).toBeNull();
 queued('Draft the welcome email', 'Then the follow-up');
 await expect.poll(() => text(screen.getByRole('region', { name: 'Queued messages' }))).toMatch(/2 queued/);
 await expect.poll(() => text(screen.container.querySelector('.queue__next'))).toBe('Draft the welcome email');
 // Its head says where the queue is kept and when it sends.
 expect(screen.getByRole('button', { name: /2 queued/ }).query()?.getAttribute('title')).toBe('Kept in this browser, sent only while this Conversation is open');
 await screen.getByRole('button', { name: /2 queued/ }).click();
 expect(rows(screen)).toEqual(['Draft the welcome email', 'Then the follow-up']);
 expect([...screen.container.querySelectorAll('.qrow__n')].map(number => number.textContent)).toEqual(['1', '2']);
 // A row's words open in place.
 const first = screen.getByRole('button', { name: 'Queued message 1: Draft the welcome email' });
 await first.click();
 await expect.poll(() => first.query()?.getAttribute('aria-expanded')).toBe('true');
});

test('Delete takes a row away at once with Undo in its place, which puts it back where it was', async () => {
 queued('one', 'two', 'three');
 const { screen } = await panel();
 await screen.getByRole('button', { name: /3 queued/ }).click();
 await screen.getByRole('button', { name: 'Remove queued message 2' }).click();
 expect(words()).toEqual(['one', 'three']);
 await expect.poll(() => text(screen.getByText('Queued message removed'))).not.toBe('');
 expect([...screen.container.querySelectorAll('.queue__list > li')].map(row => row.className)).toEqual(['qrow', 'qundo', 'qrow']);
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(words()).toEqual(['one', 'two', 'three']);
});

test('Undo puts a message back among those still waiting, and a paused queue stays paused', async () => {
 queued('one', 'two', 'three');
 const { screen } = await panel();
 await screen.getByRole('button', { name: /3 queued/ }).click();
 await screen.getByRole('button', { name: 'Remove queued message 2' }).click();
 // The first one goes to the Engine meanwhile: "two" comes back before "three", not after it.
 changeQueue('p1', 'c1', queue => queueActs.remove(queue, queue.entries[0].id));
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(words()).toEqual(['two', 'three']);
 // The last message of a paused queue, deleted and brought back, waits for Resume as before.
 changeQueue('p1', 'c1', queue => queueActs.remove(queue, queue.entries[1].id));
 changeQueue('p1', 'c1', queueActs.pause);
 await expect.poll(() => text(screen.container.querySelector('.queue__head .tag'))).toBe('Paused');
 await screen.getByRole('button', { name: 'Remove queued message 1' }).click();
 expect(readQueue('p1', 'c1')).toEqual({ entries: [], paused: false });
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(readQueue('p1', 'c1').paused).toBe(true);
 expect(words()).toEqual(['two']);
});

test('a message on its way to the Engine stays kept but is no longer drawn in the panel', async () => {
 queued('one', 'two');
 changeQueue('p1', 'c1', queue => queueActs.handing(queue, queue.entries[0].id, true));
 const { screen } = await panel();
 await expect.poll(() => text(screen.container.querySelector('.queue__count'))).toBe('1 queued');
 await expect.poll(() => text(screen.container.querySelector('.queue__next'))).toBe('two');
 expect(words()).toEqual(['one', 'two']);
 expect(readQueue('p1', 'c1').entries[0].handing).toBe(true);
});

test('a hand-off with no answer is kept unsure; one the Engine refused is not', () => {
 queued('one', 'two');
 const [first, second] = readQueue('p1', 'c1').entries;
 changeQueue('p1', 'c1', queue => queueActs.handing(queueActs.handing(queue, first.id, true), first.id, false, { unsure: true }));
 changeQueue('p1', 'c1', queue => queueActs.handing(queueActs.handing(queue, second.id, true), second.id, false));
 const [unsure, refused] = readQueue('p1', 'c1').entries;
 expect([unsure.unsure, unsure.handing, refused.unsure, refused.handing]).toEqual([true, undefined, undefined, undefined]);
 expect(unsure.key).toBe(first.key);
 // Asked again, it is on its way under the same key.
 changeQueue('p1', 'c1', queue => queueActs.handing(queue, first.id, true));
 expect(readQueue('p1', 'c1').entries[0]).toEqual({ id: first.id, key: first.key, text: 'one', at: first.at, handing: true });
});

test('a message the Engine may have already is kept "Maybe sent" for its person under a new send key: the queue goes on past it, and Send next or Edit makes it theirs again', async () => {
 queued('one', 'two');
 const [first] = readQueue('p1', 'c1').entries;
 changeQueue('p1', 'c1', queue => queueActs.doubt(queueActs.handing(queue, first.id, true), first.id));
 const doubted = readQueue('p1', 'c1').entries[0];
 // Sent again, it is a new message to the server, never answered with the Turn its old key may have started.
 expect(doubted).toEqual({ id: first.id, key: doubted.key, text: 'one', at: first.at, doubt: true });
 expect(doubted.key).not.toBe(first.key);
 expect(nextUp(readQueue('p1', 'c1'))?.text).toBe('two');
 const { screen } = await panel();
 await expect.poll(() => text(screen.container.querySelector('.queue__next'))).toBe('two');
 await screen.getByRole('button', { name: /2 queued/ }).click();
 const mark = screen.getByText('Maybe sent');
 await expect.poll(() => mark.query()?.getAttribute('title')).toBe('Ads may have this already. Send next sends it again.');
 changeQueue('p1', 'c1', queue => queueActs.first(queue, first.id));
 expect([readQueue('p1', 'c1').entries[0].doubt, nextUp(readQueue('p1', 'c1'))?.text]).toEqual([undefined, 'one']);
 changeQueue('p1', 'c1', queue => queueActs.edit(queueActs.doubt(queue, first.id), first.id, 'one, edited'));
 expect(readQueue('p1', 'c1').entries[0].doubt).toBeUndefined();
 changeQueue('p1', 'c1', queue => queueActs.handing(queueActs.doubt(queue, first.id), first.id, true));
 expect(readQueue('p1', 'c1').entries[0]).toMatchObject({ handing: true });
 expect(readQueue('p1', 'c1').entries[0].doubt).toBeUndefined();
});

test('Send next while a Turn runs puts a message first, marked Next', async () => {
 queued('one', 'two', 'three');
 const { screen } = await panel();
 await screen.getByRole('button', { name: /3 queued/ }).click();
 await screen.getByRole('button', { name: 'More for queued message 3' }).click();
 const menu = screen.getByRole('menu', { name: 'Queued message 3' });
 await expect.poll(() => text(menu.getByRole('menuitem', { name: /Send next/ }))).toBe('Send next');
 await menu.getByRole('menuitem', { name: /Send next/ }).click();
 expect(words()).toEqual(['three', 'one', 'two']);
 await expect.poll(() => text(screen.container.querySelector('.qrow'))).toMatch(/Next/);
 // Deleted and brought back, it is Next again.
 await screen.getByRole('button', { name: 'Remove queued message 1' }).click();
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(words()).toEqual(['three', 'one', 'two']);
 await expect.poll(() => text(screen.container.querySelector('.qrow'))).toMatch(/Next/);
});

test('Steer with this sends a queued message into the running Turn, and is offered only while the Agent works', async () => {
 queued('one', 'two');
 const steer = vi.fn();
 const { screen } = await panel({ acts: { edit: vi.fn(), sendNow: vi.fn(), resume: vi.fn(), steer } });
 await screen.getByRole('button', { name: /2 queued/ }).click();
 await screen.getByRole('button', { name: 'More for queued message 2' }).click();
 const item = screen.getByRole('menu', { name: 'Queued message 2' }).getByRole('menuitem', { name: /Steer with this/ });
 await expect.poll(() => text(item)).toBe('Steer with this');
 await item.click();
 expect(steer).toHaveBeenCalledWith(expect.objectContaining({ text: 'two' }));
});

test('with no Turn running, Steer with this says it waits for the Agent and does nothing', async () => {
 queued('one');
 const steer = vi.fn();
 const { screen } = await panel({ busy: false, acts: { edit: vi.fn(), sendNow: vi.fn(), resume: vi.fn(), steer } });
 await screen.getByRole('button', { name: /1 queued/ }).click();
 await screen.getByRole('button', { name: 'More for queued message 1' }).click();
 const item = screen.getByRole('menu', { name: 'Queued message 1' }).getByRole('menuitem', { name: /Steer with this/ });
 await expect.poll(() => text(item)).toMatch(/Only while Ads works/);
 expect(item.query()?.getAttribute('aria-disabled')).toBe('true');
 (item.element() as HTMLElement).click();
 expect(steer).not.toHaveBeenCalled();
});

test('Send next with no Turn running sends that message now, alone', async () => {
 queued('one', 'two', 'three');
 const idle = await panel({ busy: false });
 await idle.screen.getByRole('button', { name: /3 queued/ }).click();
 await idle.screen.getByRole('button', { name: 'More for queued message 2' }).click();
 const now = idle.screen.getByRole('menu', { name: 'Queued message 2' }).getByRole('menuitem', { name: /Send next/ });
 await expect.poll(() => text(now)).toMatch(/Sends now; the rest stay paused/);
 await now.click();
 expect(idle.acts.sendNow).toHaveBeenCalledWith(expect.objectContaining({ text: 'two' }));
});

test('paused, the head says so with Resume', async () => {
 queued('one');
 changeQueue('p1', 'c1', queueActs.pause);
 const paused = await panel({ busy: false });
 await expect.poll(() => text(paused.screen.container.querySelector('.queue__head .tag'))).toBe('Paused');
 await paused.screen.getByRole('button', { name: 'Resume' }).click();
 expect(paused.acts.resume).toHaveBeenCalled();
});

test('what is written, or sent next, after a Stop goes past the messages it paused, marked Next; the next Stop holds it back with them', async () => {
 queued('one', 'two');
 changeQueue('p1', 'c1', queueActs.pause);
 const goes = () => nextUp(readQueue('p1', 'c1'))?.text;
 expect(goes(), 'nothing that waited goes on its own').toBeUndefined();
 queued('three');
 expect(goes()).toBe('three');
 // The closed panel says both: what is paused, and what goes next.
 const { screen } = await panel();
 const head = screen.container.querySelector('.queue__toggle') as HTMLElement;
 await expect.poll(() => [...head.querySelectorAll('.tag')].map(tag => tag.textContent)).toEqual(['Paused', 'Next']);
 expect(text(head.querySelector('.queue__next'))).toBe('three');
 await screen.getByRole('button', { name: /3 queued/ }).click();
 const marks = () => [...screen.container.querySelectorAll('.qrow')].map(row => text(row.querySelector('.tag')));
 expect(marks()).toEqual(['', '', 'Next']);
 // Send next while a Turn runs: "two" goes after it, though the queue is paused.
 await screen.getByRole('button', { name: 'More for queued message 2' }).click();
 await screen.getByRole('menuitem', { name: /Send next/ }).click();
 expect([goes(), readQueue('p1', 'c1').paused]).toEqual(['two', true]);
 // Its hand-off refused for a Turn that still runs, or its answer lost, it is still the one that goes.
 const two = readQueue('p1', 'c1').entries[0].id;
 changeQueue('p1', 'c1', queue => queueActs.handing(queueActs.handing(queue, two, true), two, false, { unsure: true }));
 expect(goes()).toBe('two');
 // A second Stop holds everything back.
 changeQueue('p1', 'c1', queueActs.pause);
 expect([goes(), readQueue('p1', 'c1').paused, words()]).toEqual([undefined, true, ['two', 'one', 'three']]);
 // With only messages written since left, nothing is paused any more.
 queued('four');
 for (const _ of [1, 2, 3]) { void _; changeQueue('p1', 'c1', queue => queueActs.remove(queue, queue.entries[0].id)); }
 expect(readQueue('p1', 'c1').paused).toBe(false);
 await expect.poll(() => text(head)).toBe('1 queued');
});

test('held, it says when the messages go and marks each Held', async () => {
 queued('one');
 const held = await panel({ held: true });
 await expect.poll(() => text(held.screen.getByRole('region', { name: 'Queued messages' }))).toMatch(/1 held/);
 await expect.poll(() => text(held.screen.container.querySelector('.queue__next'))).toBe('Sends when Ads finishes this reply');
 await held.screen.getByRole('button', { name: /1 held/ }).click();
 await expect.poll(() => text(held.screen.container.querySelector('.qrow'))).toMatch(/Held/);
});

test('Edit hands the row to the box', async () => {
 queued('one', 'two');
 const { screen, acts } = await panel();
 await expect.poll(() => screen.container.querySelector('.queue')?.getAttribute('aria-label')).toBe('Queued messages');
 await expect.poll(() => text(screen.container.querySelector('.queue__count'))).toBe('2 queued');
 await screen.getByRole('button', { name: /2 queued/ }).click();
 await userEvent.click(screen.getByRole('button', { name: 'Edit queued message 2' }));
 expect(acts.edit).toHaveBeenCalledWith(expect.objectContaining({ text: 'two' }));
});

test('the queue is its person\'s: another person on the same browser finds none, and an edited message goes under a new send key', () => {
 queued('mine');
 expect(readQueue('p2', 'c1').entries).toEqual([]);
 const [entry] = readQueue('p1', 'c1').entries;
 changeQueue('p1', 'c1', queue => queueActs.edit(queue, entry.id, 'mine, edited'));
 const [edited] = readQueue('p1', 'c1').entries;
 expect(edited.text).toBe('mine, edited');
 expect(edited.key).not.toBe(entry.key);
 // The next person's first write lets the first person's queue go.
 changeQueue('p2', 'c1', queue => queueActs.add(queue, 'theirs'));
 expect(readQueue('p1', 'c1').entries).toEqual([]);
 // An emptied queue is not kept paused.
 changeQueue('p2', 'c1', queueActs.pause);
 changeQueue('p2', 'c1', queue => queueActs.remove(queue, queue.entries[0].id));
 expect(readQueue('p2', 'c1')).toEqual({ entries: [], paused: false });
});

// #4650: an App's box tells the Agent "carry on" by itself once its sign-in is done (request-box.tsx ChatSay, #4561), through
// the message box's own send, as the page wires it (app/conversation/view.tsx).
const carryOn = 'Canva is connected. Carry on with what I asked.';
function Press() { const say = useContext(ChatSay); return <button type="button" onClick={() => say?.(carryOn)}>The sign-in ends</button>; }
const chat = async (given: { busy?: boolean, answer?: (words: string) => Promise<string | null> } = {}) => (await chatWithBox(given)).screen;
const chatWithBox = async ({ busy = true, answer }: { busy?: boolean, answer?: (words: string) => Promise<string | null> } = {}) => {
 const box: { current: MessageBoxHandle | null } = { current: null };
 const conversation = { id: 'c1', agent_id: 'a-1', agent_name: 'Ads', face: 'c-1' };
 const record = { conversation, messages: [], usage: null, pending: false, failed: false, working: null, canStop: false };
 const screen = await render(<div className="gw" style={{ paddingTop: 320 }}><><ChatSay value={words => box.current?.say(words)}><Press/>
  <ConversationComposer company="co-1" conversation={conversation} record={record} writer asked={() => {}} sending={() => () => false} box={box} usage={false} steer={answer ? { answer } : undefined}
   turn={{ busy, held: false, person: 'p1' }}/></ChatSay></></div>);
 return { screen, box };
};

test('what the chat says by itself while a queued message is edited is a message of its own: the queued words and the edit stay', async () => {
 queued('one', 'two');
 const screen = await chat();
 await screen.getByRole('button', { name: /2 queued/ }).click();
 await screen.getByRole('button', { name: 'Edit queued message 2' }).click();
 const box = screen.getByRole('textbox', { name: 'Message' });
 await expect.element(box).toHaveValue('two');
 await box.fill('two, shorter');
 await screen.getByRole('button', { name: 'The sign-in ends' }).click();
 await untilDrawn(() => words().length === 3, 'the sentence queued');
 expect(words()).toEqual(['one', 'two', carryOn]);
 await expect.element(box).toHaveValue('two, shorter');
 // The edit is still open, and saved it takes its own message's place.
 await userEvent.click(box);
 await userEvent.keyboard('{Enter}');
 await untilDrawn(() => words()[1] === 'two, shorter', 'the edit saved');
 expect(words()).toEqual(['one', 'two, shorter', carryOn]);
});

test('what the chat says by itself never answers the question the Turn waits on: it waits for its own Turn', async () => {
 const answer = vi.fn(async () => null);
 const screen = await chat({ answer });
 await screen.getByRole('button', { name: 'The sign-in ends' }).click();
 await untilDrawn(() => words().length === 1, 'the sentence queued');
 expect(words()).toEqual([carryOn]);
 expect(answer).not.toHaveBeenCalled();
});

// #5034: a message with cites is one message whole, as one with a file is: it goes now, never into the queue of words, and
// never as the answer to the question the Turn waits on.
test('while the Agent works a message with a cite goes at once, as one with a file does', async () => {
 const posted: { message?: string }[] = [];
 vi.stubGlobal('fetch', vi.fn(async (_url: string, options?: RequestInit) => {
  if (options?.method === 'POST') { const body = options.body; posted.push(body instanceof FormData ? Object.fromEntries(body) : JSON.parse(String(body))); }
  return Response.json({ run: 'r-1' });
 }));
 const { screen, box } = await chatWithBox();
 box.current!.cite({ reply: 2, at: 0, quote: 'the words' });
 await screen.getByRole('textbox', { name: 'Comment (optional)' }).fill('Why?');
 await userEvent.keyboard('{Control>}{Enter}{/Control}');
 await expect.poll(() => posted.filter(each => each.message).length).toBe(1);
 expect(posted.find(each => each.message)!.message).toContain('> the words\n| Why?');
 expect(words()).toEqual([]);
});

// #5400: a question that waits is answered by it, as by one with a file, and nothing is sent behind the Turn that waits.
test('while a question waits a message with a cite answers it', async () => {
 const answer = vi.fn(async () => null);
 const posted: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (_url: string, options?: RequestInit) => { if (options?.method === 'POST') posted.push(String(options.body)); return Response.json({ run: 'r-1' }); }));
 const { screen, box } = await chatWithBox({ answer });
 box.current!.cite({ reply: 2, at: 0, quote: 'the words' });
 await screen.getByRole('textbox', { name: 'Comment (optional)' }).fill('Why?');
 await userEvent.keyboard('{Control>}{Enter}{/Control}');
 await expect.poll(() => answer.mock.calls.length).toBe(1);
 expect(String((answer.mock.calls as unknown[][])[0][0])).toContain('> the words\n| Why?');
 expect(words()).toEqual([]);
 expect(posted.filter(each => each.includes('the words'))).toEqual([]);
});

// #5173: a waiting message names the board its box showed. One that may no longer be named goes from it, and the person is told; one
// that could not be checked just now stays, so a read that fails for a moment takes no board out of a message.
test.for([['carriedUnread', 409, true], ['carriedAgentOff', 409, false]] as const)('a queued message refused with %s: its board stays (%s, %s)', async ([error, status, stays]) => {
 vi.stubGlobal('fetch', vi.fn(async (_at: RequestInfo | URL, sent?: RequestInit) => sent?.method === 'POST' ? Response.json({ error }, { status }) : new Response(null, { status: 404 })));
 changeQueue('p1', 'c1', queue => queueActs.add(queue, 'Add two ideas here', undefined, undefined, undefined, [{ board: { kind: 'whiteboard', id: 'b1', name: 'Autumn map' } }]));
 await chat({ busy: false });
 await untilDrawn(() => readQueue('p1', 'c1').paused, 'the queue paused');
 const [entry] = readQueue('p1', 'c1').entries; expect(entry.text).toBe('Add two ideas here'); expect(entry.carries?.length ?? 0).toBe(stays ? 1 : 0);
});
