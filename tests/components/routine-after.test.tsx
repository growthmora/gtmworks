import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { RoutineOptionsForm } from '@/app/routine-options';
import type { Routine } from '@/lib/engine.mjs';
import areas from '@/lib/messages/areas/settings-routines.en.json';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #5426: what a Routine starts after, chosen in its settings. Each choice that may not be kept says why where it was made, and is sent
// before every other change, so a refused one leaves them all unmade.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ slug: 'rs-learning' }) }));
vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

const words = (key: string, ...values: unknown[]) => ((areas as Record<string, string>)[key] ?? key).replace(/\{(\d)\}/g, (_, at) => String(values[Number(at)]));
const routine = (after: string[] = []): Routine => ({ id: 'abc123abc123', name: 'Daily plan', prompt: 'Plan', schedule: { kind: 'cron', expr: '30 10 * * *', minutes: null, display: '30 10 * * *' }, timezone: 'UTC', on: true,
 state: 'scheduled', nextRunAt: null, lastRunAt: null, lastStatus: null, lastCause: null, toTeamChat: false, model: null, skills: [], options: { repeat: { times: null, completed: 0 }, graceMinutes: null, catchUp: null, effort: null, toolsets: null, alsoTo: [], failuresTo: null, watchUrl: null, after, onEngineDisk: false }, look: null });
const agents = [{ agent: 'nora', name: 'Nora', routines: [{ id: 'bbbbbb', name: 'Ad spend' }] }, { agent: 'a1', name: 'Lead', routines: [{ id: 'cccccc', name: 'Numbers' }] }, { agent: 'omar', name: 'Omar', routines: null }];
const json = (body: object, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const onClose = vi.fn();
async function open(answer: () => Promise<Response>, { after = [] as string[], held = [] as object[] | null } = {}) {
 const sent: Record<string, unknown>[] = []; onClose.mockClear();
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') { sent.push(JSON.parse(String(init.body))); return answer(); }
  return json({ models: [], skills: [], toolsets: [], targets: [], routines: [{ id: 'cccccc', name: 'Numbers' }], starts: { agents, held } });
 });
 const screen = await render(<ul className="gw"><li><RoutineOptionsForm t={words} company="co" agent="a1" agentName="Lead" routine={routine(after)} idPrefix="x" onClose={onClose} onChanged={vi.fn()}/></li></ul>);
 return { screen, sent };
}

const rules = Object.keys(areas).filter(key => key.startsWith('routineAfterRule.'));
test('every rule a choice may break is said in the form in words of its own, and nothing else is sent', async () => {
 expect(rules.map(key => key.split('.')[1]).sort()).toEqual(['gone', 'look', 'loop', 'most', 'own_webhook', 'page', 'schedule', 'script', 'webhook']);
 let rule = ''; const { screen, sent } = await open(() => json({ error: rule }, 409));
 await screen.getByRole('combobox', { name: 'How hard it thinks' }).selectOptions('high');
 await screen.getByRole('checkbox', { name: 'Ad spend' }).click();
 for (const [index, key] of rules.entries()) {
  rule = key; await screen.getByRole('button', { name: 'Save' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent((areas as Record<string, string>)[key]);
  expect(sent).toHaveLength(index + 1);
 }
 expect(sent.every(one => one.action === 'after')).toBe(true); expect(sent[0].sources).toEqual([{ agent: 'nora', routine: 'bbbbbb' }]);
 expect(onClose).not.toHaveBeenCalled(); await expect.element(screen.getByRole('checkbox', { name: 'Ad spend' })).toBeChecked();
});

test('with the switch off this Agent\'s own go as they always did; on, they go with the start and are not handed over twice', async () => {
 const off = await open(() => json({ logged: true }));
 await off.screen.getByRole('checkbox', { name: 'Numbers' }).click(); await expect.element(off.screen.getByRole('switch')).not.toBeChecked();
 await off.screen.getByRole('button', { name: 'Save' }).click(); await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
 expect(off.sent.map(one => [one.action, one.options])).toEqual([['options', { after: ['cccccc'] }]]); await off.screen.unmount();
 const on = await open(() => json({ logged: true }), { after: ['cccccc'] });
 await on.screen.getByRole('switch', { name: 'Start when they finish' }).click();
 await expect.element(on.screen.getByText('Starts as soon as all of these have finished that day. At the latest at 10:30 AM.')).toBeVisible();
 await on.screen.getByRole('button', { name: 'Save' }).click(); await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
 expect(on.sent.map(one => [one.action, one.sources ?? one.options])).toEqual([['after', [{ agent: 'a1', routine: 'cccccc' }]], ['options', { after: [] }]]);
});

test('a switch on with nothing ticked asks for one, an Agent whose Routines were not read says so, and what is held but not read is not offered to change', async () => {
 const { screen, sent } = await open(() => json({ logged: true }));
 await expect.element(screen.getByRole('group', { name: 'Omar' }).getByText('This agent’s routines can’t be read right now.')).toBeVisible();
 await screen.getByRole('switch').click(); await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Tick at least one routine, or turn this off.'); expect(sent).toEqual([]); await screen.unmount();
 const unread = await open(() => json({ logged: true }), { held: null }); await expect.element(unread.screen.getByRole('checkbox', { name: 'Numbers' })).toBeVisible();
 await expect.element(unread.screen.getByRole('switch', { name: 'Start when they finish' })).not.toBeInTheDocument();
});

test('a page typed before the start was turned on is not dropped: Save says the two do not go together, and sends nothing', async () => {
 const { screen, sent } = await open(() => json({ logged: true }));
 await screen.getByRole('textbox', { name: 'Watch a web page' }).fill('https://example.com'); await screen.getByRole('checkbox', { name: 'Ad spend' }).click();
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent(areas['routineAfterRule.page']); expect(sent).toEqual([]);
 await screen.getByRole('textbox', { name: 'Watch a web page' }).fill(''); await screen.getByRole('button', { name: 'Save' }).click();
 await vi.waitFor(() => expect(onClose).toHaveBeenCalled()); expect(sent.map(one => one.action)).toEqual(['after']);
});

test('when the start was kept and the rest was not, Save again sends the rest, with what it hands over', async () => {
 const answers = [json({ logged: true }), json({ error: 'routineBusy' }, 409), json({ logged: true })];
 const { screen, sent } = await open(() => answers.shift()!, { after: ['cccccc'] });
 await screen.getByRole('switch').click(); await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toBeVisible(); expect(onClose).not.toHaveBeenCalled();
 await screen.getByRole('button', { name: 'Save' }).click(); await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
 expect(sent.map(one => [one.action, one.options])).toEqual([['after', undefined], ['options', { after: [] }], ['options', { after: [] }]]);
});
