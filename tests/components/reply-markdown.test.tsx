import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ConversationTurns } from '@/app/conversation-thread';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => vi.unstubAllGlobals());

// #1474: a reply is drawn as Markdown, and a long message folds, in a private Conversation and in the Team chat: both
// draw their messages with ConversationTurns, the Team chat naming each sender (`names`).
const at = '2026-06-10T09:41:00Z';
type Messages = ConversationRecord['messages'];
const talk = (messages: Messages, more: Partial<ConversationRecord> = {}): ConversationRecord => ({
 conversation: { id: 'cv-2', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false, ...more,
});
type Live = ComponentProps<typeof ConversationTurns>['live'];
const transcript = (record: ConversationRecord, { language = 'en', team = false, live = { view: null, reply: '', working: false } }: { language?: 'en' | 'ar', team?: boolean, live?: Live } = {}): ReactNode =>
 <LanguageProvider language={language}><div className="gw" dir={language === 'ar' ? 'rtl' : 'ltr'}><div className="chat"><div className="transcript__col">
  <ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={live} names={team}/></div></div></div></LanguageProvider>;
const sent = { id: 1, author: 'person' as const, author_name: 'Omar', body: 'How did launch week go?', created_at: at };
const reply = (body: string, more: Partial<Messages[number]> = {}) => ({ id: 2, author: 'agent' as const, author_name: 'Mona', body, created_at: at, ...more });

const report = [
 '# Launch week at a glance',
 'Instagram and email **beat** the plan.',
 '## What went out',
 '- 5 Instagram posts',
 '- 4 LinkedIn posts',
 '',
 '| Channel | Reach |',
 '|---|---:|',
 '| Instagram | 52,300 |',
 '| LinkedIn | 14,900 |',
 '',
 '```',
 'utm_source=instagram',
 '```',
].join('\n');

const drawsTheReport = async (screen: Awaited<ReturnType<typeof render>>) => {
 await expect.element(screen.getByRole('heading', { name: 'Launch week at a glance' })).toBeVisible();
 await expect.element(screen.getByRole('heading', { name: 'What went out' })).toBeVisible();
 await expect.element(screen.getByText('5 Instagram posts', { exact: true })).toBeVisible();
 const list = screen.getByText('5 Instagram posts', { exact: true }).element().closest('ul')!;
 // Each item keeps its bullet, past the page's reset of lists.
 expect(getComputedStyle(list).listStyleType).toBe('disc');
 await expect.element(screen.getByRole('table')).toBeVisible();
 await expect.element(screen.getByRole('cell', { name: '52,300' })).toBeVisible();
 await expect.element(screen.getByText('utm_source=instagram')).toBeVisible();
 expect(screen.container.querySelector('strong')?.textContent).toBe('beat');
 // The Markdown is drawn, never shown as its marks.
 expect(screen.container.textContent).not.toMatch(/#|\*\*|\|---|```/);
};

test('a reply with a heading, a list, a table and a code block is drawn as each, in a Conversation and in the Team chat', async () => {
 await drawsTheReport(await render(transcript(talk([sent, reply(report)]))));
 document.body.replaceChildren();
 await drawsTheReport(await render(transcript(talk([{ ...sent, author_name: 'Salma' }, reply(report)]), { team: true })));
});

test('the reply is drawn as Markdown while it streams', async () => {
 const screen = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: report, working: true } }));
 await drawsTheReport(screen);
 // A code block still being written is drawn as one already.
 document.body.replaceChildren();
 const half = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: 'Here:\n```\nnpm run', working: true } }));
 await expect.element(half.getByText('npm run')).toBeVisible();
 expect(half.container.textContent).not.toContain('```');
});

test('Copy on a table and on a code block puts their text on the clipboard', async () => {
 const copied: string[] = [];
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
 const screen = await render(transcript(talk([sent, reply(report)])));
 await screen.getByRole('button', { name: 'Copy the table' }).click();
 expect(copied).toEqual(['Channel\tReach\nInstagram\t52,300\nLinkedIn\t14,900']);
 await expect.element(screen.getByRole('button', { name: 'Copied the table' })).toHaveTextContent('Copied');
 await screen.getByRole('button', { name: 'Copy the code' }).click();
 expect(copied.at(-1)).toBe('utm_source=instagram');
});

test('a copy the browser refuses says it was not copied', async () => {
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async () => { throw new Error('denied'); } } });
 vi.spyOn(document, 'execCommand').mockReturnValue(false);
 const screen = await render(transcript(talk([sent, reply(report)])));
 await screen.getByRole('button', { name: 'Copy the code' }).click();
 await expect.element(screen.getByRole('button', { name: 'The code could not be copied. Try again' })).toHaveTextContent('Not copied');
});

test('terminal output is drawn in the system\'s colours, with its name and Copy, in Arabic too', async () => {
 const copied: string[] = [];
 vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
 const screen = await render(transcript(talk([sent, reply('```\n\u001b[32mdone\u001b[0m \u001b[31mfailed\u001b[0m\n```')]), { language: 'ar' }));
 await expect.element(screen.getByText('done')).toHaveClass('t-ok');
 await expect.element(screen.getByText('failed')).toHaveClass('t-err');
 await expect.element(screen.getByText('تيرمينال')).toBeVisible();
 await screen.getByRole('button', { name: 'انسخ ناتج التيرمينال' }).click();
 expect(copied).toEqual(['done failed']);
});

test('a link to a file the reply handed over opens that file; any other path stays words', async () => {
 // A file with no preview of its own (#1489 previews a page, an SVG, Markdown and text in place).
 const screen = await render(transcript(talk([sent, reply('The report is in [report.pdf](report.pdf), the plan in [plan](./plan.md), and [settings](/c/rs-learning/settings).', { files: [{ id: 0, key: 'f1', name: 'report.pdf' }] })])));
 const file = screen.getByRole('link', { name: 'report.pdf' }).first();
 await expect.element(file).toHaveAttribute('href', '/c/rs-learning/files/conversation/cv-2/f1');
 await expect.element(file).toHaveClass('flink');
 expect(screen.container.querySelector('a[href*="settings"]')).toBeNull();
 expect(screen.container.querySelector('a[href*="plan"]')).toBeNull();
 await expect.element(screen.getByText(/the plan in plan, and settings\./)).toBeVisible();
});

test('a reply holding HTML, a script or an image from another site shows it as text or not at all', async () => {
 const body = '<script>window.ranByReply=1</script>\n\n<img src="https://tracker.example/p.gif" onerror="window.ranByReply=1">\n\n![chart](https://cdn.example/chart.png) and <b>bold</b>';
 const screen = await render(transcript(talk([sent, reply(body)])));
 await expect.element(screen.getByText('<script>window.ranByReply=1</script>')).toBeVisible();
 await expect.element(screen.getByText(/^chart and <b>bold<\/b>$/)).toBeVisible();
 expect(screen.container.querySelector('.turn--agent script, .turn--agent img, .turn--agent b')).toBeNull();
 expect((window as { ranByReply?: number }).ranByReply).toBeUndefined();
 // tests/components/offline-setup.ts fails this test if the browser asked tracker.example or cdn.example for anything.
});

test('a person\'s own message is shown as they wrote it', async () => {
 const own = '# not a heading\n- not a list\n**not bold**';
 const screen = await render(transcript(talk([{ ...sent, body: own }])));
 await expect.element(screen.getByText(/# not a heading/)).toBeVisible();
 expect(screen.container.querySelector('.bubble--user')?.textContent).toBe(own);
 expect(screen.container.querySelector('.turn--user :is(h2,h3,ul,strong)')).toBeNull();
});

test('a reply over the fold\'s length shows folded with Expand message, and expands; a short one does not fold', async () => {
 const long = Array.from({ length: 30 }, (_, line) => `Line ${line + 1} of the plan.`).join('\n');
 const screen = await render(transcript(talk([{ ...sent, body: long }, reply(long, { id: 3 }), reply('Short.', { id: 4 })])));
 const expand = screen.getByRole('button', { name: 'Expand message' });
 await expect.element(expand.first()).toHaveAttribute('aria-expanded', 'false');
 expect(screen.getByRole('button', { name: 'Expand message' }).all()).toHaveLength(2);
 const bubble = screen.container.querySelector<HTMLElement>('.turn--agent .bubble.is-folded')!;
 expect(bubble.clientHeight).toBeLessThan(bubble.scrollHeight);
 await screen.getByRole('button', { name: 'Expand message' }).last().click();
 const collapse = screen.getByRole('button', { name: 'Collapse message' });
 await expect.element(collapse).toHaveAttribute('aria-expanded', 'true');
 expect(bubble.classList.contains('is-folded')).toBe(false);
 expect(bubble.clientHeight).toBe(bubble.scrollHeight);
 await collapse.click();
 await expect.element(screen.getByRole('button', { name: 'Expand message' }).last()).toBeVisible();
 // The fold is in Arabic too.
 document.body.replaceChildren();
 const ar = await render(transcript(talk([sent, reply(long)]), { language: 'ar' }));
 await expect.element(ar.getByRole('button', { name: 'اعرض الرسالة كلها' })).toBeVisible();
});

// Codex on #1573: a link or Copy under the fold is reached by Tab; the folded reply opens to show it, and one in sight
// leaves it folded.
test('Tab onto a link under the fold opens the reply; a link in sight leaves it folded', async () => {
 const lines = Array.from({ length: 30 }, (_, line) => `Line ${line + 1} of the plan.`);
 const body = ['[First](https://example.com/first)', ...lines, '[Last](https://example.com/last)'].join('\n\n');
 const screen = await render(transcript(talk([sent, reply(body)])));
 await expect.element(screen.getByRole('button', { name: 'Expand message' })).toBeVisible();
 const bubble = screen.container.querySelector<HTMLElement>('.turn--agent .bubble')!;
 screen.getByRole('link', { name: 'First' }).element().focus();
 expect(bubble.classList.contains('is-folded'), 'a link in sight').toBe(true);
 await userEvent.keyboard('{Tab}');
 await expect.element(screen.getByRole('link', { name: 'Last' })).toHaveFocus();
 await expect.element(screen.getByRole('button', { name: 'Collapse message' })).toHaveAttribute('aria-expanded', 'true');
 expect(bubble.classList.contains('is-folded')).toBe(false);
});

// Codex on #1573: a long reply the person watched being written, with no tool step, stays open once it lands.
test('a long reply that streamed with no step stays open when it lands, and one read later folds', async () => {
 const long = Array.from({ length: 30 }, (_, line) => `Line ${line + 1} of the plan.`).join('\n');
 const screen = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: long, working: true } }));
 await expect.element(screen.getByText(/Line 30 of the plan\./)).toBeVisible();
 await screen.rerender(transcript(talk([sent, reply(long)])));
 await expect.element(screen.getByRole('button', { name: 'Collapse message' })).toHaveAttribute('aria-expanded', 'true');
 document.body.replaceChildren();
 const later = await render(transcript(talk([sent, reply(long)])));
 await expect.element(later.getByRole('button', { name: 'Expand message' })).toBeVisible();
});

// CodeRabbit on #1573: the next reply landing does not fold the one before it under its person.
test('a reply kept open when it landed stays open when the next one lands', async () => {
 const long = (word: string) => Array.from({ length: 30 }, (_, line) => `${word} ${line + 1}.`).join('\n');
 const first = reply(long('First')), second = { ...reply(long('Second')), id: 4 }, again = { ...sent, id: 3, body: 'And the next?' };
 const screen = await render(transcript(talk([sent], { pending: true }), { live: { view: null, reply: first.body, working: true } }));
 await screen.rerender(transcript(talk([sent, first])));
 await expect.element(screen.getByRole('button', { name: 'Collapse message' })).toBeVisible();
 await screen.rerender(transcript(talk([sent, first, again], { pending: true }), { live: { view: null, reply: second.body, working: true } }));
 await screen.rerender(transcript(talk([sent, first, again, second])));
 await expect.poll(() => screen.getByRole('button', { name: 'Collapse message' }).all().length).toBe(2);
 expect(screen.getByRole('button', { name: 'Expand message' }).all()).toHaveLength(0);
});
