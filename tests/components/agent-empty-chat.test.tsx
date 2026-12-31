import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import AgentChat from '@/app/c/[slug]/chat/[[...agent]]/agent-chat';
import { CallableAgentsProvider } from '@/app/composer-place';
import { ShellPlace, useShellPlace } from '@/app/shell-place';
import type { EmptyChat } from '@/app/agent-empty-chat';
import type { AgentDetailsView } from '@/app/agent-details-server';
import { AgentLogUnread } from '@/app/agent-activity';
import { AgentAboutsValue } from '@/app/agent-abouts';
import { readyRoles } from '@/lib/ready-roles';
import '@/app/globals.css';
import '@/app/shell.css';
// The chat loads the read of a picked Agent's details on the first pick (agent-chat.tsx). Loaded here, before any press:
// on a busy runner that first load alone can outlast the second the read is waited for below.
import '@/app/agent-details-actions';

// An Agent's empty chat (#170): the main Agent's paragraph for its reader and its suggestions, a new Agent's state with
// its sentence to try, and neither for a Viewer. A suggestion only fills the composer: nothing is sent.
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/chat', useSearchParams: () => new URLSearchParams(), useSelectedLayoutSegments: () => ['chat', 'ag-2'] }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

// The read of a picked Agent's details, for one the page did not hand over.
const readPicked = vi.hoisted(() => vi.fn());
vi.mock('@/app/agent-details-actions', () => ({ pickedAgentDetails: readPicked }));

// The sends the page makes. The Company knowledge the drawn turns read once a message is drawn (#2784) is answered
// apart, and is no send.
const fetches = vi.fn();
const settingsPart = (url: unknown) => typeof url === 'string' && url.includes('part=');
beforeEach(() => { push.mockClear(); fetches.mockReset(); vi.stubGlobal('fetch', (url: unknown, init?: RequestInit) => settingsPart(url) ? Promise.resolve(Response.json({})) : fetches(url, init)); });
afterEach(() => { vi.unstubAllGlobals(); });

const lead = { id: 'ag-1', connection_id: 'c-1', name: 'Lead', main: true };
const metaAds = { id: 'ag-2', connection_id: 'c-2', name: 'Meta Ads', main: false };
const made = { at: '2026-06-10T09:01:00Z', by: 'Omar', mine: false };
const metaLine = 'Plans Facebook and Instagram campaigns, watches cost per lead every day, and proposes pausing ads that waste spend.';
const metaRole: EmptyChat = { state: 'new', works: 'team', made, line: metaLine,
 handoff: 'Leaves each article as a draft; you publish it.',
 example: 'Plan a Meta campaign for our next offer, with a budget you suggest' };

// What the Engine's profile list holds as each Agent's description, the one About every screen reads (#2104).
const engineAbouts = { 'ag-1': 'General', 'ag-2': 'Runs the Meta ads', 'ag-3': 'Writes the blog' };
const chat = ({ agent = lead, empty, writer = true, width = 1440, agents, details = null, abouts = engineAbouts }: { abouts?: Record<string, string>, agent?: typeof lead, empty: EmptyChat, writer?: boolean, width?: number, agents?: ComponentProps<typeof AgentChat>['agents'], details?: ComponentProps<typeof AgentChat>['details'] }) =>
 page.viewport(width, 900).then(() => render(<div className="gw"><><AgentAboutsValue abouts={abouts}>
  <AgentChat slug="pq-learning" company="co-1" agent={agent} details={details} writer={writer} team empty={empty} agents={agents}/>
 </AgentAboutsValue></></div>));
const suggestions = (screen: Awaited<ReturnType<typeof chat>>) => [...screen.container.querySelectorAll<HTMLButtonElement>('.suggest button')];
const chips = (screen: Awaited<ReturnType<typeof chat>>) => [...screen.container.querySelectorAll<HTMLButtonElement>('.agent-picker .chip')];
const box = (button: Element) => button.getBoundingClientRect();

const paragraphs: [EmptyChat, string | null][] = [
 [{ state: 'main', reader: 'owner', owners: [] }, null],
 [{ state: 'main', reader: 'member', owners: ['Omar'] }, 'Need a new agent? Ask Omar.'],
 [{ state: 'main', reader: 'member', owners: [] }, 'Need a new agent? Ask an Administrator.'],
];
// Only an Administrator adds an Agent (decision 0074, point 8): a Manager or a Contributor is told whom to ask, and gets
// no suggestion to ask Lead for one (#1202).
for (const [empty, paragraph] of paragraphs) test(`the main Agent's empty chat speaks to its reader (${empty.state === 'main' && `${empty.reader}${empty.owners.length ? ' of ' + empty.owners.join(', ') : ''}`}), with its suggestions in two columns, one on a phone`, async () => {
  const wide = await chat({ empty });
  const member = empty.state === 'main' && empty.reader === 'member';
  await expect.element(wide.getByRole('heading', { level: 2 })).toHaveTextContent('LeadMain');
  // Whoever can ask Lead for an Agent has "Make a new agent" under this, so only a Member told whom to ask gets a line.
 if (paragraph) await expect.element(wide.getByText(paragraph, { exact: true })).toBeVisible();
 else expect(wide.container.querySelector('.empty-chat > p:not(.empty-chat__role)')).toBeNull();
  expect(suggestions(wide).map(button => button.textContent)).toEqual(['A new SEO article',
   ...member ? [] : ['Make a new agent'], 'Who is waiting on what?']);
  const [first, second, third] = suggestions(wide);
  expect(box(first).top).toBe(box(second).top);
  for (const button of suggestions(wide)) for (const line of button.querySelectorAll('b, span')) expect(box(line).left - box(button).left, 'each line starts at the button\'s start padding').toBe(16);
  expect(box(second).left).toBeGreaterThan(box(first).left);
  if (third) {
   expect(box(third).left).toBe(box(first).left);
   expect(box(third).top).toBeGreaterThan(box(first).top);
  }
  wide.unmount();
  const narrow = await chat({ empty, width: 390 });
  const tops = suggestions(narrow).map(button => box(button).top);
  expect(new Set(suggestions(narrow).map(button => box(button).left)).size).toBe(1);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  expect(new Set(tops).size).toBe(member ? 2 : 3);
});

for (const reader of ['owner', 'member'] as const) test(`pressing each suggestion as ${reader === 'owner' ? 'the Owner' : 'a Contributor'} puts its sentence in the composer, each on its own line after the last, focused, and sends nothing`, async () => {
 const screen = await chat({ empty: { state: 'main', reader, owners: ['Omar'] } });
 const field = screen.getByRole('textbox', { name: 'Message' });
 const sentences = {
  'A new SEO article': 'I need an SEO article on something our customers search for, linking to the right page on our site',
  ...reader === 'owner' ? { 'Make a new agent': 'I want someone to handle our social media: posts and reels for our page' } : {},
  'Who is waiting on what?': 'Who is waiting on what today, and is anything stuck?',
 };
 const pressed: string[] = [];
 for (const [title, sentence] of Object.entries(sentences)) {
  await screen.getByRole('button', { name: title, exact: false }).click();
  pressed.push(sentence);
  await expect.element(field).toHaveValue(pressed.join('\n'));
  await expect.element(field).toHaveFocus();
 }
 expect(fetches).not.toHaveBeenCalled();
 expect(push).not.toHaveBeenCalled();
});

// A Manager or a Contributor is never opened Lead's chat for a new Agent (#1012): the first-run line tells them whom to ask,
// and no sentence to try asks Lead for an Agent, which it makes for an Administrator only (decision 0074, point 8; #1317).
// `askOf` null: the reader is an Administrator, who asks no one.
const freshChatFor = (askOf: string[] | null) => page.viewport(1440, 900).then(() => render(<div className="gw"><>
 <AgentChat slug="pq-learning" company="co-1" agent={lead} details={null} writer team empty={{ state: 'fresh' }} askOf={askOf}/>
</></div>));
test('with no Owner to name, the first-run line says to tell an Administrator, and offers no sentence asking Lead for an Agent', async () => {
 const welcome = await freshChatFor([]);
 await expect.element(welcome.getByText('I’m Lead. Need a new agent? Ask an Administrator.', { exact: true })).toBeVisible();
 expect(welcome.container.querySelector('.try-one')).toBeNull();
});

test('a Manager or a Contributor told which Administrator to ask gets no sentence asking Lead for an Agent', async () => {
 const welcome = await freshChatFor(['Omar']);
 await expect.element(welcome.getByText('I’m Lead. Need a new agent? Ask Omar.', { exact: true })).toBeVisible();
 expect(welcome.container.querySelector('.try-one')).toBeNull();
});

test('the Administrator of a new workspace is offered the sentence asking Lead for an Agent, and it fills the composer', async () => {
 const welcome = await freshChatFor(null);
 await welcome.getByRole('button', { name: 'I want someone to run our Meta and Google ads' }).click();
 await expect.element(welcome.getByRole('textbox', { name: 'Message' })).toHaveValue('I want someone to run our Meta and Google ads');
 expect(fetches).not.toHaveBeenCalled();
});

test('once a message is sent, the box takes no second message while the page moves to its Conversation, where the message is drawn', async () => {
 fetches.mockImplementation(async () => new Response('{}', { status: 200 }));
 const screen = await chat({ empty: { state: 'main', reader: 'owner', owners: [] } });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('Plan next week');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => push.mock.calls.length).toBe(1);
 // The message is drawn, not left in the box (#2784), and the suggestions went with the empty chat.
 await expect.element(field).toHaveValue('');
 expect(screen.container.querySelector('.turn--user .bubble--user')?.textContent).toContain('Plan next week');
 expect(suggestions(screen)).toEqual([]);
 await userEvent.click(field);
 await userEvent.keyboard('{Enter}');
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(fetches).toHaveBeenCalledTimes(1);
});

test('a suggestion keeps the text already typed and adds its sentence on the next line, focused at its end', async () => {
 const screen = await chat({ empty: { state: 'main', reader: 'owner', owners: [] } });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('First, the numbers');
 await screen.getByRole('button', { name: 'Who is waiting on what?', exact: false }).click();
 const both = 'First, the numbers\nWho is waiting on what today, and is anything stuck?';
 await expect.element(field).toHaveValue(both);
 await expect.element(field).toHaveFocus();
 expect((field.element() as HTMLTextAreaElement).selectionStart).toBe(both.length);
 expect(fetches).not.toHaveBeenCalled();
});

test('a message on its way is drawn in place of the empty chat, and once the send fails its words are back and a suggestion follows them', async () => {
 let answer: (response: Response) => void = () => {};
 fetches.mockImplementation(() => new Promise<Response>(resolve => { answer = resolve; }));
 const screen = await chat({ empty: { state: 'main', reader: 'owner', owners: [] } });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('Plan next week');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => fetches.mock.calls.length).toBe(1);
 // On its way, the message is drawn in place of the empty chat and its suggestions (#2784): the box is empty and takes
 // nothing meanwhile.
 await expect.element(field).toHaveValue('');
 expect(suggestions(screen)).toEqual([]);
 const drawn = screen.container.querySelector('.turn--user');
 expect(drawn?.getAttribute('data-kind')).toBe('sending');
 expect(drawn?.querySelector('.bubble--user')?.textContent).toContain('Plan next week');
 await expect.poll(() => screen.container.querySelector('li[data-live] .steps__toggle')?.textContent).toBe('Thinking');
 expect(push, 'the page has not moved: the server has not answered').not.toHaveBeenCalled();
 answer(new Response(JSON.stringify({ error: 'conversationFailed' }), { status: 500 }));
 // Refused, the drawn message goes and its words are back in the box, with the empty chat.
 await expect.element(field).toHaveValue('Plan next week');
 expect(screen.container.querySelector('.turn--user')).toBeNull();
 await expect.poll(() => screen.container.querySelector('textarea')?.readOnly).toBe(false);
 await screen.getByRole('button', { name: 'A new SEO article', exact: false }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Plan next week\nI need an SEO article on something our customers search for, linking to the right page on our site');
 expect(push).not.toHaveBeenCalled();
});

test('a new Agent made from a role says whom it works with, when it was made, its line and hand-back, and its sentence fills the composer', async () => {
 const screen = await chat({ agent: metaAds, empty: metaRole });
 await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Meta Ads');
 await expect.element(screen.getByText('Runs the Meta ads · Works with the whole team', { exact: true })).toBeVisible();
 await expect.element(screen.getByText(/at the request of Omar$/)).toBeVisible();
 expect(screen.container.querySelector('.born--empty')).not.toBeNull();
 expect(screen.container.querySelector('.born a'), 'no link in the made line').toBeNull();
 await expect.element(screen.getByText(metaLine, { exact: true })).toBeVisible();
 await expect.element(screen.getByText('Leaves each article as a draft; you publish it.', { exact: true })).toBeVisible();
 expect(screen.container.querySelector('.empty-chat__hand svg')).not.toBeNull();
 await expect.element(screen.getByText('Try starting with this sentence', { exact: true })).toBeVisible();
 await screen.getByRole('button', { name: 'Plan a Meta campaign for our next offer, with a budget you suggest' }).click();
 const field = screen.getByRole('textbox', { name: 'Message' });
 await expect.element(field).toHaveValue('Plan a Meta campaign for our next offer, with a budget you suggest');
 await expect.element(field).toHaveFocus();
 expect(fetches).not.toHaveBeenCalled();
 expect(push).not.toHaveBeenCalled();
});

test('a new Agent made without a role, working with you alone, has the generic line and the general sentence', async () => {
 const screen = await chat({ agent: metaAds, abouts: {}, empty: { state: 'new', works: 'you', line: null, handoff: null, made: null, example: 'Tell me how you’ll help me, and which tools you need' } });
 await expect.element(screen.getByText('Works with you', { exact: true })).toBeVisible();
 await expect.element(screen.getByText('Give it a first job.', { exact: true })).toBeVisible();
 expect(screen.container.querySelector('.born')).toBeNull();
 expect(screen.container.querySelector('.empty-chat__hand')).toBeNull();
 await screen.getByRole('button', { name: 'Tell me how you’ll help me, and which tools you need' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Tell me how you’ll help me, and which tools you need');
});

const viewed: [typeof lead, EmptyChat][] = [[lead, { state: 'main', reader: 'member', owners: ['Omar'] }], [metaAds, metaRole]];
for (const [agent, empty] of viewed) test(`a Viewer reads the ${empty.state === 'main' ? "main Agent's" : "new Agent's"} empty chat without suggestions or a sentence to try`, async () => {
 const screen = await chat({ agent, empty, writer: false });
 await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent(agent.main ? 'LeadMain' : 'Meta Ads');
 expect(screen.container.querySelector('.suggest, .try-one')).toBeNull();
 expect(screen.container.querySelector('textarea')).toBeNull();
 await expect.element(screen.getByRole('note').filter({ hasText: 'view-only' })).toBeVisible();
});

// #1455: an Agent some of the team sees, not all of it, says so.
test('a new Agent shown to part of the team says so', async () => {
 const part: EmptyChat = { state: 'new', works: 'part', line: null, handoff: null, made: null, example: 'Tell me how you’ll help me, and which tools you need' };
 const english = await chat({ agent: metaAds, empty: part });
 await expect.element(english.getByText('Runs the Meta ads · Works with part of the team', { exact: true })).toBeVisible();
});

// The known empty chat (#171): the faces of every Agent this Member sees, the heading, the line, a chip for each Agent
// (the main one first, the opened one pressed) and the reference's two general suggestions. Picking a chip turns the page
// into that Agent's empty chat with no navigation: the title, the details, the placeholder and the suggestion follow, and
// the chip keeps the focus. Nothing is sent until a message is.
const seo = { id: 'ag-3', connection_id: 'c-3', name: 'SEO', main: false };
const knownMeta: EmptyChat = { state: 'known', example: 'Plan a Meta campaign for our next offer, with a budget you suggest' };
const knownSeo: EmptyChat = { state: 'known', example: 'Suggest five articles about the accountancy course' };
const mainMember: EmptyChat = { state: 'main', reader: 'member', owners: ['Omar'] };
const seoNew: EmptyChat = { state: 'new', works: 'team', line: 'Writes the blog.', handoff: null, example: 'Suggest five articles about the accountancy course', made: null };
const detailsOf = (name: string) => ({ status: 'idle', tab: 'activity', tabs: { activity: <p>Activity of {name}</p>, tasks: null, files: null, log: null } } as unknown as AgentDetailsView);
// Every Agent this Member sees, the main Agent first, each with its own state and details, as the page hands them over.
const seen = [
 { agent: lead, empty: mainMember, details: detailsOf('Lead') },
 { agent: seo, empty: seoNew, details: detailsOf('SEO') },
 { agent: metaAds, empty: knownMeta, details: detailsOf('Meta Ads') },
];
const seenKnown = [{ agent: lead, empty: mainMember, details: detailsOf('Lead') }, { agent: seo, empty: knownSeo, details: detailsOf('SEO') }, { agent: metaAds, empty: knownMeta, details: detailsOf('Meta Ads') }];

test('an Agent the Member already writes to shows its own face, what this chat asks, and one chip for every Agent they see, the main Agent first and its own chip pressed', async () => {
 const screen = await chat({ agent: metaAds, empty: knownMeta, agents: seen, details: detailsOf('Meta Ads') });
 await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent('What should we work on today?');
 // Each Agent's face is on its chip, so the head draws the picked one's alone.
 expect(screen.container.querySelectorAll('.empty-chat__faces .face')).toHaveLength(1);
 expect(chips(screen).map(chip => chip.textContent)).toEqual(['Lead', 'SEO', 'Meta Ads']);
 expect(chips(screen).map(chip => chip.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
 expect(screen.container.querySelector('.agent-picker')?.getAttribute('aria-label')).toBe('Pick an agent');
 expect(suggestions(screen).map(button => button.textContent)).toEqual(['What can you do, and which tools do you need?', 'Start with a first jobPlan a Meta campaign for our next offer, with a budget you suggest']);
 // A chip carries a face of its own, hidden from the reader who hears the Agent's name beside it.
 expect(chips(screen).every(chip => chip.querySelector('.chip__face[aria-hidden="true"] .face'))).toBe(true);
});

test('a Viewer sees the face and the picker of the known empty chat, and no suggestions', async () => {
 const screen = await chat({ agent: metaAds, empty: knownMeta, agents: seen, details: detailsOf('Meta Ads'), writer: false });
 expect(screen.container.querySelector('.suggest')).toBeNull();
 expect(chips(screen)).toHaveLength(3);
 expect(screen.container.querySelector('textarea')).toBeNull();
 await expect.element(screen.getByRole('note').filter({ hasText: 'view-only' })).toBeVisible();
 await screen.getByRole('button', { name: 'Lead', exact: true }).click();
 await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent('LeadMain');
});

test('picking an Agent the Member writes to turns the page into that Agent\'s empty chat: its chip pressed and focused, and the title, the details and the placeholder follow it', async () => {
 const screen = await chat({ agent: seo, empty: knownSeo, agents: seenKnown, details: detailsOf('SEO') });
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write to SEO…');
 await expect.element(screen.getByRole('button', { name: 'New chat · Details: SEO' })).toBeVisible();
 const meta = screen.getByRole('button', { name: 'Meta Ads', exact: true });
 await meta.click();
 await expect.element(meta).toHaveAttribute('aria-pressed', 'true');
 await expect.element(meta).toHaveFocus();
 await expect.element(screen.getByRole('button', { name: 'New chat · Details: Meta Ads' })).toBeVisible();
 await expect.element(screen.getByRole('complementary', { name: 'Details: Meta Ads' })).toBeVisible();
 expect(screen.container.querySelector('.dp-sections')?.textContent).toBe('Activity of Meta Ads');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write to Meta Ads…');
 await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent('What should we work on today?');
 expect(suggestions(screen)[1].textContent).toBe('Start with a first jobPlan a Meta campaign for our next offer, with a budget you suggest');
});

test('a picked Agent\'s panel is drawn at once, its details as they arrive; one that cannot be read leaves no panel and no button for it until it is picked again', async () => {
 let arrive: (view: AgentDetailsView | null) => void = () => {};
 readPicked.mockImplementation(() => new Promise<AgentDetailsView | null>(resolve => { arrive = resolve; }));
 const screen = await chat({ agent: seo, empty: knownSeo, details: detailsOf('SEO'), agents: seenKnown.map(one => one.agent === seo ? one : { ...one, details: null }) });
 const meta = screen.getByRole('button', { name: 'Meta Ads', exact: true });
 const title = screen.getByRole('button', { name: 'New chat · Details: Meta Ads' });
 const panel = screen.getByRole('complementary', { name: 'Details: Meta Ads' });
 await meta.click();
 await expect.element(panel).toBeVisible();
 await expect.element(title).toHaveAttribute('aria-expanded', 'true');
 expect(screen.container.querySelector('.dp-sections')?.textContent).toBe('');
 await vi.waitFor(() => expect(readPicked).toHaveBeenCalledTimes(1));
 arrive(null);
 await expect.element(panel).not.toBeInTheDocument();
 await expect.element(title).not.toBeInTheDocument();
 expect(screen.container.querySelector('.dp-toggle')).toBeNull();
 await screen.getByRole('button', { name: 'SEO', exact: true }).click();
 await expect.element(screen.getByRole('complementary', { name: 'Details: SEO' })).toBeVisible();
 await meta.click();
 await expect.element(panel).toBeVisible();
 await vi.waitFor(() => expect(readPicked).toHaveBeenCalledTimes(2));
 arrive(detailsOf('Meta Ads'));
 await expect.element(screen.getByText('Activity of Meta Ads')).toBeVisible();
 await expect.element(title).toHaveAttribute('aria-expanded', 'true');
});

test('Try again in a picked Agent\'s details reads that Agent again, and a read that fails leaves what is drawn', async () => {
 readPicked.mockReset().mockResolvedValueOnce({ ...detailsOf('Meta Ads'), tabs: { ...detailsOf('Meta Ads').tabs, activity: <AgentLogUnread/> } }).mockRejectedValueOnce(new Error('no connection')).mockResolvedValueOnce(detailsOf('Meta Ads'));
 const screen = await chat({ agent: seo, empty: knownMeta, agents: seen.map(choice => ({ ...choice, details: null })), details: detailsOf('SEO') });
 await screen.getByRole('button', { name: 'Meta Ads', exact: true }).click();
 const again = screen.getByRole('button', { name: 'Try again' });
 await again.click();
 await vi.waitFor(() => expect(readPicked).toHaveBeenCalledTimes(2));
 await expect.element(again).not.toHaveAttribute('aria-disabled');
 await again.click();
 await expect.element(screen.getByText('Activity of Meta Ads')).toBeVisible();
 expect(readPicked.mock.calls.map(call => call[1])).toEqual(['ag-2', 'ag-2', 'ag-2']);
});

test('picking the main Agent shows its own empty chat, and picking an Agent not written to yet shows the new Agent\'s', async () => {
 const screen = await chat({ agent: metaAds, empty: knownMeta, agents: seen, details: detailsOf('Meta Ads') });
 await screen.getByRole('button', { name: 'Lead', exact: true }).click();
 await expect.element(screen.getByText('Need a new agent? Ask Omar.', { exact: true })).toBeVisible();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write to Lead…');
 await expect.element(screen.getByRole('heading', { level: 2 }), { message: 'the focus moves into the empty chat the pick opened' }).toHaveFocus();
 expect(screen.container.querySelector('.agent-picker'), 'the main Agent draws no picker').toBeNull();
 screen.unmount();
 const other = await chat({ agent: metaAds, empty: knownMeta, agents: seen, details: detailsOf('Meta Ads') });
 await other.getByRole('button', { name: 'SEO', exact: true }).click();
 await expect.element(other.getByRole('heading', { level: 2 })).toHaveTextContent('SEO');
 await expect.element(other.getByText('Writes the blog · Works with the whole team', { exact: true })).toBeVisible();
 await expect.element(other.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write to SEO…');
 await expect.element(other.getByRole('complementary', { name: 'Details: SEO' })).toBeVisible();
 await expect.element(other.getByRole('heading', { level: 2 })).toHaveFocus();
 expect(other.container.querySelector('.agent-picker')).toBeNull();
});

test('the two general suggestions fill the composer and send nothing, the second with its own example', async () => {
 const screen = await chat({ agent: metaAds, empty: knownMeta, agents: seen, details: detailsOf('Meta Ads') });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await screen.getByRole('button', { name: 'What can you do', exact: false }).click();
 await expect.element(field).toHaveValue('What can you do, and which tools do you need?');
 await expect.element(field).toHaveFocus();
 await screen.getByRole('button', { name: 'Start with a first job', exact: false }).click();
 await expect.element(field).toHaveValue('What can you do, and which tools do you need?\nStart with a first job: Plan a Meta campaign for our next offer, with a budget you suggest');
 expect(fetches).not.toHaveBeenCalled();
 expect(push).not.toHaveBeenCalled();
});

test('an Agent with no first sentence of its own leaves the job to write, and a Viewer is offered neither suggestion', async () => {
 const screen = await chat({ agent: metaAds, empty: { state: 'known', example: null }, agents: seen, details: detailsOf('Meta Ads') });
 expect(suggestions(screen).map(button => button.textContent)).toEqual(['What can you do, and which tools do you need?', 'Start with a first job']);
 await screen.getByRole('button', { name: 'Start with a first job', exact: false }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Start with a first job: ');
 screen.unmount();
 const viewer = await chat({ agent: metaAds, empty: knownMeta, agents: seen, details: detailsOf('Meta Ads'), writer: false });
 expect(viewer.container.querySelector('.suggest')).toBeNull();
});

test('a message sent after picking starts the Conversation with the picked Agent', async () => {
 fetches.mockImplementation(async () => new Response('{}', { status: 200 }));
 const screen = await chat({ agent: seo, empty: knownSeo, agents: seenKnown, details: detailsOf('SEO') });
 await screen.getByRole('button', { name: 'Meta Ads', exact: true }).click();
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('Plan the June campaign');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => fetches.mock.calls.length).toBe(1);
 const body = JSON.parse(String(fetches.mock.calls[0][1].body));
 expect(body.agent).toBe('ag-2');
 await expect.poll(() => push.mock.calls.length).toBe(1);
 expect(String(push.mock.calls[0][0])).toMatch(/^\/c\/pq-learning\/conversations\/[0-9a-f-]{36}$/);
});

test('a send that failed for one Agent retries into the Agent picked after it, in a Conversation of its own, keeping the text', async () => {
 let attempt = 0;
 fetches.mockImplementation(async () => ++attempt === 1
  ? new Response(JSON.stringify({ error: 'conversationFailed' }), { status: 500 })
  : new Response('{}', { status: 200 }));
 const screen = await chat({ agent: seo, empty: knownSeo, agents: seenKnown, details: detailsOf('SEO') });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('Plan next week');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => screen.container.querySelector('textarea')?.readOnly).toBe(false);
 const first = JSON.parse(String(fetches.mock.calls[0][1].body));
 expect(first.agent).toBe('ag-3');
 await screen.getByRole('button', { name: 'Meta Ads', exact: true }).click();
 await expect.element(field).toHaveValue('Plan next week');
 await userEvent.click(field);
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => fetches.mock.calls.length).toBe(2);
 const second = JSON.parse(String(fetches.mock.calls[1][1].body));
 expect(second.agent).toBe('ag-2');
 expect(second.conversation).toMatch(/^[0-9a-f-]{36}$/);
 expect(second.conversation).not.toBe(first.conversation);
});

test('returning to an Agent whose send failed reuses its Conversation and retry key', async () => {
 let attempt = 0;
 fetches.mockImplementation(async () => ++attempt === 1
  ? new Response(JSON.stringify({ error: 'conversationFailed' }), { status: 500 })
  : new Response('{}', { status: 200 }));
 const screen = await chat({ agent: seo, empty: knownSeo, agents: seenKnown, details: detailsOf('SEO') });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('Plan next week');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => screen.container.querySelector('textarea')?.readOnly).toBe(false);
 const first = JSON.parse(String(fetches.mock.calls[0][1].body));
 expect(first.agent).toBe('ag-3');
 // A → B → A: coming back to SEO keeps the Conversation and the send key its failed send used.
 await screen.getByRole('button', { name: 'Meta Ads', exact: true }).click();
 await expect.element(field).toHaveValue('Plan next week');
 await screen.getByRole('button', { name: 'SEO', exact: true }).click();
 await expect.element(field).toHaveValue('Plan next week');
 await userEvent.click(field);
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => fetches.mock.calls.length).toBe(2);
 const second = JSON.parse(String(fetches.mock.calls[1][1].body));
 expect(second.agent).toBe('ag-3');
 expect(second.conversation).toBe(first.conversation);
 expect(second.sendKey).toBe(first.sendKey);
});

test('no Agent can be picked while a send is on its way, so the pending send still opens its own Conversation', async () => {
 let answer: (response: Response) => void = () => {};
 fetches.mockImplementation(() => new Promise<Response>(resolve => { answer = resolve; }));
 const screen = await chat({ agent: seo, empty: knownSeo, agents: seenKnown, details: detailsOf('SEO') });
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('Plan next week');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => fetches.mock.calls.length).toBe(1);
 const body = JSON.parse(String(fetches.mock.calls[0][1].body));
 expect(body.agent).toBe('ag-3');
 // The message is drawn in place of the empty chat (#2784): no Agent's chip is offered while it is on its way.
 expect(chips(screen)).toEqual([]);
 expect(screen.container.querySelector('.turn--user .bubble--user')?.textContent).toContain('Plan next week');
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write to SEO…');
 await expect.element(screen.getByRole('button', { name: 'New chat · Details: SEO' })).toBeVisible();
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => push.mock.calls.length).toBe(1);
 expect(String(push.mock.calls[0][0])).toMatch(/^\/c\/pq-learning\/conversations\/[0-9a-f-]{36}$/);
});

// #3238: a new chat's words that call another Agent say so before Send, in the private line and the box, and Lead's
// words come back once the mention is gone. The first message goes to the Agent it calls (ROADMAP area 8).
test('a new chat that calls another Agent names it before Send, and Lead again once the mention is gone', async () => {
 await page.viewport(1440, 900);
 const screen = await render(<div className="gw"><><AgentAboutsValue abouts={engineAbouts}>
  <CallableAgentsProvider agents={[lead, metaAds]}><AgentChat slug="pq-learning" company="co-1" agent={lead} details={null} writer team empty={{ state: 'known', example: null }} agents={seenKnown}/></CallableAgentsProvider>
 </AgentAboutsValue></></div>);
 const field = screen.getByRole('textbox', { name: 'Message' });
 const line = () => screen.container.querySelector('.priv-line')?.textContent;
 await expect.poll(line).toBe('A private chat with Lead');
 await expect.element(field).toHaveAttribute('placeholder', 'Write to Lead…');
 await userEvent.type(field, '@Meta');
 await screen.getByRole('option', { name: /Meta Ads/ }).click();
 await expect.element(field).toHaveValue('@Meta Ads ');
 await userEvent.type(field, 'Plan the launch');
 await expect.element(field).toHaveValue('@Meta Ads Plan the launch');
 await expect.poll(line).toBe('A private chat with Meta Ads');
 await expect.element(field).toHaveAttribute('placeholder', 'Write to Meta Ads…');
 await userEvent.clear(field);
 await expect.poll(line).toBe('A private chat with Lead');
 await expect.element(field).toHaveAttribute('placeholder', 'Write to Lead…');
});

// #3238: a new chat's "@" that names no Agent says so, and a word the ready-made gallery answers to opens that card.
test('a word no Agent answers to says so, and a ready-made role it names opens its card', async () => {
 await page.viewport(1440, 900);
 const screen = await render(<div className="gw"><><AgentAboutsValue abouts={engineAbouts}>
  <CallableAgentsProvider agents={[lead]}><AgentChat slug="pq-learning" company="co-1" agent={lead} details={null} writer team empty={{ state: 'known', example: null }} roles={[{ id: 'meta', name: 'Meta ads manager', words: 'Meta ads manager Reach' }]}/></CallableAgentsProvider>
 </AgentAboutsValue></></div>);
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, '@ads');
 const menu = screen.getByRole('listbox', { name: 'Suggestions' });
 await expect.element(menu.getByText('No agent named “ads”')).toBeVisible();
 await expect.element(menu.getByRole('option', { name: 'Meta ads manager' })).toBeVisible();
 await userEvent.keyboard('{Enter}');
 expect(push).toHaveBeenCalledWith('/c/pq-learning/chat?new=ready&role=meta&back=chat');
});

// #3238 review: a card opened from a new chat's "@" is the same chat, so the box keeps its words through the gallery and
// back, and the gallery closes back to that chat rather than to the new-agent flow.
test('a ready-made card opened from a new chat keeps the box’s words through the gallery and back', async () => {
 fetches.mockImplementation(async (url: unknown) => String(url).startsWith('/api/company-apps') ? new Response('', { status: 404 }) : new Response('{}', { status: 200 }));
 await page.viewport(1440, 900);
 const roles = readyRoles(false);
 const tree = (gallery: ComponentProps<typeof AgentChat>['gallery'], newAgent = false) => <div className="gw"><><AgentAboutsValue abouts={engineAbouts}>
  <CallableAgentsProvider agents={[lead]}><AgentChat slug="pq-learning" company="co-1" agent={lead} details={null} writer team empty={{ state: 'known', example: null }} roles={[{ id: 'meta', name: 'Meta ads manager' }]} agents={seenKnown} newAgent={newAgent} gallery={gallery}/></CallableAgentsProvider>
 </AgentAboutsValue></></div>;
 const screen = await render(tree(null));
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'Plan launch with @ads');
 await screen.getByRole('option', { name: 'Meta ads manager' }).click();
 expect(push).toHaveBeenCalledWith('/c/pq-learning/chat?new=ready&role=meta&back=chat');
 await screen.rerender(tree({ company: 'PQ Learning', person: 'p-1', roles, marks: {}, picked: 'meta', back: true }, true));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Plan launch with @ads');
 await screen.rerender(tree(null));
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveValue('Plan launch with @ads');
});

// #3238 review: the new-agent box names the Agent a mention calls too, and its own example comes back once the mention is gone.
test('the new-agent box names the Agent a mention calls', async () => {
 await page.viewport(1440, 900);
 const screen = await render(<div className="gw"><><AgentAboutsValue abouts={engineAbouts}>
  <CallableAgentsProvider agents={[lead, metaAds]}><AgentChat slug="pq-learning" company="co-1" agent={lead} details={null} writer team empty={{ state: 'known', example: null }} agents={seenKnown} newAgent/></CallableAgentsProvider>
 </AgentAboutsValue></></div>);
 const field = screen.getByRole('textbox', { name: 'Message' });
 await expect.element(field).toHaveAttribute('placeholder', 'e.g. I want someone to follow up on WhatsApp leads');
 await userEvent.type(field, '@Meta');
 await screen.getByRole('option', { name: /Meta Ads/ }).click();
 await expect.element(field).toHaveAttribute('placeholder', 'Write to Meta Ads…');
 await expect.poll(() => screen.container.querySelector('.priv-line')?.textContent).toBe('A private chat with Meta Ads');
 await userEvent.clear(field);
 await expect.element(field).toHaveAttribute('placeholder', 'e.g. I want someone to follow up on WhatsApp leads');
});

// #3238 review: a send whose answer was lost may have opened the Conversation with the Agent it named, so a mention
// added to the retry cannot move the line to another Agent.
test('a mention added after a send that may have gone keeps naming the Agent the Conversation holds', async () => {
 fetches.mockRejectedValueOnce(new TypeError('offline'));
 await page.viewport(1440, 900);
 const screen = await render(<div className="gw"><><AgentAboutsValue abouts={engineAbouts}>
  <CallableAgentsProvider agents={[lead, metaAds]}><AgentChat slug="pq-learning" company="co-1" agent={lead} details={null} writer team empty={{ state: 'known', example: null }} agents={seenKnown}/></CallableAgentsProvider>
 </AgentAboutsValue></></div>);
 const field = screen.getByRole('textbox', { name: 'Message' });
 await userEvent.type(field, 'Plan the launch');
 await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('alert'), { timeout: 8000 }).toHaveTextContent('Maybe sent: the answer was lost. Send it again as it is; it never goes twice.');
 await userEvent.type(field, ' @Meta');
 await screen.getByRole('option', { name: /Meta Ads/ }).click();
 await userEvent.type(field, 'help');
 await expect.element(field).toHaveValue('Plan the launch @Meta Ads help');
 await expect.poll(() => screen.container.querySelector('.priv-line')?.textContent).toBe('A private chat with Lead');
 await expect.element(field).toHaveAttribute('placeholder', 'Write to Lead…');
});

// The Agent picked from the chips is the page's Agent for the Shell too (#1476): the search box's Ask then names, and
// hands its words to, the Agent the composer writes to, not the one the address opened.
test('picking another Agent from the chips makes it the Agent the Shell marks for this page', async () => {
 const Probe = () => <output data-testid="place-agent">{useShellPlace().agent}</output>;
 const screen = await render(<><ShellPlace lead="ag-1" chatAgents={{}}>
  <AgentChat slug="pq-learning" company="co-1" agent={metaAds} details={detailsOf('Meta Ads')} writer team empty={knownMeta} agents={seen}/><Probe/>
 </ShellPlace></>);
 await expect.element(screen.getByTestId('place-agent')).toHaveTextContent('ag-2');
 await screen.getByRole('button', { name: 'Lead', exact: true }).click();
 await expect.element(screen.getByTestId('place-agent')).toHaveTextContent('ag-1');
});

// #3997: the composer says the provider's limit and its reset before a press, leaves it past the reset, and invents no
// reset time when the Engine gives none.
test('the composer says the provider limit until its reset before a press, and invents no reset when none was given', async () => {
 await page.viewport(1440, 900);
 const tree = (providerLimit: ComponentProps<typeof AgentChat>['providerLimit']) => <div className="gw"><AgentAboutsValue abouts={engineAbouts}>
  <CallableAgentsProvider agents={[lead]}><AgentChat slug="pq-learning" company="co-1" agent={lead} details={null} writer team empty={{ state: 'known', example: null }} providerLimit={providerLimit}/></CallableAgentsProvider>
 </AgentAboutsValue></div>;
 const future = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
 const screen = await render(tree({ limits: { 'openai-codex': future }, owner: true }));
 await expect.element(screen.getByText(/^The Agents are at the provider’s limit until /)).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'Open Providers' })).toBeVisible();
 const zone = screen.container.querySelector('[data-provider-limit]')?.textContent ?? '';
 expect(zone).toMatch(/\d{1,2}:\d{2}\W+[AP]M/);
 await screen.rerender(tree({ limits: { 'openai-codex': null }, owner: false }));
 await expect.element(screen.getByText('The Agents are at the provider’s limit. Ask an Administrator to check Providers.')).toBeVisible();
 expect(screen.container.querySelector('[data-provider-limit]')?.textContent).not.toContain('until');
 await screen.rerender(tree({ limits: { 'openai-codex': new Date(Date.now() - 60_000).toISOString() }, owner: true }));
 await expect.poll(() => screen.container.querySelector('[data-provider-limit]')).toBeNull();
});

// #3028 (#3075 review): the search box opens the ready-made gallery on /chat without a new page, so an Agent picked from
// the chips before it stays picked; the gallery is still Lead's, and the role is asked of Lead.
test('a role opened over the chat after another Agent was picked is still asked of Lead', async () => {
 fetches.mockImplementation(async (url: unknown) => String(url).startsWith('/api/company-apps') ? new Response('', { status: 404 }) : new Response('{}', { status: 200 }));
 const known = [{ agent: lead, empty: knownMeta, details: detailsOf('Lead') }, { agent: seo, empty: knownSeo, details: detailsOf('SEO') }, { agent: metaAds, empty: knownMeta, details: detailsOf('Meta Ads') }];
 const shell = (gallery: ComponentProps<typeof AgentChat>['gallery']) => <div className="gw"><><AgentAboutsValue abouts={engineAbouts}>
  <AgentChat slug="pq-learning" company="co-1" agent={lead} details={detailsOf('Lead')} writer team empty={knownMeta} agents={known} newAgent gallery={gallery}/>
 </AgentAboutsValue></></div>;
 await page.viewport(1440, 900);
 const screen = await render(shell(null));
 await screen.getByRole('button', { name: 'Meta Ads', exact: true }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Message' })).toHaveAttribute('placeholder', 'Write to Meta Ads…');
 await screen.rerender(shell({ company: 'PQ Learning', person: 'p-1', roles: readyRoles(false), marks: {}, picked: 'writer' }));
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 const asks = () => fetches.mock.calls.filter(([url]) => !String(url).startsWith('/api/company-apps'));
 await expect.poll(() => asks().length).toBe(1);
 expect(JSON.parse(String(asks()[0][1]?.body))).toMatchObject({ agent: 'ag-1', role: 'writer' });
});

// The main Agent's About comes from the Engine after the page is drawn (ADR 0030). Its place is kept meanwhile, so nothing
// under it moves when the words come; when the Engine has none, the place goes.
test('the suggestions stand where they are when the main Agent\'s About arrives', async () => {
 const empty: EmptyChat = { state: 'main', reader: 'owner', owners: [] };
 await page.viewport(1440, 900);
 const top = async (about?: string) => {
  const drawn = <AgentChat slug="pq-learning" company="co-1" agent={lead} details={null} writer team empty={empty}/>;
  const screen = await render(<div className="gw">{about === undefined ? drawn : <AgentAboutsValue abouts={about ? { 'ag-1': about } : {}}>{drawn}</AgentAboutsValue>}</div>);
  await expect.element(screen.getByRole('button', { name: /^A new SEO article/ })).toBeVisible();
  const at = box(suggestions(screen)[0]).top; await screen.unmount(); return at;
 };
 const reading = await top();
 expect(await top('Leads the marketing team.')).toBe(reading);
 expect(await top('Leads the marketing team: plans the week, runs the Team chat and turns briefs into clear next steps.')).toBe(reading);
 expect(await top('')).toBeLessThan(reading);
});

// A chat that began with a document could not be begun: the new chat's box offered images alone, so a phone's picker showed
// a PDF greyed out, and two photos from its camera were refused as too large together. The server takes any file with a
// first message, as with every later one.
test('a new chat is begun with any file, and with photos as a camera takes them', async () => {
 const sent: FormData[] = [];
 fetches.mockImplementation(async (url: unknown, init?: RequestInit) => { if (init?.body instanceof FormData) sent.push(init.body); return Response.json({ run: 'r-1' }); });
 const screen = await chat({ empty: { state: 'main', reader: 'owner', owners: [] }, width: 390 });
 const input = screen.container.querySelector<HTMLInputElement>('.composer input[type="file"]')!;
 expect(input.accept).toBe('');
 const files = [new File(['%PDF-1.4'], 'Łódź sales report (final).pdf', { type: 'application/pdf' }), ...['Photo ő1.jpg', 'Photo ő2.jpg'].map(name => new File([new Uint8Array(5_000_000)], name, { type: 'image/jpeg' }))];
 await userEvent.upload(input, files);
 for (const { name } of files) await expect.element(screen.getByText(name).first()).toBeInTheDocument();
 await userEvent.type(screen.getByRole('textbox', { name: 'Message' }), 'Check these{Enter}');
 await expect.poll(() => sent.length).toBe(1);
 expect([...sent[0].values()].filter(value => value instanceof File).map(file => (file as File).name)).toEqual(files.map(file => file.name));
});
