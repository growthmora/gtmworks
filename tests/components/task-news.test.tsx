import { beforeEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ToastHost } from '@/app/toast';
import TaskNews from '@/app/task-news';
import { movedByHand } from '@/lib/task-news';

// #4908: a person hears of the Tasks they made, once in this browser, as a toast here or a notification while away. The
// boards' read and this browser's subscription are stood in for; what the person sees is the toast and the notification.
const page = vi.hoisted(() => ({ read: {} as { cards?: object[], at?: number }, push: vi.fn(), state: 'off' }));
vi.mock('@/app/board-read', () => ({ useEveryBoardCards: () => page.read }));
vi.mock('@/addons/plan-board/public/page/push-client.js', () => ({ pushState: async () => page.state }));
const router = { push: page.push };
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/c/nile/chat' }));

const at = Date.parse('2026-12-24T09:00:00Z'); const minute = 60000;
const card = (id: string, title: string, column: string, more: object = {}) => ({ id, title, column, symbol: null, made: true, board: { slug: 'default', name: 'Default' }, ...more });
let company = ''; let companies = 0; let away = false; let seen: DocumentVisibilityState = 'visible';
beforeEach(() => {
 company = `c-${++companies}`; away = false; seen = 'visible'; page.state = 'off'; page.push.mockReset();
 vi.spyOn(document, 'hasFocus').mockImplementation(() => !away);
 vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => seen);
});
// A tab of gtmworks as one read of the boards finds it.
const tab = async (minutes: number, cards: object[]) => {
 page.read = { cards, at: at + minutes * minute };
 return await render(<div className="gw"><TaskNews slug="nile" company={company} person="p-1"/><ToastHost/></div>);
};
const toasted = () => document.querySelector('.toast > span')?.textContent?.replace(/[\u2066-\u2069]/g, '') ?? '';
const quiet = async () => { await new Promise(done => setTimeout(done, 150)); expect(toasted()).toBe(''); };

test('a Task the person made is told once when it is done, and its toast opens it; no other Task is told', async () => {
 const before = [card('t_1', 'Launch email', 'running'), card('t_2', 'Old report', 'done'), card('t_3', 'Ad set', 'running', { made: undefined })];
 const first = await tab(0, before); await quiet(); await first.unmount();
 const after = [card('t_1', 'Launch email', 'done'), before[1], card('t_3', 'Ad set', 'done', { made: undefined })];
 const screen = await tab(1, after);
 await expect.poll(toasted).toBe('“Launch email” is done');
 await screen.getByRole('button', { name: 'Open task' }).click();
 expect(page.push).toHaveBeenCalledWith('/c/nile/work/kanban?card=t_1&board=default'); await screen.unmount();
 // The same tab after a reconnect, another tab, or a read that left the server earlier.
 for (const minutes of [2, 1, 0]) { const again = await tab(minutes, minutes ? after : before); await quiet(); await again.unmount(); }
 const last = await tab(3, after); await quiet(); await last.unmount();
});

test('Lead\'s dock, a frame in the page, leaves the news to the page itself', async () => {
 const first = await tab(0, [card('t_1', 'Launch email', 'running')]); await quiet(); await first.unmount();
 const after = [card('t_1', 'Launch email', 'done')]; const name = window.name;
 window.name = 'gw-dock';
 try { const dock = await tab(1, after); await quiet(); await dock.unmount(); } finally { window.name = name; }
 const own = await tab(2, after); await expect.poll(toasted).toBe('“Launch email” is done'); await own.unmount();
});

test('blocked and stopped after failing are said as they are, and a Run the Engine starts again is not told', async () => {
 const first = await tab(0, [card('t_1', 'Price page', 'running')]); await first.unmount();
 const retried = await tab(1, [card('t_1', 'Price page', 'ready')]); await quiet(); await retried.unmount();
 const failed = await tab(2, [card('t_1', 'Price page', 'blocked', { symbol: { kind: 'failed' } })]);
 await expect.poll(toasted).toBe('“Price page” stopped after failing'); await failed.unmount();
 const going = await tab(3, [card('t_1', 'Price page', 'running')]); await quiet(); await going.unmount();
 const asked = await tab(4, [card('t_1', 'Price page', 'triage', { symbol: { kind: 'question' } })]);
 await expect.poll(toasted).toBe('“Price page” is blocked'); await asked.unmount();
});

test('what the person moved by hand, and a done Task brought back from the archive, are no news', async () => {
 const first = await tab(0, [card('t_1', 'Newsletter', 'ready')]); await first.unmount();
 movedByHand(['t_1'], 'done');
 const moved = await tab(1, [card('t_1', 'Newsletter', 'done'), card('t_9', 'From the archive', 'done', { completedAt: at / 1000 - 86400 })]); await quiet(); await moved.unmount();
});

test('several at once are told one after another, each opening its own Task, and past a few the rest are one that opens the board', async () => {
 const first = await tab(0, []); await first.unmount();
 const some = await tab(1, [card('t_1', 'Brief', 'done'), card('t_2', 'Photos', 'blocked')]);
 await expect.poll(toasted).toBe('“Brief” is done');
 await some.getByRole('button', { name: 'Open task' }).click(); expect(page.push).toHaveBeenLastCalledWith('/c/nile/work/kanban?card=t_1&board=default');
 await expect.poll(toasted).toBe('“Photos” is blocked');
 await some.getByRole('button', { name: 'Open task' }).click(); expect(page.push).toHaveBeenLastCalledWith('/c/nile/work/kanban?card=t_2&board=default');
 await quiet(); await some.unmount();
 const many = await tab(2, [1, 2, 3, 4, 5, 6].map(n => card(`t_m${n}`, `Copy ${n}`, 'done')));
 for (const n of [1, 2, 3]) { await expect.poll(toasted).toBe(`“Copy ${n}” is done`); await many.getByRole('button', { name: 'Open task' }).click(); }
 await expect.poll(toasted).toBe('3 more of your tasks have news');
 await userEvent.click(many.getByRole('button', { name: 'Open Kanban' })); expect(page.push).toHaveBeenLastCalledWith('/c/nile/work/kanban');
});

test('out of sight it is a notification that opens the Task where the device has them on, and waits for the page where not', async () => {
 const shown = vi.fn(async () => undefined); away = true; seen = 'hidden';
 vi.spyOn(navigator.serviceWorker, 'getRegistration').mockResolvedValue({ showNotification: shown } as never);
 const done = [card('t_1', 'Webinar', 'done')];
 const first = await tab(0, []); await new Promise(next => setTimeout(next, 1700)); await first.unmount();
 const off = await tab(1, done); await new Promise(next => setTimeout(next, 1700)); expect(shown).not.toHaveBeenCalled(); expect(toasted()).toBe(''); await off.unmount();
 page.state = 'on';
 const on = await tab(2, done);
 await expect.poll(() => shown.mock.calls.length, { timeout: 4000 }).toBe(1);
 expect(shown).toHaveBeenCalledWith('“Webinar” is done', expect.objectContaining({ tag: 'task-t_1', data: { url: `${location.origin}/c/nile/work/kanban?card=t_1&board=default` } }));
 expect(toasted()).toBe(''); await on.unmount();
});
