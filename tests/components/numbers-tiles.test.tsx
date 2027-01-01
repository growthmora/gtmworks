import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { NumbersTiles } from '@/app/c/[slug]/numbers/tiles';
import { changed, layoutOf, numbersTiles, type KeptLayout, type TilesChange } from '@/lib/numbers-tiles.mjs';
import { motionEnded } from '../settled';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/log.css';
import '@/app/numbers.css';

// #4202: the tiles of Numbers added, taken off and ordered, over the page's own routes. The layout's route is stood in for by one
// that makes each change on what it keeps, as the real one does (tests/numbers-tiles.test.mjs).
vi.mock('next/navigation', () => ({ usePathname: () => '/c/pq-learning/numbers', useRouter: () => ({ push: vi.fn(), refresh: () => { said.push('read again'); }, replace: vi.fn(), prefetch: vi.fn() }) }));
const said = vi.hoisted(() => [] as string[]);
vi.mock('@/app/toast', () => ({ toast: (text: string) => { said.push(text); } }));
afterEach(() => { vi.unstubAllGlobals(); said.length = 0; });
const day = { since: '2026-12-16', until: '2026-12-22' }, before = { since: '2026-12-09', until: '2026-12-15' };
let companies = 0;
const numbers = async ({ apps = true, fails = false, held }: { apps?: boolean, fails?: boolean, held?: Promise<void> } = {}) => {
 const company = `c${++companies}`, at = Math.floor(Date.now() / 1000), asked: string[] = [], changes: TilesChange[] = [];
 const kept: { now: KeptLayout } = { now: { ...layoutOf(), revision: 0 } };
 const chart = { state: 'read', at, series: [{ unit: null, total: 4, days: [4, 0, 0, 0, 0, 0, 0], channels: [{ name: 'Facebook', value: 4 }] }] };
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  asked.push(url.split('?')[0]);
  if (url === '/api/numbers/layout') {
   if (fails) return Response.json({ error: 'numbersNotSaved' }, { status: 503 });
   const { change } = JSON.parse(String(init!.body)); changes.push(change);
   if (changes.length === 1) await held;
   kept.now = { ...changed(kept.now, change), revision: kept.now.revision + 1 };
   return Response.json({ state: 'kept', ...kept.now });
  }
  if (!apps) return Response.json({ state: 'no_app' });
  if (url.includes('/charts')) return Response.json(url.includes('of=spend') ? { state: 'read', ...day, spend: chart } : { state: 'read', ...day, leads: chart, sales: chart });
  if (url.includes('/spend')) return Response.json({ state: 'read', current: { ...day, state: 'read', at, spend: [{ currency: 'EGP', value: '4' }] }, previous: { ...before, state: 'unread' } });
  if (url.includes('/sales')) return Response.json({ state: 'read', rule: { sales: null, leads: null }, previous: { ...before, sales: { state: 'unread' }, leads: { state: 'unread' } },
   current: { ...day, sales: { state: 'read', at, count: 4, revenue: [{ currency: 'EGP', value: '600' }] }, leads: { state: 'read', at, count: 4 } } });
  return Response.json({ state: 'unread' });
 });
 const drawn = kept.now, tree = (from: KeptLayout, person = 'omar') => <div className="gw"><main className="numbers-page"><div className="dash">
  <NumbersTiles company={company} person={person} period="7" owner drawn={from} noApp={<p>No app reports figures here yet</p>}><section className="panel after">The Agents’ work</section></NumbersTiles></div></main></div>;
 const screen = await render(tree(drawn));
 return { screen, asked, changes, kept, drawn, tree };
};
const first = [...numbersTiles] as string[];
const tiles = () => [...document.querySelectorAll('[data-tile]')].map(tile => tile.getAttribute('data-tile'));
const rows = () => [...document.querySelectorAll('[data-row]')].map(row => row.getAttribute('data-row'));
const box = (tile: string) => document.querySelector(`[data-tile="${tile}"]`)!.getBoundingClientRect();
const without = (...gone: string[]) => first.filter(tile => !gone.includes(tile));

test('the first layout is the page as it was: four figures in a row, two under them, then the charts by day, by channel and the campaigns, and the Saved figures after them', async () => {
 await page.viewport(1440, 900);
 const { screen } = await numbers();
 await expect.element(screen.getByRole('heading', { name: 'Campaigns' })).toBeVisible();
 expect(tiles()).toEqual(first);
 const lines = Map.groupBy(first, tile => Math.round(box(tile).top));
 expect([...lines.values()]).toEqual([['spend', 'leads', 'sales', 'costPerSale'], ['revenue', 'costPerLead'], ['days'], ['channels'], ['campaigns']]);
 expect(Math.round(box('costPerLead').right)).toBe(Math.round(box('costPerSale').right));
 // The figures stand 12px apart and the panels 16px, as the page's other parts do.
 expect(Math.round(box('revenue').top - box('spend').bottom)).toBe(12);
 const after = document.querySelector('.after')!.getBoundingClientRect(), saved = document.querySelector('[aria-labelledby="h-saved"]')!.getBoundingClientRect();
 expect([box('days').top - box('revenue').bottom, box('channels').top - box('days').bottom, box('campaigns').top - box('channels').bottom, saved.top - box('campaigns').bottom, after.top - saved.bottom].map(Math.round)).toEqual([16, 16, 16, 16, 16]);
});

test('a tile is taken off, put back and moved by keyboard alone, and Reset tiles brings the first layout back', async () => {
 await page.viewport(1440, 900);
 const { screen, changes } = await numbers();
 const edit = screen.getByRole('button', { name: 'Edit tiles' }); (edit.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 const dialog = screen.getByRole('dialog', { name: 'Tiles on Numbers' });
 await expect.element(dialog).toBeVisible();
 expect(dialog.getByRole('checkbox').elements()).toHaveLength(9);
 (dialog.getByRole('checkbox', { name: 'Show Revenue' }).element() as HTMLElement).focus();
 await userEvent.keyboard(' ');
 await expect.poll(tiles).toEqual(without('revenue'));
 // Off the page it keeps its row, so it goes back where it was.
 expect(rows()).toEqual(first);
 await userEvent.keyboard(' ');
 await expect.poll(tiles).toEqual(first);
 const up = dialog.getByRole('button', { name: 'Move Leads up' }); (up.element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(tiles).toEqual(['leads', 'spend', ...without('leads', 'spend')]);
 await expect.element(dialog.getByText('Leads moved to place 1 of 9')).toBeInTheDocument();
 // At the top the button goes no further and keeps the keyboard's place.
 expect(document.activeElement).toBe(up.element());
 await userEvent.keyboard('{Enter}');
 expect(document.activeElement).toBe(up.element());
 await dialog.getByRole('button', { name: 'Move Leads down' }).click();
 await expect.poll(tiles).toEqual(first);
 await dialog.getByRole('checkbox', { name: 'Show Campaigns' }).click();
 await dialog.getByRole('button', { name: 'Reset tiles' }).click();
 await expect.poll(tiles).toEqual(first);
 await expect.poll(() => changes).toEqual([{ tile: 'revenue', shown: false }, { tile: 'revenue', shown: true }, { tile: 'leads', before: 'spend' }, { tile: 'leads', before: 'sales' }, { tile: 'campaigns', shown: false }, { reset: true }]);
 expect(said).toEqual(['The tiles are back to the first layout']);
});

test('a row dragged with the pointer takes the place of the one it is dropped on', async () => {
 await page.viewport(1440, 900);
 const { screen, changes } = await numbers();
 await screen.getByRole('button', { name: 'Edit tiles' }).click();
 const row = (tile: string) => page.elementLocator(document.querySelector(`[data-row="${tile}"]`)!);
 await expect.element(row('campaigns')).toBeVisible();
 await userEvent.dragAndDrop(row('campaigns'), row('leads'));
 await expect.poll(rows).toEqual(['spend', 'campaigns', ...without('spend', 'campaigns')]);
 await userEvent.dragAndDrop(row('spend'), row('sales'));
 await expect.poll(rows).toEqual(['campaigns', 'leads', 'sales', 'spend', ...without('campaigns', 'leads', 'sales', 'spend')]);
 expect(changes).toEqual([{ tile: 'campaigns', before: 'leads' }, { tile: 'spend', before: 'costPerSale' }]);
});

test('on a phone every control of the dialog can be tapped, and a tap moves a tile and takes one off', async () => {
 await page.viewport(390, 844);
 const { screen } = await numbers();
 const edit = screen.getByRole('button', { name: 'Edit tiles' });
 expect(edit.element().getBoundingClientRect().right).toBeLessThanOrEqual(390);
 await edit.click();
 const dialog = screen.getByRole('dialog', { name: 'Tiles on Numbers' });
 await expect.element(dialog).toBeVisible();
 // While the dialog rises into place a 44px button reads a hair under 44 (#4362), so it is measured at rest.
 await motionEnded(dialog.element(), 'the tiles dialog');
 expect([document.querySelectorAll('[data-row]').length, document.querySelectorAll('.sbc-moves button').length]).toEqual([9, 18]);
 for (const row of document.querySelectorAll('[data-row]')) expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
 for (const button of document.querySelectorAll('.sbc-moves button')) { const { width, height } = button.getBoundingClientRect(); expect(Math.min(width, height)).toBeGreaterThanOrEqual(44); }
 expect(dialog.element().scrollWidth).toBeLessThanOrEqual(390);
 await dialog.getByRole('button', { name: 'Move Spend down' }).click();
 await dialog.getByText('By channel', { exact: true }).click();
 await expect.poll(tiles).toEqual(['leads', 'spend', ...without('leads', 'spend', 'channels')]);
});

test('a tile off the page leaves no hole, and with every panel off the charts and the campaigns are not asked for', async () => {
 await page.viewport(1440, 900);
 const { screen, asked, kept, drawn, tree } = await numbers();
 await screen.rerender(tree({ order: ['days', ...without('days')] as KeptLayout['order'], hidden: ['revenue', 'campaigns'], revision: 1 }));
 await expect.poll(tiles).toEqual(['days', 'spend', 'leads', 'sales', 'costPerSale', 'costPerLead', 'channels']);
 const right = Math.round(box('days').right);
 expect([box('sales'), box('costPerLead')].map(one => Math.round(one.right))).toEqual([right, right]);
 expect(box('days').top).toBeLessThan(box('spend').top);
 const { order } = drawn; asked.length = 0;
 kept.now = { order, hidden: ['days', 'channels', 'campaigns'], revision: 2 };
 await screen.unmount();
 const again = await render(tree(kept.now));
 await expect.element(again.getByText('EGP').first()).toBeVisible();
 expect(new Set(asked)).toEqual(new Set(['/api/numbers/spend', '/api/numbers/sales', '/api/numbers/figures']));
});

test('another person\'s change made meanwhile is drawn with one\'s own, and it says so', async () => {
 const { screen, kept } = await numbers();
 await screen.getByRole('button', { name: 'Edit tiles' }).click();
 kept.now = { ...changed(kept.now, { tile: 'campaigns', before: 'spend' }), revision: 1 };
 await screen.getByRole('checkbox', { name: 'Show Leads' }).click();
 await expect.poll(tiles).toEqual(['campaigns', ...without('campaigns', 'leads')]);
 await expect.poll(rows).toEqual(['campaigns', ...without('campaigns')]);
 expect(said).toEqual(['Someone else changed the tiles too. This is the page now.']);
});

test('a page the browser kept from before the change is drawn with the change', async () => {
 const { screen, drawn, tree } = await numbers();
 await screen.getByRole('button', { name: 'Edit tiles' }).click();
 await screen.getByRole('checkbox', { name: 'Show Leads' }).click();
 await screen.getByRole('button', { name: 'Done' }).click();
 await expect.poll(tiles).toEqual(without('leads'));
 await screen.unmount(); await render(tree(drawn));
 expect(tiles()).toEqual(without('leads'));
});

// CodeRabbit on #4333: a change of period draws the page anew, from a layout read before the change on its way is kept.
test('a change still on its way when the period changes is drawn on the new page, and one made there waits for it', async () => {
 let letGo = () => {};
 const { screen, changes, drawn, tree } = await numbers({ held: new Promise<void>(resolve => { letGo = resolve; }) });
 await screen.getByRole('button', { name: 'Edit tiles' }).click();
 await screen.getByRole('checkbox', { name: 'Show Leads' }).click();
 await expect.poll(() => changes.length).toBe(1);
 await screen.unmount(); const next = await render(tree(drawn));
 expect(tiles()).toEqual(without('leads'));
 await next.getByRole('button', { name: 'Edit tiles' }).click();
 await next.getByRole('checkbox', { name: 'Show Sales' }).click();
 await expect.poll(tiles).toEqual(without('leads', 'sales'));
 expect(changes).toHaveLength(1);
 letGo();
 await expect.poll(() => changes).toEqual([{ tile: 'leads', shown: false }, { tile: 'sales', shown: false }]);
 await next.unmount(); await render(tree(drawn));
 await expect.poll(tiles).toEqual(without('leads', 'sales'));
 expect(said).toEqual([]);
});

test('a change still on its way is not drawn for another person who signs in, whose own does not wait for it', async () => {
 let letGo = () => {};
 const { screen, changes, drawn, tree } = await numbers({ held: new Promise<void>(resolve => { letGo = resolve; }) });
 await screen.getByRole('button', { name: 'Edit tiles' }).click();
 await screen.getByRole('checkbox', { name: 'Show Leads' }).click();
 await expect.poll(() => changes.length).toBe(1);
 await screen.unmount(); const next = await render(tree(drawn, 'sara'));
 expect(tiles()).toEqual(first);
 await next.getByRole('button', { name: 'Edit tiles' }).click();
 await next.getByRole('checkbox', { name: 'Show Sales' }).click();
 await expect.poll(() => changes.length).toBe(2);
 // Omar's is kept after Sara's, so theirs is the one told of another person.
 letGo();
 await expect.poll(() => said).toEqual(['Someone else changed the tiles too. This is the page now.']);
});

test('a change that was not kept goes back', async () => {
 const { screen } = await numbers({ fails: true });
 await screen.getByRole('button', { name: 'Edit tiles' }).click();
 await screen.getByRole('checkbox', { name: 'Show Leads' }).click();
 await expect.poll(tiles).toEqual(first);
 await expect.element(screen.getByRole('checkbox', { name: 'Show Leads' })).toBeChecked();
 expect(said).toEqual(['Your change may not be saved. Check the tiles, then try again.', 'read again']);
});

test('with no app the empty state stands once, where the first panel is, and every tile can be off', async () => {
 const { screen, kept, tree } = await numbers({ apps: false });
 await expect.element(screen.getByText('No app reports figures here yet')).toBeVisible();
 expect(document.querySelector('[data-tile="days"]')!.textContent).toBe('No app reports figures here yet');
 await screen.rerender(tree({ order: kept.now.order, hidden: ['days'], revision: 1 }));
 await expect.poll(() => document.querySelector('[data-tile="channels"]')!.textContent).toBe('No app reports figures here yet');
 await screen.rerender(tree({ order: kept.now.order, hidden: [...numbersTiles], revision: 2 }));
 await expect.poll(tiles).toEqual([]);
 await expect.element(screen.getByRole('button', { name: 'Edit tiles' })).toBeVisible();
});
