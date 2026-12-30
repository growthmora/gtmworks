import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
import { BoardCardBody } from '@/app/board-card';
import { AppsContext } from '@/app/apps-sheet-open';
import { AgentNeeds } from '@/app/agent-usage';
import { RoutineRow } from '@/app/settings-routines';
import { RoutineRun, type RoutineRunData } from '@/app/c/[slug]/routines/[agent]/runs/[session]/routine-run';
import { LooksProvider } from '@/lib/agent-looks-client';
import { i18n } from '@/lib/i18n.mjs';
import type { BoardCard } from '@/app/board-read';
import type { CompanyCard } from '@/lib/company-card.mjs';
import type { Routine } from '@/lib/engine.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #5382: work the Company's model account stopped says why in every place that shows it, with the way to where it is put right: the
// link to Providers for an Administrator, whom to ask for anybody else.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/copperleaf-coffee/work/kanban', useParams: () => ({ slug: 'copperleaf-coffee' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const company = '10000000-0000-0000-0000-000000000001';
const Seen = ({ owner, children }: { owner: boolean, children: ReactNode }) => <AppsContext.Provider value={{ company, person: 'p-1', slug: 'copperleaf-coffee', owner, open: vi.fn() }}>
 <LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">{children}</div></LooksProvider></AppsContext.Provider>;
const providers = '/c/copperleaf-coffee/settings?section=models';
const ask = 'Ask an Administrator of the company to check it in Settings.';

let made = 0;
async function taskWindow(change: Partial<CompanyCard>, { owner = true, writer = true } = {}) {
 const card: CompanyCard = { id: `t_${String(5300 + ++made).padStart(8, '0')}`, title: 'Holiday gift guide', column: 'ready', archived: false, symbol: null, agent: { id: 'a1', name: 'Ads' }, question: null, limit: null, cause: null, line: null, madeBy: null,
  createdAt: null, completedAt: null, description: '', summary: null, latest: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
  modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [], review: null, activity: [], steps: [], runs: [], files: [], ...change };
 vi.stubGlobal('fetch', async (url: string) => url.split('?')[0] === '/api/board/card' ? Response.json({ card }) : Response.json({}, { status: 404 }));
 return render(<Seen owner={owner}><CardWindow company={company} id={card.id} me="p1" seen={null} writer={writer} cardHref={id => `#${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/></Seen>);
}

test('a stopped Task says why and links to Providers beside Continue, or whom to ask', async () => {
 const screen = await taskWindow({ column: 'blocked', symbol: { kind: 'failed' }, cause: 'signIn', failures: 1 });
 const call = screen.getByRole('region', { name: 'Stopped after it failed' });
 await expect.element(call).toMatchTextContent('It failed and stopped. The provider refused the sign-in or the key. Check the agent’s model in Providers');
 await expect.element(call.getByRole('link', { name: 'Check the agent’s model in Providers' })).toHaveAttribute('href', providers);
 await expect.element(call.getByRole('button', { name: 'Continue' })).toBeVisible();
 expect(screen.getByRole('textbox', { name: 'Your answer' }).query()).toBeNull();
 await screen.unmount();
 const member = await taskWindow({ column: 'blocked', symbol: { kind: 'failed' }, cause: 'credit', failures: 1 }, { owner: false });
 await expect.element(member.getByRole('region', { name: 'Stopped after it failed' })).toMatchTextContent(`It failed and stopped. The company’s account with the model provider has no credit left. ${ask}`);
 expect(member.getByRole('link', { name: /Providers/ }).query()).toBeNull();
 await member.unmount();
 // A cause no provider has a part in leads nowhere.
 const own = await taskWindow({ column: 'blocked', symbol: { kind: 'failed' }, cause: 'time', failures: 2 });
 await expect.element(own.getByRole('region', { name: 'Stopped after it failed' })).toMatchTextContent('It failed and stopped. It ran out of time.');
 expect(own.getByRole('link', { name: /Providers/ }).query()).toBeNull();
});

test('a Task the provider holds back says why and that it goes on by itself, for a Viewer too, with nothing to press but the link', async () => {
 const screen = await taskWindow({ held: { cause: 'credit', resetsAt: null } });
 const call = screen.getByRole('region', { name: 'Waiting for the model provider' });
 await expect.element(call).toHaveTextContent('The company’s account with the model provider has no credit left. The Task is tried again by itself every few minutes. Check the agent’s model in Providers');
 expect(call.getByRole('button').query()).toBeNull();
 await screen.unmount();
 const limit = await taskWindow({ held: { cause: 'limit', resetsAt: Math.floor(Date.now() / 1000) + 7200 } }, { owner: false, writer: false });
 await expect.element(limit.getByRole('region', { name: 'Waiting for the model provider' })).toMatchTextContent(/^The provider’s usage limit was reached\. The limit resets around .+\. The Task is tried again by itself every few minutes\. Ask an Administrator/);
 await limit.unmount();
 const past = await taskWindow({ held: { cause: 'limit', resetsAt: 1000 } });
 await expect.element(past.getByRole('region', { name: 'Waiting for the model provider' })).toMatchTextContent('The provider’s usage limit was reached. The Task is tried again by itself every few minutes. Add an account');
});

test('a tile the provider holds back is marked, in place of how long it has been ready', async () => {
 const card = { id: 't_00000001', title: 'Gift cards', column: 'ready', symbol: null, agent: { id: 'a1', name: 'Ads' }, comments: 0, createdAt: null, stale: 'red', held: true } as BoardCard;
 const screen = await render(<Seen owner><article className="kcard card" style={{ width: 260 }}><BoardCardBody card={card} href="#t"/></article></Seen>);
 await expect.element(screen.getByText('Waiting for the model provider')).toBeVisible();
 expect(screen.getByText('Stale').query()).toBeNull();
 await screen.rerender(<Seen owner><article className="kcard card" style={{ width: 260 }}><BoardCardBody card={{ ...card, held: undefined }} href="#t"/></article></Seen>);
 await expect.element(screen.getByText('Stale')).toBeVisible();
 expect(screen.getByText('Waiting for the model provider').query()).toBeNull();
});

const agent = '3a000000-0000-0000-0000-000000000011';
const routine: Routine = { id: 'aa000000a1', name: 'Monday numbers', prompt: 'Read last week.', schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: null, on: true, state: 'scheduled', nextRunAt: null,
 lastRunAt: '2026-12-21T09:00:00Z', lastStatus: 'failed', lastCause: 'credit', toTeamChat: false, model: null, skills: [], options: { repeat: { times: null, completed: 0 }, graceMinutes: null, catchUp: null, effort: null, toolsets: null, alsoTo: [], failuresTo: null, chain: false, after: [] }, look: null } as unknown as Routine;

test('a Routine whose last run the provider refused says why on its closed row, on the run\'s page and among what its Agent needs', async () => {
 const t = i18n().t; const said = 'The company’s account with the model provider has no credit left.';
 const row = (lastCause: Routine['lastCause'], owner = true) => <Seen owner={owner}><RoutineRow t={t} company={company} agent={agent} agentName="Ads" routine={{ ...routine, lastCause }} canManage={false} now={new Date().toISOString()}/></Seen>;
 const screen = await render(row('credit'));
 await expect.element(screen.getByText(`${said} Check the agent’s model in Providers`)).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'Check the agent’s model in Providers' })).toHaveAttribute('href', providers);
 await screen.rerender(row('noModel', false));
 await expect.element(screen.getByText('No model provider is connected for the Agent. Ask an Administrator of the company to connect one in Settings.')).toBeVisible();
 // A Routine has no Worker log to point at, so a cause nothing knows is said by itself.
 await screen.rerender(row('unknown'));
 await expect.element(screen.getByText('Cause not known.', { exact: true })).toBeVisible();
 await screen.rerender(row(null));
 await expect.element(screen.getByText(/didn’t finish/)).toBeVisible();
 expect(screen.getByRole('link', { name: /Providers/ }).query()).toBeNull();
 await screen.unmount();
 const run: RoutineRunData = { agent, agentName: 'Ads', routine: routine.id, routineName: routine.name, outcome: 'failed', cause: 'credit', prompt: 'Read last week.', steps: null, text: null };
 const page = await render(<Seen owner><RoutineRun initial={run} company={company} agent={agent} routine={routine.id} session="cron_aa000000a1_1"/></Seen>);
 await expect.element(page.getByText(`${said} Check the agent’s model in Providers`)).toBeVisible();
 await expect.element(page.getByRole('link', { name: 'Check the agent’s model in Providers' })).toBeVisible();
 await page.unmount();
 let routines = [routine, { ...routine, id: 'aa000000a2', name: 'Friday notes' }];
 vi.stubGlobal('fetch', async () => Response.json({ routines }));
 const needs = await render(<Seen owner><AgentNeeds company={company} agent="ag-same" slug="copperleaf-coffee"/></Seen>);
 await expect.element(needs.getByRole('status')).toHaveTextContent(`Needs your attention: Monday numbers, Friday notes failed on its last run. ${said} Check the agent’s model in Providers Open its routines`);
 await needs.unmount();
 // Two that failed for two reasons are told apart on their own rows.
 routines = [routine, { ...routine, id: 'aa000000a2', name: 'Friday notes', lastCause: null }];
 const apart = await render(<Seen owner><AgentNeeds company={company} agent="ag-apart" slug="copperleaf-coffee"/></Seen>);
 await expect.element(apart.getByRole('status')).toHaveTextContent('Needs your attention: Monday numbers, Friday notes failed on its last run. Open its routines');
});
