import { Profiler, type CSSProperties } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { KanbanBoard, KanbanCard, KanbanColumn } from '@/components/paperclip/KanbanBoard';
import { offerThingBox } from '@/app/beside-board';
import { useEscapeClears } from '@/app/escape-clears';
import type { BoardCarried } from '@/lib/carried-boards.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/board.css';
import '@/app/kanban-look.css';

// #5415: the board carries a Task itself. What the hand does draws nothing but the marks that change, and everything a
// person did with a mouse or a finger is as it was.
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const names = (key: string) => ({ ready: 'Ready', done: 'Done', later: 'Later' })[key] ?? key;
const many = (column: string, count: number) => Array.from({ length: count }, (_, at) => ({ id: `${column}_${at}`, title: `${column} ${at}`, column }));
type Card = ReturnType<typeof many>[number];
type Asked = { onMove?: (...moved: unknown[]) => boolean, drawn?: (name: string) => void, onTrash?: (id: string) => void, writer?: boolean, chosen?: () => void, along?: ReadonlySet<string>, wide?: string };

// Three columns of a board 500 high and 380 wide, so its columns scroll and its sides too: two are in view.
function Under({ cards, onMove = () => true, drawn = () => {}, onTrash, writer = true, chosen, along, wide = '170px' }: Asked & { cards: Card[] }) {
 useEscapeClears(!!chosen, chosen ?? (() => {}));
 return <div className="gw"><div className="board-view" style={{ display: 'flex', flexDirection: 'column', height: 500, width: 380, '--b-col-w': wide } as CSSProperties}>
  <KanbanBoard label="Board" busy={false} cards={cards} columnName={names} onMove={onMove} onTrash={onTrash} carried={along && (id => along.has(id) ? along : null)} message={id => [{ board: { name: 'Board' } as BoardCarried['board'], thing: { id, words: id } }]} trash={{ label: 'Trash', hint: 'Deletes', drop: 'Drop to delete' }}
   renderOverlay={id => <KanbanCard id={id} isOverlay>{cards.find(card => card.id === id)?.title}</KanbanCard>}>
   {['ready', 'done', 'later'].map(column => <Profiler key={column} id={column} onRender={(name, phase) => { if (phase === 'update') drawn(name); }}>
    <KanbanColumn column={column} name={names(column)} count={0}>{cards.filter(card => card.column === column).map(card =>
     <Profiler key={card.id} id={card.id} onRender={(name, phase) => { if (phase !== 'mount') drawn(name); }}><KanbanCard id={card.id} disabled={!writer} style={{ flex: 'none', height: 60 }}><a href="#task">{card.title}</a></KanbanCard></Profiler>)}</KanbanColumn>
   </Profiler>)}
  </KanbanBoard></div></div>;
}

const two = [...many('ready', 20), ...many('done', 20), ...many('later', 2)];
const tile = (id: string) => document.querySelector<HTMLElement>(`[data-card-id="${id}"]`)!;
const body = (column: string) => document.querySelector<HTMLElement>(`.col[data-column="${column}"] .col__body`)!;
const board = () => document.getElementById('board-cols')!;
/** The box that carries the copy of the Task in the hand. */
const carriedBox = () => document.querySelector<HTMLElement>('.kcard--ghost')?.parentElement ?? null;
const said = () => document.querySelector('[role="status"][aria-live]')!.textContent;
const at = (x: number, y: number) => ({ clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, buttons: 1 });
const middle = (node: Element) => { const box = node.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
const down = (id: string) => { const from = middle(tile(id)); tile(id).dispatchEvent(new MouseEvent('mousedown', at(from.x, from.y))); return from; };
const move = (x: number, y: number) => { const event = new MouseEvent('mousemove', at(x, y)); document.dispatchEvent(event); return event; };
const up = (x: number, y: number) => document.dispatchEvent(new MouseEvent('mouseup', at(x, y)));
const escape = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
/** Picks a Task up with the mouse and answers where the hand is. */
async function lift(id: string) { const from = down(id); move(from.x + 6, from.y); await expect.poll(carriedBox).not.toBeNull(); return { x: from.x + 6, y: from.y }; }
const touch = (target: Element, type: string, x: number, y: number) => {
 const one = new Touch({ identifier: 1, target, clientX: x, clientY: y });
 const event = new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' || type === 'touchcancel' ? [] : [one], changedTouches: [one] }); target.dispatchEvent(event); return event;
};
/** The browser's frames, run by the test at the times it names. */
function frames() {
 const waiting = new Map<number, FrameRequestCallback>(); let next = 0;
 vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => { waiting.set(++next, run); return next; });
 vi.stubGlobal('cancelAnimationFrame', (id: number) => { waiting.delete(id); });
 return { asked: () => waiting.size, run(now: number) { const due = [...waiting.values()]; waiting.clear(); for (const run of due) run(now); } };
}

test('picking a Task up, carrying it over others and letting it go draws only the Tasks and columns whose mark changes', async () => {
 const counts = new Map<string, number>();
 const drawn = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
 await render(<Under cards={two} drawn={drawn} onMove={() => false}/>);
 counts.clear();
 // A column is counted too when a Task in it is drawn.
 const touched = () => [...counts.keys()].sort();
 await lift('ready_0');
 await expect.poll(said).toBe('Moving to Ready.');
 // The carried one is dimmed, the one under the hand takes the line and its column says it is over.
 expect(touched().filter(name => !['ready_0', 'ready_1'].includes(name))).toEqual(['ready']);
 counts.clear();
 const to = middle(tile('done_2'));
 move(to.x, to.y - 10);
 await expect.poll(() => tile('done_2').classList.contains('is-drop-before')).toBe(true);
 // The line's old place and its new one, and the two columns: none of the 40 others.
 expect(touched().filter(name => name !== 'ready_1')).toEqual(['done', 'done_2', 'ready']);
 counts.clear();
 up(to.x, to.y - 10);
 await expect.poll(carriedBox).toBeNull();
 expect(touched()).toEqual(['done', 'done_2', 'ready', 'ready_0']);
});

test('the carried copy is moved and leaned by one transform of its own, one hit test a frame, and a resting hand writes nothing', async () => {
 const clock = frames();
 await render(<Under cards={two}/>);
 const from = await lift('ready_0');
 const copy = carriedBox()!;
 expect(copy.style.width).toBe(`${tile('ready_0').offsetWidth}px`);
 expect(getComputedStyle(copy).pointerEvents).toBe('none');
 clock.run(1000);
 const hits = vi.spyOn(document, 'elementFromPoint');
 for (const step of [10, 20, 30, 40]) move(from.x + step, from.y + step);
 expect(hits).not.toHaveBeenCalled();
 clock.run(1016);
 expect(hits).toHaveBeenCalledTimes(1);
 expect(copy.style.transform).toMatch(/^translate3d\(46px, 40px, 0px\) rotate\([\d.]+deg\) scale\(1\.03\)$/);
 expect(Number(copy.style.transform.match(/rotate\(([\d.]+)deg/)![1])).toBeGreaterThan(2);
 expect(copy.style.transition).toBe('');
 expect(document.body.innerHTML).not.toContain('--gw-tilt');
 expect(getComputedStyle(copy.querySelector('.kcard--ghost')!).transform).toBe('none');
 // The lean settles back to 2 degrees, and then no frame is asked for.
 // A second of the screen's frames.
 for (const now of Array.from({ length: 60 }, (_, at) => 1032 + at * 16)) clock.run(now);
 expect(clock.asked()).toBe(0);
 expect(copy.style.transform).toContain('rotate(2deg)');
});

test('a column scrolls by itself at its bottom and top edges, and the board at its sides, by the time that passed', async () => {
 // Wider than a phone, whose board snaps to a whole column.
 await page.viewport(1000, 700);
 const clock = frames();
 await render(<Under cards={two}/>);
 const from = await lift('ready_0');
 const list = body('ready'), edge = list.getBoundingClientRect();
 clock.run(1000);
 // At the edge itself: 2px a millisecond, whatever the screen's own rate. 72px within the board's side: 12px a sixtieth.
 move(from.x, edge.bottom);
 clock.run(1016);
 const start = list.scrollTop;
 clock.run(1026); expect(list.scrollTop - start).toBeCloseTo(20, -0.5);
 const half = list.scrollTop;
 clock.run(1031); expect(list.scrollTop - half).toBeCloseTo(10, -0.5);
 move(from.x, edge.top);
 clock.run(1041); const high = list.scrollTop; clock.run(1051); expect(high - list.scrollTop).toBeCloseTo(20, -0.5);
 const side = board().getBoundingClientRect();
 move(side.right - 20, edge.top + edge.height / 2);
 clock.run(1061); const left = board().scrollLeft; clock.run(1071); expect(board().scrollLeft - left).toBeCloseTo(7.2, -0.5);
 await page.viewport(414, 896);
 up(side.right - 20, edge.top);
});

test('a Task picked up beside an edge scrolls its column only once the hand has moved that way', async () => {
 const clock = frames();
 await render(<Under cards={two}/>);
 const low = 'ready_6', list = body('ready');
 list.scrollTop = 100;
 const edge = list.getBoundingClientRect(), x = middle(tile(low)).x;
 tile(low).dispatchEvent(new MouseEvent('mousedown', at(x, edge.bottom - 5)));
 move(x + 6, edge.bottom - 5);
 await expect.poll(carriedBox).not.toBeNull();
 for (const now of [1000, 1016, 1032]) clock.run(now);
 expect(list.scrollTop).toBe(100);
 move(x + 6, edge.bottom - 2);
 clock.run(1048); clock.run(1064);
 expect(list.scrollTop).toBeGreaterThan(100);
 escape();
});

test('the line follows the Cards that scroll under a resting hand, and the drop lands where it stands then', async () => {
 const onMove = vi.fn(() => true);
 await render(<Under cards={two} onMove={onMove}/>);
 await lift('ready_0');
 const to = middle(tile('done_1'));
 move(to.x, to.y - 10);
 await expect.poll(() => document.querySelector('.is-drop-before')?.getAttribute('data-card-id')).toBe('done_1');
 body('done').scrollTop += 2 * (middle(tile('done_2')).y - middle(tile('done_1')).y);
 await expect.poll(() => document.querySelector('.is-drop-before')?.getAttribute('data-card-id')).toBe('done_3');
 up(to.x, to.y - 10);
 // With the column each Task was drawn in as this one was picked up (#5689).
 expect(onMove.mock.calls).toEqual([['ready_0', 'done', 'done_3', expect.anything(), new Map(two.map(card => [card.id, card.column]))]]);
});

test('a mouse carries after 5px with its main button only, a plain press opens the Task, and the release after a carry does not', async () => {
 await render(<Under cards={two}/>);
 const click = () => { const event = new MouseEvent('click', { bubbles: true, cancelable: true }); tile('ready_0').querySelector('a')!.dispatchEvent(event); const taken = event.defaultPrevented; event.preventDefault(); return !taken; };
 const from = down('ready_0'); move(from.x + 5, from.y); expect(carriedBox()).toBeNull(); up(from.x + 5, from.y);
 expect(click()).toBe(true);
 for (const button of [1, 2]) { tile('ready_0').dispatchEvent(new MouseEvent('mousedown', { ...at(from.x, from.y), button })); move(from.x + 40, from.y); await Promise.resolve(); expect(carriedBox()).toBeNull(); up(from.x, from.y); }
 await lift('ready_0');
 // While it is up, no menu of the browser's opens and no click reaches the page.
 const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.body.dispatchEvent(menu); expect(menu.defaultPrevented).toBe(true);
 const elsewhere = vi.fn(); document.body.addEventListener('click', elsewhere); document.body.click(); expect(elsewhere).not.toHaveBeenCalled();
 expect(move(from.x + 8, from.y).defaultPrevented).toBe(true);
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 up(from.x, from.y);
 expect(click()).toBe(false);
 vi.advanceTimersByTime(49); document.body.click(); expect(elsewhere).not.toHaveBeenCalled();
 vi.advanceTimersByTime(1); document.body.click(); expect(elsewhere).toHaveBeenCalledTimes(1);
 document.body.removeEventListener('click', elsewhere);
});

test('the click of a release opens nothing however late the page hears it, after a carry given back with Escape too, and the next press opens the Task', async () => {
 await render(<Under cards={two}/>);
 /** The browser's click of a release: its time is the hand's, whenever the page gets to it. */
 const opens = (release: Event) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true }); Object.defineProperty(event, 'timeStamp', { value: release.timeStamp });
  tile('ready_0').querySelector('a')!.dispatchEvent(event); const taken = event.defaultPrevented; event.preventDefault(); return !taken;
 };
 const release = (x: number, y: number) => { const event = new MouseEvent('mouseup', at(x, y)); tile('ready_0').dispatchEvent(event); return event; };
 /** A page so busy that it hears of a thing long after the hand did it. */
 const busy = () => { const from = performance.now(); while (performance.now() - from < 90); };
 let here = await lift('ready_0');
 let event = release(here.x, here.y);
 busy();
 expect(opens(event)).toBe(false);
 await expect.poll(carriedBox).toBeNull();
 here = await lift('ready_0');
 escape();
 await expect.poll(carriedBox).toBeNull();
 busy();
 event = release(here.x, here.y);
 busy();
 expect(opens(event)).toBe(false);
 down('ready_0');
 expect(opens(release(here.x, here.y))).toBe(true);
 // One given back whose release the page never heard, as over another window: the next press is a press.
 await lift('ready_0');
 escape();
 await expect.poll(carriedBox).toBeNull();
 down('ready_0');
 expect(opens(release(here.x, here.y))).toBe(true);
});

test('a finger carries after resting 250ms within 8px, a swipe scrolls the board instead, and a cancelled touch gives the Task back', async () => {
 const onMove = vi.fn(() => true);
 await render(<Under cards={two} onMove={onMove}/>);
 const card = tile('ready_0'), from = middle(card);
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 touch(card, 'touchstart', from.x, from.y);
 // A swipe: past 8px before the rest is over, the browser keeps it.
 expect(touch(card, 'touchmove', from.x + 9, from.y).defaultPrevented).toBe(false);
 await vi.advanceTimersByTimeAsync(400);
 expect(carriedBox()).toBeNull();
 touch(card, 'touchstart', from.x, from.y); touch(card, 'touchmove', from.x + 7, from.y);
 await vi.advanceTimersByTimeAsync(249);
 expect(carriedBox()).toBeNull();
 await vi.advanceTimersByTimeAsync(1);
 vi.useRealTimers();
 await expect.poll(carriedBox).not.toBeNull();
 expect(touch(card, 'touchmove', from.x + 30, from.y + 30).defaultPrevented).toBe(true);
 await expect.poll(() => carriedBox()!.style.transform).toContain('translate3d(30px, 30px, 0px)');
 touch(card, 'touchcancel', from.x + 30, from.y + 30);
 await expect.poll(carriedBox).toBeNull();
 expect(onMove).not.toHaveBeenCalled();
});

test('on a phone, whose board snaps to its columns, a Task held at the edge moves the board, is dropped in a column out of sight, and the board snaps again', async () => {
 const clock = frames();
 const onMove = vi.fn((..._moved: unknown[]) => true);
 // A phone's column: one is in view, and a sliver of the next.
 await render(<Under cards={two} onMove={onMove} wide="332px"/>);
 let now = 1000;
 const edge = board().getBoundingClientRect().right - 10;
 /** Half a second of the screen's frames with the hand where it is; answers how far along the board is then. */
 const held = () => { for (const next of Array.from({ length: 30 }, () => now += 16)) clock.run(next); return board().scrollLeft; };
 const inSight = (column: string) => { const own = document.querySelector(`.col[data-column="${column}"]`)!.getBoundingClientRect(), box = board().getBoundingClientRect(); return own.left >= box.left && own.right <= box.right; };
 /** A board that snaps goes back from a small scroll. */
 const snaps = () => { const rest = board().scrollLeft; board().scrollLeft = rest - 40; const back = board().scrollLeft === rest; board().scrollLeft = rest; return back; };
 expect(inSight('later')).toBe(false);
 const from = await lift('ready_0');
 move(edge, from.y);
 expect(held()).toBeGreaterThan(300);
 up(edge, from.y);
 expect(onMove.mock.lastCall?.slice(0, 2)).toEqual(['ready_0', 'later']);
 // The board rests on the column the Task went to, not on the nearer one.
 expect(inSight('later')).toBe(true);
 expect(snaps()).toBe(true);
 await expect.poll(carriedBox).toBeNull();
 // A finger goes the same way.
 board().scrollLeft = 0;
 const card = tile('ready_1'), press = middle(card);
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 touch(card, 'touchstart', press.x, press.y);
 await vi.advanceTimersByTimeAsync(250);
 vi.useRealTimers();
 touch(card, 'touchmove', edge, press.y);
 expect(held()).toBeGreaterThan(300);
 touch(card, 'touchend', edge, press.y);
 expect(onMove.mock.lastCall?.slice(0, 2)).toEqual(['ready_1', 'later']);
 expect(inSight('later')).toBe(true);
 expect(snaps()).toBe(true);
 await expect.poll(carriedBox).toBeNull();
 // Given back with Escape, the board snaps again too.
 board().scrollLeft = 0;
 await lift('ready_0');
 move(edge, from.y);
 expect(held()).toBeGreaterThan(300);
 escape();
 expect(snaps()).toBe(true);
 await expect.poll(carriedBox).toBeNull();
 up(edge, from.y);
 expect(onMove).toHaveBeenCalledTimes(2);
 // Wider than a phone nothing snaps, and the board stays where the hand left it.
 await page.viewport(1000, 700);
 board().scrollLeft = 0;
 const wide = await lift('ready_0'), side = board().getBoundingClientRect().right - 10;
 move(side, wide.y);
 const left = held();
 up(side, wide.y);
 expect(board().scrollLeft).toBe(left);
 await page.viewport(414, 896);
});

test('on a phone, a Task held at the edge until the board has come to its end goes to the column there, though the hand is past it', async () => {
 const clock = frames();
 const onMove = vi.fn((..._moved: unknown[]) => true);
 await render(<Under cards={two} onMove={onMove} wide="332px"/>);
 const columns = board();
 // The strip of the board beside its first and last column, as the page has it.
 columns.style.paddingInline = '20px';
 let now = 1000;
 const held = () => { for (const next of Array.from({ length: 120 }, () => now += 16)) clock.run(next); };
 const sideOf = (column: string) => document.querySelector(`.col[data-column="${column}"]`)!.getBoundingClientRect();
 const from = await lift('ready_0'), end = columns.getBoundingClientRect().right - 5;
 move(end, from.y);
 held();
 expect(sideOf('later').right).toBeLessThan(end);
 up(end, from.y);
 expect(onMove.mock.lastCall?.slice(0, 2)).toEqual(['ready_0', 'later']);
 await expect.poll(carriedBox).toBeNull();
 // The same at the board's start.
 columns.scrollLeft = sideOf('done').left - sideOf('ready').left;
 const back = await lift('done_0'), start = columns.getBoundingClientRect().left + 5;
 move(start, back.y);
 held();
 expect(sideOf('ready').left).toBeGreaterThan(start);
 up(start, back.y);
 expect(onMove.mock.lastCall?.slice(0, 2)).toEqual(['done_0', 'ready']);
 await expect.poll(carriedBox).toBeNull();
});

test('Escape gives the Task back and lets the chosen ones be, the copy flies home, and a screen reader is told each step', async () => {
 const onMove = vi.fn(() => true), chosen = vi.fn();
 await render(<Under cards={two} onMove={onMove} chosen={chosen}/>);
 const from = down('ready_0'); move(from.x + 6, from.y);
 await expect.poll(said).toBe('Picked up task ready 0.');
 await expect.poll(said).toBe('Moving to Ready.');
 const over = middle(tile('done_2'));
 move(over.x, over.y);
 await expect.poll(said).toBe('Moving to Done.');
 await userEvent.keyboard('{Escape}');
 await expect.poll(said).toBe('Move cancelled.');
 expect(chosen).not.toHaveBeenCalled();
 const copy = carriedBox()!;
 await expect.poll(() => copy.style.transition).toContain('transform 220ms');
 expect(copy.style.transform).toBe('translate3d(0px, 0px, 0px) rotate(0deg) scale(1)');
 expect(tile('ready_0').classList.contains('is-drag-src')).toBe(true);
 await expect.poll(carriedBox).toBeNull();
 expect(tile('ready_0').classList.contains('is-drag-src')).toBe(false);
 up(over.x, over.y);
 expect(onMove).not.toHaveBeenCalled();
});

test('a resized or hidden window gives the Task back, and with less motion there is no lean and no flight', async () => {
 vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
 const onMove = vi.fn(() => true);
 await render(<Under cards={two} onMove={onMove}/>);
 for (const [target, type] of [[window, 'resize'], [document, 'visibilitychange']] as const) {
  const here = await lift('ready_0');
  move(here.x + 40, here.y + 40);
  await expect.poll(() => carriedBox()!.style.transform).toBe('translate3d(46px, 40px, 0px)');
  target.dispatchEvent(new Event(type, { bubbles: true }));
  await Promise.resolve();
  await expect.poll(carriedBox).toBeNull();
  up(here.x, here.y);
 }
 expect(onMove).not.toHaveBeenCalled();
});

test('a Task a refresh draws away while it is carried is let go with no flight, and an unmounted board leaves nothing behind', async () => {
 const clock = frames();
 const onMove = vi.fn(() => true);
 const screen = await render(<Under cards={two} onMove={onMove}/>);
 const here = await lift('ready_0');
 await screen.rerender(<Under cards={two.slice(1)} onMove={onMove}/>);
 move(here.x + 10, here.y); clock.run(1000);
 up(here.x + 10, here.y);
 await expect.poll(carriedBox).toBeNull();
 expect(onMove).not.toHaveBeenCalled();
 await lift('ready_1');
 await screen.unmount();
 expect(clock.asked()).toBe(0);
 const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.body.dispatchEvent(menu); expect(menu.defaultPrevented).toBe(false);
 expect(move(here.x + 40, here.y).defaultPrevented).toBe(false);
 up(here.x, here.y);
 expect(onMove).not.toHaveBeenCalled();
});

test('a Viewer\'s Task is not carried, and the Trash zone says it will delete only while the Task is over it', async () => {
 const onTrash = vi.fn(), onMove = vi.fn(() => true);
 const screen = await render(<Under cards={two} writer={false} onTrash={onTrash} onMove={onMove}/>);
 const from = down('ready_0'); move(from.x + 40, from.y); await Promise.resolve(); expect(carriedBox()).toBeNull(); up(from.x, from.y);
 await screen.rerender(<Under cards={two} onTrash={onTrash} onMove={onMove}/>);
 await lift('ready_0');
 const zone = document.querySelector('[data-board-trash]')!;
 await expect.poll(() => zone.className).toBe('board-trash is-active');
 const to = middle(zone);
 move(to.x, to.y);
 await expect.poll(() => zone.className).toBe('board-trash is-active is-over');
 expect(zone.textContent).toContain('Drop to delete');
 up(to.x, to.y);
 expect(onTrash).toHaveBeenCalledExactlyOnceWith('ready_0');
 expect(onMove).not.toHaveBeenCalled();
 await expect.poll(() => zone.className).toBe('board-trash');
});

test('the Tasks that go along are dimmed with the one carried, and a Task let go over the message box beside goes into the message and moves nothing', async () => {
 const onMove = vi.fn(() => true), add = vi.fn(), over = vi.fn(), drawn = vi.fn();
 const box = new DOMRect(0, 600, 380, 100);
 const stop = offerThingBox({ agent: 'ag', at: () => box, over, add });
 await render(<Under cards={two} onMove={onMove} along={new Set(['ready_0', 'ready_4'])} drawn={drawn}/>);
 drawn.mockClear();
 await lift('ready_0');
 await expect.poll(() => [...document.querySelectorAll('[data-card-id].is-drag-src')].map(card => card.getAttribute('data-card-id'))).toEqual(['ready_0', 'ready_4']);
 expect(drawn.mock.calls.map(([name]) => name)).toContain('ready_4');
 expect(drawn.mock.calls.map(([name]) => name)).not.toContain('ready_5');
 move(100, 650);
 await expect.poll(() => over.mock.lastCall?.[0]).toMatchObject({ thing: { id: 'ready_0' } });
 up(100, 650);
 expect(add).toHaveBeenCalledTimes(1);
 expect(onMove).not.toHaveBeenCalled();
 expect(document.documentElement.hasAttribute('data-thing-drag')).toBe(false);
 stop();
});
