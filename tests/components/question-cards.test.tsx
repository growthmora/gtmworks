import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import Waiting from '@/app/c/[slug]/[[...section]]/waiting';
import { QuestionsLeft } from '@/app/conversation/question-left';
import { InboxDone } from '@/app/inbox-page';
import { ToastHost } from '@/app/toast';
import type { Question } from '@/lib/agent-questions/words.mjs';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { DoneItem } from '@/lib/approval-queue';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/approvals', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// #5559: the questions Agents left, in the Inbox and at the end of the reply that left each. The routes are stood in for here; the
// whole way, from the Agent's tool to the Turn the answer starts, is tests/agent-questions.spec.ts's.
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
const company = '10000000-0000-0000-0000-000000000001'; const chat = '70000000-0000-4000-8000-000000000001'; const agent = { id: '30000000-0000-4000-8000-000000000001', name: 'Ads Analyst' };
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000 - 60_000).toISOString();
const question = (more: Partial<Question> = {}): Question => ({ id: 1, version: 1, agent, conversation: chat, question: 'Which budget split should I use for next month?', facts: ['Meta brought 60 of the last 100 leads.', 'Google leads cost a little more and answer faster.'],
 answers: ['50 / 50', '60 / 40'], pick: '60 / 40', reason: 'because Meta still brings more leads for the same money.', asked_at: daysAgo(1), state: 'open', ...more });
let waits: Question[] = []; let sent: Record<string, unknown>[] = []; let answer: (body: Record<string, unknown>) => { status?: number, body: object }; let inChat: object[] = [];
beforeEach(() => {
 waits = [question()]; sent = []; inChat = []; answer = () => { waits = []; return { body: { state: 'sent' } }; };
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (url === '/api/agent-questions') { const body = JSON.parse(String(init?.body)); sent.push(body); const said = answer(body); return Response.json(said.body, { status: said.status ?? 200 }); }
  if (url.startsWith('/api/agent-questions?')) return Response.json({ questions: url.includes('&ids=') ? inChat : waits });
  return Response.json(url.startsWith('/api/board/every') ? { cards: [], boards: [], columns: [], manual: {} } : {});
 });
});
afterEach(async () => { vi.unstubAllGlobals(); await page.viewport(1280, 800); });
const show = (more: Partial<ComponentProps<typeof Waiting>> = {}) => render(<div className="gw"><LooksProvider looks={{ agents: {}, removed: {} }}><main className="content"><Waiting company={company} slug="pq-learning" writer me="p-1" items={[]} questions={waits} people={{ slug: 'pq-learning' }} {...more}/></main></LooksProvider><ToastHost/></div>);

test('a question stands whole: who asks, since when, its facts, the pick first among the answers, and what happens without one', async () => {
 waits = [question({ closes_on: '2126-06-14', closes_at: '2126-06-14T21:00:00Z' })]; const screen = await show(); const card = screen.getByRole('article', { name: 'Ads Analyst asks: Which budget split should I use for next month?' });
 await expect.element(screen.getByText('Each one stays here until you answer it.')).toBeVisible(); await expect.element(card).toBeVisible(); const words = card.element().textContent ?? '';
 for (const said of ['Ads Analyst asks', '1 day', 'Meta brought 60 of the last 100 leads.', 'Its pick: 60 / 40, because Meta still brings more leads for the same money.', 'Without an answer: It closes on Jun 14, 2126 with nothing changed.']) expect(words).toContain(said);
 expect([...card.element().querySelectorAll('.qcard__acts > *')].map(node => node.textContent)).toEqual(['60 / 40', '50 / 50', 'Answer in words', 'Tomorrow', 'Open the chat']);
 expect(card.getByRole('button', { name: '60 / 40' }).element().className).toContain('btn--primary'); await expect.element(card.getByRole('link', { name: 'Open the chat' })).toHaveAttribute('href', `/c/pq-learning/conversations/${chat}`);
});

test('a press sends the answer once, for the words the card showed, and the card leaves', async () => {
 let let_go = () => {}; const held = new Promise<void>(done => { let_go = done; }); const rest = globalThis.fetch;
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { const said = await rest(url, init); if (init?.method === 'POST') await held; return said; });
 const screen = await show(); const press = screen.getByRole('button', { name: '60 / 40' }); await press.click(); (press.element() as HTMLButtonElement).click();
 await expect.element(press).toBeDisabled(); let_go(); await expect.element(screen.getByText('Your answer is in the chat.')).toBeVisible(); await expect.element(screen.getByText('Nothing waiting on you')).toBeVisible();
 expect(sent).toEqual([{ company, person: 'p-1', id: 1, version: 1, answer: '60 / 40', key: expect.stringMatching(/^[0-9a-f-]{36}$/) }]);
});

test('words the person writes are an answer too, and one that was not sent goes again under the same key', async () => {
 answer = () => sent.length === 1 ? { status: 502, body: { error: 'questionNotSent' } } : { body: { state: 'sent' } };
 const screen = await show(); await screen.getByRole('button', { name: 'Answer in words' }).click(); await expect.element(screen.getByRole('textbox', { name: 'Your answer' })).toHaveFocus();
 await userEvent.keyboard('خليها 70 / 30'); await screen.getByRole('button', { name: 'Send', exact: true }).click(); await expect.element(screen.getByRole('alert')).toHaveTextContent('Your answer wasn’t sent. Try again.');
 await screen.getByRole('button', { name: 'Send', exact: true }).click(); await expect.element(screen.getByText('Your answer is in the chat.')).toBeVisible();
 expect(sent.map(one => one.answer)).toEqual(['خليها 70 / 30', 'خليها 70 / 30']); expect(sent[0].key).toBe(sent[1].key);
});

test('an answer to words that have changed is not sent: the card says so over the new ones', async () => {
 const now = question({ version: 2, question: 'Which split should I use for the next two weeks?', changed: 'It now asks about two weeks, not a month.' }); const screen = await show();
 answer = ({ version }) => { if (version === 1) { waits = [now]; return { body: { state: 'changed', question: now } }; } waits = []; return { body: { state: 'sent' } }; };
 await screen.getByRole('button', { name: '50 / 50' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('The question changed after you read it, so your answer was not sent. It now asks about two weeks, not a month.');
 await expect.element(screen.getByText('Not sent: the question changed. Read it as it is now.')).toBeVisible(); await expect.element(screen.getByRole('heading', { name: now.question })).toBeVisible();
 // A second press on the way answers nothing: the new words were not read yet.
 (screen.getByRole('button', { name: '50 / 50' }).element() as HTMLButtonElement).click(); expect(sent).toHaveLength(1);
 const read = Date.now() + 2000; vi.spyOn(Date, 'now').mockImplementation(() => read); await screen.getByRole('button', { name: '50 / 50' }).click(); await expect.poll(() => sent.length).toBe(2); vi.restoreAllMocks(); expect(sent[1].version).toBe(2);
});

test('while nobody can tell whether an answer went, the card names it and offers that one again alone', async () => {
 const held = question({ held: '50 / 50' }); answer = () => sent.length === 1 ? { body: { state: 'held', question: held } } : { body: { state: 'sent' } }; const screen = await show(); await screen.getByRole('button', { name: '60 / 40' }).click();
 await expect.element(screen.getByText(/Your answer .50 \/ 50. may already be in the chat/)).toBeVisible(); expect([...document.querySelectorAll('.qcard__acts > *')].map(node => node.textContent)).toEqual(['Send it again', 'Tomorrow', 'Open the chat']);
 waits = [held]; await screen.getByRole('button', { name: 'Send it again' }).click(); await expect.poll(() => sent.at(-1)?.answer).toBe('50 / 50');
});

test('put off, it leaves until nine tomorrow; one that closes before then cannot be', async () => {
 answer = () => { waits = []; return { body: { state: 'later' } }; }; const screen = await show(); await screen.getByRole('button', { name: 'Tomorrow' }).click();
 await expect.element(screen.getByText(/^It comes back tomorrow at 9:00/)).toBeVisible(); await expect.element(screen.getByText('Nothing waiting on you')).toBeVisible(); const until = new Date(String(sent[0].until)); const day = new Date(); day.setDate(day.getDate() + 1);
 expect([until.getDate(), until.getHours()]).toEqual([day.getDate(), 9]); await screen.unmount();
 waits = [question({ closes_on: '2126-06-14', closes_at: new Date(Date.now() + 60_000).toISOString() })]; const soon = await show(); await expect.element(soon.getByRole('article')).toBeVisible(); expect(soon.getByRole('button', { name: 'Tomorrow' }).query()).toBeNull();
});

test('a Viewer reads the whole of it, may put it off, and is offered no answer', async () => {
 const screen = await show({ writer: false }); await expect.element(screen.getByText(/^Your Role reads here and sends nothing/)).toBeVisible();
 expect([...document.querySelectorAll('.qcard__acts > *')].map(node => node.textContent)).toEqual(['Tomorrow', 'Open the chat']);
});

test('an Outside assistant\'s stands with its name and no chat, a Viewer answers it too, and the page says the answer is kept (#5561)', async () => {
 waits = [question({ agent: undefined, conversation: undefined, assistant: 'Claude' })]; answer = () => { waits = []; return { body: { state: 'kept' } }; }; const screen = await show({ writer: false });
 const card = screen.getByRole('article', { name: 'Claude asks: Which budget split should I use for next month?' }); await expect.element(card).toBeVisible(); expect(card.element().textContent).toContain('Claude (your outside assistant) asks');
 expect([...card.element().querySelectorAll('.qcard__acts > *')].map(node => node.textContent)).toEqual(['60 / 40', '50 / 50', 'Answer in words', 'Tomorrow']); expect(card.element().querySelector('a')).toBeNull();
 await card.getByRole('button', { name: '50 / 50' }).click(); await expect.element(screen.getByText(/^Your answer is kept\. .?Claude.? reads it when it next asks\.$/)).toBeVisible(); await expect.element(screen.getByText('Nothing waiting on you')).toBeVisible(); expect(sent.map(one => one.answer)).toEqual(['50 / 50']);
});

test('once one is answered the keyboard stands on the next card with no chat to open, never on an answer of it (#5561)', async () => {
 const next = question({ id: 2, agent: undefined, conversation: undefined, assistant: 'Claude', question: 'Send it now?' }); waits = [question(), next]; answer = () => { waits = [next]; return { body: { state: 'sent' } }; };
 const screen = await show(); const press = screen.getByRole('article', { name: /Which budget/ }).getByRole('button', { name: '60 / 40' }); await expect.element(press).toBeVisible(); press.element().focus(); await userEvent.keyboard('{Enter}');
 await expect.element(screen.getByRole('article', { name: /Send it now/ })).toHaveFocus(); await userEvent.keyboard('{Enter}'); expect(sent).toHaveLength(1);
});

test('answered elsewhere it leaves by itself, and with none waiting the Inbox says so', async () => {
 const screen = await show(); await expect.element(screen.getByRole('article')).toBeVisible(); waits = []; document.dispatchEvent(new Event('visibilitychange'));
 await expect.element(screen.getByText('Nothing waiting on you')).toBeVisible(); expect(document.querySelector('.qcard')).toBeNull(); await expect.element(screen.getByText('Each one stays here until you answer it.')).not.toBeInTheDocument();
});

test('fifty of them, long ones in Arabic and in English, stay inside a phone 390 px wide with every button 44 px high', async () => {
 await page.viewport(390, 844); const arabic = 'إزاي تحب نقسم ميزانية الإعلانات بين ميتا وجوجل الشهر الجاي بعد ما تكلفة العميل زادت في آخر أسبوعين؟ '.repeat(3).trim(); const english = 'Which of the four landing pages should every one of the July campaigns lead to while the new one is still being written? '.repeat(2).trim();
 const long = 'A long answer of eighty characters that names what is done and by whom, in full.';
 waits = Array.from({ length: 50 }, (_, at) => question({ id: at + 1, asked_at: daysAgo(at), ...(at % 2 ? { question: arabic, facts: [arabic.slice(0, 200), 'https://example.com/a-very-long-address-with-no-break-in-it-anywhere-at-all/that-goes-on-and-on'], answers: ['ميتا', 'جوجل'], pick: 'ميتا', reason: 'عشان لسه بتجيب عملاء أكتر.' } : { question: english, facts: ['x'.repeat(200)], answers: [long, 'No'], pick: long }) }));
 const screen = await show(); await expect.poll(() => document.querySelectorAll('.qcard').length).toBe(50); expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
 for (const card of document.querySelectorAll('.qcard')) { const box = card.getBoundingClientRect(); expect(box.left).toBeGreaterThanOrEqual(0); expect(box.right).toBeLessThanOrEqual(390); expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth); }
 for (const act of document.querySelectorAll('.qcard__acts > *')) { const box = act.getBoundingClientRect(); expect(box.height).toBeGreaterThanOrEqual(44); expect(box.right).toBeLessThanOrEqual(390); expect(act.scrollWidth).toBeLessThanOrEqual(act.clientWidth + 1); }
 const heading = document.querySelectorAll<HTMLElement>('.qcard')[1]; expect(getComputedStyle(heading.querySelector('.qcard__words')!).direction).toBe('rtl'); expect(getComputedStyle(heading.querySelector('.qcard__acts')!).direction).toBe('ltr'); await screen.unmount();
});

test('Done says how each ended', async () => {
 const done = (id: number, more: Partial<Question>): DoneItem => { const ended = question({ id, ...more, ended_at: '2026-06-12T10:00:00Z' }); return { kind: 'agent_question', id, title: ended.question, body: '', asked_by: agent.name, card_id: null, conversation_id: chat, created_at: ended.asked_at, resolved_at: ended.ended_at!, question: ended }; };
 const screen = await render(<InboxDone items={[done(1, { state: 'answered', answered_in: 'inbox', answer: '60 / 40' }), done(2, { state: 'answered', answered_in: 'chat', answer: 'Go with 50 / 50' }), done(3, { state: 'withdrawn', why: 'The budget was cut.' }), done(4, { state: 'closed', closes_on: '2126-06-14' }), done(5, { agent: undefined, assistant: 'Claude', state: 'closed', revoked: true })]}/>);
 for (const said of ['You answered in your Inbox: 60 / 40', 'Answered in the chat: Go with 50 / 50', 'Ads Analyst withdrew it: The budget was cut.', 'It closed on Jun 14, 2126 without an answer. Nothing was changed.', 'It closed when the access of Claude was revoked, so nobody reads an answer. Nothing was changed.']) await expect.element(screen.getByText(said)).toBeVisible();
});

test('the reply that left it says whom it waits on, once however often the turn wrote it, and then how it ended', async () => {
 inChat = [{ ...question(), mine: true, person: 'Omar' }, { ...question({ id: 2, question: 'Pause the ads?' }), mine: false, person: 'Mona' }, { ...question({ id: 3, question: 'Print the menus?', state: 'answered', answered_in: 'inbox', answer: 'Yes' }), mine: false, person: 'Mona' }];
 const screen = await render(<div className="gw"><QuestionsLeft steps={[{ question: 1 }, {}, { question: 1 }, { question: 2 }, { question: 3 }, { question: 4 }]} company={company} slug="pq-learning"/></div>);
 const mine = screen.getByRole('region', { name: 'Which budget split should I use for next month?' }); await expect.element(mine.getByText('Waiting on you · also in your Inbox')).toBeVisible(); await expect.element(mine.getByRole('link', { name: 'also in your Inbox' })).toHaveAttribute('href', '/c/pq-learning/approvals');
 expect([...document.querySelectorAll('.qleft')].map(node => node.textContent?.replace(/[⁨⁩]/g, ''))).toEqual(['Waiting on you · also in your InboxWhich budget split should I use for next month?', 'Waiting on MonaPause the ads?', 'Mona answered: YesPrint the menus?']);
 inChat = [{ ...question({ state: 'answered', answered_in: 'chat', answer: '60 / 40' }), mine: true, person: 'Omar' }, { ...question({ id: 2, question: 'Pause the ads?', state: 'answered', answered_in: 'chat' }), mine: false, person: 'Mona' }]; document.dispatchEvent(new Event('visibilitychange')); await expect.element(mine.getByText('Answered in the chat: 60 / 40')).toBeVisible();
 // What she said in a chat of her own is hers.
 const hers = screen.getByRole('region', { name: 'Pause the ads?' }); await expect.element(hers.getByText(/^.Mona. answered it$/)).toBeVisible();
});
