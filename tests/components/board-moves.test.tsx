import type { CSSProperties } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import TaskMenu from '@/app/board-menu';
import { BulkBar, useBulk } from '@/app/board-bulk';
import { moveCard } from '@/app/card-move';
import { StatusActions, useWindowText } from '@/app/card-window-actions';
import { ToastHost } from '@/app/toast';
import { useI18n } from '@/lib/i18n-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import { useEscapeClears } from '@/app/escape-clears';
import { NewTaskKey } from '@/app/new-chat-key';
import { onNewTask } from '@/lib/new-task-key';
import { KanbanBoard, KanbanCard, KanbanColumn } from '@/components/paperclip/KanbanBoard';
import { handMoves } from '@/lib/board-columns.mjs';
import type { BoardCard } from '@/app/board-read';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/board.css';
import '@/app/kanban-look.css';

// #4908: what the board offers by hand is the Engine's own workflow; a column says what it means, and collapses; Escape lets the
// chosen Tasks go; "T" opens New task.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), usePathname: () => '/c/nile/chat', useSearchParams: () => new URLSearchParams() }));
afterEach(() => { push.mockReset(); vi.unstubAllGlobals(); });

const columns = [['triage', 'Triage'], ['ready', 'Ready'], ['blocked', 'Blocked'], ['review', 'Review'], ['done', 'Done']].map(([key, label]) => ({ key, label, icon: '', dragTarget: true }));
const workflow = { columns, manual: { ready: ['triage', 'blocked', 'review', 'done'], blocked: ['ready'], done: ['ready'] } as Record<string, string[]>, archived: 'archived' };
const task = (id: string, column: string): BoardCard => ({ id, title: id, column, symbol: null, agent: null, comments: 0 });
const cards = [task('t_00000001', 'ready'), task('t_00000002', 'blocked'), task('t_00000003', 'done')];
const names = (key: string) => columns.find(column => column.key === key)?.label ?? key;
const none = () => undefined;
const items = () => [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map(item => item.textContent?.trim());

test('a right-click offers Open, Select and every move the Engine takes by hand from the Task\'s column, and no other', async () => {
 const open = vi.fn(), select = vi.fn(), wrote = vi.fn(async () => undefined);
 Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: wrote } });
 const draw = (selected: string[]) => <div className="gw"><div className="board-view"><div id="board-cols">{cards.map(card => <article key={card.id} className="kcard" data-card={card.id}><a href="#t">{card.title}</a></article>)}</div>
  <TaskMenu company="c1" writer cards={cards} selected={new Set(selected)} columnName={names} workflow={workflow} onBoard={none} reread={none}
   one={{ open, select, archive: none }} bar={{ busy: false, move: none, complete: async () => true, archive: none }}/></div></div>;
 const screen = await render(draw([]));
 const pressed = async (id: string) => { await userEvent.click(document.querySelector(`[data-card="${id}"] a`)!, { button: 'right' }); await expect.poll(items).not.toEqual([]); return items(); };
 expect(await pressed('t_00000001')).toEqual(['Open', 'Select', '→ Triage', 'Block', '→ Review', 'Complete', 'Archive', 'Copy the id']);
 await screen.getByRole('menuitem', { name: 'Open' }).click(); expect(open).toHaveBeenCalledWith('t_00000001');
 expect(await pressed('t_00000002')).toEqual(['Open', 'Select', 'Unblock', 'Archive', 'Copy the id']);
 await screen.getByRole('menuitem', { name: 'Select' }).click(); expect(select).toHaveBeenCalledWith('t_00000002');
 expect(await pressed('t_00000003')).toEqual(['Open', 'Select', '→ Ready', 'Archive', 'Copy the id']);
 await screen.getByRole('menuitem', { name: 'Copy the id' }).click(); expect(wrote).toHaveBeenCalledWith('t_00000003');
 // On a chosen Task the menu is the selection's: the moves at least one of them may make.
 await screen.rerender(draw(['t_00000002', 't_00000003']));
 expect(await pressed('t_00000002')).toEqual(['→ Ready', 'Archive', 'Set priority…', 'Give to an Agent…']);
});

test('the selection bar offers the same moves', async () => {
 vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ agents: [] }))));
 const move = vi.fn();
 const bar = (chosen: string[]) => <BulkBar company="c1" count={chosen.length} moves={handMoves(workflow, chosen)} columnName={names} busy={false} onMove={move} onComplete={none} onArchive={none} onPriority={none} onAssign={none} onAll={none} onClear={none}/>;
 const screen = await render(bar(['ready', 'done']));
 const offered = () => [...document.querySelectorAll('.bbar__row > .btn')].map(button => button.textContent);
 expect(offered()).toEqual(['→ Triage', '→ Ready', 'Block', '→ Review', 'Complete', 'Archive']);
 await screen.getByRole('button', { name: '→ Review' }).click(); expect(move).toHaveBeenCalledWith('review');
 await screen.rerender(bar(['blocked'])); expect(offered()).toEqual(['Unblock', 'Archive']);
});

// Hermes's Block and Complete leave the worker of a running Task going until its dispatcher ends it, two minutes later.
const working = [task('t_00000009', 'running'), task('t_00000008', 'ready')];
const going = { columns, manual: { running: ['blocked', 'done', 'review'], blocked: ['ready'], done: ['ready'] } as Record<string, string[]>, archived: 'archived' };
const said = (words: string) => expect.element(page.getByText(words, { exact: false }).first()).toBeVisible();
const unsaid = (words: string) => expect(page.getByText(words, { exact: false }).elements()).toHaveLength(0);
const taken = () => vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: { body?: string }) => {
  const sent = init?.body ? JSON.parse(init.body) : {}, ids: string[] = sent.cards ?? (sent.card ? [sent.card] : []), to = sent.change?.column ?? sent.status;
  return new Response(JSON.stringify({ changed: ids, cards: ids.map(id => ({ id, column: to })), left: [], agents: [] }));
}));
function Drag({ to, summary }: { to: string, summary?: string }) { const { t } = useI18n(); return <div className="gw"><ToastHost/><button onClick={() => void moveCard({ company: 'c1', card: 't_00000009', from: 'running', to, summary, t, columnName: names, workflow: going, onBoard: none })}>Go</button></div>; }
function Many({ to }: { to: string }) { const bulk = useBulk({ company: 'c1', cards: working, columns, manual: going.manual, columnName: names, onBoard: none, refresh: none }); return <div className="gw"><ToastHost/><button onClick={() => void bulk.move(working.map(card => card.id), to)}>Go</button></div>; }
function Window() { const c = useWindowText(); return <div className="gw"><ToastHost/><StatusActions company="c1" card={{ id: 't_00000009', column: 'running', archived: false } as unknown as CompanyCard} c={c} columnName={names} onDone={none}/></div>; }

test('blocking, completing or sending to Review a Task an Agent is working on says the Agent may go on for a few minutes', async () => {
  taken();
  // A drag has no question before it: the toast says it. A completion asked with a note's field was told there.
  const drag = async (to: string, summary?: string) => { const screen = await render(<Drag to={to} summary={summary}/>); await screen.getByRole('button', { name: 'Go' }).click(); await said('Moved to'); return screen; };
  for (const to of ['blocked', 'done', 'review']) { const screen = await drag(to); await said('The Agent may go on for a few minutes before it is stopped.'); await screen.unmount(); }
  await (await drag('done', '')).unmount();
  const many = await render(<Many to="blocked"/>); await many.getByRole('button', { name: 'Go' }).click();
  await said('The Agent on one of them may go on for a few minutes before it is stopped.'); await many.unmount();
  const inWindow = await render(<Window/>);
  await inWindow.getByRole('button', { name: 'Complete', exact: true }).click(); await said('may go on for a few minutes after it is completed.');
  await inWindow.getByRole('button', { name: 'Block' }).click(); await said('The Agent may go on for a few minutes before it is stopped.'); await inWindow.unmount();
  const bar = await render(<BulkBar company="c1" count={2} working={1} moves={handMoves(going, ['running', 'running'])} columnName={names} busy={false} onMove={none} onComplete={none} onArchive={none} onPriority={none} onAssign={none} onAll={none} onClear={none}/>);
  unsaid('may go on');
  await bar.getByRole('button', { name: 'Complete', exact: true }).click(); await said('An Agent is working on one of them now, and may go on for a few minutes after it is completed.'); await bar.unmount();
  const menu = await render(<div className="gw"><article className="kcard" data-card="t_00000009"><a href="#t">run</a></article><div className="board-view"><div id="board-cols"><article className="kcard" data-card="t_00000009"><a href="#t">run</a></article></div></div>
    <TaskMenu company="c1" writer cards={working} selected={new Set()} columnName={names} workflow={going} onBoard={none} reread={none} one={{ open: none, select: none, archive: none }} bar={{ busy: false, move: none, complete: async () => true, archive: none }}/></div>);
  await userEvent.click(document.querySelector('#board-cols [data-card="t_00000009"] a')!, { button: 'right' });
  await menu.getByRole('menuitem', { name: 'Complete' }).click(); await said('An Agent is working on it now, and may go on for a few minutes after it is completed.');
});

test('a column\'s name says what it means and collapses it to a strip with its name and count, which opens again', async () => {
 const flip = vi.fn();
 const draw = (collapsed: boolean) => <div className="gw"><div className="board-view"><KanbanBoard label="Board" busy={false} cards={[]} columnName={names} onMove={() => false} renderOverlay={() => null}>
  <KanbanColumn column="ready" name="Ready" count={4} about="Agents start these next." collapsed={collapsed} onCollapse={flip}><p>Tiles</p></KanbanColumn></KanbanBoard></div></div>;
 const screen = await render(draw(false));
 const name = screen.getByRole('heading', { name: 'Ready' }).getByRole('button');
 expect(name.element().getAttribute('title')).toBe('Agents start these next.');
 await expect.element(screen.getByText('Agents start these next.')).not.toBeVisible();
 // The keyboard opens it as a press does, and Escape closes it with the focus back on the name.
 (name.element() as HTMLElement).focus(); await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByText('Agents start these next.')).toBeVisible();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByText('Agents start these next.')).not.toBeVisible(); await expect.element(name).toHaveFocus();
 await name.click(); await screen.getByRole('button', { name: 'Collapse' }).click();
 expect(flip).toHaveBeenCalledOnce();
 await screen.rerender(draw(true));
 const strip = screen.getByRole('button', { name: 'Open Ready (4)' });
 await expect.element(strip).toHaveTextContent('4Ready'); await expect.element(screen.getByText('Tiles')).not.toBeInTheDocument();
 // It keeps the column's place for a carried Task to be dropped on.
 expect(document.querySelector('#board-cols .col[data-column="ready"]')).not.toBeNull();
 await strip.click(); expect(flip).toHaveBeenCalledTimes(2);
});

test('a collapsed column still takes a Task carried onto it, and stays collapsed', async () => {
 const move = vi.fn(() => true), flip = vi.fn();
 await render(<div className="gw"><div className="board-view"><KanbanBoard label="Board" busy={false} cards={[{ id: 't_00000001', title: 'Copy', column: 'ready' }]} columnName={names} onMove={move} renderOverlay={() => null}>
  <KanbanColumn column="ready" name="Ready" count={1}><KanbanCard id="t_00000001">Copy</KanbanCard></KanbanColumn>
  <KanbanColumn column="blocked" name="Blocked" count={0} collapsed onCollapse={flip}><p>Tiles</p></KanbanColumn></KanbanBoard></div></div>);
 const tile = document.querySelector('[data-card-id="t_00000001"]')!, strip = document.querySelector('.col[data-column="blocked"]')!;
 const at = (node: Element) => { const box = node.getBoundingClientRect(); return { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, bubbles: true, cancelable: true, button: 0, buttons: 1 }; };
 const from = at(tile);
 tile.dispatchEvent(new MouseEvent('mousedown', from));
 document.dispatchEvent(new MouseEvent('mousemove', { ...from, clientX: from.clientX + 12 }));
 await expect.poll(() => { document.dispatchEvent(new MouseEvent('mousemove', at(strip))); return strip.classList.contains('is-over'); }).toBe(true);
 // The strip is at the board's edge, so the board moves under the hand on a phone too (#5474): let go where the strip stands now.
 const to = at(strip);
 document.dispatchEvent(new MouseEvent('mousemove', to));
 document.dispatchEvent(new MouseEvent('mouseup', to));
 await expect.poll(() => move.mock.calls.length).toBe(1);
 expect(move.mock.calls[0]).toEqual(expect.arrayContaining(['t_00000001', 'blocked']));
 expect(flip).not.toHaveBeenCalled();
});

test('a Task low in a long column carried away quickly goes to the column it is let go on', async () => {
 const move = vi.fn(() => true);
 await render(<div className="gw"><div className="board-view"><KanbanBoard label="Board" busy={false} cards={[{ id: 't_00000001', title: 'Copy', column: 'ready' }]} columnName={names} onMove={move} renderOverlay={() => <div className="kcard--ghost">Copy</div>}>
  <KanbanColumn column="ready" name="Ready" count={1}><div style={{ height: 400 }}/><KanbanCard id="t_00000001">Copy</KanbanCard></KanbanColumn>
  <KanbanColumn column="done" name="Done" count={0}><p>Tiles</p></KanbanColumn></KanbanBoard></div></div>);
 const tile = document.querySelector('[data-card-id="t_00000001"]')!, done = document.querySelector('.col[data-column="done"] .col__body')!;
 const at = (node: Element) => { const box = node.getBoundingClientRect(); return { clientX: box.x + 10, clientY: box.y + 10, bubbles: true, cancelable: true, button: 0, buttons: 1 }; };
 const from = at(tile), to = at(done);
 tile.dispatchEvent(new MouseEvent('mousedown', from));
 document.dispatchEvent(new MouseEvent('mousemove', { ...from, clientX: from.clientX + 12 }));
 // Over the other column before the carried copy is drawn and measured, as a quick hand is on a slower computer.
 document.dispatchEvent(new MouseEvent('mousemove', to));
 await expect.poll(() => document.querySelector('.kcard--ghost')).not.toBeNull();
 document.dispatchEvent(new MouseEvent('mouseup', to));
 await expect.poll(() => move.mock.calls.length).toBe(1);
 expect(move.mock.calls[0]).toEqual(expect.arrayContaining(['t_00000001', 'done']));
 await expect.poll(() => [...document.querySelectorAll('[aria-live]')].map(live => live.textContent).join()).toContain('Dropped in Done.');
});

// #5329: a column is as tall as its Tasks, and the board's floor under a short one took nothing.
test('a Task let go on the floor under a short column goes to its end, one that does not take it says so, and beside the columns nothing does', async () => {
 const move = vi.fn(() => true);
 await render(<div className="gw"><div className="board-view" style={{ display: 'flex', flexDirection: 'column', height: 600, '--b-col-w': '100px' } as CSSProperties}><KanbanBoard label="Board" busy={false} cards={[{ id: 't_00000001', title: 'Copy', column: 'ready' }, { id: 't_00000002', title: 'Photos', column: 'done' }]} columnName={names} onMove={move} renderOverlay={() => <div className="kcard--ghost">Copy</div>}>
  <KanbanColumn column="ready" name="Ready" count={1}><div style={{ height: 300, flex: 'none' }}/><KanbanCard id="t_00000001" blocked={to => to === 'blocked'}>Copy</KanbanCard></KanbanColumn>
  <KanbanColumn column="done" name="Done" count={1}><KanbanCard id="t_00000002">Photos</KanbanCard></KanbanColumn>
  <KanbanColumn column="blocked" name="Blocked" count={0}><p>Empty</p></KanbanColumn></KanbanBoard></div></div>);
 document.getElementById('board-cols')!.style.flex = '1';
 const column = (key: string) => document.querySelector(`.col[data-column="${key}"]`)!, tile = document.querySelector('[data-card-id="t_00000001"]')!;
 const point = (clientX: number, clientY: number) => ({ clientX, clientY, bubbles: true, cancelable: true, button: 0, buttons: 1 });
 const under = (key: string, across = 0.5) => { const box = column(key).getBoundingClientRect(); return point(box.x + box.width * across, box.bottom + 150); };
 const drawn = () => [...document.querySelectorAll('.col')].map(each => ['is-over', 'is-blocked'].filter(name => each.classList.contains(name)).join() + (each.querySelector('.is-drop-end') ? ' end' : '')).join('|');
 const box = tile.getBoundingClientRect(), from = point(box.x + 20, box.y + 10);
 const carry = async (to: MouseEventInit, looks: string) => {
  tile.dispatchEvent(new MouseEvent('mousedown', from)); document.dispatchEvent(new MouseEvent('mousemove', { ...from, clientX: from.clientX + 12 }));
  await expect.poll(() => document.querySelector('.kcard--ghost')).not.toBeNull();
  document.dispatchEvent(new MouseEvent('mousemove', to)); await expect.poll(drawn).toBe(looks);
  document.dispatchEvent(new MouseEvent('mouseup', to)); await expect.poll(() => document.querySelector('.kcard--ghost')).toBeNull();
 };
 expect(document.elementFromPoint(under('done').clientX!, under('done').clientY!)!.id).toBe('board-cols');
 // Each move says the column each Task was drawn in as this one was picked up (#5689).
 const seen = new Map([['t_00000001', 'ready'], ['t_00000002', 'done']]);
 await carry(under('done'), '|is-over end|'); expect(move.mock.calls).toEqual([['t_00000001', 'done', null, expect.anything(), seen]]);
 // The page says why a column does not take it, as for a drop on its own box.
 await carry(under('blocked'), '||is-blocked'); expect(move.mock.lastCall).toEqual(['t_00000001', 'blocked', null, expect.anything(), seen]);
 // Between two columns, and past the last one, it goes back.
 move.mockClear(); await carry(under('done', 1.02), '||'); await carry(under('blocked', 1.2), '||'); expect(move).not.toHaveBeenCalled();
 // A finger, which rests on the Task first, lands it the same.
 const touch = (type: string, at: MouseEventInit) => { const one = new Touch({ identifier: 1, target: tile, clientX: at.clientX!, clientY: at.clientY! }); tile.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [one], changedTouches: [one] })); };
 touch('touchstart', from); await expect.poll(() => document.querySelector('.kcard--ghost')).not.toBeNull();
 const to = under('done'); touch('touchmove', to); await expect.poll(drawn).toBe('|is-over end|'); touch('touchend', to);
 await expect.poll(() => move.mock.calls).toEqual([['t_00000001', 'done', null, expect.anything(), seen]]);
});

test('Escape lets the chosen Tasks go, once no field, menu or window is there to take it', async () => {
 const clear = vi.fn();
 function Chosen({ on, children }: { on: boolean, children?: React.ReactNode }) { useEscapeClears(on, clear); return <div>{children}</div>; }
 const screen = await render(<Chosen on={false}/>);
 await userEvent.keyboard('{Escape}'); expect(clear).not.toHaveBeenCalled();
 await screen.rerender(<Chosen on><div role="menu"/></Chosen>); await userEvent.keyboard('{Escape}'); expect(clear).not.toHaveBeenCalled();
 await screen.rerender(<Chosen on><input aria-label="Priority"/></Chosen>);
 await screen.getByRole('textbox').click(); await userEvent.keyboard('{Escape}');
 expect(clear, 'the field is left first').not.toHaveBeenCalled(); await expect.element(screen.getByRole('textbox')).not.toHaveFocus();
 await userEvent.keyboard('{Escape}'); expect(clear).toHaveBeenCalledOnce();
});

// Found by the role check: a message box that loses the focus for a moment while it is drawn again left the next "t" of the
// message to the shortcut, which took the chat, the dock's own frame included, to New task.
test('"T" is a letter of the message on every page that holds a chat, wherever the focus is', async () => {
 const home = location.pathname + location.search;
 try {
  await render(<NewTaskKey slug="nile"/>);
  const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 't', bubbles: true, cancelable: true }));
  for (const chat of ['chat', 'chat/ag-1', 'conversations/6f1f3c1e-0000-4000-8000-000000000001', 'team/ag-1']) { history.replaceState(null, '', `/c/nile/${chat}`); press(); }
  expect(push).not.toHaveBeenCalled();
  history.replaceState(null, '', '/c/nile/numbers'); press();
  expect(push.mock.calls).toEqual([['/c/nile/work/new']]);
 } finally { history.replaceState(null, '', home); }
});

test('"T" opens New task on the board, or goes to it from another page, and not while a person types', async () => {
 const screen = await render(<><NewTaskKey slug="nile"/><input aria-label="Words"/></>);
 const press = (target: Element = document.body, held: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 'ف', bubbles: true, cancelable: true, ...held }));
 press(screen.getByRole('textbox').element()); press(document.body, { ctrlKey: true }); press(document.body, { shiftKey: true });
 expect(push).not.toHaveBeenCalled();
 press(); expect(push.mock.calls).toEqual([['/c/nile/work/new']]);
 const opened = vi.fn(); const off = onNewTask(opened);
 press(); expect(opened).toHaveBeenCalledOnce(); expect(push).toHaveBeenCalledOnce(); off();
});
