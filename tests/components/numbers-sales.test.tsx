import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { AppNumbers } from '@/app/c/[slug]/numbers/tiles';
import { browserZone } from '@/lib/time-zone.mjs';
import { isFigure, numbersTiles } from '@/lib/numbers-tiles.mjs';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import type { SalesRead } from '@/lib/engine/sales.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/log.css';
import '@/app/archive-confirm.css';
import '@/app/numbers.css';

// #4199: the figures at the top of Numbers over their two routes: the leads, sales and revenue Odoo totals, what a sale and a
// lead cost from both apps, one app's failure leaving the other's figures, and the rule an Administrator sets.
afterEach(() => { vi.unstubAllGlobals(); });
const now = { since: '2026-12-16', until: '2026-12-22' }, before = { since: '2026-12-09', until: '2026-12-15' };
const at = Date.now() / 1000;
type Money = [string, string];
const sums = (all: Money[]) => all.map(([currency, value]) => ({ currency, value }));
const spent = (...amounts: Money[]): AdSpend => ({ state: 'read', current: { ...now, state: 'read', at, spend: sums(amounts) }, previous: { ...before, state: 'read', at, spend: [{ currency: 'EGP', value: '900' }] } });
type Read = Extract<SalesRead, { state: 'read' }>;
const sold = (count = 40, revenue: Money[] = [['EGP', '88000']], rule: Read['rule'] = { sales: null, leads: null }): Read => ({ state: 'read', rule,
 current: { ...now, sales: { state: 'read', at, count, revenue: sums(revenue) }, leads: { state: 'read', at, count: 250 } },
 previous: { ...before, sales: { state: 'read', at, count: 30, revenue: [{ currency: 'EGP', value: '60000' }] }, leads: { state: 'read', at, count: 200 } } });
const own = { sales: { filter: '[["invoice_ids.payment_state", "=", "paid"]]', date: 'invoice_ids.invoice_date' }, leads: { filter: '[["type", "=", "opportunity"]]' } };
/** Each route's answers in turn, the last one again; `asked` holds what was asked. */
const stub = (spends: unknown[], sales: unknown[], saves: unknown[] = []) => {
 const asked: [string, unknown?][] = [];
 const next = (answers: unknown[]) => answers.length > 1 ? answers.shift() : answers[0];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  asked.push(init?.method === 'POST' ? [url, JSON.parse(String(init.body))] : [url]);
  const said = init?.method === 'POST' ? next(saves) : url.startsWith('/api/numbers/spend') ? next(spends) : next(sales);
  return new Response(JSON.stringify(said ?? {}), { status: said ? 200 : 502, headers: { 'Content-Type': 'application/json' } });
 });
 return asked;
};
const figures = (owner = true) => <div className="gw"><main className="numbers-page"><div className="dash"><div className="dash__inner"><AppNumbers company="c1" period="7" owner={owner} tiles={numbersTiles.filter(isFigure)}/></div></div></main></div>;
const tile = (name: string) => document.querySelector(`.kpi[data-figure="${name}"]`)!;
const value = (name: string) => tile(name).querySelector('.kpi__final')?.parentElement?.textContent?.replace(tile(name).querySelector('.kpi__count')!.textContent!, '') ?? tile(name).querySelector('.kpi__val')!.textContent;
const names = ['spend', 'leads', 'sales', 'costPerSale', 'revenue', 'costPerLead'];
const values = () => names.map(value);

test('the figures stand in their order, each with its app, its days, the period before it and when it was read', async () => {
 await page.viewport(1440, 900);
 stub([spent(['EGP', '1000'])], [sold()]);
 await render(figures());
 await expect.poll(() => [...document.querySelectorAll('.kpi')].map(node => node.getAttribute('data-figure'))).toEqual(names);
 await expect.poll(() => tile('costPerSale').querySelector('.kpi__final')?.textContent).toBe('25.00');
 // The counts run to their values; what a screen reader is given is there from the first frame.
 expect(names.map(name => tile(name).querySelector('.kpi__final')!.textContent)).toEqual(['1,000', '250', '40', '25.00', '88,000', '4.00']);
 const says = (name: string, ...lines: string[]) => { for (const line of [...lines, 'Read Today']) expect(tile(name).textContent, name).toContain(line); };
 says('leads', 'From Odoo · Dec 16 – Dec 22', 'Before: 200 · Dec 9 – Dec 15', 'Every lead');
 says('sales', 'From Odoo · Dec 16 – Dec 22', 'Before: 30 · Dec 9 – Dec 15', 'Confirmed orders, by order date');
 says('revenue', 'From Odoo · Dec 16 – Dec 22', 'Before: EGP 60,000 · Dec 9 – Dec 15', 'Order totals, tax included');
 says('costPerSale', 'From Meta Ads and Odoo · Dec 16 – Dec 22', 'Before: EGP 30.00 · Dec 9 – Dec 15');
 says('costPerLead', 'From Meta Ads and Odoo · Dec 16 – Dec 22', 'Before: EGP 4.50 · Dec 9 – Dec 15');
 // The first four are the top row.
 const tops = names.map(name => Math.round(tile(name).getBoundingClientRect().top));
 expect(new Set(tops.slice(0, 4)).size).toBe(1);
 expect(tops[4]).toBeGreaterThan(tops[0]);
});

test('one app failing leaves the other\'s figures, and what needs both is unavailable, never 0', async () => {
 stub([null], [sold()]);
 const screen = await render(figures());
 await expect.poll(() => tile('sales').querySelector('.kpi__final')?.textContent).toBe('40');
 expect([value('spend'), value('costPerSale'), value('costPerLead')]).toEqual(['—', '—', '—']);
 await expect.element(screen.getByText('Shows once spend and sales are both read')).toBeVisible();
 await expect.element(screen.getByText('Shows once spend and leads are both read')).toBeVisible();
 await screen.unmount();
 const asked = stub([spent(['EGP', '1000'])], [{ state: 'unread' }, sold()]);
 const other = await render(figures());
 await expect.poll(() => tile('spend').querySelector('.kpi__final')?.textContent).toBe('1,000');
 await expect.poll(() => ['leads', 'sales', 'costPerSale', 'revenue', 'costPerLead'].map(value)).toEqual(['—', '—', '—', '—', '—']);
 for (const name of ['leads', 'sales', 'revenue']) { expect(tile(name).textContent).toContain('Could not be read'); expect(tile(name).textContent).not.toMatch(/\d/); }
 // Trying again asks Odoo alone.
 (tile('sales').querySelector('button') as HTMLElement).click();
 await expect.poll(() => tile('costPerSale').querySelector('.kpi__final')?.textContent).toBe('25.00');
 expect(asked.map(([url]) => url.split('?')[0]).sort()).toEqual(['/api/numbers/sales', '/api/numbers/sales', '/api/numbers/spend']);
 await other.unmount();
});

test('leads that could not be read leave the sales, and a period before that was not read says so', async () => {
 const read = sold();
 stub([spent(['EGP', '1000'])], [{ ...read, current: { ...read.current, leads: { state: 'unread' } }, previous: { ...read.previous, sales: { state: 'unread' } } }]);
 await render(figures());
 await expect.poll(() => tile('costPerSale').querySelector('.kpi__final')?.textContent).toBe('25.00');
 expect(value('leads')).toBe('—');
 expect(tile('sales').textContent).toContain('Before: could not be read · Dec 9 – Dec 15');
 expect(tile('costPerSale').textContent).toContain('Before: could not be read · Dec 9 – Dec 15');
 expect(value('costPerLead')).toBe('—');
});

for (const [name, spend, sales, says, revenue] of [
 ['two currencies of orders', spent(['EGP', '1000']), sold(40, [['EGP', '100'], ['USD', '20']]), 'Spend and sales are not in one currency', ['EGP100', 'USD20.00']],
 ['spend in another currency than the orders', spent(['USD', '1000']), sold(), 'Spend and sales are not in one currency', null],
 ['no sale', spent(['EGP', '1000']), sold(0, []), 'No sales in this period', null],
] as const) test(`${name}: the cost per sale is unavailable and says why`, async () => {
 stub([spend], [sales]);
 await render(figures());
 await expect.poll(() => tile('costPerSale').textContent).toContain(says);
 expect(value('costPerSale')).toBe('—');
 expect(tile('costPerSale').textContent).not.toMatch(/\d/);
 // The leads have no currency, so what one cost still shows.
 expect(tile('costPerLead').querySelector('.kpi__final')?.textContent).toBe('4.00');
 if (revenue) expect([...tile('revenue').querySelectorAll('.kpi__val')].map(node => node.textContent)).toEqual(revenue);
 if (name === 'no sale') expect([tile('sales'), tile('revenue')].map(node => node.querySelector('.kpi__final')?.textContent)).toEqual(['0', '0']);
});

test('a period before in another currency is said on the cost per sale', async () => {
 const read = sold();
 stub([spent(['EGP', '1000'])], [{ ...read, previous: { ...read.previous, sales: { state: 'read', at, count: 1, revenue: [{ currency: 'USD', value: '9' }] } } }]);
 await render(figures());
 await expect.poll(() => tile('costPerSale').textContent).toContain('Before: not in one currency · Dec 9 – Dec 15');
});

test('what a saved rule counts stays on the screen when the figures cannot be read again', async () => {
 stub([spent(['EGP', '1000'])], [sold(), null], [{ state: 'saved', days: 30, sales: 57, leads: 3 }]);
 const screen = await render(figures());
 await screen.getByRole('button', { name: 'What counts as a sale' }).click();
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.poll(() => tile('sales').textContent).toContain('Could not be read');
 await expect.element(screen.getByText('Saved. In the last 30 days this counts:')).toBeVisible();
});

test('the page says which rule is in use, a filter opening under its line; a Manager is given no way to change it', async () => {
 stub([spent(['EGP', '1000'])], [sold(40, [['EGP', '88000']], own)]);
 const screen = await render(figures(false));
 const line = screen.getByText('Orders by a filter, by invoice_ids.invoice_date');
 await expect.element(line).toBeVisible();
 await expect.element(screen.getByText(own.sales.filter)).not.toBeVisible();
 await line.click();
 await expect.element(screen.getByText(own.sales.filter)).toBeVisible();
 await expect.element(screen.getByText('Leads by a filter')).toBeVisible();
 expect(screen.getByRole('button', { name: /What counts/ }).elements()).toHaveLength(0);
});

for (const width of [390, 1440]) test(`an Administrator sets the rule, reads why Odoo refused one, then what it counts in the last 30 days (${width})`, async () => {
 await page.viewport(width, 900);
 const asked = stub([spent(['EGP', '1000'])], [sold(), sold(12, [['EGP', '9000']], { ...own, leads: null })],
  [{ state: 'refused', part: 'sales', why: 'odoo', said: 'Invalid field \'account.move.payment_stat\' in request' }, { state: 'refused', part: 'sales', why: 'not_date', field: 'invoice_ids' }, { state: 'saved', days: 30, sales: 57, leads: null }]);
 const screen = await render(figures());
 await screen.getByRole('button', { name: 'What counts as a sale' }).click();
 const dialog = screen.getByRole('dialog', { name: 'What counts' });
 await expect.element(dialog.getByRole('radio', { name: 'Every confirmed order, on its order date' })).toBeChecked();
 await expect.element(dialog.getByRole('radio', { name: 'Every lead, on the day it came in' })).toBeChecked();
 expect(dialog.getByRole('textbox').elements()).toHaveLength(0);
 await dialog.getByRole('radio', { name: 'Orders that match an Odoo filter' }).click();
 const filter = dialog.getByRole('textbox', { name: 'Filter' }), date = dialog.getByRole('textbox', { name: 'Date field an order counts on' });
 await expect.element(date).toHaveValue('date_order');
 await filter.fill(own.sales.filter); await date.fill('invoice_ids');
 const frame = document.querySelector('dialog')!;
 expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth + 1);
 if (width === 390) for (const box of [filter, date, dialog.getByRole('button', { name: 'Save' }), dialog.getByRole('link', { name: 'Filters to copy' })]) expect(box.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
 for (const row of dialog.getByRole('radio').elements()) expect(row.closest('label')!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
 const save = dialog.getByRole('button', { name: 'Save' });
 await save.click();
 await expect.element(dialog.getByRole('alert')).toHaveTextContent('Odoo did not accept this: Invalid field \'account.move.payment_stat\' in request');
 await expect.element(filter).toHaveAttribute('aria-invalid', 'true');
 await expect.element(filter).toHaveValue(own.sales.filter);
 await save.click();
 await expect.element(dialog.getByRole('alert')).toHaveTextContent('invoice_ids is not a date Odoo can filter by.');
 await expect.element(date).toHaveAttribute('aria-invalid', 'true');
 await date.fill('invoice_ids.invoice_date');
 await save.click();
 await expect.element(dialog.getByText('Saved. In the last 30 days this counts:')).toBeVisible();
 expect([...document.querySelectorAll('.rule-count dd')].map(node => node.textContent)).toEqual(['57', 'Could not be read']);
 await expect.element(dialog.getByRole('button', { name: 'Done' })).toHaveFocus();
 expect(asked.filter(([, body]) => body).at(-1)).toEqual(['/api/numbers/sales', { company: 'c1', sales: own.sales, leads: null, was: { sales: null, leads: null }, tz: browserZone() }]);
 // The figures are read again by the new rule, behind the dialog.
 await expect.poll(() => tile('sales').querySelector('.kpi__final')?.textContent).toBe('12');
 await dialog.getByRole('button', { name: 'Done' }).click();
 await expect.poll(() => document.querySelector('dialog')).toBeNull();
 await expect.element(screen.getByText('Orders by a filter, by invoice_ids.invoice_date')).toBeVisible();
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
});

test('a rule that is no filter shows what one looks like, and an Odoo that was not reached says nothing was saved', async () => {
 stub([spent(['EGP', '1000'])], [sold()], [{ state: 'refused', part: 'leads', why: 'not_filter' }, null]);
 const screen = await render(figures());
 await screen.getByRole('button', { name: 'What counts as a lead' }).click();
 await screen.getByRole('radio', { name: 'Leads that match an Odoo filter' }).click();
 await screen.getByRole('textbox', { name: 'Filter' }).fill('type is lead');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('This is not an Odoo filter. A filter looks like [["state", "=", "sale"]]');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Odoo could not be read, so nothing was saved. Try again.');
 await expect.element(screen.getByRole('textbox', { name: 'Filter' })).toHaveValue('type is lead');
});

// #4355
test('a rule another Administrator changed meanwhile is shown, not written over, and Save again puts this one in its place', async () => {
 const theirs = { sales: { filter: '[["state", "=", "done"]]', date: 'date_order' }, leads: null };
 const asked = stub([spent(['EGP', '1000'])], [sold()], [{ state: 'changed', rule: theirs }, { state: 'saved', days: 30, sales: 57, leads: 9 }, { state: 'saved', days: 30, sales: 57, leads: 9 }]);
 const screen = await render(figures());
 await screen.getByRole('button', { name: 'What counts as a sale' }).click();
 const dialog = screen.getByRole('dialog', { name: 'What counts' });
 await dialog.getByRole('radio', { name: 'Orders that match an Odoo filter' }).click();
 await dialog.getByRole('textbox', { name: 'Filter' }).fill(own.sales.filter);
 const save = dialog.getByRole('button', { name: 'Save' });
 await save.click();
 await expect.element(dialog.getByRole('alert')).toBeVisible();
 expect([...document.querySelectorAll('dialog [role=alert] p')].map(node => node.textContent)).toEqual(['Another person changed the rule since you opened it. Save again to put yours in its place. The rule now:',
  'Sales: [["state", "=", "done"]] · date_order', 'Leads: Every lead, on the day it came in']);
 await expect.element(dialog.getByRole('textbox', { name: 'Filter' })).toHaveValue(own.sales.filter);
 await save.click();
 await expect.element(dialog.getByText('Saved. In the last 30 days this counts:')).toBeVisible();
 await dialog.getByRole('button', { name: 'Change' }).click(); await save.click();
 await expect.element(dialog.getByText('Saved. In the last 30 days this counts:')).toBeVisible();
 const mine = { sales: { filter: own.sales.filter, date: 'date_order' }, leads: null };
 expect(asked.filter(([, body]) => body).map(([, body]) => (body as { was: unknown }).was)).toEqual([{ sales: null, leads: null }, theirs, mine]);
});
