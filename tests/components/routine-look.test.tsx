import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { RoutineRow } from '@/app/settings-routines';
import { fakeClock, untilDrawn } from './fake-clock';
import { openRows } from './open-rows';
import type { Routine, RoutineLook } from '@/lib/engine.mjs';
import areas from '@/lib/messages/areas/settings-routines.en.json';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #4204: "Only when something is new". The row says what a Routine looks at, when it last looked and the wake-ups it saved;
// "How it runs" reads what the App has and sends one choice, never a script.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'pq-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const routine = (look: RoutineLook | null): Routine => ({ id: 'abc123abc123', name: 'New sales', prompt: 'Say what is new', schedule: { kind: 'cron', expr: '0 * * * *', minutes: null, display: '0 * * * *' }, timezone: 'UTC', on: true,
 state: 'scheduled', nextRunAt: null, lastRunAt: null, lastStatus: null, lastCause: null, toTeamChat: false, model: null, skills: [], options: { repeat: { times: null, completed: 0 }, graceMinutes: null, catchUp: null, effort: null, toolsets: null, alsoTo: [], failuresTo: null, watchUrl: null, after: [], onEngineDisk: false }, look });
const held = (more: object = {}): RoutineLook => ({ state: 'found', source: 'odoo', kind: 'sale.order', name: 'Sales Order', filter: null, where: null, lookedAt: '2026-12-23T04:05:00.000Z', outcome: 'nothing', saved: 14, ranAt: null, ranAs: null, ...more });
const changed = vi.fn();
const row = (look: RoutineLook | null, canManage = true, more: Partial<Routine> = {}) => <ul className="gw"><RoutineRow t={(key, ...values) => words(key, values)} company="co" agent="a1" agentName="Lead" routine={{ ...routine(look), ...more }} canManage={canManage} now="2026-12-23T05:00:00.000Z" onChanged={changed}/></ul>;
const view = (look: RoutineLook | null, canManage = true) => render(row(look, canManage));
// The words as the screen has them, filled in as t() fills them.
const words = (key: string, values: unknown[]) => ((areas as Record<string, string>)[key] ?? key).replace(/\{(\d)\}/g, (_, at) => String(values[Number(at)]));

const kinds = [{ id: 'crm.lead', name: 'Lead' }, { id: 'sale.order', name: 'Sales Order' }];
const fields = [{ id: 'name', name: 'Reference', type: 'char', compares: ['contains', 'is'], options: [] }, { id: 'state', name: 'Status', type: 'selection', compares: ['is', 'not'], options: [{ id: 'sale', name: 'Sales Order' }] }];
const json = (body: object, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
function serve(app: { kinds?: () => Promise<Response>, save?: () => Promise<Response> } = {}) {
 const sent: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (init?.method === 'POST') { sent.push(JSON.parse(String(init.body))); return app.save?.() ?? json({ routine: routine(null), logged: true }); }
  if (url.includes('/looks')) return url.includes('kind=') ? json({ fields }) : app.kinds?.() ?? json({ kinds });
  return json({ models: [], skills: [], toolsets: [], targets: [], routines: [] });
 });
 return sent;
}
const open = async (look: RoutineLook | null) => { const screen = await view(look); await openRows(); await screen.getByRole('button', { name: 'How New sales runs' }).click(); return screen; };

test('the row says what it looks at, when it last looked and the wake-ups it saved, to any reader', async () => {
 serve();
 const screen = await view(held({ filter: { field: 'state', compare: 'is', value: 'sale' }, where: { field: 'Status', compare: 'is', value: 'Sales Order' } }), false);
 await openRows();
 await expect.element(screen.getByText('Only when something is new in Odoo: Sales Order where Status is Sales Order')).toBeVisible();
 await expect.element(screen.getByText(/^Last looked/)).toBeVisible();
 await expect.element(screen.getByText('Wake-ups saved: 14')).toBeVisible();
});
test('a look that failed is said, one that has not looked yet too, and a Routine without the choice says nothing of it', async () => {
 serve();
 // A failed look stays in sight on the closed row (#4465).
 const failed = await view(held({ outcome: 'failed' })); await expect.element(failed.getByText(/the look failed, so the Agent was told$/)).toBeVisible(); await failed.unmount();
 const fresh = await view(held({ lookedAt: null, outcome: null, saved: 0 })); await openRows(); await expect.element(fresh.getByText('Hasn\'t looked yet')).toBeVisible(); await fresh.unmount();
 const plain = await view(null); await expect.element(plain.getByText(/something is new/)).not.toBeInTheDocument();
});
test('a kind of record and a filter are chosen from what the App has, and sent as one choice', async () => {
 const sent = serve();
 const screen = await open(null);
 await screen.getByRole('checkbox', { name: 'Only when something is new' }).click();
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByText('Choose the kind of record to look at.')).toBeVisible();
 expect(sent).toEqual([]);
 await screen.getByRole('combobox', { name: 'Kind of record' }).selectOptions('sale.order');
 await screen.getByRole('combobox', { name: 'Only records where' }).selectOptions('state');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByText('Say what to compare it with.')).toBeVisible();
 await screen.getByRole('combobox', { name: 'With' }).selectOptions('sale');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.poll(() => sent).toEqual([{ company: 'co', agent: 'a1', action: 'look', routine: 'abc123abc123', look: { source: 'odoo', kind: 'sale.order', filter: { field: 'state', compare: 'is', value: 'sale' } } }]);
});
test('turned off it sends none, and a Save that changes nothing sends nothing', async () => {
 const sent = serve();
 const screen = await open(held());
 await screen.getByRole('button', { name: 'Save' }).click();
 await screen.getByRole('button', { name: 'How New sales runs' }).click();
 expect(sent).toEqual([]);
 await screen.getByRole('checkbox', { name: 'Only when something is new' }).click();
 // A page may be watched only once the look is off, so that goes first.
 await screen.getByRole('textbox', { name: 'Watch a web page' }).fill('https://example.com');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.poll(() => sent.map(one => [one.action, one.action === 'look' ? one.look : one.options])).toEqual([['look', null], ['options', { watchUrl: 'https://example.com' }]]);
});
test('an Agent without the App is told where to connect it, and an App that does not answer may be asked again', async () => {
 let answers = 0;
 serve({ kinds: () => ++answers === 1 ? json({ error: 'routineLookUnread' }, 502) : json({ error: 'routineLookNoApp' }, 409) });
 const screen = await open(null);
 await screen.getByRole('checkbox', { name: 'Only when something is new' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Odoo didn\'t answer. Try again');
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.element(screen.getByText('This Agent doesn\'t have the Odoo app. Connect it for this Agent on the Apps screen first.')).toBeVisible();
});
// #5031: a read that is never answered (a phone changed network, a computer slept) held "Reading what Odoo has…" for good.
test('an App\'s read that is never answered says so, once the server\'s own minute for the App is over, and may be asked again', async () => {
 let asked = 0;
 serve({ kinds: () => ++asked === 1 ? new Promise<Response>(() => {}) : json({ kinds }) });
 const screen = await open(null);
 fakeClock();
 await screen.getByRole('checkbox', { name: 'Only when something is new' }).click();
 const shown = (words: string) => document.body.textContent?.includes(words) ?? false;
 await untilDrawn(() => shown('Reading what Odoo has…'), 'the loading line');
 // The server gives the App up to a minute, so an answer a little after it is still taken.
 await vi.advanceTimersByTimeAsync(65_000);
 expect(shown('Reading what Odoo has…')).toBe(true);
 await vi.advanceTimersByTimeAsync(10_000);
 await untilDrawn(() => shown('Odoo didn\'t answer.'), 'the App that did not answer');
 expect(shown('Reading what Odoo has…')).toBe(false);
 await screen.getByRole('button', { name: 'Try again' }).click();
 await untilDrawn(() => shown('Sales Order (sale.order)'), 'what the App has');
 expect(asked).toBe(2);
});
test('a choice the App did not answer for stays in the form with why', async () => {
 serve({ save: () => json({ error: 'routineLookUnread' }, 502) });
 const screen = await open(null);
 await screen.getByRole('checkbox', { name: 'Only when something is new' }).click();
 await screen.getByRole('combobox', { name: 'Kind of record' }).selectOptions('crm.lead');
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByText(/^The app didn't answer, so/)).toBeVisible();
 await expect.element(screen.getByRole('combobox', { name: 'Kind of record' })).toHaveValue('crm.lead');
});
test('a Routine made to start after others while its form is open saves the rest, without the half-made look it now hides', async () => {
 const sent = serve();
 const screen = await open(null);
 await screen.getByRole('checkbox', { name: 'Only when something is new' }).click();
 await screen.rerender(row(null, true, { startsAfter: { state: 'found', sources: [], slept: false, ranAt: null, ranAs: null } }));
 await expect.element(screen.getByRole('checkbox', { name: 'Only when something is new' })).not.toBeInTheDocument();
 await screen.getByRole('combobox', { name: 'How hard it thinks' }).selectOptions('high');
 await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(sent.map(one => [one.action, one.options])).toEqual([['options', { effort: 'high' }]]));
});

test('a result that could not be sent is not said as a run that did not finish, and a Routine the Engine paused says so', async () => {
 const run = { lastRunAt: '2026-12-22T09:00:00.000Z', on: false, state: 'paused' as const };
 const screen = await render(row(null, false, { ...run, lastStatus: 'unsent' }));
 await expect.element(screen.getByText(/its result wasn’t sent/)).toBeVisible();
 expect(screen.getByText(/didn’t finish/).query()).toBeNull();
 await screen.rerender(row(null, false, { ...run, lastStatus: 'failed', lastCause: 'signIn', stopped: 'empty' }));
 await expect.element(screen.getByText('The Engine paused it: it has nothing to run.')).toBeVisible();
 expect(screen.getByRole('link', { name: /Providers/ }).query()).toBeNull();
 await screen.rerender(row(null, false, { ...run, lastStatus: 'failed', stopped: 'engine' }));
 await expect.element(screen.getByText('The Engine paused it by itself.')).toBeVisible();
});
