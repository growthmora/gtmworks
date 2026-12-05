import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { ConversationTurns } from '@/app/conversation-thread';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #1477: Copy under a reply and under a person's message, and "Copy full response" under a reply its Turn wrote in
// several parts. One row for the private Conversation and the Team chat, where a Viewer copies too.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const copied: string[] = [];
let refuse = false;
beforeEach(() => {
 copied.length = 0; refuse = false;
 Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { if (refuse) throw new DOMException('blocked', 'NotAllowedError'); copied.push(text); } } });
 // The selection fallback is refused too when the clipboard is: the browser said no.
 vi.spyOn(document, 'execCommand').mockImplementation(() => !refuse);
 // The team chat reads its session while open: nothing answers here.
 vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const at = '2026-06-10T09:41:00Z';
const markdown = '## Launch week\n\n- **Monday:** the teaser\n- Tuesday: [the post](https://example.com/post)\n\n| Day | Send |\n| --- | --- |\n| Mon | 9:00 |';
const asked = { id: 1, author: 'person' as const, author_name: '', body: 'Plan the *launch* week', created_at: at };
const reply = { id: 2, author: 'agent' as const, author_name: 'Mona', body: markdown, created_at: at };
const talk = (messages: ConversationRecord['messages']): ConversationRecord => ({
 conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages, usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
});
const transcript = (record: ConversationRecord, language: 'en' | 'ar' = 'en', writer = true) => render(<LanguageProvider language={language}><div className="chat">
 <ConversationTurns slug="rs-learning" company="co-1" record={record} writer={writer} asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></LanguageProvider>);

test('Copy puts the reply\'s Markdown source on the clipboard and says it did', async () => {
 const screen = await transcript(talk([asked, reply]));
 const row = screen.getByRole('toolbar', { name: /^Actions for Mona’s .+ reply$/ });
 await row.getByRole('button', { name: 'Copy' }).click();
 expect(copied).toEqual([markdown]);
 await expect.element(row.getByRole('button', { name: 'Copied' })).toHaveTextContent('Copied');
 await expect.element(screen.getByText('Copied.', { exact: true })).toBeInTheDocument();
 // A reply in one part has Copy alone.
 await expect.element(row.getByRole('button', { name: 'Copy full response' })).not.toBeInTheDocument();
});

test('Copy under a person\'s message takes their words as written', async () => {
 const screen = await transcript(talk([asked, reply]));
 await screen.getByRole('toolbar', { name: /^Actions for your .+ message$/ }).getByRole('button', { name: 'Copy' }).click();
 expect(copied).toEqual(['Plan the *launch* week']);
});

test('"Copy full response" copies every part of the Turn\'s reply in order; Copy takes the last part', async () => {
 const parts = ['Let me check last year\'s numbers first.', 'They were up 12%. Now the plan.', markdown];
 const screen = await transcript(talk([asked, { ...reply, parts }]));
 const row = screen.getByRole('toolbar', { name: /Mona’s/ });
 await row.getByRole('button', { name: 'Copy full response' }).click();
 expect(copied).toEqual([parts.join('\n\n')]);
 await expect.element(row.getByRole('button', { name: 'Full response copied' })).toBeVisible();
 await row.getByRole('button', { name: 'Copy the last part' }).click();
 expect(copied.at(-1)).toBe(markdown);
});

test('a reply whose last part is a file alone keeps "Copy full response" for the words before it', async () => {
 const screen = await transcript(talk([asked, { ...reply, body: '', parts: ['First, the numbers.', 'Here is the file.'] }]));
 const row = screen.getByRole('toolbar', { name: /Mona’s/ });
 await row.getByRole('button', { name: 'Copy full response' }).click();
 expect(copied).toEqual(['First, the numbers.\n\nHere is the file.']);
 expect(row.getByRole('button', { name: /^Copy( the last part)?$/ }).elements()).toEqual([]);
});

test('one part of words before a reply that is a file alone is copied with "Copy full response"', async () => {
 const screen = await transcript(talk([asked, { ...reply, body: '', parts: ['Here is the report.'] }]));
 await screen.getByRole('toolbar', { name: /Mona’s/ }).getByRole('button', { name: 'Copy full response' }).click();
 expect(copied).toEqual(['Here is the report.']);
});

test('a refused clipboard says "Not copied" and never claims success', async () => {
 refuse = true;
 const screen = await transcript(talk([asked, reply]));
 const row = screen.getByRole('toolbar', { name: /Mona’s/ });
 await row.getByRole('button', { name: 'Copy' }).click();
 await expect.element(row.getByRole('button', { name: 'Not copied' })).toHaveClass(/is-fail/);
 await expect.element(screen.getByText('Not copied. The browser did not allow it. Select the words and copy them instead.', { exact: true })).toBeInTheDocument();
 expect(copied).toEqual([]);
});

test('the row works by keyboard: Tab reaches it, the arrows move along it, Enter copies', async () => {
 const screen = await transcript(talk([asked, { ...reply, parts: ['First, the numbers.', markdown] }]));
 const one = screen.getByRole('toolbar', { name: /Mona’s/ }).getByRole('button', { name: 'Copy the last part' });
 (one.element() as HTMLElement).focus();
 await userEvent.keyboard('{ArrowRight}');
 const all = screen.getByRole('button', { name: 'Copy full response' });
 await expect.element(all).toHaveFocus();
 await userEvent.keyboard('{Enter}');
 expect(copied).toEqual([`First, the numbers.\n\n${markdown}`]);
 await userEvent.keyboard('{Home}');
 await expect.element(one).toHaveFocus();
 await userEvent.keyboard(' ');
 expect(copied.at(-1)).toBe(markdown);
});

test('a Viewer in the Team chat copies a reply and a Member\'s message', async () => {
 const record = talk([{ ...asked, author_name: 'Salma' }, reply]);
 const screen = await render(<LanguageProvider language="en"><TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name: 'Mona' }} personName="Laila" record={record} writer={false} writing={false} more={false} nextOffset={0}/></LanguageProvider>);
 await expect.element(screen.getByRole('note').filter({ hasText: /view-only/ })).toBeVisible();
 await screen.getByRole('toolbar', { name: /^Actions for Mona’s .+ reply$/ }).getByRole('button', { name: 'Copy' }).click();
 await screen.getByRole('toolbar', { name: /^Actions for Salma’s .+ message$/ }).getByRole('button', { name: 'Copy' }).click();
 expect(copied).toEqual([markdown, 'Plan the *launch* week']);
});

test('the row speaks Egyptian Arabic', async () => {
 const screen = await transcript(talk([asked, { ...reply, parts: ['الأول الأرقام.', markdown] }]), 'ar');
 const row = screen.getByRole('toolbar', { name: /اختيارات رد Mona/ });
 await row.getByRole('button', { name: 'انسخ الرد كله' }).click();
 await expect.element(row.getByRole('button', { name: 'الرد كله اتنسخ' })).toBeVisible();
 await expect.element(row.getByRole('button', { name: 'انسخ آخر جزء' })).toBeVisible();
});

test('on a phone, tapping an older reply that is a file alone opens its row', async () => {
 const { page } = await import('vitest/browser');
 await page.viewport(390, 800);
 const screen = await transcript(talk([asked, { ...reply, body: '', parts: ['Here is the report.'] }, { ...reply, id: 3, body: 'Anything else?' }]));
 const row = screen.getByRole('toolbar', { name: /Mona’s/ }).first();
 // The row under an older reply is out of sight on a phone until its person taps the reply.
 await expect.element(row).toHaveClass(/is-shut/);
 await userEvent.click((row.element() as HTMLElement).closest('li')!.querySelector('.sender bdi')!);
 await expect.element(row).not.toHaveClass(/is-shut/);
 await row.getByRole('button', { name: 'Copy full response' }).click();
 expect(copied).toEqual(['Here is the report.']);
});
