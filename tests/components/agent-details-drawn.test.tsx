import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { AgentDetailsTab, type AgentDetailsView } from '@/app/agent-details-drawn';
import { readsApart } from './reads-apart';
import '@/app/shell.css';

// #5784: an Agent's details arrive as plain data, the same from the page and from a screen's route, and the browser draws each tab from
// them. What each part of a tab then reads by itself is its own test's: here every such read stays open.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/chat/ag-1', useSearchParams: () => new URLSearchParams(), useParams: () => ({ slug: 'pq' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
let asked: string[] = [];
beforeEach(() => { asked = []; vi.stubGlobal('fetch', readsApart(url => { asked.push(url); return new Promise<Response>(() => {}); })); });
afterEach(() => { vi.unstubAllGlobals(); });

const entry: AgentDetailsView['log']['entries'][number] = { id: 1, at: '2026-12-30T10:00:00.000Z', who: { kind: 'person', id: 'p-1', name: 'Omar' }, act: ['logActAgentProvided'], obj: 'Mona', link: { kind: 'agent', id: 'ag-1' } };
const read: AgentDetailsView = { status: 'idle', tab: 'activity', of: { company: 'co-1', companyName: 'Harbour Courses', slug: 'pq', agent: 'ag-1', name: 'Mona', me: 'p-1', role: 'owner' }, run: null, recent: [], log: { entries: [], count: 0 }, unread: false };
/** As it arrives from the route: through JSON. */
const arrived = (over: Partial<AgentDetailsView> = {}) => JSON.parse(JSON.stringify({ ...read, ...over })) as AgentDetailsView;
const draw = (view: AgentDetailsView, tab: AgentDetailsView['tab']) => render(<div className="gw"><AgentDetailsTab view={view} tab={tab}/></div>);

test('what the Agent did lately and its log are drawn from the entries that arrived, and an empty one says so', async () => {
 const lately = await draw(arrived({ recent: [entry] }), 'activity');
 await expect.poll(() => lately.container.querySelector('.panel-row__t')?.textContent).toMatch(/^Omar set up the agent .*Mona/);
 await lately.unmount();
 const log = await draw(arrived({ log: { entries: [entry], count: 7 } }), 'log');
 await expect.poll(() => log.container.querySelector('.lg-act')?.textContent).toBe('set up the agent');
 expect(log.container.querySelector('.lg-obj a')?.getAttribute('href')).toMatch(/^\/c\/pq\//);
 expect(log.container.querySelector('.dp-label')?.textContent).toMatch(/^Log 7/);
 await log.unmount();
 const none = await draw(arrived(), 'log');
 expect(none.container.querySelector('.panel-empty')).not.toBeNull();
 await none.unmount();
 // A log the server could not read arrives as that, and says so in both tabs (#5845).
 for (const tab of ['activity', 'log'] as const) {
  const unread = await draw(arrived({ unread: true }), tab);
  await expect.element(unread.getByRole('alert').filter({ hasText: 'The Agent’s log can’t be read right now.' })).toBeVisible();
  await unread.unmount();
 }
});

test('the files of the Conversation it is opened from are read, and outside one there are none to read', async () => {
 const from = await draw(arrived({ of: { ...read.of, conversation: 'c-1', own: true } }), 'files');
 await expect.poll(() => asked.some(url => url.includes('c-1'))).toBe(true);
 await from.unmount(); asked = [];
 const outside = await draw(arrived(), 'files');
 await expect.element(outside.getByText('Mona', { exact: false }).first()).toBeVisible();
 expect(asked.some(url => url.includes('c-1'))).toBe(false);
});

test('an Agent\'s Library is a Manager\'s and an Owner\'s to read, never a Contributor\'s or a Viewer\'s', async () => {
 const reads: Record<string, boolean> = {};
 for (const role of ['owner', 'manager', 'contributor', 'viewer']) {
  asked = [];
  const screen = await draw(arrived({ of: { ...read.of, role } }), 'files');
  await new Promise(done => setTimeout(done, 100));
  reads[role] = asked.some(url => url.startsWith('/api/agent-files')); await screen.unmount();
 }
 expect(reads).toEqual({ owner: true, manager: true, contributor: false, viewer: false });
});
