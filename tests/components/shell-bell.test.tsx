import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame, PhoneTopContext } from '@/app/frame';
import { ShellBell } from '@/app/shell-bell';
import { ShellTop } from '@/app/shell-top';
import { ToastHost } from '@/app/toast';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ usePathname: () => '/c/acme/home', useRouter: () => ({ back: () => {}, forward: () => {}, push: () => {} }) }));

// The top bar's bell (#3706): the person's own Plan board notifications, through the Add-on's routes behind the gate,
// grouped by card, with "Mark card read" on a card's group and Mark all as read. The Add-on answers only the person's
// own, so the bell has nothing of anyone else's to count or clear; a Company without the Plan board has no bell, but for an
// Administrator's alerts (#4438).
const board = { id: 'b1', name: 'Content Calendar' };
const cash = { id: 'c1', name: 'Cash flow vs. profit in 60 seconds' }, email = { id: 'c2', name: 'December course launch email' };
const mona = { name: 'Mona' };
const at = new Date().toISOString();
let notes = [
 { id: 3, kind: 'addedToCard', at, read: false, board, card: email, actor: mona, about: {} },
 { id: 2, kind: 'commented', at, read: false, board, card: cash, actor: mona, about: {} },
 { id: 1, kind: 'mentioned', at, read: false, board, card: cash, actor: mona, about: {} },
];
const asked: { method: string, path: string, body?: unknown }[] = [];
// The filter each read of the panel asked for ('' for all).
const filtered: string[] = [];
const unread = () => notes.filter(note => !note.read).length;
afterEach(() => { vi.unstubAllGlobals(); asked.length = 0; filtered.length = 0; });
function addon() {
 vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
  const path = new URL(url, location.origin).pathname.replace('/c/acme/plan/addon/api/', ''), method = init.method ?? 'GET';
  const body = init.body ? JSON.parse(String(init.body)) : undefined;
  asked.push({ method, path, body });
  if (method === 'POST' && path === 'notifications/read') {
   const marked = notes.filter(note => !note.read && (!body.card || note.card?.id === body.card)).map(note => note.id);
   notes = notes.map(note => marked.includes(note.id) ? { ...note, read: true } : note);
   // The Add-on answers every id it marked, one the panel never read among them (a notification that came meanwhile).
   return json({ unread: unread(), marked: body.card ? marked : [...marked, 99].sort((a, b) => a - b) });
  }
  if (method === 'POST' && path === 'notifications/unread') { notes = notes.map(note => body.ids.includes(note.id) ? { ...note, read: false } : note); return json({ unread: unread(), unmarked: body.ids }); }
  const only = new URL(url, location.origin).searchParams.get('unread') === '1';
  if (path === 'notifications' && !only) filtered.push(new URL(url, location.origin).searchParams.get('filter') ?? '');
  return json({ unread: unread(), notifications: notes.filter(note => !only || !note.read) });
 }));
}
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const show = () => render(<><ToastHost/><Frame rail={<nav className="shell-rail" aria-label="Places"/>} sidebar={<nav aria-label="Navigation"/>} top={<ShellTop slug="acme" viewer={false} bell="plan"/>}><PageFrame title="Home"><main/></PageFrame></Frame></>);

test('the bell counts the person\'s unread notifications and groups them by card, each card with Mark card read', async () => {
 await page.viewport(1440, 900); addon();
 const screen = await show();
 const bell = screen.getByRole('button', { name: 'Notifications, 3 unread' });
 // The first count waits a moment after the page draws, out of the way of the page's own reads.
 await expect.element(bell, { timeout: 5000 }).toBeVisible();
 await bell.click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await expect.element(panel.getByText('Mona mentioned you on Cash flow vs. profit in 60 seconds')).toBeVisible();
 await expect.element(panel.getByText('Mona added you to December course launch email')).toBeVisible();
 await panel.getByRole('button', { name: 'Mark card read: Cash flow vs. profit in 60 seconds' }).click();
 expect(asked.find(one => one.method === 'POST')).toEqual({ method: 'POST', path: 'notifications/read', body: { card: 'c1' } });
 await expect.element(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeVisible();
 await expect.element(panel.getByRole('button', { name: 'Mark card read: Cash flow vs. profit in 60 seconds' })).not.toBeInTheDocument();
 await expect.element(panel.getByRole('button', { name: 'Mark card read: December course launch email' })).toBeVisible();
 await panel.getByRole('button', { name: 'Mark all as read' }).click();
 await expect.element(screen.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
});

test('a card\'s heading opens the card though its newest notification asks for an answer in Review content, which its own line opens (#5809)', async () => {
 await page.viewport(1440, 900); addon();
 const submission = 'c0000000-0000-4000-8000-00000000000c', before = notes;
 notes = [{ id: 4, kind: 'contentSubmitted', at, read: false, board, card: cash, actor: mona, about: { submission } }, { id: 2, kind: 'commented', at, read: false, board, card: cash, actor: mona, about: {} }];
 try {
  const screen = await show();
  const bell = screen.getByRole('button', { name: 'Notifications, 2 unread' });
  await expect.element(bell, { timeout: 5000 }).toBeVisible();
  await bell.click();
  const panel = screen.getByRole('dialog', { name: 'Notifications' });
  const said = panel.getByRole('link', { name: /^Mona submitted Cash flow vs\. profit in 60 seconds for your review/ });
  await expect.element(said).toHaveAttribute('href', `/c/acme/plan/b/b1/content?piece=${submission}`);
  expect(document.querySelector('.bell-group__t')!.getAttribute('href')).toBe('/c/acme/plan/c/c1');
 } finally { notes = before; }
});

test('a count of more than ninety-nine stays on the bell: off the button beside it, and inside a phone\'s screen', async () => {
 addon();
 vi.stubGlobal('fetch', vi.fn(async () => json({ unread: 240, notifications: notes })));
 for (const width of [1440, 390]) {
  await page.viewport(width, 900);
  // The phone's bar holds the bell itself, as the Shell gives it.
  const screen = await render(<PhoneTopContext value={{ viewer: false, face: null, slug: 'acme', bell: 'plan' }}><Frame rail={<nav className="shell-rail" aria-label="Places"/>} sidebar={<nav aria-label="Navigation"/>} top={<ShellTop slug="acme" viewer={false} bell="plan"/>}><PageFrame title="Home"><main/></PageFrame></Frame></PhoneTopContext>);
  const bell = screen.getByRole('button', { name: 'Notifications, 240 unread' });
  await expect.element(bell, { timeout: 5000 }).toBeVisible();
  const count = bell.element().querySelector('.bell-count')!;
  expect(count.textContent).toBe('99+');
  const at = count.getBoundingClientRect();
  expect(at.right - bell.element().getBoundingClientRect().right, `${width}`).toBeLessThanOrEqual(6);
  expect(at.right, `${width}`).toBeLessThanOrEqual(width);
  await screen.unmount();
 }
});

// A board's own notifications, of none of its cards, are more than the panel has read: the button is about all of them.
test('Mark board read marks every notification of the board itself in one write, and says so', async () => {
 await page.viewport(1440, 900);
 const before = notes;
 notes = [{ id: 7, kind: 'memberJoined', at, read: false, board, actor: mona, about: {} }, { id: 6, kind: 'boardReopened', at, read: false, board, actor: mona, about: {} }] as unknown as typeof notes;
 addon();
 const answer = fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (!String(url).includes('boards/b1/notifications/read')) return answer(url, init);
  asked.push({ method: 'POST', path: 'boards/b1/notifications/read' });
  notes = notes.map(note => ({ ...note, read: true }));
  return json({ unread: 0, marked: [1, 2, 6, 7] });
 }));
 const screen = await show();
 await screen.getByRole('button', { name: 'Notifications, 2 unread' }).click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await panel.getByRole('button', { name: 'Mark board read: Content Calendar' }).click();
 await expect.element(screen.getByText('Marked “Content Calendar” as read.')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
 expect(asked.filter(one => one.method !== 'GET').map(one => one.path)).toEqual(['boards/b1/notifications/read']);
 notes = before;
});

test('Undo after Mark all as read marks back, in one write, exactly the ids the Add-on answered it marked (#3732)', async () => {
 await page.viewport(1440, 900);
 notes = notes.map(note => ({ ...note, read: false }));
 addon();
 const screen = await show();
 await screen.getByRole('button', { name: 'Notifications, 3 unread' }).click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 // A kind filter on: the Undo is still offered, since it no longer depends on what the panel read.
 await panel.getByRole('button', { name: 'Mentions' }).click();
 await panel.getByRole('button', { name: 'Mark all as read' }).click();
 await screen.getByRole('button', { name: 'Undo' }).click();
 await expect.poll(() => asked.filter(one => one.path === 'notifications/unread')).toEqual([{ method: 'POST', path: 'notifications/unread', body: { ids: [1, 2, 3, 99] } }]);
 // One write, never one PUT per notification.
 expect(asked.filter(one => one.method === 'PUT')).toEqual([]);
 await expect.element(screen.getByRole('button', { name: 'Notifications, 3 unread' })).toBeVisible();
});

test('an Undo that settles after the filter changed reads the filter chosen then, not the one Mark all as read was pressed under (#3732)', async () => {
 await page.viewport(1440, 900);
 notes = notes.map(note => ({ ...note, read: false }));
 addon();
 const screen = await show();
 await screen.getByRole('button', { name: 'Notifications, 3 unread' }).click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await panel.getByRole('button', { name: 'Mentions' }).click();
 await panel.getByRole('button', { name: 'Mark all as read' }).click();
 await panel.getByRole('button', { name: 'Comments' }).click();
 await expect.poll(() => filtered.at(-1)).toBe('comments');
 // Pressed from the keyboard, so the panel stays open (a press outside it closes it).
 (screen.getByRole('button', { name: 'Undo' }).element() as HTMLElement).focus();
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => asked.filter(one => one.path === 'notifications/unread').length).toBe(1);
 // The panel is read again once the Undo settles, under Comments, the filter shown.
 await expect.poll(() => filtered.length).toBeGreaterThan(3);
 expect(filtered.at(-1)).toBe('comments');
 await expect.element(panel.getByRole('button', { name: 'Comments' })).toHaveAttribute('aria-pressed', 'true');
});

test('a Company whose Plan board does not answer has no bell', async () => {
 await page.viewport(1440, 900);
 const fetched = vi.fn(async () => new Response('{}', { status: 404 }));
 vi.stubGlobal('fetch', fetched);
 const screen = await show();
 await expect.element(screen.getByRole('button', { name: 'Hide the side panel' })).toBeVisible();
 // The count was asked, and its refusal drew nothing.
 await expect.poll(() => fetched.mock.calls.length, { timeout: 5000 }).toBeGreaterThan(0);
 await new Promise(done => setTimeout(done, 200));
 expect(document.querySelector('.bell-btn')).toBeNull();
});

test('a new notification heard from the Plan board reaches the bell at once, and Preferences opens Your account at the Plan board choices (#4131)', async () => {
 await page.viewport(1440, 900);
 notes = [
  { ...notes[0], about: { text: 'Look [@Mona](mention:20000000-0000-0000-0000-000000000002)', due: '2026-12-24T10:00:00.000Z' } },
  ...notes.filter(note => note.id !== notes[0].id),
 ];
 addon();
 const screen = await show();
 const bell = screen.getByRole('button', { name: 'Notifications, 3 unread' });
 await expect.element(bell, { timeout: 5000 }).toBeVisible();
 await bell.click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await expect.element(panel.getByText('Look @Mona')).toBeVisible();
 expect(document.querySelector('.bell-note__due')?.textContent).toMatch(/^Due /);
 expect(panel.getByRole('link', { name: 'Preferences' }).element().getAttribute('href')).toBe('/c/acme/settings?section=account#account-notifications');
 // The Plan board page says a notification was made while it is open.
 notes = [{ id: 4, kind: 'commented', at, read: false, board, card: cash, actor: mona, about: {} }, ...notes];
 window.dispatchEvent(new Event('planboard:notes'));
 await expect.element(screen.getByRole('button', { name: 'Notifications, 4 unread' })).toBeVisible();
 await expect.element(panel.getByText('Mona commented on Cash flow vs. profit in 60 seconds').first()).toBeVisible();
 // The close button puts the panel away and keeps the bell.
 await panel.getByRole('button', { name: 'Close' }).click();
 await expect.element(panel).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Notifications, 4 unread' })).toBeVisible();
});

// #4438: an Administrator's alerts, from gtmworks's own route, in the same bell.
const stoppedAlert = { id: 'a1', kind: 'ai_account', subject: 'openai-codex', reason: 'signed_out', names: ['ChatGPT', 'ChatGPT 2'], raised_at: at, read: false };
let alerts = [stoppedAlert];
let device: boolean | null = true;
const three = [cash, email, email].map((card, index) => ({ id: index + 1, kind: 'addedToCard', at, read: false, board, card, actor: mona, about: {} }));
function administrator(withPlan: boolean) {
 addon(); const plan = globalThis.fetch;
 vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
  const { pathname, searchParams } = new URL(url, location.origin);
  if (pathname !== '/api/company-alerts') return plan(url, init);
  const body = init.body ? JSON.parse(String(init.body)) : undefined;
  asked.push({ method: init.method ?? 'GET', path: pathname, body: body ?? searchParams.get('company') });
  if (body?.handled) alerts = alerts.filter(alert => alert.id !== body.alert);
  else if (body) alerts = alerts.map(alert => body.alert === null || body.alert === alert.id ? { ...alert, read: body.read } : alert);
  return json({ alerts, device });
 }));
 return render(<><ToastHost/><Frame rail={<nav className="shell-rail" aria-label="Places"/>} sidebar={<nav aria-label="Navigation"/>} top={<ShellTop slug="acme" viewer={false} bell={withPlan ? 'plan' : undefined} alertsOf="company-1"/>}><PageFrame title="Home"><main/></PageFrame></Frame></>);
}

// #4463: an alert says what to do where its own name and the page it opens do not: a list of failed Routines or requests
// says no sentence on every row.
test('an account alert says what to do, and failed Routines and requests are their own words alone', async () => {
 await page.viewport(1440, 900);
 const failed = (id: string, kind: string, name: string) => ({ ...stoppedAlert, id, kind, subject: `a/${id}`, reason: 'failed', names: [name, 'Lead'] });
 alerts = [stoppedAlert, ...Array.from({ length: 15 }, (_, n) => failed(`r${n}`, 'routine', `Report ${n}`)), failed('w1', 'request', 'new-leads')];
 const screen = await administrator(false);
 await screen.getByRole('button', { name: 'Notifications, 17 unread' }).click({ timeout: 5000 });
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await expect.element(panel.getByRole('link', { name: /Signed out: ChatGPT/ }).getByText('Agents have stopped. Sign in again in Settings › Providers.')).toBeVisible();
 await expect.element(panel.getByRole('link', { name: /Routine failed: Report 14 \(Lead\)/ })).toBeInTheDocument();
 await expect.element(panel.getByRole('link', { name: /Request from outside failed, not tried again: new-leads \(Lead\)/ })).toBeInTheDocument();
 expect(document.querySelectorAll('.bell-alerts .bell-note__due')).toHaveLength(1);
});

test('in a Company without the Plan board an Administrator has the bell, which holds the alert until its fault is over (#4438)', async () => {
 await page.viewport(1440, 900); alerts = [stoppedAlert];
 const screen = await administrator(false);
 const bell = screen.getByRole('button', { name: 'Notifications, 1 unread' });
 await expect.element(bell, { timeout: 5000 }).toBeVisible();
 await bell.click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 const alert = panel.getByRole('link', { name: /Signed out: ChatGPT, ChatGPT 2/ });
 await expect.element(alert).toHaveAttribute('href', '/c/acme/settings?section=models#md-providers');
 await expect.element(alert.getByText('Agents have stopped. Sign in again in Settings › Providers.')).toBeVisible();
 // Nothing of the Plan board's: no filter, no Preferences, and none of its routes asked.
 await expect.element(panel.getByRole('switch')).not.toBeInTheDocument();
 await expect.element(panel.getByRole('button', { name: 'Mentions' })).not.toBeInTheDocument();
 await expect.element(panel.getByRole('link', { name: 'Preferences' })).not.toBeInTheDocument();
 expect(asked.every(one => one.path === '/api/company-alerts')).toBe(true);
 // Read, it leaves the count and stays in the panel.
 await panel.getByRole('button', { name: 'Mark read' }).click();
 await expect.element(screen.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
 expect(asked.at(-1)).toEqual({ method: 'POST', path: '/api/company-alerts', body: { company: 'company-1', alert: 'a1', read: true } });
 await expect.element(alert).toBeVisible();
 await panel.getByRole('button', { name: 'Mark unread' }).click();
 await expect.element(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeVisible();
 await panel.getByRole('button', { name: 'Mark all as read' }).click();
 await expect.element(alert).toBeVisible();
 // The fault over: the next read has no alert.
 alerts = []; await panel.getByRole('button', { name: 'Close' }).click();
 await screen.getByRole('button', { name: 'Notifications', exact: true }).click();
 await expect.element(alert).not.toBeInTheDocument();
 await expect.element(panel.getByText('No notifications.')).toBeVisible();
});

test('an App, a Routine and a request from outside each open where they are put right, and a request alone can be marked handled (#4440)', async () => {
 await page.viewport(1440, 900);
 alerts = [
  { ...stoppedAlert, id: 'p1', kind: 'app', subject: 'notion', reason: 'disconnected', names: ['Notion'] },
  { ...stoppedAlert, id: 'r1', kind: 'routine', subject: 'agent-1/0a1b2c', reason: 'failed', names: ['Weekly report', 'Lead'] },
  { ...stoppedAlert, id: 'q1', kind: 'request', subject: `agent-1/new-leads/${'1'.repeat(32)}`, reason: 'failed', names: ['new-leads', 'Lead'] },
 ];
 const screen = await administrator(false);
 await screen.getByRole('button', { name: 'Notifications, 3 unread' }).click({ timeout: 5000 });
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await expect.element(panel.getByRole('link', { name: /Disconnected: Notion/ })).toHaveAttribute('href', '/c/acme/settings?section=apps&app=notion');
 await expect.element(panel.getByRole('link', { name: /Routine failed: Weekly report \(Lead\)/ })).toHaveAttribute('href', '/c/acme/settings?section=routines&agent=agent-1&routine=0a1b2c');
 const request = panel.getByRole('link', { name: /Request from outside failed, not tried again: new-leads \(Lead\)/ });
 await expect.element(request).toHaveAttribute('href', '/c/acme/agents/agent-1/tools#ag-wh-new-leads');
 expect(panel.getByRole('button', { name: /^Mark handled/ }).elements()).toHaveLength(1);
 await panel.getByRole('button', { name: 'Mark handled: new-leads' }).click();
 expect(asked.at(-1)).toEqual({ method: 'POST', path: '/api/company-alerts', body: { company: 'company-1', alert: 'q1', handled: true } });
 await expect.element(request).not.toBeInTheDocument();
 await expect.element(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeVisible();
 // The button left with its alert, and the panel keeps the focus.
 await expect.poll(() => panel.element().contains(document.activeElement)).toBe(true);
});

test('with the Plan board on there is one bell: the alert stands above the notifications, whatever the filter (#4438)', async () => {
 await page.viewport(1440, 900); alerts = [stoppedAlert]; notes = three;
 const screen = await administrator(true);
 const bell = screen.getByRole('button', { name: 'Notifications, 4 unread' });
 await expect.element(bell, { timeout: 5000 }).toBeVisible();
 expect(screen.container.querySelectorAll('.bell-btn').length).toBe(1);
 await bell.click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await expect.element(panel.getByText('Mona added you to Cash flow vs. profit in 60 seconds')).toBeVisible();
 const alert = panel.getByRole('link', { name: /Signed out: ChatGPT/ });
 await panel.getByRole('button', { name: 'Mentions' }).click();
 await panel.getByRole('switch', { name: 'Only unread' }).click();
 await expect.element(alert).toBeVisible();
 await panel.getByRole('button', { name: 'Mark all as read' }).click();
 await expect.element(screen.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
 await expect.element(alert).toBeVisible();
});

test('a reader who is no Administrator asks for no alert (#4438)', async () => {
 await page.viewport(1440, 900); notes = three; addon();
 const screen = await show();
 await expect.element(screen.getByRole('button', { name: 'Notifications, 3 unread' }), { timeout: 5000 }).toBeVisible();
 expect(asked.some(one => one.path === '/api/company-alerts')).toBe(false);
});

test('an Administrator whose Plan board does not answer is told so, never that there is nothing (#4438)', async () => {
 await page.viewport(1440, 900); alerts = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string) => url.startsWith('/api/company-alerts') ? json({ alerts }) : new Response('{}', { status: 502 })));
 const screen = await render(<><ToastHost/><Frame rail={<nav className="shell-rail" aria-label="Places"/>} sidebar={<nav aria-label="Navigation"/>} top={<ShellTop slug="acme" viewer={false} bell="plan" alertsOf="company-1"/>}><PageFrame title="Home"><main/></PageFrame></Frame></>);
 await screen.getByRole('button', { name: 'Notifications', exact: true }).click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await expect.element(panel.getByRole('alert')).toHaveTextContent('Your notifications couldn’t be read. Try again.');
 await expect.element(panel.getByText('No notifications.')).not.toBeInTheDocument();
});

test('an Administrator with no device turned on is told so in the alerts\' place, with the way to the switch (#4439)', async () => {
 await page.viewport(1440, 900); alerts = [stoppedAlert]; device = false;
 const screen = await administrator(false);
 await screen.getByRole('button', { name: 'Notifications, 1 unread' }).click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 await expect.element(panel.getByText(/None of your devices gets alerts while gtmworks is closed/)).toBeVisible();
 await expect.element(panel.getByRole('link', { name: 'Turn on notifications' })).toHaveAttribute('href', '/c/acme/settings?section=account#account-notifications');
 await expect.element(panel.getByRole('link', { name: /Signed out/ })).toBeVisible();
 // One turned on, or an install that sends none: the next read has no line.
 for (const known of [true, null]) {
  device = known;
  await panel.getByRole('button', { name: 'Close' }).click();
  await screen.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  await expect.element(panel.getByText(/None of your devices gets alerts while gtmworks is closed/)).not.toBeInTheDocument();
 }
 device = true;
});

// #4151 took the Plan board's own bell, with its email and browser choices, for Settings › Your account, which a Guest does
// not have: they were emailed hourly with no way to change it.
test('the bell over a Guest\'s board holds their notification choices itself', async () => {
 await page.viewport(1440, 900); addon();
 let email: { sending: boolean, frequency: string, events: string[] } = { sending: true, frequency: 'periodically', events: ['mentions'] };
 const plain = globalThis.fetch;
 vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
  if (!String(url).endsWith('/plan/addon/api/email')) return plain(url, init);
  if (init.method === 'PUT') email = { ...email, ...JSON.parse(String(init.body)) };
  return json(email);
 }));
 const screen = await render(<><ToastHost/><div className="gw"><ShellBell slug="acme" plan="plan" preferences="here"/></div></>);
 const bell = screen.getByRole('button', { name: /^Notifications/ });
 await expect.element(bell, { timeout: 5000 }).toBeVisible();
 await bell.click();
 const panel = screen.getByRole('dialog', { name: 'Notifications' });
 expect(panel.getByRole('link', { name: 'Preferences' }).elements(), 'no way to a Settings they do not have').toHaveLength(0);
 await panel.getByRole('button', { name: 'Preferences' }).click();
 await expect.element(panel.getByRole('switch', { name: /Desktop notifications/ })).toBeVisible();
 await panel.getByLabelText('Email notifications').selectOptions('never');
 await expect.poll(() => email.frequency).toBe('never');
 await panel.getByRole('button', { name: 'Preferences' }).click();
 await expect.element(panel.getByRole('button', { name: 'Mark all as read' })).toBeVisible();
 expect(panel.getByLabelText('Email notifications').elements()).toHaveLength(0);
});

// #4151: each Plan board page counted the person's notifications once more than it needed.
test('the bell takes the count a Plan board page read, and asks for it only when a notification is made', async () => {
 await page.viewport(1440, 900); addon();
 const screen = await show();
 await expect.element(screen.getByRole('button', { name: /^Notifications/ }), { timeout: 5000 }).toBeVisible();
 asked.length = 0;
 window.dispatchEvent(new CustomEvent('planboard:notes', { detail: { unread: 7 } }));
 await expect.element(screen.getByRole('button', { name: 'Notifications, 7 unread' })).toBeVisible();
 expect(asked).toEqual([]);
 window.dispatchEvent(new CustomEvent('planboard:notes', { detail: { note: { id: 9 } } }));
 await expect.poll(() => asked.length).toBe(1);
});
