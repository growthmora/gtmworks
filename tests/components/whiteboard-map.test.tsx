import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import '@/app/tokens.css';
import Canvas from '@/app/c/[slug]/work/whiteboards/canvas/canvas';
import { opened, play, type Act, type Answer, type Thing } from '@/lib/whiteboards/doc.mjs';

const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/c/acme/work/whiteboards/b', useSearchParams: () => new URLSearchParams() }));

// #5050: an open whiteboard on its canvas, with a server of the test's own that keeps the acts it is sent. What the
// database refuses is supabase/tests/whiteboards.sql's, two people for real are tests/whiteboards.spec.ts's.
const root = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const thing = (own: string, parent: string | null, title: string, rank = 1, more: Record<string, unknown> = {}): Thing => ({ id: own, seq: 1, kind: 'topic', parent, rank, x: null, y: null, data: { title, ...more } });
/** Plan › A (A1, A2), B (B1), C. */
const filled = [thing(root, null, 'Plan', 0), thing(id(1), root, 'A', 1, { hue: 'blue' }), thing(id(11), id(1), 'A1', 1), thing(id(12), id(1), 'A2', 2), thing(id(2), root, 'B', 2, { hue: 'green' }), thing(id(21), id(2), 'B1', 1), thing(id(3), root, 'C', 3, { hue: 'orange' })];
const boardOf = (items: Thing[], more: Partial<Answer['board']> = {}): Answer => ({ board: { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: 'A person', edits: true, restores: false, ...more }, items });

let server: ReturnType<typeof serverOf>; let sockets: Socket[] = [];
class Socket extends EventTarget { static OPEN = 1; readyState = 1; closed = false; url: string; said: string[] = []; constructor(url: string) { super(); this.url = url; sockets.push(this); } close() { this.closed = true; } send(words: string) { this.said.push(words); } say(changes: Answer) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ changes }) })); } }
function serverOf(first: Answer) {
 let state = opened(first); let seq = first.board.seq; let online = true; const sent: Act[][] = [];
 const changes = new Map<string, number>(first.items.map(item => [item.id, item.seq]));
 const since = (from: number): Answer => ({ board: { ...state.board, seq }, items: [...changes].filter(([, at]) => at > from).map(([own, at]) => { const now = state.things.get(own); return now ? { ...now, seq: at } : { id: own, seq: at, removed: true as const }; }) });
 const apply = (acts: Act[]) => { const before = state.things; state = play(state, acts); seq += 1; for (const own of new Set([...before.keys(), ...state.things.keys()])) if (before.get(own) !== state.things.get(own)) changes.set(own, seq); };
 return {
  sent, titles: () => [...state.things.values()].map(one => one.data.title as string), thing: (title: string) => [...state.things.values()].find(one => one.data.title === title), board: () => state.board,
  online(on: boolean) { online = on; },
  /** A change of another person's, told over the socket. */
  other(acts: Act[]) { const from = seq; apply(acts); sockets.filter(one => !one.closed).at(-1)?.say(since(from)); },
  answer: async (_: RequestInfo | URL, init?: RequestInit) => {
   if (!online) throw new TypeError('Failed to fetch');
   if (init?.method !== 'PATCH') return Response.json(since(0));
   const body = JSON.parse(String(init.body)) as { acts: Act[], since: number }; sent.push(body.acts); apply(body.acts); return Response.json(since(body.since));
  },
 };
}
beforeEach(async () => { sessionStorage.clear(); sockets = []; vi.stubGlobal('WebSocket', Socket); await page.viewport(1280, 800); });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

async function open(first = boardOf(filled)) {
 server = serverOf(first); vi.stubGlobal('fetch', vi.fn(server.answer));
 const screen = await render(<div className="gw" style={{ height: 760 }}><Canvas company="c" slug="acme" person="p" first={first} back="/c/acme/work/whiteboards" /></div>);
 await expect.poll(() => document.querySelector('.wb-flow[data-ready]')).not.toBeNull();
 return screen;
}
const items = () => [...document.querySelectorAll('[role="treeitem"]')].map(one => `${'·'.repeat(Number(one.ariaLevel) - 1)}${one.ariaLabel}`);
const chosen = () => document.querySelector('[role="treeitem"][aria-selected="true"]')?.ariaLabel ?? null;
const nodeOf = (title: string) => [...document.querySelectorAll<HTMLElement>('.wb-node')].find(one => (one.querySelector('.wb-node__title:not(.wb-write)')?.textContent ?? one.querySelector('textarea')?.value) === title) as HTMLElement;
const field = () => document.querySelector<HTMLTextAreaElement>('.wb-write__field');
// `scroll: 'none'` as in ./whiteboard-came-back.test.tsx, whose words say why.
const choose = async (title: string) => { await userEvent.click(nodeOf(title), { scroll: 'none' }); await expect.poll(chosen).toContain(title); };
const press = (keys: string) => userEvent.keyboard(keys);
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const paste = (text: string, html = '') => { const data = new DataTransfer(); data.setData('text/plain', text); if (html) data.setData('text/html', html); document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); };
const saved = () => expect.poll(() => document.querySelector('.wb-state')?.textContent).toBe('Saved');

test('a new board opens with its central topic ready to write in, and three levels are built from the keyboard alone', async () => {
 await open(boardOf([{ ...thing(root, null, '', 0), data: {} }], { grows: null }));
 await expect.poll(() => document.activeElement).toBe(field());
 await press('Launch{Tab}Audience{Tab}Students{Enter}');
 // Enter ends the writing; the next one adds a sibling.
 expect(field()).toBeNull(); expect(chosen()).toBe('Students');
 await press('{Enter}Parents{Enter}{ArrowLeft}{Enter}Channels{Enter}');
 expect(items()).toEqual(['Launch', '·Audience', '··Students', '··Parents', '·Channels']);
 await saved(); expect(server.titles().sort()).toEqual(['Audience', 'Channels', 'Launch', 'Parents', 'Students']);
});

test('typing takes the place of the words, F2 goes on with them, Escape leaves them as they were', async () => {
 await open(); await choose('C');
 await press('New{Enter}'); expect(items()).toContain('·New');
 await press('{F2} words{Enter}'); expect(items()).toContain('·New words');
 await press('{F2} not these{Escape}'); expect(items()).toContain('·New words'); expect(chosen()).toBe('New words');
});

test('the keys work with the keyboard set to Arabic, where a letter and Ctrl with Z say other characters', async () => {
 await open(); await choose('C');
 const at = document.activeElement as HTMLElement;
 at.dispatchEvent(new KeyboardEvent('keydown', { key: 'ش', code: 'KeyA', bubbles: true, cancelable: true }));
 await expect.poll(field).not.toBeNull(); await userEvent.fill(field() as HTMLTextAreaElement, 'شهر'); await press('{Enter}');
 expect(items()).toContain('·شهر');
 const letter = (code: string, key: string, shiftKey = false) => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, code, ctrlKey: true, shiftKey, bubbles: true, cancelable: true }));
 letter('KeyZ', 'ئ'); await expect.poll(items).toContain('·C');
 letter('KeyZ', 'ئ', true); await expect.poll(items).toContain('·شهر');
});

test('arrows move between nodes, Space folds and says how many it hides, Delete removes the branch', async () => {
 await open(); await choose('Plan');
 await press('{ArrowRight}'); expect(chosen()).toBe('B'); await press('{ArrowUp}'); expect(chosen()).toBe('A'); await press('{ArrowRight}'); expect(chosen()).toBe('A1');
 await press('{ArrowDown}{ArrowDown}'); expect(chosen()).toBe('B1'); await press('{ArrowLeft}{ArrowUp}'); expect(chosen()).toBe('A');
 await press(' '); expect(chosen()).toBe('A. Folded, hides 2 nodes'); expect(items()).not.toContain('··A1'); expect(nodeOf('A').querySelector('.wb-fold')?.textContent).toBe('2');
 await press(' '); expect(items()).toContain('··A1');
 await press('{Delete}'); expect(items()).toEqual(['Plan', '·B', '··B1', '·C']); expect(chosen()).toBe('B. '.slice(0, 1));
});

test('Tab passes the map by while no node is chosen, and Escape gives it back', async () => {
 await open(); await choose('C'); const map = document.querySelector('[role="tree"]');
 await press('{Tab}'); expect(field()).not.toBeNull(); await press('{Escape}'); await expect.poll(() => document.activeElement).toBe(map);
 expect(items()).toHaveLength(7);
 await press('{Escape}'); expect(chosen()).toBeNull(); await press('{Tab}'); expect(document.activeElement).not.toBe(map); expect(items()).toHaveLength(7);
});

test('every act of the keyboard has its button', async () => {
 await open(); await choose('B');
 await button('Add child').click(); await press('B2{Enter}'); expect(items()).toContain('··B2');
 await button('Add sibling').click(); await press('B3{Enter}'); expect(items().slice(-4)).toEqual(['··B1', '··B2', '··B3', '·C']);
 await button('Edit text').click(); await press(' more{Enter}'); expect(items()).toContain('··B3 more');
 await button('Delete node').click(); expect(items()).not.toContain('··B3 more');
 await choose('A'); await button('Fold branch').click(); expect(chosen()).toContain('hides 2'); await button('Open branch').click(); expect(chosen()).toBe('A');
 await button('Move').click(); await button(/^Down/).click(); expect(items().filter(one => /^·\w$/.test(one))).toEqual(['·B', '·A', '·C']);
 await page.getByRole('combobox', { name: 'Move under' }).selectOptions('B'); expect(items()).toContain('··A');
 await button('Color').click(); await button('Red').click(); expect(nodeOf('A').dataset.color).toBe('red'); expect(nodeOf('A1').dataset.color).toBe('red');
 await button('Undo').click(); await expect.poll(() => nodeOf('A').dataset.color).toBe('green'); await button('Redo').click(); await expect.poll(() => nodeOf('A').dataset.color).toBe('red');
});

test('a node keeps its details and a link, and an address that is none is said', async () => {
 await open(); await choose('C'); await button('Open').click();
 await button('Add details').click(); await page.getByRole('textbox', { name: 'Details' }).fill('Why it matters'); await button('Done').click();
 await button('Add link').click(); await page.getByRole('textbox', { name: 'Link' }).fill('javascript:alert(1)'); await button('Done').click();
 await expect.element(page.getByRole('alert')).toHaveTextContent('Enter a web address or an email address.'); await page.getByRole('textbox', { name: 'Link' }).fill('example.com/plan'); await button('Done').click();
 expect(chosen()).toBe('C. Note: Why it matters. Link: https://example.com/plan'); expect(nodeOf('C').querySelector('a')?.href).toBe('https://example.com/plan');
});

test('undo takes back each act of this person, one stretch of writing at a time, and never another person\'s change', async () => {
 await open(); await choose('C');
 await press('{Tab}Mine{Enter}'); await saved(); expect(items()).toContain('··Mine');
 server.other([{ op: 'patch', id: id(2), set: { data: { title: 'Theirs' } } }]); await expect.poll(items).toContain('·Theirs');
 await choose('A'); await press('Ours{Enter}'); await saved();
 // The other person writes over this one's words: they are theirs now.
 server.other([{ op: 'patch', id: id(1), set: { data: { title: 'Theirs too' } } }]); await expect.poll(items).toContain('·Theirs too');
 await press('{Control>}z{/Control}');
 expect(items()).toEqual(['Plan', '·Theirs too', '··A1', '··A2', '·Theirs', '··B1', '·C']);
 await expect.element(button('Undo')).toHaveAttribute('aria-disabled', 'true');
 await press('{Control>}{Shift>}Z{/Shift}{/Control}'); expect(items()).toContain('··Mine'); await saved(); expect(server.titles()).toContain('Mine');
});

test('an indented list and a Markdown list pasted on a node become its branch with the same levels', async () => {
 await open(); await choose('C');
 paste('One\n\tOne A\n\t\tDeep\n\tOne B\nTwo'); await expect.poll(() => items().slice(-6)).toEqual(['·C', '··One', '···One A', '····Deep', '···One B', '··Two']);
 await choose('B1'); paste('- First\n  - [ ] Inner\n* Second'); await expect.poll(() => items().filter(one => /First|Inner|Second/.test(one))).toEqual(['···First', '····Inner', '···Second']);
 // An outline copied in a document, whose plain text has lost its levels (#5311); a sheet's cells stay a line for each row.
 await choose('B1'); paste('Email\nTeaser\nLines\nPost\tDay\nReel\tMonday', '<h2>Email</h2><ul><li>Teaser<ul><li>Lines</li></ul></li></ul><table><tr><td>Post</td><td>Day</td></tr><tr><td>Reel</td><td>Monday</td></tr></table>');
 await expect.poll(() => items().filter(one => /Email|Teaser|Lines|Post|Reel/.test(one))).toEqual(['···Email', '····Teaser', '·····Lines', '····Post Day', '····Reel Monday']);
});

test('the map grows right, left or both ways, and a board whose central topic is Arabic starts to the left', async () => {
 await open(); const across = (title: string) => nodeOf(title).getBoundingClientRect().left - nodeOf('Plan').getBoundingClientRect().left;
 expect([across('A'), across('C')].every(one => one > 0)).toBe(true);
 await button('Direction').click(); await button('Grow to the left').click(); await expect.poll(() => [across('A'), across('C')].every(one => one < 0)).toBe(true);
 await button('Direction').click(); await button('Grow both ways').click(); await expect.poll(() => across('A') > 0 && across('C') < 0).toBe(true);
});
test('an Arabic central topic starts the map to the left', async () => {
 await open(boardOf([{ ...thing(root, null, '', 0), data: {} }], { grows: null })); await userEvent.fill(field() as HTMLTextAreaElement, 'خطة'); await press('{Tab}');
 await expect.poll(field).not.toBeNull(); await userEvent.fill(field() as HTMLTextAreaElement, 'فكرة'); await press('{Enter}');
 await expect.poll(() => nodeOf('فكرة').getBoundingClientRect().right < nodeOf('خطة').getBoundingClientRect().left).toBe(true); expect(nodeOf('فكرة').querySelector('.wb-node__title')?.getAttribute('dir')).toBe('rtl');
});

test('the node being written in stays where it is on the screen while the others make room, moving and not jumping', async () => {
 await open(); await choose('B'); const before = nodeOf('B').getBoundingClientRect(); const c = nodeOf('C').getBoundingClientRect().top;
 const seen: number[] = []; let over = false; const watch = () => { seen.push(nodeOf('C').getBoundingClientRect().top); if (!over) requestAnimationFrame(watch); };
 paste('1\n2\n3\n4\n5\n6'); requestAnimationFrame(watch);
 await expect.poll(() => { const now = nodeOf('C').getBoundingClientRect().top; return now > c + 50 && seen.at(-1) === seen.at(-4); }).toBe(true); over = true;
 const after = nodeOf('B').getBoundingClientRect(); expect(Math.abs(after.top - before.top) + Math.abs(after.left - before.left)).toBeLessThan(1);
 const end = seen.at(-1) as number; expect(seen.filter(top => top > c + 1 && top < end - 1).length).toBeGreaterThan(2);
 // A line ends where its node is, all the way.
 const line = document.querySelector<SVGPathElement>(`path[data-line="${id(3)}"]`) as SVGPathElement; const tip = line.getPointAtLength(line.getTotalLength()).matrixTransform(line.getScreenCTM() as DOMMatrix); const box = nodeOf('C').getBoundingClientRect();
 expect(Math.abs(tip.x - box.left) + Math.abs(tip.y - (box.top + box.height / 2))).toBeLessThan(2);
});

test('with reduced motion nothing slides', async () => {
 const real = window.matchMedia.bind(window); vi.stubGlobal('matchMedia', (query: string) => /prefers-reduced-motion/.test(query) ? { ...real(query), matches: true, addEventListener() {}, removeEventListener() {} } : real(query));
 await open(); await choose('B'); const c = nodeOf('C').getBoundingClientRect().top; const seen: number[] = [];
 paste('1\n2\n3\n4\n5\n6'); await expect.poll(() => { seen.push(nodeOf('C').getBoundingClientRect().top); return seen.at(-1) as number > c + 50; }, { interval: 1 }).toBe(true);
 await new Promise<void>(next => requestAnimationFrame(() => requestAnimationFrame(() => next()))); const end = nodeOf('C').getBoundingClientRect().top; expect(seen.filter(top => top > c + 1 && top < end - 1)).toEqual([]);
});

test('a change made while offline is kept and said, and saved when the connection returns', async () => {
 await open(); await choose('C'); server.online(false);
 await press('Kept{Enter}'); await expect.poll(() => document.querySelector('.wb-state')?.textContent).toContain('Offline'); expect(server.titles()).not.toContain('Kept'); expect(items()).toContain('·Kept');
 await press('{Tab}Kept too{Enter}');
 server.online(true); window.dispatchEvent(new Event('online')); await saved(); expect(server.titles()).toEqual(expect.arrayContaining(['Kept', 'Kept too']));
});

test('another person\'s change arrives over the socket; a tab out of sight holds none and catches up from where it was', async () => {
 await open(); await expect.poll(() => sockets.filter(one => !one.closed)).toHaveLength(1);
 server.other([{ op: 'put', id: id(31), kind: 'topic', parent: id(3), rank: 1, x: null, y: null, data: { title: 'From them' } }]); await expect.poll(items).toContain('··From them');
 const seen = (state: string) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state }); document.dispatchEvent(new Event('visibilitychange')); };
 try {
  seen('hidden'); expect(sockets.filter(one => !one.closed)).toEqual([]);
  seen('visible'); await expect.poll(() => sockets.filter(one => !one.closed)).toHaveLength(1); expect(sockets.at(-1)?.url).toMatch(/since=2$/);
 } finally { Reflect.deleteProperty(document, 'visibilityState'); }
});

test('a board the person may no longer see is asked for again as a page, which is not found', async () => {
 await open(); sockets.at(-1)?.dispatchEvent(new CloseEvent('close', { code: 4404 })); await expect.poll(() => router.refresh.mock.calls.length).toBe(1);
});

test('a reader moves, folds for themselves and changes nothing', async () => {
 await open(boardOf(filled, { edits: false, mine: false })); await choose('A');
 for (const name of ['Add child', 'Add sibling', 'Edit text', 'Color', 'Move', 'Delete branch', 'Undo', 'Direction', 'Tidy up', 'Share']) expect(button(name).query(), name).toBeNull();
 await expect.element(page.getByText('Read only')).toBeVisible(); await expect.element(page.getByText('Shared by A person')).toBeVisible();
 await press('x{Tab}'); expect(field()).toBeNull(); await choose('A'); await press('{Enter}{Delete}{F2}'); expect(items()).toHaveLength(7);
 await press(' '); expect(chosen()).toBe('A. Folded, hides 2 nodes'); expect(server.sent).toEqual([]);
});

test('zoom, fit to screen and the overview map', async () => {
 await open(); const zoom = () => Number.parseInt(document.querySelector('.wb-zoom__n')?.textContent ?? '', 10); expect(zoom()).toBe(100);
 await button('Zoom in').click(); await expect.poll(zoom).toBeGreaterThan(110); await button('Zoom out').click(); await button('Zoom out').click(); await expect.poll(zoom).toBeLessThan(100); await button('Fit to screen').click(); await expect.poll(zoom).toBe(100);
 expect(document.querySelectorAll('.wb-overview .react-flow__minimap-node')).toHaveLength(7); await button('Overview map').click(); expect(document.querySelector('.wb-overview')).toBeNull();
 await expect.element(page.getByRole('link', { name: 'React Flow attribution' })).toBeVisible();
});

test('the last words saved stay: leaving a field, or Escape, writes nothing over what another person wrote since', async () => {
 await open(); for (const leave of [() => press('{Enter}'), () => press('{Escape}')]) {
  await choose('Plan'); await press('{ArrowRight}{F2}'); await userEvent.fill(field() as Element, 'mine'); await saved(); await expect.poll(() => server.thing('mine')).toBeTruthy();
  server.other([{ op: 'patch', id: id(1), set: { data: { title: 'theirs' } } }]); await leave();
  await expect.poll(() => items()[1]).toContain('theirs'); await saved(); expect(server.titles()).toContain('theirs'); expect(server.titles()).not.toContain('A');
  server.other([{ op: 'patch', id: id(1), set: { data: { title: 'A' } } }]);
 }
});

test('words still being typed are handed over when the page is left, by another page or by the browser', async () => {
 const screen = await open(); await choose('C'); await press('{F2}'); await userEvent.fill(field() as Element, 'typed'); window.dispatchEvent(new Event('pagehide'));
 expect(JSON.stringify(vi.mocked(fetch).mock.lastCall?.[1])).toContain('typed'); expect(vi.mocked(fetch).mock.lastCall?.[1]?.keepalive).toBe(true);
 await userEvent.fill(field() as Element, 'typed and gone'); await screen.unmount(); await expect.poll(() => server.titles()).toContain('typed and gone');
});

test('more than a closing page can hand over is asked about, and what fits is not', async () => {
 await open(); const leaves = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
 await choose('C'); expect(leaves()).toBe(false); paste('one more'); expect(leaves()).toBe(false);
 // Over the 60 000 bytes a page may send as it closes, in few nodes: each sign is three bytes.
 paste(Array.from({ length: 45 }, (_, index) => `${index} ${'€€€€ '.repeat(97)}`).join('\n')); expect(leaves()).toBe(true); await saved(); expect(leaves()).toBe(false);
});

test('undo takes back words the server keeps in another form than they were typed or pasted', async () => {
 await open(); await choose('C'); paste('two  spaces'); await saved(); await expect.poll(() => server.titles()).toContain('two spaces');
 await button('Undo').click(); await expect.poll(() => server.titles()).not.toContain('two spaces'); expect(items()).toHaveLength(filled.length);
});
