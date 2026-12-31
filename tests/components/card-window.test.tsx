import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/work/kanban' }));
afterEach(async () => { vi.unstubAllGlobals(); await page.viewport(1440, 900); });

// #1038: an Agent on Hermes writes its comments in Markdown, so a comment is drawn by the same reader as the Card's
// description: bold, code and lists read as such, a to-do line is a mark that is never ticked from a comment, and each
// block keeps its own direction. A short plain comment is still the one bubble it was.
const company = '10000000-0000-0000-0000-000000000001';
const ads = { id: 'a1', name: 'Ads' };
// The window keeps each Card's last read in memory, so each test opens a Card of its own.
let made = 0;
const cardOf = (id: string, comments: CompanyCard['comments'], activity: CompanyCard['activity'] = []): CompanyCard => ({
 id, title: 'Meta Ads', column: 'todo', archived: false, symbol: null, agent: ads, question: null, limit: null, line: null, madeBy: null,
 createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
 modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments, review: null, activity, runs: [], files: [],
});
const openCard = async (more: Partial<CompanyCard>) => {
 const id = `t_${String(++made).padStart(8, '0')}`;
 const card: CompanyCard = { ...cardOf(id, [], []), ...more };
 vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.startsWith('/api/board/card?') ? { card } : {}), { status: url.startsWith('/api/board/card?') ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
 const screen = await render(<><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={id} me="p1" seen={null} writer={true} cardHref={id => `/c/pq-learning/work/kanban/${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
 </div></LooksProvider></>);
 return { screen, id };
};
const open = async (comments: CompanyCard['comments'], activity: CompanyCard['activity'] = []) => {
 const { screen } = await openCard({ comments, activity });
 const panel = () => screen.getByRole('tabpanel').element();
 await expect.poll(() => panel().querySelector('.lg-note')).not.toBeNull();
 return { screen, panel, note: () => panel().querySelector('.lg-note') as HTMLElement };
};

// #1357: an archive and its restore are two lines of the Card's Activity.
test('an archive and its restore read as two lines', async () => {
 const words = ['Archived', 'Restored'] as const;
 const { screen, panel } = await open([{ id: 1, author: { person: 'Omar Hale' }, body: 'Hi.', at: null }],
  [{ id: 5, kind: 'archived', at: null, agent: null }, { id: 7, kind: 'restored', at: null, agent: null }]);
 const tab = screen.container.querySelectorAll<HTMLElement>('[role="tab"]')[1];
 tab.click();
 await expect.poll(() => tab.getAttribute('aria-selected')).toBe('true');
 const text = panel().textContent ?? '';
 for (const word of words) expect(text).toContain(word);
 expect(text.indexOf(words[0])).toBeLessThan(text.indexOf(words[1]));
});

test('an Agent\'s Markdown comment shows bold and code, with no stars or backticks left', async () => {
 const { note } = await open([{ id: 1, author: { agent: ads }, body: '**bold** and `code`', at: null }]);
 expect(note().querySelector('b, strong')?.textContent).toBe('bold');
 expect(note().querySelector('code')?.textContent).toBe('code');
 expect(note().textContent).toBe('bold and code');
});

test('a to-do line in a comment is drawn as a mark nobody can tick there', async () => {
 const { panel, note } = await open([{ id: 1, author: { agent: ads }, body: '**المطلوب من الأدمن**\n- [ ] x\n- [x] y', at: null }]);
 expect(note().querySelectorAll('.de-box')).toHaveLength(2);
 expect(note().querySelector('button'), 'no tick box and no fold on a short comment').toBeNull();
 for (const box of note().querySelectorAll('[role="checkbox"]')) expect(box.getAttribute('aria-disabled')).toBe('true');
 expect(panel().querySelector('button[role="checkbox"]')).toBeNull();
});

test('each block of a comment keeps its own direction: an Arabic line with English names reads right to left beside an English one', async () => {
 const { note } = await open([{ id: 1, author: { agent: ads }, body: '**المطلوب من الأدمن**: ربط `Meta Pixel`\n\nThe `Pixel` is fine.', at: null }]);
 const [arabic, english] = [...note().querySelectorAll('.de-b')] as HTMLElement[];
 expect(arabic.matches(':dir(rtl)')).toBe(true);
 expect(english.matches(':dir(ltr)')).toBe(true);
});

test('a short plain comment is still one bubble with its words', async () => {
 const { note } = await open([{ id: 1, author: { person: 'Omar Hale' }, body: 'The last one, 29 Oct to 4 Nov.', at: null }]);
 expect(note().textContent).toBe('The last one, 29 Oct to 4 Nov.');
 expect(note().closest('.lg-row--note')).not.toBeNull();
 expect(note().querySelectorAll('.de-b')).toHaveLength(1);
});

test('a comment draws no HTML and loads no picture', async () => {
 const { note } = await open([{ id: 1, author: { agent: ads }, body: '<img src="https://example.com/x.png"> <b>hi</b>\n\n![the chart](https://example.com/chart.png)', at: null }]);
 expect(note().querySelector('img')).toBeNull();
 expect(note().querySelector('b')).toBeNull();
 expect(note().textContent).toContain('<b>hi</b>');
 expect(note().textContent).toContain('the chart');
});

// #1779: everything an Agent writes on a Card is the same Markdown the comments are drawn by (#1038), each in its own
// direction: a review note, the reason a Card was sent back, a question, a Run's summary and the Card's summary.
test('a review note with a backticked file name shows inline code, with no backticks', async () => {
 await openCard({ column: 'waiting', symbol: { kind: 'review' },
  review: { state: 'requested', by: { agent: ads }, text: 'Read `facebook-post-pivot-jan2027-approved-pending.txt` before it goes out.', at: null } });
 await expect.poll(() => document.querySelector('.cw-call__q')).not.toBeNull();
 const note = document.querySelector('.cw-call__q')!;
 expect(note.querySelector('code')?.textContent).toBe('facebook-post-pivot-jan2027-approved-pending.txt');
 expect(note.textContent).not.toContain('`');
});

test('a question callout and a sent-back reason are drawn as Markdown too', async () => {
 const { screen } = await openCard({ column: 'waiting', symbol: { kind: 'question' }, question: 'Read `file.txt` and **decide**' });
 await expect.poll(() => document.querySelector('.cw-call__q code')).not.toBeNull();
 const asked = document.querySelector('.cw-call__q')!;
 expect(asked.querySelector('code')?.textContent).toBe('file.txt');
 expect(asked.querySelector('b')?.textContent).toBe('decide');
 expect(asked.textContent).not.toMatch(/[`*]/);
 await screen.unmount();
 await openCard({ column: 'planned', review: { state: 'sentBack', by: { person: 'Omar' }, text: 'Fix `file.txt` before **Friday**', at: null } });
 await expect.poll(() => document.querySelector('.cw-review__why code')).not.toBeNull();
 const reason = document.querySelector('.cw-review__why')!;
 expect(reason.querySelector('code')?.textContent).toBe('file.txt');
 expect(reason.querySelector('b')?.textContent).toBe('Friday');
 expect(reason.textContent).not.toMatch(/[`*]/);
});

test('a Card\'s summary and a Run\'s summary draw inline code, bold and a list, with no raw marks', async () => {
 const { screen } = await openCard({ column: 'done',
  summary: 'Shipped the **post** with `post.txt`\n\n- ready\n- approved',
  runs: [{ id: 1, n: 1, agent: ads, state: 'done', cause: null, summary: 'Wrote **draft** and named `draft.txt`\n\n- one\n- two', startedAt: null, endedAt: null }] });
 await expect.poll(() => document.querySelector('.cw-sum')).not.toBeNull();
 const summary = document.querySelector('.cw-sum')!;
 expect(summary.querySelector('b')?.textContent).toBe('post');
 expect(summary.querySelector('code')?.textContent).toBe('post.txt');
 expect(summary.querySelectorAll('.de-b[data-t="ul"]')).toHaveLength(2);
 expect(summary.textContent).not.toMatch(/[`*]/);
 (screen.container.querySelectorAll<HTMLElement>('[role="tab"]')[2]).click();
 await expect.poll(() => document.querySelector('.cw-run__n code')).not.toBeNull();
 const run = document.querySelector('.cw-run__n')!;
 expect(run.querySelector('b')?.textContent).toBe('draft');
 expect(run.querySelector('code')?.textContent).toBe('draft.txt');
 expect(run.querySelectorAll('.de-b[data-t="ul"]')).toHaveLength(2);
 expect(run.textContent).not.toMatch(/[`*]/);
});

test('an Arabic summary keeps its own right-to-left direction', async () => {
 await openCard({ column: 'done', summary: 'الملخص عربي وفيه **مهم** و`ملف.txt`' });
 await expect.poll(() => document.querySelector('.cw-sum .de-b')).not.toBeNull();
 const summary = document.querySelector<HTMLElement>('.cw-sum')!;
 expect(summary.getAttribute('dir')).toBe('rtl');
 expect(getComputedStyle(summary).direction).toBe('rtl');
 for (const line of summary.querySelectorAll<HTMLElement>('.de-b')) expect(line.getAttribute('dir')).toBe('rtl');
 expect(summary.querySelector('code')?.getAttribute('dir')).toBe('ltr');
});

test('at 390 wide a long inline-code file name wraps inside the window with no sideways scroll', async () => {
 const sheets = await Promise.all(['app/card-window.css', 'app/card-description.css', 'app/card-talk.css', 'app/card-review.css'].map(async file => (await import(/* @vite-ignore */ `/${file}?inline`)).default as string));
 const styles = sheets.map(css => Object.assign(document.createElement('style'), { textContent: css }));
 document.head.append(...styles);
 onTestFinished(() => styles.forEach(style => style.remove()));
 await page.viewport(390, 844);
 await openCard({ column: 'done', summary: 'See `facebook-post-pivot-jan2027-approved-pending.txt` before it goes out.' });
 await expect.poll(() => document.querySelector('.cw-sum code')).not.toBeNull();
 const win = document.querySelector<HTMLElement>('.cw')!; const body = document.querySelector<HTMLElement>('.cw-body')!;
 const code = document.querySelector('.cw-sum code')!;
 expect(code.getClientRects().length, 'the file name breaks over lines').toBeGreaterThan(1);
 expect(code.getBoundingClientRect().right).toBeLessThanOrEqual(win.getBoundingClientRect().right);
 expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
});

// #1883: a Card whose Agent asked the same again is handed by the Engine to a person (`block_loop_detected`, in triage):
// the board read names it a question in Waiting on you, and its window asks the latest blocked Run's question with the
// answer box, which sends an answer, and its Activity says in words that it was asked again and waits for a person.
test.each([['en', 'Stopped on the same question again: a person must answer']] as const)('in the %s interface a Card asked again shows its question, the answer box, and the hand-over in its Activity', async (language, line) => {
 const id = `t_${String(++made).padStart(8, '0')}`;
 const posted: unknown[] = [];
 const card: CompanyCard = { ...cardOf(id, [], [{ id: 3, kind: 'blocked', at: null, agent: ads }, { id: 9, kind: 'block_loop_detected', at: null, agent: ads }]),
  column: 'waiting', symbol: { kind: 'question' }, question: 'Here is the draft with your two hooks. OK?' };
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/board/card?')) return new Response(JSON.stringify({ card }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.startsWith('/api/board/card/comments')) { posted.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
  return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
 });
 const screen = await render(<><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={id} me="p1" seen={null} writer={true} cardHref={id => `/c/pq-learning/work/kanban/${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
 </div></LooksProvider></>);
 await expect.poll(() => screen.container.querySelector('.cw-call__q')?.textContent).toBe('Here is the draft with your two hooks. OK?');
 const box = screen.container.querySelector<HTMLTextAreaElement>('#cw-ans');
 expect(box).not.toBeNull();
 await screen.getByRole('textbox').first().fill('Approved.');
 expect(box?.value, 'the answer box is the one filled').toBe('Approved.');
 (screen.container.querySelector('.cw-call__acts button') as HTMLButtonElement).click();
 await expect.poll(() => posted).toEqual([{ company, card: id, body: 'Approved.', answer: true }]);
 const tab = screen.container.querySelectorAll<HTMLElement>('[role="tab"]')[1];
 tab.click();
 await expect.poll(() => screen.container.querySelector('[data-event="block_loop_detected"]')?.textContent ?? '').toContain(line);
});

// #2158: when the window's own Engine read fails, its fields are marked unread and no priority or model control offers a
// made-up default.
test('a Card whose window fields could not be read says so and offers no priority or model control', async () => {
 const { screen } = await openCard({ fieldsRead: false });
 await expect.poll(() => screen.container.querySelector('.cw-side')?.textContent ?? '').toContain('Priority, model and other details couldn’t be read from the Engine.');
 expect(screen.container.querySelector('[aria-label^="Priority"]')).toBeNull();
 expect(screen.container.querySelector('[aria-label^="Model"]')).toBeNull();
});

// #2158 review: an emptied priority field is not a priority. Enter says it must be a whole number and writes nothing,
// rather than saving 0 for the Number('') a blank field converts to.
test('clearing the priority field and pressing Enter says it must be a whole number and writes nothing', async () => {
 const { screen, id } = await openCard({ priority: 5 });
 const writes: string[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method && init.method !== 'GET') writes.push(url);
  return new Response(JSON.stringify(url.startsWith('/api/board/card?') ? { card: { ...cardOf(id, [], []), priority: 5 } } : {}), { status: 200, headers: { 'Content-Type': 'application/json' } });
 });
 await expect.poll(() => screen.container.querySelector('[aria-label="Priority: 5"]')).not.toBeNull();
 (screen.container.querySelector('[aria-label="Priority: 5"]') as HTMLButtonElement).click();
 await expect.poll(() => screen.container.querySelector('#cw-priority')).not.toBeNull();
 await screen.getByLabelText('Priority').fill('');
 screen.container.querySelector<HTMLInputElement>('#cw-priority')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
 await expect.poll(() => screen.container.querySelector('#cw-priority-err')?.textContent ?? '').toBe('Priority must be a whole number.');
 expect(writes).toEqual([]);
});

// #3338: a Card opened from a place that reads every board (Waiting on you, Numbers) is read and written on its own
// board, never the one this browser chose.
test('a Card opened on another board is read and commented on that board', async () => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', async (url: string) => {
  asked.push(url);
  return new Response(JSON.stringify(url.startsWith('/api/board/card?') ? { card: cardOf('t_3338aaaa', [], []) } : {}), { status: 200, headers: { 'Content-Type': 'application/json' } });
 });
 const screen = await render(<><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} cardBoard="nile" id="t_3338aaaa" me="p1" seen={null} writer cardHref={id => `/c/pq-learning/work/kanban?card=${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
 </div></LooksProvider></>);
 await expect.poll(() => asked.some(url => url.startsWith('/api/board/card?') && url.includes('board=nile'))).toBe(true);
 await screen.getByLabelText('Write a comment').fill('October, the whole month.');
 await screen.getByRole('button', { name: 'Post the comment' }).click();
 await expect.poll(() => asked.some(url => url.startsWith('/api/board/card/comments?') && url.includes('board=nile'))).toBe(true);
});

// #5407: the frame and the board give way to the window by what it says on them, never by a `:has()` that looks through them.
test('while it is open the window says so on the frame and, as a side peek, on the board, and takes it back as it goes', async () => {
 const id = `t_${String(++made).padStart(8, '0')}`;
 vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.startsWith('/api/board/card?') ? { card: cardOf(id, []) } : {}), { status: url.startsWith('/api/board/card?') ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
 const board = (open: boolean) => <LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw app-layout"><div className="board-view">{open &&
  <CardWindow company={company} id={id} me="p1" seen={null} writer={true} cardHref={id => `/c/pq-learning/work/kanban/${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>}</div></div></LooksProvider>;
 const screen = await render(board(true));
 const said = () => [document.querySelector('.app-layout')!.hasAttribute('data-covered'), document.querySelector('.board-view')!.hasAttribute('data-peek')];
 expect(said()).toEqual([true, true]);
 await screen.getByRole('button', { name: 'Open full' }).click();
 expect(said()).toEqual([true, false]);
 await screen.rerender(board(false));
 expect(said()).toEqual([false, false]);
});
