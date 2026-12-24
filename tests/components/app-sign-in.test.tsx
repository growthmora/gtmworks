import { afterEach, expect, test, vi } from 'vitest';
import { signInToApp } from '@/app/app-sign-in';

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));

// The Owner's sign-in to an app for one Agent (#203, #204; review of #330): every request to /api/company-apps has its
// own deadline, its answer's body included, so a stalled one settles the caller well inside the fifteen minutes; a
// failed sign-in is cancelled, and its window closed while it is still blank (#4791); a "waiting" answer, and a lost one,
// is followed by the next poll.
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); toast.mockReset(); });
const vendor = () => { const opened = { close: vi.fn(), location: { href: '' }, opener: {} as unknown }; vi.spyOn(window, 'open').mockReturnValue(opened as unknown as Window); return opened; };
const stalled = () => new Promise<Response>(() => {});
// An answer as fetch gives it; its body is read at once (a real Response's body is read on a later task, which the fake
// timers never wait for).
const answer = (body: unknown) => Promise.resolve({ ok: true, json: async () => body } as unknown as Response);
const actions = (calls: unknown[][]) => calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)).action);
const given = { company: 'co-1', agent: 'ag-1', app: 'gmail' };

test('a connect that never answers settles as failed, cancels the sign-in and closes its window', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const opened = vendor();
 const fetch = vi.fn((_url: string, init: RequestInit) => JSON.parse(String(init.body)).action === 'connect' ? stalled() : answer({ status: 'cancelled' }));
 vi.stubGlobal('fetch', fetch);
 const outcome = signInToApp(given);
 await vi.advanceTimersByTimeAsync(60_000);
 await expect(outcome).resolves.toEqual({ error: 'connectFailed' });
 expect(actions(fetch.mock.calls)).toEqual(['connect', 'cancel']);
 expect(opened.close).toHaveBeenCalled();
});

test('polls whose answers never arrive are asked again for two minutes, then settle as failed and cancel the sign-in', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
 const opened = vendor();
 let polls = 0;
 const fetch = vi.fn((_url: string, init: RequestInit) => {
  const { action } = JSON.parse(String(init.body));
  if (action === 'connect') return answer({ url: 'https://vendor.example/sign-in' });
  if (action === 'poll' && ++polls === 1) return answer({ status: 'waiting' });
  if (action === 'poll') return Promise.resolve({ ok: true, json: stalled } as unknown as Response);
  return answer({ status: 'cancelled' });
 });
 vi.stubGlobal('fetch', fetch);
 const outcome = signInToApp(given);
 await vi.advanceTimersByTimeAsync(100_000);
 expect(opened.close, 'the person is still at the vendor').not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(100_000);
 await expect(outcome).resolves.toEqual({ error: 'connectFailed' });
 expect(opened.location.href).toBe('https://vendor.example/sign-in');
 expect(actions(fetch.mock.calls)).toEqual(['connect', ...Array(polls).fill('poll'), 'cancel']);
 expect(opened.close, 'it shows the vendor, so nothing here can close it').not.toHaveBeenCalled();
});

// One lost ask cancelled the sign-in and closed the vendor's window under the person: a moment with no network, or the pages
// switching to a new release.
test('a lost poll ends nothing: the sign-in is asked after again and connects; an answer that refuses it still ends it', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
 const opened = vendor();
 const answers: (() => Promise<Response>)[] = [() => answer({ url: 'https://vendor.example/sign-in' }), () => Promise.reject(new TypeError('Failed to fetch')),
  () => Promise.resolve({ ok: false, status: 503, json: async () => ({ error: 'appsFailed' }) } as unknown as Response), () => answer({ status: 'waiting' }), () => answer({ status: 'connected' })];
 const fetch = vi.fn((_url: string, _init: RequestInit) => answers.shift()!());
 vi.stubGlobal('fetch', fetch);
 const outcome = signInToApp(given);
 await vi.advanceTimersByTimeAsync(10_000);
 await expect(outcome).resolves.toEqual({ state: 'connected' });
 expect(actions(fetch.mock.calls)).toEqual(['connect', 'poll', 'poll', 'poll', 'poll']);
 expect(opened.close).not.toHaveBeenCalled();
 answers.push(() => answer({ url: 'https://vendor.example/sign-in' }), () => Promise.resolve({ ok: false, status: 403, json: async () => ({ error: 'appsNotAllowed' }) } as unknown as Response), () => answer({ status: 'cancelled' }));
 const refused = signInToApp(given);
 await vi.advanceTimersByTimeAsync(3_000);
 await expect(refused).resolves.toEqual({ error: 'connectFailed' });
});

test('a sign-in that connects after waiting settles as connected, with nothing cancelled', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const opened = vendor();
 const answers = [{ url: 'https://vendor.example/sign-in' }, { status: 'waiting' }, { status: 'connected' }];
 const fetch = vi.fn(() => answer(answers.shift()));
 vi.stubGlobal('fetch', fetch);
 const outcome = signInToApp(given);
 await vi.advanceTimersByTimeAsync(10_000);
 await expect(outcome).resolves.toEqual({ state: 'connected' });
 expect(actions(fetch.mock.calls)).toEqual(['connect', 'poll', 'poll']);
 expect(opened.close).not.toHaveBeenCalled();
});

test('a caller that has already stopped settles at once: no request waits out its own deadline', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const opened = vendor();
 const fetch = vi.fn((_url: string, init: RequestInit) => JSON.parse(String(init.body)).action === 'connect' ? stalled() : answer({ status: 'cancelled' }));
 vi.stubGlobal('fetch', fetch);
 const stopped = new AbortController(); stopped.abort();
 let settled = false;
 const outcome = signInToApp({ ...given, signal: stopped.signal }).finally(() => { settled = true; });
 await vi.advanceTimersByTimeAsync(0);
 expect(settled).toBe(true);
 await expect(outcome).resolves.toEqual({ error: 'connectFailed' });
 expect(opened.close, 'still blank, so it closes').toHaveBeenCalled();
 expect(toast, 'no window is left to name').not.toHaveBeenCalled();
});

test('a sign-in still waiting at fifteen minutes settles then: the last wait and poll are cut to the time left', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
 const opened = vendor();
 const fetch = vi.fn((_url: string, init: RequestInit) => {
  const { action } = JSON.parse(String(init.body));
  if (action === 'connect') return answer({ url: 'https://vendor.example/sign-in' });
  // Waiting until a poll that starts with 20 s left, under its own 30 s deadline, which never answers: it is cut to the
  // time left, so the caller settles at fifteen minutes and not ten seconds later.
  if (action === 'poll') return Date.now() < 15 * 60 * 1000 - 20_000 ? answer({ status: 'waiting' }) : stalled();
  return answer({ status: 'cancelled' });
 });
 vi.setSystemTime(0);
 vi.stubGlobal('fetch', fetch);
 let settled = false;
 const outcome = signInToApp(given).finally(() => { settled = true; });
 await vi.advanceTimersByTimeAsync(15 * 60 * 1000 - 20_000);
 expect(settled).toBe(false);
 expect(actions(fetch.mock.calls).at(-1)).toBe('poll');
 await vi.advanceTimersByTimeAsync(20_100);
 expect(settled).toBe(true);
 await expect(outcome).resolves.toEqual({ error: 'connectFailed' });
 expect(opened.close).not.toHaveBeenCalled();
 expect(toast, 'nobody cancelled it').not.toHaveBeenCalled();
});

// #4791: a browser lets no page close a window that shows another site, so the person is told it is theirs to close.
test('a sign-in stopped while the vendor\'s page is open is cancelled and said to be, its window named and left alone', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const opened = vendor();
 const fetch = vi.fn((_url: string, init: RequestInit) => { const { action } = JSON.parse(String(init.body)); return answer(action === 'connect' ? { url: 'https://vendor.example/sign-in' } : { status: action === 'cancel' ? 'cancelled' : 'waiting' }); });
 vi.stubGlobal('fetch', fetch);
 const stopped = new AbortController();
 const outcome = signInToApp({ ...given, app: 'canva', signal: stopped.signal });
 await vi.advanceTimersByTimeAsync(100);
 expect(opened.location.href).toBe('https://vendor.example/sign-in');
 stopped.abort();
 await vi.advanceTimersByTimeAsync(5_000);
 await expect(outcome).resolves.toEqual({ error: 'connectFailed' });
 expect(actions(fetch.mock.calls)).toEqual(['connect', 'cancel']);
 expect(toast.mock.calls).toEqual([['The sign-in to Canva was cancelled. You can close its window.', { icon: 'x' }]]);
 expect(opened.close).not.toHaveBeenCalled();
});
// The vendor can finish first, and the Engine can fail to cancel: only the server's "cancelled" is told as one.
test.each([['had connected already', () => answer({ status: 'connected' })], ['the server could not cancel', () => Promise.resolve({ ok: false, status: 503, json: async () => ({ error: 'appsFailed' }) } as unknown as Response)], ['nobody answers for', () => Promise.reject(new Error('offline'))]])('a stopped sign-in that %s is not said to be cancelled', async (_what, cancelled) => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 vendor();
 const fetch = vi.fn((_url: string, init: RequestInit) => JSON.parse(String(init.body)).action === 'connect' ? answer({ url: 'https://vendor.example/sign-in' }) : cancelled());
 vi.stubGlobal('fetch', fetch);
 const stopped = new AbortController();
 const outcome = signInToApp({ ...given, app: 'canva', signal: stopped.signal });
 await vi.advanceTimersByTimeAsync(100);
 stopped.abort();
 await vi.advanceTimersByTimeAsync(5_000);
 await expect(outcome).resolves.toEqual({ error: 'connectFailed' });
 expect(actions(fetch.mock.calls)).toEqual(['connect', 'cancel']);
 expect(toast).not.toHaveBeenCalled();
});

// #4517: an App with no browser sign-in never needs the vendor's window, so none is opened, not even one that closes by itself.
test('a no-sign-in app answers with its state alone: connected at the press, with no window and nothing cancelled', async () => {
 const open = vi.spyOn(window, 'open');
 const fetch = vi.fn(() => answer({ status: 'connected' }));
 vi.stubGlobal('fetch', fetch);
 const outcome = signInToApp({ ...given, app: 'context7' });
 await expect(outcome).resolves.toEqual({ state: 'connected' });
 expect(actions(fetch.mock.calls)).toEqual(['connect']);
 expect(open).not.toHaveBeenCalled();
});

test('a no-sign-in app the engine cannot reach is not connected: the card says it failed, with no window', async () => {
 const open = vi.spyOn(window, 'open');
 const fetch = vi.fn(() => answer({ status: 'attention' }));
 vi.stubGlobal('fetch', fetch);
 await expect(signInToApp({ ...given, app: 'context7' })).resolves.toEqual({ error: 'connectFailed' });
 expect(actions(fetch.mock.calls)).toEqual(['connect']);
 expect(open).not.toHaveBeenCalled();
});

test('a token app opens its own page in the apps sheet, with no window', async () => {
 const open = vi.spyOn(window, 'open');
 const openApp = vi.fn();
 const fetch = vi.fn(() => answer({ needs: 'details' }));
 vi.stubGlobal('fetch', fetch);
 await expect(signInToApp({ ...given, app: 'brevo', openApp })).resolves.toEqual({ state: 'manual' });
 expect(openApp).toHaveBeenCalledWith('brevo');
 expect(actions(fetch.mock.calls)).toEqual(['connect']);
 expect(open).not.toHaveBeenCalled();
});

test('a server a person added opens no window when its own sign-in kind is not the browser\'s, and opens it at the press when it is', async () => {
 const opened = vendor();
 const fetch = vi.fn(() => answer({ status: 'connected' }));
 vi.stubGlobal('fetch', fetch);
 await expect(signInToApp({ ...given, app: 'own-docs', auth: 'none' })).resolves.toEqual({ state: 'connected' });
 expect(window.open).not.toHaveBeenCalled();
 await expect(signInToApp({ ...given, app: 'own-docs', auth: 'oauth' })).resolves.toEqual({ state: 'connected' });
 expect(window.open).toHaveBeenCalledTimes(1);
 expect(opened.close).toHaveBeenCalled();
});

test('a server a person added under a preset\'s name is what the list says it is: a browser sign-in opens its window at the press', async () => {
 vi.spyOn(window, 'open').mockReturnValue(null);
 const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
 // Blocked at the press, before anything is asked, so the window was opened first.
 await expect(signInToApp({ ...given, app: 'odoo', auth: 'oauth' })).resolves.toEqual({ error: 'connectBlocked' });
 expect(fetch).not.toHaveBeenCalled();
});

test('a browser sign-in app that needs a declared field opens the apps sheet and connects nothing', async () => {
 const opened = vendor();
 const openApp = vi.fn();
 const fetch = vi.fn(() => answer({ needs: 'details' }));
 vi.stubGlobal('fetch', fetch);
 const outcome = signInToApp({ ...given, app: 'asana', openApp });
 await expect(outcome).resolves.toEqual({ state: 'manual' });
 expect(openApp).toHaveBeenCalledWith('asana');
 expect(actions(fetch.mock.calls)).toEqual(['connect']);
 expect(opened.close).toHaveBeenCalled();
});

test('an app that signs in only with the install\'s own client opens its own page, never a window (#914)', async () => {
 const open = vi.spyOn(window, 'open');
 const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
 const openApp = vi.fn();
 await expect(signInToApp({ ...given, app: 'meta-ads', openApp })).resolves.toEqual({ state: 'manual' });
 expect(openApp).toHaveBeenCalledWith('meta-ads');
 expect(open).not.toHaveBeenCalled();
 expect(fetch).not.toHaveBeenCalled();
});

// #4621: a sign-in whose last page does not open is finished by pasting its address, which only the App's own page takes.
test('a sign-in that ends by a pasted address is stopped here and opened on the App\'s own page', async () => {
 const opened = vendor();
 const fetch = vi.fn((_url: string, init: RequestInit) => JSON.parse(String(init.body)).action === 'connect' ? answer({ url: 'https://vendor.example/sign-in', paste: true }) : answer({ status: 'cancelled' }));
 vi.stubGlobal('fetch', fetch);
 const openApp = vi.fn();
 await expect(signInToApp({ ...given, openApp })).resolves.toEqual({ state: 'manual' });
 expect(openApp).toHaveBeenCalledWith('gmail');
 expect(actions(fetch.mock.calls)).toEqual(['connect', 'cancel']);
 expect(opened.location.href).toBe('');
 expect(opened.close).toHaveBeenCalled();
});

// #4487: an App another Agent is signed in to connects with no sign-in (#4449), so the server is asked before any window.
test('with another Agent signed in, an answer of connected opens no window', async () => {
 const open = vi.spyOn(window, 'open');
 const fetch = vi.fn(() => answer({ status: 'connected' }));
 vi.stubGlobal('fetch', fetch);
 await expect(signInToApp({ ...given, shared: true })).resolves.toEqual({ state: 'connected' });
 expect(actions(fetch.mock.calls)).toEqual(['connect']);
 expect(open).not.toHaveBeenCalled();
});

test('with another Agent signed in, the vendor\'s window opens only once the answer is its page, and is followed', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const opened = vendor();
 let connect: (response: Response) => void = () => {};
 const fetch = vi.fn((_url: string, init: RequestInit) => JSON.parse(String(init.body)).action === 'connect'
  ? new Promise<Response>(resolve => { connect = resolve; }) : answer({ status: 'connected' }));
 vi.stubGlobal('fetch', fetch);
 const outcome = signInToApp({ ...given, shared: true });
 await vi.advanceTimersByTimeAsync(100);
 expect(window.open).not.toHaveBeenCalled();
 connect(await answer({ url: 'https://vendor.example/sign-in' }));
 await vi.advanceTimersByTimeAsync(5_000);
 await expect(outcome).resolves.toEqual({ state: 'connected' });
 expect(window.open).toHaveBeenCalledTimes(1);
 expect(opened.location.href).toBe('https://vendor.example/sign-in');
 expect(opened.opener).toBeNull();
 expect(actions(fetch.mock.calls)).toEqual(['connect', 'poll']);
});

test('a browser that blocks that late window is told so with the sign-in cancelled, and the next press opens it first', async () => {
 const open = vi.spyOn(window, 'open').mockReturnValue(null);
 const fetch = vi.fn((_url: string, init: RequestInit) => answer(JSON.parse(String(init.body)).action === 'connect' ? { url: 'https://vendor.example/sign-in' } : { status: 'cancelled' }));
 vi.stubGlobal('fetch', fetch);
 const blocked = { ...given, app: 'notion', shared: true };
 await expect(signInToApp(blocked)).resolves.toEqual({ error: 'connectBlocked' });
 expect(actions(fetch.mock.calls)).toEqual(['connect', 'cancel']);
 open.mockClear(); fetch.mockClear();
 // Blocked again, now at the press: no sign-in is started.
 await expect(signInToApp(blocked)).resolves.toEqual({ error: 'connectBlocked' });
 expect(open).toHaveBeenCalledTimes(1);
 expect(fetch).not.toHaveBeenCalled();
});

// "The sign-in didn’t finish. Try again." was the answer in a chat and on an Agent's page for a vendor that registers no new
// App, where no try can work; the App's own page has long said why.
test('a vendor that would not start the sign-in is named with what it did; a failure of gtmworks’s own is not the vendor’s', async () => {
 const opened = vendor();
 const said = async (error: string) => {
  vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => JSON.parse(String(init.body)).action === 'connect'
   ? Promise.resolve({ ok: false, status: 502, json: async () => ({ error }) } as unknown as Response) : answer({ status: 'cancelled' })));
  return signInToApp(given);
 };
 expect(await said('appsRegistrationUnsupported')).toEqual({ error: 'connectUnregistered' });
 expect(await said('appsVendorApproves')).toEqual({ error: 'connectUnapproved' });
 expect(await said('appsVendorSilent')).toEqual({ error: 'connectSilent' });
 expect(await said('appsSignInRefused')).toEqual({ error: 'connectRefused' });
 expect(await said('appsFailed')).toEqual({ error: 'connectFailed' });
 expect(opened.close).toHaveBeenCalledTimes(5);
});
