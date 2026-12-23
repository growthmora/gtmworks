import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { SpendTile } from '@/app/c/[slug]/numbers/spend';
import { browserZone } from '@/lib/time-zone.mjs';
import { useAppRead } from '@/app/c/[slug]/numbers/app-read';
import type { Period } from '@/lib/numbers.mjs';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import { motionEnded } from '../settled';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/log.css';
import '@/app/numbers.css';

// #4198: the spend's own tile, over its two routes: what each state says and offers, that a figure is never a zero it was
// not told, and the choosing of the ad accounts.
afterEach(() => { vi.unstubAllGlobals(); });
const read = (spend: { currency: string, value: string }[]): AdSpend => ({ state: 'read',
 current: { since: '2026-12-16', until: '2026-12-22', state: 'read', at: Date.now() / 1000, spend },
 previous: { since: '2026-12-09', until: '2026-12-15', state: 'read', at: Date.now() / 1000, spend: [{ currency: 'EGP', value: '900.00' }] } });
const egp = [{ currency: 'EGP', value: '1234.56' }];
const shop = { id: '1', name: 'متجر', business: 'Example', currency: 'EGP', usable: true, reason: null };
const other = { id: '2', name: 'Another business', business: '', currency: 'USD', usable: true, reason: null };
const closed = { id: '3', name: 'Old', business: '', currency: 'EGP', usable: false, reason: 'The account is closed.' };
/** Each ask's answer in turn, the last one again; `asked` holds what was asked. */
const stub = (spends: unknown[], accounts: unknown = { state: 'read', partial: false, picked: ['1'], accounts: [shop, other, closed] }, saved: unknown = { state: 'saved' }) => {
 const asked: [string, unknown?][] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  asked.push(init?.method === 'POST' ? [url, JSON.parse(String(init.body))] : [url]);
  const said = init?.method === 'POST' ? saved : url.startsWith('/api/numbers/accounts') ? accounts : spends.length > 1 ? spends.shift() : spends[0];
  return new Response(JSON.stringify(said ?? {}), { status: said ? 200 : 502, headers: { 'Content-Type': 'application/json' } });
 });
 return asked;
};
// The tile over its own route, as figures.tsx draws it.
const Spend = ({ period, owner }: { period: Period, owner: boolean }) => <SpendTile company="c1" period={period} owner={owner} spend={useAppRead<AdSpend>('/api/numbers/spend', 'c1', period)}/>;
const tile = (owner = true, period: '7' | '30' = '7') => <div className="gw"><main className="numbers-page"><div className="dash"><div className="dash__inner"><div className="kpis"><Spend period={period} owner={owner}/></div></div></div></main></div>;
const text = () => document.querySelector('.kpi[data-figure="spend"]')!.textContent!;

test('the spend shows with its app, its days, when it was read and the period before it, and a fresh reading can be asked for', async () => {
 const asked = stub([read(egp), read([{ currency: 'EGP', value: '1300.00' }])]);
 const screen = await render(tile());
 await expect.poll(() => document.querySelector('.kpi__final')?.textContent).toBe('1,235');
 await expect.element(screen.getByText('From Meta Ads · Dec 16 – Dec 22')).toBeVisible();
 await expect.element(screen.getByText('Before: EGP 900 · Dec 9 – Dec 15')).toBeVisible();
 expect(document.querySelector('.kpi__when')!.textContent).toMatch(/Today · /);
 await screen.getByRole('button', { name: 'Read again' }).click();
 await expect.poll(() => document.querySelector('.kpi__final')?.textContent).toBe('1,300');
 // Each ask names the browser's time zone, whose days are the Company's while its main Agent has none set (#4341).
 const tz = `&tz=${encodeURIComponent(browserZone()!)}`;
 expect(asked).toEqual([[`/api/numbers/spend?company=c1&period=7${tz}`], [`/api/numbers/spend?company=c1&period=7&fresh=1${tz}`]]);
});

test('with no account picked an Administrator is asked to choose them, a Manager is told who does, and no spend shows', async () => {
 stub([{ state: 'pick' }]);
 const screen = await render(tile());
 await expect.element(screen.getByRole('button', { name: 'Choose ad accounts' })).toBeVisible();
 expect(text()).not.toMatch(/\d/);
 await screen.unmount();
 const manager = await render(tile(false));
 await expect.element(manager.getByText('An Administrator chooses the ad accounts first.')).toBeVisible();
 expect(manager.getByRole('button').elements()).toHaveLength(0);
 expect(text()).not.toMatch(/\d/);
});

test('what could not be read says so, never 0, and is tried again', async () => {
 const half = read(egp) as Extract<AdSpend, { state: 'read' }>;
 const asked = stub([null, { ...half, current: { since: half.current.since, until: half.current.until, state: 'unread' } }, { ...half, previous: { since: '2026-12-09', until: '2026-12-15', state: 'unread' } }, half]);
 const screen = await render(tile());
 const again = screen.getByRole('button', { name: 'Try again' });
 await expect.element(screen.getByText('Could not be read')).toBeVisible();
 expect(text()).not.toMatch(/\d/);
 await again.click();
 await expect.poll(() => asked.length).toBe(2);
 await expect.element(screen.getByText('From Meta Ads · Dec 16 – Dec 22')).toBeVisible();
 await expect.element(screen.getByText('Could not be read')).toBeVisible();
 expect(document.querySelector('.kpi__final')).toBeNull();
 // The period before was read, so it still shows.
 await expect.element(screen.getByText('Before: EGP 900 · Dec 9 – Dec 15')).toBeVisible();
 await again.click();
 await expect.element(screen.getByText('Before: could not be read · Dec 9 – Dec 15')).toBeVisible();
 await again.click();
 await expect.element(screen.getByText('Before: EGP 900 · Dec 9 – Dec 15')).toBeVisible();
 // A kept half is not asked of the App again: only a reading that was whole is asked fresh.
 expect(asked.every(([url]) => !url.includes('fresh'))).toBe(true);
});

test('nothing spent is 0 with its currency, a small spend keeps its cents, and two currencies are two amounts', async () => {
 stub([read([{ currency: 'EGP', value: '0' }])]);
 const none = await render(tile());
 await expect.poll(() => document.querySelector('.kpi__val')?.textContent).toMatch(/^EGP.*0$/);
 await none.unmount();
 stub([read([{ currency: 'EGP', value: '1234.56' }, { currency: 'USD', value: '0.40' }])]);
 await render(tile());
 await expect.poll(() => [...document.querySelectorAll('.kpi__val')].map(node => node.textContent)).toEqual(['EGP1,235', 'USD0.40']);
});

test('no app says no connected app reports it', async () => {
 stub([{ state: 'no_app' }]);
 const screen = await render(tile());
 await expect.element(screen.getByText('No connected app reports this')).toBeVisible();
 expect(screen.getByRole('button').elements()).toHaveLength(0);
});

for (const width of [390, 1440]) test(`an Administrator picks the accounts that count, by keyboard too, and the spend is read again (${width})`, async () => {
 await page.viewport(width, 900);
 const asked = stub([{ state: 'pick' }, read(egp)], { state: 'read', partial: false, picked: [], accounts: [shop, other, closed] });
 const screen = await render(tile());
 await screen.getByRole('button', { name: 'Choose ad accounts' }).click();
 const dialog = screen.getByRole('dialog', { name: 'Ad accounts' });
 const box = dialog.getByRole('checkbox', { name: /متجر/ });
 await expect.element(box).not.toBeChecked();
 await expect.element(dialog.getByRole('checkbox', { name: /Old/ })).toBeDisabled();
 await expect.element(dialog.getByText('Can’t be read: The account is closed.')).toBeVisible();
 // Measured at rest: while the dialog rises into place a box reads a hair under its size (#4362).
 await motionEnded(dialog.element(), 'the ad accounts dialog');
 const row = document.querySelector('.ad-row')!.getBoundingClientRect(), frame = document.querySelector('dialog')!.getBoundingClientRect();
 expect(row.height).toBeGreaterThanOrEqual(44);
 expect(row.right).toBeLessThanOrEqual(frame.right);
 (box.element() as HTMLElement).focus();
 (box.element() as HTMLInputElement).click();
 await expect.element(box).toBeChecked();
 await dialog.getByRole('button', { name: 'Save' }).click();
 await expect.poll(() => document.querySelector('.kpi__final')?.textContent).toBe('1,235');
 await expect.poll(() => document.querySelector('dialog')).toBeNull();
 expect(asked.find(([, body]) => body)).toEqual(['/api/numbers/accounts', { company: 'c1', accounts: ['1'], was: [] }]);
 // They can be changed later from the tile.
 await expect.element(screen.getByRole('button', { name: 'Ad accounts' })).toBeVisible();
 expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
});

test('a refused save keeps the choice open and says so', async () => {
 stub([{ state: 'pick' }], undefined, { state: 'unread' });
 const screen = await render(tile());
 await screen.getByRole('button', { name: 'Choose ad accounts' }).click();
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByText('The accounts were not saved. Try again.')).toBeVisible();
 await expect.element(screen.getByRole('checkbox', { name: /متجر/ })).toBeChecked();
});

test('an account picked before that no sign-in lists stays ticked until it is taken off, and a sign-in not read is said', async () => {
 const asked = stub([{ state: 'pick' }], { state: 'read', partial: true, picked: ['1', '3'], accounts: [shop, other, closed] });
 const screen = await render(tile());
 await screen.getByRole('button', { name: 'Choose ad accounts' }).click();
 const old = screen.getByRole('checkbox', { name: /Old/ });
 await expect.element(old).toBeChecked();
 await expect.element(old).toBeEnabled();
 await expect.element(screen.getByText(/One Agent’s Meta Ads sign-in could not be read/)).toBeVisible();
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.poll(() => asked.find(([, body]) => body)?.[1]).toEqual({ company: 'c1', accounts: ['1', '3'], was: ['1', '3'] });
});

test('a choice saved while the dialog was being closed still reads the spend again', async () => {
 let answer = () => {};
 const held = new Promise<void>(resolve => { answer = resolve; });
 let saves = 0;
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') { await held; saves++; return Response.json({ state: 'saved' }); }
  return Response.json(url.startsWith('/api/numbers/accounts') ? { state: 'read', partial: false, picked: ['1'], accounts: [shop] } : saves ? read(egp) : { state: 'pick' });
 });
 const screen = await render(tile());
 await screen.getByRole('button', { name: 'Choose ad accounts' }).click();
 await screen.getByRole('button', { name: 'Save' }).click();
 await screen.getByRole('button', { name: 'Cancel' }).click();
 await expect.poll(() => document.querySelector('dialog')).toBeNull();
 answer();
 await expect.poll(() => document.querySelector('.kpi__final')?.textContent).toBe('1,235');
});
