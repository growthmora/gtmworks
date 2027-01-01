import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { act, type ComponentProps, type ReactNode } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { cdp } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { ReaderTime, useSaidWhen } from '@/app/agent-made';
import { QuestionCards, useQuestions } from '@/app/c/[slug]/[[...section]]/question-cards';
import { useNow } from '@/app/conversation-row';
import { InboxDone } from '@/app/inbox-page';
import { ServerNow } from '@/lib/hydrated';
import { sinceMoved } from '@/lib/sidebar.mjs';
import type { Question } from '@/lib/agent-questions/words.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/inbox', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/lib/link', () => ({ default: ({ prefetch: _prefetch, scroll: _scroll, ...props }: ComponentProps<'a'> & { prefetch?: unknown, scroll?: unknown }) => <a {...props}/> }));

// What a page says relative to now is drawn by the server's clock (lib/hydrated ServerNow), and the browser hydrates it by
// that same clock before moving on to its own: with midnight, a new year or a new minute between the two draws it reports no
// error (React #418), and says the later day, year or minute once hydrated.
let root: Root | undefined, host: HTMLElement | undefined;
const utc = () => cdp().send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });
beforeAll(async () => { await utc(); return () => cdp().send('Emulation.setTimezoneOverride', { timezoneId: '' }); });
afterEach(async () => { act(() => root?.unmount()); host?.remove(); vi.useRealTimers(); await utc(); });

/** Draws `view` as the server does at `server`, then hydrates it in a browser whose clock reads `browser`. */
async function across(server: string, browser: string, view: ReactNode, zone = 'UTC') {
 const page = <ServerNow at={Date.parse(server)}>{view}</ServerNow>;
 vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(server);
 host = document.body.appendChild(document.createElement('div'));
 host.innerHTML = renderToString(page);
 const drawn = host.textContent;
 vi.setSystemTime(browser);
 await cdp().send('Emulation.setTimezoneOverride', { timezoneId: zone });
 const recoverable = vi.fn();
 root = await act(async () => hydrateRoot(host!, page, { onRecoverableError: recoverable }));
 return { drawn, hydrated: host.textContent, errors: recoverable.mock.calls.length };
}

test('a message\'s time drawn before midnight hydrates with no error, then says its day', async () => {
 expect(await across('2026-06-30T23:59:59Z', '2026-07-01T00:00:05Z', <ReaderTime at="2026-06-30T23:58:00Z" withDay/>))
  .toEqual({ drawn: '11:58 PM', hydrated: 'Jun 30, 11:58 PM', errors: 0 });
});

function Said({ at }: { at: string }) { return <p>{useSaidWhen(at).when}</p>; }
test('"Today" drawn before midnight hydrates with no error, then says "Yesterday"', async () => {
 expect(await across('2026-06-30T23:59:59Z', '2026-07-01T00:00:05Z', <Said at="2026-06-30T23:58:00Z"/>))
  .toEqual({ drawn: 'Today · 11:58 PM', hydrated: 'Yesterday · 11:58 PM', errors: 0 });
});

const done = { kind: 'question', id: '1', title: 'Which split?', body: '', asked_by: '', question: null, resolved_at: '2026-12-20T10:00:00Z' } as unknown as ComponentProps<typeof InboxDone>['items'][number];
test('a year left unsaid before the new year hydrates with no error, then is said', async () => {
 const drawn = await across('2026-12-31T23:59:59Z', '2027-01-01T00:00:05Z', <InboxDone items={[done]}/>);
 expect(drawn.errors).toBe(0);
 expect(drawn.drawn).toContain('Dec 20, 10:00 AM');
 expect(drawn.hydrated).toContain('Dec 20, 2026, 10:00 AM');
});

test('a decided item\'s time drawn in UTC hydrates with no error in Cairo, then reads in Cairo\'s time', async () => {
 const drawn = await across('2026-12-21T12:00:00Z', '2026-12-21T12:00:00Z', <InboxDone items={[done]}/>, 'Africa/Cairo');
 expect(drawn.errors).toBe(0);
 expect(drawn.drawn).toContain('Dec 20, 10:00 AM');
 expect(drawn.hydrated).toContain('Dec 20, 12:00 PM');
});

// "Tomorrow" puts a question off until 9:00, and is not offered when the question closes before then. At noon UTC on
// June 30 that 9:00 is 09:00 UTC on July 1 for the server and 06:00 UTC for a reader in Cairo: the question closes between.
const closing: Question = { id: 1, version: 1, agent: { id: '30000000-0000-4000-8000-000000000001', name: 'Ads' }, question: 'Which split for July?', facts: [], answers: ['a', 'b'], pick: 'a', reason: 'because.', asked_at: '2026-06-30T11:00:00Z', closes_on: '2026-07-01', closes_at: '2026-07-01T08:00:00Z', state: 'open' };
function Cards() { const cards = useQuestions('10000000-0000-0000-0000-000000000001', [closing]); return <QuestionCards company="10000000-0000-0000-0000-000000000001" slug="pq-learning" me="p-1" writer cards={cards}/>; }
test('a question card drawn in UTC hydrates with no error in Cairo, then offers "Tomorrow" by Cairo\'s 9:00', async () => {
 const drawn = await across('2026-06-30T12:00:00Z', '2026-06-30T12:00:00Z', <Cards/>, 'Africa/Cairo');
 expect(drawn.errors).toBe(0);
 expect(drawn.drawn).not.toContain('Tomorrow');
 expect(drawn.hydrated).toContain('Tomorrow');
});

function Since({ at }: { at: string }) { return <p>{sinceMoved(at, useNow()).join(' ')}</p>; }
test('how long ago, drawn before a minute turns, hydrates with no error, then counts it', async () => {
 expect(await across('2026-06-30T12:00:59Z', '2026-06-30T12:01:01Z', <Since at="2026-06-30T12:00:00Z"/>))
  .toEqual({ drawn: 'sbRowNow', hydrated: 'sbRowMinutes 1', errors: 0 });
});
