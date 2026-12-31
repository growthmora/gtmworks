import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { AppNumbers } from '@/app/c/[slug]/numbers/tiles';
import { browserZone } from '@/lib/time-zone.mjs';
import type { CampaignRow, CampaignTable } from '@/lib/numbers-table.mjs';
import type { AdSpend, CampaignAds } from '@/lib/engine/ad-spend.mjs';
import type { SalesRead } from '@/lib/engine/sales.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/log.css';
import '@/app/numbers.css';

// #4200: the campaigns under Numbers' top row, over the routes: what each cell says, the order, a campaign's ads, the table that
// comes to the top row, and its use by keyboard and on a phone. The join is numbers-table.test.mjs's.
afterEach(async () => { vi.unstubAllGlobals(); await page.viewport(1440, 900); });
const at = Date.now() / 1000, days = { since: '2026-12-16', until: '2026-12-22' }, before = { since: '2026-12-09', until: '2026-12-15' };
const egp = (value: number | string) => [{ currency: 'EGP', value: String(value) }];
const absent = { why: 'absent' } as const, apart = { why: 'apart' } as const, winter = 'حملة الشتاء – خصم 20%', long = 'Prospecting_Leads_Cairo_25-45_Reels_v3_DO-NOT-TOUCH_2026';
const spent = (value: number): AdSpend => ({ state: 'read', current: { ...days, state: 'read', at, spend: egp(value) }, previous: { ...before, state: 'read', at, spend: egp(1) } });
const sold = (count: number, revenue: number, leads: number): SalesRead => ({ state: 'read', rule: { sales: null, leads: null }, previous: { ...before, sales: { state: 'unread' }, leads: { state: 'unread' } },
 current: { ...days, sales: { state: 'read', at, count, revenue: egp(revenue) }, leads: { state: 'read', at, count: leads } } });
const row = (name: string | null, spend: CampaignRow['spend'], leads: CampaignRow['leads'], sales: CampaignRow['sales'], revenue: CampaignRow['revenue'], cost: CampaignRow['cost'], kind: CampaignRow['kind'] = 'campaign'): CampaignRow => ({ kind, name, spend, leads, sales, revenue, cost, idle: false });
const rows = [row(winter, egp(1000), 40, 4, egp(8000), { currency: 'EGP', value: 250 }), row(long, egp(1500), 9, 0, [], { why: 'none' }), row('Not in Odoo', egp(20), absent, absent, absent, absent),
 row('Referral', absent, 0, 2, egp(900), absent), row(null, apart, 60, 10, egp(30000), apart, 'none'), row(null, egp(5.5), apart, apart, apart, apart, 'other'), { ...row('Idle', egp(0), 0, 0, [], { why: 'none' }), idle: true }];
const source = { state: 'read' as const, ...days, at };
const table = (more: Partial<Extract<CampaignTable, { state: 'read' }>> = {}): CampaignTable => ({ state: 'read', ads: source, odoo: source, rows,
 total: { spend: egp(2525.5), leads: 109, sales: 16, revenue: egp(38900), cost: { currency: 'EGP', value: 2525.5 / 16 } }, ...more });
const ads: CampaignAds = { ...source, other: egp(10), ads: [{ id: '3', name: 'Never ran', currency: 'EGP', value: '0' }, { id: '1', name: 'Small', currency: 'EGP', value: '90' }, { id: '2', name: 'Video 1', currency: 'EGP', value: '900' }] };
/** Each route's answers in turn, the last one again; `asked` holds the addresses asked. */
const stub = (answers: { spend?: unknown[], sales?: unknown[], campaigns: unknown[], ads?: unknown[] }) => {
 const asked: string[] = []; const left: Record<string, unknown[]> = { spend: [spent(2525.5)], sales: [sold(16, 38900, 109)], ads: [ads], ...answers };
 vi.stubGlobal('fetch', async (url: string) => {
  // The charts between the two are numbers-charts.test.tsx's.
  if (url.startsWith('/api/numbers/charts')) return Response.json({ state: 'unread' });
  asked.push(url); const queue = left[url.split('?')[0].split('/').at(-1)!]; const said = queue.length > 1 ? queue.shift() : queue[0];
  return new Response(JSON.stringify(said ?? {}), { status: said ? 200 : 502, headers: { 'Content-Type': 'application/json' } });
 });
 return asked;
};
const numbers = () => <div className="gw"><main className="numbers-page"><div className="dash"><div className="dash__inner"><AppNumbers company="c1" period="7" owner/></div></div></main></div>;
const cells = (line: Element) => [...line.children].map(cell => cell.textContent!.trim());
const lines = () => [...document.querySelectorAll('.camps__table tbody:not(.camps__ads) tr')].map(cells);
const names = () => lines().map(([name]) => name);
const ready = () => expect.poll(() => lines().length).toBeGreaterThan(0);

test('each campaign stands with its spend, leads, sales, revenue and cost of a sale; what an app does not know says which app', async () => {
 stub({ campaigns: [table()] });
 const screen = await render(numbers());
 await ready();
 expect(lines()).toEqual([
  [long, 'EGP 1,500', '9', '0', '0', 'No sales'], [winter, 'EGP 1,000', '40', '4', 'EGP 8,000', 'EGP 250'],
  ['Not in Odoo', 'EGP 20.00', 'Not in Odoo'],
  ['Spend not listed by Meta Ads', 'EGP 5.50', 'Unavailable'],
  ['Referral', 'Not in Meta Ads', '0', '2', 'EGP 900', 'Not in Meta Ads'],
  ['No campaign in Odoo', 'Unavailable', '60', '10', 'EGP 30,000', 'Unavailable']]);
 expect(cells(document.querySelector('.camps__table tfoot tr')!)).toEqual(['Total', 'EGP 2,526', '109', '16', 'EGP 38,900', 'EGP 158']);
 const notes = document.querySelector('.camps__notes')!.textContent!;
 expect(notes).toMatch(/Meta Ads · Dec 16 – 22 · Read .*Odoo · Dec 16 – 22 · Read /);
 // A campaign that had nothing in the period comes with all of them.
 await screen.getByRole('button', { name: 'Show all 7' }).click();
 expect(lines().at(3)).toEqual(['Spend not listed by Meta Ads', 'EGP 5.50', 'Unavailable']);
 expect(lines().at(4)).toEqual(['Idle', 'EGP 0', '0', '0', '0', 'No sales']);
});

test('it is ordered by any column by keyboard, and the column in use is told', async () => {
 stub({ campaigns: [table()] });
 const screen = await render(numbers());
 await ready();
 const head = (name: string) => screen.getByRole('columnheader', { name });
 await expect.element(head('Spend')).toHaveAttribute('aria-sort', 'descending');
 (head('Sales').element().querySelector('button') as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 expect(names().slice(0, 3)).toEqual(['No campaign in Odoo', winter, 'Referral']);
 await expect.element(head('Sales')).toHaveAttribute('aria-sort', 'descending');
 await userEvent.keyboard('{Enter}');
 await expect.element(head('Sales')).toHaveAttribute('aria-sort', 'ascending');
 expect(names().slice(0, 3)).toEqual([long, 'Referral', winter]);
 expect(head('Spend').element().hasAttribute('aria-sort')).toBe(false);
 await userEvent.keyboard('{Shift>}{Tab}{Tab}{Tab}{/Shift} ');
 expect(names()).toEqual(['Not in Odoo', long, 'Referral', winter, 'No campaign in Odoo', 'Spend not listed by Meta Ads']);
});

test('a campaign opens to its ads by keyboard, with no sale beside one, and closes again', async () => {
 const asked = stub({ campaigns: [table()], ads: [null, ads] });
 const screen = await render(numbers());
 await ready();
 const opener = screen.getByRole('button', { name: winter });
 await expect.element(opener).toHaveAttribute('aria-expanded', 'false');
 (opener.element() as HTMLElement).focus(); await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not be read Try again');
 await screen.getByRole('alert').getByRole('button', { name: 'Try again' }).click();
 await expect.element(screen.getByText('Video 1')).toBeVisible();
 const within = [...document.querySelectorAll('.camps__ads tr')].map(line => [...line.children].map(cell => cell.textContent));
 expect(within.slice(0, 3)).toEqual([['Video 1', 'EGP 900', ''], ['Small', 'EGP 90.00', ''], ['Spend not listed by Meta Ads', 'EGP 10.00', '']]);
 expect(within[3][0]).toMatch(/^Show all 3Meta Ads · Dec 16 – 22 · Read /);
 await screen.getByRole('button', { name: 'Show all 3' }).click();
 expect([...document.querySelectorAll('.camps__ads tr')].map(line => line.children[0].textContent).slice(0, 3)).toEqual(['Video 1', 'Small', 'Never ran']);
 expect(asked.at(-1)).toBe(`/api/numbers/campaigns/ads?company=c1&period=7&campaign=${encodeURIComponent(winter)}&tz=${encodeURIComponent(browserZone()!)}`);
 // Another order leaves it open under its own row.
 await screen.getByRole('button', { name: 'Leads' }).click();
 expect(document.querySelector('.camps__ads')!.previousElementSibling!.textContent).toContain(winter);
 await opener.click();
 expect(document.querySelector('.camps__ads')).toBeNull();
 // What Meta Ads does not know has no ads to open to.
 for (const name of ['Referral', 'No campaign in Odoo', 'Spend not listed by Meta Ads']) expect(screen.getByRole('button', { name }).elements()).toHaveLength(0);
});

test('the table waits for the top row, is read again with it, and asks it for a total it no longer comes to', async () => {
 const asked = stub({ spend: [spent(2000), spent(2525.5)], campaigns: [table()] });
 const screen = await render(numbers());
 await ready();
 const path = (url: string) => url.split('?')[0].replace('/api/numbers/', '');
 expect(asked.slice(0, 2).map(path).sort()).toEqual(['sales', 'spend']);
 expect(path(asked[2])).toBe('campaigns');
 // The campaigns come to more than the top row said, so the spend alone is asked for its newer reading, then the table once more.
 await expect.poll(() => document.querySelector('[data-figure="spend"] .kpi__final')?.textContent).toBe('2,526');
 await expect.poll(() => asked.length).toBe(5);
 expect(asked.slice(3).map(path)).toEqual(['spend', 'campaigns']);
 await screen.getByRole('button', { name: 'Read again' }).first().click();
 await expect.poll(() => asked.length).toBe(7);
 expect(asked[5]).toContain('fresh=1');
 expect([path(asked[5]), path(asked[6]), asked[6].includes('fresh')]).toEqual(['spend', 'campaigns', false]);
});

test('a total the top row never agrees with is asked for once', async () => {
 const asked = stub({ spend: [spent(1)], campaigns: [table()] });
 await render(numbers());
 await expect.poll(() => asked.length).toBe(5);
 await new Promise(done => setTimeout(done, 300));
 expect(asked).toHaveLength(5);
});

test('one app that could not be read says so and leaves the other\'s figures, and both can be tried again', async () => {
 const unread = { why: 'unread' } as const;
 stub({ sales: [{ state: 'unread' }], campaigns: [table({ odoo: { state: 'unread' }, rows: [row(winter, egp(1000), unread, unread, unread, unread)], total: { spend: egp(2525.5), leads: unread, sales: unread, revenue: unread, cost: unread } }), { state: 'unread' }, table()] });
 const screen = await render(numbers());
 await ready();
 expect(lines()[0]).toEqual([winter, 'EGP 1,000', 'Could not be read']);
 const panel = document.querySelector('.camps')!; const again = () => (panel.querySelector('[role="alert"] button') as HTMLElement);
 expect(panel.querySelector('[role="alert"]')!.textContent).toBe('Odoo could not be read. Try again');
 again().click();
 await expect.poll(() => panel.querySelector('[role="alert"]')?.textContent).toBe('Could not be read Try again');
 expect(panel.textContent).not.toMatch(/\d/);
 again().click();
 await expect.poll(() => names().length).toBe(6);
 await expect.element(screen.getByText('Odoo could not be read.')).not.toBeInTheDocument();
});

test('open ads are read again with the table, and a campaign that spent more than the table says has the table read again', async () => {
 const more = { ...ads, other: egp(210) } as CampaignAds;
 const newer = table({ ads: { ...source, at: at + 60 }, rows: [row(winter, egp(1200), 40, 4, egp(8000), { currency: 'EGP', value: 300 })] });
 const asked = stub({ campaigns: [table(), newer], ads: [more] });
 const screen = await render(numbers());
 await ready();
 await screen.getByRole('button', { name: winter }).click();
 await expect.poll(() => lines()[0]?.[1]).toBe('EGP 1,200');
 await expect.poll(() => asked.filter(url => url.includes('/ads?')).length).toBe(2);
 await expect.element(screen.getByText('EGP 210')).toBeVisible();
 await new Promise(done => setTimeout(done, 200));
 expect(asked.map(url => url.split('?')[0].split('/').at(-1)).slice(2)).toEqual(['campaigns', 'ads', 'campaigns', 'ads']);
});

test('Odoo\'s list of campaigns alone unread says so, with a way to try again', async () => {
 const unread = { why: 'unread' } as const;
 stub({ campaigns: [table({ rows: [row(long, egp(1500), unread, unread, unread, unread), ...rows.slice(3)] })] });
 await render(numbers());
 await ready();
 expect(document.querySelector('.camps [role="alert"]')!.textContent).toBe('Campaigns could not be read from Odoo. Try again');
 expect(lines()[0]).toEqual([long, 'EGP 1,500', 'Could not be read']);
});

test('a Company with neither app has no table, nor is one asked for', async () => {
 const asked = stub({ spend: [{ state: 'no_app' }], sales: [{ state: 'no_app' }], campaigns: [{ state: 'none' }] });
 await render(numbers());
 await expect.poll(() => document.querySelectorAll('.kpi__val--none[aria-label]').length).toBe(6);
 await new Promise(done => setTimeout(done, 200));
 expect([asked.length, document.querySelector('.camps')]).toEqual([2, null]);
});

test('a long list shows its first ten rows, then all of them', async () => {
 stub({ campaigns: [table({ rows: Array.from({ length: 23 }, (_, n) => row(`Campaign ${n + 1}`, egp(100 - n), 1, 1, egp(1), { currency: 'EGP', value: 1 })) })] });
 const screen = await render(numbers());
 await ready();
 expect(names()).toHaveLength(10);
 await screen.getByRole('button', { name: 'Show all 23' }).click();
 expect(names()).toHaveLength(23);
 await screen.getByRole('button', { name: 'Show fewer' }).click();
 expect(names()).toHaveLength(10);
});

for (const width of [390, 1440]) test(`the names stay beside their figures, Arabic ones whole and in their own direction (${width})`, async () => {
 await page.viewport(width, 900);
 stub({ campaigns: [table()] });
 const screen = await render(numbers());
 await ready();
 const scroll = document.querySelector<HTMLElement>('.camps__scroll')!;
 // The page itself never scrolls sideways; on a phone the table does, inside its own part, with the name kept in sight.
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
 expect(scroll.scrollWidth > scroll.clientWidth + 1).toBe(width === 390);
 scroll.scrollLeft = 1000;
 const opener = screen.getByRole('button', { name: winter }).element(), box = opener.getBoundingClientRect(), edge = scroll.getBoundingClientRect();
 expect(box.left).toBeGreaterThanOrEqual(edge.left); expect(box.right).toBeLessThanOrEqual(edge.right);
 const cost = opener.closest('tr')!.lastElementChild!.getBoundingClientRect();
 expect(cost.right).toBeLessThanOrEqual(edge.right + 1); expect(cost.left).toBeGreaterThanOrEqual(box.right);
 // The Arabic name is one run of its own: its first word is at its right, its sign of percent at its left, and the figure after it is untouched.
 const bdi = opener.querySelector('bdi')!; expect(getComputedStyle(bdi).direction).toBe('rtl');
 expect(opener.closest('tr')!.children[1].textContent).toBe('EGP 1,000');
 if (width === 390) {
  // Scrolled to the last column, a row still says which app has none of it.
  const lacks = document.querySelector('.camps__lacks .camps__none')!.getBoundingClientRect();
  expect(lacks.left).toBeGreaterThanOrEqual(box.right); expect(lacks.right).toBeLessThanOrEqual(edge.right);
  for (const button of document.querySelectorAll<HTMLElement>('.camps__sort')) expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  for (const button of document.querySelectorAll<HTMLElement>('.camps__open')) expect(button.getBoundingClientRect().height - 2 * parseFloat(getComputedStyle(button, '::before').top)).toBeGreaterThanOrEqual(44);
 }
});

// #5160: the visits and started checkouts of a Google Analytics app, between the spend and the leads.
const seen = (line: CampaignRow, visits: CampaignRow['visits'], checkout: CampaignRow['checkout']): CampaignRow => ({ ...line, visits, checkout });
const analytics = { ...source, recorded: true, zones: [] as (string | null)[] };
const visited = (more: Partial<Extract<CampaignTable, { state: 'read' }>> = {}) => {
 const plain = table() as Extract<CampaignTable, { state: 'read' }>;
 return { ...plain, analytics, total: { ...plain.total, visits: 1368, checkout: 24 },
  rows: [seen(rows[0], 1100, 16), seen(rows[1], 0, 0), seen(rows[2], 8, 1), seen(rows[3], absent, absent), seen(rows[4], 260, 7), seen(rows[5], apart, apart), seen(rows[6], 0, 0)], ...more };
};
const every = (visits: CampaignRow['visits'], checkout: CampaignRow['checkout'], from: { state: 'pick' | 'unread' } | typeof analytics) => {
 const whole = visited(); return { ...whole, analytics: from, total: { ...whole.total, visits, checkout }, rows: whole.rows.map(line => seen(line, visits, checkout)) };
};
const notes = () => document.querySelector('.camps__notes')!.textContent!;

test('with a Google Analytics app each campaign says its visits and started checkouts, between its spend and its leads', async () => {
 stub({ campaigns: [visited()] });
 const screen = await render(numbers());
 await ready();
 expect([...document.querySelectorAll('.camps__table thead th')].map(cell => cell.textContent)).toEqual(['Campaign', 'Spend', 'Visits', 'Started checkout', 'Leads', 'Sales', 'Revenue', 'Cost per sale']);
 expect(lines()).toEqual([
  [long, 'EGP 1,500', '0', '0', '9', '0', '0', 'No sales'], [winter, 'EGP 1,000', '1,100', '16', '40', '4', 'EGP 8,000', 'EGP 250'],
  ['Not in Odoo', 'EGP 20.00', '8', '1', 'Not in Odoo'],
  ['Spend not listed by Meta Ads', 'EGP 5.50', 'Unavailable', 'Unavailable'],
  ['Referral', 'Not in Meta Ads', 'Not in Meta Ads', '0', '2', 'EGP 900', 'Not in Meta Ads'],
  ['No known campaign', 'Unavailable', '260', '7', '60', '10', 'EGP 30,000', 'Unavailable']]);
 expect(cells(document.querySelector('.camps__table tfoot tr')!)).toEqual(['Total', 'EGP 2,526', '1,368', '24', '109', '16', 'EGP 38,900', 'EGP 158']);
 expect(notes()).toMatch(/Odoo · Dec 16 – 22 · Read .*Google Analytics · Dec 16 – 22 · Read /);
 expect(notes()).not.toMatch(/counts these days|begin_checkout/);
 // By keyboard: ordered by the new columns, and the ads under a row keep to its width.
 (screen.getByRole('columnheader', { name: 'Visits' }).element().querySelector('button') as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 expect(names().slice(0, 3)).toEqual([winter, 'No known campaign', 'Not in Odoo']);
 await userEvent.keyboard('{Tab}{Enter}');
 await expect.element(screen.getByRole('columnheader', { name: 'Started checkout' })).toHaveAttribute('aria-sort', 'descending');
 await screen.getByRole('button', { name: winter }).click();
 await expect.element(screen.getByText('Video 1')).toBeVisible();
 const wide = (line: Element) => [...line.children].reduce((sum, cell) => sum + (cell as HTMLTableCellElement).colSpan, 0);
 expect(new Set([...document.querySelectorAll('.camps__table tr')].map(wide))).toEqual(new Set([8]));
});

test('a property that recorded no begin_checkout says so in the column, and one in another time zone says its own', async () => {
 const event = { why: 'event' } as const, whole = visited();
 stub({ campaigns: [{ ...whole, analytics: { ...analytics, recorded: false, zones: ['America/New_York'] }, total: { ...whole.total, checkout: event }, rows: whole.rows.slice(0, 2).map(line => ({ ...line, checkout: event })) }] });
 await render(numbers());
 await ready();
 expect(lines().map(line => line.slice(2, 4))).toEqual([['0', 'Not recorded'], ['1,100', 'Not recorded']]);
 expect(notes()).toContain('Google Analytics recorded no begin_checkout event in this period.');
 expect(notes()).toContain('Google Analytics counts these days in America/New York time.');
});

test('a Google Analytics that could not be read says so in both columns and leaves the rest, and can be tried again', async () => {
 const unread = { why: 'unread' } as const;
 stub({ campaigns: [every(unread, unread, { state: 'unread' }), visited()] });
 const screen = await render(numbers());
 await ready();
 expect(lines()[1]).toEqual([winter, 'EGP 1,000', 'Could not be read', '40', '4', 'EGP 8,000', 'EGP 250']);
 expect(document.querySelector('.camps [role="alert"]')!.textContent).toBe('Google Analytics could not be read. Try again');
 await screen.getByRole('alert').getByRole('button', { name: 'Try again' }).click();
 await expect.poll(() => lines()[1]?.[2]).toBe('1,100');
});

test('of several properties an Administrator chooses one by keyboard, and the visits are read from it', async () => {
 const property = { why: 'property' } as const, sent: unknown[] = []; let saves = false;
 const answers = [every(property, property, { state: 'pick' }), visited()];
 const both = { state: 'read', partial: false, picked: null, properties: [{ id: '12', name: 'Website', account: 'Shop' }, { id: '34', name: 'Other shop', account: '' }] };
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url.startsWith('/api/numbers/property') && init?.method === 'POST') { sent.push(JSON.parse(String(init.body))); const said = { state: saves ? 'saved' : 'unread' }; saves = true; return Response.json(said); }
  return Response.json(url.startsWith('/api/numbers/property') ? both : url.startsWith('/api/numbers/spend') ? spent(2525.5) : url.startsWith('/api/numbers/sales') ? sold(16, 38900, 109)
   : url.startsWith('/api/numbers/charts') ? { state: 'unread' } : sent.length > 1 ? answers[1] : answers[0]);
 });
 const screen = await render(numbers());
 await ready();
 expect(lines()[1].slice(0, 4)).toEqual([winter, 'EGP 1,000', 'No property chosen', '40']);
 (screen.getByRole('button', { name: 'Choose a property' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 const dialog = screen.getByRole('dialog', { name: 'This Company’s Google Analytics property' });
 await expect.element(dialog.getByRole('radio', { name: 'Website Shop · 12' })).not.toBeChecked();
 await expect.element(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
 (dialog.getByRole('radio', { name: 'Website Shop · 12' }).element() as HTMLElement).focus();
 await userEvent.keyboard(' ');
 await dialog.getByRole('button', { name: 'Save' }).click();
 await expect.element(dialog.getByRole('alert')).toHaveTextContent('The property was not saved. Try again.');
 await dialog.getByRole('button', { name: 'Save' }).click();
 await expect.poll(() => lines()[1]?.[2]).toBe('1,100');
 expect(sent).toEqual([{ company: 'c1', property: '12' }, { company: 'c1', property: '12' }]);
 await expect.poll(() => document.querySelector('dialog')).toBeNull();
 // It can be changed later, from the table's foot.
 await expect.element(screen.getByRole('button', { name: 'Google Analytics property' })).toBeVisible();
});

test('a Manager is told that an Administrator chooses the property, with nothing to press', async () => {
 const property = { why: 'property' } as const;
 stub({ campaigns: [every(property, property, { state: 'pick' })] });
 const screen = await render(<div className="gw"><main className="numbers-page"><AppNumbers company="c1" period="7" owner={false}/></main></div>);
 await ready();
 await expect.element(screen.getByText('An Administrator chooses the Google Analytics property first.')).toBeVisible();
 expect(screen.getByRole('button', { name: /property/ }).elements()).toHaveLength(0);
});

for (const width of [390, 1440]) test(`with the visits the names still stay beside their figures and the page never scrolls sideways (${width})`, async () => {
 await page.viewport(width, 900);
 stub({ campaigns: [visited()] });
 const screen = await render(numbers());
 await ready();
 const scroll = document.querySelector<HTMLElement>('.camps__scroll')!;
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
 expect(scroll.scrollWidth > scroll.clientWidth + 1).toBe(width === 390);
 scroll.scrollLeft = 1000;
 const opener = screen.getByRole('button', { name: winter }).element(), box = opener.getBoundingClientRect(), edge = scroll.getBoundingClientRect();
 expect(box.left).toBeGreaterThanOrEqual(edge.left);
 const cost = opener.closest('tr')!.lastElementChild!.getBoundingClientRect();
 expect(cost.right).toBeLessThanOrEqual(edge.right + 1); expect(cost.left).toBeGreaterThanOrEqual(box.right);
 if (width === 390) for (const button of document.querySelectorAll<HTMLElement>('.camps__sort')) expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});
