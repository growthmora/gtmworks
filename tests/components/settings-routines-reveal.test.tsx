import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { RoutinesSection } from '@/app/settings-routines';
import type { AgentRoutines } from '@/lib/agent-routines.mjs';
import type { Routine } from '@/lib/engine.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #3530: an Activity log line opens Settings at a Routine's Engine id and its Agent (#3370, #3384). Settings brings that
// Agent's row of it into view and marks it: never another Agent's row that holds a job of the same id (two Engine profiles
// can), and never an Agent's details row drawn earlier in the page with the same `data-rt`.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'rs-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/toast', () => ({ toast: vi.fn() }));

const routine = (id: string, name: string): Routine => ({ id, name, prompt: name, schedule: { kind: 'cron', expr: '0 9 * * 1', minutes: null, display: '0 9 * * 1' }, timezone: null, on: true,
 state: 'scheduled', nextRunAt: null, lastRunAt: null, lastStatus: null, lastError: null, toTeamChat: false, model: null, skills: [], options:{repeat:{times:null,completed:0},graceMinutes:null,catchUp:null,effort:null,toolsets:null,alsoTo:[],failuresTo:null,watchUrl:null,after:[],onEngineDisk:false} });
const group = (agent: string, name: string, routines: Routine[]): AgentRoutines => ({ agent, name, connection: `c-${agent}`, main: agent === 'a1', state: 'found', routines });
const draw = (agents: AgentRoutines[], agent: string, job: string, before?: React.ReactNode) => render(<>{before}
 <RoutinesSection company="co" state="found" agents={agents} canManage={false} now={new Date().toISOString()} agent={agent} routine={job}/></>);
const rowOf = (agent: string, job: string) => document.querySelector<HTMLElement>(`section[aria-labelledby="rt-h-${agent}"] .rt-row[data-rt="${job}"]`)!;

test('the same job id in two Agents\' profiles marks only the named Agent\'s row', async () => {
 const seen: Element[] = [];
 vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) { seen.push(this); });
 await draw([group('a1', 'Lead', [routine('j1', 'Weekly report')]), group('a2', 'Ads', [routine('j1', 'Weekly report')])], 'a2', 'j1');
 await expect.poll(() => rowOf('a2', 'j1').classList.contains('is-flash')).toBe(true);
 expect(rowOf('a1', 'j1').classList.contains('is-flash')).toBe(false);
 expect(seen).toEqual([rowOf('a2', 'j1')]);
 // It lands open, on what the line named (#4465); the other stays closed.
 expect([rowOf('a2', 'j1'), rowOf('a1', 'j1')].map(row => row.querySelector('.row-open')!.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
 vi.restoreAllMocks();
});

test('an Agent\'s details row of the same Routine drawn first is not the one brought into view', async () => {
 const seen: Element[] = [];
 vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) { seen.push(this); });
 await draw([group('a1', 'Lead', [routine('j1', 'Weekly report')])], 'a1', 'j1', <ul id="details"><li className="panel-row rt-row" data-rt="j1">Weekly report</li></ul>);
 await expect.poll(() => rowOf('a1', 'j1').classList.contains('is-flash')).toBe(true);
 expect(seen).toEqual([rowOf('a1', 'j1')]);
 vi.restoreAllMocks();
});

test('a Routine of the named Agent that took the old name is not marked in place of the renamed one', async () => {
 await draw([group('a1', 'Lead', [routine('j1', 'Weekly summary'), routine('j3', 'Weekly report')]), group('a2', 'Ads', [routine('j2', 'Weekly report')])], 'a1', 'j1');
 await expect.poll(() => rowOf('a1', 'j1').classList.contains('is-flash')).toBe(true);
 expect(document.querySelectorAll('.rt-row.is-flash')).toHaveLength(1);
});
