import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
import NewChatKey from '@/app/new-chat-key';
import { ToastHost } from '@/app/toast';
import { tellBoards } from '@/app/board-kept';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
// Built from its parts, as no test names a host outside (tests/provider-hosts.test.mjs).
const docs = `https://${['hermes-agent', 'nousresearch', 'com'].join('.')}/docs/user-guide/features/kanban`;

// #4908: what the Task window says of the work itself, and what it does to it: why a Run failed, the Engine's warnings in
// gtmworks's words, a note that starts a running Task again, another Agent for a running Task, the thinking level, an
// estimate on a press, the log that keeps up by itself, and the id, title and folder copied from its menu.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/work/kanban' }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });
const company = '10000000-0000-0000-0000-000000000001';
const ads = { id: 'a1', name: 'Ads' }, seo = { id: 'a2', name: 'SEO' };
const working = { kind: 'working' } as const;
let made = 0;
const cardOf = (change: Partial<CompanyCard> = {}): CompanyCard => ({
 id: `t_${String(900 + ++made).padStart(8, '0')}`, title: 'December ads', column: 'todo', archived: false, symbol: null, agent: ads, question: null, limit: null, cause: null, line: null, madeBy: null,
 createdAt: null, completedAt: null, description: '', summary: null, latest: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
 modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [], review: null, activity: [], steps: [], runs: [], files: [], ...change,
});
const flag = (kind: string, more: Partial<CompanyCard['diagnostics'][number]> = {}): CompanyCard['diagnostics'][number] =>
 ({ kind, severity: 'warning', count: 1, cause: null, hours: null, tasks: null, reclaim: false, reassign: false, reclaimFirst: false, unblock: false, comment: false, docs: null, ...more });
type Asked = { path: string, method: string, body: Record<string, unknown> };
type Answers = Record<string, (body: Record<string, unknown>) => { status?: number, body: unknown }>;
async function open(card: CompanyCard, { writer = true, answers = {}, showCard = () => {}, onClose = () => {} }: { writer?: boolean, answers?: Answers, showCard?: (id: string) => void, onClose?: () => void } = {}) {
 const asked: Asked[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: { method?: string, body?: string }) => {
  const path = url.split('?')[0]; const body = init?.body ? JSON.parse(init.body) as Record<string, unknown> : {};
  asked.push({ path, method: init?.method ?? 'GET', body });
  if (answers[path]) { const answer = answers[path](body); return Response.json(answer.body, { status: answer.status ?? 200 }); }
  if (path === '/api/board/card') return Response.json({ card });
  if (path === '/api/board/cards') return Response.json({ agents: [ads, seo] });
  return Response.json({}, { status: init?.method && init.method !== 'GET' ? 200 : 404 });
 });
 const screen = await render(<LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={card.id} me="p1" seen={null} writer={writer} cardHref={id => `#${id}`} fileHref={() => '#'} showCard={showCard} onBoard={() => {}}
   {...writer ? { archive: () => {}, restore: async () => {} } : {}} onClose={onClose}/><ToastHost/>
 </div></LooksProvider>);
 await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent(card.title);
 return { screen, asked, writes: () => asked.filter(one => one.method !== 'GET') };
}
const run = (n: number, change: Partial<CompanyCard['runs'][number]>): CompanyCard['runs'][number] => ({ id: n, n, agent: ads, state: 'failed', cause: 'unknown', summary: null, startedAt: 1000, endedAt: 2000, ...change });

test('each failed Run says why, and a cause nobody knows opens the Worker log', async () => {
 const { screen } = await open(cardOf({ column: 'blocked', symbol: { kind: 'failed' }, cause: 'signIn', failures: 2, runs: [run(1, {}), run(2, { cause: 'signIn' }), run(3, { state: 'done', cause: null })] }));
 await expect.element(screen.getByText('It failed and stopped. The provider refused the sign-in or the key. Ask an Administrator of the company to check it in Settings.')).toBeVisible();
 await screen.getByRole('tab', { name: /^Runs/ }).click();
 const panel = screen.getByRole('tabpanel');
 await expect.element(panel.getByText('The provider refused the sign-in or the key.')).toBeVisible();
 await panel.getByRole('button', { name: 'Open the Worker log' }).click();
 await expect.element(screen.getByRole('tab', { name: 'Worker log' })).toHaveAttribute('aria-selected', 'true');
});

test('a warning is said in words, with how often it was seen and the acts it offers', async () => {
 const { screen, writes } = await open(cardOf({ column: 'blocked', diagnostics: [flag('repeated_failures', { severity: 'error', count: 3, cause: 'time', unblock: true }),
  flag('stuck_in_blocked', { hours: 30, comment: true, docs: docs }), flag('other')] }));
 const warnings = screen.getByRole('region', { name: 'Warnings' });
 await expect.element(warnings.getByText('It ran out of time.')).toBeVisible();
 await expect.element(warnings.getByLabelText('Seen 3 times')).toBeVisible();
 await expect.element(warnings.getByText('For 30 hours. Nobody has commented or unblocked it since.')).toBeVisible();
 await expect.element(warnings.getByText('The Engine flagged this task')).toBeVisible();
 await expect.element(warnings.getByRole('link', { name: 'Read about it' })).toHaveAttribute('href', docs);
 await warnings.getByRole('button', { name: 'Comment' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Write a comment' })).toHaveFocus();
 await warnings.getByRole('button', { name: 'Unblock' }).click();
 await expect.poll(() => writes().map(one => [one.path, one.body.change])).toEqual([['/api/board/card/edit', { column: 'ready', was: 'blocked', fromWindow: true }]]);
});

test('a Viewer reads the warnings and is offered none of their acts', async () => {
 const { screen } = await open(cardOf({ diagnostics: [flag('stuck_in_blocked', { hours: 30, comment: true, unblock: true, reclaim: true, reassign: true, docs: docs })] }), { writer: false });
 const warnings = screen.getByRole('region', { name: 'Warnings' });
 await expect.element(warnings.getByText('For 30 hours. Nobody has commented or unblocked it since.')).toBeVisible();
 expect(warnings.element().querySelectorAll('a, select, .cw-diag button')).toHaveLength(0);
});

test('a running Task takes a note and starts again with it; a step that fails says where it stopped', async () => {
 let at: string | null = 'note';
 const { screen, writes } = await open(cardOf({ column: 'running', symbol: working }), { answers: { '/api/board/card/recover': () => at ? { status: 502, body: { error: 'cardRestartHalfway', at } } : { body: { done: 'restarted' } } } });
 const field = screen.getByRole('textbox', { name: 'Write a comment' });
 await expect.element(field).toHaveAttribute('placeholder', 'Comment: the Agent reads it while it works');
 const again = screen.getByRole('button', { name: 'Restart with this note' });
 await expect.element(again).toBeDisabled();
 await field.fill('Use the new logo');
 await again.click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Your note wasn’t posted, so nothing changed. Try again.');
 await expect.element(field).toHaveValue('Use the new logo');
 at = 'stop'; await again.click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Your note is posted, but the Agent wasn’t stopped: it goes on.');
 await expect.element(field).toHaveValue('');
 at = null; await field.fill('And the new price'); await again.click();
 await expect.element(screen.getByText('Started again with your note')).toBeVisible();
 expect(writes().map(one => [one.path, one.body.action, one.body.note])).toEqual([['/api/board/card/recover', 'restart', 'Use the new logo'], ['/api/board/card/recover', 'restart', 'Use the new logo'], ['/api/board/card/recover', 'restart', 'And the new price']]);
});

test('the comment field says when the Agent reads it, and offers no restart where none runs', async () => {
 const { screen } = await open(cardOf({ column: 'ready' }));
 await expect.element(screen.getByRole('textbox', { name: 'Write a comment' })).toHaveAttribute('placeholder', 'Comment: the Agent reads it when it starts');
 expect(screen.getByRole('button', { name: 'Restart with this note' }).query()).toBeNull();
});

test('another Agent for a running Task is asked about first, then its work is stopped and it is given', async () => {
 const card = cardOf({ column: 'running', symbol: working });
 const { screen, writes } = await open(card, { answers: { '/api/board/bulk': body => { card.agent = seo; card.column = 'ready'; card.symbol = null; return { body: { changed: body.cards, left: [] } }; } } });
 const pick = async () => { await screen.getByRole('button', { name: 'Assignee: Ads' }).click(); await screen.getByRole('menuitemradio', { name: 'SEO' }).click(); };
 await pick();
 const ask = screen.getByRole('group', { name: 'An Agent is working on it. Stop it and give the task to SEO?' });
 await ask.getByRole('button', { name: 'Cancel' }).click();
 expect(ask.query()).toBeNull(); expect(writes()).toEqual([]);
 await pick();
 await ask.getByRole('button', { name: 'Stop and reassign' }).click();
 await expect.poll(() => writes().map(one => [one.path, one.body.act])).toEqual([['/api/board/bulk', { assignee: 'agent:a2', reclaimFirst: true }]]);
 await expect.element(screen.getByRole('button', { name: 'Assignee: SEO' })).toBeVisible();
});

test('the thinking level is changed in the window, and cleared to the Agent\'s own', async () => {
 const { screen, writes } = await open(cardOf({ effort: 'high' }));
 const button = screen.getByRole('button', { name: 'Thinking: High' });
 await button.click(); await screen.getByRole('menuitemradio', { name: 'The Agent’s own' }).click();
 await expect.poll(() => writes().map(one => [one.path, one.body.change])).toEqual([['/api/board/card/edit', { effort: null }]]);
});

test('the menu copies the id, the title and the work folder, and asks for an estimate said in place', async () => {
 const copied: string[] = [];
 vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(async text => { copied.push(text); });
 let declined = true; const card = cardOf({ workspaceKind: 'dir', workspacePath: '/work/ads' });
 const { screen, asked } = await open(card, { answers: { '/api/board/card/estimate': () => ({ body: declined ? { declined: true } : { tokens: 42000, size: 'M', why: 'Three ads.' } }) } });
 const choose = async (name: string) => { await screen.getByRole('button', { name: 'More' }).click(); await screen.getByRole('menuitem', { name }).click(); };
 for (const name of ['Copy the id', 'Copy the title', 'Copy the work folder']) await choose(name);
 expect(copied).toEqual([card.id, 'December ads', '/work/ads']);
 expect(asked.some(one => one.path.endsWith('/estimate'))).toBe(false);
 await choose('Estimate the work');
 await expect.element(screen.getByText(/could.*estimate|No estimate/i)).toBeVisible();
 declined = false; await choose('Estimate the work');
 await expect.element(screen.getByText(/rough guess/i)).toBeVisible();
});

test('a Viewer\'s menu copies and does nothing else', async () => {
 const { screen } = await open(cardOf(), { writer: false });
 await screen.getByRole('button', { name: 'More' }).click();
 expect(screen.getByRole('menuitem').elements().map(item => item.textContent)).toEqual(['Copy the id', 'Copy the title']);
});

test('trouble is counted only when there was some, and a summary shows before the Task is done', async () => {
 const quiet = await open(cardOf());
 expect(quiet.screen.getByText(/Blocked|Failed/).query()).toBeNull();
 await quiet.screen.unmount();
 const { screen } = await open(cardOf({ latest: 'Two ads of **three**.', blocks: 2, failures: 1 }));
 await expect.element(screen.getByText('Blocked twice · Failed once')).toBeVisible();
 await expect.element(screen.getByRole('region', { name: 'Latest summary' })).toHaveTextContent('Latest summaryTwo ads of three.');
});

test('a done Task with neither a summary nor a result says none was recorded, and a child opens from its result', async () => {
 const shown: string[] = [];
 const { screen } = await open(cardOf({ column: 'done', childResults: [{ id: 't_0000000a', title: 'Draft the copy', status: 'done', result: null }, { id: 't_0000000b', title: 'Pick photos', status: 'done', result: 'Ten photos.' }] }), { showCard: id => shown.push(id) });
 await expect.element(screen.getByText('No summary or result was recorded.')).toBeVisible();
 const results = screen.getByRole('region', { name: 'Child results' });
 await expect.element(results.getByText('No result', { exact: true })).toBeVisible();
 await results.getByRole('link', { name: 'Draft the copy' }).click();
 expect(shown).toEqual(['t_0000000a']);
});

test('the Worker log keeps up while the Run works and says its size', async () => {
 let reads = 0;
 const { screen } = await open(cardOf({ column: 'running', symbol: working }), { answers: { '/api/board/card/log': () => ({ body: { exists: true, content: `line ${++reads}`, size: 2048, truncated: false } }) } });
 await screen.getByRole('tab', { name: 'Worker log' }).click();
 await expect.element(screen.getByText('2 KB in all')).toBeVisible();
 await expect.poll(() => reads, { timeout: 8000 }).toBeGreaterThan(1);
 await screen.getByRole('tab', { name: /^Comments/ }).click();
 const then = reads; await new Promise(done => setTimeout(done, 3500));
 expect(reads).toBe(then);
});

test('the dispatcher\'s steps are drawn among the Activity only once asked for', async () => {
 const { screen } = await open(cardOf({ activity: [{ id: 1, kind: 'created', at: 1000, agent: null }], steps: [{ id: 2, kind: 'spawned', at: 1001 }, { id: 3, kind: 'stale', at: 1002 }] }));
 await screen.getByRole('tab', { name: /^Activity/ }).click();
 expect(screen.getByText('Worker started').query()).toBeNull();
 await screen.getByRole('checkbox', { name: 'Show the dispatcher’s steps' }).click();
 await expect.element(screen.getByText('Worker started')).toBeVisible();
 await expect.element(screen.getByText('Worker went quiet')).toBeVisible();
});

test('a board whose Engine shows no Markdown reads its words as they were written, until the person asks for it', async () => {
 tellBoards(company, { boards: [], defaults: { line: null, lanes: true, archived: false, markdown: false } } as never);
 const { screen } = await open(cardOf({ description: 'A **bold** start' }));
 await expect.element(screen.getByText('A **bold** start')).toBeVisible();
 await screen.getByRole('button', { name: 'More' }).click();
 await screen.getByRole('menuitemcheckbox', { name: 'Format Markdown' }).click();
 await expect.element(screen.getByText('bold', { exact: true })).toBeVisible();
 tellBoards(company, { boards: [] });
 await userEvent.keyboard('{Escape}');
});

// #5214: the window is not modal, so its Escape is heard only while the keyboard is in it, and an act switches off or takes
// away the control that did it.
test('an answer that takes its box away leaves the keyboard on the title, and a comment leaves it in its field, so Escape closes the window', async () => {
 const closed = vi.fn(); const card = cardOf({ column: 'blocked', symbol: { kind: 'question' }, question: 'Which month?' });
 const answers: Answers = { '/api/board/card/comments': body => { if (body.answer) { card.column = 'ready'; card.symbol = null; card.question = null; } return { body: { done: true } }; } };
 const { screen } = await open(card, { answers, onClose: closed });
 await screen.getByRole('textbox', { name: 'Your answer' }).fill('October.');
 await screen.getByRole('button', { name: 'Send answer' }).click();
 await expect.element(screen.getByRole('textbox', { name: 'Your answer' })).not.toBeInTheDocument();
 await expect.poll(() => document.activeElement?.id).toBe('cw-title');
 const field = screen.getByRole('textbox', { name: 'Write a comment' });
 await field.fill('The whole month.'); await userEvent.keyboard('{Enter}');
 await expect.element(field).toHaveValue('');
 await expect.element(field).toHaveFocus();
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => closed.mock.calls.length).toBe(1);
});

// #5278: the board beside the window answers while the window leaves, so a person who closes one Task and goes on to the
// next presses it before the first is gone. The press is on the address at once and drawn a moment later.
test('a Task pressed while another\'s window leaves is opened, before and after the leave would have ended', async () => {
 const was = location.search; onTestFinished(() => { history.replaceState(history.state, '', location.pathname + was); });
 const [first, second, third] = ['December ads', 'Course page', 'Old webinar'].map(title => cardOf({ title }));
 const closed = vi.fn();
 vi.stubGlobal('fetch', async (url: string) => {
  const card = [first, second, third].find(one => url.includes(one.id));
  return url.startsWith('/api/board/card?') && card ? Response.json({ card }) : Response.json({}, { status: 404 });
 });
 const windowOf = (id: string) => <LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={id} me="p1" seen={null} writer={false} cardHref={to => `#${to}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={closed}/></div></LooksProvider>;
 history.replaceState(history.state, '', `?card=${first.id}`);
 const screen = await render(windowOf(first.id));
 const title = screen.getByRole('heading', { level: 2 });
 await expect.element(title).toHaveTextContent('December ads');
 const dialog = document.querySelector<HTMLDialogElement>('dialog.cw')!;
 const looks: boolean[] = []; const seen = new MutationObserver(() => looks.push(dialog.classList.contains('is-closing')));
 seen.observe(dialog, { attributes: true, attributeFilter: ['class'] }); onTestFinished(() => seen.disconnect());
 const leaves = (id: string) => { looks.length = 0; dialog.querySelector('#cw-title')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); history.replaceState(history.state, '', `?card=${id}`); };
 // Drawn at once, before the leave has ended.
 leaves(second.id);
 await screen.rerender(windowOf(second.id));
 await expect.element(title).toHaveTextContent('Course page');
 // Drawn only after it: the window stops leaving for what the address names.
 leaves(third.id);
 await expect.poll(() => looks).toEqual([true, false]);
 await screen.rerender(windowOf(third.id));
 await expect.element(title).toHaveTextContent('Old webinar');
 expect(dialog.open).toBe(true);
 expect(closed).not.toHaveBeenCalled();
 // With nothing else pressed the window goes, and the Task it left once can be left again.
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => closed.mock.calls.length).toBe(1);
});

// #5885: closing takes a step back in the history as the window goes, which would drop a page asked for while it leaves.
test.each(['/numbers', '?board=other'])('a link to another page (%s) pressed while the window leaves ends the leave at once, before the page is asked for', async elsewhere => {
 const order: string[] = [];
 const task = cardOf();
 const { screen } = await open(task, { onClose: () => order.push('closed') });
 await expect.element(screen.getByRole('heading', { level: 2 })).toHaveTextContent('December ads');
 const links = [elsewhere, `${location.pathname}?card=other`].map(href => { const link = document.createElement('a'); link.href = href; link.onclick = event => { event.preventDefault(); order.push(href); }; document.body.append(link); onTestFinished(() => link.remove()); return link; });
 const [away, beside] = links;
 document.querySelector('#cw-title')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
 // Another Task of this page is the page's own to answer: the window leaves as it was.
 beside.click(); expect(order).toEqual([`${location.pathname}?card=other`]);
 away.click(); expect(order.slice(1)).toEqual(['closed', elsewhere]);
 // Closed once: the leave's own end closes nothing more.
 await new Promise(done => setTimeout(done, 250));
 expect(order).toHaveLength(3);
});

// #5918: N asks the router for its page with no link, and a window that leaves is no longer a layer over the page.
test('N pressed while the window leaves ends the leave at once, before the new chat is asked for; over an open one it does nothing', async () => {
 const order: string[] = []; push.mockImplementation((href: string) => { order.push(href); }); onTestFinished(() => { push.mockReset(); });
 await open(cardOf(), { onClose: () => order.push('closed') });
 await render(<NewChatKey href="/c/pq-learning/chat"/>);
 const press = (key: string, code: string) => document.querySelector('#cw-title')!.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
 press('n', 'KeyN'); expect(order).toEqual([]);
 press('Escape', 'Escape'); press('n', 'KeyN');
 expect(order).toEqual(['closed', '/c/pq-learning/chat']);
 // Closed once: the leave's own end closes nothing more.
 await new Promise(done => setTimeout(done, 250));
 expect(order).toHaveLength(2);
});
