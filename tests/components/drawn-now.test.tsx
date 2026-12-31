import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { act, type ComponentProps, type ReactNode } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { cdp } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { ReaderTime, useSaidWhen } from '@/app/agent-made';
import { useNow } from '@/app/conversation-row';
import { InboxDone } from '@/app/inbox';
import { ServerNow } from '@/lib/hydrated';
import { sinceMoved } from '@/lib/sidebar.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/inbox', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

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

function Since({ at }: { at: string }) { return <p>{sinceMoved(at, useNow()).join(' ')}</p>; }
test('how long ago, drawn before a minute turns, hydrates with no error, then counts it', async () => {
 expect(await across('2026-06-30T12:00:59Z', '2026-06-30T12:01:01Z', <Since at="2026-06-30T12:00:00Z"/>))
  .toEqual({ drawn: 'sbRowNow', hydrated: 'sbRowMinutes 1', errors: 0 });
});
