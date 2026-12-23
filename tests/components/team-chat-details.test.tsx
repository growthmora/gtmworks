import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { ComposerPlaceProvider } from '@/app/conversation-composer';
import { AgentAboutsValue } from '@/app/agent-abouts';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { AgentDetailsView } from '@/app/agent-details-server';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #4171: a Team chat draws the Agent's details beside its messages, with the same visible button at the end of its head.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams(), useParams: () => ({ slug: 'rs-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
afterEach(() => { document.cookie = 'gw-details=; max-age=0; path=/'; });

const record: ConversationRecord = { conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
const tabs = { activity: <p>Nothing yet</p>, tasks: <p>No cards</p>, files: <p>No files</p>, memory: <p>No notes</p>, log: <p>No log</p> };
const details: AgentDetailsView = { status: 'idle', tab: 'activity', tabs };
const chat = (detailsOpen = true) => page.viewport(1440, 900).then(() => render(<div className="gw"><AgentAboutsValue abouts={{ 'ag-1': 'Marketing' }}>
 <ComposerPlaceProvider place={{ company: 'co-1', owner: false }}>
  <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', connection_id: 'c-1', name: 'Mona', main: false }} personName="Laila" record={record} writer writing={false} more={false} nextOffset={0} details={details} detailsOpen={detailsOpen}/>
 </ComposerPlaceProvider>
</AgentAboutsValue></div>));

test('a Team chat shows the Agent\'s details beside the messages and its head button hides and shows them', async () => {
 const screen = await chat();
 const panel = screen.getByRole('complementary', { includeHidden: true, name: 'Details: Mona' });
 await expect.element(panel).toBeVisible();
 const hide = screen.getByRole('button', { name: 'Hide details', exact: true });
 await expect.element(hide).toHaveAttribute('aria-controls', 'details');
 await hide.click();
 await expect.element(panel).not.toBeVisible();
 const show = screen.getByRole('button', { name: 'Show details', exact: true });
 await show.click();
 await expect.element(panel).toBeVisible();
});

test('a Team chat the server drew with the kept choice closed starts closed', async () => {
 const screen = await chat(false);
 const panel = screen.getByRole('complementary', { includeHidden: true, name: 'Details: Mona' });
 await expect.element(panel).not.toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Show details', exact: true })).toBeVisible();
});
