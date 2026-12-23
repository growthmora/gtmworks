import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import TeamChatNotRead from '@/app/c/[slug]/team/[agent]/team-chat-not-read';
import { fakeClock, untilDrawn } from './fake-clock';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// #4157: a Team chat whose first read failed says so with Try again, reads again on its own with useReadAgain's growing
// pause, and draws the chat in the line's place once a read lands; Try again reads at once, without waiting for the pause.
const at = '2026-12-23T09:00:00Z';
const found = () => Response.json({
 agent: { id: 'ag-1', name: 'Mona' }, writer: true,
 messages: [{ id: 1, author: 'agent', author_name: 'Mona', body: 'Here is the plan.', created_at: at }],
 writing: false, failedMessage: null, more: false, nextOffset: 1,
});
const shown = () => render(<TeamChatNotRead slug="rs-learning" company="co-1" agent="ag-1" personName="Laila"/>);
const chatReads = () => {
 const reads = vi.fn(async () => found());
 vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).startsWith('/api/team-chat?') ? reads() : new Promise<Response>(() => {})));
 return reads;
};
const alertOf = (screen: Awaited<ReturnType<typeof shown>>) => screen.container.querySelector('[role="alert"]');

test('a Team chat whose first read failed reads again on its own and draws the chat once one lands', async () => {
 fakeClock();
 const reads = chatReads();
 const screen = await shown();
 expect(alertOf(screen)?.textContent).toContain('The team chat could not be read.');
 expect(screen.container.querySelector('button')?.textContent).toBe('Try again');
 expect(reads).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(999);
 expect(reads).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);
 await untilDrawn(() => document.body.textContent?.includes('Here is the plan.') ?? false, 'the chat drawn');
 expect(reads).toHaveBeenCalled();
 expect(alertOf(screen)).toBeNull();
});

test('Try again reads at once, without waiting for the next read on its own', async () => {
 fakeClock();
 const reads = vi.fn();
 let open = () => {};
 vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  if (!String(url).startsWith('/api/team-chat?')) return new Promise<Response>(() => {});
  reads();
  await new Promise<void>(resolve => { open = resolve; });
  return found();
 }));
 const screen = await shown();
 expect(alertOf(screen)?.textContent).toContain('The team chat could not be read.');
 expect(reads).not.toHaveBeenCalled();
 await screen.getByRole('button', { name: 'Try again' }).click();
 expect(reads).toHaveBeenCalledTimes(1);
 open();
 await untilDrawn(() => document.body.textContent?.includes('Here is the plan.') ?? false, 'the chat drawn');
});

test('an answer that says the chat can never be read stops reading on its own', async () => {
 fakeClock();
 const reads = vi.fn(async () => new Response('{}', { status: 404 }));
 vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).startsWith('/api/team-chat?') ? reads() : new Promise<Response>(() => {})));
 const screen = await shown();
 expect(alertOf(screen)?.textContent).toContain('The team chat could not be read.');
 await vi.advanceTimersByTimeAsync(1000);
 expect(reads).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(30000);
 expect(reads).toHaveBeenCalledTimes(1);
 expect(alertOf(screen)).not.toBeNull();
});
