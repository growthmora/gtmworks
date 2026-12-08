import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { cdp, page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type {} from '@vitest/browser-playwright';
import BoardViews from '@/app/c/[slug]/[[...section]]/board-views';
import type { BoardCard } from '@/app/c/[slug]/[[...section]]/board';
import { LanguageProvider } from '@/lib/i18n-client';
import { LooksProvider } from '@/lib/agent-looks-client';
import { Frame, PageFrame } from '@/app/frame';
import type { Language } from '@/lib/i18n.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/list' }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// The list and the calendar (spec #831, #845) read the same board answer the board reads (/api/board): the list sorts
// and filters it by Assignee, status and Business line (#1158: every line, Whole Company and a name that is not a line a
// Card carries), the calendar filters it by line too and places a Card on its publishing date, listing the undated ones
// beside it (#1034). A Company with no line has no line filter and no line column. A Card's date is set through the
// board's own route, and the views draw the answer it gives.
// The board's live socket is stood in for by one that never opens: the views read on their own.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
// Each test is its own Company's page: the browser keeps the last good read per Company, as the board keeps it.
let company = '';
let companies = 0;
const card = (more: Partial<BoardCard> & { id: string, title: string }): BoardCard =>
 ({ column: 'planned', symbol: null, agent: null, person: null, comments: 0, line: null, publishOn: null, ...more });
const ads = { id: '3b000000-0000-0000-0000-000000000011', name: 'Ads' };
const mona = { id: '20000000-0000-0000-0000-000000000002', name: 'Mona' };
// RS Learning and Offline courses are the Company's lines; no Card is under Offline courses yet, and one carries an old
// name that is not a line.
const lines = [{ slug: 'rs-learning', name: 'RS Learning' }, { slug: 'courses', name: 'Offline courses' }];
const platform = { kind: 'line', slug: 'rs-learning', name: 'RS Learning' } as const;
const whole = { kind: 'whole' } as const;
const cards = [
 card({ id: 't_reel', title: 'Launch reel', column: 'progress', agent: ads, line: platform, publishOn: '2026-12-03' }),
 card({ id: 't_copy', title: 'December ad copy', agent: ads, line: whole, publishOn: '2026-12-24' }),
 card({ id: 't_shoot', title: 'Shoot at the office', person: mona, line: platform }),
 card({ id: 't_idea', title: 'Ideas for Ramadan', column: 'ideas', line: { kind: 'other', name: 'Spring course' }, publishOn: '2026-11-30' }),
];
const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Engine = { reads: number, sent: Record<string, unknown>[], down: boolean, hold?: Promise<void> };
function engine(start: BoardCard[] = cards, named = lines): Engine {
 let board = start.map(found => ({ ...found }));
 const state: Engine = { reads: 0, sent: [], down: false };
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/board/cards') && init?.method === 'PATCH') {
   const body = JSON.parse(String(init.body)); state.sent.push(body);
   board = board.map(found => found.id === body.card ? { ...found, publishOn: body.publishOn || null } : found);
   return answer({ dated: body.card, cards: board, main: null });
  }
  if (url === `/api/board?company=${company}`) {
   state.reads++; await state.hold;
   return state.down ? answer({ error: 'boardUnreachable' }, 503) : answer({ cards: board, main: null, lines: named });
  }
  return answer({}, 404);
 });
 return state;
}
beforeEach(() => { company = `10000000-0000-0000-0000-${String(++companies).padStart(12, '0')}`; vi.stubGlobal('WebSocket', Socket); vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T10:00:00Z') }); });
afterEach(async () => { vi.unstubAllGlobals(); vi.useRealTimers(); Object.assign(document.documentElement, { lang: 'en', dir: 'ltr' }); await page.viewport(1440, 900); });
// As the app draws them: inside the shell's frame, with the page's language and direction (app/layout.tsx).
const show = (view: 'list' | 'calendar', { writer = true, language = 'en' as Language } = {}) => {
 Object.assign(document.documentElement, { lang: language, dir: language === 'ar' ? 'rtl' : 'ltr' });
 return render(<LanguageProvider language={language}><LooksProvider looks={{ agents: {}, removed: {} }}><Frame sidebar={null}><PageFrame title="Marketing board"><main className="content">
  <BoardViews company={company} slug="rs-learning" view={view} writer={writer}/></main></PageFrame></Frame></LooksProvider></LanguageProvider>);
};
const rows = () => [...document.querySelectorAll('.table tbody tr')].map(row => row.querySelector('td')!.textContent!.trim());

test('the list shows every Card the board read returned, with its status, Assignee, line and publishing date, each opening its Card', async () => {
 engine();
 const screen = await show('list');
 await expect.poll(rows).toEqual(['Launch reel', 'December ad copy', 'Shoot at the office', 'Ideas for Ramadan']);
 const reel = screen.getByRole('row', { name: /Launch reel/ });
 await expect.poll(() => reel.element().textContent).toContain('In progress');
 await expect.poll(() => reel.element().textContent).toContain('Ads');
 await expect.poll(() => reel.element().textContent).toContain('RS Learning');
 await expect.poll(() => screen.getByRole('row', { name: /December ad copy/ }).element().textContent).toContain('Whole company');
 await expect.poll(() => screen.getByRole('row', { name: /Ideas for Ramadan/ }).element().textContent).toContain('Spring coursenot a line');
 await expect.element(screen.getByRole('button', { name: /Business line/ })).toBeVisible();
 expect(document.querySelector('.content')!.textContent).not.toMatch(/project/i);
 await expect.element(screen.getByLabelText('Publishing date of Launch reel')).toHaveValue('2026-12-03');
 await expect.element(screen.getByLabelText('Publishing date of Shoot at the office')).toHaveValue('');
 await expect.poll(() => screen.getByRole('row', { name: /Shoot at the office/ }).element().textContent).toContain('Mona');
 await expect.poll(() => screen.getByRole('row', { name: /Ideas for Ramadan/ }).element().textContent).toContain('No one');
 await expect.element(screen.getByRole('link', { name: 'Launch reel' })).toHaveAttribute('href', '/c/rs-learning/work/board?card=t_reel');
});

test('the list filters by Assignee, status and line, together, and All brings every Card back', async () => {
 engine();
 const screen = await show('list');
 await expect.poll(rows).toHaveLength(4);
 // Every line, Whole Company, then the name that is not a line a Card carries.
 const line = screen.getByRole('combobox', { name: 'Business line' });
 await expect.poll(() => [...line.element().querySelectorAll('option')].map(option => option.textContent))
  .toEqual(['All lines', 'RS Learning', 'Offline courses', 'Whole company', 'Spring course (not a line)']);
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'Ads');
 await expect.poll(rows).toEqual(['Launch reel', 'December ad copy']);
 await userEvent.selectOptions(line, 'RS Learning');
 await expect.poll(rows).toEqual(['Launch reel']);
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'All');
 await expect.poll(rows).toEqual(['Launch reel', 'Shoot at the office']);
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Planned');
 await expect.poll(rows).toEqual(['Shoot at the office']);
 await userEvent.selectOptions(line, 'Offline courses');
 await expect.poll(rows).toEqual([]);
 await expect.element(screen.getByText('No cards to display.')).toBeVisible();
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'All');
 await userEvent.selectOptions(line, 'Whole company');
 await expect.poll(rows).toEqual(['December ad copy']);
 await userEvent.selectOptions(line, 'Spring course (not a line)');
 await expect.poll(rows).toEqual(['Ideas for Ramadan']);
 await userEvent.selectOptions(line, 'All lines');
 await expect.poll(rows).toHaveLength(4);
 // No one keeps the Cards given to no one, with the status filter too.
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Planned');
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'No one');
 await expect.poll(rows).toEqual([]);
 await expect.element(screen.getByText('No cards to display.')).toBeVisible();
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'All');
 await expect.poll(rows).toEqual(['Ideas for Ramadan']);
});

test('a Company with no lines has no line filter and no line column', async () => {
 engine(cards.map(found => ({ ...found, line: null })), []);
 const screen = await show('list');
 await expect.poll(rows).toHaveLength(4);
 expect(screen.getByRole('combobox', { name: 'Business line' }).elements()).toHaveLength(0);
 expect(screen.getByRole('button', { name: /Business line/ }).elements()).toHaveLength(0);
 await screen.unmount();
 await show('calendar');
 await expect.poll(() => document.querySelectorAll('.calendar .authored-title').length).toBe(2);
 expect(document.querySelectorAll('select[aria-label="Business line"]')).toHaveLength(0);
});

test('the list sorts by a column, and a second press turns it round; an undated Card sorts after every dated one', async () => {
 engine();
 const screen = await show('list');
 await expect.poll(rows).toHaveLength(4);
 await screen.getByRole('button', { name: /Publishing date/ }).click();
 await expect.poll(rows).toEqual(['Ideas for Ramadan', 'Launch reel', 'December ad copy', 'Shoot at the office']);
 expect(screen.getByRole('button', { name: /Publishing date/ }).element().closest('th')!.getAttribute('aria-sort')).toBe('ascending');
 await screen.getByRole('button', { name: /Publishing date/ }).click();
 await expect.poll(rows).toEqual(['December ad copy', 'Launch reel', 'Ideas for Ramadan', 'Shoot at the office']);
 await screen.getByRole('button', { name: /Title/ }).click();
 await expect.poll(rows).toEqual(['December ad copy', 'Ideas for Ramadan', 'Launch reel', 'Shoot at the office']);
});

test('the calendar places each Card on its publishing day in the month shown, and lists the undated Cards beside it', async () => {
 engine();
 const screen = await show('calendar');
 await expect.element(screen.getByRole('heading', { name: 'December 2026' })).toBeVisible();
 const day = (title: string) => screen.getByRole('link', { name: title }).element().closest('.day')?.querySelector('.day__n')?.textContent;
 await expect.poll(() => day('Launch reel')).toBe('3');
 expect(day('December ad copy')).toBe('24');
 // November's Card is not in December's grid; the undated one is beside it.
 expect(document.querySelector('.calendar')!.textContent).not.toContain('Ideas for Ramadan');
 const undated = screen.getByRole('region', { name: 'No publishing date' });
 await expect.element(undated.getByRole('link', { name: 'Shoot at the office' })).toBeVisible();
 expect(document.querySelector('.calendar')!.textContent).not.toContain('Shoot at the office');
 // The calendar's line filter keeps its dated Cards in the grid and its undated ones beside it (#1034, #1158).
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Business line' }), 'RS Learning');
 await expect.element(screen.getByRole('link', { name: 'Launch reel' })).toBeVisible();
 expect(document.querySelector('.calendar')!.textContent).not.toContain('December ad copy');
 expect(undated.element().textContent).toContain('Shoot at the office');
 expect(undated.element().textContent).not.toContain('Ideas for Ramadan');
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Business line' }), 'Whole company');
 await expect.element(screen.getByRole('link', { name: 'December ad copy' })).toBeVisible();
 expect(document.querySelector('.calendar')!.textContent).not.toContain('Launch reel');
 await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Business line' }), 'All lines');
 await userEvent.fill(screen.getByLabelText('Month'), '2026-11');
 await expect.poll(() => day('Ideas for Ramadan')).toBe('30');
 await expect.element(screen.getByRole('heading', { name: 'November 2026' })).toBeVisible();
});

test('changing a Card\'s publishing date sends it on the board\'s route and moves the Card on the calendar, the frame staying as it was', async () => {
 const state = engine();
 const screen = await show('calendar');
 const frame = document.querySelector('.board-view');
 await expect.element(screen.getByRole('link', { name: 'Launch reel' })).toBeVisible();
 const field = screen.getByLabelText('Publishing date of Launch reel');
 await userEvent.fill(field, '2026-12-17');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => state.sent).toEqual([{ company, card: 't_reel', publishOn: '2026-12-17' }]);
 await expect.poll(() => screen.getByRole('link', { name: 'Launch reel' }).element().closest('.day')?.querySelector('.day__n')?.textContent).toBe('17');
 // An undated Card given a date leaves the list beside the calendar for its day.
 await userEvent.fill(screen.getByLabelText('Publishing date of Shoot at the office'), '2026-12-05');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => screen.getByRole('link', { name: 'Shoot at the office' }).element().closest('.day')?.querySelector('.day__n')?.textContent).toBe('5');
 await expect.element(screen.getByRole('region', { name: 'No publishing date' }).getByRole('link')).not.toBeInTheDocument();
 // Clearing it puts the Card back beside the calendar.
 await userEvent.clear(screen.getByLabelText('Publishing date of Shoot at the office'));
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('region', { name: 'No publishing date' }).getByRole('link', { name: 'Shoot at the office' })).toBeVisible();
 expect(state.sent.at(-1)).toEqual({ company, card: 't_shoot', publishOn: '' });
 expect(document.querySelector('.board-view')).toBe(frame);
});

test('a Viewer reads both views and is offered no date to change', async () => {
 engine();
 const screen = await show('calendar', { writer: false });
 await expect.element(screen.getByRole('link', { name: 'Launch reel' })).toBeVisible();
 expect(screen.getByLabelText(/^Publishing date of/).elements()).toHaveLength(0);
 await screen.unmount();
 const list = await show('list', { writer: false });
 await expect.poll(rows).toHaveLength(4);
 expect(list.getByLabelText(/^Publishing date of/).elements()).toHaveLength(0);
 await expect.poll(() => list.getByRole('row', { name: /Launch reel/ }).element().textContent).toContain('Dec 3, 2026');
});

test('both views draw their frame before the board answers, and keep the last good read when it stops answering', async () => {
 const state = engine();
 let answerNow = () => {};
 state.hold = new Promise(done => { answerNow = done; });
 const screen = await show('calendar');
 await expect.element(screen.getByRole('heading', { name: 'Marketing board', level: 1 })).toBeVisible();
 await expect.element(screen.getByRole('status')).toHaveTextContent('Reading the board…');
 expect(document.querySelectorAll('.calendar .day__n')).toHaveLength(31);
 answerNow();
 await expect.element(screen.getByRole('link', { name: 'Launch reel' })).toBeVisible();
 state.down = true; state.hold = undefined;
 window.dispatchEvent(new Event('focus'));
 await expect.element(screen.getByRole('status')).toHaveTextContent('Couldn’t refresh the board. Showing what it last read.');
 await expect.element(screen.getByRole('link', { name: 'Launch reel' })).toBeVisible();
 await screen.unmount();
 const list = await show('list');
 await expect.poll(rows).toHaveLength(4);
 await expect.element(list.getByRole('status')).toHaveTextContent('Couldn’t refresh the board. Showing what it last read.');
});

test('in Arabic the views name their filters and the undated list in Arabic, and fit a phone\'s width', async () => {
 engine();
 {
  const screen = await show('calendar', { language: 'ar' });
  await expect.element(screen.getByRole('region', { name: 'من غير موعد نشر' }).getByRole('link', { name: 'Shoot at the office' })).toBeVisible();
  await expect.element(screen.getByLabelText('موعد نشر Launch reel')).toBeVisible();
  await screen.unmount();
  const list = await show('list', { language: 'ar' });
  await expect.element(list.getByRole('combobox', { name: 'المسؤول' })).toBeVisible();
  await expect.element(list.getByRole('combobox', { name: 'الحالة' })).toBeVisible();
  // The line filter and its values in Arabic: «خط العمل», «كل خطوط العمل», «الشركة كلها», and a name «مش خط عمل».
  await expect.poll(() => [...list.getByRole('combobox', { name: 'خط العمل' }).element().querySelectorAll('option')].map(option => option.textContent))
   .toEqual(['كل خطوط العمل', 'RS Learning', 'Offline courses', 'الشركة كلها', 'Spring course (مش خط عمل)']);
  await expect.poll(() => list.getByRole('row', { name: /December ad copy/ }).element().textContent).toContain('الشركة كلها');
  expect(document.querySelector('.content')!.textContent).not.toContain('مشروع');
  await page.viewport(390, 900);
  await expect.poll(rows).toHaveLength(4);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  await list.unmount();
  await show('calendar', { language: 'ar' });
  await expect.poll(() => document.querySelectorAll('.calendar .authored-title').length).toBe(2);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
 }
});

test('on a phone the calendar is the month\'s days and each list row stacks, both fit and sort, keep a finger\'s targets, and read right to left in Arabic', async () => {
 engine();
 const visible = (element: Element) => element.getClientRects().length > 0;
 const height = (element: Element) => element.getBoundingClientRect().height;
 const trs = () => [...document.querySelectorAll<HTMLElement>('.table tbody tr')];
 // At 1440 both are drawn as they were: the month's grid and the table.
 {
  const screen = await show('calendar');
  await expect.poll(() => document.querySelectorAll('.calendar .authored-title').length).toBe(2);
  expect(getComputedStyle(document.querySelector('.calendar')!).display).toBe('grid');
  expect(visible(document.querySelector('.day__head')!)).toBe(false);
  await screen.unmount();
  const list = await show('list');
  await expect.poll(rows).toHaveLength(4);
  expect(getComputedStyle(document.querySelector('.table')!).display).toBe('table');
  await list.unmount();
 }
 await page.viewport(390, 900);
 {
  const screen = await show('calendar');
  await expect.poll(() => document.querySelectorAll('.calendar .authored-title').length).toBe(2);
  // The month's days that hold a Card, and today among them even with none: each day's name and date, then its Cards.
  const days = [...document.querySelectorAll<HTMLElement>('.calendar > .day')].filter(visible);
  expect(days.map(day => day.querySelector('.day__head')!.textContent)).toEqual(['Thursday, December 3', 'Thursday, December 10 Today', 'Thursday, December 24']);
  expect(days[0].textContent).toContain('Launch reel');
  expect(days[0].textContent).toContain('In progress');
  expect(days[0].textContent).toContain('Ads');
  expect(days[2].textContent).toContain('Planned');
  expect(days[2].textContent).toContain('Ads');
  // Status is the first word of the day's line, before its Assignee, in this direction.
  const meta = days[0].querySelector<HTMLElement>('.day__meta')!, status = days[0].querySelector<HTMLElement>('.day__status')!;
  expect(status.getBoundingClientRect().left - meta.getBoundingClientRect().left).toBeLessThanOrEqual(1);
  // Nothing of the month is wider than its panel, and the page does not scroll sideways.
  const wrap = document.querySelector<HTMLElement>('.calendar-wrap')!;
  expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  // The month, a Card's date and title, and the views' tabs take a finger's 44px.
  for (const control of [screen.getByLabelText('Month').element(), screen.getByLabelText('Publishing date of Launch reel').element(), screen.getByRole('link', { name: 'Launch reel' }).element(), screen.getByRole('link', { name: 'Calendar' }).element()])
   expect(height(control)).toBeGreaterThanOrEqual(44);
  // A month with no Card says so with the line both catalogues already hold.
  await userEvent.fill(screen.getByLabelText('Month'), '2027-02');
  await expect.element(screen.getByText('No cards this month.')).toBeVisible();
  await screen.unmount();
 }
 {
  const list = await show('list');
  await expect.poll(rows).toHaveLength(4);
  const wrap = document.querySelector<HTMLElement>('.table-wrap')!;
  expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth);
  // The title has its line, and status, Assignee, line and publishing date sit under it.
  const cells = [...trs().find(row => row.textContent?.includes('Launch reel'))!.querySelectorAll<HTMLElement>('td')];
  expect(cells[0].getBoundingClientRect().bottom).toBeLessThanOrEqual(cells[1].getBoundingClientRect().top + 1);
  expect(cells[0].textContent).toContain('Launch reel');
  expect(cells[1].textContent).toBe('In progress');
  expect(cells[2].textContent).toContain('Ads');
  expect(cells[3].textContent).toBe('RS Learning');
  expect(cells[4].querySelector('input')!.value).toBe('2026-12-03');
  // Sorting stays, through the header's own buttons.
  await list.getByRole('button', { name: /Title/ }).click();
  await expect.poll(rows).toEqual(['December ad copy', 'Ideas for Ramadan', 'Launch reel', 'Shoot at the office']);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  for (const control of [list.getByRole('button', { name: /Title/ }).element(), list.getByLabelText('Publishing date of Launch reel').element(), list.getByRole('combobox', { name: 'Assignee' }).element(), list.getByRole('link', { name: 'Launch reel' }).element()])
   expect(height(control)).toBeGreaterThanOrEqual(44);
  await list.unmount();
 }
 {
  // In Arabic the stacked row reads right to left: status at the row's right edge, then Assignee, then the date;
  // the agenda's day is a right-to-left row too, with its status first, and the empty month says so in Arabic.
  const list = await show('list', { language: 'ar' });
  await expect.poll(rows).toHaveLength(4);
  const row = trs().find(found => found.textContent?.includes('Shoot at the office'))!;
  const cells = [...row.querySelectorAll<HTMLElement>('td')];
  const right = (cell: Element) => cell.getBoundingClientRect().right;
  expect(row.getBoundingClientRect().right - right(cells[1])).toBeLessThanOrEqual(1);
  expect(right(cells[1]) - right(cells[2])).toBeGreaterThan(0);
  expect(right(cells[2]) - right(cells[4])).toBeGreaterThan(0);
  await list.unmount();
  const calendar = await show('calendar', { language: 'ar' });
  const heading = calendar.getByRole('heading', { name: /10 ديسمبر/ }).element();
  await expect.element(calendar.getByRole('heading', { name: /10 ديسمبر/ })).toBeVisible();
  expect(getComputedStyle(heading).direction).toBe('rtl');
  const meta = calendar.getByRole('link', { name: 'Launch reel' }).element().closest<HTMLElement>('.day')!.querySelector<HTMLElement>('.day__meta')!;
  const status = meta.querySelector<HTMLElement>('.day__status')!;
  expect(meta.getBoundingClientRect().right - status.getBoundingClientRect().right).toBeLessThanOrEqual(1);
  await userEvent.fill(calendar.getByLabelText('الشهر'), '2027-02');
  await expect.element(calendar.getByText('لا توجد بطاقات في هذا الشهر.')).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  await calendar.unmount();
 }
});

test('the agenda marks today on the reader\'s own calendar day, not the server\'s UTC day', async () => {
 engine();
 const zone = (timezoneId: string) => cdp().send('Emulation.setTimezoneOverride', { timezoneId });
 onTestFinished(async () => { await zone(''); });
 // 02:00 UTC is still December 9 in Los Angeles: the marker follows the reader, not the server.
 vi.setSystemTime(new Date('2026-12-10T02:00:00Z'));
 await zone('America/Los_Angeles');
 await page.viewport(390, 900);
 const screen = await show('calendar');
 await expect.element(screen.getByRole('heading', { name: /December 9 Today/ })).toBeVisible();
 expect(document.querySelector('.is-today .day__head')!.textContent).toContain('December 9');
 await screen.unmount();
});

test('an Assignee name wider than a phone\'s line wraps inside the day instead of widening the panel', async () => {
 engine([card({ id: 't_long', title: 'Long name', person: { id: '20000000-0000-0000-0000-000000000009', name: 'W'.repeat(120) }, publishOn: '2026-12-03' })]);
 await page.viewport(390, 900);
 const screen = await show('calendar');
 await expect.element(screen.getByRole('link', { name: 'Long name' })).toBeVisible();
 await expect.poll(() => document.querySelectorAll('.day__meta bdi').length).toBe(1);
 const wrap = document.querySelector<HTMLElement>('.calendar-wrap')!;
 expect(wrap.scrollWidth).toBeLessThanOrEqual(wrap.clientWidth);
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
 await screen.unmount();
});
