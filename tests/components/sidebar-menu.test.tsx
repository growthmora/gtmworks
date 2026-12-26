import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import SidebarChats, { type SidebarAgent } from '@/app/sidebar-chats';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { agentRenamed } from '@/app/agent-renames';
import { SidebarLive } from '@/app/sidebar-live';
import { SidebarViewProvider } from '@/app/sidebar-view';
import type { AgentFaceState } from '@/lib/agent-face-states';
import type { SidebarChat } from '@/lib/sidebar-chats';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(async () => { Object.assign(document.documentElement, { lang: 'en', dir: 'ltr' }); await page.viewport(1440, 900); });

// #2080 (ADR 0041 items 1 to 3): the menu lists each Agent once. Pressing its face opens its Team chat (/team/<agent>); a
// pen on the face opens a new private Conversation (/chat/<agent>) and a Viewer has none; the Team chats' own section is
// gone, and its new-arrival mark is on the face. The menu the Shell draws is app/sidebar-chats.tsx.
const agents: SidebarAgent[] = [{ id: 'reach', name: 'Reach', is_default: false, fresh: false }, { id: 'lead', name: 'Lead', is_default: true, fresh: false }];
const menu = async ({ team = {}, writer = true }: { team?: Record<string, string>, writer?: boolean } = {}) => {
 return render(<><AgentAboutsValue abouts={{ reach: 'Runs the ads.' }}><div className="gw"><aside className="sidebar is-open">
  <SidebarChats slug="rs" company="co-1" agents={agents} owner={false} writer={writer} team={team}/>
 </aside></div></AgentAboutsValue></>);
};

// One list of Agents, headed with the Agents' own word, at a phone's width and a desktop's: no second
// section of Team chats.
for (const width of [390, 1440]) test(`the menu holds one list of Agents and no Team chat section at ${width}`, async () => {
 await page.viewport(width, 900);
 const screen = await menu();
 await expect.element(screen.getByRole('heading', { name: 'Agents' })).toBeVisible();
 expect(document.querySelectorAll('h2.sb-label')).toHaveLength(1);
 expect(document.querySelector('#sb-team')).toBeNull();
 expect(document.querySelectorAll('a[href="/c/rs/team/reach"]')).toHaveLength(1);
});

// Pressing an Agent's face opens its Team chat, and a screen reader hears so; an unread Team chat says so too, as a dot on
// the face.
test('an Agent\'s tile opens its Team chat, named so, with no mark while nothing is new', async () => {
 const screen = await menu();
 const tile = screen.getByRole('link', { name: 'Team chat with Reach · Runs the ads. · Idle' });
 await expect.element(tile).toBeVisible();
 await expect.element(tile).toHaveAttribute('href', '/c/rs/team/reach');
 expect(document.querySelector('[data-new]')).toBeNull();
});

test('a Team chat with news marks its Agent\'s face, and no other', async () => {
 const screen = await menu({ team: { reach: '2026-12-08T09:00:00Z' } });
 await expect.element(screen.getByRole('link', { name: 'Team chat with Reach · New messages · Runs the ads. · Idle' })).toBeVisible();
 expect(document.querySelectorAll('[data-new]')).toHaveLength(1);
 expect(document.querySelector('.agent-tile[data-agent=reach] [data-new]')).not.toBeNull();
});

// The pen on each face opens a new private Conversation with that Agent.
test(`each face has a pen to a new private Conversation with its Agent`, async () => {
 const screen = await menu();
 const [reach, lead] = ['New private conversation with Reach', 'New private conversation with Lead'];
 await expect.element(screen.getByRole('link', { name: reach })).toHaveAttribute('href', '/c/rs/chat/reach');
 await expect.element(screen.getByRole('link', { name: lead })).toHaveAttribute('href', '/c/rs/chat/lead');
 // A pen is a sibling of its tile, never inside the link: one press, one door.
 expect(document.querySelectorAll('a a')).toHaveLength(0);
});

test('a Viewer\'s menu has the faces and no pen', async () => {
 const screen = await menu({ writer: false });
 await expect.element(screen.getByRole('link', { name: /^Team chat with Lead/ })).toBeVisible();
 expect(document.querySelectorAll('.agent-tile[data-agent]')).toHaveLength(2);
 expect(document.querySelector('.agent-cell__pen')).toBeNull();
 expect(document.querySelector('a[href^="/c/rs/chat/"]')).toBeNull();
});

// #3139: Settings at their own address re-read only their page after a rename, so the menu, drawn by the Company's layout,
// still lists the old name. The name the save kept is drawn at once and a second rename follows it; each new read of the
// layout stands over it, whatever name it carries: a later name, or the old name given back by someone since.
test('a name saved in this tab is drawn in the menu at once, until the layout is read again', async () => {
 const listed = (name: string): SidebarAgent[] => [{ id: 'renamed', name, is_default: false, fresh: false }];
 const frame = (name: string) => <><AgentAboutsValue abouts={{}}><div className="gw"><aside className="sidebar is-open">
  <SidebarChats slug="rs" company="co-1" agents={listed(name)} owner={false} writer team={{}}/>
 </aside></div></AgentAboutsValue></>;
 const screen = await render(frame('FAQ Tuesday'));
 const name = () => document.querySelector('.agent-tile[data-agent=renamed] .agent-tile__name')?.textContent;
 expect(name()).toBe('FAQ Tuesday');
 agentRenamed('renamed', 'Docs Desk');
 await expect.poll(name).toBe('Docs Desk');
 await expect.element(screen.getByRole('link', { name: 'Team chat with Docs Desk · Idle' })).toBeVisible();
 agentRenamed('renamed', 'Docs Corner');
 await expect.poll(name).toBe('Docs Corner');
 // The layout read again, after someone gave the Agent its old name back: that read is drawn, not this tab's save.
 await screen.rerender(frame('FAQ Tuesday'));
 await expect.poll(name).toBe('FAQ Tuesday');
 agentRenamed('renamed', 'Docs Desk');
 await expect.poll(name).toBe('Docs Desk');
 await screen.rerender(frame('Someone Else\'s Name'));
 await expect.poll(name).toBe('Someone Else\'s Name');
});

// #4436: an Agent is one line, 28 px on a computer: its face, its name, and Main where it is so. Its state is in the face's
// mark, the tooltip and the accessible name, and New agent is the head's +, the Owner's alone.
const many = (count: number): SidebarAgent[] => Array.from({ length: count }, (_, at) => ({ id: `a${at}`, name: at ? `Agent ${at}` : 'Lead', is_default: !at, fresh: false }));
const crew = (count: number, { owner = true, states = {}, team = {}, chats, unopened = [] }: { owner?: boolean, states?: Record<string, AgentFaceState>, team?: Record<string, string>, chats?: SidebarChat[], unopened?: number[] } = {}) =>
 <SidebarLive company="co-1" person="p-1" agents={many(count).map(agent => agent.id)} states={states}><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: null, revision: 0 }} agents={[]} drawn={['agents']}>
  <div className="gw app-layout has-rail"><aside className="sidebar is-open"><div className="sb-scroll"><SidebarChats slug="rs" company="co-1" agents={many(count).map((agent, at) => ({ ...agent, fresh: unopened.includes(at) }))} owner={owner} writer team={team} chats={chats} person="p-1"/></div></aside></div>
 </SidebarViewProvider></SidebarLive>;
const listed = () => [...document.querySelectorAll('.agent-tile[data-agent]')].map(tile => tile.getAttribute('data-agent'));

test('an Agent is one 28 px line that says its state in its tooltip and name, and New agent is the Owner\'s +', async () => {
 const screen = await render(crew(5, { states: { a1: 'working' } }));
 const tile = screen.getByRole('link', { name: 'Team chat with Agent 1 · Working' });
 await expect.element(tile).toHaveAttribute('title', 'Agent 1 · Working');
 for (const each of document.querySelectorAll('.agent-cell')) expect(each.getBoundingClientRect().height).toBe(28);
 expect(tile.element().textContent).toBe('Agent 1');
 expect(document.querySelector('[data-agent=a0]')!.textContent).toBe('LeadMain');
 await expect.element(screen.getByRole('link', { name: 'New agent' })).toHaveAttribute('href', '/c/rs/chat?new=agent');
 await screen.rerender(crew(5, { owner: false }));
 await expect.element(screen.getByRole('link', { name: 'New agent' })).not.toBeInTheDocument();
});

test('of more than eight Agents six show, with every one that waits, works or has something new, then the number more', async () => {
 const screen = await render(crew(8));
 expect(listed()).toHaveLength(8);
 await screen.rerender(crew(18, { states: { a14: 'working', a15: 'waiting', a3: 'asleep' }, team: { a16: '2026-12-08T09:00:00Z' } }));
 await expect.poll(listed).toEqual(['a0', 'a1', 'a2', 'a14', 'a15', 'a16']);
 const more = screen.getByRole('button', { name: '12 more' });
 await expect.element(more).toHaveAttribute('aria-expanded', 'false');
 await more.click();
 expect(listed()).toHaveLength(18);
 await screen.getByRole('button', { name: 'Show less' }).click();
 expect(listed()).toHaveLength(6);
});

test('the three Agents the reader used last stay in sight beside any number not opened yet, in the list\'s order (#5248)', async () => {
 const chat = (agent: number, day: number, theirs = {}): SidebarChat => ({ id: `c${agent}`, title: 'Brief', agent: `a${agent}`, at: `2026-12-0${day}T09:00:00Z`, ...theirs });
 // An Administrator's list holds another person's chat too, the newest of all: its Agent is not one the reader uses.
 const chats = [chat(17, 9, { owner: 'p-2', ownerName: 'Layla' }), chat(2, 3), chat(14, 6), chat(1, 5), chat(16, 4)];
 const screen = await render(crew(18, { chats, unopened: [4, 5, 6, 7, 8, 9] }));
 await expect.poll(listed).toEqual(['a0', 'a1', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a14', 'a16']);
 await expect.element(screen.getByRole('button', { name: '8 more' })).toBeVisible();
});

test('the fold gives one line of small faces on a computer, and on a phone, which starts with the faces, the names with their pens', async () => {
 vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ view: null, revision: 1 })));
 const screen = await render(crew(18));
 const fold = screen.getByRole('button', { name: 'Agent names' });
 const lines = () => new Set([...document.querySelectorAll('.agent-cell')].map(cell => Math.round(cell.getBoundingClientRect().top))).size;
 await expect.element(fold).toHaveAttribute('aria-expanded', 'true');
 await fold.click();
 await expect.element(fold).toHaveAttribute('aria-expanded', 'false');
 expect([listed().length, lines()]).toEqual([6, 1]);
 expect(document.querySelector('.agent-grid')!.getBoundingClientRect().height).toBe(32);
 await expect.element(screen.getByRole('link', { name: 'Team chat with Agent 1 · Idle' })).toBeVisible();
 await screen.getByRole('button', { name: '12 more' }).click();
 expect(listed(), 'a mouse reaches every face').toHaveLength(18);
 expect(lines()).toBeGreaterThan(1);
 await screen.getByRole('button', { name: 'Show less' }).click();
 expect([listed().length, lines()]).toEqual([6, 1]);
 // The computer's faces are its own choice; so are the phone's names.
 await page.viewport(390, 844);
 await expect.poll(() => listed().length).toBe(18);
 await expect.element(fold).toHaveAttribute('aria-expanded', 'false');
 expect(lines()).toBe(1);
 await expect.element(screen.getByText('Agent 1', { exact: true })).toBeVisible();
 const row = document.querySelector('.agent-grid')!;
 expect(row.scrollWidth, 'the faces swipe').toBeGreaterThan(row.clientWidth);
 await fold.click();
 await expect.element(screen.getByRole('link', { name: 'New private conversation with Agent 1', exact: true })).toBeVisible();
 expect(lines()).toBe(6);
 await page.viewport(1440, 900);
 await expect.element(fold).toHaveAttribute('aria-expanded', 'false');
 vi.unstubAllGlobals();
});
