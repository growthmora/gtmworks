import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import ReadyMade from '@/app/ready-made';
import { LanguageProvider } from '@/lib/i18n-client';
import { readyRoles } from '@/lib/ready-roles';
import type { Language } from '@/lib/i18n.mjs';
import { untilDrawn, fakeClock } from './fake-clock';

const replace = vi.fn<(href: string) => void>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }) }));
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

let answer: (response: Response) => void = () => {};
const sent = vi.fn<(body: { conversation: string, message: string }) => void>();
afterEach(() => { vi.useRealTimers(); replace.mockReset(); sent.mockReset(); vi.unstubAllGlobals(); });
const gallery = async ({ language = 'en' }: { language?: Language } = {}) => {
 vi.stubGlobal('fetch', (_: string, init: RequestInit) => { sent(JSON.parse(String(init.body))); return new Promise<Response>(resolve => { answer = resolve; }); });
 const lead = language === 'ar' ? 'ليد' : 'Lead';
 return render(<LanguageProvider language={language}><ReadyMade slug="rs-learning" company="c-1" agent="lead-1" companyName="RS Learning" alone={false} lead={lead} roles={readyRoles(language, false)}/></LanguageProvider>);
};

test('Add it asks Lead for the role and opens the Conversation once the message is sent', async () => {
 const screen = await gallery();
 await expect.element(screen.getByText('Pick a role and add it to the team in a minute. This list is private to the RS Learning workspace. Nobody outside the team can see it.')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Add SEO content writer' })).toHaveTextContent('Add it');
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 expect(sent.mock.calls[0][0].message).toBe('Make me a “SEO content writer” agent like the ready-made one');
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 expect(replace.mock.calls[0][0]).toBe(`/c/rs-learning/conversations/${sent.mock.calls[0][0].conversation}`);
});

test('the Owner\'s foot keeps "Start from scratch", which returns to Lead\'s chat', async () => {
 const screen = await gallery();
 await expect.element(screen.getByRole('button', { name: 'Start from scratch' })).toBeVisible();
 await screen.getByRole('button', { name: 'Start from scratch' }).click();
 await expect.poll(() => replace.mock.calls).toEqual([['/c/rs-learning/chat?new=agent']]);
 expect(sent).not.toHaveBeenCalled();
});

test('the Owner\'s empty search keeps "Start from scratch" too', async () => {
 const screen = await gallery();
 await screen.getByRole('searchbox', { name: 'Search ready-made agents' }).fill('zzz');
 await expect.element(screen.getByText('No ready-made agent matches “zzz”', { exact: true })).toBeVisible();
 await screen.getByRole('button', { name: 'Start from scratch' }).first().click();
 await expect.poll(() => replace.mock.calls).toEqual([['/c/rs-learning/chat?new=agent']]);
});

test('a second press or a retry asks once: the same Conversation and the same message', async () => {
 const screen = await gallery();
 const button = screen.getByRole('button', { name: 'Add SEO content writer' });
 const field = button.element() as HTMLButtonElement;
 // Two presses before the first can answer; a press while it is on its way is blocked, and a retry keeps the same ask.
 field.click(); field.click();
 await expect.poll(() => sent.mock.calls.length).toBeGreaterThan(0);
 const [first] = sent.mock.calls.map(([body]) => body);
 await expect.element(button).toBeDisabled();
 answer(new Response(JSON.stringify({ error: 'conversationFailed' }), { status: 500 }));
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not send the message. Try again.');
 await expect.element(button).not.toBeDisabled();
 const before = sent.mock.calls.length;
 await button.click();
 await expect.poll(() => sent.mock.calls.length).toBeGreaterThan(before);
 for (const [body] of sent.mock.calls) expect(body).toEqual(first);
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 expect(replace.mock.calls[0][0]).toBe(`/c/rs-learning/conversations/${first.conversation}`);
});

// #1012: the gallery is the Owner's alone, so nothing in it asks for a role or says a proposal waits for approval.
test('nothing in the gallery asks for a role, in English or in Arabic', async () => {
 for (const language of ['en', 'ar'] as const) {
  const screen = await gallery({ language });
  const words = document.querySelector('[role="dialog"]')!.textContent!;
  for (const ask of language === 'en' ? ['Ask for it', 'prepares a proposal', 'Ask Lead'] : ['اطلبه', 'هيجهّز اقتراح']) expect(words).not.toContain(ask);
  await expect.element(screen.getByRole('button', { name: language === 'en' ? 'Add SEO content writer' : 'ضيف كاتب محتوى SEO' })).toBeVisible();
  await screen.unmount();
 }
});

test('a send still on its way when the gallery closes does not move the page that took its place', async () => {
 const screen = await gallery();
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 answer(new Response('{}', { status: 200 }));
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(replace.mock.calls.map(([href]) => href)).toEqual(['/c/rs-learning/chat?new=agent']);
});

// #130: the gallery leaves with the dialog's exit (design-reference: closeModal) and the page moves only once it has run.
// The leave is timed on a fake clock (#501).

test('closing keeps the gallery and its scrim in the page while its leave runs, then the gallery is gone and the address moves once', async () => {
 const screen = await gallery();
 const dialog = screen.getByRole('dialog');
 await expect.element(dialog).toBeVisible();
 // Pressed and keyed in the page itself, so no driver round trip runs inside the leave.
 fakeClock();
 (screen.getByRole('button', { name: 'Close' }).element() as HTMLButtonElement).click();
 await vi.advanceTimersByTimeAsync(0);
 expect(dialog.element()).toHaveClass('is-closing');
 // Nothing in it can be pressed while it leaves: an Add then would ask for a role nobody sees opened.
 expect((dialog.element() as HTMLElement).inert).toBe(true);
 expect(document.querySelector('[data-slot="dialog-overlay"]')).not.toBeNull();
 // A second way out during the leave adds nothing.
 document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
 await vi.advanceTimersByTimeAsync(189);
 expect(dialog.element()).toHaveClass('is-closing');
 expect(document.querySelector('[data-slot="dialog-overlay"]')).not.toBeNull();
 expect(replace).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);
 expect(replace.mock.calls).toEqual([['/c/rs-learning/chat?new=agent']]);
 // useLeave marks the gallery gone and navigates in one callback; React draws it gone on its next render.
 await untilDrawn(() => !document.querySelector('[role="dialog"]'), 'the gallery gone');
 expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
 await vi.advanceTimersByTimeAsync(1000);
 expect(replace).toHaveBeenCalledOnce();
});

test('after Add the gallery leaves first and the new Conversation opens after it', async () => {
 const screen = await gallery();
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 fakeClock();
 answer(new Response('{}', { status: 200 }));
 await untilDrawn(() => !!document.querySelector('[role="dialog"]')?.classList.contains('is-closing'), 'the leave');
 await vi.advanceTimersByTimeAsync(189);
 expect(replace).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);
 expect(replace.mock.calls.length).toBe(1);
 expect(replace.mock.calls[0][0]).toBe(`/c/rs-learning/conversations/${sent.mock.calls[0][0].conversation}`);
});
