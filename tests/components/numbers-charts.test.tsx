import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { AppNumbers } from '@/app/c/[slug]/numbers/tiles';
import { numbersTiles } from '@/lib/numbers-tiles.mjs';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import type { Charted, Charts as ChartsRead, Series } from '@/lib/engine/charts.mjs';
import type { SalesRead } from '@/lib/engine/sales.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/log.css';
import '@/app/numbers.css';

// #4201: the spend, the leads and the sales by day and by channel under Numbers' figures, over the page's three routes.
afterEach(() => { vi.unstubAllGlobals(); });
const span = { since: '2026-12-16', until: '2026-12-22' }, before = { since: '2026-12-09', until: '2026-12-15' };
const at = Math.floor(Date.now() / 1000) - 60;
const spent = (value = '1234.50', when = at): AdSpend => ({ state: 'read', current: { ...span, state: 'read', at: when, spend: [{ currency: 'EGP', value }] }, previous: { ...before, state: 'unread' } });
const sold = (sales = 6, when = at): SalesRead => ({ state: 'read', rule: { sales: null, leads: null }, previous: { ...before, sales: { state: 'unread' }, leads: { state: 'unread' } },
 current: { ...span, sales: { state: 'read', at: when, count: sales, revenue: [{ currency: 'EGP', value: '600' }] }, leads: { state: 'read', at: when, count: 9 } } });
const chart = (series: Partial<Series>[], when = at): Charted => ({ state: 'read', at: when, series: series.map(one => ({ unit: null, total: (one.days ?? []).reduce((sum: number, day) => sum + (day ?? 0), 0), days: [0, 0, 0, 0, 0, 0, 0], channels: [], ...one })) });
const spend: Partial<Series> = { unit: 'EGP', total: 1234.5, days: [1000, 0, 0, 34.5, 200, 0, 0], channels: [{ name: 'audience_network', value: 1200 }, { name: 'facebook', value: 34.5 }] };
const leads: Partial<Series> = { days: [4, 0, null, 0, 5, null, 0], channels: [{ name: 'صفحة الحجز', value: 5 }, { name: null, value: 4 }] };
const sales: Partial<Series> = { days: [1, 0, 2, 0, 0, 3, 0], channels: [{ name: null, value: 6 }] };
const ofSpend = (...series: Partial<Series>[]): ChartsRead => ({ state: 'read', ...span, spend: chart(series.length ? series : [spend]) });
const ofSales = (more: Partial<Extract<ChartsRead, { state: 'read' }>> = {}): ChartsRead => ({ state: 'read', ...span, leads: chart([leads]), sales: chart([sales]), ...more });
type Answers = { spend?: unknown[], sales?: unknown[], ofSpend?: unknown[], ofSales?: unknown[] };
/** Each route's answers in turn, its last one again after; what was asked. */
const stub = (answers: Answers = {}) => {
 const left = { spend: [spent()], sales: [sold()], ofSpend: [ofSpend()], ofSales: [ofSales()], ...answers }, asked: string[] = [];
 vi.stubGlobal('fetch', async (url: string) => {
  const name = url.includes('/charts?') ? url.includes('of=spend') ? 'ofSpend' : 'ofSales' : url.includes('/spend?') ? 'spend' : 'sales';
  asked.push(name); const all = left[name] as unknown[];
  return Response.json(all.length > 1 ? all.shift() : all[0]);
 });
 return asked;
};
const figures = (owner = true) => render(<div className="gw"><main className="numbers-page"><div className="dash"><div className="dash__inner">
 <AppNumbers company="c1" period="7" owner={owner} noApp={<p>No app reports figures here yet</p>} tiles={numbersTiles.filter(tile => tile !== 'campaigns')}/></div></div></main></div>);
const panel = (id: 'h-days' | 'h-channels') => document.querySelector(`section[aria-labelledby="${id}"]`)!;
const cells = (id: 'h-days' | 'h-channels') => [...panel(id).querySelectorAll('.chart')];
const bars = (cell: Element) => [...cell.querySelectorAll('.chart__bars > span')].map(day => day.hasAttribute('data-gap') ? 'gap' : Math.round(day.querySelector('i')!.getBoundingClientRect().height));
const rows = () => [...panel('h-days').querySelectorAll('tr')].map(row => [...row.children].map(cell => cell.textContent));
const channels = (cell: Element) => [...cell.querySelectorAll('.channels li')].map(row => [...row.querySelectorAll('span')].map(part => part.textContent));

test('the charts stand under the figures, each with its app, its days and when it was read, and a day not read is a gap where a day with nothing is empty', async () => {
 await page.viewport(1440, 900);
 stub();
 const screen = await figures();
 await expect.poll(() => cells('h-days').map(cell => bars(cell).length)).toEqual([7, 7, 7]);
 expect(cells('h-days').map(bars)).toEqual([[119, 0, 0, 4, 24, 0, 0], [79, 0, 'gap', 0, 99, 'gap', 0], [30, 0, 60, 0, 0, 89, 0]]);
 expect(cells('h-days').map(cell => cell.querySelector('.chart__y')!.textContent)).toEqual(['1,0005000', '630', '420']);
 for (const id of ['h-days', 'h-channels'] as const) expect(cells(id).map(cell => /From (Meta Ads|Odoo) · Dec 16 – Dec 22 · Read Today/.exec(cell.textContent!)?.[1])).toEqual(['Meta Ads', 'Odoo', 'Odoo']);
 expect(screen.getByText('Striped days could not be read.').elements()).toHaveLength(1);
 expect(cells('h-days')[1].textContent).toContain('Striped days');
 expect(panel('h-days').getBoundingClientRect().top).toBeGreaterThan(Math.max(...[...document.querySelectorAll('.kpi')].map(tile => tile.getBoundingClientRect().bottom)));
 expect(panel('h-channels').getBoundingClientRect().top).toBeGreaterThan(panel('h-days').getBoundingClientRect().bottom);
});

test('every day\'s figure is in a table opened by keyboard, whose totals are the figures at the top', async () => {
 stub();
 const screen = await figures();
 const summary = screen.getByText('Show as a table');
 await expect.element(summary).toBeVisible();
 (summary.element() as HTMLElement).focus();
 // A summary is the browser's own button: Enter on it is a click.
 expect(document.activeElement).toBe(summary.element());
 (summary.element() as HTMLElement).click();
 await expect.element(screen.getByRole('table')).toBeVisible();
 expect(rows()).toEqual([['Day', 'Spend EGP', 'Leads', 'Sales'], ['Dec 16', '1,000', '4', '1'], ['Dec 17', '0', '0', '0'], ['Dec 18', '0', 'Could not be read', '2'], ['Dec 19', '34.50', '0', '0'],
  ['Dec 20', '200', '5', '0'], ['Dec 21', '0', 'Could not be read', '3'], ['Dec 22', '0', '0', '0'], ['Total', '1,235', '—', '6']]);
 expect([document.querySelector('.kpi[data-figure="spend"] .kpi__final')!.textContent, document.querySelector('.kpi[data-figure="sales"] .kpi__final')!.textContent]).toEqual(['1,235', '6']);
 await expect.element(screen.getByRole('img', { name: 'Leads by day, Dec 16 – Dec 22. The table below has each day.' })).toBeVisible();
});

test('the day under the pointer is written beside the chart\'s name', async () => {
 stub();
 await figures();
 await expect.poll(() => cells('h-days').length && bars(cells('h-days')[0]).length).toBe(7);
 const [first, second] = cells('h-days'); const says = (cell: Element) => cell.querySelector('.chart__on')!.textContent;
 const over = (cell: Element, day: number) => cell.querySelector(`[data-day="${day}"]`)!.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
 expect(says(first)).toBe('');
 over(first, 3); over(second, 2);
 await expect.poll(() => [says(first), says(second)]).toEqual(['Dec 19 · 34.50', 'Dec 18 · Could not be read']);
});

test('each channel is written with its figure, and what has none recorded has its own name', async () => {
 const many = Array.from({ length: 9 }, (_, n) => ({ name: `Site ${n + 1}`, value: 9 - n }));
 stub({ ofSales: [ofSales({ sales: chart([{ ...sales, channels: many }]) })] });
 const screen = await figures();
 await expect.poll(() => cells('h-channels').map(channels)).toEqual([[['Audience Network', '1,200'], ['Facebook', '34.50']], [['صفحة الحجز', '5'], ['Not recorded', '4']], many.slice(0, 6).map(one => [one.name, String(one.value)])]);
 await screen.getByRole('button', { name: 'Show 3 more' }).click();
 await expect.poll(() => channels(cells('h-channels')[2])).toHaveLength(9);
});

test('a chart whose days the ad account cuts elsewhere says in which time zone, and one whose days are the Company\'s says nothing', async () => {
 const notes = () => cells('h-days').map(cell => [...cell.querySelectorAll('.chart__note')].map(node => node.textContent));
 for (const [zones, says] of [[[], []], [['America/Los_Angeles'], ['Meta Ads counts these days in America/Los Angeles time.']],
  [[null], ['Meta Ads counts these days in the ad account’s own time zone, which could not be read.']]] as const) {
  stub({ ofSpend: [{ ...ofSpend(), spend: { ...chart([spend]), zones } }], ofSales: [ofSales({ leads: chart([sales]) })] });
  const screen = await figures();
  await expect.poll(() => cells('h-days').map(cell => bars(cell).length)).toEqual([7, 7, 7]);
  expect(notes()).toEqual([says, [], []]);
  expect(panel('h-channels').textContent).not.toContain('counts these days');
  await screen.unmount();
 }
});

test('one ad account read anew with the charts brings the figure to their amount, though its oldest reading is the same', async () => {
 const asked = stub({ spend: [spent('1000'), spent('1234.50')] });
 await figures();
 await expect.poll(() => document.querySelector('.kpi[data-figure="spend"] .kpi__final')?.textContent).toBe('1,235');
 expect(asked.filter(name => name.toLowerCase().includes('spend'))).toEqual(['spend', 'ofSpend', 'spend']);
});

test('over midnight each app\'s days stand in their own rows, and none reads as unread', async () => {
 const next = { since: '2026-12-17', until: '2026-12-23' };
 stub({ ofSales: [{ state: 'read', ...next, leads: chart([sales]), sales: chart([sales]) }] });
 await figures();
 await expect.poll(() => rows().length).toBe(10);
 expect([rows()[1], rows()[2], rows()[8]]).toEqual([['Dec 16', '1,000', '', ''], ['Dec 17', '0', '1', '1'], ['Dec 23', '', '0', '0']]);
});

test('two currencies are two charts, never one sum', async () => {
 stub({ ofSpend: [ofSpend(spend, { unit: 'USD', days: [0, 5, 0, 0, 0, 0, 0], channels: [{ name: 'facebook', value: 5 }] })] });
 await figures();
 for (const id of ['h-days', 'h-channels'] as const) await expect.poll(() => cells(id).length && [...cells(id)[0].querySelectorAll('h3')].map(node => node.textContent)).toEqual(['SpendEGP', 'SpendUSD']);
 expect(rows()[0]).toEqual(['Day', 'Spend EGP', 'Spend USD', 'Leads', 'Sales']);
});

test('the charts are asked for after the figure is read, and a figure that has changed since takes the charts\' reading', async () => {
 const asked = stub({ sales: [sold(6), sold(7, at + 30)], ofSales: [ofSales({ leads: chart([leads], at + 30), sales: chart([{ ...sales, days: [1, 0, 2, 0, 0, 4, 0] }], at + 30) })] });
 await figures();
 await expect.poll(() => document.querySelector('.kpi[data-figure="sales"] .kpi__final')?.textContent).toBe('7');
 await expect.poll(() => asked.filter(name => name.toLowerCase().includes('sales'))).toEqual(['sales', 'ofSales', 'sales', 'ofSales']);
 await expect.poll(() => rows().at(-1)?.at(-1)).toBe('7');
 // Settled: nothing more is asked.
 await new Promise(resolve => setTimeout(resolve, 200));
 expect(asked).toHaveLength(6);
});

test('an Engine whose every reading is a new one is not asked without end', async () => {
 // Every figure is over a thousand and every chart's total under it: were the two ever the same, nothing more would be asked,
 // as at two moments in every thousand seconds, when the sales read from the clock were the charts' own 6 (#4422).
 let when = at; const next = () => ++when; const asked: string[] = [];
 vi.stubGlobal('fetch', async (url: string) => { asked.push(url); return Response.json(!url.includes('/charts?') ? url.includes('/spend?') ? spent(String(1000 + next() % 1000), next()) : sold(1000 + next() % 1000, next())
  : url.includes('of=spend') ? { ...ofSpend(), spend: chart([{ ...spend, total: next() % 1000 }], next()) } : ofSales({ leads: chart([leads], next()), sales: chart([sales], next()) })); });
 const waits = vi.spyOn(window, 'setTimeout');
 await figures();
 // They go out in rounds, each once the last one's answers are drawn: longer than a poll's one second on a busy machine (#4422).
 await expect.poll(() => asked.length, { timeout: 5000 }).toBe(8);
 // The next ones are put off, not dropped, once the last answers are drawn: for what is left of a quarter of a minute since
 // the App was last asked, which a busy machine's slow round takes its time from.
 await expect.poll(() => waits.mock.calls.filter(([, wait]) => Number(wait) > 10000 && Number(wait) <= 15000).length, { timeout: 5000 }).toBeGreaterThanOrEqual(2);
 await new Promise(resolve => setTimeout(resolve, 300));
 expect(asked).toHaveLength(8);
 waits.mockRestore();
 expect(cells('h-days').map(cell => bars(cell).length)).toEqual([7, 7, 7]);
});

test('a figure or a part that could not be read says so with a way to try again, and leaves the rest', async () => {
 const asked = stub({ sales: [{ state: 'unread' }, sold()], spend: [spent(), spent('1234.50', at + 5)], ofSpend: [ofSpend({ ...spend, channels: null }), { ...ofSpend(), spend: chart([spend], at + 5) }] });
 const screen = await figures();
 await expect.poll(() => cells('h-channels').map(cell => cell.textContent!.includes('Could not be read'))).toEqual([true, true, true]);
 expect(cells('h-days').map(cell => cell.textContent!.includes('Could not be read'))).toEqual([false, true, true]);
 expect(cells('h-days')[1].textContent).not.toMatch(/\d/);
 (cells('h-channels')[0].querySelector('button') as HTMLElement).click();
 await expect.poll(() => channels(cells('h-channels')[0]).length).toBe(2);
 (cells('h-days')[2].querySelector('button') as HTMLElement).click();
 await expect.poll(() => cells('h-days').map(cell => bars(cell).length)).toEqual([7, 7, 7]);
 expect(asked.filter(name => name === 'sales')).toHaveLength(2);
 await screen.unmount();
});

test('with an app that is not there, or ad accounts nobody picked, no chart is asked for or drawn', async () => {
 const asked = stub({ spend: [{ state: 'pick' }], sales: [{ state: 'no_app' }] });
 const screen = await figures(false);
 await expect.poll(() => cells('h-days').map(cell => cell.querySelector('.chart__note')?.textContent)).toEqual(['An Administrator chooses the ad accounts first. ', 'No connected app reports this ', 'No connected app reports this ']);
 expect([asked.length, panel('h-days').querySelector('button')]).toEqual([2, null]);
 await screen.unmount();
 stub({ spend: [{ state: 'no_app' }], sales: [{ state: 'no_app' }] });
 const none = await figures();
 await expect.element(none.getByText('No app reports figures here yet')).toBeVisible();
 expect(document.querySelector('.chart')).toBeNull();
});

test('at 390 the charts stand one under the other, nothing is wider than its panel and what is pressed has 44px', async () => {
 await page.viewport(390, 900);
 stub();
 const screen = await figures();
 await expect.element(screen.getByText('Show as a table')).toBeVisible();
 (screen.getByText('Show as a table').element() as HTMLElement).click();
 const lefts = cells('h-days').map(cell => Math.round(cell.getBoundingClientRect().left));
 expect(new Set(lefts).size).toBe(1);
 for (const id of ['h-days', 'h-channels'] as const) expect(panel(id).scrollWidth).toBeLessThanOrEqual(panel(id).clientWidth);
 const summary = screen.getByText('Show as a table').element(), ring = getComputedStyle(summary, '::before');
 expect(summary.getBoundingClientRect().height - parseFloat(ring.top) - parseFloat(ring.bottom)).toBeGreaterThanOrEqual(44);
});
