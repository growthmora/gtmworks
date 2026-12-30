import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import '@/app/tokens.css';
import '@/app/shell.css';
import Canvas from '@/app/c/[slug]/work/whiteboards/canvas/canvas';
import { opened, play, type Act, type Answer, type Thing } from '@/lib/whiteboards/doc.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }), usePathname: () => '/c/acme/work/whiteboards/b', useSearchParams: () => new URLSearchParams() }));

// #5239: a node's level, set from the bar, the menu and the panel, drawn as a card and told with what is missing, with a server of
// the test's own. What a level says and what becomes of it are tests/whiteboard-levels.test.mjs's; the real server, a Viewer and the
// three widths are tests/whiteboards-levels.spec.ts's.
const id = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`; const root = id(0);
const put = (n: number, title: string, parent: number | null, data: Record<string, unknown> = {}, more: Partial<Thing> = {}): Thing => ({ id: id(n), seq: 1, kind: 'topic', parent: parent === null ? null : id(parent), rank: n, x: null, y: null, data: { title, ...data }, ...more });
const long = 'We raise the **monthly** price to [240](https://example.com) before the new term, and keep the old one for whoever paid. ';
const items = [put(0, 'Plan', null), put(1, 'Prices', 0, { hue: 'blue', level: 'strategy', note: `${long.repeat(4)}\n\n## Why\nCosts went up\n\n## Evidence\n` }), put(2, 'Monthly', 1, { level: 'decision', note: '# Why\nIt loses money' }), put(3, 'أسعار سنوية', 1, { note: 'سطر واحد' }), put(4, 'Bare', 1),
 put(5, 'Sticky', null, { w: 120, h: 80 }, { kind: 'note', x: -400, y: -200 })];
class Socket extends EventTarget { static OPEN = 1; readyState = 1; close() {} send() {} }
beforeEach(async () => { sessionStorage.clear(); localStorage.clear(); vi.stubGlobal('WebSocket', Socket); await page.viewport(1400, 800); });
afterEach(() => { vi.unstubAllGlobals(); });
let data: (n: number) => Record<string, unknown>; let sent: Act[][];

async function open({ edits = true, things = items } = {}) {
 const first: Answer = { board: { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: 'A person', edits, restores: false } as Answer['board'], items: things };
 let state = opened(first); let seq = 1; const whole = () => Response.json({ board: { ...state.board, seq }, items: [...state.things.values()].map(one => ({ ...one, seq })) }); sent = []; data = n => state.things.get(id(n))!.data;
 vi.stubGlobal('fetch', vi.fn(async (_: RequestInfo | URL, init?: RequestInit) => { if (init?.method === 'PATCH') { const { acts } = JSON.parse(String(init.body)) as { acts: Act[] }; sent.push(acts); state = play(state, acts); seq += 1; } return whole(); }));
 await render(<div className="gw" style={{ height: 780, width: 1400 }}><Canvas company="c" slug="acme" person="p" first={first} back="/c/acme/work/whiteboards" /></div>);
 await expect.poll(() => document.querySelector('.wb-flow[data-ready]')).not.toBeNull();
}
const element = (n: number) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id(n)}"]`)!; const card = (n: number) => element(n).querySelector<HTMLElement>('.wb-node')!; const tree = () => document.querySelector<HTMLElement>('[role="tree"]')!;
const panel = () => document.querySelector<HTMLElement>('.wb-side')!; const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }); const field = () => page.getByRole('textbox', { name: 'Details' });
const levels = (...of: number[]) => of.map(n => data(n).level ?? null); const missing = () => [...panel().querySelectorAll('.wb-side__missing li')].map(one => one.textContent);
const rightClick = (one: Element) => { const box = one.getBoundingClientRect(); one.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 5, clientY: box.top + 5, button: 2, buttons: 2 })); };
const both = async (...of: number[]) => { await userEvent.click(element(of[0])); for (const n of of.slice(1)) await userEvent.click(element(n), { modifiers: ['Control'] }); };

const places: [string, (n: number, word: string) => Promise<void>][] = [
 ['the bar', async (_, word) => { await page.getByRole('toolbar', { name: 'Node tools' }).getByRole('button', { name: 'Level' }).click(); await page.getByRole('dialog', { name: 'Level' }).getByRole('button', { name: new RegExp(`^${word}`) }).click(); }],
 ['the right-click menu', async (n, word) => { rightClick(element(n)); await page.getByRole('menuitem', { name: 'Level', exact: true }).click(); await page.getByRole('dialog', { name: 'Level' }).getByRole('button', { name: new RegExp(`^${word}`) }).click(); }],
 ['the panel', async (_, word) => { (page.getByRole('group', { name: 'Level' }).getByRole('button', { name: word, exact: true }).element() as HTMLElement).click(); }],
];
for (const [place, pick] of places) test(`from ${place} a level is set, changed and taken away, for one node and for several, each one step of Undo`, async () => {
 await open(); if (place === 'the panel') { await userEvent.click(element(4)); await button('Open').click(); }
 const undone = async (was: (string | null)[], ...of: number[]) => { tree().focus(); await userEvent.keyboard('{Control>}z{/Control}'); await expect.poll(() => levels(...of)).toEqual(was); };
 await userEvent.click(element(4)); await pick(4, 'Work'); await expect.poll(() => levels(4)).toEqual(['work']); expect(card(4).querySelector('.wb-node__level')?.textContent).toBe('Work'); await pick(4, 'Goal'); await expect.poll(() => levels(4)).toEqual(['goal']);
 await undone(['work'], 4); await userEvent.click(element(4)); await pick(4, 'No level'); await expect.poll(() => levels(4)).toEqual([null]); expect(card(4).dataset.level).toBeUndefined(); expect(data(4)).not.toHaveProperty('level'); await undone(['work'], 4); await undone([null], 4);
 // Several together: the ones that have it already are left as they are, and it is one change.
 await both(3, 2, 4); await pick(2, 'Decision'); await expect.poll(() => levels(2, 3, 4)).toEqual(['decision', 'decision', 'decision']); expect(sent.at(-1)).toHaveLength(2); await undone(['decision', null, null], 2, 3, 4);
 await both(3, 2, 4); await pick(2, 'No level'); await expect.poll(() => levels(2, 3, 4)).toEqual([null, null, null]); await undone(['decision', null, null], 2, 3, 4); expect(data(3).note).toBe('سطر واحد');
});

test('what is placed anywhere has no level: with it alone chosen there is no button, and among nodes it is passed over', async () => {
 await open(); const tools = page.getByRole('toolbar', { name: 'Node tools' }); await userEvent.click(element(5)); await expect.element(tools.getByRole('button', { name: 'Level' })).not.toBeInTheDocument();
 await both(4, 5); await places[0][1](4, 'Work'); await expect.poll(() => levels(4, 5)).toEqual(['work', null]); expect(sent.at(-1)).toHaveLength(1);
});

test('a card shows its level in words, its title and three lines of its summary; with none there is no empty space', async () => {
 await open(); const one = card(1); const sum = one.querySelector<HTMLElement>('.wb-node__sum')!; expect([...one.children].slice(0, 2).map(each => each.textContent)).toEqual(['Strategy', 'Prices']);
 expect(sum.textContent).toMatch(/^We raise the monthly price to 240 before the new term/); expect(sum.offsetHeight).toBe(54); expect(sum.scrollHeight).toBeGreaterThan(54);
 // Details that begin with a heading: no summary, and the card ends under its title.
 expect(card(2).querySelector('.wb-node__sum')).toBeNull(); const title = card(2).querySelector('.wb-node__title')!.getBoundingClientRect(); const zoom = element(2).getBoundingClientRect().height / element(2).offsetHeight; expect((card(2).getBoundingClientRect().bottom - title.bottom) / zoom).toBeLessThan(14);
 // A node with none is drawn as it was, its details behind its mark alone.
 expect(card(3).querySelector('.wb-node__level, .wb-node__sum')).toBeNull(); expect([...tree().querySelectorAll('[role="treeitem"]')].map(each => each.ariaLabel?.split('. ')[0])).toEqual(['Plan', 'Strategy: Prices', 'Decision: Monthly', 'أسعار سنوية', 'Bare', 'Sticky note: Sticky']);
});

test('the summary goes when the map is too far out to read it, and no node is measured anew or moved', async () => {
 await open(); const far = () => document.querySelector('.wb')!.hasAttribute('data-far'); const sum = () => getComputedStyle(card(1).querySelector('.wb-node__sum')!).visibility; const places = () => [1, 2, 3, 4].map(n => [element(n).style.transform, element(n).offsetHeight]); expect([far(), sum()]).toEqual([false, 'visible']); const was = places();
 const view = document.querySelector<HTMLElement>('.react-flow__viewport')!; const zoomed = async (name: string, times: number) => { for (let time = 0; time < times; time += 1) { const before = document.querySelector('.wb-zoom__n')!.textContent; await button(name).click(); await expect.poll(() => document.querySelector('.wb-zoom__n')!.textContent).not.toBe(before);
  await expect.poll(async () => { const now = view.style.transform; await new Promise(next => requestAnimationFrame(() => requestAnimationFrame(next))); return now === view.style.transform; }).toBe(true); } };
 await zoomed('Zoom out', 3); await expect.poll(far).toBe(true); expect(sum()).toBe('hidden'); expect(places()).toEqual(was);
 await zoomed('Zoom in', 3); await expect.poll(far).toBe(false); expect(sum()).toBe('visible'); expect(places()).toEqual(was);
});

test('the panel tells what is missing; a press puts the heading at the end once with the keyboard under it, and saves nothing before Done', async () => {
 await open(); await userEvent.click(element(1)); await button('Open').click(); await expect.poll(missing).toEqual(['What we will do', 'Evidence', 'Alternatives', 'Measure']); const note = data(1).note as string;
 await button('Write Measure').click(); const text = () => document.activeElement as HTMLTextAreaElement; await expect.poll(() => text().tagName).toBe('TEXTAREA'); expect(text().value).toBe(`${note.trimEnd()}\n\n## Measure\n`); expect(text().selectionStart).toBe(text().value.length);
 await userEvent.keyboard('90% stay'); await expect.poll(missing).toEqual(['What we will do', 'Evidence', 'Alternatives']);
 // Evidence stands there with nothing under it: the keyboard goes under it, and it is not written twice.
 await button('Write Evidence').click(); await button('Write Evidence').click(); expect(text().value.match(/## Evidence/g)).toHaveLength(1); expect(text().value.slice(0, text().selectionStart)).toMatch(/## Evidence\n$/); await userEvent.keyboard('March bill'); expect(sent).toEqual([]);
 await button('Done').click(); await expect.poll(() => sent.length).toBe(1); expect(data(1).note).toContain('## Evidence\nMarch bill'); expect(data(1).note).toMatch(/## Measure\n90% stay$/); expect(missing()).toEqual(['What we will do', 'Alternatives']);
 // In the language of the title, on a node with no details, and dropped with Escape.
 // The panel covers this node's middle: the part in sight is pressed, as a person has to; a press on its middle was lost on a busy machine (#5462).
 await userEvent.click(element(3), { position: { x: 10, y: 10 } }); await expect.poll(() => panel()?.querySelector('#wb-side-title')?.textContent).toBe(data(3).title); await places[2][1](3, 'Work'); await expect.poll(missing).toEqual(['المطلوب', 'يخلص لما']); await button('Write يخلص لما').click(); await expect.poll(() => text().value).toBe('سطر واحد\n\n## يخلص لما\n'); await userEvent.keyboard('{Escape}'); await expect.element(field()).not.toBeInTheDocument(); expect(data(3).note).toBe('سطر واحد');
});

test('who may only read sees the level, the summary and what is missing, and nothing to change them', async () => {
 await open({ edits: false }); expect(card(1).querySelector('.wb-node__level')?.textContent).toBe('Strategy'); expect(card(1).querySelector('.wb-node__sum')).not.toBeNull(); await expect.element(button('Level')).not.toBeInTheDocument();
 await userEvent.click(element(1)); await userEvent.keyboard('{Shift>}{Enter}{/Shift}'); await expect.poll(() => panel()?.querySelector('.wb-side__level')?.textContent).toBe('Strategy'); expect(missing()).toEqual(['What we will do', 'Evidence', 'Alternatives', 'Measure']); expect(panel().querySelectorAll('.wb-side__missing button, .wb-side__levels button')).toHaveLength(0);
 rightClick(element(1)); await expect.element(page.getByRole('menuitem', { name: 'Open', exact: true })).toBeVisible(); expect([...document.querySelectorAll('[role="menuitem"]')].some(one => one.textContent === 'Level')).toBe(false);
});
