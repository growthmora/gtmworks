import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { FailureNotice } from '@/lib/failure-notice';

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
 const screen = await render(<><FailureNotice/></>);
 await expect(action()).rejects.toThrow('Failed to fetch (connection)');
 await nextTask();
 await expect.element(screen.getByRole('alert').getByText('Something went wrong. Check your connection and try again.', { exact: true })).toBeVisible();
 expect(screen.container.querySelector('.failure-notice')?.textContent).not.toContain('Reload');
 expect(reports).toEqual(['Failed to fetch (connection)']);
});

// A reload or a press on a link while an action runs: the browser cuts the request off as the page goes, and that is the
// person leaving, not a fault (#2906: the cloud journey's reload was reported, and the report's first compile stalled the
// dev server under the journey's next step). In the app Chromium refuses the request after beforeunload and before
// pagehide, so the refusal comes first here too.
test('a server action cut off because the page is going is neither shown nor reported', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const reports = browserFetch('Failed to fetch (page left)');
 const notice = <><FailureNotice/></>;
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
 const screen = await render(<><FailureNotice/></>);
 window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
 window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
 await expect(action()).rejects.toThrow('Failed to fetch (back again)');
 await nextTask();
 await expect.element(screen.getByRole('alert')).toBeVisible();
 expect(reports).toEqual(['Failed to fetch (back again)']);
});

// #5250: an answer that came is never told as a lost connection. The browser's fetch, answered as the server answers a
// server action; every report the notice sends is recorded.
function answered(answer: () => Response) {
 const reports: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  if (String(input) === '/api/client-errors') { reports.push(JSON.parse(String(init?.body)).message); return new Response(null, { status: 204 }); }
  return answer();
 }));
 return reports;
}
const olderBuild = () => new Response('Server action not found.', { status: 409, headers: { 'x-nextjs-action-not-found': '1', 'content-type': 'text/plain' } });
const updated = 'gtmworks was updated while this page was open. Reload the page to go on.';

test('an action of an older build says gtmworks was updated, with Reload, and stays until it is closed', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const reports = answered(olderBuild);
 const screen = await render(<><FailureNotice/></>);
 expect((await action()).status).toBe(409);
 await expect.element(screen.getByRole('alert').getByText(updated, { exact: true })).toBeVisible();
 expect(screen.container.textContent).not.toMatch(/connection/i);
 await expect.element(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
 expect(reports).toEqual(['A server action of an older build was refused with status 409']);
 await vi.advanceTimersByTimeAsync(60000);
 await expect.element(screen.getByRole('alert').getByText(updated, { exact: true })).toBeVisible();
});

test('closed, it comes back for a person\'s own press and never for what the page asks by itself', async () => {
 answered(olderBuild);
 const page = <><button type="button" onClick={() => void action()}>Save</button><textarea aria-label="Message"/><FailureNotice/></>;
 const screen = await render(page);
 await action();
 await userEvent.click(screen.getByRole('button', { name: 'Close' }));
 await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
 // Right after Close, whose press is the notice's own, and while the person types.
 await action();
 screen.getByLabelText('Message').element().focus();
 await userEvent.keyboard('half a thought');
 await action();
 // A new line, and Enter that ends an input method's word, are typing too.
 await userEvent.keyboard('{Shift>}{Enter}{/Shift}');
 await action();
 await screen.rerender(page);
 expect(screen.container.querySelector('[role="alert"]')).toBeNull();
 // Safari says it with keyCode 229 alone.
 for (const composed of [{ isComposing: true }, { keyCode: 229 }]) {
  screen.getByLabelText('Message').element().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...composed }));
  await action();
  await screen.rerender(page);
  expect(screen.container.querySelector('[role="alert"]')).toBeNull();
 }
 await userEvent.click(screen.getByRole('button', { name: 'Save' }));
 await expect.element(screen.getByRole('alert').getByText(updated, { exact: true })).toBeVisible();
});

test('an action refused because another account signed in names that, with Reload', async () => {
 const reports = answered(() => Response.json({ error: 'sessionOther' }, { status: 409 }));
 const screen = await render(<><FailureNotice/></>);
 const response = await action();
 expect(await response.json()).toEqual({ error: 'sessionOther' });
 await expect.element(screen.getByRole('alert').getByText('Another account is signed in, so this page no longer works.', { exact: true })).toBeVisible();
 expect(screen.container.textContent).not.toMatch(/connection/i);
 await expect.element(screen.getByRole('button', { name: 'Reload' })).toBeVisible();
 expect(reports).toEqual(['A server action was refused with status 409: another account is signed in']);
});

test('an action answered with an error does not blame the connection, and the notice leaves by itself', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const reports = answered(() => new Response('', { status: 500 }));
 const screen = await render(<><FailureNotice/></>);
 await action();
 await expect.element(screen.getByRole('alert').getByText('Something went wrong. Try again.', { exact: true })).toBeVisible();
 expect(screen.container.textContent).not.toMatch(/connection|Reload/i);
 expect(reports).toEqual(['A server action was answered with status 500']);
 await vi.advanceTimersByTimeAsync(8000);
 await expect.element(screen.getByRole('alert')).not.toBeInTheDocument();
});

// Next throws for the caller too, and a caller that handles nothing leaves a rejection: what fetch itself threw is the
// connection's, any other is not, and neither takes the place of the notice that needs a reload. The runner fails a file
// on any unhandled rejection the window hears, so each is told to the notice's own listener alone.
async function drawnHearing() {
 const heard: ((event: PromiseRejectionEvent) => void)[] = [];
 const listen = window.addEventListener.bind(window);
 const spy = vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: unknown, options?: unknown) => {
  if (type === 'unhandledrejection') heard.push(listener as (event: PromiseRejectionEvent) => void);
  else listen(type, listener as EventListener, options as AddEventListenerOptions);
 });
 const screen = await render(<><FailureNotice/></>);
 spy.mockRestore();
 return { screen, reject: (reason: unknown) => heard.forEach(listener => listener(new PromiseRejectionEvent('unhandledrejection', { promise: new Promise(() => {}), reason }))) };
}

test('a rejection nobody handled does not blame the connection, and never hides Reload', async () => {
 answered(olderBuild);
 const { screen, reject } = await drawnHearing();
 reject(new Error('a fault of the page'));
 await expect.element(screen.getByRole('alert').getByText('Something went wrong. Try again.', { exact: true })).toBeVisible();
 await action();
 await expect.element(screen.getByRole('alert').getByText(updated, { exact: true })).toBeVisible();
 reject(new Error('another fault of the page'));
 // Closed, the older build's own rejection brings nothing back.
 await expect.element(screen.getByRole('alert').getByText(updated, { exact: true })).toBeVisible();
 await userEvent.click(screen.getByRole('button', { name: 'Close' }));
 reject(new UnrecognizedActionError('not found'));
 await screen.rerender(<><FailureNotice/></>);
 expect(screen.container.querySelector('[role="alert"]')).toBeNull();
});

test('a request that was not sent, and that nobody handled, blames the connection', async () => {
 browserFetch('Failed to fetch (nobody handled)');
 const { screen, reject } = await drawnHearing();
 reject(await window.fetch('/api/read').catch((error: unknown) => error));
 await expect.element(screen.getByRole('alert').getByText('Something went wrong. Check your connection and try again.', { exact: true })).toBeVisible();
});
