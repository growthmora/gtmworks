import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { AgentTile, SharedFace, SharedState, SidebarLive } from '@/app/sidebar-live';
import { useReportRun, type WatchedRun } from '@/lib/live-runs';
import { AgentActivity, AgentLogUnread } from '@/app/agent-activity';
import { agentDetailsParts } from '@/app/agent-details-drawn';
import { detailsTabs } from '@/app/agent-details-tabs';
import { DetailsChat } from '@/app/details-routines';
import { i18n } from '@/lib/i18n.mjs';
import { AgentStop } from '@/app/agent-stop';
import '@/app/shell.css';

const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh }), usePathname: () => '/c/pq/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// #1606: the details' "Working now" row follows the state the details' head follows (the sidebar's poll), so the two
// never disagree once a Run ends or begins while the panel stays open.
type Props = ComponentProps<typeof AgentActivity>;
const details = (props: Omit<Props, 'agent'>, drawn: string) => render(<>
 <SidebarLive person="p-1" company="co-1" agents={['lead']} states={{ lead: drawn as 'idle' }}>
  <AgentActivity agent="lead" {...props}/>
 </SidebarLive>
</>);
const polls = (states: string[]) => { let n = 0; vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ agents: { lead: states[Math.min(n++, states.length - 1)] } }))); };
const recent: Props['recent'] = [{ id: 1, at: '2026-12-05T10:00:00Z', who: { kind: 'person', id: 'p-1', name: 'Omar' }, act: ['logActAgentAdded'] }];

test('the row drawn while a Run was open leaves when the Agent turns idle, and the rest of Activity stays', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 polls(['idle']);
 const screen = await details({ state: 'working', run: { startedAt: '2026-12-05T11:12:00Z', mine: true }, recent }, 'working');
 const row = screen.container.querySelector('.dp-now');
 expect(row?.textContent).toContain('Working now');
 expect(row?.querySelector('.dot--working')).not.toBeNull();
 expect(row?.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-05T11:12:00Z');
 expect(row?.textContent).not.toContain('teammate');
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(() => screen.container.querySelector('.dp-now')).toBeNull();
 expect(screen.container.textContent).toContain('Omar added the agent');
});

test('a teammate\'s Run says so; once it ended, a new Run shows the row again without the old start or owner', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 polls(['idle', 'working']);
 const screen = await details({ state: 'working', run: { startedAt: '2026-12-05T11:12:00Z', mine: false } }, 'working');
 expect(screen.container.querySelector('.dp-now')?.textContent).toContain('On a teammate’s request');
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(() => screen.container.querySelector('.dp-now')).toBeNull();
 // Nothing else in Activity: the empty line, as with no row at all.
 expect(screen.container.textContent).toContain('Nothing done this week.');
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(() => screen.container.querySelector('.dp-now')?.textContent).toBe('Working now');
 expect(screen.container.querySelector('.dp-now time')).toBeNull();
});

test('an Agent waiting on the reader shows no row even with a Run the server read', async () => {
 polls(['waiting']);
 const screen = await details({ state: 'waiting', run: { startedAt: '2026-12-05T11:12:00Z', mine: true } }, 'waiting');
 expect(screen.container.querySelector('.dp-now')).toBeNull();
 expect(screen.container.textContent).toContain('Nothing done this week.');
});

test('a Run the server draws after the last one ended gives the row its start again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 polls(['idle', 'working']);
 const screen = await details({ state: 'working', run: { startedAt: '2026-12-05T11:12:00Z', mine: true } }, 'working');
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(() => screen.container.querySelector('.dp-now')).toBeNull();
 vi.useRealTimers();
 await screen.rerender(<>
  <SidebarLive person="p-1" company="co-1" agents={['lead']} states={{ lead: 'working' }}>
   <AgentActivity agent="lead" state="working" run={{ startedAt: '2026-12-05T11:20:00Z', mine: false }}/>
  </SidebarLive>
 </>);
 await expect.poll(() => screen.container.querySelector('.dp-now time')?.getAttribute('datetime')).toBe('2026-12-05T11:20:00Z');
 expect(screen.container.querySelector('.dp-now')?.textContent).toContain('On a teammate’s request');
});

// #3997: Stop is drawn while the Agent works, names only the Agent to the server, and leaves when the Agent stops.
test('Stop sends only the Agent and leaves when the sidebar says it stopped', async () => {
 const stopBody: unknown[]=[];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (String(url)==='/api/agent-stop') { stopBody.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({stopped:true})); }
  return new Response(JSON.stringify({agents:{lead:'idle'}}));
 });
 const screen = await render(<SidebarLive person="p-1" company="co-1" agents={['lead']} states={{ lead: 'working' }}>
  <AgentStop company="co-1" agent="lead" name="Lead" state="working"/>
 </SidebarLive>);
 const button = screen.getByRole('button', { name: 'Stop' });
 await expect.element(button).toBeVisible();
 await button.click();
 await expect.poll(() => stopBody).toEqual([{company:'co-1',agent:'lead'}]);
 await expect.poll(() => screen.container.querySelector('#ag-stop')).toBeNull();
});

// #3194: a Run the open chat sees waiting out the Engine's retry of a provider's usage limit says so in the details' row
// and in the sidebar tile's name, not "Working now" and "Thinking", for the whole backoff; once it goes on, it works.
function Chat({ run }: { run: WatchedRun }) { useReportRun('lead', run); return null; }
test('a Run waiting on the Engine\'s usage-limit retry reads so in the details and on the sidebar tile', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 polls(['working']);
 const drawn = (run: WatchedRun) => <>
  <SidebarLive person="p-1" company="co-1" agents={['lead']} states={{ lead: 'working' }}>
   <AgentTile agent="lead" href="/c/pq/team/lead" named={['Team chat with Lead']} title="Lead"><span/></AgentTile>
   <AgentActivity agent="lead" state="working" run={{ startedAt: '2026-12-13T05:05:00Z', mine: true }}/>
   <Chat run={run}/>
  </SidebarLive>
 </>;
 const screen = await render(drawn('limited'));
 const tile = () => screen.container.querySelector('.agent-tile')?.getAttribute('aria-label');
 await expect.poll(tile).toBe('Team chat with Lead · Waiting on a usage limit');
 const row = screen.container.querySelector('.dp-now');
 expect(row?.textContent).toContain('Waiting on a usage limit');
 expect(row?.textContent).not.toContain('Working now');
 expect(row?.querySelector('.dot--limited')).not.toBeNull();
 await vi.advanceTimersByTimeAsync(5000);
 expect(tile()).toBe('Team chat with Lead · Waiting on a usage limit');
 await screen.rerender(drawn('working'));
 await expect.poll(tile).toBe('Team chat with Lead · Working');
 expect(screen.container.querySelector('.dp-now')?.textContent).toContain('Working now');
});

test('an Agent\'s face and state word outside the sidebar follow the sidebar\'s read, not the one the page was drawn with', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 polls(['idle']);
 const screen = await render(<SidebarLive person="p-1" company="co-1" agents={['lead']} states={{ lead: 'working' }}>
  <SharedFace agent="lead" size={72} drawn="working" dot/><p id="head"><SharedState agent="lead" drawn="working"/></p><p id="tile"><SharedState agent="lead" drawn="working" quietIdle/></p>
 </SidebarLive>);
 const said = (id: string) => screen.container.querySelector(id)?.textContent;
 expect([said('#head'), said('#tile')]).toEqual(['Working', 'Working']);
 await vi.advanceTimersByTimeAsync(5000);
 await expect.poll(() => said('#head')).toBe('Idle');
 expect(said('#tile')).toBe('');
 expect(screen.container.querySelector('.dot--working')).toBeNull();
});

// #5845: a log the server could not read is not an empty one: both parts drawn from it say so, and Try again reads the page.
const unreadParts = (state: 'idle' | 'working') => agentDetailsParts(i18n().t, { company: 'co-1', companyName: 'Acme', agent: 'lead', name: 'Lead', slug: 'pq', me: 'p-1', role: 'owner' },
 { state, run: null, recent: [], log: { entries: [], count: 0 }, unread: true });
const unreadLine = 'The Agent’s log can’t be read right now.';
test('a log that could not be read says so in Latest activity and in the Log tab, with Try again and no empty state', async () => {
 polls(['idle']); refresh.mockClear();
 const parts = unreadParts('idle');
 const screen = await render(<><div id="activity">{parts.activity}</div><div id="log">{detailsTabs(parts).log}</div></>);
 for (const id of ['#activity', '#log']) expect(screen.container.querySelector(`${id} [role="alert"]`)?.textContent, id).toBe(`${unreadLine} Try again`);
 expect(screen.container.textContent).not.toContain('Nothing done this week.');
 expect(screen.container.textContent).not.toContain('Nothing in this agent’s log yet.');
 expect(screen.container.querySelector('#log .dp-label .num')?.textContent, 'no count of a log nobody read').toBe('Unavailable');
 await screen.getByRole('button', { name: 'Try again' }).first().click();
 expect(refresh).toHaveBeenCalledTimes(1);
});

test('an Agent at work whose log could not be read shows both its row and the unread line', async () => {
 polls(['working']);
 const screen = await render(<SidebarLive person="p-1" company="co-1" agents={['lead']} states={{ lead: 'working' }}>{unreadParts('working').activity}</SidebarLive>);
 expect(screen.container.querySelector('.dp-now')?.textContent).toContain('Working now');
 expect(screen.container.querySelector('[role="alert"]')?.textContent).toContain(unreadLine);
});

test('Try again reads the details the browser holds, once while that read is out', async () => {
 let arrive = () => {}; const reread = vi.fn(() => new Promise<void>(done => { arrive = done; })); refresh.mockClear();
 const screen = await render(<DetailsChat value={{ reread }}><AgentLogUnread/></DetailsChat>);
 const again = screen.getByRole('button', { name: 'Try again' });
 await again.click();
 await expect.element(again).toHaveAttribute('aria-disabled', 'true');
 await expect.element(screen.getByRole('alert')).toHaveTextContent(`${unreadLine} Trying again… Try again`);
 // Waiting, it stays enabled for the keyboard, and a press does nothing.
 (again.element() as HTMLElement).click();
 arrive();
 await expect.element(again).not.toHaveAttribute('aria-disabled');
 expect(reread).toHaveBeenCalledTimes(1);
 expect(refresh).not.toHaveBeenCalled();
});
