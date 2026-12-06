import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { QueuePanel, type QueuePanelActs } from '@/app/conversation/queue';
import { changeQueue, queueActs, readQueue, useQueue } from '@/app/conversation/queue-store';
import { LanguageProvider } from '@/lib/i18n-client';
import type { Language } from '@/lib/i18n.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';

// #1500: the queue above the box, on its own (design-reference-conversation: 3-steer-queue-shelf, the queue panel). The
// person's browser keeps it beside their unsent draft; the panel draws it and changes it. Handing a message to the Engine,
// Edit in the box and Stop are the composer's, proven in tests/conversation-queue.spec.ts.
afterEach(() => { vi.restoreAllMocks(); });

function Harness({ person, conversation, busy, held, acts }: { person: string, conversation: string, busy: boolean, held: boolean, acts: QueuePanelActs }) {
 const [queue, change] = useQueue(person, conversation);
 return <QueuePanel queue={queue} change={change} busy={busy} held={held} agent="Ads" editing={null} acts={acts}/>;
}
const panel = async ({ person = 'p1', conversation = 'c1', busy = true, held = false, language = 'en' as Language, acts = { edit: vi.fn(), sendNow: vi.fn(), resume: vi.fn() } } = {}) => {
 const screen = await render(<div className="gw"><LanguageProvider language={language}><Harness person={person} conversation={conversation} busy={busy} held={held} acts={acts}/></LanguageProvider></div>);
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
 expect(screen.getByRole('button', { name: /2 queued/ }).query()?.getAttribute('title')).toBe('Kept in this browser, and sent only while this Conversation is open here');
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
 await screen.getByRole('button', { name: 'Delete queued message 2' }).click();
 expect(words()).toEqual(['one', 'three']);
 await expect.poll(() => text(screen.getByText('Queued message deleted'))).not.toBe('');
 expect([...screen.container.querySelectorAll('.queue__list > li')].map(row => row.className)).toEqual(['qrow', 'qundo', 'qrow']);
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(words()).toEqual(['one', 'two', 'three']);
});

test('Send next while a Turn runs puts a message first, marked Next', async () => {
 queued('one', 'two', 'three');
 const { screen } = await panel();
 await screen.getByRole('button', { name: /3 queued/ }).click();
 await screen.getByRole('button', { name: 'More for queued message 3' }).click();
 const menu = screen.getByRole('menu', { name: 'Queued message 3' });
 await expect.poll(() => text(menu.getByRole('menuitem', { name: /Send next/ }))).toMatch(/Goes right after this Turn/);
 await menu.getByRole('menuitem', { name: /Send next/ }).click();
 expect(words()).toEqual(['three', 'one', 'two']);
 await expect.poll(() => text(screen.container.querySelector('.qrow'))).toMatch(/Next/);
 // Deleted and brought back, it is Next again.
 await screen.getByRole('button', { name: 'Delete queued message 1' }).click();
 await screen.getByRole('button', { name: 'Undo' }).click();
 expect(words()).toEqual(['three', 'one', 'two']);
 await expect.poll(() => text(screen.container.querySelector('.qrow'))).toMatch(/Next/);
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

test('held, it says when the messages go and marks each Held', async () => {
 queued('one');
 const held = await panel({ held: true });
 await expect.poll(() => text(held.screen.getByRole('region', { name: 'Queued messages' }))).toMatch(/1 held/);
 await expect.poll(() => text(held.screen.container.querySelector('.queue__next'))).toBe('Sends when Ads finishes this reply');
 await held.screen.getByRole('button', { name: /1 held/ }).click();
 await expect.poll(() => text(held.screen.container.querySelector('.qrow'))).toMatch(/Held/);
});

test('Edit hands the row to the box; the row is drawn in Egyptian Arabic too', async () => {
 queued('one', 'two');
 const { screen, acts } = await panel({ language: 'ar' });
 await expect.poll(() => screen.container.querySelector('.queue')?.getAttribute('aria-label')).toBe('رسايل في الطابور');
 await expect.poll(() => text(screen.container.querySelector('.queue__count'))).toBe('رسالتين في الطابور');
 await screen.getByRole('button', { name: /رسالتين في الطابور/ }).click();
 await userEvent.click(screen.getByRole('button', { name: 'عدّل الرسالة 2 في الطابور' }));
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
