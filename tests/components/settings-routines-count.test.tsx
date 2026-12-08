import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { LanguageProvider } from '@/lib/i18n-client';
import { RoutinesSection } from '@/app/settings-routines';
import type { AgentRoutines } from '@/lib/agent-routines.mjs';
import type { Routine } from '@/lib/engine.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'rs-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const routine = (id:string, on:boolean):Routine => ({ id, name: `Task ${id}`, prompt: 'Write the weekly recap.', schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: null, on,
 state: on ? 'scheduled' : 'paused', nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, toTeamChat: false, model: null, skills: [] });
const agent = (id:string, name:string, routines:Routine[]):AgentRoutines => ({ agent: id, name, connection: `c-${id}`, main: id === 'a1', state: 'found', routines });
const one = [agent('a1', 'Lead', [routine('1', false), routine('2', false), routine('3', false)])];
const two = [agent('a1', 'Lead', [routine('1', true), routine('2', false)]), agent('a2', 'Writer', [routine('3', true)])];

// Settings › Recurring tasks counts the tasks that are on, all of them, and the Agents that have one, each count in its
// own number's form (#1415).
for (const [language, agents, said] of [
 ['en', one, '0 on out of 3 · across one agent.'],
 ['en', two, '2 on out of 3 · across two agents.'],
 ['ar', one, '0 شغالة من 3 · عند وكيل واحد.'],
 ['ar', two, '2 شغالة من 3 · عند وكيلين.'],
] as const) test(`Recurring tasks reads “${said}” with ${agents.length} agent(s) in ${language}`, async () => {
 const screen = await render(<LanguageProvider language={language}><RoutinesSection company="co" state="found" agents={[...agents]} canManage={false} now={new Date().toISOString()}/></LanguageProvider>);
 await expect.element(screen.getByText(said, { exact: true })).toBeVisible();
});
