import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { act, type ComponentProps } from 'react';
import AgentChat from '@/app/c/[slug]/chat/[[...agent]]/agent-chat';
import NewChatKey from '@/app/new-chat-key';
import { detailsTabs } from '@/app/agent-details-tabs';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { i18n } from '@/lib/i18n.mjs';
import '@/app/shell.css';
import { AgentNeeds, AgentUsagePart } from '@/app/agent-usage';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); document.cookie = 'gw-details=; max-age=0; path=/'; });

const mona = { id: 'ag-1', connection_id: 'c-1', name: 'Mona', main: true };
const tabs = { activity: <p>Nothing yet</p>, tasks: <p>No cards</p>, files: <p>No files</p>, memory: <p>No notes</p>, log: <p>No log</p> };
const panel = (screen: Awaited<ReturnType<typeof render>>) => screen.getByRole('complementary', { includeHidden: true, name: 'Details: Mona' });
const chat = (width: number, detailsOpen = true) => page.viewport(width, 900).then(() => render(<div className="gw"><><AgentAboutsValue abouts={{ 'ag-1': 'Marketing' }}>
 <AgentChat slug="rs-learning" company="co-1" agent={mona} details={{ status: 'idle', tab: 'activity', tabs }} writer detailsOpen={detailsOpen}/>
</AgentAboutsValue></></div>));

test('beside the chat the details start open, named for the Agent; the title pill hides and shows them, and Close gives the focus back to it', async () => {
 const screen = await chat(1440);
 const pill = screen.getByRole('button', { name: 'New chat · Details: Mona' });
 const details = panel(screen);
 await expect.element(details).toBeVisible();
 await expect.element(pill).toHaveAttribute('aria-expanded', 'true');
 expect(details.element().textContent).toContain('MonaMainMarketing\u00a0·\u00a0Idle');
 await expect.element(details.getByRole('link', { name: 'Settings for Mona' })).toHaveAttribute('href', '/c/rs-learning/agents/ag-1/settings');
 // Memory opens now that it shows the Agent's own notes (#350).
 await expect.element(details.getByRole('tab', { name: 'Memory', exact: true })).toHaveAttribute('aria-selected', 'false');
 await pill.click();
 await expect.element(details).not.toBeVisible();
 await expect.element(pill).toHaveAttribute('aria-expanded', 'false');
 await pill.click();
 await expect.element(details).toBeVisible();
 await details.getByRole('button', { name: 'Close details' }).click();
 await expect.element(details).not.toBeVisible();
 await expect.element(pill).toHaveFocus();
});

test('the chat head has a visible details button that shows and hides the panel, says what it does, and keeps the wide choice in a cookie', async () => {
 document.cookie = 'gw-details=; max-age=0; path=/';
 const screen = await chat(1440);
 const details = panel(screen);
 const toggle = screen.getByRole('button', { name: 'Hide details', exact: true });
 expect(toggle.element().id).toBe('btn-details');
 await expect.element(toggle).toHaveAttribute('aria-controls', 'details');
 await expect.element(toggle).toHaveAttribute('aria-expanded', 'true');
 await expect.element(toggle).toHaveAttribute('title', 'Hide details');
 expect(toggle.element().querySelector('[data-icon="panel"]')).not.toBeNull();
 await toggle.click();
 await expect.element(details).not.toBeVisible();
 expect(document.cookie).toContain('gw-details=0');
 const show = screen.getByRole('button', { name: 'Show details', exact: true });
 await expect.element(show).toHaveAttribute('aria-expanded', 'false');
 await show.click();
 await expect.element(details).toBeVisible();
 expect(document.cookie).toContain('gw-details=1');
 // Closing from the panel returns the focus to the control that opened it, not the chat's title.
 await details.getByRole('button', { name: 'Close details' }).click();
 await expect.element(details).not.toBeVisible();
 await expect.element(show).toHaveFocus();
});

test('a chat the server drew with the kept choice closed starts closed, and opening it keeps the choice', async () => {
 document.cookie = 'gw-details=1; path=/';
 const screen = await chat(1440, false);
 const details = panel(screen);
 await expect.element(details).not.toBeVisible();
 const show = screen.getByRole('button', { name: 'Show details', exact: true });
 await expect.element(show).toHaveAttribute('aria-expanded', 'false');
 await show.click();
 await expect.element(details).toBeVisible();
 expect(document.cookie).toContain('gw-details=1');
});

test('below 1024px opening the panel over the chat leaves the kept wide choice alone', async () => {
 document.cookie = 'gw-details=1; path=/';
 const screen = await chat(900);
 const details = panel(screen);
 await expect.element(details).not.toBeVisible();
 const show = screen.getByRole('button', { name: 'Show details', exact: true });
 await show.click();
 await expect.element(details).toBeVisible();
 expect(document.cookie).toContain('gw-details=1');
 expect(document.cookie).not.toContain('gw-details=0');
 await userEvent.keyboard('{Escape}');
 await expect.element(details).not.toBeVisible();
 await expect.element(show).toHaveFocus();
});

test('below 1024px the details start closed and open over the chat with the focus on Close; Escape closes them', async () => {
 const screen = await chat(900);
 const pill = screen.getByRole('button', { name: 'New chat · Details: Mona' });
 const details = panel(screen);
 await expect.element(details).not.toBeVisible();
 await pill.click();
 await expect.element(details).toBeVisible();
 await expect.element(details.getByRole('button', { name: 'Close details' })).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(details).not.toBeVisible();
 await expect.element(pill).toHaveFocus();
});

// #3812: Settings are a page of the frame, so the gear is a plain link to the Agent's page there, not a dialog's opener.
test('the gear is a link to the Agent\'s page in Settings, with no dialog to open', async () => {
 const screen = await chat(1440);
 const gear = panel(screen).getByRole('link', { name: 'Settings for Mona' });
 await expect.element(gear).toHaveAttribute('href', '/c/rs-learning/agents/ag-1/settings');
 await expect.element(gear).not.toHaveAttribute('aria-haspopup');
});

// An Agent with no run, Card, file or log row yet, drawn with the tabs the server builds.
const seo = { id: 'ag-2', connection_id: 'c-2', name: 'SEO', main: false };
test('the arrow keys move from the tab that has the focus, so a press that lands as the tabs change still moves on from it', async () => {
 const screen = await chat(1440);
 const details = panel(screen);
 const tab = (name: string) => details.getByRole('tab', { name, exact: true });
 await tab('Tasks').click();
 await expect.element(tab('Tasks')).toHaveAttribute('aria-selected', 'true');
 // A press has moved the focus on to Files while the panel has not drawn that change yet, so the state still says Tasks.
 await act(async () => { (tab('Files').element() as HTMLElement).focus(); });
 await userEvent.keyboard('{ArrowRight}');
 await expect.element(tab('Memory')).toHaveAttribute('aria-selected', 'true');
 await expect.element(tab('Memory')).toHaveFocus();
 await userEvent.keyboard('{ArrowLeft}');
 await expect.element(tab('Files')).toHaveAttribute('aria-selected', 'true');
 await expect.element(tab('Files')).toHaveFocus();
});

test('below 1024px "N" pressed in the details over the new chat closes them and focuses the composer', async () => {
 const start = location.href;
 history.replaceState(history.state, '', '/c/rs-learning/chat');
 try {
  const screen = await chat(900);
  await render(<NewChatKey href="/c/rs-learning/chat"/>);
  await screen.getByRole('button', { name: 'New chat · Details: Mona' }).click();
  const details = panel(screen);
  await expect.element(details.getByRole('button', { name: 'Close details' })).toHaveFocus();
  await userEvent.keyboard('n');
  await expect.element(details).not.toBeVisible();
  await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveFocus();
 } finally { history.replaceState(history.state, '', start); }
});

const nothingYet = () => page.viewport(1440, 900).then(() => render(<div className="gw"><><AgentAboutsValue abouts={{ 'ag-2': 'Writes the blog.' }}>
 <AgentChat slug="rs-learning" company="co-1" agent={seo} details={{ status: 'idle', tab: 'activity', tabs: detailsTabs({ t: i18n().t, slug: 'rs-learning', agent: seo.id, agentName: seo.name, logCount: 0 }) }} writer/>
</AgentAboutsValue></></div>));

test('the Activity tab starts with the Agent\'s screen, asleep: the engine shows none, and nothing on it can be pressed', async () => {
 const screen = await nothingYet();
 const asleep = screen.getByRole('complementary', { name: 'Details: SEO' }).getByRole('tabpanel').getByRole('region', { name: 'Agent’s screen' });
 await expect.element(asleep.getByRole('heading', { level: 3, name: 'Agent’s screen' })).toBeVisible();
 await expect.element(asleep.getByText('Nothing is running on the screen right now.')).toBeVisible();
 expect(asleep.element().querySelectorAll('button, a, [tabindex]')).toHaveLength(0);
});

test('an Agent with nothing yet shows the reference\'s empty line on every tab', async () => {
 const screen = await nothingYet();
 const details = screen.getByRole('complementary', { name: 'Details: SEO' });
 const panel = details.getByRole('tabpanel');
 expect(details.element().textContent).toContain('Writes the blog.\u00a0·\u00a0Idle');
 await expect.element(panel.getByText('Nothing done this week yet. Send it a message and it’ll start.')).toBeVisible();
 await details.getByRole('tab', { name: 'Tasks', exact: true }).click();
 await expect.element(panel.getByText('No tasks on the board for this agent yet.')).toBeVisible();
 expect(panel.getByRole('heading').elements()).toHaveLength(0);
 await details.getByRole('tab', { name: 'Files', exact: true }).click();
 await expect.element(panel.getByRole('heading', { name: 'Files 0' })).toBeVisible();
 await expect.element(panel.getByText('No files in this conversation yet. Files you or SEO send in it show up here.')).toBeVisible();
 await details.getByRole('tab', { name: 'Memory', exact: true }).click();
 await expect.element(panel.getByText('Its memory can’t be read right now.')).toBeVisible();
 await details.getByRole('tab', { name: 'Log', exact: true }).click();
 await expect.element(panel.getByRole('heading', { name: /^Log 0/ })).toBeVisible();
 await expect.element(panel.getByText('Nothing in this agent’s log yet.')).toBeVisible();
 await expect.element(panel.getByText('Nothing in the log is ever deleted, not even by an Administrator.')).toBeVisible();
});


// #3996: an Agent's page shows its own usage, read through the Agent part the reader is allowed to see, and says when
// one of its Routines failed on its last run, opening its Routines; an Agent with no failed Routine says nothing.
test('an Agent\'s page shows its own usage and says when a Routine failed on its last run', async () => {
 const usage = { state: 'found', input: 1200, output: 34, sessions: 2, cost: 0.77, actual: 0.6, apiCalls: 5, daily: [], models: [], skills: [], tools: [], byKind: null };
 const failed = { id: 'r1', name: 'Weekly report', prompt: 'Report', lastStatus: 'failed' };
 const passed = { id: 'r2', name: 'Morning brief', prompt: 'Brief', lastStatus: 'ok' };
 const fetchMock = vi.fn(async (url: string) => {
  const address = String(url);
  if (address.includes('part=agentUsage')) {
   if (address.includes('kept=1')) return new Response(JSON.stringify({ kept: false }), { status: 200 });
   return new Response(JSON.stringify({ data: { state: 'found', usage }, readAt: 1 }), { status: 200 });
  }
  if (address.includes('/api/agent-routines?')) return new Response(JSON.stringify({ routines: [failed, passed] }), { status: 200 });
  return new Response('{}', { status: 404 });
 });
 vi.stubGlobal('fetch', fetchMock);
 const screen = await render(<><div className="gw"><div className="sov">
  <AgentUsagePart company="co-1" agent="ag-1" asked={1}/>
  <AgentNeeds company="co-1" agent="ag-1" slug="rs-learning"/>
 </div></div></>);
 await expect.element(screen.getByRole('heading', { name: /Usage Last 30 days/ })).toBeVisible();
 const figure = (name: string) => document.querySelector(`[data-figure="${name}"] dd`)?.textContent;
 await expect.poll(() => figure('tokens')).toBe('1,234');
 expect([figure('tokens'), figure('apiCalls'), figure('cost'), figure('sessions')]).toEqual(['1,234', '5', '$0.77', '2']);
 expect(screen.container.querySelector('[role="status"]')?.querySelector('[data-figure]')).toBeNull();
 await expect.element(screen.getByText('Needs your attention: Weekly report failed on its last run.')).toBeVisible();
 const open = screen.getByRole('link', { name: 'Open its routines' });
 await expect.element(open).toHaveAttribute('href', '/c/rs-learning/agents/ag-1/routines');
 await screen.unmount();
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const address = String(url);
  if (address.includes('part=agentUsage')) return new Response(JSON.stringify(address.includes('kept=1') ? { kept: false } : { data: { state: 'found', usage }, readAt: 1 }), { status: 200 });
  if (address.includes('/api/agent-routines?')) return new Response(JSON.stringify({ routines: [passed] }), { status: 200 });
  return new Response('{}', { status: 404 });
 }));
 const quiet = await render(<><div className="gw"><div className="sov"><AgentNeeds company="co-1" agent="ag-1" slug="rs-learning"/></div></div></>);
 await expect.poll(() => !document.querySelector('[data-routine-failed]')).toBe(true);
 expect(quiet.getByRole('link', { name: 'Open its routines' }).elements()).toHaveLength(0);
});

// #4011: while its usage is read, the section is the busy region and says so in words; the drawn lines are only a picture.
test('an Agent\'s usage says it is loading while it is read, and stops once the figures are in', async () => {
 const usage = { state: 'found', input: 1200, output: 34, sessions: 2, cost: 0.77, actual: 0.6, apiCalls: 5, daily: [], models: [], skills: [], tools: [], byKind: null };
 let answer!: () => void; const answered = new Promise<void>(resolve => { answer = resolve; });
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (String(url).includes('kept=1')) return new Response(JSON.stringify({ kept: false }), { status: 200 });
  await answered;
  return new Response(JSON.stringify({ data: { state: 'found', usage }, readAt: 1 }), { status: 200 });
 }));
 const screen = await render(<div className="gw"><div className="sov"><AgentUsagePart company="co-1" agent="ag-loading" asked={1}/></div></div>);
 const section = screen.getByRole('region', { name: /Usage Last 30 days/ });
 await expect.element(section).toHaveAttribute('aria-busy', 'true');
 await expect.element(section.getByText('Loading usage')).toBeInTheDocument();
 expect(section.element().querySelector('.sk-hold')?.getAttribute('aria-hidden')).toBe('true');
 answer();
 await expect.poll(() => section.element().querySelector('[data-figure="tokens"] dd')?.textContent).toBe('1,234');
 await expect.element(section).not.toHaveAttribute('aria-busy');
 expect(section.getByText('Loading usage').elements()).toHaveLength(0);
});

// #4149: its loading and unread words share one status region, so a screen reader hears the change; the figures are outside it.
test('an Agent\'s usage announces loading then unread in one status region', async () => {
 let answer!: (response: Response) => void;
 const pending = new Promise<Response>(resolve => { answer = resolve; });
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (String(url).includes('kept=1')) return new Response(JSON.stringify({ kept: false }), { status: 200 });
  return pending;
 }));
 const screen = await render(<div className="gw"><div className="sov"><AgentUsagePart company="co-1" agent="ag-unread" asked={1}/></div></div>);
 const status = screen.container.querySelector('[role="status"]');
 await expect.poll(() => status?.textContent).toBe('Loading usage');
 expect(status!.querySelector('dl, [data-figure]')).toBeNull();
 answer(new Response('{}', { status: 500 }));
 await expect.poll(() => status?.textContent).toBe('The Agent’s usage can’t be read right now.');
 expect(screen.container.querySelector('[role="status"]')).toBe(status);
 expect(status!.querySelector('dl, [data-figure]')).toBeNull();
});
