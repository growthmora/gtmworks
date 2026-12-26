import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { AgentMemory } from '@/app/agent-memory';
import { AgentRoutines } from '@/app/agent-routines';
import { AgentWebhooks } from '@/app/agent-webhooks';
import { BulkBar } from '@/app/board-bulk';
import TaskMenu from '@/app/board-menu';
import { NewPlanCard } from '@/app/c/[slug]/work/whiteboards/canvas/plan-card';
import { SalesRuleDialog } from '@/app/c/[slug]/numbers/sales-rule';
import SkillWrite from '@/app/c/[slug]/[[...section]]/skill-write';
import { writeSkill } from '@/app/c/[slug]/[[...section]]/skill-actions';
import { ReviewCallout } from '@/app/card-review';
import { StatusActions } from '@/app/card-window-actions';
import KnowledgeEditor from '@/app/company-knowledge-client';
import { saveCompanyKnowledge } from '@/app/company-knowledge-actions';
import MemberNote from '@/app/member-note';
import { saveMemberNote } from '@/app/member-note-actions';
import { QuestionPartsCard } from '@/app/question-parts-card';
import { AgentAbout, AgentInstructions, AgentSaveBar } from '@/app/settings-agent-form';
import { CompanyProfile } from '@/app/settings-company-profile';
import { YourProfile } from '@/app/settings-profile';
import { RoutinesSection } from '@/app/settings-routines';
import type { BoardCard } from '@/app/board-read';
import type { CompanyCard } from '@/lib/company-card.mjs';
import type { Routine } from '@/lib/engine.mjs';
import skills from '@/lib/messages/skills.en.json';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import { openRows } from './open-rows';

// #5271: Ctrl+Enter, ⌘+Enter on a Mac, saves what is written in every field of several lines, once for each press, where
// Enter alone starts a new line; and every button in an Agent's side panel has the app's own round look.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'co' }), usePathname: () => '/c/co/settings' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/member-note-actions', () => ({ saveMemberNote: vi.fn() }));
vi.mock('@/app/company-knowledge-actions', () => ({ saveCompanyKnowledge: vi.fn() }));
vi.mock('@/app/c/[slug]/[[...section]]/skill-actions', () => ({ writeSkill: vi.fn() }));

const words = 'Two posts a week';
const none = () => undefined;
/** Everything the page saved, whichever way it saves it. */
let saved: unknown[] = [];
beforeEach(() => {
 localStorage.clear(); saved = [];
 const taken = <Answer,>(answer: Answer) => async (...sent: unknown[]) => { saved.push(sent.map(one => one instanceof FormData ? Object.fromEntries(one) : one)); return answer; };
 vi.mocked(saveMemberNote).mockImplementation(taken('memberNoteSaved'));
 vi.mocked(saveCompanyKnowledge).mockImplementation(taken('companyKnowledgeSaved' as const));
 vi.mocked(writeSkill).mockImplementation(taken({ state: 'written' as const, name: 'recap' }));
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.body) { saved.push(JSON.parse(String(init.body))); return Response.json({}); }
  return Response.json(String(url).includes('/places') ? { boards: [{ id: 'b1', name: 'Plan', lists: [{ id: 'l1', name: 'Ideas' }] }] } : { items: [], agents: [], models: [], skills: [], routines: [] });
 });
});
afterEach(() => { vi.unstubAllGlobals(); });

const routine = { id: 'r1', name: 'Weekly recap', prompt: 'Write it.', schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: 'UTC', on: true,
 state: 'scheduled', nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, toTeamChat: false, model: null, skills: [], options: { repeat: { times: null, completed: 0 }, graceMinutes: null, catchUp: null, effort: null, toolsets: null, alsoTo: [], failuresTo: null, watchUrl: null, after: [], onEngineDisk: false } } as unknown as Routine;
const task = (column: string, kind?: string) => ({ id: 't_1', title: 'Ads', column, archived: false, symbol: kind ? { kind } : null, agent: { id: 'a1', name: 'Ads' }, review: null, comments: [], activity: [], runs: [], files: [] }) as unknown as CompanyCard;
const c = (key: string) => key;
const workflow = { columns: ['ready', 'done'].map(key => ({ key, label: key, icon: '', dragTarget: true })), manual: { ready: ['done'] }, archived: 'archived' };
const press = (name: string) => () => page.getByRole('button', { name, exact: true }).click();
const settings = (field: ReactNode) => <>{field}<AgentSaveBar company="co" agent="a1" name="Lead"/></>;
const parts = [{ text: 'Who is it for?', choices: [], multiple: false }];

const boxes: [string, () => ReactNode, string, (() => Promise<unknown>)?][] = [
 ['an Agent’s memory note', () => <AgentMemory company="co" person="p1" agent={{ id: 'a1', name: 'Lead' }} notes={[{ id: 'memory:memory:0:4d2c1b0a9f8e', text: 'One post a week' }]} main={false} canReset={false} canEdit canForget={false}/>, 'Edit note', press('Edit: One post a week')],
 ['an Agent’s role', () => settings(<AgentAbout agent="a1" name="Lead" description="Runs the ads."/>), 'What Lead does'],
 ['an Agent’s instructions', () => settings(<AgentInstructions agent="a1" name="Lead" instructions="Be brief." sectionChars={0} limit={20000}/>), 'Standing instructions for Lead'],
 ['a webhook’s instructions', () => <AgentWebhooks company="co" agent="a1" owner/>, 'What to do with the event', async () => { await press('Add a webhook')(); await page.getByRole('textbox').first().fill('new-lead'); }],
 ['a Routine', () => <RoutinesSection company="co" person="p1" state="found" canManage now={new Date().toISOString()} agents={[{ agent: 'a1', name: 'Lead', connection: 'c-a1', main: true, state: 'found', routines: [routine] }]}/>, 'What to do', async () => { await openRows(); await press('Edit “Weekly recap”')(); }],
 ['your note', () => <MemberNote company="co" person="p1" note=""/>, 'Your note for the agents'],
 ['your bio', () => <YourProfile profile={{ person: 'p1', name: 'Maya', username: 'maya', bio: '', photo: null }}/>, 'Bio'],
 ['the company’s description', () => <CompanyProfile company="co" person="p1" companyName="Acme" owner details={{ shortName: 'acme', website: '', description: '', logo: null, ai: true }}/>, 'Description'],
 ['the company’s knowledge', () => <KnowledgeEditor company="co" part="decisions" person="p1" title="Decisions" body="" fresh readAt={1} asked={1}><p/></KnowledgeEditor>, 'Edit “Decisions”', press('Edit')],
 ['a Skill', () => <SkillWrite company="co" person="p1" slug="co" agents={[{ id: 'a1', name: 'Lead' }]} file={false} words={skills as unknown as Record<string, string>}/>, 'Skill text (SKILL.md): header, then instructions'],
 ['what counts as a sale', () => <SalesRuleDialog company="co" rule={{ sales: null, leads: { filter: '[]' } }} saved={none} closed={none}/>, 'Filter'],
 ['the summary of a Task completed', () => <StatusActions company="co" card={task('ready')} c={c} columnName={c} onDone={none}/>, 'cwCompleteSummary', press('cwComplete')],
 ['the summary of the selected Tasks', () => <BulkBar company="co" count={2} moves={[{ to: 'done', act: 'complete' }]} columnName={c} busy={false} onMove={none} onComplete={summary => saved.push(summary)} onArchive={none} onPriority={none} onAssign={none} onAll={none} onClear={none}/>, 'Completion summary', press('Complete')],
 ['the summary of a Task completed from its menu', () => <div className="board-view"><div id="board-cols"><article className="kcard" data-card="t_1"><a href="#t">Ads</a></article></div>
  <TaskMenu company="co" writer cards={[{ id: 't_1', title: 'Ads', column: 'ready', symbol: null, agent: null, comments: 0 } as BoardCard]} selected={new Set()} columnName={c} workflow={workflow} onBoard={none} reread={none}
   one={{ open: none, select: none, archive: none }} bar={{ busy: false, move: none, complete: async () => true, archive: none }}/></div>, 'Completion summary', async () => { await userEvent.click(document.querySelector('[data-card="t_1"] a')!, { button: 'right' }); await page.getByRole('menuitem', { name: 'Complete' }).click(); }],
 ['why a result is sent back', () => <ReviewCallout company="co" card={task('review', 'review')} writer person="p1" c={c} sym={() => null} label="Review" onDone={none}/>, 'cwReason', press('cwSendBack')],
 ['an answer to a part of a question', () => <QuestionPartsCard parts={parts} state={{ kind: 'open' }} answer={async given => { saved.push(given); return null; }} fresh={false}/>, 'Your answer to: Who is it for?'],
 ['a Plan card made from a node', () => <NewPlanCard slug="co" person="p1" start={{ title: 'Winter roast', description: '', place: 'w1' }} close={none} made={none}/>, 'Description', () => expect.poll(() => page.getByRole('combobox').elements().length).toBe(2)],
];
for (const [name, node, label, open] of boxes) test(`${name}: Ctrl+Enter saves it once, Enter alone starts a new line`, async () => {
 const screen = await render(<div className="gw">{node()}</div>);
 await open?.();
 const field = screen.getByRole('textbox', { name: label });
 await field.fill('Two posts');
 await userEvent.keyboard('{Enter}');
 await userEvent.type(field, 'a week');
 await expect.element(field).toHaveValue('Two posts\na week');
 // A word the keyboard is still putting together is not the person's yet.
 field.element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true }));
 expect(saved).toEqual([]);
 await userEvent.keyboard('{Control>}{Enter>3/}{/Control}');
 await expect.poll(() => JSON.stringify(saved)).toContain('Two posts\\na week');
 expect(saved).toHaveLength(1);
});

test('the buttons of a memory note and of a new Routine in an Agent’s side panel are the app’s own round ones', async () => {
 await page.viewport(1440, 900);
 const screen = await render(<div className="gw"><aside className="details"><AgentMemory company="co" person="p1" agent={{ id: 'a1', name: 'Lead' }} notes={[{ id: 'memory:memory:0:4d2c1b0a9f8e', text: 'One post a week' }]} main={false} canReset={false} canEdit canForget={false}/>
  <AgentRoutines company="co" person="p1" agent="a1" name="Lead" canManage canWrite/></aside></div>);
 await press('Edit: One post a week')(); await press('Add')();
 for (const button of [screen.getByRole('button', { name: 'Save', exact: true }), screen.getByRole('button', { name: 'Cancel', exact: true }).first(), screen.getByRole('button', { name: 'Cancel', exact: true }).last()]) {
  const look = getComputedStyle(button.element());
  expect([look.height, look.paddingLeft, look.borderRadius]).toEqual(['30px', '12px', '9999px']);
 }
});
