import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import '@/app/tokens.css';
import '@/app/shell.css';
import Canvas from '@/app/c/[slug]/work/whiteboards/canvas/canvas';
import { opened, play, type Act, type Answer, type Thing } from '@/lib/whiteboards/doc.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }), usePathname: () => '/c/acme/work/whiteboards/b', useSearchParams: () => new URLSearchParams() }));

// #5148 (ADR 0053): the right-click menu of an open whiteboard is a second door to its bars. With the database, at another zoom and by a
// real finger it is tests/whiteboards-menu.spec.ts's.
const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`; const root = id(0);
const put = (n: number, kind: string, data: Record<string, unknown>, at: { parent?: string, x?: number, y?: number } = {}): Thing => ({ id: id(n), seq: 1, kind, parent: at.parent ?? null, rank: n, x: at.x ?? null, y: at.y ?? null, data });
const items = [put(0, 'topic', { title: 'Plan' }), put(1, 'topic', { title: 'Branch', hue: 'blue' }, { parent: root }), put(2, 'topic', { title: 'Leaf', note: 'Why', link: 'https://example.com' }, { parent: id(1) }),
 put(3, 'note', { title: 'Sticky', w: 120, h: 100 }, { x: -400, y: -250 }), put(4, 'shape', { title: 'Box', shape: 'rectangle', w: 120, h: 80 }, { x: -200, y: -250 }), put(5, 'text', { title: 'Words', w: 120 }, { x: 0, y: -250 }),
 put(6, 'frame', { title: 'Week', w: 200, h: 140 }, { x: -400, y: 100 }), put(7, 'image', { title: 'Photo', w: 100, h: 80 }, { x: -100, y: 130 }), put(8, 'arrow', { title: 'then', from: id(3), to: id(4) })];
const answer = (more: Partial<Answer['board']> = {}): Answer => ({ board: { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: 'A person', edits: true, restores: false, ...more }, items });
const sent: Act[][] = [];
class Socket extends EventTarget { static OPEN = 1; readyState = 1; close() {} send() {} }
beforeEach(async () => { sessionStorage.clear(); sent.length = 0; vi.stubGlobal('WebSocket', Socket); await page.viewport(1280, 800); });
afterEach(() => { vi.unstubAllGlobals(); });

async function open(first = answer()) {
 let state = opened(first); let seq = 1;
 vi.stubGlobal('fetch', vi.fn(async (_: RequestInfo | URL, init?: RequestInit) => { if (init?.method === 'PATCH') { const { acts } = JSON.parse(String(init.body)) as { acts: Act[] }; sent.push(acts); state = play(state, acts); seq += 1; } return Response.json({ board: { ...state.board, seq }, items: [...state.things.values()].map(one => ({ ...one, seq })) }); }));
 await render(<div className="gw" style={{ height: 800 }}><Canvas company="c" slug="acme" person="p" first={first} back="/c/acme/work/whiteboards" /></div>);
 await expect.poll(() => document.querySelector('.wb-flow[data-ready]')).not.toBeNull();
}
const element = (n: number) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id(n)}"]`)!; const tree = () => document.querySelector<HTMLElement>('[role="tree"]')!;
/** A frame is pressed by its title, an arrow by its line. */
const part = (n: number): Element => n === 6 ? element(n).querySelector('.wb-card__words')! : n === 8 ? document.querySelector('[data-arrow] .wb-arrow__press')! : element(n);
const middle = (one: Element) => { const box = one.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; };
/** A right-click as the browser tells it; answers whether the browser's own menu was left to open. */
function right(one: Element, at = middle(one), more: MouseEventInit = {}) {
 const says = { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 2, buttons: 2, ...more };
 one.dispatchEvent(new PointerEvent('pointerdown', { ...says, pointerType: 'mouse', isPrimary: true })); one.dispatchEvent(new MouseEvent('mousedown', says));
 const left = one.dispatchEvent(new MouseEvent('contextmenu', says)); one.dispatchEvent(new PointerEvent('pointerup', { ...says, buttons: 0, pointerType: 'mouse', isPrimary: true })); one.dispatchEvent(new MouseEvent('mouseup', { ...says, buttons: 0 })); return left;
}
const menu = () => document.querySelector<HTMLElement>('.wb-menu [role="menu"]'); const shown = () => expect.poll(menu).not.toBeNull(); const none = () => expect.poll(menu).toBeNull();
const acts = (all: Iterable<Element>) => [...all].map(one => `${one.querySelector('.menu__t')?.textContent ?? one.getAttribute('aria-label')}${one.getAttribute('aria-disabled') ? ' (off)' : ''}`);
const inMenu = () => acts(menu()!.querySelectorAll('[role="menuitem"]')); const inBar = () => acts(document.querySelectorAll('.wb-bar--node .wb-btn[data-act]'));
const picked = () => [...document.querySelectorAll('[role="treeitem"][aria-selected="true"]')].map(one => one.id.replace('wb-item-', '')).sort();
const pick = async (name: string) => { await userEvent.click(page.getByRole('menuitem', { name, exact: true })); }; const pane = () => document.querySelector('.react-flow__pane')!; const empty = { x: 1000, y: 620 };

const kinds = [['the central topic', 0], ['a branch', 1], ['a node', 2], ['a sticky note', 3], ['a shape', 4], ['plain text', 5], ['a frame', 6], ['an image', 7], ['an arrow', 8]] as const;
for (const [name, n] of kinds) test(`the menu of ${name} holds what the bar shows for it, and chooses it`, async () => {
 await open(); expect(right(part(n), n === 8 ? middle(element(8)) : undefined)).toBe(false); await shown();
 expect(picked()).toEqual([id(n)]); expect(inMenu().length).toBeGreaterThan(3); expect(inMenu()).toEqual(inBar());
 await userEvent.keyboard('{Escape}'); await none(); expect(document.activeElement).toBe(tree()); expect(sent).toEqual([]);
});

test('the keys stand beside the acts, a line between two groups, and one act does what its button does', async () => {
 await open(); right(element(2)); await shown();
 expect(menu()!.querySelector('[role="menuitem"] .menu__keys')?.textContent).toBe('Tab'); expect(menu()!.querySelectorAll('[role="separator"]')).toHaveLength(4);
 await pick('Duplicate'); await expect.poll(() => document.querySelectorAll('.react-flow__node-topic').length).toBe(4); await none();
 right(element(2)); await shown(); await pick('Edit text'); await expect.poll(() => (document.activeElement as HTMLTextAreaElement).value).toBe('Leaf');
});

test('on one of several chosen the menu is for all of them; on a thing outside, for that thing alone', async () => {
 await open(); await userEvent.click(element(3)); await userEvent.keyboard('{Control>}'); element(4).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })); await userEvent.keyboard('{/Control}'); await expect.poll(picked).toEqual([id(3), id(4)]);
 right(element(4)); await shown(); expect(picked()).toEqual([id(3), id(4)]); expect(inMenu()).toEqual(inBar()); expect(inMenu()).toContain('Align');
 right(element(5)); await expect.poll(picked).toEqual([id(5)]); await shown(); expect(inMenu()).toEqual(inBar()); expect(inMenu()).not.toContain('Align'); expect(sent).toEqual([]);
});

test('an act with a panel opens the same panel beside the node, and Escape gives the focus back', async () => {
 await open(); right(element(2)); await shown(); await pick('Move'); const panel = () => document.querySelector<HTMLElement>('.wb-panel--here'); await expect.poll(panel).not.toBeNull();
 await expect.poll(() => panel()!.contains(document.activeElement)).toBe(true); const box = panel()!.getBoundingClientRect(); const node = element(2).getBoundingClientRect();
 expect(Math.abs(box.left - node.left)).toBeLessThan(3); expect(Math.min(Math.abs(box.top - node.bottom), Math.abs(node.top - box.bottom))).toBeLessThan(8);
 await userEvent.keyboard('{Escape}'); await expect.poll(panel).toBeNull(); expect(document.activeElement).toBe(tree());
 right(element(2)); await shown(); await pick('Color'); await userEvent.click(page.getByRole('button', { name: 'Red', exact: true })); await expect.poll(() => element(2).querySelector<HTMLElement>('.wb-node')!.dataset.color).toBe('red'); expect(panel()).toBeNull();
});

test('the keyboard opens the chosen node\'s menu beside it, and the empty board\'s when nothing is chosen', async () => {
 await open(); await userEvent.click(element(1));
 for (const key of ['{Shift>}{F10}{/Shift}', '{ContextMenu}']) {
  await userEvent.keyboard(key); await shown(); expect(inMenu()).toEqual(inBar()); expect(menu()!.contains(document.activeElement)).toBe(true); const box = menu()!.getBoundingClientRect(); const node = element(1).getBoundingClientRect();
  expect(Math.abs(box.left - node.left)).toBeLessThan(3); expect(Math.min(Math.abs(box.top - node.bottom), Math.abs(node.top - box.bottom))).toBeLessThan(14); await userEvent.keyboard('{Escape}'); await none(); expect(document.activeElement).toBe(tree());
 }
 await userEvent.keyboard('{Escape}'); expect(picked()).toEqual([]); await userEvent.keyboard('{Shift>}{F10}{/Shift}'); await shown(); expect(inMenu()).toContain('Sticky note'); await userEvent.keyboard('{Escape}'); await none(); expect(document.activeElement).toBe(tree());
});

test('with the focus on a button of a bar the key opens the menu too, and gives the focus back to the board', async () => {
 await open(); await userEvent.click(element(1)); await userEvent.click(page.getByRole('button', { name: 'Zoom in' })); const view = document.querySelector<HTMLElement>('.react-flow__viewport')!; let was = ''; await expect.poll(() => { const still = was === view.style.transform && !was.endsWith('scale(1)'); was = view.style.transform; return still; }).toBe(true); await userEvent.keyboard('{Shift>}{F10}{/Shift}'); await shown(); expect(inMenu()).toEqual(inBar());
});

test('Ctrl and a press on a node, a right-click on a Mac, drags nothing', async () => {
 await open(); const one = element(3); const at = middle(one); const was = one.style.transform; const says = { bubbles: true, cancelable: true, view: window, ctrlKey: true };
 one.dispatchEvent(new MouseEvent('mousedown', { ...says, clientX: at.x, clientY: at.y })); for (const by of [20, 60]) window.dispatchEvent(new MouseEvent('mousemove', { ...says, clientX: at.x + by, clientY: at.y + by })); await new Promise(next => requestAnimationFrame(next)); window.dispatchEvent(new MouseEvent('mouseup', says)); expect(one.style.transform).toBe(was); expect(sent).toEqual([]);
});

test('the empty board\'s menu puts things, chooses all, undoes, tidies and shows it all; what it puts lands at the point pressed', async () => {
 await open(); right(pane(), empty); await shown();
 expect(inMenu()).toEqual(['Sticky note', 'Shapes', 'Text', 'Frame', 'Image', 'Select all', 'Undo (off)', 'Redo (off)', 'Tidy up (off)', 'Fit to screen']);
 await pick('Shapes'); await userEvent.click(page.getByRole('button', { name: 'Circle', exact: true })); await expect.poll(() => document.querySelectorAll('[data-shape="circle"]').length).toBe(1);
 const near = (one: Element, to = empty) => { const at = middle(one); return Math.hypot(at.x - to.x, at.y - to.y); }; expect(near(document.querySelector('[data-shape="circle"]')!)).toBeLessThan(3); await userEvent.keyboard('{Escape}');
 right(pane(), { x: 1000, y: 200 }); await shown(); expect(inMenu()).toContain('Undo'); await pick('Undo'); await expect.poll(() => document.querySelectorAll('[data-shape="circle"]').length).toBe(0);
 right(pane(), empty); await shown(); await pick('Select all'); await expect.poll(() => picked().length).toBe(8);
});

// `scroll: 'none'` on a node's clicks as in ./whiteboard-came-back.test.tsx, whose words say why.
test('what was copied on a whiteboard is pasted at the point pressed, a node of the map too', async () => {
 await open(); const copy = () => tree().dispatchEvent(new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })); const added = (kind: string) => [...document.querySelectorAll<HTMLElement>(`.react-flow__node-${kind}`)].filter(one => !items.some(item => item.id === one.dataset.id));
 await userEvent.click(element(3), { scroll: 'none' }); copy(); right(pane(), empty); await shown(); await pick('Paste'); await expect.poll(() => added('note').length).toBe(1); await expect.poll(() => { const at = middle(added('note')[0]); return Math.hypot(at.x - empty.x, at.y - empty.y); }).toBeLessThan(3);
 const to = { x: 1000, y: 400 }; await userEvent.click(element(2).querySelector('.wb-node__title')!, { scroll: 'none' }); copy(); right(pane(), to); await shown(); await pick('Paste'); await expect.poll(() => added('topic').length).toBe(1); await expect.poll(() => { const box = added('topic')[0].getBoundingClientRect(); return Math.hypot(box.left - to.x, box.top + box.height / 2 - to.y); }).toBeLessThan(3);
});

test('the browser\'s menu stays where words are written, with Shift held, and on the bars', async () => {
 await open(); expect(right(element(2), undefined, { shiftKey: true })).toBe(true); expect(right(document.querySelector('.wb-bar--node')!)).toBe(true); expect(right(document.querySelector('.wb-overview')!)).toBe(true);
 await userEvent.dblClick(element(2).querySelector('.wb-node__title')!, { scroll: 'none' }); await expect.poll(() => document.activeElement?.tagName).toBe('TEXTAREA'); expect(right(document.activeElement!)).toBe(true); expect(menu()).toBeNull(); expect(sent).toEqual([]);
 await userEvent.keyboard('{Escape}'); const words = element(5).querySelector('.wb-card__text')!; getSelection()!.selectAllChildren(words); const at = { x: words.getBoundingClientRect().left + 8, y: middle(words).y }; expect(right(words, at)).toBe(true); getSelection()!.removeAllRanges(); expect(right(words, at)).toBe(false);
});

test('the menu stays in the window over the bars, and closes when the board moves or its thing goes', async () => {
 await open(); for (const at of [{ x: 1278, y: 560 }, { x: 640, y: 700 }, { x: 200, y: 795 }]) {
  right(pane(), at); await shown(); const box = menu()!.getBoundingClientRect(); expect(box.left).toBeGreaterThanOrEqual(0); expect(box.top).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(1280); expect(box.bottom).toBeLessThanOrEqual(800);
  for (const item of menu()!.querySelectorAll('[role="menuitem"]')) { const spot = middle(item); expect(item.contains(document.elementFromPoint(spot.x, spot.y))).toBe(true); }
 }
 pane().dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true, clientX: 300, clientY: 700 })); await none(); expect(document.activeElement).toBe(tree());
 right(element(3)); await shown(); await userEvent.click(page.getByRole('button', { name: 'Zoom out' })); await none();
});

test('a right-click on a corner, or on a thing half out of sight, moves and writes nothing', async () => {
 await open(); await userEvent.click(element(3)); const corner = document.querySelector('.wb-corner')!; expect(right(corner)).toBe(false); await shown(); await userEvent.keyboard('{Escape}');
 const view = document.querySelector<HTMLElement>('.react-flow__viewport')!; pane().dispatchEvent(new WheelEvent('wheel', { deltaX: 760, bubbles: true, cancelable: true, clientX: 300, clientY: 700 })); await expect.poll(() => element(3).getBoundingClientRect().left).toBeLessThan(0); const was = view.style.transform;
 right(element(3), { x: 5, y: middle(element(3)).y }); await shown(); await new Promise(next => setTimeout(next, 300)); expect(view.style.transform).toBe(was); expect(menu()).not.toBeNull(); expect(sent).toEqual([]);
});

test('a Viewer is given only what changes nothing, and no menu where nothing can be done', async () => {
 await open(answer({ edits: false, mine: false })); expect(right(element(1))).toBe(false); await shown(); expect(inMenu()).toEqual(inBar()); expect(inMenu()).toEqual(['Open', 'Fold branch']);
 await pick('Fold branch'); await expect.poll(() => element(2)).toBeNull(); right(element(1)); await shown(); await pick('Open branch'); await expect.poll(() => element(2)).not.toBeNull();
 right(element(2)); await shown(); expect(inMenu()).toEqual(inBar()); expect(inMenu()).toEqual(['Open', 'Fold branch (off)']); await userEvent.keyboard('{Escape}'); await none();
 right(pane(), empty); await shown(); expect(inMenu()).toEqual(['Fit to screen']); await userEvent.keyboard('{Escape}'); await none();
 right(part(0)); await shown(); expect(inMenu()).toContain('Open'); await userEvent.keyboard('{Escape}'); await none();
 for (const n of [3, 4, 5, 6, 7]) expect(right(part(n)), items[n].kind).toBe(true); expect(menu()).toBeNull(); expect(sent).toEqual([]);
});
