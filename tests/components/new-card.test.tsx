import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { cdp, page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type {} from '@vitest/browser-playwright';
import NewCard from '@/app/c/[slug]/[[...section]]/new-card';
import BoardViews from '@/app/c/[slug]/[[...section]]/board-views';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/kanban' }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));
afterEach(async () => { vi.unstubAllGlobals(); await cdp().send('Emulation.setEmulatedMedia', { features: [] }); });

// New Task (spec #2118, #2157; Hermes's create form): one form over the board with a title, an Agent or none, a priority,
// skills, a workspace and its path, a parent Task, goal mode with a turn limit and the Company's Business line. In Triage
// the Agent is the specifier. The form is made by one request, whatever is pressed twice.
const company = '10000000-0000-0000-0000-000000000001';
const me = '20000000-0000-0000-0000-000000000003';
const choices = { me, agents: [{ id: 'a1', name: 'Lead' }, { id: 'a2', name: 'Ads' }], people: [] };
const tasks = [{ id: 't_1a2b3c4d', title: 'The Ramadan plan' }];
const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function engine(made: (body: Record<string, unknown>) => Response = () => answer({ made: 't_0000abcd', cards: [], main: null }), team: object = choices) {
 const sent: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') { const body = JSON.parse(String(init.body)); sent.push(body); return made(body); }
  return answer(url.startsWith(`/api/board/cards?company=${company}`) ? team : {}, url.startsWith('/api/board/cards') ? 200 : 404);
 });
 return sent;
}
const open = (language: 'en' | 'ar' = 'en', handlers: Partial<ComponentProps<typeof NewCard>> = {}) => render(<LanguageProvider language={language}><LooksProvider looks={{ agents: {}, removed: {} }}>
 <NewCard company={company} tasks={tasks} onClose={() => {}} onMade={() => {}} {...handlers}/></LooksProvider></LanguageProvider>);

for (const language of ['en', 'ar'] as const) for (const width of [1440, 390]) test(`in ${language} at ${width}px New task fits the window, starts on its title, and Close closes it making nothing`, async () => {
 await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
 await page.viewport(width, 900);
 const sent = engine(); const onClose = vi.fn();
 const screen = await open(language, { onClose });
 const dialog = screen.getByRole('dialog');
 await expect.element(dialog).toBeInViewport({ ratio: 1 });
 expect(document.activeElement?.id).toBe('nc-t');
 await expect.poll(() => { const box = dialog.element().getBoundingClientRect(); return box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= 900; }).toBe(true);
 await dialog.getByRole('button', { name: language === 'en' ? 'Close' : 'إغلاق', exact: true }).click();
 await expect.poll(() => onClose.mock.calls.length).toBe(1);
 expect(sent).toEqual([]);
});

test('a Task needs a title: Add task without one says so and sends nothing; Escape closes it', async () => {
 const sent = engine(); const onClose = vi.fn();
 const screen = await open('en', { onClose });
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.element(screen.getByText('Write a title for the task, even two words.')).toBeVisible();
 await expect.element(screen.getByPlaceholder('New task title…')).toHaveAttribute('aria-invalid', 'true');
 expect(sent).toEqual([]);
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => onClose.mock.calls.length).toBe(1);
});

test('the Agent menu offers the Agents and No one yet only, and an Agent shows it starts at once', async () => {
 engine();
 const screen = await open();
 const pick = screen.getByRole('button', { name: 'Agent: No one yet' });
 await pick.click();
 const items = await screen.getByRole('menuitemradio').all();
 await expect.poll(async () => items.map(item => item.element().querySelector('.menu__t')?.textContent)).toEqual(['Lead', 'Ads', 'No one yet']);
 await screen.getByRole('menuitemradio', { name: 'Ads' }).click();
 await expect.element(screen.getByRole('button', { name: 'Agent: Ads' })).toBeVisible();
 await expect.element(screen.getByRole('img', { name: 'Ads starts on it at once' })).toBeVisible();
 // A chosen parent may still be open, and the Engine then makes the Task todo: no promise it starts.
 await screen.getByLabelText(/^Parent task/).selectOptions(tasks[0].id);
 await expect.element(screen.getByRole('img', { name: 'Ads starts on it at once' })).not.toBeInTheDocument();
 await screen.getByLabelText(/^Parent task/).selectOptions('');
 await expect.element(screen.getByRole('img', { name: 'Ads starts on it at once' })).toBeVisible();
});

test('in Triage the Agent field is the specifier, and the Task is sent as one', async () => {
 const sent = engine(); const onMade = vi.fn();
 const screen = await open('en', { column: 'triage', columnName: 'Triage', onMade });
 expect(screen.getByRole('dialog').element().getAttribute('aria-labelledby')).toBe('nc-title');
 await expect.element(screen.getByRole('heading', { name: 'New task — Triage' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Specifier: No one yet' })).toBeVisible();
 await expect.element(screen.getByRole('img')).not.toBeInTheDocument();
 await screen.getByRole('button', { name: 'Specifier: No one yet' }).click();
 await screen.getByRole('menuitemradio', { name: 'Lead' }).click();
 await userEvent.fill(screen.getByPlaceholder('Rough idea — the Agent will spec it…'), 'Reel for the open day');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.poll(() => onMade.mock.calls.length).toBe(1);
 expect(sent[0]).toMatchObject({ title: 'Reel for the open day', assignee: 'agent:a1', triage: true });
});

test('Add task sends every field Hermes asks once, with one key, and hands the board on', async () => {
 const sent = engine(); const onMade = vi.fn();
 const screen = await open('en', { onMade, column: 'ready', columnName: 'Ready' });
 await userEvent.fill(screen.getByLabelText('Title'), 'December ad copy');
 await screen.getByRole('button', { name: 'Agent: No one yet' }).click();
 await screen.getByRole('menuitemradio', { name: 'Ads' }).click();
 await userEvent.fill(screen.getByLabelText('Priority'), '3');
 await userEvent.fill(screen.getByLabelText(/^Skills/), 'translation, github-code-review');
 await screen.getByLabelText('Workspace').selectOptions('worktree');
 await userEvent.fill(screen.getByLabelText('Path'), '/srv/repo');
 await screen.getByLabelText(/^Parent task/).selectOptions(tasks[0].id);
 await screen.getByRole('checkbox', { name: 'Goal mode' }).click();
 await userEvent.fill(screen.getByLabelText('max turns (default 20)'), '12');
 await screen.getByRole('button', { name: 'Add task' }).dblClick();
 await expect.poll(() => onMade.mock.calls.length).toBe(1);
 expect(sent).toHaveLength(1);
 expect(sent[0]).toEqual({ company, key: expect.stringMatching(/^[0-9a-f-]{36}$/), title: 'December ad copy', assignee: 'agent:a2', priority: 3,
  skills: ['translation', 'github-code-review'], workspace_kind: 'worktree', workspace_path: '/srv/repo', parents: ['t_1a2b3c4d'], triage: false, goal_mode: true, goal_max_turns: 12 });
 expect(onMade.mock.calls[0][0]).toMatchObject({ made: 't_0000abcd' });
});

test('a workspace with no path is refused before anything is sent, and a folder needs one', async () => {
 const sent = engine();
 const screen = await open();
 await screen.getByLabelText('Title').fill('Platform reel');
 expect(screen.container.querySelector('.nc-warn')?.textContent).toContain('deleted when the task completes');
 await screen.getByLabelText('Workspace').selectOptions('dir');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Write the folder’s path.');
 expect(sent).toEqual([]);
 await screen.getByLabelText('Path').fill('/srv/course');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0]).toMatchObject({ workspace_kind: 'dir', workspace_path: '/srv/course' });
});

test('goal mode alone sends no turn limit', async () => {
 const sent = engine();
 const screen = await open();
 await screen.getByLabelText('Title').fill('Write the launch plan');
 await screen.getByRole('checkbox', { name: 'Goal mode' }).click();
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0]).toMatchObject({ goal_mode: true });
 expect('goal_max_turns' in sent[0]).toBe(false);
});

test('a priority or a turn limit out of range is refused before anything is sent', async () => {
 const sent = engine();
 const screen = await open();
 await screen.getByLabelText('Title').fill('Another task');
 await screen.getByLabelText('Priority').fill('1.5');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Use a whole number here.');
 expect(sent).toEqual([]);
 await screen.getByLabelText('Priority').fill('0');
 await screen.getByRole('checkbox', { name: 'Goal mode' }).click();
 await screen.getByLabelText('max turns (default 20)').fill('0');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Use a whole number of turns from 1 to 1000.');
 expect(sent).toEqual([]);
 await screen.getByLabelText('max turns (default 20)').fill('1001');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Use a whole number of turns from 1 to 1000.');
 expect(sent).toEqual([]);
});

test('a refused Task says so and keeps the form, and a retry sends the same key', async () => {
 let tries = 0;
 const sent = engine(() => ++tries === 1 ? answer({ error: 'boardUnreachable' }, 503) : answer({ made: 't_0000abcd' }));
 const onMade = vi.fn();
 const screen = await open('en', { onMade });
 await userEvent.fill(screen.getByLabelText('Title'), 'Weekly report');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('The task wasn’t added. Try again.');
 await expect.element(screen.getByLabelText('Title')).toHaveValue('Weekly report');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.poll(() => onMade.mock.calls.length).toBe(1);
 expect(sent.map(body => body.key)).toEqual([sent[0].key, sent[0].key]);
});

// #1777: on a phone a long Agent or Business line menu lies wholly inside the screen (under its button when it fits, else
// above it, else no taller than the room left), so its last choice can be pressed; at 1440 it opens under its button.
const bigTeam = { me, agents: Array.from({ length: 15 }, (_, n) => ({ id: `a${n}`, name: `Agent ${n + 1}` })), people: [] };
const inside = (element: Element) => { const box = element.getBoundingClientRect(); return box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth; };
for (const [width, height] of [[390, 844], [390, 700]]) for (const language of ['en', 'ar'] as const) test(`in ${language} at ${width}×${height} the Agent menu of 15 Agents lies inside the screen and its last choice can be pressed`, async () => {
 await page.viewport(width, height);
 engine(undefined, bigTeam);
 const screen = await open(language);
 const pick = screen.getByRole('button', { name: /^(Agent|الوكيل):/ });
 await pick.click();
 const menu = screen.getByRole('menu');
 await expect.poll(async () => (await menu.getByRole('menuitemradio').all()).length).toBe(16);
 await expect.poll(() => inside(menu.element())).toBe(true);
 const last = menu.getByRole('menuitemradio').last();
 await expect.element(last).toHaveFocus();
 await expect.element(last).toBeInViewport({ ratio: 1 });
 await menu.getByRole('menuitemradio').nth(1).click();
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await pick.click();
 await last.click();
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(pick).toHaveFocus();
});

test('at 1440 the Agent menu still opens under its button; the keyboard moves through it and Escape gives focus back', async () => {
 await page.viewport(1440, 900);
 engine(undefined, bigTeam);
 const screen = await open();
 const pick = screen.getByRole('button', { name: 'Agent: No one yet' });
 await pick.click();
 const menu = screen.getByRole('menu');
 await expect.poll(async () => (await menu.getByRole('menuitemradio').all()).length).toBe(16);
 await expect.poll(() => menu.element().getBoundingClientRect().top >= pick.element().getBoundingClientRect().bottom).toBe(true);
 expect(inside(menu.element())).toBe(true);
 await userEvent.keyboard('{Home}');
 await expect.element(screen.getByRole('menuitemradio', { name: 'Agent 1' })).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}');
 await expect.element(screen.getByRole('menuitemradio', { name: 'Agent 2' })).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('menu')).not.toBeInTheDocument();
 await expect.element(pick).toHaveFocus();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
});

for (const width of [390, 1440]) test(`at ${width} a Business line menu of many lines lies inside the screen and its last choice can be pressed`, async () => {
 await page.viewport(width, 700);
 engine();
 const many = Array.from({ length: 30 }, (_, n) => ({ slug: `line-${n}`, name: `Line ${n + 1}` }));
 const screen = await open('en', { lines: many });
 const pick = screen.getByRole('button', { name: 'Business line: Whole company' });
 await pick.click();
 const menu = screen.getByRole('menu', { name: 'Business line' });
 await expect.poll(() => inside(menu.element())).toBe(true);
 // At its button's end on a wide screen, at its start on a phone (app/new-card.css).
 const side = () => { const at = menu.element().getBoundingClientRect(), button = pick.element().getBoundingClientRect(); return width > 599 ? Math.round(at.right - button.right) : Math.round(at.left - button.left); };
 await expect.poll(side).toBe(0);
 const last = screen.getByRole('menuitemradio', { name: 'Whole company' });
 await expect.element(last).toHaveFocus();
 await expect.element(last).toBeInViewport({ ratio: 1 });
 await userEvent.keyboard('{Home}');
 await expect.element(screen.getByRole('menuitemradio', { name: 'Line 1' })).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(menu).not.toBeInTheDocument();
 await expect.element(pick).toHaveFocus();
 await pick.click();
 await screen.getByRole('menuitemradio', { name: 'Line 1' }).click();
 await expect.element(screen.getByRole('button', { name: 'Business line: Line 1' })).toHaveFocus();
});

test('at 390×700 a team that arrives after the Agent menu opened is placed inside the screen, the chosen one still in sight', async () => {
 await page.viewport(390, 700);
 let arrive = () => {};
 const arrived = new Promise<void>(resolve => { arrive = resolve; });
 vi.stubGlobal('fetch', async () => { await arrived; return answer(bigTeam); });
 const screen = await open();
 const pick = screen.getByRole('button', { name: 'Agent: No one yet' });
 await pick.click();
 const menu = screen.getByRole('menu');
 await expect.element(screen.getByRole('menuitemradio', { name: 'No one yet' })).toHaveFocus();
 arrive();
 await expect.poll(async () => (await menu.getByRole('menuitemradio').all()).length).toBe(16);
 await expect.poll(() => inside(menu.element())).toBe(true);
 await expect.element(screen.getByRole('menuitemradio', { name: 'No one yet' })).toBeInViewport({ ratio: 1 });
 await expect.element(screen.getByRole('menuitemradio', { name: 'No one yet' })).toHaveFocus();
});

// #1744: an answer lost on the way back (the request threw, or no JSON came) is not "The task wasn’t added": the Task may
// be on the board already, and the next press sends the same key, so it is not made twice. A retry the server finds
// changed after the Task was made (cardAlreadyMade) keeps the dialog, says the Task was added with what was sent first,
// and opens that Task in the Task window, where the person changes it.
test('a lost answer says so, not that the Task wasn’t added, keeps the form, and the next press sends the same key', async () => {
 let tries = 0;
 const sent = engine(() => { if (++tries === 1) throw new TypeError('Failed to fetch'); return answer({ made: 't_0000abcd' }); });
 const onMade = vi.fn();
 const screen = await open('en', { onMade });
 await userEvent.fill(screen.getByLabelText('Title'), 'S3 run2 — typo titel');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('The answer didn’t reach you. The task may already be on the board; pressing Add task again won’t add it twice.');
 await expect.element(screen.getByRole('alert')).not.toHaveTextContent('wasn’t added');
 await expect.element(screen.getByLabelText('Title')).toHaveValue('S3 run2 — typo titel');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.poll(() => onMade.mock.calls.length).toBe(1);
 expect(sent.map(body => body.key)).toEqual([sent[0].key, sent[0].key]);
});

test('an answer with no JSON is a lost answer too', async () => {
 engine(() => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }));
 const screen = await open('ar');
 await userEvent.fill(screen.getByLabelText('العنوان'), 'ريل');
 await screen.getByRole('button', { name: 'ضيف المهمة' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('الرد موصلكش. ممكن المهمة تكون اتضافت على اللوحة خلاص؛ لو دوست «ضيف المهمة» تاني مش هتتضاف مرتين.');
});

for (const language of ['en', 'ar'] as const) test(`in ${language} a changed retry of a Task already made says so, keeps the dialog, and opens that Task`, async () => {
 let tries = 0;
 engine(() => ++tries === 1 ? (() => { throw new TypeError('Failed to fetch'); })() : answer({ error: 'cardAlreadyMade', made: 't_e22658c0' }, 409));
 const onMade = vi.fn(); const onClose = vi.fn(); const onOpen = vi.fn();
 const screen = await open(language, { onMade, onClose, onOpen });
 const title = screen.getByLabelText(language === 'en' ? 'Title' : 'العنوان');
 const add = screen.getByRole('button', { name: language === 'en' ? 'Add task' : 'ضيف المهمة' });
 await userEvent.fill(title, 'S3 run2 — typo titel');
 await add.click();
 await expect.element(screen.getByRole('alert')).toBeVisible();
 await userEvent.fill(title, 'S3 run2 — corrected title');
 await add.click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(language === 'en'
  ? 'This task was already added, with what you sent first. Open it to change it.'
  : 'المهمة دي اتضافت خلاص باللي بعته أول مرة. افتحها عشان تعدّلها.');
 expect(onMade).not.toHaveBeenCalled();
 expect(onClose).not.toHaveBeenCalled();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
 await screen.getByRole('button', { name: language === 'en' ? 'Open the task' : 'افتح المهمة' }).click();
 await expect.poll(() => onClose.mock.calls.length).toBe(1);
 expect(onOpen).toHaveBeenCalledWith('t_e22658c0');
 expect(onOpen.mock.invocationCallOrder[0]).toBeGreaterThan(onClose.mock.invocationCallOrder[0]);
});

// #1161 (spec #1050): a Task's Business line is a choice, the Company's lines then Whole company, never a typed name. It
// starts on the line the board is filtered by and sends that line's slug; Whole company sends none. A Company with no
// lines sees no choice.
const lines = [{ slug: 'rs-learning', name: 'RS Learning' }, { slug: 'courses', name: 'Offline courses' }];
test('the Business line menu offers the lines and Whole company, starts on the filtered line, and sends its slug', async () => {
 const sent = engine(); const onMade = vi.fn();
 const screen = await open('en', { onMade, lines, line: 'courses' });
 expect(document.querySelector('#nc-proj, input[list]')).toBeNull();
 await screen.getByRole('button', { name: 'Business line: Offline courses' }).click();
 const items = screen.getByRole('menu', { name: 'Business line' }).getByRole('menuitemradio');
 await expect.poll(async () => (await items.all()).map(item => item.element().textContent)).toEqual(['RS Learning', 'Offline courses', 'Whole company']);
 await expect.element(screen.getByRole('menuitemradio', { name: 'Offline courses' })).toHaveAttribute('aria-checked', 'true');
 await expect.element(screen.getByRole('menuitemradio', { name: 'Offline courses' })).toHaveFocus();
 await userEvent.keyboard('{ArrowDown}');
 await expect.element(screen.getByRole('menuitemradio', { name: 'Whole company' })).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('menu', { name: 'Business line' })).not.toBeInTheDocument();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
 await userEvent.fill(screen.getByLabelText('Title'), 'Workshop poster');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.poll(() => onMade.mock.calls.length).toBe(1);
 expect(sent[0]).toMatchObject({ title: 'Workshop poster', line: 'courses' });
});

test('Whole company sends no line, and a line gone meanwhile is said and kept for another choice', async () => {
 let tries = 0;
 const sent = engine(() => ++tries === 1 ? answer({ error: 'cardLineInvalid' }, 400) : answer({ made: 't_0000abcd' }));
 const onMade = vi.fn();
 const screen = await open('en', { onMade, lines });
 await expect.element(screen.getByRole('button', { name: 'Business line: Whole company' })).toBeVisible();
 await screen.getByRole('button', { name: 'Business line: Whole company' }).click();
 await screen.getByRole('menuitemradio', { name: 'RS Learning' }).click();
 await userEvent.fill(screen.getByLabelText('Title'), 'Platform reel');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('That business line isn’t there any more. Choose another.');
 await screen.getByRole('button', { name: 'Business line: RS Learning' }).click();
 await screen.getByRole('menuitemradio', { name: 'Whole company' }).click();
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.poll(() => onMade.mock.calls.length).toBe(1);
 expect(sent[0].line).toBe('rs-learning');
 expect('line' in sent[1]).toBe(false);
});

test('a line the board no longer reads while the dialog is open is Whole company, shown and sent', async () => {
 const sent = engine(); const onMade = vi.fn();
 const screen = await open('en', { onMade, lines, line: 'courses' });
 await expect.element(screen.getByRole('button', { name: 'Business line: Offline courses' })).toBeVisible();
 await screen.rerender(<LanguageProvider language="en"><LooksProvider looks={{ agents: {}, removed: {} }}><NewCard company={company} tasks={tasks} onClose={() => {}} onMade={onMade} lines={lines.slice(0, 1)} line="courses"/></LooksProvider></LanguageProvider>);
 await screen.getByRole('button', { name: 'Business line: Whole company' }).click();
 await expect.element(screen.getByRole('menuitemradio', { name: 'Whole company' })).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await userEvent.fill(screen.getByLabelText('Title'), 'Poster');
 await screen.getByRole('button', { name: 'Add task' }).click();
 await expect.poll(() => onMade.mock.calls.length).toBe(1);
 expect('line' in sent[0]).toBe(false);
});

test('the last line gone while the line menu is open closes it and leaves no choice', async () => {
 engine();
 const screen = await open('en', { lines });
 await screen.getByRole('button', { name: 'Business line: Whole company' }).click();
 await expect.element(screen.getByRole('menu', { name: 'Business line' })).toBeVisible();
 await screen.rerender(<LanguageProvider language="en"><LooksProvider looks={{ agents: {}, removed: {} }}><NewCard company={company} tasks={tasks} onClose={() => {}} onMade={() => {}} lines={[]}/></LooksProvider></LanguageProvider>);
 await expect.element(screen.getByRole('menu', { name: 'Business line' })).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: /^Business line/ })).not.toBeInTheDocument();
 expect(document.activeElement?.id).toBe('nc-t');
});

test('a Company with no lines sees no line choice', async () => {
 engine();
 const screen = await open('en', { lines: [] });
 await expect.element(screen.getByRole('button', { name: 'Agent: No one yet' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: /^Business line/ })).not.toBeInTheDocument();
 expect(screen.container.ownerDocument.querySelector('.nc-dlg')?.textContent).not.toMatch(/project|line/i);
});

test('in Arabic the line choice reads «خط العمل» and «الشركة كلها»', async () => {
 engine();
 const screen = await open('ar', { lines, line: 'rs-learning' });
 await screen.getByRole('button', { name: 'خط العمل: RS Learning' }).click();
 const items = screen.getByRole('menu', { name: 'خط العمل' }).getByRole('menuitemradio');
 await expect.poll(async () => (await items.all()).map(item => item.element().textContent)).toEqual(['RS Learning', 'Offline courses', 'الشركة كلها']);
 await screen.getByRole('menuitemradio', { name: 'الشركة كلها' }).click();
 await expect.element(screen.getByRole('button', { name: 'خط العمل: الشركة كلها' })).toBeVisible();
 expect(document.querySelector('.nc-dlg')?.textContent).not.toContain('مشروع');
});

// The List and the calendar read the board (#845); their socket to the board's live stream never opens here.
for (const view of ['list', 'calendar'] as const) test(`on the ${view}, New task leads to New task on the board`, async () => {
 engine(); vi.stubGlobal('WebSocket', class extends EventTarget { close() {} });
 const screen = await render(<LanguageProvider language="en"><LooksProvider looks={{ agents: {}, removed: {} }}><BoardViews company={company} slug="rs-learning" view={view} writer/></LooksProvider></LanguageProvider>);
 await expect.element(screen.getByRole('link', { name: 'New task' })).toHaveAttribute('href', '/c/rs-learning/work/new');
});
