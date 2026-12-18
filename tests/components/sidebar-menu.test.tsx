import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import SidebarChats, { type SidebarAgent } from '@/app/sidebar-chats';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { agentRenamed } from '@/app/agent-renames';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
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
