import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { CommandSearch, SearchBoxButton } from '@/app/command-search';
import { CompanyHere } from '@/app/company-here';
import { planOpenEvent } from '@/lib/plan-board-open';
import { takeComposerFocus } from '@/lib/composer-focus';
import { useTaskSteps } from '@/app/task-steps';
import { soughtWords } from '@/lib/team-chat-sought';
import { registerSave, restoreDraft, seedDraft, setDraftValue } from '@/app/settings-draft';
import { AppsContext } from '@/app/apps-sheet-open';
import { useSignedIn } from '@/app/company-apps-read';
import { readyRoleNames } from '@/lib/ready-roles';
import { agentRenamed, agentsRead } from '@/app/agent-renames';
import '@/app/globals.css';

const push = vi.fn();
// The page's address below the Company layout, which the Shell's place reads: the Company's home unless a test opens another.
const segments = vi.hoisted(() => ({ now: [] as string[] }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), useSelectedLayoutSegments: () => segments.now }));
vi.mock('@/components/agent-face', () => ({ AgentFace: ({ agent }: { agent: string }) => <span data-face={agent}/> }));
const conversations = async () => [
 { id: 'cv-1', title: 'Launch-week report', agent: 'mira', agentName: 'Mira', at: '2026-12-03T10:00:00Z' },
 { id: 'cv-2', title: 'Weekly plan', agent: 'lead', agentName: 'Lead', at: '2026-12-02T10:00:00Z' },
];
const messages = async () => ({ items: [], failed: false });

const agents = [{ id: 'lead', name: 'Lead', main: true }, { id: 'mira', name: 'Mira', main: false }];
const drawn = (role: string, writer: boolean, installOwner = false) => render(<>
 <button type="button">Before</button><SearchBoxButton/>
 <CommandSearch slug="pq" company="co-1" person={`p-${role}`} role={role} writer={writer} installOwner={installOwner} agents={agents} conversations={conversations} messages={messages}/>
</>);
// Each row's name and line; a Conversation's time at the row's end follows the reader's clock and is left out.
const names = (screen: Awaited<ReturnType<typeof drawn>>) => screen.getByRole('option').elements().map(option => option.querySelector('.pal__t')?.textContent);

beforeEach(() => { push.mockClear(); localStorage.clear(); segments.now = []; agentsRead(['lead','mira']); });

test('Ctrl K opens the box from anywhere; typing narrows, arrows move, Enter opens the Conversation found by its title', async () => {
 const screen = await drawn('contributor', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 const field = screen.getByRole('combobox', { name: 'Search' });
 await expect.element(field).toHaveFocus();
 await expect.element(screen.getByRole('dialog', { name: 'Search' })).toBeVisible();
 await userEvent.type(field, 'week');
 await expect.poll(() => names(screen)).toEqual(['Launch-week reportMira · Earlier', 'Weekly planLead · Earlier']);
 await expect.element(screen.getByRole('group', { name: 'Conversations' })).toBeVisible();
 await expect.element(field).toHaveAttribute('aria-activedescendant', 'pal-o0');
 await userEvent.keyboard('{ArrowDown}');
 await expect.element(field).toHaveAttribute('aria-activedescendant', 'pal-o1');
 await expect.element(screen.getByRole('option', { name: /Weekly plan/ })).toHaveAttribute('aria-selected', 'true');
 await userEvent.keyboard('{ArrowUp}{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/conversations/cv-1');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 // What was opened is first under Recent the next time, with its kind, once the words that found it are gone (#5370).
 await userEvent.keyboard('{Control>}k{/Control}{Backspace}');
 await expect.poll(() => names(screen)).toEqual(['Launch-week reportConversation · Mira · Earlier']);
});

// #2392: the box lives in the page only while it is open. A box of its own at every page load was put into the body as
// the page hydrated, and React could take it for a node it did not draw.
test('the box is not in the page until it is opened, and leaves it when it closes', async () => {
 const screen = await drawn('contributor', true);
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.element(screen.getByRole('dialog', { name: 'Search' })).toBeVisible();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

// #1551: a hit inside a message is listed under "In messages", with the Engine's snippet, after the Conversations, in
// today's title and Agent; one whose Conversation the names already list is not shown twice.
test('a word inside a message is listed under "In messages", but a Conversation found by its name is not shown twice', async () => {
 const hits = async (_company: string, words: string) => ({ items: words === 'weekly'
  ? [{ id: 'cv-2', snippet: 'in its own Conversation' }, { id: 'cv-1', snippet: 'another Conversation' }]
  : [{ id: 'cv-2', snippet: 'the Reels Ideas for next week' }], failed: false });
 const screen = await render(<>
  <CommandSearch slug="pq" company="co-1" person="p-hits" role="contributor" writer agents={agents} conversations={conversations} messages={hits}/>
 </>);
 await userEvent.keyboard('{Control>}k{/Control}');
 const field = screen.getByRole('combobox');
 await userEvent.type(field, 'weekly');
 // cv-2 is found by its name, so its hit is not listed again; cv-1 is here only from inside a message.
 await expect.poll(() => names(screen)).toEqual(['Weekly planLead · Earlier', 'Launch-week reportanother Conversation · Earlier']);
 await expect.element(screen.getByRole('group', { name: 'In messages' })).toBeVisible();
 await userEvent.fill(field, 'reels');
 const group = screen.getByRole('group', { name: 'In messages' });
 await expect.element(group.getByRole('option', { name: /Weekly plan.*Reels Ideas/ })).toBeVisible();
 await expect.element(screen.getByRole('group', { name: 'Conversations' })).not.toBeInTheDocument();
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/conversations/cv-2');
});

// #1551, Claude review round 1: the four shown under "In messages" are counted after the hits whose Conversations the
// names already list are dropped, so four name matches cannot hide the only hit inside a message.
test('four names cannot hide the hit inside a message', async () => {
 const named = ['Reels one', 'Reels two', 'Reels three', 'Reels four'].map((title, at) => ({ id: `cv-n${at}`, title, agent: 'mira', agentName: 'Mira', at: '2026-12-03T10:00:00Z' }));
 const only = { id: 'cv-5', title: 'Weekly plan', agent: 'lead', agentName: 'Lead', at: '2026-12-02T10:00:00Z' };
 const all = async () => [...named, only];
 const hits = async () => ({ items: [...named.map((chat, at) => ({ id: chat.id, snippet: `named ${at}` })), { id: only.id, snippet: 'the one Reels idea' }], failed: false });
 const screen = await render(<>
  <CommandSearch slug="pq" company="co-1" person="p-named" role="contributor" writer agents={agents} conversations={all} messages={hits}/>
 </>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'reels');
 const group = screen.getByRole('group', { name: 'In messages' });
 await expect.element(group.getByRole('option', { name: /Weekly plan.*the one Reels idea/ })).toBeVisible();
 // The four names stay under Conversations, and only the fifth is under "In messages".
 await expect.poll(() => names(screen).length).toBe(5);
});

// #5082: Agents of an earlier release cannot search their Team chats yet, which is no read that failed.
test('Team chats that wait for the Agents to be updated are said so, with what was found', async () => {
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-older" role="viewer" writer={false} agents={agents} conversations={conversations} messages={async () => ({ items: [{ id: 'cv-2', snippet: 'my own heron' }], team: [], failed: false, older: true })}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'heron');
 await expect.element(screen.getByText('Messages in Team chats can be searched once your Company’s Agents are updated.')).toBeInTheDocument();
 expect(names(screen)).toEqual(['Weekly planmy own heron · Earlier']);
});

// #5082: after the person's own Conversations, the messages of Team chats, each with its Agent, what chat it is, who said it and
// their words; pressed, it opens that chat at that message and leaves nothing of it in this browser.
test('a message of a Team chat says its Agent, who said it and the words, and opens the chat at it', async () => {
 const at = new Date().toISOString();
 const hits = async () => ({ items: [{ id: 'cv-2', snippet: 'my own heron' }], team: [
  { agent: 'mira', message: 71, who: 'Omar Adel', at, snippet: '…which heron fits?' }, { agent: 'mira', message: 72, who: 'Mira', at, snippet: 'The heron «طائر» fits' },
  { agent: 'lead', message: 9, who: '', at: new Date(Date.now() - 86_400_000).toISOString(), snippet: 'heron' }, { agent: 'unseen', message: 3, who: 'Nour', at, snippet: 'a hidden heron' }], failed: true });
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-team" role="viewer" writer={false} agents={agents} conversations={conversations} messages={hits}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 const field = screen.getByRole('combobox');
 await userEvent.type(field, 'heron');
 await expect.poll(() => names(screen)).toEqual(['Weekly planmy own heron · Earlier', 'Mira Team chatOmar Adel: …which heron fits?', 'Mira Team chatMira: The heron «طائر» fits', 'Lead Team chatMember: heron']);
 const rows = screen.getByRole('group', { name: 'In messages' }).getByRole('option').elements();
 expect(rows.map(row => row.querySelector('[data-face]')?.getAttribute('data-face'))).toEqual(['lead', 'mira', 'mira', 'lead']);
 expect(rows[3].querySelector('time')?.textContent).toBe('Yesterday');
 // Each name and the words keep their own direction, and what could not be searched is said with the rest in place.
 expect([...rows[2].querySelectorAll('.pal__said bdi')].every(name => name.getAttribute('dir') === 'auto')).toBe(true);
 await expect.element(screen.getByText('Messages could not all be searched just now.')).toBeInTheDocument();
 await userEvent.keyboard('{ArrowDown}{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/team/mira?message=71');
 expect(soughtWords(71)).toBe('heron');
 expect(JSON.stringify({ ...localStorage })).not.toMatch(/heron|71/);
});

// #5299: a hit in the person's own Conversation opens it at its message; what was said stays out of the browser.
test('a message of a private Conversation opens the chat at it, and the Conversation is kept under Recent by its own name', async () => {
 push.mockClear(); takeComposerFocus('/c/pq/conversations/cv-2');
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-own-hit" role="viewer" writer={false} agents={agents} conversations={conversations} messages={async () => ({ items: [{ id: 'cv-2', snippet: 'my own heron', message: 88 }, { id: 'cv-1', snippet: 'a heron beside a call' }], team: [], failed: false })}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'heron');
 await expect.element(screen.getByRole('option', { name: /my own heron/ })).toHaveAttribute('aria-selected', 'true');
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/conversations/cv-2?message=88');
 expect(soughtWords(88)).toBe('heron');
 // What was said is read where it stands: the cursor is not asked into the message box.
 expect(takeComposerFocus('/c/pq/conversations/cv-2')).toBeNull();
 expect(JSON.stringify({ ...localStorage })).not.toMatch(/heron|88/);
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.element(screen.getByRole('option', { name: /^Weekly plan/ })).toBeVisible();
 // One with no message of its own opens the chat as it did.
 await userEvent.type(screen.getByRole('combobox'), 'heron');
 await screen.getByRole('option', { name: /beside a call/ }).click();
 expect(push).toHaveBeenLastCalledWith('/c/pq/conversations/cv-1');
});

// #5304: a Conversation marked Done is looked for as much as one still in the list, and says that it was put away.
test('an archived Conversation is found by its name and by its words, after the others, says so, and opens', async () => {
 const away = [{ id: 'cv-8', title: 'Week of the fair', agent: 'mira', agentName: 'Mira', at: '2026-11-20T10:00:00Z' }, { id: 'cv-9', title: 'Stand and prices', agent: 'lead', agentName: 'Lead', at: '2026-11-19T10:00:00Z' }];
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-away" role="contributor" writer agents={agents} conversations={conversations}
  messages={async (_, q) => ({ items: q === 'week' ? [{ id: 'cv-9', snippet: 'the week it opens', message: 41 }] : [], away: q === 'week' ? away : [], failed: false })}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'week');
 await expect.poll(() => names(screen)).toEqual(['Launch-week reportMira · Earlier', 'Weekly planLead · Earlier', 'Week of the fairArchived · Mira · Earlier', 'Stand and pricesArchived · the week it opens · Earlier']);
 await expect.element(screen.getByRole('group', { name: 'In messages' }).getByRole('option')).toHaveAttribute('title', 'Stand and prices · Archived · the week it opens · Earlier');
 await screen.getByRole('option', { name: /^Stand and prices/ }).click();
 expect(push).toHaveBeenLastCalledWith('/c/pq/conversations/cv-9?message=41');
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'week');
 await screen.getByRole('option', { name: /^Week of the fair/ }).click();
 expect(push).toHaveBeenLastCalledWith('/c/pq/conversations/cv-8');
});

// #5304: a Task that holds the words typed somewhere in its title is answered before the Plan board, whose card has them as its name.
test('a Plan card with the name typed is the row highlighted, though it comes in after a Task that only holds the words', async () => {
 const asked: string[] = []; let plan: (response: Response) => void = () => {};
 vi.stubGlobal('fetch', (address: string) => {
  if (address.includes('/plan/addon/api/search')) { asked.push(address); return new Promise<Response>(done => { plan = done; }); }
  return Promise.resolve(Response.json({ boards: [], cards: address.startsWith('/api/board/every') ? [{ id: 't7', title: 'Prices for the tasting box' }] : [] }));
 });
 onTestFinished(() => { vi.unstubAllGlobals(); });
 let read = 0;
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-late-card" role="contributor" writer plan agents={agents} conversations={conversations} messages={async () => { read++; return { items: [], failed: false }; }}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.fill(screen.getByRole('combobox'), 'tasting box');
 await expect.element(screen.getByRole('option', { name: /^Prices for the tasting box/ })).toBeVisible();
 await expect.poll(() => [read, asked.length]).toEqual([1, 1]);
 // The box asks for cards by their names alone.
 expect(new URL(asked[0], 'http://app').searchParams.get('names')).toBe('1');
 plan(Response.json({ boards: [], cards: [{ id: 'c3', name: 'Tasting box for subscribers', archived: true, list: { name: 'Ideas' }, board: { name: 'Autumn' } }] }));
 await expect.poll(() => names(screen)).toEqual(['Tasting box for subscribersArchived · Ideas · Autumn', 'Prices for the tasting box']);
 await expect.element(screen.getByRole('option', { name: /^Tasting box for subscribers/ })).toHaveAttribute('aria-selected', 'true');
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenLastCalledWith('/c/pq/plan/c/c3');
});

test('Esc closes it and gives the focus back where it was; the sidebar button opens it too', async () => { const screen = await drawn('owner', true);
 const before = screen.getByRole('button', { name: 'Before' });
 await before.click();
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.element(screen.getByRole('combobox')).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 await expect.element(before).toHaveFocus();
 await screen.getByRole('button', { name: 'Search or jump to…', exact: true }).click();
 await expect.element(screen.getByRole('combobox')).toHaveFocus();
});

test('a Contributor is offered no Administrator setting or action', async () => {
 const contributor = await drawn('contributor', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(contributor.getByRole('combobox'), 'backup');
 await expect.element(contributor.getByRole('status')).toHaveTextContent('Nothing matches “backup”');
 await userEvent.fill(contributor.getByRole('combobox'), 'agent');
 await expect.poll(() => names(contributor)).not.toContain('Make a new agent');
});

test('an Administrator is offered the Administrator settings, and Enter opens one in the settings overlay', async () => {
 const owner = await drawn('owner', true, true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(owner.getByRole('combobox'), 'backup');
 await expect.element(owner.getByRole('option', { name: /Backup/ })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/settings?section=backup');
});

// #2063: an Agent's Tools and skills is offered under Settings, with where it sits, and Enter opens that Agent's page
// at its group.
test('typing "skills" offers an Agent\'s Tools and skills, and Enter opens the Agent\'s page at its group', async () => {
 const screen = await drawn('owner', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'skills');
 const option = screen.getByRole('option', { name: /Tools and skills of Lead/ });
 await expect.element(option).toBeVisible();
 await expect.poll(() => names(screen)).toContain('Tools and skills of LeadAgents');
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/agents/lead/tools#set-h-tools');
});

// #917: Backup is the install owner's alone, whatever their Role, so a Contributor who is the install owner is offered
// it, while an Administrator who is not the install owner is offered none.
test('Backup is offered to the install owner alone, whatever their Role', async () => {
 const owner = await drawn('contributor', true, true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(owner.getByRole('combobox'), 'backup');
 await expect.element(owner.getByRole('option', { name: /Backup/ })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/settings?section=backup');
});

test('an Administrator who is not the install owner is offered no Backup', async () => {
 const owner = await drawn('owner', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(owner.getByRole('combobox'), 'backup');
 await expect.element(owner.getByRole('status')).toHaveTextContent('Nothing matches “backup”');
});

test('a Viewer is offered no writing action, and nothing to ask when nothing matches', async () => {
 const screen = await drawn('viewer', false);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'new');
 await expect.element(screen.getByRole('status')).toHaveTextContent('Nothing matches “new”');
 await expect.element(screen.getByRole('button', { name: /Ask Lead/ })).not.toBeInTheDocument();
});

test('with nothing found, a writer asks the main Agent in a new Conversation, or clears the search', async () => {
 const screen = await drawn('contributor', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'brunch menu');
 await expect.element(screen.getByRole('status')).toHaveTextContent('Nothing matches “brunch menu”');
 await screen.getByRole('button', { name: 'Clear search' }).click();
 await expect.element(screen.getByRole('combobox')).toHaveValue('');
 await expect.element(screen.getByRole('combobox')).toHaveFocus();
 await userEvent.type(screen.getByRole('combobox'), 'brunch menu');
 await screen.getByRole('button', { name: 'Ask Lead about “brunch menu”' }).click();
 expect(push).toHaveBeenCalledWith('/c/pq/chat');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

// Every way out of Settings asks the draft first (app/settings-draft.ts): an Agent's unsaved change keeps the page, and
// Save takes the focus, whatever was chosen in the box. Settings are a page of the frame (#3812), named by its `.sov-root`.
test('on Settings with an Agent\'s unsaved change, choosing a place keeps the page and puts the focus on Save', async () => {
 const screen = await render(<>
  <main className="sov-root" aria-label="Settings"><p>Home</p></main>
  <button type="button" ref={registerSave}>Save</button>
  <CommandSearch slug="pq" company="co-1" person="p-owner" role="owner" writer agents={agents} conversations={conversations} messages={messages}/>
 </>);
 seedDraft('mira', { name: 'Mira' }); setDraftValue('mira','name', 'Mira two');
 onTestFinished(() => { restoreDraft(); registerSave(null); });
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'week');
 await expect.poll(() => names(screen).length).toBeGreaterThan(0);
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 expect(push).not.toHaveBeenCalled();
 await expect.element(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
});

// The Conversations are read each time the box opens: until that read is back, a search that finds nothing else says
// it is still looking, and offers no Ask; a read from an earlier opening never replaces the current one.
test('while the Conversations are still being read, nothing found says so and offers no Ask; an older read is ignored', async () => {
 type Read = Awaited<ReturnType<typeof conversations>> | null;
 const reads: ((found: Read) => void)[] = [];
 const slow = () => new Promise<Read>(done => { reads.push(done); });
 const screen = await render(<>
  <CommandSearch slug="pq" company="co-1" person="p-reads" role="contributor" writer agents={agents} conversations={slow} messages={messages}/>
 </>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'weekly');
 await expect.element(screen.getByRole('status').filter({ hasText: 'Still looking…' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: /^Ask / })).not.toBeInTheDocument();
 // Closed and opened again before the first read is back: the second read is the one shown.
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'weekly');
 await expect.poll(() => reads.length).toBe(2);
 reads[1]([{ id: 'cv-2', title: 'Weekly plan', agent: 'lead', agentName: 'Lead', at: '2026-12-02T10:00:00Z' }]);
 await expect.poll(() => names(screen)).toEqual(['Weekly planLead · Earlier']);
 reads[0](null);
 await expect.element(screen.getByText('Your Conversations could not be read just now.', { exact: false })).not.toBeInTheDocument();
 expect(names(screen)).toEqual(['Weekly planLead · Earlier']);
});

// The Tasks, the boards and the people are read apart from the Conversations: "Nothing matches" waits for them, and a
// read that failed is said, so a Task that is there is never told as missing.
test('nothing is said to match only once the Tasks and the people were read, and a read that failed is said', async () => {
 let answer: (response: Response) => void = () => {};
 vi.stubGlobal('fetch', (address: string) => address.startsWith('/api/board/archive') ? Promise.resolve(Response.json({ cards: [] })) : new Promise<Response>(done => { answer = done; }));
 onTestFinished(() => { vi.unstubAllGlobals(); });
 const people = async () => [{ id: 'p-1', name: 'Zeina', role: 'manager' }];
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-work" role="contributor" writer agents={agents} conversations={conversations} messages={messages} people={people}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 // A person is found while the Tasks are still on their way.
 await userEvent.type(screen.getByRole('combobox'), 'zeina');
 await expect.poll(() => names(screen)[0]).toContain('Zeina');
 await userEvent.fill(screen.getByRole('combobox'), 'brochure');
 await expect.element(screen.getByRole('status').filter({ hasText: 'Still looking…' })).toBeVisible();
 await expect.element(screen.getByText('Nothing matches', { exact: false })).not.toBeInTheDocument();
 answer(Response.json({ boards: [], cards: [{ id: 't1', title: 'Brochure for the fair' }] }));
 await expect.poll(() => names(screen)[0]).toContain('Brochure for the fair');
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'brochure');
 answer(Response.json({ error: 'boardUnreachable' }, { status: 503 }));
 await expect.element(screen.getByText('Some boards, Tasks, cards or people could not be read just now.')).toBeVisible();
});

// #5276: what was finished last week is archived, and is looked for by its name as much as what is still on a board.
test('an archived Task is found by its title once two letters are typed, says so, and opens on its board', async () => {
 const asked: string[] = [];
 let archive: (response: Response) => void = () => {};
 vi.stubGlobal('fetch', (address: string) => {
  asked.push(address.split('?')[0]);
  return address.startsWith('/api/board/archive') ? new Promise<Response>(done => { archive = done; }) : Promise.resolve(Response.json({ boards: [], cards: [] }));
 });
 onTestFinished(() => { vi.unstubAllGlobals(); });
 const archives = () => asked.filter(address => address === '/api/board/archive').length;
 const screen = await drawn('contributor', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 const field = screen.getByRole('combobox');
 await userEvent.type(field, 'q');
 // One letter that nothing holds is answered without the archive.
 await expect.element(screen.getByRole('status').filter({ hasText: 'Nothing matches “q”' })).toBeInTheDocument();
 expect(archives()).toBe(0);
 await userEvent.fill(field, 'shoot three');
 await expect.element(screen.getByRole('status').filter({ hasText: 'Still looking…' })).toBeVisible();
 await expect.poll(archives).toBe(1);
 await expect.element(screen.getByText('Nothing matches', { exact: false })).not.toBeInTheDocument();
 archive(Response.json({ cards: [{ id: 't9', title: 'Shoot three reels', board: { slug: 'launch', name: 'Launch' } }] }));
 await expect.poll(() => names(screen)).toEqual(['Shoot three reelsArchived · Launch']);
 // Other words are looked for in the same list.
 await userEvent.fill(field, 'reels');
 await expect.poll(() => names(screen)).toEqual(['Shoot three reelsArchived · Launch']);
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/work/kanban?card=t9&board=launch');
 expect(archives()).toBe(1);
 // Opened again, the box asks again; an archive that could not be read is said, and never "Nothing matches" alone.
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'shoot three');
 await expect.poll(archives).toBe(2);
 archive(Response.json({ error: 'boardUnreachable' }, { status: 503 }));
 await expect.element(screen.getByText('Some boards, Tasks, cards or people could not be read just now.')).toBeVisible();
 // The rest is found all the same.
 await userEvent.fill(screen.getByRole('combobox'), 'weekly plan');
 await expect.poll(() => names(screen)).toEqual(['Weekly planLead · Earlier']);
 await expect.element(screen.getByText('Some boards, Tasks, cards or people could not be read just now.')).toBeVisible();
});

// #5174: with messages that hold the word, a name found by it is what Enter opens, before and after they are read.
test('a name found keeps the highlight when messages that hold the word are read after it, and the word is marked in them', async () => {
 let hits: (found: { items: { id: string, snippet: string }[], failed: boolean }) => void = () => {};
 const slow = () => new Promise<{ items: { id: string, snippet: string }[], failed: boolean }>(done => { hits = done; });
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-first" role="contributor" writer agents={agents} conversations={conversations} messages={slow}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 // At once, not key by key: a pause of 250 ms between two keys asks for the letters so far too, and the answer held would be theirs (#5908).
 await userEvent.fill(screen.getByRole('combobox'), 'mira');
 const agent = screen.getByRole('option', { name: /^Mira/ });
 await expect.element(agent).toHaveAttribute('aria-selected', 'true');
 await expect.poll(() => hits.length).toBe(1);
 hits({ items: [{ id: 'cv-2', snippet: 'We agreed on the budget and the dates, and then we asked Mira for the numbers' }], failed: false });
 const message = screen.getByRole('option', { name: /^Weekly plan/ });
 await expect.element(message).toBeVisible();
 expect(names(screen)[0]).toContain('Weekly plan');
 expect(message.element().querySelector('mark')?.textContent).toBe('Mira');
 await expect.element(agent).toHaveAttribute('aria-selected', 'true');
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/chat/mira');
});

test('with no name found, the first message is highlighted, and Enter opens its Conversation', async () => {
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-only" role="contributor" writer agents={agents} conversations={conversations} messages={async () => ({ items: [{ id: 'cv-2', snippet: 'the brochure is ready' }], failed: false })}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'brochure');
 await expect.element(screen.getByRole('option', { name: /^Weekly plan/ })).toHaveAttribute('aria-selected', 'true');
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/conversations/cv-2');
});

// #5193: a Task made from an answer holds the answer's words in its title. A word looked for is the message's as much as the
// Task's, so Enter opens the first row, the message, though it is read after the Task; and then it holds.
test('a Task with the word inside its title leaves Enter to the message read after it; one that begins with it does not', async () => {
 vi.stubGlobal('fetch', async () => Response.json({ boards: [], cards: [{ id: 't1', title: 'Pause the weaker brochure' }] }));
 onTestFinished(() => { vi.unstubAllGlobals(); });
 let hits: (found: { items: { id: string, snippet: string }[], failed: boolean }) => void = () => {};
 const slow = () => new Promise<{ items: { id: string, snippet: string }[], failed: boolean }>(done => { hits = done; });
 const found = { items: [{ id: 'cv-2', snippet: 'Pause the weaker brochure, then wait five days' }], failed: false };
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-word" role="contributor" writer agents={agents} conversations={conversations} messages={slow}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 // At once, not key by key: a pause of 250 ms between two keys asks for the letters so far too, and the answer held would be theirs (#5908).
 await userEvent.fill(screen.getByRole('combobox'), 'brochure');
 const task = screen.getByRole('option', { name: /^Pause the weaker/ }), message = screen.getByRole('option', { name: /^Weekly plan/ });
 await expect.element(task).toHaveAttribute('aria-selected', 'true');
 await expect.poll(() => hits.length).toBe(1);
 hits(found);
 await expect.element(message).toHaveAttribute('aria-selected', 'true');
 // The title's own first words are the name typed.
 hits = () => {};
 await userEvent.fill(screen.getByRole('combobox'), 'pause the');
 await expect.element(task).toHaveAttribute('aria-selected', 'true');
 await expect.poll(() => hits.length).toBe(1);
 hits(found);
 await expect.element(message).toBeVisible();
 await expect.element(task).toHaveAttribute('aria-selected', 'true');
});

test('a row a person moved to stays the one Enter opens when a slower read puts rows above it', async () => {
 let hits: (found: { items: { id: string, snippet: string }[], failed: boolean }) => void = () => {};
 const slow = () => new Promise<{ items: { id: string, snippet: string }[], failed: boolean }>(done => { hits = done; });
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-move" role="contributor" writer agents={agents} conversations={conversations} messages={slow}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'li');
 await expect.element(screen.getByRole('option', { name: /^Library/ })).toHaveAttribute('aria-selected', 'true');
 await screen.getByRole('option', { name: /^Library/ }).hover();
 await userEvent.keyboard('{ArrowDown}{ArrowUp}');
 await expect.poll(() => hits.length).toBe(1);
 hits({ items: [{ id: 'cv-1', snippet: 'the list of the launch' }], failed: false });
 await expect.poll(() => names(screen).length).toBeGreaterThan(1);
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/library');
});

// An Administrator's first visit to the main Agent's chat is sent on to its opening Conversation (lib/lead-opening.mjs):
// the words asked for the new chat go with it, into that Conversation's Message box.
test('Ask for a new chat hands its words on to the Conversation the new chat sends the Administrator to', async () => {
 const screen = await drawn('owner', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'brunch menu');
 await screen.getByRole('button', { name: 'Ask Lead about “brunch menu”' }).click();
 expect(push).toHaveBeenCalledWith('/c/pq/chat');
 expect(takeComposerFocus('/c/pq/conversations/cv-opening?first=1')).toBe('brunch menu');
});

// An action that opens Settings (Invite member) opens the Settings page at its section.
test('Invite member opens Settings at Members', async () => {
 const screen = await drawn('owner', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'invite');
 await screen.getByRole('option', { name: /^Invite/ }).click();
 expect(push).toHaveBeenCalledWith('/c/pq/settings?section=members');
});

// Another modal sheet (the Apps sheet, a Card) holds the page: Ctrl K waits until it closes, so nothing is opened under it.
test('Ctrl K opens nothing while another modal sheet is open', async () => {
 const screen = await drawn('owner', true);
 const sheet = document.createElement('dialog'); sheet.setAttribute('aria-label', 'Connect apps'); document.body.append(sheet); sheet.showModal();
 onTestFinished(() => { sheet.close(); sheet.remove(); });
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.element(screen.getByRole('combobox')).not.toBeInTheDocument();
 sheet.close();
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.element(screen.getByRole('combobox')).toHaveFocus();
});

// A dialog drawn by Paperclip's Radix wrapper (Update ready, What's new) holds the page as a native one does; the Settings
// page (#3812) is no dialog, and the box opens over it.
test('Ctrl K opens nothing over a Radix dialog, and opens on the Settings page', async () => {
 const screen = await drawn('owner', true);
 const radix = document.createElement('div'); radix.setAttribute('role', 'dialog'); radix.setAttribute('aria-label', 'Update ready'); document.body.append(radix);
 onTestFinished(() => radix.remove());
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.element(screen.getByRole('combobox')).not.toBeInTheDocument();
 radix.remove();
 const settings = document.createElement('main'); settings.className = 'sov-root'; settings.setAttribute('aria-label', 'Settings'); document.body.append(settings);
 onTestFinished(() => settings.remove());
 await userEvent.keyboard('{Control>}k{/Control}');
 await expect.element(screen.getByRole('combobox')).toHaveFocus();
});

// #3075: "meta" finds the Meta Ads App and, for the Owner, the Meta ads manager role, by name. The App opens Connect apps on
// its own page; the role opens the ready-made gallery on it.
test('"meta" offers the Meta Ads App, which opens Connect apps on it, and the Meta ads manager role, which opens the gallery on it', async () => {
 const open = vi.fn();
 const screen = await render(<><AppsContext.Provider value={{ company: 'co-1', person: 'p-owner', open }}>
  <SearchBoxButton/>
  <CommandSearch slug="pq" company="co-1" person="p-owner" role="owner" writer={true} agents={agents} roles={readyRoleNames()} conversations={conversations} messages={messages}/>
 </AppsContext.Provider></>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox', { name: 'Search' }), 'meta');
 await expect.element(screen.getByRole('group', { name: 'Apps' }).getByRole('option', { name: /^Meta Ads/ })).toBeVisible();
 await expect.element(screen.getByRole('group', { name: 'Ready-made agents' }).getByRole('option', { name: /^Meta ads manager/ })).toBeVisible();
 await screen.getByRole('option', { name: /^Meta Ads/ }).click();
 expect(open).toHaveBeenCalledWith(null, 'meta-ads');
 expect(push).not.toHaveBeenCalled();
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox', { name: 'Search' }), 'meta ads manager');
 await screen.getByRole('option', { name: /^Meta ads manager/ }).click();
 expect(push).toHaveBeenCalledWith('/c/pq/chat?new=ready&role=meta');
});

// #3028 review: an App an Owner added to Connect apps is found by its name too. The box asks for the Company's Apps (the
// read Connect apps makes) only once it is opened, never at every page.
function SignedIn({ person }: { person: string }) { useSignedIn(person); return null; }
test('an App an Owner added is found by its name once the box is open, and opens Connect apps on it', async () => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  asked.push(String(url));
  if (String(url).startsWith('/api/company-apps') && !String(url).includes('kept=1')) return Promise.resolve(Response.json({ apps: [{ key: 'sales-crm', name: 'Sales CRM', state: 'connected', source: 'custom', agents: [] }], person: 'p-added' }));
  return Promise.resolve(new Response('', { status: 404 }));
 });
 onTestFinished(() => { vi.unstubAllGlobals(); });
 const open = vi.fn();
 const screen = await render(<><AppsContext.Provider value={{ company: 'co-added', person: 'p-added', open }}>
  <SignedIn person="p-added"/><SearchBoxButton/>
  <CommandSearch slug="pq" company="co-added" person="p-added" role="manager" writer={true} agents={agents} conversations={conversations} messages={messages}/>
 </AppsContext.Provider></>);
 expect(asked.filter(url => url.startsWith('/api/company-apps')), 'nothing read while the box is closed').toEqual([]);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox', { name: 'Search' }), 'crm');
 await screen.getByRole('group', { name: 'Apps' }).getByRole('option', { name: /^Sales CRM/ }).click();
 expect(open).toHaveBeenCalledWith(null, 'sales-crm');
});

// #3173: a name saved at Settings' own address shows in the command search at once.
test('a name saved in this tab shows in the command search at once', async () => {
 const screen = await drawn('owner', true);
 agentRenamed('mira', 'Docs Desk');
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'Docs Desk');
 await expect.poll(() => names(screen)).toContain('Docs DeskAgent');
 expect(names(screen).some(name => name?.includes('Mira'))).toBe(false);
 agentsRead(['lead','mira']);
});

test('with the Plan board on screen, a place on it found in the box is opened by the board itself, and by the router from any other page (#5009)', async () => {
 await render(<CommandSearch slug="pq" company="co-1" person="p-plan" role="contributor" writer plan agents={agents} conversations={conversations} messages={messages}/>);
 const choose = async () => { await userEvent.keyboard('{Control>}k{/Control}'); await userEvent.keyboard('Plan board'); await userEvent.keyboard('{Enter}'); };
 const asked: string[] = [];
 const board = (event: Event) => { asked.push((event as CustomEvent<string>).detail); event.preventDefault(); };
 window.addEventListener(planOpenEvent, board);
 try { await choose(); expect(asked).toEqual(['/c/pq/plan']); expect(push).not.toHaveBeenCalled(); }
 finally { window.removeEventListener(planOpenEvent, board); }
 await choose();
 expect(push.mock.calls).toEqual([['/c/pq/plan']]);
});

// #5334: the box read on the other keyboard, Arabic or Latin, only where what was typed is nowhere, the messages included.
test('a name typed with the keyboard on the other language is found and opened; a Latin word still being looked for in messages is left as typed', async () => {
 let hits: (found: { items: { id: string, snippet: string }[], failed: boolean }) => void = () => {};
 // Only the answer to "o'm" is held here: the words before it are asked for too once 250 ms pass, and theirs would be dropped (#5908).
 const slow = (_company: string, words: string) => new Promise<{ items: { id: string, snippet: string }[], failed: boolean }>(done => { if (words === "o'm") hits = done; });
 const plans = async () => [...await conversations(), { id: 'cv-3', title: 'خطة أكتوبر', agent: 'lead', agentName: 'Lead', at: '2026-12-01T10:00:00Z' }];
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-keys" role="contributor" writer agents={agents} conversations={plans} messages={slow}/>);
 await userEvent.keyboard('{Control>}k{/Control}');
 const field = screen.getByRole('combobox');
 // No message holds the letters of a Latin name typed on Arabic keys, so nothing is waited for.
 await userEvent.fill(field, 'ةهقش');
 await expect.element(screen.getByRole('option', { name: /^Mira/ })).toHaveAttribute('aria-selected', 'true');
 await userEvent.fill(field, 'صثثنمغ حم');
 await expect.element(screen.getByRole('option', { name: /^Weekly plan/ })).toHaveAttribute('aria-selected', 'true');
 // "o'm" is «خطة» on those keys, and may be a word in a message until the messages are read.
 await userEvent.fill(field, "o'm");
 await expect.poll(() => hits.length).toBe(1);
 await expect.element(screen.getByRole('option')).not.toBeInTheDocument();
 hits({ items: [], failed: false });
 await expect.element(screen.getByRole('option', { name: /^خطة أكتوبر/ })).toHaveAttribute('aria-selected', 'true');
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq/conversations/cv-3');
});

// #5370: three results of one search are looked at one after the other without typing the words again.
const searched = async () => {
 const screen = await drawn('contributor', true); const field = screen.getByRole('combobox', { name: 'Search' });
 const open = async () => { await userEvent.keyboard('{Control>}k{/Control}'); await expect.element(field).toHaveFocus(); return field.element() as HTMLInputElement; };
 await open(); await userEvent.keyboard('week'); await expect.poll(() => names(screen)).toHaveLength(2);
 return { screen, field, open };
};
const highlighted = (screen: Awaited<ReturnType<typeof drawn>>) => screen.getByRole('option').elements().find(option => option.getAttribute('aria-selected') === 'true')?.querySelector('.pal__t')?.textContent;

test('the box opened again after a result was opened holds its words, selected, with what they found and the row opened last', async () => {
 const { screen, open } = await searched();
 await userEvent.keyboard('{Enter}'); expect(push).toHaveBeenLastCalledWith('/c/pq/conversations/cv-1');
 // The reads of this opening are not back yet: what was found stands.
 const field = await open(); expect(names(screen)).toEqual(['Launch-week reportMira · Earlier', 'Weekly planLead · Earlier']); expect(highlighted(screen)).toContain('Launch-week report');
 expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(['week', 0, 4]);
 await userEvent.keyboard('{ArrowDown}{Enter}'); expect(push).toHaveBeenLastCalledWith('/c/pq/conversations/cv-2');
 await open(); expect(highlighted(screen)).toContain('Weekly plan');
 // The first letter typed takes the words' place, and emptied the box shows Recent.
 await userEvent.keyboard('l'); await expect.element(screen.getByRole('combobox', { name: 'Search' })).toHaveValue('l');
 await userEvent.keyboard('{Backspace}'); await expect.poll(() => names(screen)).toEqual(['Weekly planConversation · Lead · Earlier', 'Launch-week reportConversation · Mira · Earlier']);
});

test('the box opens empty after Esc, after a place gone to by its name, and two minutes after a result', async () => {
 const { screen, open } = await searched();
 await userEvent.keyboard('{Escape}'); expect((await open()).value).toBe('');
 await userEvent.keyboard('numbers'); await expect.element(screen.getByRole('option', { name: /Numbers/ }).first()).toHaveAttribute('aria-selected', 'true'); await userEvent.keyboard('{Enter}'); expect((await open()).value).toBe('');
 await userEvent.keyboard('week'); await expect.poll(() => names(screen)).toHaveLength(2); await userEvent.keyboard('{Enter}');
 const now = Date.now(); vi.spyOn(Date, 'now').mockImplementation(() => now + 121000); onTestFinished(() => { vi.restoreAllMocks(); });
 expect((await open()).value).toBe('');
 // Opened again and closed with nothing chosen, it is empty the next time too.
 await userEvent.keyboard('week'); await expect.poll(() => names(screen)).toHaveLength(2); await userEvent.keyboard('{Enter}'); expect((await open()).value).toBe('week');
 await userEvent.keyboard('{Escape}'); expect((await open()).value).toBe('');
});

test('a result renamed or gone since is shown as it is now once the box has read again', async () => {
 let now = await conversations(); const reads = vi.fn(async () => now);
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-1" role="contributor" writer agents={agents} conversations={reads} messages={messages}/>);
 await userEvent.keyboard('{Control>}k{/Control}week'); await expect.poll(() => names(screen)).toHaveLength(2); await userEvent.keyboard('{Enter}');
 now = [{ ...now[1], title: 'Weekly plan, second' }];
 await userEvent.keyboard('{Control>}k{/Control}'); await expect.poll(() => names(screen)).toEqual(['Weekly plan, secondLead · Earlier']); expect(highlighted(screen)).toContain('Weekly plan, second');
});

test('the messages, Tasks, archived ones included, and Plan cards found stand while the box opened again reads them once more', async () => {
 let answers = true; const later = <T,>(answer: T) => answers ? Promise.resolve(answer) : new Promise<T>(() => {});
 vi.stubGlobal('fetch', vi.fn((url: string) => later(Response.json(url.includes('/addon/api/search') ? { boards: [], cards: [{ id: 'c-1', name: 'Heron card', list: { name: 'Ideas' }, board: { name: 'Plan' } }] }
  : url.includes('/api/board/archive') ? { cards: [{ id: 't-2', title: 'Heron, put away', board: { slug: 'default', name: 'Default' } }] } : url.includes('/api/board/every') ? { boards: [], cards: [{ id: 't-1', title: 'Heron task', board: { slug: 'default', name: 'Default' } }] } : {}))));
 onTestFinished(() => { vi.unstubAllGlobals(); });
 const screen = await render(<CommandSearch slug="pq" company="co-1" person="p-1" role="contributor" writer plan agents={agents} conversations={async () => later(await conversations())} messages={() => later({ items: [{ id: 'cv-2', snippet: 'The heron flies' }], failed: false })}/>);
 await userEvent.keyboard('{Control>}k{/Control}heron'); await expect.poll(() => names(screen)).toHaveLength(4); const found = names(screen);
 await screen.getByRole('option', { name: /Heron task/ }).click(); await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 answers = false; await userEvent.keyboard('{Control>}k{/Control}'); await expect.element(screen.getByRole('combobox', { name: 'Search' })).toHaveValue('heron');
 expect(names(screen)).toEqual(found); expect(highlighted(screen)).toContain('Heron task');
 // Past the pause after which the searches are asked again, with no answer yet.
 await new Promise(done => setTimeout(done, 400)); expect(names(screen)).toEqual(found);
});

test('another Company opens with an empty box', async () => {
 const at = (company: string) => <CommandSearch slug="pq" company={company} person="p-1" role="contributor" writer agents={agents} conversations={conversations} messages={messages}/>;
 const screen = await render(at('co-1')); await userEvent.keyboard('{Control>}k{/Control}week'); await expect.poll(() => names(screen)).toHaveLength(2); await userEvent.keyboard('{Enter}');
 await screen.rerender(at('co-2')); await userEvent.keyboard('{Control>}k{/Control}'); await expect.element(screen.getByRole('combobox', { name: 'Search' })).toHaveValue('');
});

// Chrome sends a dialog's `close` at the next frame. A key pressed before it, by a quick hand or on a busy page, opens the
// box all the same. Each way of closing and the next press are one turn of the page, so the event cannot get in between.
const key = (target: Element, init: KeyboardEventInit) => target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
const ways: [string, string, (dialog: Element) => void][] = [
 ['Escape', '', dialog => key(dialog.querySelector('input')!, { key: 'Escape' })],
 ['Cancel', '', dialog => dialog.querySelector<HTMLElement>('.pal__cancel')!.click()],
 ['Ctrl K', '', dialog => key(dialog, { code: 'KeyK', ctrlKey: true })],
 ['a press outside', '', dialog => ['mousedown', 'mouseup'].forEach(type => dialog.dispatchEvent(new MouseEvent(type, { bubbles: true })))],
 // What was looked at is there again, as after any closing (#5370).
 ['Enter on a result', 'week', dialog => key(dialog.querySelector('input')!, { key: 'Enter' })],
];
for (const [how, words, close] of ways) test(`Ctrl K pressed right after ${how} closed the box opens it again`, async () => {
 const screen = await drawn('contributor', true);
 const before = screen.getByRole('button', { name: 'Before' }).element() as HTMLElement; before.focus();
 await userEvent.keyboard('{Control>}k{/Control}week'); await expect.poll(() => names(screen)).toHaveLength(2);
 const dialog = document.querySelector('dialog')!; let closed = false; dialog.addEventListener('close', () => { closed = true; });
 close(dialog);
 expect(dialog.open).toBe(false);
 key(document.activeElement!, { code: 'KeyK', ctrlKey: true });
 expect(closed).toBe(false);
 // The late event has landed: the box it closes is not the one now open.
 await expect.poll(() => closed).toBe(true);
 await expect.element(screen.getByRole('dialog', { name: 'Search' })).toBeVisible();
 await expect.element(screen.getByRole('combobox', { name: 'Search' })).toHaveFocus();
 await expect.element(screen.getByRole('combobox', { name: 'Search' })).toHaveValue(words);
 // And it gives the focus back where it was, as any opening does.
 await userEvent.keyboard('{Escape}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 if (how !== 'Enter on a result') expect(document.activeElement).toBe(before);
});

// #5463: the box looks in the Company in view alone, so a person in more than one is told which found nothing.
test('a search that finds nothing names the Company it looked in, for a person in more than one', async () => {
 const screen = await render(<CompanyHere name="P&Q الأمل"><CommandSearch slug="pq" company="co-1" person="p-several" role="contributor" writer agents={agents} conversations={conversations} messages={messages}/></CompanyHere>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'backup');
 await expect.element(screen.getByRole('status').filter({ hasText: 'Nothing matches' })).toHaveTextContent('Nothing matches “backup” in P&Q الأمل');
 await expect.element(screen.getByRole('strong')).toHaveTextContent('Nothing matches “backup” in P&Q الأمل');
 expect([...screen.getByRole('strong').element().querySelectorAll('bdi')].map(one => one.textContent)).toEqual(['backup', 'P&Q الأمل']);
});

// #5918: the router drops a page that is being opened as the step back of a closing Task lands.
test('what is chosen while a closed Task\'s step back is on its way opens once it has landed', async () => {
 const started = location.href; onTestFinished(() => { history.replaceState(null, '', started); });
 function Closing() { const steps = useTaskSteps(null, '/c/pq/work/kanban'); return <><button type="button" onClick={() => steps.show('/c/pq/work/kanban?card=one')}>Open</button><button type="button" onClick={() => steps.back()}>Close</button></>; }
 const beside = await render(<Closing/>); const screen = await drawn('contributor', true);
 await beside.getByRole('button', { name: 'Open', exact: true }).click();
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox', { name: 'Search' }), 'Launch-week');
 await expect.poll(() => names(screen)).toEqual(['Launch-week reportMira · Earlier']);
 // The browser says nothing of the step here, so the wait ends by itself.
 vi.spyOn(history, 'go').mockImplementation(() => {}); onTestFinished(() => { vi.restoreAllMocks(); });
 (beside.getByRole('button', { name: 'Close', exact: true }).element() as HTMLElement).click();
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 expect(push).not.toHaveBeenCalled();
 await expect.poll(() => push.mock.calls, { timeout: 4000 }).toEqual([['/c/pq/conversations/cv-1']]);
});
