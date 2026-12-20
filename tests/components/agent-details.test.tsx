import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { act, type ComponentProps } from 'react';
import AgentChat from '@/app/c/[slug]/chat/[[...agent]]/agent-chat';
import NewChatKey from '@/app/new-chat-key';
import { detailsTabs } from '@/app/agent-details-tabs';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { i18n } from '@/lib/i18n.mjs';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const mona = { id: 'ag-1', connection_id: 'c-1', name: 'Mona', main: true };
const tabs = { activity: <p>Nothing yet</p>, tasks: <p>No cards</p>, files: <p>No files</p>, memory: <p>No notes</p>, log: <p>No log</p> };
const panel = (screen: Awaited<ReturnType<typeof render>>) => screen.getByRole('complementary', { includeHidden: true, name: 'Details: Mona' });
const chat = (width: number) => page.viewport(width, 900).then(() => render(<div className="gw"><><AgentAboutsValue abouts={{ 'ag-1': 'Marketing' }}>
 <AgentChat slug="rs-learning" company="co-1" agent={mona} details={{ status: 'idle', tab: 'activity', tabs }} writer/>
</AgentAboutsValue></></div>));

test('beside the chat the details start open, named for the Agent; the title pill hides and shows them, and Close gives the focus back to it', async () => {
 const screen = await chat(1440);
 const pill = screen.getByRole('button', { name: 'New chat · Details: Mona' });
 const details = panel(screen);
 await expect.element(details).toBeVisible();
 await expect.element(pill).toHaveAttribute('aria-expanded', 'true');
 expect(details.element().textContent).toContain('MonaMainMarketing\u00a0·\u00a0Idle');
 await expect.element(details.getByRole('link', { name: 'Settings for Mona' })).toHaveAttribute('href', '/c/rs-learning/settings?agent=ag-1');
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
 await expect.element(gear).toHaveAttribute('href', '/c/rs-learning/settings?agent=ag-1');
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
