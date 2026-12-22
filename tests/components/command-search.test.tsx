import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { CommandSearch, SearchBoxButton } from '@/app/command-search';
import { takeComposerFocus } from '@/lib/composer-focus';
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
 <CommandSearch slug="rs" company="co-1" person={`p-${role}`} role={role} writer={writer} installOwner={installOwner} agents={agents} conversations={conversations} messages={messages}/>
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
 await expect.element(screen.getByText('Finds posts, Conversations, Tasks, pages, actions and settings by name, and words inside your messages. Start with “post” or “idea” to make one: post tomorrow 9am instagram: Cold brew in winter')).toBeVisible();
 await userEvent.type(field, 'week');
 await expect.poll(() => names(screen)).toEqual(['Launch-week reportMira · Earlier', 'Weekly planLead · Earlier']);
 await expect.element(screen.getByRole('group', { name: 'Conversations' })).toBeVisible();
 await expect.element(field).toHaveAttribute('aria-activedescendant', 'pal-o0');
 await userEvent.keyboard('{ArrowDown}');
 await expect.element(field).toHaveAttribute('aria-activedescendant', 'pal-o1');
 await expect.element(screen.getByRole('option', { name: /Weekly plan/ })).toHaveAttribute('aria-selected', 'true');
 await userEvent.keyboard('{ArrowUp}{Enter}');
 expect(push).toHaveBeenCalledWith('/c/rs/conversations/cv-1');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
 // What was opened is first under Recent the next time, with its kind.
 await userEvent.keyboard('{Control>}k{/Control}');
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
  <CommandSearch slug="rs" company="co-1" person="p-hits" role="contributor" writer agents={agents} conversations={conversations} messages={hits}/>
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
 expect(push).toHaveBeenCalledWith('/c/rs/conversations/cv-2');
});

// #1551, Claude review round 1: the four shown under "In messages" are counted after the hits whose Conversations the
// names already list are dropped, so four name matches cannot hide the only hit inside a message.
test('four names cannot hide the hit inside a message', async () => {
 const named = ['Reels one', 'Reels two', 'Reels three', 'Reels four'].map((title, at) => ({ id: `cv-n${at}`, title, agent: 'mira', agentName: 'Mira', at: '2026-12-03T10:00:00Z' }));
 const only = { id: 'cv-5', title: 'Weekly plan', agent: 'lead', agentName: 'Lead', at: '2026-12-02T10:00:00Z' };
 const all = async () => [...named, only];
 const hits = async () => ({ items: [...named.map((chat, at) => ({ id: chat.id, snippet: `named ${at}` })), { id: only.id, snippet: 'the one Reels idea' }], failed: false });
 const screen = await render(<>
  <CommandSearch slug="rs" company="co-1" person="p-named" role="contributor" writer agents={agents} conversations={all} messages={hits}/>
 </>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'reels');
 const group = screen.getByRole('group', { name: 'In messages' });
 await expect.element(group.getByRole('option', { name: /Weekly plan.*the one Reels idea/ })).toBeVisible();
 // The four names stay under Conversations, and only the fifth is under "In messages".
 await expect.poll(() => names(screen).length).toBe(5);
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
 expect(push).toHaveBeenCalledWith('/c/rs/settings?section=backup');
});

// #2063: an Agent's Tools and skills is offered under Settings, with where it sits, and Enter opens that Agent's page
// at its group.
test('typing "skills" offers an Agent\'s Tools and skills, and Enter opens the Agent\'s page at its group', async () => {
 const screen = await drawn('owner', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'skills');
 const option = screen.getByRole('option', { name: /Tools and skills of Lead/ });
 await expect.element(option).toBeVisible();
 await expect.poll(() => names(screen)).toContain('Tools and skills of LeadSettings · Agents');
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/rs/settings?agent=lead#set-h-tools');
});

// #917: Backup is the install owner's alone, whatever their Role, so a Contributor who is the install owner is offered
// it, while an Administrator who is not the install owner is offered none.
test('Backup is offered to the install owner alone, whatever their Role', async () => {
 const owner = await drawn('contributor', true, true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(owner.getByRole('combobox'), 'backup');
 await expect.element(owner.getByRole('option', { name: /Backup/ })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/rs/settings?section=backup');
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
 expect(push).toHaveBeenCalledWith('/c/rs/chat');
 await expect.element(screen.getByRole('dialog')).not.toBeInTheDocument();
});

// Every way out of Settings asks the draft first (app/settings-draft.ts): an Agent's unsaved change keeps the page, and
// Save takes the focus, whatever was chosen in the box. Settings are a page of the frame (#3812), named by its `.sov-root`.
test('on Settings with an Agent\'s unsaved change, choosing a place keeps the page and puts the focus on Save', async () => {
 const screen = await render(<>
  <main className="sov-root" aria-label="Settings"><p>Home</p></main>
  <button type="button" ref={registerSave}>Save</button>
  <CommandSearch slug="rs" company="co-1" person="p-owner" role="owner" writer agents={agents} conversations={conversations} messages={messages}/>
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
  <CommandSearch slug="rs" company="co-1" person="p-reads" role="contributor" writer agents={agents} conversations={slow} messages={messages}/>
 </>);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'weekly');
 await expect.element(screen.getByRole('status').filter({ hasText: 'Looking through your Conversations…' })).toBeVisible();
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

// An Administrator's first visit to the main Agent's chat is sent on to its opening Conversation (lib/lead-opening.mjs):
// the words asked for the new chat go with it, into that Conversation's Message box.
test('Ask for a new chat hands its words on to the Conversation the new chat sends the Administrator to', async () => {
 const screen = await drawn('owner', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'brunch menu');
 await screen.getByRole('button', { name: 'Ask Lead about “brunch menu”' }).click();
 expect(push).toHaveBeenCalledWith('/c/rs/chat');
 expect(takeComposerFocus('/c/rs/conversations/cv-opening?first=1')).toBe('brunch menu');
});

// An action that opens Settings (Invite member) opens the Settings page at its section.
test('Invite member opens Settings at Members', async () => {
 const screen = await drawn('owner', true);
 await userEvent.keyboard('{Control>}k{/Control}');
 await userEvent.type(screen.getByRole('combobox'), 'invite');
 await screen.getByRole('option', { name: /^Invite/ }).click();
 expect(push).toHaveBeenCalledWith('/c/rs/settings?section=members');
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
  <CommandSearch slug="rs" company="co-1" person="p-owner" role="owner" writer={true} agents={agents} roles={readyRoleNames()} conversations={conversations} messages={messages}/>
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
 expect(push).toHaveBeenCalledWith('/c/rs/chat?new=ready&role=meta');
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
  <CommandSearch slug="rs" company="co-added" person="p-added" role="manager" writer={true} agents={agents} conversations={conversations} messages={messages}/>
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

// The Studio in the box (lab, app/studio/quick.ts): a post by its name, and one line that makes a post, keeps an idea or
// hands it to an Agent. How the line is read is tests/quick-post.test.mjs's.
const studio = () => {
 const sent: { url: string, body: Record<string, unknown> }[] = [];
 const kept = { id: 'p-1', status: 'review', at: '2030-03-04T09:00:00Z', revision: 1, person: null, agent: null, decidedBy: null, decidedAt: null, note: null, publishedAt: null, url: null, numbers: {}, created: '2030-01-01T00:00:00Z', updated: '2030-01-01T00:00:00Z', archived: null, content: { title: 'Sour or bitter?', channels: ['instagram'] } };
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const answer = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  if (init?.method === 'POST') { const body = JSON.parse(String(init.body)) as Record<string, unknown>; sent.push({ url, body }); return answer(url.startsWith('/api/studio/posts') ? { post: { ...kept, id: body.post, status: 'idea', at: body.at, content: body.content } } : {}); }
  if (url.startsWith('/api/studio/brand')) return answer({ kit: { rhythm: { days: [1], times: ['09:00'], channels: ['instagram', 'facebook'], zone: 'UTC' } }, version: 1 });
  return url.startsWith('/api/studio/posts') ? answer({ stamp: '1', posts: [kept] }) : new Response('{}', { status: 404 });
 });
 onTestFinished(() => { vi.unstubAllGlobals(); });
 return sent;
};
const typed = async (screen: Awaited<ReturnType<typeof drawn>>, line: string) => { await userEvent.keyboard('{Control>}k{/Control}'); await screen.getByRole('combobox', { name: 'Search' }).fill(line); };

test('a post is found by its name and opens in the Studio', async () => {
 studio(); const screen = await drawn('contributor', true);
 await typed(screen, 'bitter');
 await expect.poll(() => names(screen)).toEqual(['Sour or bitter?In review · Mon 4 Mar, 09:00']);
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/rs/studio?post=p-1');
});

test('one line makes a post on its day, keeps it as an idea, or hands it to an Agent to write', async () => {
 const sent = studio(); const screen = await drawn('contributor', true);
 await typed(screen, 'post 4 mar 6pm tiktok: Cold brew');
 await expect.poll(() => names(screen)).toEqual([expect.stringMatching(/^Cold brewNew post · .*4 Mar, 18:00 · TikTok$/), expect.stringMatching(/^Cold brewKeep as an idea/), expect.stringMatching(/^Have Lead write it/)]);
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => push.mock.calls[0]?.[0]).toMatch(/^\/c\/rs\/studio\?post=/);
 await expect.poll(() => sent[0]?.body).toMatchObject({ act: 'save', content: { title: 'Cold brew', channels: ['tiktok'], format: 'reel' } });
 await typed(screen, 'idea why we slurp');
 await expect.poll(() => names(screen)[0]).toBe('why we slurpKeep as an idea · no day yet · Instagram, Facebook');
 await screen.getByRole('option', { name: /Have Lead write it/ }).click();
 await expect.poll(() => sent.at(-1)).toMatchObject({ url: '/api/board/cards', body: { title: 'Write the post “why we slurp”', assignee: 'agent:lead', triage: false } });
 expect(String(sent.at(-1)!.body.description), 'the Task names the post it is for').toContain(String(sent.at(-2)!.body.post));
 expect(push, 'an idea leaves the person where they were').toHaveBeenCalledTimes(1);
});

test('a Viewer is offered nothing to make', async () => {
 studio(); const screen = await drawn('viewer', false);
 await typed(screen, 'post 4 mar: Sour');
 await expect.element(screen.getByText(/Nothing/).first()).toBeVisible();
 expect(screen.getByRole('option').query()).toBeNull();
});
