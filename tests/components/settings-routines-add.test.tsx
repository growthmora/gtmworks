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
// result on the task, and the toast says so.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'rs-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));
afterEach(() => { vi.unstubAllGlobals(); toast.mockClear(); });

const routine = (id: string, on: boolean): Routine => ({ id, name: `Task ${id}`, prompt: 'Write the weekly recap.', schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: null, on,
 state: on ? 'scheduled' : 'paused', nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, toTeamChat: false, model: null, skills: [] });
const agents: AgentRoutines[] = [{ agent: 'a1', name: 'Lead', connection: 'c-a1', main: true, state: 'found', routines: [routine('1', true)] }];
const view = (canManage: boolean) => render(<LanguageProvider language="en"><RoutinesSection company="co" state="found" agents={agents} canManage={canManage} now={new Date().toISOString()}/></LanguageProvider>);

// The four Roles as Settings offers Add: the Administrator and the Manager may turn the switch, so they get the choice.
// A Contributor and a Viewer get no add form at all, and so no choice.
for (const [role, offered] of [['owner', true], ['manager', true], ['contributor', false], ['viewer', false]] as const) {
 test(`the add form offers the team chat, checked, to a ${role}: ${offered}`, async () => {
  const screen = await view(roleAtLeast(role, 'manager'));
  const add = screen.getByRole('button', { name: 'Add a task' });
  if (!offered) { await expect.element(add).not.toBeInTheDocument(); return; }
  await add.click();
  await expect.element(screen.getByRole('checkbox', { name: 'Send the result to Lead’s team chat' })).toBeChecked();
 });
}

// The checked choice goes with the add; a Routine the server made without the chat answers its switch off, and the toast
// says the result stays with the task rather than claiming a delivery that is not there. A log write that failed too is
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
 await screen.getByRole('button', { name: 'Add a task' }).click();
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
 await expect.poll(() => toast.mock.calls).toEqual([['Added “Check the ads” — the team chat couldn’t be made, so its result stays with the task.']]);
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
 await expect.poll(() => toast.mock.calls).toEqual([['Added “Check the ads” — the team chat couldn’t be made, so its result stays with the task. The change wasn’t written in the log.']]);
});
