import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import '@/app/tokens.css';
import '@/app/shell.css';
import { ToastHost } from '@/app/toast';
import Canvas from '@/app/c/[slug]/work/whiteboards/canvas/canvas';
import { opened, play, type Act, type Answer, type Thing } from '@/lib/whiteboards/doc.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }), usePathname: () => '/c/acme/work/whiteboards/b', useSearchParams: () => new URLSearchParams() }));

// #5207: a node opened beside the map, with a server of the test's own. Two people and an Agent for real, a phone and a narrow
// board are tests/whiteboards-node.spec.ts's.
const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`; const root = id(0); const agent = 'a0000000-0000-4000-8000-000000000001';
const put = (n: number, title: string, parent: number | null, data: Record<string, unknown> = {}, more: Partial<Thing> = {}): Thing => ({ id: id(n), seq: 1, kind: 'topic', parent: parent === null ? null : id(parent), rank: n, x: null, y: null, data: { title, ...data }, ...more });
const details = '# لماذا\n\nالأسعار ارتفعت 10% هذا الشهر\nThe API is slow\n\n- one\n1. first\n- [ ] ask Nour\n- [x] cut the price\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\nconst x = 1\n```\n[site](https://example.com/a)';
const items = [put(0, 'Plan', null), put(1, 'Prices', 0, { hue: 'blue', note: details, link: 'https://example.com/' }, { agent }), put(2, 'Monthly', 1), put(3, 'أسعار سنوية', 1, { note: 'old note\n  with lines' }), put(4, 'Launch', 0, { hue: 'green' }),
 put(5, 'Sticky', null, { w: 120, h: 80 }, { kind: 'note', x: -400, y: -200 })];
const answer = (more: Partial<Answer['board']> = {}): Answer => ({ board: { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: 'A person', edits: true, restores: false, agents: { [agent]: 'Nora' }, ...more } as Answer['board'], items });
let sockets: Socket[] = [];
class Socket extends EventTarget { static OPEN = 1; readyState = 1; said: string[] = []; constructor() { super(); sockets.push(this); } close() {} send(words: string) { this.said.push(words); } }
let server: { sent: Act[][], asks: string[], other: (acts: Act[]) => void, data: (n: number) => Record<string, unknown> | undefined };
beforeEach(async () => { sessionStorage.clear(); localStorage.clear(); sockets = []; vi.stubGlobal('WebSocket', Socket); await page.viewport(1400, 800); });
afterEach(() => { vi.unstubAllGlobals(); });

async function open(first = answer(), width = 1400) {
 let state = opened(first); let seq = 1; const sent: Act[][] = []; const asks: string[] = [];
 const whole = () => ({ board: { ...state.board, seq }, items: [...state.things.values()].map(one => ({ ...one, seq })) }); const gone = (before: Map<string, Thing>) => [...before.keys()].filter(one => !state.things.has(one)).map(one => ({ id: one, seq, removed: true as const }));
 const apply = (acts: Act[]) => { const before = state.things; state = play(state, acts); seq += 1; return gone(before); };
 server = { sent, asks, data: n => state.things.get(id(n))?.data, other(acts) { const removed = apply(acts); const says = whole(); sockets.at(-1)?.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ changes: { ...says, items: [...says.items, ...removed] } }) })); } };
 vi.stubGlobal('fetch', vi.fn(async (ask: RequestInfo | URL, init?: RequestInit) => { asks.push(String(ask)); if (init?.method === 'PATCH') { const { acts } = JSON.parse(String(init.body)) as { acts: Act[] }; sent.push(acts); const removed = apply(acts); const says = whole(); return Response.json({ ...says, items: [...says.items, ...removed] }); } return Response.json(whole()); }));
 const screen = await render(<div className="gw" style={{ height: 780, width }}><Canvas company="c" slug="acme" person="p" first={first} back="/c/acme/work/whiteboards" /><ToastHost /></div>);
 await expect.poll(() => document.querySelector('.wb-flow[data-ready]')).not.toBeNull(); return screen;
}
const element = (n: number) => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id(n)}"]`)!; const tree = () => document.querySelector<HTMLElement>('[role="tree"]')!;
const panel = () => document.querySelector<HTMLElement>('.wb-side'); const title = () => panel()?.querySelector('h2')?.textContent ?? null; const showing = (name: string | null) => expect.poll(title).toBe(name);
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }); const press = (keys: string) => userEvent.keyboard(keys); const patches = () => server.sent.flat().filter(one => one.op === 'patch');
const field = () => page.getByRole('textbox', { name: 'Details' }); const typing = () => sockets.at(-1)!.said.map(one => (JSON.parse(one) as { typing: string | null }).typing).at(-1) ?? null;
const change = (n: number, data: Record<string, unknown>): Act => ({ op: 'patch', id: id(n), set: { data } });
// `scroll: 'none'` on a node's clicks as in ./whiteboard-came-back.test.tsx, whose words say why.
const rightClick = (one: Element) => { const box = one.getBoundingClientRect(); one.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 5, clientY: box.top + 5, button: 2, buttons: 2 })); };

const doors: [string, () => Promise<void>][] = [
 ['the mark of its details', async () => { await userEvent.click(element(1).querySelector('button.wb-node__mark')!, { scroll: 'none' }); }],
 ['Open in the bar', async () => { await userEvent.click(element(1), { scroll: 'none' }); await button('Open').click(); }],
 ['Open in the right-click menu', async () => { rightClick(element(1)); await page.getByRole('menuitem', { name: 'Open', exact: true }).click(); }],
 ['Shift and Enter', async () => { await userEvent.click(element(1), { scroll: 'none' }); await press('{Shift>}{Enter}{/Shift}'); }],
];
for (const [name, door] of doors) test(`a node opens beside the map by ${name}, the keyboard goes there, and Escape gives it back`, async () => {
 await open(); const asked = server.asks.length; await door(); await showing('Prices');
 await expect.poll(() => document.activeElement).toBe(panel()); await new Promise(done => setTimeout(done, 100)); expect(document.activeElement, 'nothing takes it back').toBe(panel());
 expect(server.asks.length, 'opening asks the server for nothing').toBe(asked); expect(document.querySelectorAll('[role="treeitem"][aria-selected="true"]')).toHaveLength(1); expect(document.querySelector('.wb-write__field')).toBeNull();
 await press('{Escape}'); await showing(null); await expect.poll(() => document.activeElement).toBe(tree()); expect(server.sent).toEqual([]);
});

test('a single press still chooses and a double press still writes the title; the old "Note and link" is gone', async () => {
 await open(); await userEvent.click(element(1), { scroll: 'none' }); expect(panel()).toBeNull(); expect(document.querySelector('[aria-label*="Note and link"]')).toBeNull(); rightClick(element(1)); await expect.poll(() => document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(3); expect([...document.querySelectorAll('[role="menuitem"]')].some(one => /Note|note/.test(one.textContent ?? ''))).toBe(false);
 await press('{Escape}'); await userEvent.dblClick(element(1).querySelector('.wb-node__title')!, { scroll: 'none' }); await expect.poll(() => (document.activeElement as HTMLTextAreaElement).value).toBe('Prices'); expect(panel()).toBeNull();
});

test('it shows where the node is, its details, link, work, what is under it and who added it, in that order, each way pressed', async () => {
 await open(); await userEvent.click(element(1)); await button('Open').click(); await showing('Prices'); const words = panel()!.textContent!;
 const order = ['Plan', 'Prices', 'Details', 'ask Nour', 'Link', 'https://example.com/', '2 nodes under it', 'Monthly', 'أسعار سنوية', 'Added by']; let from = 0; for (const one of order) { const at = words.indexOf(one, from); expect(at, one).toBeGreaterThanOrEqual(from); from = at + 1; }
 (button('Monthly').element() as HTMLElement).focus(); await press('{Enter}'); await showing('Monthly'); expect([...panel()!.querySelectorAll('nav li')].map(one => one.textContent)).toEqual(['Plan', 'Prices']); await expect.poll(() => document.activeElement).toBe(panel()); expect(document.querySelector('[role="treeitem"][aria-selected="true"]')?.ariaLabel).toContain('Monthly');
 await expect.element(button('Add details')).toBeVisible(); await panel()!.querySelectorAll<HTMLElement>('nav button')[0].click(); await showing('Plan'); expect(panel()!.querySelector('nav')).toBeNull(); await expect.element(button('Add details')).toBeVisible();
});

test('the details are drawn from their Markdown, each line in its own direction; HTML is text and no picture is loaded', async () => {
 await open(); await userEvent.click(element(1)); await button('Open').click(); await showing('Prices'); const drawn = panel()!.querySelector('.de')!;
 expect(drawn.querySelector('[role="heading"]')?.textContent).toBe('لماذا'); expect([...drawn.querySelectorAll('.de-line')].map(one => [one.textContent, getComputedStyle(one).direction])).toEqual([['الأسعار ارتفعت 10% هذا الشهر', 'rtl'], ['The API is slow', 'ltr']]);
 expect(['ul', 'ol', 'todo', 'table', 'code'].map(kind => drawn.querySelectorAll(`[data-t="${kind}"]`).length)).toEqual([1, 1, 2, 1, 1]); expect(drawn.querySelector('a')?.href).toBe('https://example.com/a');
 server.other([change(1, { note: '<img src="https://x.example/a.png" onerror="alert(1)"> <b>bold</b>\n![a photo](https://x.example/b.png)' })]); await expect.poll(() => panel()!.querySelector('.de')?.textContent).toContain('<b>bold</b>'); expect(panel()!.querySelector('img')).toBeNull(); expect(panel()!.textContent).toContain('a photo');
 await userEvent.click(element(3)); await showing('أسعار سنوية'); expect(panel()!.querySelector<HTMLElement>('.de-t')!.innerText).toBe('old note\nwith lines');
});

test('with it open the map is narrower, another node is chosen into it with the keyboard left on the map, and the chosen one is in sight', async () => {
 await open(); await userEvent.click(element(4)); await button('Open').click(); await showing('Launch'); await expect.poll(() => Math.abs(document.querySelector('.wb')!.getBoundingClientRect().right - panel()!.getBoundingClientRect().left)).toBeLessThan(1); const map = document.querySelector('.wb')!.getBoundingClientRect(); const side = panel()!.getBoundingClientRect(); expect(panel()!.offsetWidth).toBe(600);
 const clear = (n: number) => expect.poll(() => { const box = element(n).getBoundingClientRect(); return box.left >= map.left && box.right <= side.left && box.top >= map.top && box.bottom <= map.bottom; }).toBe(true); await clear(4);
 for (const n of [2, 1, 3]) { element(n).click(); await showing(items[n].data.title as string); expect(document.activeElement).toBe(tree()); await clear(n); }
 const view = document.querySelector<HTMLElement>('.react-flow__viewport')!; const was = view.style.transform; document.querySelector('.react-flow__pane')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true, clientX: 300, clientY: 600 })); await expect.poll(() => view.style.transform).not.toBe(was);
 await button('Zoom in').click(); expect(title()).toBe('أسعار سنوية'); expect(document.querySelector('.wb-told')?.textContent).toBe('Open beside the map: أسعار سنوية');
 element(5).click(); await expect.poll(() => document.querySelector('[role="treeitem"][aria-selected="true"]')?.ariaLabel).toContain('Sticky'); expect(title(), 'a thing with no details leaves it').toBe('أسعار سنوية');
 tree().focus(); await press('{Escape}'); await showing(null); expect(document.activeElement).toBe(tree());
});

test('a to-do ticked and details written are each one change and one Undo, from the panel too', async () => {
 await open(); await userEvent.click(element(1)); await button('Open').click(); (page.getByRole('checkbox', { name: 'ask Nour' }).element() as HTMLElement).focus(); await press(' '); await expect.poll(() => server.sent.length).toBe(1);
 expect(server.sent).toEqual([[change(1, { note: details.replace('- [ ] ask Nour', '- [x] ask Nour') })]]); await press('{Control>}z{/Control}'); await expect.poll(() => server.data(1)?.note).toBe(details); await expect.element(page.getByRole('checkbox', { name: 'ask Nour' })).toHaveAttribute('aria-checked', 'false');
 await button('Edit details').click(); await expect.poll(() => document.activeElement?.tagName).toBe('TEXTAREA'); expect((document.activeElement as HTMLTextAreaElement).value).toBe(details); await field().fill('Shorter'); await press('{Control>}{Enter}{/Control}'); await expect.poll(() => server.data(1)?.note).toBe('Shorter'); await expect.poll(() => document.activeElement?.textContent).toBe('Edit details');
 await press('{Control>}z{/Control}'); await expect.poll(() => server.data(1)?.note).toBe(details); await button('Edit details').click(); await field().fill('Never'); await press('{Escape}'); await expect.element(button('Edit details')).toBeVisible(); expect(title(), 'Escape in the field leaves the field alone').toBe('Prices'); expect(server.data(1)?.note).toBe(details); expect(localStorage.getItem('gtmworks:unsent') ?? '').not.toContain('Never');
});

test('an Agent is held off only while a person writes: read, the details change as they come', async () => {
 await open(); await userEvent.click(element(1)); await button('Open').click(); await showing('Prices'); expect(typing()).toBeNull(); server.other([change(1, { note: 'From the Agent' })]); await expect.poll(() => panel()!.querySelector('.de')?.textContent).toBe('From the Agent');
 await button('Edit details').click(); await expect.poll(typing).toBe(id(1)); await button('Cancel').click(); await expect.poll(typing).toBeNull(); await button('Edit link').click(); await expect.poll(typing).toBe(id(1)); await press('{Escape}'); await expect.poll(typing).toBeNull(); expect(server.sent).toEqual([]);
 // Words kept from before open their field again, which holds nobody off until the person is at it.
 await button('Edit details').click(); await field().fill('half'); element(4).click(); await showing('Launch'); await expect.poll(typing).toBeNull(); const said = sockets.at(-1)!.said.length; element(1).click(); await showing('Prices'); await expect.element(field()).toHaveValue('half'); server.other([change(1, { note: 'Agent again' })]); await expect.element(page.getByRole('alert')).toBeVisible(); expect(sockets.at(-1)!.said.slice(said).some(one => one.includes(id(1)))).toBe(false); await field().click(); await expect.poll(typing).toBe(id(1)); await expect.element(field()).toHaveValue('half');
});

test('words being written are kept when another node is chosen and when the page is loaded again', async () => {
 const screen = await open(); await userEvent.click(element(2)); await button('Open').click(); await button('Add details').click(); await field().fill('كلام لم يكتمل'); element(4).click(); await showing('Launch'); await expect.poll(typing).toBeNull();
 element(2).click(); await showing('Monthly'); await expect.element(field()).toHaveValue('كلام لم يكتمل'); await screen.unmount();
 await open(); await userEvent.click(element(2)); await button('Open').click(); await expect.element(field()).toHaveValue('كلام لم يكتمل'); await button('Done').click(); await expect.poll(() => server.data(2)?.note).toBe('كلام لم يكتمل'); expect(localStorage.getItem('gtmworks:unsent')).not.toContain('كلام');
 // Taken back to what it said, there is nothing to keep.
 await button('Edit details').click(); await field().fill('x'); await field().fill('كلام لم يكتمل'); element(4).click(); await showing('Launch'); element(2).click(); await showing('Monthly'); await expect.element(button('Edit details')).toBeVisible();
});

test('changed by somebody else meanwhile, the words stay in the field and the person is told what it says now', async () => {
 await open(); await userEvent.click(element(3)); await button('Open').click(); await button('Edit details').click(); server.other([change(3, { note: 'untouched yet' })]); await expect.element(field()).toHaveValue('untouched yet'); expect(page.getByRole('alert').query()).toBeNull();
 await field().fill('mine'); server.other([change(3, { note: 'theirs' })]); await expect.element(page.getByRole('alert')).toHaveTextContent('Somebody changed this while you were writing. Your words are still here, and Done puts them in place of what it says now:'); await expect.element(field()).toHaveValue('mine'); expect(panel()!.querySelector('.wb-side__now')?.textContent).toBe('theirs');
 server.other([change(3, { note: null })]); await expect.element(page.getByRole('alert')).toHaveTextContent('Somebody took this away while you were writing. Your words are still here, and Done puts them back.'); await button('Done').click(); await expect.poll(() => server.data(3)?.note).toBe('mine');
});

test('10,000 letters of Arabic are kept, and one more is said in words with nothing saved', async () => {
 await open(); await userEvent.click(element(2)); await button('Open').click(); await button('Add details').click(); const long = 'ضاد '.repeat(2500).slice(0, 9999) + 'ض'; await field().fill(`${long}ضض`);
 await expect.element(page.getByRole('alert')).toHaveTextContent('These details are 2 characters too long. A node holds 10,000.'); await button('Done').click(); expect(server.sent).toEqual([]); await field().fill(long); expect(page.getByRole('alert').query()).toBeNull(); await button('Done').click(); await expect.poll(() => server.data(2)?.note).toBe(long);
});

test('a Viewer reads all of it and is given nothing that changes it', async () => {
 await open(answer({ edits: false, mine: false })); await userEvent.click(element(1)); await press('{Shift>}{Enter}{/Shift}'); await showing('Prices'); expect([...panel()!.querySelectorAll('button')].map(one => one.textContent || one.ariaLabel)).toEqual(['Plan', 'Close', 'Show more', 'Monthly', 'أسعار سنوية']);
 await expect.element(page.getByRole('checkbox', { name: 'ask Nour' })).toHaveAttribute('aria-disabled', 'true'); (page.getByRole('checkbox', { name: 'ask Nour' }).element() as HTMLElement).click(); await button('Monthly').click(); await expect.element(page.getByText('No details yet.')).toBeVisible(); expect(patches()).toEqual([]);
});

test('deleting the open node, here or by somebody else, closes the panel and says so', async () => {
 await open(); await userEvent.click(element(2)); await button('Open').click(); await showing('Monthly'); server.other([{ op: 'remove', ids: [id(2)] }]); await showing(null); await expect.element(page.getByText('“Monthly” was deleted, so its details closed.')).toBeVisible(); await expect.poll(() => document.activeElement).toBe(tree());
 await userEvent.click(element(4)); await button('Open').click(); await showing('Launch'); element(4).click(); await press('{Delete}'); await showing(null); await expect.element(page.getByText('“Launch” was deleted, so its details closed.')).toBeVisible();
 // Words not saved yet are said to be kept, and are there when the node is put back.
 const was = items[3]; await userEvent.click(element(3)); await button('Open').click(); await button('Edit details').click(); await field().fill('not saved'); server.other([{ op: 'remove', ids: [id(3)] }]); await showing(null); await expect.element(page.getByText('What you were writing is kept in this browser', { exact: false })).toBeVisible();
 server.other([{ op: 'put', id: was.id, kind: 'topic', parent: was.parent, rank: 3, x: null, y: null, data: was.data }]); await expect.poll(() => element(3)).not.toBeNull(); await userEvent.click(element(3)); await button('Open').click(); await expect.element(field()).toHaveValue('not saved');
});

test('a node in a folded branch is opened from the one it is under, with the one that hides it chosen on the map, and a press on that one shows it', async () => {
 await open(); await userEvent.click(element(1)); await press(' '); await expect.poll(() => element(2)).toBeNull(); await button('Open').click(); await button('Monthly').click(); await showing('Monthly'); expect(document.querySelector('[role="treeitem"][aria-selected="true"]')?.ariaLabel).toContain('Prices');
 element(1).querySelector<HTMLElement>('.wb-node__title')!.click(); await showing('Prices');
});

test('a pasted list brings the details of its branches, in as many nodes as without them', async () => {
 await open(); element(4).click(); await expect.poll(() => document.querySelector('[role="treeitem"][aria-selected="true"]')?.ariaLabel).toBe('Launch'); const text = '- Flyers\n  > # لماذا\n  > - [ ] اسأل المطبعة\n  > - [x] price\n  - Paper\n- Radio'; const data = new DataTransfer(); data.setData('text/plain', text); tree().dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
 await expect.poll(() => server.sent.flat().map(one => one.op === 'put' ? [one.data.title, one.data.note ?? null] : null)).toEqual([['Flyers', '# لماذا\n- [ ] اسأل المطبعة\n- [x] price'], ['Paper', null], ['Radio', null]]);
 await button('Open').click(); await showing('Flyers'); await expect.element(page.getByRole('checkbox', { name: 'اسأل المطبعة' })).toHaveAttribute('aria-checked', 'false');
 // Details no node can hold are not cut: nothing is pasted, and it is said.
 server.sent.length = 0; const over = new DataTransfer(); over.setData('text/plain', `- Long\n  > ${'ض'.repeat(10_002)}`); tree().focus(); tree().dispatchEvent(new ClipboardEvent('paste', { clipboardData: over, bubbles: true, cancelable: true })); await expect.element(page.getByText('Nothing was pasted: the details under “Long” are 2 characters too long. A node holds 10,000.')).toBeVisible(); expect(server.sent).toEqual([]);
});

test('on a narrow board it lies over the whole map, which is out of the keyboard\'s way until it closes', async () => {
 await open(answer(), 640); const mark = element(1); mark.click(); await press('{Shift>}{Enter}{/Shift}'); await showing('Prices'); const box = panel()!.getBoundingClientRect(); const home = document.querySelector('.wb-beside')!.getBoundingClientRect(); expect([box.width, box.height]).toEqual([home.width, home.height]);
 await expect.poll(() => getComputedStyle(document.querySelector('.wb')!).visibility).toBe('hidden'); await button('Close').click(); await showing(null); await expect.poll(() => document.activeElement).toBe(tree()); expect(getComputedStyle(document.querySelector('.wb')!).visibility).toBe('visible');
});
