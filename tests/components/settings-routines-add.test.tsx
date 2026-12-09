import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { LanguageProvider } from '@/lib/i18n-client';
import { RoutinesSection } from '@/app/settings-routines';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import type { AgentRoutines } from '@/lib/agent-routines.mjs';
import type { Routine } from '@/lib/engine.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #1824: the add form asks where the result arrives, as Hermes Desktop's job form does. The one checkbox is the per-Routine
// switch's own setting, shown to whoever may turn that switch and checked by default; a chat that cannot be made leaves the
// result on the routine, and the toast says so. #1782: the row just added is found at once, marked and focused.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'rs-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); toast.mockClear(); });

const routine = (id: string, on: boolean): Routine => ({ id, name: `Routine ${id}`, prompt: 'Write the weekly recap.', schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: null, on,
 state: on ? 'scheduled' : 'paused', nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, toTeamChat: false, model: null, skills: [] });
const agents: AgentRoutines[] = [{ agent: 'a1', name: 'Lead', connection: 'c-a1', main: true, state: 'found', routines: [routine('1', true)] }];
const view = (canManage: boolean) => render(<LanguageProvider language="en"><RoutinesSection company="co" state="found" agents={agents} canManage={canManage} now={new Date().toISOString()}/></LanguageProvider>);

// The four Roles as Settings offers Add: the Administrator and the Manager may turn the switch, so they get the choice.
// A Contributor and a Viewer get no add form at all, and so no choice.
for (const [role, offered] of [['owner', true], ['manager', true], ['contributor', false], ['viewer', false]] as const) {
 test(`the add form offers the team chat, checked, to a ${role}: ${offered}`, async () => {
  const screen = await view(roleAtLeast(role, 'manager'));
  const add = screen.getByRole('button', { name: 'Add a routine' });
  if (!offered) { await expect.element(add).not.toBeInTheDocument(); return; }
  await add.click();
  await expect.element(screen.getByRole('checkbox', { name: 'Send the result to Lead’s team chat' })).toBeChecked();
 });
}

// The checked choice goes with the add; a Routine the server made without the chat answers its switch off, and the toast
// says the result stays with the routine rather than claiming a delivery that is not there. A log write that failed too is
// said in that same toast, since one toast replaces another.
function serve(toTeamChat: boolean, logged = true) {
 const sent: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
  sent.push(JSON.parse(String(init.body)));
  return Promise.resolve(new Response(JSON.stringify({ routine: { ...routine('new', true), toTeamChat }, logged }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
 });
 return sent;
}
async function addTask(screen: Awaited<ReturnType<typeof view>>, what: string, clear = false) {
 await screen.getByRole('button', { name: 'Add a routine' }).click();
 const box = screen.getByRole('checkbox', { name: 'Send the result to Lead’s team chat' });
 await expect.element(box).toBeChecked();
 if (clear) await box.click();
 await screen.getByLabelText('What to do').fill(what);
 await screen.getByRole('button', { name: 'Add', exact: true }).click();
}

test('the choice is checked by default and sent with the add; a chat that could not be made is said in the toast', async () => {
 const sent = serve(false);
 const screen = await view(true);
 await addTask(screen, 'Check the ads');
 await expect.poll(() => toast.mock.calls).toEqual([['Added “Check the ads” — the team chat couldn’t be made, so its result stays with the routine.']]);
 expect(sent[0]).toMatchObject({ action: 'create', prompt: 'Check the ads', toTeamChat: true });
});

test('a cleared choice is sent as local, and the add is toasted as before', async () => {
 const sent = serve(false);
 const screen = await view(true);
 await addTask(screen, 'Check the ads', true);
 await expect.poll(() => toast.mock.calls).toEqual([['Added “Check the ads”']]);
 expect(sent[0]).toMatchObject({ action: 'create', prompt: 'Check the ads', toTeamChat: false });
});

test('a chat that could not be made and a log write that failed read as one toast, neither hiding the other', async () => {
 serve(false, false);
 const screen = await view(true);
 await addTask(screen, 'Check the ads');
 await expect.poll(() => toast.mock.calls).toEqual([['Added “Check the ads” — the team chat couldn’t be made, so its result stays with the routine. The change wasn’t written in the log.']]);
});

// #1782: the list is grouped by Agent, so a Routine added to one far down the page would otherwise be a scroll and a search
// away. Once the page is read again with the new row, the row is brought into view, marked with the one flash and its switch
// takes the focus; the mark starts then, not when the answer came, so a slow read cannot eat it.
const grouped = (): AgentRoutines[] => [
 { ...agents[0], routines: Array.from({ length: 12 }, (_, index) => routine(`l${index}`, true)) } as AgentRoutines,
 { agent: 'a2', name: 'Ads', connection: 'c-a2', main: false, state: 'found', routines: [routine('a-1', true)] },
];
const drawn = (list: AgentRoutines[]) => render(<LanguageProvider language="en"><RoutinesSection company="co" state="found" agents={list} canManage now={new Date().toISOString()}/></LanguageProvider>);
async function addToAds(screen: Awaited<ReturnType<typeof drawn>>) {
 await screen.getByRole('button', { name: 'Add a routine' }).last().click();
 await screen.getByLabelText('What to do').fill('Check the ads');
 await screen.getByRole('button', { name: 'Add', exact: true }).click();
 await expect.poll(() => toast.mock.calls.length).toBe(1);
 await expect.element(screen.getByLabelText('What to do')).not.toBeInTheDocument();
}
const withNew = (list: AgentRoutines[]): AgentRoutines[] => [list[0], { ...list[1], routines: [...list[1].routines!, routine('new', true)] } as AgentRoutines];

test('a routine added to an Agent far down the list is brought into view, marked and focused', async () => {
 serve(true);
 const list = grouped();
 const screen = await drawn(list);
 await addToAds(screen);
 const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
 await screen.rerender(<LanguageProvider language="en"><RoutinesSection company="co" state="found" agents={withNew(list)} canManage now={new Date().toISOString()}/></LanguageProvider>);
 await expect.poll(() => scroll.mock.calls.length).toBe(1);
 expect(scroll.mock.calls[0][0]).toMatchObject({ block: 'nearest', behavior: 'smooth' });
 const row = document.querySelector<HTMLElement>('.rt-row[data-rt="new"]')!;
 await expect.poll(() => row.classList.contains('is-flash')).toBe(true);
 await expect.element(screen.getByRole('switch', { name: 'Routine new', exact: true })).toHaveFocus();
 expect(document.activeElement).toBe(row.querySelector(':scope > .switch'));
 await expect.poll(() => row.classList.contains('is-flash'), { timeout: 4000 }).toBe(false);
});

test('with reduced motion the new row is scrolled to at once', async () => {
 vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }));
 serve(true);
 const list = grouped();
 const screen = await drawn(list);
 await addToAds(screen);
 const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
 await screen.rerender(<LanguageProvider language="en"><RoutinesSection company="co" state="found" agents={withNew(list)} canManage now={new Date().toISOString()}/></LanguageProvider>);
 await expect.poll(() => scroll.mock.calls.length).toBe(1);
 expect(scroll.mock.calls[0][0]).toMatchObject({ behavior: 'auto' });
});

// A read that fails after a successful add must not leave the page with no control under the keyboard: Add keeps the
// focus while the row is missing, and only the drawn row takes it away.
test('when the new row does not arrive, Add keeps the focus', async () => {
 serve(true);
 const list: AgentRoutines[] = [...grouped(), { agent: 'a3', name: 'SEO', connection: 'c-a3', main: false, state: 'found', routines: [] }];
 const screen = await drawn(list);
 await addToAds(screen);
 await expect.poll(() => document.activeElement?.id).toBe('rt-add-a2');
});
