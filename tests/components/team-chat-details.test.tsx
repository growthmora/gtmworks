import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { ComposerPlaceProvider } from '@/app/composer-place';
import { AgentAboutsValue } from '@/app/agent-abouts';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { AgentDetailsView } from '@/app/agent-details-server';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #4171: a Team chat draws the Agent's details beside its messages, hidden and shown by its head (#4548: on a phone by its own button too).
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams(), useParams: () => ({ slug: 'rs-learning' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
afterEach(() => { document.cookie = 'gw-details=; max-age=0; path=/'; });

const record: ConversationRecord = { conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
const tabs = { activity: <p>Nothing yet</p>, tasks: <p>No cards</p>, files: <p>No files</p>, memory: <p>No notes</p>, log: <p>No log</p> };
const details: AgentDetailsView = { status: 'idle', tab: 'activity', tabs };
const chat = (width = 1440) => page.viewport(width, 900).then(() => render(<div className="gw"><AgentAboutsValue abouts={{ 'ag-1': 'Marketing' }}>
 <ComposerPlaceProvider place={{ company: 'co-1', owner: false }}>
  <TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', connection_id: 'c-1', name: 'Mona', main: false }} personName="Laila" record={record} writer writing={false} more={false} nextOffset={0} details={details}/>
 </ComposerPlaceProvider>
</AgentAboutsValue></div>));

test('a Team chat shows the Agent\'s details beside the messages, and its title hides and shows them', async () => {
 const screen = await chat();
 const panel = screen.getByRole('complementary', { includeHidden: true, name: 'Details: Mona' });
 await expect.element(panel).toBeVisible();
 const title = screen.getByRole('button', { name: /· Details: Mona$/ });
 await title.click();
 await expect.element(panel).not.toBeVisible();
 await title.click();
 await expect.element(panel).toBeVisible();
 // The head has its own way to a new private chat, so the panel gives no second one.
 expect(panel.element().querySelector('.dp-pen')).toBeNull();
});

test('a Team chat opened with the kept choice closed starts closed', async () => {
 document.cookie = 'gw-details=0; path=/';
 const screen = await chat();
 await expect.element(screen.getByRole('complementary', { includeHidden: true, name: 'Details: Mona' })).not.toBeVisible();
});

test('on a phone the Team chat\'s head keeps its button for the details', async () => {
 const screen = await chat(390);
 const show = screen.getByRole('button', { name: 'Show details', exact: true });
 await show.click();
 await expect.element(screen.getByRole('complementary', { name: 'Details: Mona' })).toBeVisible();
});
