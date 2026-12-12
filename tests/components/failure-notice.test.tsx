import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { FailureNotice } from '@/lib/failure-notice';
import { LanguageProvider } from '@/lib/i18n-client';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

// The browser's fetch as the notice finds it: a server action's request is refused as a dropped connection is, and the
// report the notice sends is recorded.
function browserFetch(message: string) {
 const reports: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  if (String(input) === '/api/client-errors') { reports.push(JSON.parse(String(init?.body)).message); return new Response(null, { status: 204 }); }
  throw new TypeError(message);
 }));
 return reports;
}
const action = () => window.fetch('/c/rs-learning/numbers', { method: 'POST', headers: { 'next-action': 'a1' } });
// The notice decides in the page's next task, which a page that is going never runs; the test runs that task itself.
const nextTask = () => vi.runOnlyPendingTimersAsync();

test('a server action that cannot be sent shows the failure and is reported', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const reports = browserFetch('Failed to fetch (connection)');
 const screen = await render(<LanguageProvider language="en"><FailureNotice/></LanguageProvider>);
 await expect(action()).rejects.toThrow('Failed to fetch (connection)');
 await nextTask();
 await expect.element(screen.getByRole('alert')).toBeVisible();
 expect(reports).toEqual(['Failed to fetch (connection)']);
});

// A reload or a press on a link while an action runs: the browser cuts the request off as the page goes, and that is the
// person leaving, not a fault (#2906: the cloud journey's reload was reported, and the report's first compile stalled the
// dev server under the journey's next step). In the app Chromium refuses the request after beforeunload and before
// pagehide, so the refusal comes first here too.
test('a server action cut off because the page is going is neither shown nor reported', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const reports = browserFetch('Failed to fetch (page left)');
 const notice = <LanguageProvider language="en"><FailureNotice/></LanguageProvider>;
 const screen = await render(notice);
 await expect(action()).rejects.toThrow('Failed to fetch (page left)');
 window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
 await nextTask();
 // A render commits whatever the notice decided.
 await screen.rerender(notice);
 expect(screen.container.querySelector('[role="alert"]')).toBeNull();
 expect(reports).toEqual([]);
});

// A page kept in the back-forward cache comes back with its notice: a later failure there is a fault again.
test('a page shown again from the back-forward cache reports a failure again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const reports = browserFetch('Failed to fetch (back again)');
 const screen = await render(<LanguageProvider language="en"><FailureNotice/></LanguageProvider>);
 window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
 window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
 await expect(action()).rejects.toThrow('Failed to fetch (back again)');
 await nextTask();
 await expect.element(screen.getByRole('alert')).toBeVisible();
 expect(reports).toEqual(['Failed to fetch (back again)']);
});
