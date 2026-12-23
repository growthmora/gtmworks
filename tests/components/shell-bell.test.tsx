import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { Frame, PageFrame } from '@/app/frame';
import { ShellTop } from '@/app/shell-top';
import { ToastHost } from '@/app/toast';
import '@/app/tokens.css';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ usePathname: () => '/c/acme/home', useRouter: () => ({ back: () => {}, forward: () => {}, push: () => {} }) }));

// The top bar's bell (#3706): the person's own Plan board notifications, through the Add-on's routes behind the gate,
// grouped by card, with "Mark card read" on a card's group and Mark all as read. The Add-on answers only the person's
// own, so the bell has nothing of anyone else's to count or clear; a Company without the Plan board has no bell.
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
const show = () => render(<><ToastHost/><Frame sidebar={<nav aria-label="Navigation"/>} top={<ShellTop slug="acme" viewer={false} bell="plan"/>}><PageFrame title="Home"><main/></PageFrame></Frame></>);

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
 expect(panel.getByRole('link', { name: 'Preferences' }).element().getAttribute('href')).toBe('/c/acme/settings?section=account#account-planboard');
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
