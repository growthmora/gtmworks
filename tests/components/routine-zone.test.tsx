import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { render } from 'vitest-browser-react';
import { RoutinesSection } from '@/app/settings-routines';
import type { AgentRoutines } from '@/lib/agent-routines.mjs';
import type { Routine } from '@/lib/engine.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

const reader = vi.hoisted(() => ({ zone: 'Asia/Riyadh' }));
vi.mock('@/lib/time-zone.mjs', async original => ({ ...await original<typeof import('@/lib/time-zone.mjs')>(), browserZone: () => reader.zone }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'pq-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const routine: Routine = { id: 'aa00000000a1', name: 'Morning brief', prompt: 'Write the brief.', schedule: { kind: 'cron', expr: '0 9 * * *', minutes: null, display: '0 9 * * *' }, timezone: 'Africa/Cairo', on: true,
 state: 'scheduled', nextRunAt: '2026-12-02T07:00:00Z', lastRunAt: '2026-12-01T07:00:00Z', lastStatus: 'ok', lastCause: null, toTeamChat: false, model: null, skills: [],
 options: { repeat: { times: null, completed: 0 }, graceMinutes: null, catchUp: null, effort: null, toolsets: null, alsoTo: [], failuresTo: null, watchUrl: null, after: [], onEngineDisk: false } };
const listed = (one: Routine): AgentRoutines[] => [{ agent: 'a1', name: 'Lead', connection: 'c-a1', main: true, state: 'found', routines: [one] }];
const page = <RoutinesSection company="co" state="found" agents={listed(routine)} canManage now="2026-12-01T10:00:00Z"/>;

// The server draws the page knowing no reader, and the browser names the zone only once it has drawn the same words.
async function open() {
 const host = document.createElement('div'); document.body.append(host); host.innerHTML = renderToString(page);
 const served = host.textContent ?? ''; const differed: unknown[] = [];
 const root = hydrateRoot(host, page, { onRecoverableError: error => differed.push(error) });
 return { host, served, differed, close: () => { root.unmount(); host.remove(); } };
}
const said = (host: HTMLElement, part: string) => host.querySelector(part)?.textContent;

test('a reader on another clock is told the Routine\'s zone at each of its times, after the first paint', async () => {
 const drawn = await open();
 expect(drawn.served).toContain('Every day · 9:00 AM');
 expect(drawn.served).not.toContain('Cairo');
 await expect.poll(() => said(drawn.host, '.rt-next')).toBe('Next run: Tomorrow 9:00 AM (Cairo time)');
 expect(said(drawn.host, '.panel-row__d')).toBe('Every day · 9:00 AM (Cairo time) · Last run Today 9:00 AM');
 drawn.host.querySelector<HTMLButtonElement>('.rt-change')!.click();
 await expect.poll(() => said(drawn.host, 'label[for$="-time"]')).toBe('Time (Cairo time)');
 expect(drawn.differed).toEqual([]);
 drawn.close();
});

test('a reader on the Routine\'s own clock is told no zone', async () => {
 reader.zone = 'Africa/Cairo';
 const drawn = await open();
 drawn.host.querySelector<HTMLButtonElement>('.rt-change')!.click();
 await expect.poll(() => said(drawn.host, 'label[for$="-time"]')).toBe('Time');
 expect(said(drawn.host, '.rt-next')).toBe('Next run: Tomorrow 9:00 AM');
 expect(drawn.host.textContent).not.toContain('Cairo');
 drawn.close();
});

test('where the schedule says no time of day, the last run on its line names the zone itself', async () => {
 reader.zone = 'Asia/Riyadh';
 const hourly = { ...routine, schedule: { kind: 'cron' as const, expr: '0 * * * *', minutes: null, display: '0 * * * *' } };
 const drawn = await render(<RoutinesSection company="co" state="found" agents={listed(hourly)} canManage now="2026-12-01T10:00:00Z"/>);
 await expect.poll(() => said(drawn.container, '.panel-row__d')).toBe('Every hour · Last run Today 9:00 AM (Cairo time)');
});
