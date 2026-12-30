import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { act, type ComponentProps, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { ConversationTurns } from '@/app/conversation-thread';
import { useRerun } from '@/app/conversation/rerun';
import { appsChanged, useHeldApps } from '@/app/company-apps-read';
import { SignInLine } from '@/app/conversation/card-lines';
import { LooksProvider } from '@/lib/agent-looks-client';
import { agentRenamed, agentsRead } from '@/app/agent-renames';
import type { CompanyLooks } from '@/lib/agent-looks';
import { locale } from '@/lib/i18n.mjs';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
// The page draws a Conversation's frame at once and reads its messages from the Engine's session (#875): each session
// holds the messages `view` gave it; its usage reads as none, and nothing else answers.
type Messages = ConversationRecord['messages'];
const sessions = new Map<string, Messages>();
const found = (messages: Messages) => Response.json({ state: 'found', messages, nextOffset: messages.length, hasMore: false });
const never = () => new Promise<Response>(() => {});
const conversationOf = (url: string) => new URLSearchParams(url.slice(url.indexOf('?'))).get('conversation') ?? '';
beforeEach(() => vi.stubGlobal('fetch', async (url: string) => url.includes('&intent=read') ? found(sessions.get(conversationOf(url)) ?? []) : url.includes('&intent=usage') ? Response.json({}) : never()));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); sessions.clear(); agentsRead(['ag-rename']); });

const at = '2026-06-10T09:41:00Z';
// Lead's Conversation, the frame the tests below start from.
const lead: ConversationRecord = {
 conversation: { id: 'cv-1', agent_id: null, agent_name: 'Lead', face: 'c-1' }, messages: [],
 usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false
};

const talk = (messages: ConversationRecord['messages'], more: Partial<ConversationRecord> = {}): ConversationRecord => ({
 conversation: { id: 'cv-2', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false, ...more
});
// The Conversation's page, its session holding the record's messages. Each is a Conversation of its own, since the page
// keeps the last read of a Conversation in this browser.
let opens = 0;
const view = (initial: ConversationRecord, { agent = null, title = '', owner = false, open = false, person }: { agent?: ComponentProps<typeof ConversationView>['agent'], title?: string, owner?: boolean, open?: boolean, person?: string } = {}) => {
 const frame = { ...initial, conversation: { ...initial.conversation, id: `${initial.conversation.id}-${++opens}` }, messages: [] };
 sessions.set(frame.conversation.id, initial.messages);
 return <><ConversationView slug="rs-learning" agent={agent} details={null} company="co-1" conversation={frame.conversation} title={title} writer person={person}><EngineLoaded initial={frame} team={false} owner={owner} open={open}/></ConversationView></>;
};
// The transcript alone, drawn from the record with no Run open: what each message, card and line of it looks like.
const transcript = (record: ConversationRecord, working = false): ReactNode => <><div className="chat">
 <ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={{ view: null, reply: '', working }}/></div></>;
const sent = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Draft the long launch plan', created_at: at };

// #3903: an Administrator opens another person's Conversation with the composer and the acts it offers its owner: it is
// theirs to write and act in, while the messages stay the same.
test('another person\'s Conversation opens for an Administrator with its composer and acts', async () => {
 const first = { ...sent, row: 1 };
 const reply = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Here is the plan.', created_at: at, row: 2, turn: 't1' };
 const initial = talk([first, reply], { conversation: { id: 'cv-admin', agent_id: 'ag-1', agent_name: 'Mona', face: 'c-2' } });
 sessions.set(initial.conversation.id, initial.messages);
 const screen = await render(<div className="gw"><ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={initial.conversation} title="Mona’s plan" writer own person="admin-1" personName="Omar"><EngineLoaded initial={{ ...initial, messages: [] }} team={false}/></ConversationView></div>);
 await expect.element(screen.getByText('Here is the plan.')).toBeVisible();
 await expect.element(screen.getByLabelText('Message')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'More: this conversation' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Read aloud' })).toBeVisible();
 expect(screen.container.querySelector('[data-act="regenerate"]')).not.toBeNull();
 expect(screen.container.querySelector('[data-act="edit"]')).not.toBeNull();
 await screen.unmount();
});

// #2143: the usage line counts what the Engine counted as input, the cache reads and writes among it, and its hover
// names the part read from the cache, so a long Conversation that mostly read its cache does not look cheap.
test('a Conversation whose session read its input from the cache shows the full total, and its detail names the cached part', async () => {
 const screen = await render(<div className="gw">{view(talk([sent, { id: 2, author: 'agent', author_name: 'Mona', body: 'Here is the week.', created_at: at }], { usage: { input: 33878975, output: 626363, cached: 30514502 } }))}</div>);
 await expect.poll(() => screen.container.querySelector('[data-usage]')?.textContent).toBe('34,505,338 tokens (33,878,975 in, 626,363 out)');
 expect(screen.container.querySelector('[data-usage]')?.getAttribute('title')).toBe('Read from cache: 30,514,502 input tokens');
});

// #1133: an App's sign-in link an Agent says in its reply is a link the person can open, in a new tab, the words as the
// Agent wrote them; a markdown link keeps its own words, and a sentence's punctuation is not the address's.
test('a link an Agent says in its reply opens, and its words stay the reply\'s', async () => {
 const link='https://mcp.example/authorize?state=abc&redirect_uri=https%3A%2F%2Fapp.example%2Fapi%2Fapps%2Fcallback%2Fmy-app';
 const screen=await render(transcript(talk([sent, { id: 2, author: 'agent', author_name: 'Mona', body: `Sign in here: ${link} and tell me.`, created_at: at }])));
 const anchor=screen.getByRole('link');
 await expect.element(anchor).toHaveAttribute('href',link);
 await expect.element(anchor).toHaveAttribute('target','_blank');
 await expect.element(anchor).toHaveTextContent(link);
 await expect.element(screen.getByText(/Sign in here:/)).toBeVisible();
});

test('a markdown link and a sentence\'s punctuation leave the address whole', async () => {
 const address='https://mcp.example/authorize?state=abc123456&app=my-app';
 const screen=await render(transcript(talk([sent, { id: 2, author: 'agent', author_name: 'Mona', body: `Open [Authorize](${address}), then say when you are done.`, created_at: at }])));
 const anchor=screen.getByRole('link',{name:'Authorize'});
 await expect.element(anchor).toHaveAttribute('href',address);
 await expect.element(screen.getByText(/then say when you are done/)).toBeVisible();
 const bare=await render(transcript(talk([sent, { id: 3, author: 'agent', author_name: 'Mona', body: `Sign in at ${address}.`, created_at: at }])));
 await expect.element(bare.getByRole('link',{name:address})).toHaveAttribute('href',address);
});

test('while the Agent works the transcript says so, and the line goes once the reply is in the record', async () => {
 const screen = await render(transcript(talk([sent], { pending: true })));
 await expect.element(screen.getByRole('status')).toHaveTextContent('Thinking');
 await screen.rerender(transcript(talk([sent, { id: 2, author: 'agent', author_name: 'Mona', body: 'Reply to: Draft the long launch plan', created_at: at }])));
 await expect.element(screen.getByText('Reply to: Draft the long launch plan')).toBeVisible();
 await expect.element(screen.getByRole('status')).not.toBeInTheDocument();
});

test('a message whose run the engine no longer knows is marked lost', async () => {
 const screen = await render(transcript(talk([{ ...sent, lost: true }], { failed: true })));
 const turn = screen.getByRole('list', { name: 'Messages' }).getByRole('listitem').filter({ hasText: 'Draft the long launch plan' });
 await expect.element(turn.getByText('Lost: the agent engine no longer has this reply.')).toBeVisible();
});

// #768, on the Engine (#875): a first read of the session's messages that fails, with no earlier read kept in this
// browser, says the Conversation could not be read, with "Try again", which reads it again; a read that lands takes the
// line away and draws the messages.
for (const [unread, tryAgain] of [['This Conversation couldn’t be read.', 'Try again']] as const) test(`a Conversation whose first read fails says it could not be read, with Try again, which reads it again`, async () => {
 let failing = true;
 const reads = vi.fn();
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.includes('&intent=read')) { reads(); return failing ? Response.json({ error: 'conversationUnread' }, { status: 503 }) : found([sent, { id: 2, author: 'agent', author_name: 'Lead', body: 'Here is the plan.', created_at: at }]); }
  return url.includes('&intent=usage') ? Response.json({}) : never();
 });
 const frame = talk([], { conversation: { id: 'cv-unread', agent_id: null, agent_name: 'Lead', face: 'c-2' } });
 const screen = await render(<><ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer><EngineLoaded initial={frame} team={false}/></ConversationView></>);
 const line = () => screen.container.querySelector('[data-outcome="unread"]');
 await expect.poll(() => line()?.textContent).toBe(`${unread} ${tryAgain}`);
 expect(reads).toHaveBeenCalledTimes(1);
 expect(screen.container.querySelector('.turns'), 'no empty Conversation in its place').toBeNull();
 failing = false;
 await screen.getByRole('button', { name: tryAgain }).click();
 await expect.poll(() => screen.container.textContent).toContain('Here is the plan.');
 expect(reads).toHaveBeenCalledTimes(2);
 expect(line()).toBeNull();
});

// #764: a message sent while the Agent works waits behind the current reply and says so; one about to start is an
// ordinary message.
for (const [waits] of [['It’ll read this after the current reply']] as const) test(`a message waiting behind the current reply says so, and one about to start is an ordinary message`, async () => {
 const next = { id: 5, author: 'person' as const, author_name: 'Omar', body: 'Now the email version', created_at: at, kind: 'sending' as const };
 const waiting = await render(transcript(talk([sent, { ...next, behind: true }], { pending: true })));
 await expect.element(waiting.getByText(waits)).toBeVisible();
 expect(waiting.container.querySelector('.is-queued')?.textContent).toContain('Now the email version');
 const starting = await render(transcript(talk([sent, next], { pending: true })));
 expect(starting.container.querySelector('.is-queued'), 'a turn about to start is an ordinary message').toBeNull();
 expect(starting.container.querySelector('.queued')).toBeNull();
});

// #731: a reply that ran out of usage names the accounts that ran out, as Settings › Providers names them, each in its own
// direction, beside when the usage resets; with none named the line stays as it was.
for (const [names, line] of [
 [['ChatGPT', 'حساب عمر'], 'ChatGPT and حساب عمر ran out of usage.']] as const) test(`a reply that ran out of usage names the accounts that ran out`, async () => {
 const screen = await render(transcript(talk([asking], { failed: true, modelRefused: { reason: 'access', owner: false, resetsAt: '2027-05-01T19:24:00.000Z', ranOut: [...names] } })));
 const alert = screen.getByRole('alert');
 await expect.poll(() => alert.element().textContent).toContain(line);
 expect([...alert.element().querySelectorAll('bdi')].map(name => name.textContent)).toEqual([...names]);
 expect(alert.element().querySelector('time')).not.toBeNull();
 await screen.unmount();
 const unnamed = await render(transcript(talk([asking], { failed: true, modelRefused: { reason: 'access', owner: false } })));
 expect(unnamed.getByRole('alert').element().querySelector('bdi')).toBeNull();
 await unnamed.unmount();
});

for (const [dir, body, own] of [['ltr', 'خطة الكورس for Meta', 'rtl']] as const) test(`in ${dir} the person's turn sits on the end side and the Agent's on the start side, and a message in the other script keeps its own direction`, async () => {
 await page.viewport(1440, 900);
 document.documentElement.dir = dir;
 onTestFinished(() => { document.documentElement.dir = ''; });
 const screen = await render(<div className="gw" dir={dir}>{view(talk([{ ...sent, body }, { id: 2, author: 'agent', author_name: 'Mona', body: 'On it.', created_at: at }]), { title: body })}</div>);
 const list = screen.getByRole('list'); await expect.element(list.getByText('On it.')).toBeVisible();
 const column = list.element().getBoundingClientRect();
 // The reply's words are a paragraph of its Markdown bubble (#1474): the bubble is what sits on the start side.
 const [mine, reply] = [list.getByText(body).element(), list.getByText('On it.').element().closest('.bubble')!];
 const [person, agent] = [mine.getBoundingClientRect(), reply.getBoundingClientRect()];
 const [start, end] = dir === 'ltr' ? ['left', 'right'] as const : ['right', 'left'] as const;
 expect([Math.round(person[end]), Math.round(agent[start])]).toEqual([Math.round(column[end]), Math.round(column[start])]);
 expect(person.width).toBeLessThan(column.width / 2);
 expect(agent.width).toBeLessThan(column.width / 2);
 expect(getComputedStyle(mine).direction).toBe(own);
 expect(getComputedStyle(screen.getByRole('heading').getByText(body).element()).direction).toBe(own);
});

const leadAgent = { id: 'ag-1', connection_id: 'c-1', name: 'Lead', main: true };
test('Lead\'s sentence to try in a new workspace keeps the text already typed and follows it on the next line', async () => {
 const empty: ConversationRecord = lead;
 const screen = await render(<div className="gw">{view(empty, { agent: leadAgent, owner: true })}</div>);
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('First, the numbers');
 await screen.getByRole('button', { name: 'I want someone to run our Meta and Google ads' }).click();
 await expect.element(field).toHaveValue('First, the numbers\nI want someone to run our Meta and Google ads');
 await expect.element(field).toHaveFocus();
});

// Only an Administrator adds an Agent (decision 0074, point 8): a Manager or a Contributor in an empty Conversation with
// Lead is told to ask an Administrator, and offered no sentence asking Lead for one (#1317).
test('a Manager or a Contributor in an empty Conversation with Lead is told to ask an Administrator, with no sentence asking Lead for an Agent', async () => {
 const screen = await render(<div className="gw">{view(lead, { agent: leadAgent })}</div>);
 await expect.element(screen.getByText('I’m Lead. Need a new agent? Ask an Administrator.', { exact: true })).toBeVisible();
 expect(screen.container.querySelector('.try-one')).toBeNull();
});

// A person's message the tests below start from.
const asking = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'Plan the December campaign', created_at: at };

// #422: a reply that failed because the Company has no model at all says so instead of offering a retry: the Owner
// gets the way to Settings, Subscription and models; a Member is told to ask the Owner.
const words = {
 en: { line: 'This company has no AI subscription or model key connected yet, so its agents can’t reply.', connect: 'Connect one in Providers', ask: 'Ask an Administrator of the company to connect one in Settings.', retry: 'Send the message again.' }
} as const;
for (const owner of [true, false]) test(`a reply that failed for want of a model tells ${owner ? 'the Owner where to connect one' : 'a Member to ask the Owner'}`, async () => {
 const said = words.en;
 const screen = await render(transcript(talk([asking], { failed: true, noModel: { owner } })));
 const line = screen.getByRole('alert').filter({ hasText: said.line });
 await expect.element(line).toBeVisible();
 await expect.element(line.filter({ hasText: said.retry })).not.toBeInTheDocument();
 if (owner) {
  await expect.element(line.getByRole('link', { name: said.connect })).toHaveAttribute('href', '/c/rs-learning/settings?section=models');
  await expect.element(line.filter({ hasText: said.ask })).not.toBeInTheDocument();
 } else {
  await expect.element(line.filter({ hasText: said.ask })).toBeVisible();
  await expect.element(line.getByRole('link')).not.toBeInTheDocument();
 }
});

// #5378: once a teammate put the account right, the chat left open runs the same message again from that line.
test('the line that says why a reply failed has Try again for whoever writes there', async () => {
 const again = vi.fn(); const live = { view: null, reply: '', working: false, ending: 'unfinished' as const, again };
 const drawn = (writer: boolean) => <div className="chat"><ConversationTurns slug="rs-learning" company="co-1" record={talk([asking], { failed: true, modelRefused: { reason: 'credit', owner: false } })} writer={writer} asked={() => {}} live={live}/></div>;
 const screen = await render(drawn(true));
 await screen.getByRole('alert').filter({ hasText: 'has no credit left' }).getByRole('button', { name: 'Try again' }).click();
 expect(again).toHaveBeenCalledOnce();
 await screen.rerender(drawn(false));
 await expect.element(screen.getByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
});

// #457: a model error a retry cannot fix names its cause, with no retry: the Owner gets the way to the Agent's model in
// Subscription and models, a Member is told to ask the Owner, in English and Arabic.
const refusedWords = {
 en: { credit: 'Mona could not reply: the company’s model key has no credit left.', key: 'Mona could not reply: the model provider refused the company’s key or sign-in.', model: 'Mona could not reply: its model is not available from the provider.', fix: 'Check the agent’s model in Providers', ask: 'Ask an Administrator of the company to check it in Settings.', retry: 'Send the message again.' }
} as const;
const refusedOutcome = { credit: 'no-credit', key: 'key-refused', model: 'model-missing' } as const;
for (const reason of ['credit', 'key', 'model'] as const) for (const owner of [true, false]) test(`a reply that failed for ${reason === 'credit' ? 'no credit' : reason === 'key' ? 'a refused key' : 'a missing model'} tells ${owner ? 'the Owner where to check it' : 'a Member to ask the Owner'}`, async () => {
 const said = refusedWords.en;
 const screen = await render(transcript(talk([asking], { failed: true, modelRefused: { reason, owner } })));
 const line = screen.getByRole('alert').filter({ hasText: said[reason] });
 await expect.element(line).toBeVisible();
 await expect.element(line).toHaveAttribute('data-outcome', refusedOutcome[reason]);
 await expect.element(line.filter({ hasText: said.retry })).not.toBeInTheDocument();
 if (owner) {
  await expect.element(line.getByRole('link', { name: said.fix })).toHaveAttribute('href', '/c/rs-learning/settings?section=models');
  await expect.element(line.filter({ hasText: said.ask })).not.toBeInTheDocument();
 } else {
  await expect.element(line.filter({ hasText: said.ask })).toBeVisible();
  await expect.element(line.getByRole('link')).not.toBeInTheDocument();
 }
});

// #642: a reply that failed because every account ran out says when the usage resets, in the reader's own zone, when the
// Engine named it, with no retry; with no reset named it says only that the accounts ran out.
for (const [ran, resets, fix] of [
 ['Mona could not reply: every account it can use has run out of usage for now.', 'The usage resets on', 'Add an account or choose a fallback model in Providers']] as const) test(`a reply that ran out of usage says when it resets`, async () => {
 const resetsAt = '2027-05-01T19:24:00.000Z';
 const screen = await render(transcript(talk([asking], { failed: true, modelRefused: { reason: 'access', owner: true, resetsAt } })));
 const line = screen.getByRole('alert').filter({ hasText: ran });
 await expect.element(line).toHaveAttribute('data-outcome', 'no-access');
 const time = line.element().querySelector('time');
 expect(time?.getAttribute('dateTime')).toBe(resetsAt);
 const reader = new Date(resetsAt);
 expect(time?.textContent).toContain(resets);
 expect(time?.textContent).toContain(reader.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }));
 await expect.element(line.getByRole('link', { name: fix })).toBeVisible();
 expect(line.element().textContent).not.toContain('Send the message again');
 await screen.unmount();
 const unnamed = await render(transcript(talk([asking], { failed: true, modelRefused: { reason: 'access', owner: true } })));
 await expect.element(unnamed.getByRole('alert').filter({ hasText: ran })).toBeVisible();
 expect(unnamed.getByRole('alert').element().querySelector('time')).toBeNull();
 await unnamed.unmount();
});

// #530: a job command's target whose model call was refused is the Agent the line names, not the chat's own.
test('a job command\'s target out of credit is the Agent the line names', async () => {
 const screen = await render(transcript(talk([asking], { failed: true, modelRefused: { reason: 'credit', owner: false, agent: 'Ads' } })));
 await expect.element(screen.getByRole('alert').filter({ hasText: 'Ads could not reply: the company’s model key has no credit left.' })).toBeVisible();
});

// #155, #880: the images a message was sent with sit under the person's bubble, each a thumbnail of itself drawn from the
// Engine's session by its key under the message; a message with images alone shows no empty bubble.
test('a sent message keeps its images under its bubble, and a message of images alone shows no bubble', async () => {
 // As the read of a Conversation gives a person's images (lib/conversation-messages.ts).
 const files = [{ id: 0, key: 'i1-0', name: '', image: true as const }, { id: 1, key: 'i1-1', name: '', image: true as const }];
 const withText = await render(transcript(talk([{ ...sent, body: 'Here is the cover', files }])));
 const turn = withText.getByRole('list', { name: 'Messages' }).getByRole('listitem').filter({ hasText: 'Here is the cover' });
 await expect.element(turn.getByRole('link', { name: 'Open Image 1' })).toHaveAttribute('href', '/c/rs-learning/files/conversation/cv-2/i1-0');
 await expect.element(turn.getByRole('link', { name: 'Open Image 2' })).toHaveAttribute('href', '/c/rs-learning/files/conversation/cv-2/i1-1');
 expect(turn.element().querySelector('.bubble--user')?.textContent).toBe('Here is the cover');
 // Far below the screen: the image is never asked of its route, which no server answers here (one that fails is its name, #4534).
 const alone = await render(<div style={{ paddingTop: 100000 }}>{transcript(talk([{ ...sent, id: 3, body: '', files: [{ id: 0, key: 'i3-0', name: '', image: true }] }]))}</div>);
 const quiet = alone.container.querySelector('.turn--user')!;
 expect(quiet.querySelector('a')?.getAttribute('aria-label')).toBe('Open Image 1');
 expect(quiet.querySelector('img')?.getAttribute('src')).toBe('/c/rs-learning/files/conversation/cv-2/i3-0');
 expect(quiet.querySelector('.bubble--user')).toBeNull();
});

// #132 (design-reference: msgHTML's msg-in, cleared after one draw; agentCardHTML's card-in; .thinking .shimmer): what
// arrives while the Conversation is open rises once, what it held when it opened stays still, and the working line's
// words breathe.
const motionOf = (element: Element) => { const style = getComputedStyle(element); return [style.animationName, style.animationDuration, style.animationTimingFunction]; };
const turnOf = (text: string) => [...document.querySelectorAll('.turns > li')].find(turn => turn.textContent?.includes(text))!;
const rises = ['gw-rise', '0.18s', 'cubic-bezier(0.16, 1, 0.3, 1)'];
// Drawn inside the shell's root and its transcript, as the app draws a Conversation, so its stylesheet applies; a read of
// the Conversation that brings more is the same transcript drawn again with them.
const inShell = (record: ConversationRecord) => <div className="gw"><div className="transcript">{transcript(record)}</div></div>;

test('a turn that arrives while the Conversation is open rises once; the turns it opened with and the queued turn once started do not', async () => {
 const queued = { id: 0, author: 'person' as const, author_name: 'Omar', body: 'And the budget?', created_at: at, kind: 'queued' as const };
 const reply = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Here is the plan.', created_at: at };
 const started = { id: 3, author: 'person' as const, author_name: 'Omar', body: 'And the budget?', created_at: at };
 const screen = await render(inShell(talk([sent], { pending: true })));
 expect(motionOf(turnOf('Draft the long launch plan'))[0]).toBe('none');
 await screen.rerender(inShell(talk([sent, reply, queued], { pending: true })));
 await expect.poll(() => turnOf('Here is the plan.')).toBeTruthy();
 expect(motionOf(turnOf('Here is the plan.'))).toEqual(rises);
 expect(motionOf(turnOf('And the budget?'))).toEqual(rises);
 expect(motionOf(turnOf('Draft the long launch plan'))[0]).toBe('none');
 // An animation plays again only when its element is put in the page again or its class comes back. Three further
 // reads (the queued turn starts, then the record comes back the same twice) keep the reply's element as it was, and
 // the started turn is the queued turn's own element, kept in its place (#1072), so its one rise never plays again.
 const replyTurn = turnOf('Here is the plan.');
 const queuedTurn = turnOf('And the budget?');
 const risen = queuedTurn.getAnimations()[0];
 for (let read = 0; read < 3; read++) await screen.rerender(inShell(talk([sent, reply, started], { pending: true })));
 await expect.poll(() => turnOf('And the budget?').classList.contains('is-queued')).toBe(false);
 expect(turnOf('Here is the plan.')).toBe(replyTurn);
 expect(replyTurn.classList.contains('msg-in')).toBe(true);
 expect(turnOf('And the budget?')).toBe(queuedTurn);
 expect(queuedTurn.getAnimations().filter(animation => animation !== risen && (animation as CSSAnimation).animationName === 'gw-rise')).toEqual([]);
 expect(motionOf(turnOf('Draft the long launch plan'))[0]).toBe('none');
});

test('a Conversation opened with its history moves nothing but the working line\'s dot, which breathes, and are still with reduced motion', async () => {
 const made = { id: 4, author: 'agent' as const, author_name: 'Mona', body: 'Made it.', created_at: at, cards: [{ kind: 'made' as const, agent: { id: 'ag-9', connection_id: 'c-9', name: 'Reach', job: 'Runs Meta ads', apps: [], fresh: false, created_at: at } }] };
 await render(inShell(talk([sent, made], { pending: true, working: 'Omar' })));
 await expect.element(page.getByRole('status')).toBeVisible();
 // An Agent's face lives by itself (components/face-life), as it does on every page; nothing else moves.
 const moving = [...document.querySelectorAll('.transcript *')].filter(element => !element.closest('.fw') && getComputedStyle(element).animationName !== 'none');
 expect(moving.map(element => element.className)).toEqual(['dot dot--working']);
 const dot = document.querySelector('.steps__toggle .dot')!;
 const style = getComputedStyle(dot);
 expect([style.animationName, style.animationDuration, style.animationTimingFunction, style.animationIterationCount]).toEqual(['gw-breathe', '1.4s', 'ease-in-out', 'infinite']);
 expect(document.querySelector('.steps__toggle')?.textContent).toBe('Thinking');
 expect(document.querySelector('.ac-card')!.className).toBe('ac-card');
 await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
 onTestFinished(async () => { await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }); });
 expect([getComputedStyle(dot).animationName, getComputedStyle(dot).opacity]).toEqual(['none', '1']);
});

test('the card for an Agent Lead makes while the Conversation is open rises in over 260ms', async () => {
 const made = { id: 4, author: 'agent' as const, author_name: 'Mona', body: 'Made it.', created_at: at, cards: [{ kind: 'made' as const, agent: { id: 'ag-9', connection_id: 'c-9', name: 'Reach', job: 'Runs Meta ads', apps: [], fresh: false, created_at: at } }] };
 const screen = await render(inShell(talk([sent], { pending: true })));
 await screen.rerender(inShell(talk([sent, made])));
 await expect.poll(() => document.querySelector('.ac-card')).toBeTruthy();
 expect(motionOf(document.querySelector('.ac-card')!)).toEqual(['gw-rise', '0.26s', 'cubic-bezier(0.16, 1, 0.3, 1)']);
});

test('the made card moved from its own turn into the Agent\'s reply does not rise again', async () => {
 const agent = { id: 'ag-9', connection_id: 'c-9', name: 'Reach', job: 'Runs Meta ads', apps: [], fresh: false, created_at: at };
 const alone = { id: 4, author: 'agent' as const, author_name: 'Mona', body: '', created_at: at, kind: 'made' as const, cards: [{ kind: 'made' as const, agent }] };
 const reply = { id: 5, author: 'agent' as const, author_name: 'Mona', body: 'Made it.', created_at: at, cards: [{ kind: 'made' as const, agent }] };
 const screen = await render(inShell(talk([sent], { pending: true })));
 await screen.rerender(inShell(talk([sent, alone], { pending: true })));
 await expect.poll(() => document.querySelector('.ac-card')?.className).toBe('ac-card card-in');
 await screen.rerender(inShell(talk([sent, reply])));
 await expect.poll(() => turnOf('Made it.')).toBeTruthy();
 expect(document.querySelector('.ac-card')!.className).toBe('ac-card');
});

// #520: the server draws the page in UTC and the reader is in Cairo, two hours ahead in November. Each message's time
// is drawn in UTC, hidden, until the page hydrates, then in the reader's own zone, with no hydration mismatch.
test('a message\'s time the server drew in UTC shows in the reader\'s own zone once the page hydrates, with no hydration error', async () => {
 const zone = (timezoneId: string) => cdp().send('Emulation.setTimezoneOverride', { timezoneId });
 onTestFinished(async () => { await zone(''); });
 const late = '2026-11-12T22:30:00Z';
 const chat: ConversationRecord = { ...lead, messages: [
  { id: 1, author: 'person', author_name: 'Youssef', body: 'Plan this week', created_at: late },
  { id: 2, author: 'agent', author_name: 'Lead', body: 'Here is the plan.', created_at: late },
  { id: 3, author: 'person', author_name: 'Youssef', body: 'Thanks', created_at: late }
 ] };
 await zone('UTC');
 const host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(transcript(chat));
 const times = () => [...host.querySelectorAll('.turns time')];
 // A message of another day says its day too, in the reader's own zone as the time is: past midnight in Cairo it is the
 // next one (#4081). The year is said once the day is not of this year.
 const said = (day: string, clock: string) => Array(3).fill(expect.stringMatching(new RegExp(`^${day}(, \\d{4})?, ${clock}$`)));
 expect(times().map(time => time.textContent)).toEqual(said('Nov 12', '10:30 PM'));
 expect(times().map(time => getComputedStyle(time).visibility), 'hidden until the reader\'s zone is known').toEqual(['hidden', 'hidden', 'hidden']);
 await zone('Africa/Cairo');
 const recoverable = vi.fn();
 const root = await act(async () => hydrateRoot(host, transcript(chat), { onRecoverableError: recoverable }));
 try {
  await expect.poll(() => times().map(time => time.textContent)).toEqual(said('Nov 13', '12:30 AM'));
  expect(times().map(time => getComputedStyle(time).visibility)).toEqual(['visible', 'visible', 'visible']);
  expect(recoverable).not.toHaveBeenCalled();
 } finally { act(() => root.unmount()); host.remove(); }
});

// #702: Mona was removed. A Conversation made after this change keeps her id, so its head and her replies show the look
// she had, read from the Company's looks; one detached before names no Agent and shows her name's first letter.
for (const [kept, face] of [['keeps her id', 'mona'], ['names no Agent', '']] as const) test(`a Conversation whose Agent was removed and ${kept} shows ${face ? 'the look she had' : 'her name\'s first letter'}, in its head and on her replies`, async () => {
 const initial = talk([sent, { id: 2, author: 'agent', author_name: 'Mona', body: 'The plan, in three weeks.', created_at: at }], { conversation: { id: 'cv-9', agent_id: null, agent_name: 'Mona', face } });
 const looks: CompanyLooks = { agents: { mona: { shape: 'squircle', colour: 'jade', temperament: 'neat' } }, removed: { mona: 'Mona' } };
 const screen = await render(<LooksProvider looks={looks}>{view(initial)}</LooksProvider>);
 await expect.element(screen.getByText('The plan, in three weeks.')).toBeVisible();
 for (const place of [document.querySelector('.head-pill')!, document.querySelector('.turn--agent .sender')!]) {
  if (face) expect([place.querySelector<HTMLElement>('.face')?.dataset.agent, place.querySelector<HTMLElement>('.face')?.dataset.colour]).toEqual(['mona', 'jade']);
  else {
   expect(place.querySelector('.face')).toBeNull();
   expect(place.querySelector('.avatar')?.textContent).toBe('M');
  }
 }
});

// Spec #831 (#844): a Card the Agent made in its Run with the Engine's own Kanban tool is one row under its reply, drawn
// from the step the Engine reported (no Handover row): the Card's title and its Agent, and the row opens the Card over
// the board. One given to no Agent of the Company names none.
for (const [made, alone, open] of [['Task made for Ads · Plan the March ads', 'Task made · Plan the March ads', 'Open the task']] as const) test(`a reply whose Run made a Card shows one row that names it and its Agent and opens it`, async () => {
 const step = (card: { id: string, title: string, agent: { id: string, name: string, face: string } | null }) => ({ tool: 'kanban_create', preview: null, state: 'done' as const, card });
 const initial = talk([sent, { id: 2, author: 'agent', author_name: 'Mona', body: 'I gave Ads the March plan.', created_at: at,
  steps: { list: [step({ id: 't_1a2b3c4d', title: 'Plan the March ads', agent: { id: 'ag-1', name: 'Ads', face: 'c-ads' } }), { tool: 'web_search', preview: 'March intake', state: 'done' as const }, step({ id: 't_5e6f7a8b', title: 'Plan the March ads', agent: null })], seconds: 3 } }]);
 const screen = await render(transcript(initial));
 await expect.element(screen.getByText('I gave Ads the March plan.')).toBeVisible();
 const rows = [...document.querySelectorAll('.turns > li')].filter(row => row.querySelector('a')?.textContent === open);
 expect(rows.map(row => row.textContent)).toEqual([`${made}${open}`, `${alone}${open}`]);
 expect(rows.map(row => row.querySelector('a')?.getAttribute('href'))).toEqual(['/c/rs-learning/work/kanban?card=t_1a2b3c4d', '/c/rs-learning/work/kanban?card=t_5e6f7a8b']);
 expect(document.querySelectorAll('[data-handover]')).toHaveLength(0);
});

// #1135 (spec #1124): a reply in which the main Agent gave an Agent an App with a browser sign-in shows a row for it, and
// its Sign in starts that Agent's sign-in through /api/company-apps, as an Agent's Connected tools does: the vendor's
// window opens at the press and the row says the App works once the sign-in connects.
for (const [waits, works, signIn] of [['Notion waits for your sign-in for Analyst', 'Notion works for Analyst', 'Sign in']] as const) test(`an App waiting for a sign-in is signed in from the reply`, async () => {
 const asked: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url === '/api/company-apps') { const body = JSON.parse(String(init?.body)); asked.push(body); return Response.json(body.action === 'connect' ? { url: 'https://vendor.example/sign-in' } : { status: 'connected' }); }
  return url.includes('&intent=read') ? found([]) : url.includes('&intent=usage') ? Response.json({}) : never();
 });
 const opened = { location: { href: '' }, closed: false, close: vi.fn() };
 vi.stubGlobal('open', vi.fn(() => opened));
 const initial = talk([sent, { id: 2, author: 'agent', author_name: 'Lead', body: 'The Analyst has Klaviyo; Notion waits for your sign-in.', created_at: at,
  steps: { list: [{ tool: 'gtmworks_give_apps', preview: null, state: 'done' as const, signIns: [{ app: 'notion', agent: { id: 'a-analyst', name: 'Analyst' } }] }], seconds: 2 } }]);
 const screen = await render(transcript(initial));
 const row = document.querySelector('.turns [data-kind="sign-in"]');
 expect(row?.textContent).toBe(`${waits}${signIn}`);
 await screen.getByRole('button', { name: signIn }).click();
 await expect.poll(() => document.querySelector('.turns [data-kind="sign-in"]')?.textContent, { timeout: 10000 }).toBe(works);
 expect(asked.map(body => [body.agent, body.app, body.action])).toEqual([['a-analyst', 'notion', 'connect'], ['a-analyst', 'notion', 'poll']]);
 expect(opened.location.href).toBe('https://vendor.example/sign-in');
});

// #2737: the line reads the Agent's Apps as its profile holds them now: an App taken from it since (Undo on the made
// Agent's card) offers no sign-in, which would give it again, and says a new connection is the person's own.
for (const [taken] of [['Analyst no longer has Notion. Giving it again makes a new connection, yours, not the main Agent’s.']] as const) test(`an App taken from the Agent since the reply offers no sign-in there`, async () => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', async (url: string) => {
  asked.push(url);
  if (url.startsWith('/api/company-apps?') && url.includes('&agent=a-analyst')) return Response.json({ tools: [{ key: 'klaviyo', name: 'Klaviyo', mark: 'K', state: 'checking', use: '' }] });
  return url.includes('&intent=read') ? found([]) : url.includes('&intent=usage') ? Response.json({}) : never();
 });
 const initial = talk([sent, { id: 2, author: 'agent', author_name: 'Lead', body: 'The Analyst has Klaviyo; Notion waits for your sign-in.', created_at: at,
  steps: { list: [{ tool: 'gtmworks_give_apps', preview: null, state: 'done' as const, signIns: [{ app: 'notion', agent: { id: 'a-analyst', name: 'Analyst' } }] }], seconds: 2 } }]);
 await render(transcript(initial));
 await expect.poll(() => document.querySelector('.turns [data-kind="sign-in"]')?.getAttribute('data-state'), { timeout: 4000 }).toBe('taken');
 const row = document.querySelector('.turns [data-kind="sign-in"]')!;
 expect(row.querySelector('span')?.textContent).toBe(taken);
 expect(row.textContent).not.toContain('Sign in');
 expect(asked.filter(url => url.includes('action=') || url === '/api/company-apps')).toEqual([]);
});

// #4487: an App another Agent is signed in to is connected from the reply with no vendor window (#4449); one only the
// waiting Agent itself has still opens it at the press.
for (const [who, other, windows] of [['another Agent', 'a-lead', 0], ['only the Agent itself', 'a-analyst', 1]] as const) test(`an App ${who} has on opens ${windows} vendor windows from the reply`, async () => {
 const company = `co-shared-${windows}`;
 vi.stubGlobal('fetch', async (url: string) => {
  if (url === '/api/company-apps') return Response.json({ status: 'connected' });
  if (url.endsWith('&kept=1')) return Response.json({ kept: false });
  if (url === `/api/company-apps?company=${company}`) return Response.json({ apps: [{ key: 'notion', name: 'Notion', mark: 'N', state: 'checking',
   agents: ['a-lead', 'a-analyst'].map(id => ({ id, name: id, connection: id, main: id === 'a-lead', own: true, state: id === other ? 'checking' : 'off' })) }] });
  return never();
 });
 const open = vi.fn(() => ({ location: { href: '' }, closed: false, close: vi.fn() }));
 vi.stubGlobal('open', open);
 const Read = () => <output>{useHeldApps({ company, person: '' })?.length ?? 'not read'}</output>;
 const screen = await render(<><ul><SignInLine company={company} rise="" signIn={{ app: 'notion', agent: { id: 'a-analyst', name: 'Analyst' } }}/></ul><Read/></>);
 await expect.poll(() => screen.container.querySelector('output')?.textContent).toBe('1');
 await screen.getByRole('button', { name: 'Sign in' }).click();
 await expect.element(screen.getByText('Notion works for Analyst')).toBeVisible();
 expect(open).toHaveBeenCalledTimes(windows);
});

// #2908 (#2737): an Undo pressed while the Conversation is open takes the sign-in away at once: the line reads the Agent's
// Apps again on every App change this tab makes or hears of, never only when it is first drawn.
test('an App taken from the Agent while the Conversation is open offers no sign-in from then on', async () => {
 let gone = false;
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/company-apps?') && url.includes('&agent=a-analyst')) return Response.json({ tools: gone ? [] : [{ key: 'notion', name: 'Notion', mark: 'N', state: 'waiting', use: '' }] });
  return url.includes('&intent=read') ? found([]) : url.includes('&intent=usage') ? Response.json({}) : never();
 });
 const initial = talk([sent, { id: 2, author: 'agent', author_name: 'Lead', body: 'Notion waits for your sign-in.', created_at: at,
  steps: { list: [{ tool: 'gtmworks_give_apps', preview: null, state: 'done' as const, signIns: [{ app: 'notion', agent: { id: 'a-analyst', name: 'Analyst' } }] }], seconds: 2 } }]);
 await render(transcript(initial));
 await expect.poll(() => document.querySelector('.turns [data-kind="sign-in"]')?.textContent).toContain('Sign in');
 expect(document.querySelector('.turns [data-kind="sign-in"]')?.getAttribute('data-state')).toBeNull();
 gone = true;
 await act(async () => { void appsChanged({ company: 'company-1', person: 'person-1' }); });
 await expect.poll(() => document.querySelector('.turns [data-kind="sign-in"]')?.getAttribute('data-state'), { timeout: 4000 }).toBe('taken');
 expect(document.querySelector('.turns [data-kind="sign-in"]')?.textContent).not.toContain('Sign in');
 // Given again from its page (or a read that had answered from a list kept from before the give): the next read that
 // finds the App with the Agent offers its sign-in again.
 gone = false;
 await act(async () => { void appsChanged({ company: 'company-1', person: 'person-1' }); });
 await expect.poll(() => document.querySelector('.turns [data-kind="sign-in"]')?.textContent, { timeout: 4000 }).toContain('Sign in');
 expect(document.querySelector('.turns [data-kind="sign-in"]')?.getAttribute('data-state')).toBeNull();
});

// #1453: Hermes's tool search is named in words in the finished steps, never by its tool's name.
for (const [search, details] of [['Searched tools schedule', 'Read tool details']] as const) test(`a finished tool search reads in words`, async () => {
 const initial = talk([sent, { id: 2, author: 'agent', author_name: 'Lead', body: 'Done.', created_at: at,
  steps: { list: [{ tool: 'tool_search', preview: 'schedule', state: 'done' as const }, { tool: 'tool_describe', preview: null, state: 'done' as const }, { tool: 'cronjob_manage', preview: 'Excel reminder', state: 'done' as const }], seconds: 2 } }]);
 await render(transcript(initial));
 await expect.poll(() => document.querySelector('.steps__toggle')?.textContent).toBe('Searched tools, read tool details, worked on a Routine');
 document.querySelector<HTMLButtonElement>('.steps__toggle')!.click();
 await expect.poll(() => [...document.querySelectorAll('.turns .step__label')].map(label => label.textContent)).toEqual([search, details, 'Worked on a Routine Excel reminder']);
});

// #1330: a turn its person stopped is drawn as a finished turn is, with the stop note under what it did: its name, its
// steps and the words it had written; one stopped before it wrote says so. While the live line
// for the Run just stopped would say the same, the stopped turn's own note is the one note, and it offers Try again.
test('a stopped turn keeps its name, its steps, its words and the stop note, and the live line is not drawn twice', async () => {
 const steps = { list: [{ tool: 'web_search', preview: 'last week', state: 'done' as const }, { tool: 'terminal', preview: 'npm test', state: 'done' as const }], seconds: 372 };
 const stopped = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Here is the plan so', created_at: at, stopped: true as const, steps };
 const screen = await render(transcript(talk([sent, stopped])));
 const turn = screen.getByRole('list', { name: 'Messages' }).getByRole('listitem').filter({ hasText: 'Here is the plan so' });
 await expect.element(turn.getByRole('button', { name: 'Searched the web, ran a command' })).toBeVisible();
 await expect.element(turn.getByText('Mona was stopped mid-reply')).toBeVisible();
 const before = await render(transcript(talk([sent, { ...stopped, id: 3, body: '' }])));
 expect(before.container.querySelector('[data-outcome=stopped]')?.textContent).toBe('Mona was stopped before replying');
 expect(before.container.querySelectorAll('.bubble--agent')).toHaveLength(0);
 // The Run just stopped here: its turn's note is the only one, with Try again.
 const again = vi.fn();
 const live = await render(<><div className="chat"><ConversationTurns slug="rs-learning" company="co-1" record={talk([sent, stopped], { failed: true })} writer asked={() => {}}
  live={{ view: null, reply: 'Here is the plan so', working: false, ending: 'unfinished', stopped: 'reply', again }}/></div></>);
 expect(live.container.querySelectorAll('[data-outcome=stopped]')).toHaveLength(1);
 await live.getByRole('button', { name: 'Try again' }).click();
 expect(again).toHaveBeenCalledOnce();
});

// #1330: a Card the stopped turn made exists, so its row is still under the turn, with its stop note.
test('a stopped turn that made a Card still shows the Card\'s row and the way to it', async () => {
 const card = { id: 't_f39fce89', title: 'Plan the March ads', agent: { id: 'a-ads', name: 'Ads', face: 'c-3' } };
 const stopped = { id: 2, author: 'agent' as const, author_name: 'Mona', body: '', created_at: at, stopped: true as const,
  steps: { list: [{ tool: 'kanban_create', preview: null, state: 'done' as const, card }, { tool: 'terminal', preview: 'npm test', state: 'failed' as const }], seconds: 540 } };
 const screen = await render(transcript(talk([sent, stopped])));
 await expect.element(screen.getByText('Task made for Ads · Plan the March ads')).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'Open the task' })).toHaveAttribute('href', '/c/rs-learning/work/kanban?card=t_f39fce89');
 await expect.element(screen.getByText('Mona was stopped before replying')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Worked on the Kanban board, ran a command, 1 failed' })).toBeVisible();
});

// #1885: a Routine the main Agent put on another Agent names that Agent, the Routine and when it runs, and its link opens
// Settings › Routines, where the Routine is listed; one made on the speaker itself keeps "See it in details".
test('a Routine put on another Agent names that Agent and opens Settings › Routines', async () => {
 const put = { id: 2, author: 'agent' as const, author_name: 'Lead', body: 'Done.', created_at: at,
  steps: { list: [{ tool: 'gtmworks_add_routine', preview: null, state: 'done' as const, routine: { name: 'Weekly hooks', schedule: '0 9 * * 4', agent: { id: 'a-hooks', name: 'Thursday Hooks' } } }], seconds: 4 } };
 const screen = await render(transcript(talk([sent, put])));
 const line = screen.container.querySelector('[data-kind=routine]');
 expect(line?.querySelector('span')?.textContent).toBe('Routine created for Thursday Hooks: Weekly hooks · Every Thursday · 9:00 AM');
 await expect.element(screen.getByRole('link', { name: 'See it in Routines' })).toHaveAttribute('href', '/c/rs-learning/settings?section=routines');
 expect(screen.container.querySelector('[data-kind=routine] button')).toBeNull();
});

// #1408: a turn the Engine's restart cut off is drawn as a stopped turn is: its name, its steps and the Routine it made,
// and a note in the stopped turn's form saying it was cut off, in English and Arabic. Try again under it is the last
// turn's alone; while the live line for a Run seen to end would say it did not finish, the cut turn's note is the one note.
test('a cut-off turn keeps its steps and the Routine it made, says it was cut off, and offers Try again once', async () => {
 const steps = { list: [{ tool: 'gtmworks_make_agent', preview: null, state: 'done' as const }, { tool: 'cronjob_manage', preview: 'create', state: 'done' as const, routine: { name: 'Lead Sorter', schedule: '0 14 * * 4' } }], seconds: 7 };
 const cut = { id: 2, author: 'agent' as const, author_name: 'Mona', body: '', created_at: at, cut: true as const, steps };
 const retry = vi.fn();
 const screen = await render(<><div className="chat"><ConversationTurns slug="rs-learning" company="co-1" record={talk([sent, cut])} writer asked={() => {}}
  live={{ view: null, reply: '', working: false, retry }}/></div></>);
 const turn = screen.getByRole('list', { name: 'Messages' }).getByRole('listitem').filter({ hasText: 'was cut off' });
 await expect.element(turn.getByRole('button', { name: 'Made an Agent, worked on a Routine' })).toBeVisible();
 await expect.element(turn.getByText(/^Mona was cut off before replying/)).toBeVisible();
 await expect.element(screen.getByText(/^Routine created: Lead Sorter/)).toBeVisible();
 expect(screen.container.querySelectorAll('.bubble--agent')).toHaveLength(0);
 await turn.getByRole('button', { name: 'Try again' }).click();
 expect(retry).toHaveBeenCalledOnce();
 // A cut turn with later turns after it offers no Try again.
 const middle = await render(<><div className="chat"><ConversationTurns slug="rs-learning" company="co-1" record={talk([sent, cut, { ...sent, id: 3, body: 'Is it on?' }])} writer asked={() => {}}
  live={{ view: null, reply: '', working: false, retry }}/></div></>);
 expect(middle.container.querySelector('[data-outcome=cut] button')).toBeNull();
 // The Run just seen to end without finishing: the cut turn's note is the one note, with that Run's Try again.
 const again = vi.fn();
 const live = await render(<><div className="chat"><ConversationTurns slug="rs-learning" company="co-1" record={talk([sent, cut], { failed: true })} writer asked={() => {}}
  live={{ view: null, reply: '', working: false, ending: 'unfinished', again }}/></div></>);
 expect(live.container.querySelectorAll('[data-outcome=cut]')).toHaveLength(1);
 expect(live.container.querySelectorAll('[data-outcome=unfinished]')).toHaveLength(0);
 live.container.querySelector<HTMLButtonElement>('[data-outcome=cut] button')?.click();
 expect(again).toHaveBeenCalledOnce();
});

// #1757: a /bg task whose end the holder stopped following says its end is not known, not that it finished, in English
// and Arabic, and offers no Try again: the task is not a Turn this Conversation can send again.
test('a background task whose end is not known says so, and offers no Try again', async () => {
 const screen = await render(<><div className="chat"><ConversationTurns slug="rs-learning" company="co-1" record={talk([sent], { failed: true })} writer asked={() => {}}
  live={{ view: null, reply: '', working: false, ending: 'unfinished', unfollowed: true }}/></div></>);
 const note = screen.container.querySelector('[data-outcome=background-lost]');
 expect(note?.textContent).toBe('This task may not have ended. Its reply will show here.');
 expect(note?.querySelector('button')).toBeNull();
});

// #1468 (A10): Up in the empty box of a Conversation brings back what the person sent in it, the newest first; the
// Agent's replies are not among them.
test('Up in an empty box walks back through the messages the person sent in this Conversation, not the Agent\'s', async () => {
 const reply = { id: 2, author: 'agent' as const, author_name: 'Mona', body: 'Here is the plan', created_at: at };
 const later = { id: 3, author: 'person' as const, author_name: 'Omar', body: 'Shorter, please', created_at: at };
 const screen = await render(<div className="gw">{view(talk([sent, reply, later]))}</div>);
 await expect.element(screen.getByText('Here is the plan')).toBeVisible();
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.click();
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('Shorter, please');
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('Draft the long launch plan');
 await userEvent.keyboard('{ArrowUp}'); await expect.element(field).toHaveValue('Draft the long launch plan');
 await userEvent.keyboard('{ArrowDown}{ArrowDown}'); await expect.element(field).toHaveValue('');
});

// #1918, CodeRabbit on #1915: a command picked from "/" or from the quick help asks for what can follow it, as typing
// its space does, instead of writing the command and waiting for the person to type the space themselves.
test('a command picked from "/" or the quick help asks for what can follow it', async () => {
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const asked = String(url);
  if (asked.startsWith('/api/conversation-commands')) {
   if (init?.method === 'POST') return Response.json({ items: [{ text: 'search', description: 'Search the work folder' }, { text: 'browse', description: '' }], from: 8 });
   return Response.json({ commands: [{ name: '/skills', description: 'Skills of this Agent' }, { name: '/help', description: 'What you can run' }], skills: [], plugins: [] });
  }
  return asked.includes('&intent=read') ? found([sent]) : asked.includes('&intent=usage') ? Response.json({}) : never();
 });
 const screen = await render(<div className="gw">{view(talk([sent]))}</div>);
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('/');
 const skills = screen.getByRole('listbox', { name: 'Commands and Skills' }).getByRole('option', { name: /\/skills$/ });
 await expect.element(skills).toBeVisible();
 await skills.click();
 await expect.element(field).toHaveValue('/skills ');
 await expect.element(screen.getByRole('listbox', { name: 'After /skills' })).toBeVisible();
 // The quick help's own press does the same, a Skill's chip aside.
 await field.fill('?');
 await expect.element(screen.getByRole('dialog', { name: 'Quick help' })).toBeVisible();
 screen.container.querySelector<HTMLButtonElement>('[data-command="/skills"]')?.click();
 await expect.element(field).toHaveValue('/skills ');
 await expect.element(screen.getByRole('listbox', { name: 'After /skills' })).toBeVisible();
});

// #1918, CodeRabbit on #1915: a read of arguments still on its way when "+" opens is dropped, never drawn over the menu.
test('opening "+" while arguments are still being read keeps its menu', async () => {
 let release: (response: Response) => void = () => {};
 const completed = new Promise<Response>(resolve => { release = resolve; });
 let asked = () => {};
 const asking = new Promise<void>(resolve => { asked = resolve; });
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const askedUrl = String(url);
  if (askedUrl.startsWith('/api/conversation-commands')) {
   if (init?.method === 'POST') { asked(); return completed; }
   return Response.json({ commands: [{ name: '/skills', description: 'Skills of this Agent' }], skills: [], plugins: [] });
  }
  return askedUrl.includes('&intent=read') ? found([sent]) : askedUrl.includes('&intent=usage') ? Response.json({}) : never();
 });
 const screen = await render(<div className="gw">{view(talk([sent]))}</div>);
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('/skills ');
 await asking;
 screen.container.querySelector<HTMLButtonElement>('.composer__btn[aria-haspopup="menu"]')!.click();
 const menu = screen.getByRole('menu', { name: 'More' });
 await expect.element(menu).toBeVisible();
 release(Response.json({ items: [{ text: 'search', description: 'Search the work folder' }], from: 8 }));
 await new Promise(resolve => setTimeout(resolve, 50));
 await expect.element(menu).toBeVisible();
 expect(screen.container.querySelector('[data-arguments]')).toBeNull();
});

// #1918, CodeRabbit on #1915: a typed /retry while a Turn works but its live stream is not followed yet says it waits,
// rather than running Regenerate, which stops the working Turn.
test('a typed /retry waits while the Turn runs, even before its live stream is followed', async () => {
 const stored = { ...sent, row: 4 };
 const screen = await render(<div className="gw">{view(talk([stored]), { open: true, person: '20000000-0000-0000-0000-000000000001' })}</div>);
 const field = screen.getByRole('textbox', { name: 'Message' });
 await field.fill('/retry');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => screen.container.querySelector('li.turn--note[data-command="/retry"]')?.textContent).toContain('Stop the reply first');
});

// #2215: the transcript feeds the frame's live store in a layout effect. A function rebuilt each render made the value
// new each render, so a store update could draw the page and set it again until React's update limit replaced the page
// with "Could not load this page". The actions keep their identity while the page draws again.
test('the rerun actions keep their identity when the page draws again', async () => {
 const seen: { retry: unknown, rerun: unknown }[] = [];
 function Probe({ draw }: { draw: number }) {
  const rerun = useRerun({ company: 'co-1', conversation: 'cv-2', messages: [], follow: () => {}, refresh: () => {}, failed: () => {}, cut: () => {} });
  seen.push({ retry: rerun.retry, rerun: rerun.rerun });
  return <span>{draw}</span>;
 }
 const screen = await render(<Probe draw={0}/>);
 const first = seen.at(-1)!;
 await screen.rerender(<Probe draw={1}/>);
 const second = seen.at(-1)!;
 expect(second.retry).toBe(first.retry);
 expect(second.rerun).toBe(first.rerun);
});

// #2142: the Engine's compaction summary is written for the model, not for a person, so the thread draws one folded line
// for it — the words it kept, and the time — and its text shows only once that line is opened, then closes again.
test('the Engine\'s compaction summary is one folded line that opens to its text and closes again', async () => {
 const summary = { id: 9, author: 'engine' as const, author_name: '', created_at: at, kind: 'summary' as const,
  body: '## Pruned Skills\n- writing-hooks\n[STILL IN PROGRESS — this is the active request]' };
 const screen = await render(inShell(talk([sent, summary])));
 const line = screen.container.querySelector('[data-kind=summary]')!;
 const fold = line.querySelector('button')!;
 expect(fold.getAttribute('aria-expanded')).toBe('false');
 expect(fold.textContent).toContain('The Engine’s summary of earlier messages');
 expect(fold.querySelector('time')?.getAttribute('dateTime')).toBe(at);
 await expect.element(screen.getByText(/STILL IN PROGRESS/)).not.toBeInTheDocument();
 await userEvent.click(fold);
 expect(fold.getAttribute('aria-expanded')).toBe('true');
 await expect.element(screen.getByText(/STILL IN PROGRESS/)).toBeVisible();
 await userEvent.click(fold);
 expect(fold.getAttribute('aria-expanded')).toBe('false');
 await expect.element(screen.getByText(/STILL IN PROGRESS/)).not.toBeInTheDocument();
});

// #4165: a name saved in this tab reaches a Conversation already open here without a full reload: its head, its sender
// line and its message box all name the Agent as the sidebar does.
test('a name saved in this tab reaches an open Conversation, its sender line and its message box at once', async () => {
 const reply = { id: 2, author: 'agent' as const, author_name: 'Lead', body: 'Here is the plan.', created_at: at };
 const record = talk([sent, reply], { conversation: { id: 'cv-rename', agent_id: 'ag-rename', agent_name: 'Lead', face: 'ag-rename' } });
 const screen = await render(<div className="gw">{view(record)}</div>);
 await expect.element(screen.getByText('Here is the plan.')).toBeVisible();
 expect(screen.container.querySelector('.turn--agent .sender bdi')?.textContent).toBe('Lead');
 expect(screen.container.querySelector('.composer__input')?.getAttribute('placeholder')).toBe('Write to Lead…');
 agentRenamed('ag-rename', 'Docs Desk');
 await expect.poll(() => screen.container.querySelector('.turn--agent .sender bdi')?.textContent).toBe('Docs Desk');
 await expect.poll(() => screen.container.querySelector('.composer__input')?.getAttribute('placeholder')).toBe('Write to Docs Desk…');
 await expect.poll(() => screen.container.querySelector('.chat__sub')?.textContent).toBe('Private');
 await screen.unmount();
});
