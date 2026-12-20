import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { i18n } from '@/lib/i18n.mjs';
import { AgentsList } from '@/app/settings-agents-list';
import { AgentSkills, type AgentSkillRow } from '@/app/settings-agent-form';
import { LearningSection } from '@/app/settings-learning';
import { RoutinesSection } from '@/app/settings-routines';
import { BusinessLines } from '@/app/settings-business-lines';
import { PartsReader } from '@/app/settings-part-read';
import type { Routine } from '@/lib/engine.mjs';
import type { AgentRoutines } from '@/lib/agent-routines.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #3427: every long list of Settings draws the one search, sort and filter bar (app/settings-list-bar.tsx), each with its
// own orders and filters. Members, Apps and the models of a picker are proved beside their own tests
// (team-table, settings-apps, settings-models); these are the Agents, an Agent's Skills, the Skills learned, the Routines
// and the Business lines.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings', useParams: () => ({ slug: 'rs-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))}/> }));
vi.mock('@/app/board-read', () => ({ rereadBoard: vi.fn() }));
vi.mock('@/app/business-lines-actions', () => ({ editBusinessLine: vi.fn(), makeBusinessLine: vi.fn(), countBusinessLineCards: vi.fn(), removeBusinessLine: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

const inEnglish = (node: React.ReactNode) => <><div className="gw">{node}</div></>;
const texts = (selector: string) => () => [...document.querySelectorAll(selector)].map(each => each.textContent?.trim());
const choose = async (screen: Awaited<ReturnType<typeof render>>, menu: string, item: string) => {
 await screen.getByRole('button', { name: menu }).click();
 await screen.getByRole('menuitemradio', { name: item, exact: true }).click();
};

test('the Agents are searched by name and state, the main Agent first or by name, and filtered by state', async () => {
 const row = (id: string, name: string) => <a className="panel-row" href={`#${id}`}><bdi className="ag-name">{name}</bdi></a>;
 const screen = await render(inEnglish(<AgentsList empty={<p>none</p>} agents={[
  { id: 'a1', name: 'Lead', main: true, state: 'idle', stateWords: 'Idle', row: row('a1', 'Lead') },
  { id: 'a2', name: 'Writer', main: false, state: 'working', stateWords: 'Working', row: row('a2', 'Writer') },
  { id: 'a3', name: 'Ads', main: false, state: 'idle', stateWords: 'Idle', row: row('a3', 'Ads') },
 ]}/>));
 const names = texts('.ag-name');
 expect(names()).toEqual(['Lead', 'Writer', 'Ads']);
 await screen.getByRole('searchbox', { name: 'Search agents' }).fill('work');
 await expect.poll(names).toEqual(['Writer']);
 await screen.getByRole('searchbox', { name: 'Search agents' }).fill('');
 await choose(screen, 'Sort: Main agent first', 'Name');
 await expect.poll(names).toEqual(['Ads', 'Lead', 'Writer']);
 await choose(screen, 'Filter: All', 'Idle');
 await expect.poll(names).toEqual(['Ads', 'Lead']);
 await expect.element(screen.getByRole('status')).toHaveTextContent('2 of 3 shown');
});

test('the Agents place lays its tiles in a named list under a search and sort bar that always counts them', async () => {
 const tile = (id: string, name: string) => <li><a href={`#${id}`}><bdi className="ag-name">{name}</bdi></a></li>;
 const screen = await render(inEnglish(<AgentsList id="ag-list" grid="Agents" empty={<p>none</p>} agents={[
  { id: 'a1', name: 'Lead', main: true, state: 'idle', stateWords: 'Idle', row: tile('a1', 'Lead') },
  { id: 'a2', name: 'Writer', main: false, state: 'working', stateWords: 'Working', row: tile('a2', 'Writer') },
 ]}/>));
 await expect.element(screen.getByRole('list', { name: 'Agents' })).toBeVisible();
 await expect.element(screen.getByRole('status')).toHaveTextContent('2 of 2 shown');
 await expect.element(screen.getByRole('button', { name: 'Sort: Main agent first' })).toBeVisible();
 expect(screen.getByRole('button', { name: /^Filter/ }).elements()).toHaveLength(0);
 await screen.getByRole('searchbox', { name: 'Search agents' }).fill('writ');
 await expect.poll(texts('.ag-name')).toEqual(['Writer']);
 await expect.element(screen.getByRole('status')).toHaveTextContent('1 of 2 shown');
});

test('an Agent\'s Skills are searched by name and description, sorted by name, and filtered on, off or learned', async () => {
 const skills: AgentSkillRow[] = [
  { name: 'writing', description: 'Drafts posts', enabled: true, learned: false },
  { name: 'ads-report', description: 'Weekly ads numbers', enabled: false, learned: false },
  { name: 'brand-voice', description: 'How the brand sounds', enabled: true, learned: true },
 ];
 const screen = await render(inEnglish(<AgentSkills agent="a-skills" name="Lead" slug="rs-learning" learning={false} skills={skills} editable/>));
 const names = texts('#set-h-skills ~ ul .panel-row__t');
 await expect.poll(names).toEqual(['writing', 'ads-report', 'brand-voice']);
 await screen.getByRole('searchbox', { name: 'Search skills' }).fill('posts');
 await expect.poll(names).toEqual(['writing']);
 await screen.getByRole('searchbox', { name: 'Search skills' }).fill('');
 await choose(screen, 'Sort: As the agent lists them', 'Name');
 await expect.poll(names).toEqual(['ads-report', 'brand-voice', 'writing']);
 await choose(screen, 'Filter: All', 'Off');
 await expect.poll(names).toEqual(['ads-report']);
 // A switch narrowed keeps its own label.
 await expect.element(screen.getByRole('switch', { name: 'ads-report' })).toBeVisible();
 await choose(screen, 'Filter: Off', 'Learned on its own');
 await expect.poll(names).toEqual(['brand-voice']);
});

test('the Skills learned are searched, sorted by name and filtered to one Agent\'s', async () => {
 const t = i18n().t;
 const screen = await render(inEnglish(<LearningSection t={t} slug="rs-learning" canManage data={{ state: 'found', agents: [
  { id: 'a1', name: 'Lead', learned: [{ name: 'weekly-recap', description: 'Sums up the week' }, { name: 'ad-copy', description: 'Short ad lines' }] },
  { id: 'a2', name: 'Writer', learned: [{ name: 'blog-outline', description: 'Plans a post' }] },
 ] }}/>));
 const names = texts('.ln-t');
 expect(names()).toEqual(['weekly-recap', 'ad-copy', 'blog-outline']);
 await choose(screen, 'Sort: By agent', 'Name');
 await expect.poll(names).toEqual(['ad-copy', 'blog-outline', 'weekly-recap']);
 await choose(screen, 'Filter: All', 'Writer');
 await expect.poll(names).toEqual(['blog-outline']);
 await screen.getByRole('searchbox', { name: 'Search skills' }).fill('week');
 await expect.element(screen.getByText('Nothing matches.')).toBeVisible();
});

const routine = (id: string, name: string, on: boolean, nextRunAt: string | null): Routine => ({ id, name, prompt: 'Write the weekly recap.', schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: null, on,
 state: on ? 'scheduled' : 'paused', nextRunAt, lastRunAt: null, lastStatus: null, lastError: null, toTeamChat: false, model: null, skills: [], options:{repeat:{times:null,completed:0},graceMinutes:null,catchUp:null,effort:null,toolsets:null,alsoTo:[],failuresTo:null,watchUrl:null,after:[],onEngineDisk:false} });
const agent = (id: string, name: string, routines: Routine[]): AgentRoutines => ({ agent: id, name, connection: `c-${id}`, main: id === 'a1', state: 'found', routines });

test('the Routines are searched, sorted by name or next run within their Agent, and filtered on or off', async () => {
 const screen = await render(inEnglish(<RoutinesSection company="co" state="found" canManage={false} now={new Date().toISOString()} agents={[
  agent('a1', 'Lead', [routine('1', 'Weekly recap', true, '2026-12-20T09:00:00Z'), routine('2', 'Ads check', false, null), routine('3', 'Morning news', true, '2026-12-16T07:00:00Z')]),
  agent('a2', 'Writer', [routine('4', 'Blog ideas', true, '2026-12-18T10:00:00Z')]),
 ]}/>));
 const names = () => [...document.querySelectorAll('.rt-row:not([hidden])')].map(row => (row as HTMLElement).dataset.rt);
 await expect.poll(names).toEqual(['1', '2', '3', '4']);
 await choose(screen, 'Sort: As listed', 'Name');
 await expect.poll(names).toEqual(['2', '3', '1', '4']);
 await choose(screen, 'Sort: Name', 'Next run');
 await expect.poll(names).toEqual(['3', '1', '2', '4']);
 await choose(screen, 'Filter: All', 'Off');
 await expect.poll(names).toEqual(['2']);
 expect(screen.getByRole('heading', { name: /Writer/ }).query()).toBeNull();
 await choose(screen, 'Filter: Off', 'All');
 await screen.getByRole('searchbox', { name: 'Search routines' }).fill('writer');
 await expect.poll(names).toEqual(['4']);
 await userEvent.keyboard('{Escape}');
 await expect.poll(names).toEqual(['3', '1', '2', '4']);
});

test('the Business lines are searched by name, description or slug and sorted by name', async () => {
 const lines = [{ slug: 'rs-learning', name: 'RS Learning', description: 'The online platform.' }, { slug: 'agency', name: 'Agency', description: 'Client work.' }];
 vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ data: { state: 'found', lines }, readAt: Date.now() }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
 const screen = await render(inEnglish(<><PartsReader person={`p-${Math.random()}`}/><BusinessLines company="10000000-0000-0000-0000-000000000001" owner={false} asked={Date.now()}/></>));
 const names = () => [...document.querySelectorAll('#bl-list > li:not([hidden])')].map(row => row.id);
 await expect.poll(names).toEqual(['bl-rs-learning', 'bl-agency']);
 expect(screen.getByRole('button', { name: /^Filter/ }).query()).toBeNull();
 await choose(screen, 'Sort: As listed', 'Name');
 await expect.poll(names).toEqual(['bl-agency', 'bl-rs-learning']);
 await screen.getByRole('searchbox', { name: 'Search business lines' }).fill('client');
 await expect.poll(names).toEqual(['bl-agency']);
 await screen.getByRole('searchbox', { name: 'Search business lines' }).fill('nothing');
 await expect.element(screen.getByText('Nothing matches.')).toBeVisible();
 await screen.getByRole('button', { name: 'Clear', exact: true }).click();
 await expect.poll(names).toEqual(['bl-agency', 'bl-rs-learning']);
});

// #3479 review: a line the search leaves out stays drawn, hidden, so the words typed in its open edit are there again
// once the search is cleared.
test('an edit open in a Business line keeps its words while a search hides the line', async () => {
 const lines = [{ slug: 'rs-learning', name: 'RS Learning', description: 'The online platform.' }, { slug: 'agency', name: 'Agency', description: 'Client work.' }];
 vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ data: { state: 'found', lines }, readAt: Date.now() }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
 const screen = await render(inEnglish(<><PartsReader person={`p-${Math.random()}`}/><BusinessLines company="10000000-0000-0000-0000-000000000001" owner asked={Date.now()}/></>));
 await screen.getByRole('button', { name: 'Edit Agency' }).click();
 const draft = screen.getByRole('region', { name: 'Business lines' }).getByRole('textbox', { name: 'Short description' });
 await draft.fill('Campaign work.');
 const search = screen.getByRole('searchbox', { name: 'Search business lines' });
 await search.fill('rs');
 await expect.poll(() => document.querySelector<HTMLElement>('#bl-agency')?.hidden).toBe(true);
 await search.fill('');
 await expect.element(draft).toHaveValue('Campaign work.');
});
