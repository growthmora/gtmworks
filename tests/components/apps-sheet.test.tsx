import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps, MouseEvent } from 'react';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { AppsSheetProvider, AppsButton } from '@/app/apps-sheet';
import { Frame, PageFrame } from '@/app/frame';
import type { AppItem } from '@/app/settings-apps-client';
import { ToastHost } from '@/app/toast';
import { useAppsSheet } from '@/app/apps-sheet-open';
import { appsChanged, useCompanyApps } from '@/app/company-apps-read';
import { settingsReads } from '@/lib/settings-part-queue.mjs';
import { settled } from '../settled';
import en from '@/lib/messages/apps.en.json';
import { apps } from '@/lib/app-catalogue.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';

const replace = vi.fn(), refresh = vi.fn(), push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh, push, prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/home' }));
vi.mock('@/lib/link', () => ({
 default: ({ onClick, ...props }: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))} onClick={(event: MouseEvent<HTMLAnchorElement>) => { onClick?.(event); event.preventDefault(); }}/>,
 pageBeingOpened: () => null,
}));
afterEach(async () => {
 if (document.querySelector('[role="menu"]')) await userEvent.keyboard('{Escape}');
 replace.mockReset(); refresh.mockReset(); push.mockReset(); vi.unstubAllGlobals();
});

const text: Record<string, string> = en;
// klaviyo is connected; notion needs attention, which is told beside the count, never inside it (#1362).
const states: Record<string, AppItem['state']> = { klaviyo: 'connected', notion: 'attention' };
const items: AppItem[] = apps.map(app => ({ key: app.key, name: app.name, mark: app.mark, category: app.category, source: app.source, ...(app.url ? { url: app.url } : {}), ...(app.auth ? { auth: app.auth } : {}), ...(app.care ? { care: app.care } : {}), state: states[app.key] ?? 'off',
 agents: [{ id: '3a000000-0000-0000-0000-000000000011', name: 'Lead', connection: 'f0000000-0000-0000-0000-000000000011', main: true, own: true, state: states[app.key] ?? 'off' }],
 use: text[`use.${app.key}`], can: text[`can.${app.key}`], words: app.name }));

// The server names, on each answer to a read of the apps, the person whose cookie the request carried (#3252): `signedIn`
// is that person, taken as the request is sent, and the browser draws an answer only for the person its Shell shows.
let signedIn = 'p-owner';
afterEach(() => { signedIn = 'p-owner'; });
// An app's test that failed is asked again 3 s, 10 s and 30 s later on the real clock, for as long as the browser keeps its
// list, which outlives the test that drew it (#3628). Such a retry from an earlier test's page lands on whichever `fetch`
// is stubbed then, and it waits in Settings' shared queue (`settingsReads`): held by a stub that never answers ('hang', a
// held refusal), it kept that queue busy for the rest of the file, so a later read behind Settings' reads was never sent.
// An app's test is a stray when this test has read no list of its Company (each test draws its own Company): it is
// answered at once with the app's state, so it ends there, and never reaches this test's own stub.
const listedHere = new Set<string>();
afterEach(() => { listedHere.clear(); });
function stubApps(answer: (url: string, init?: RequestInit) => Promise<Response> | Response) {
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  const person = signedIn;
  const read = !init?.body && String(url).startsWith('/api/company-apps');
  const query = new URL(String(url), 'http://gtm.test').searchParams, company = query.get('company') ?? '', app = query.get('test');
  if (read && !app) listedHere.add(company);
  const stray = read && app !== null && !listedHere.has(company);
  const answered = stray ? Response.json(tested(states[app] ?? 'off')) : answer(url, init);
  if (init?.body || !String(url).startsWith('/api/company-apps')) return answered;
  return Promise.resolve(answered).then(async response => {
   const body = response.ok ? await response.clone().json().catch(() => null) : null;
   return body && typeof body === 'object' && !Array.isArray(body) ? Response.json({ ...body, person }, { status: response.status }) : response;
  });
 });
}
// The browser reads the apps from GET /api/company-apps: `read` is what the next read gets ('hang' never answers, 'fail'
// is a 500); the Owner's steps (POST) are answered by `step` and kept in `steps`.
type Read = AppItem[] | null | 'hang' | 'fail';
// `kept` is what the web process last read of the list (#2498), given to the browser's first ask (`&kept=1`, no read of the Engine and so no count in `reads`).
function engine(first: Read, step: (body: Record<string, string>) => object = () => ({ status: 'waiting' }), kept: AppItem[] | null = null) {
 const seen = { read: first, reads: 0, keptAsked: 0, steps: [] as (Record<string, string> & { keepalive?: boolean })[] };
 stubApps((url: string, init?: RequestInit) => {
  if (!init?.body) {
   expect(url).toMatch(/^\/api\/company-apps\?company=/);
   if (url.endsWith('&kept=1')) { seen.keptAsked++; return Promise.resolve(new Response(JSON.stringify(kept ? { apps: kept, readAt: 1, kept: true } : { kept: false }), { status: 200 })); }
   seen.reads++;
   if (seen.read === 'hang') return new Promise(() => {});
   return Promise.resolve(seen.read === 'fail' ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ apps: seen.read }), { status: 200 }));
  }
  const body = JSON.parse(String(init.body)); seen.steps.push({ ...body, ...(init.keepalive ? { keepalive: true } : {}) });
  return Promise.resolve(new Response(JSON.stringify(step(body)), { status: 200 }));
 });
 return seen;
}
// Each test draws its own Company: the browser keeps each Company's last read across the pages it is drawn on.
let companies = 0;
// A part that reads the apps beside the button, as the composer's "+" menu does.
const Listed = ({ company, person }: { company: string, person: string }) => { useCompanyApps({ company, person }, { tests: false }); return null; };
// A part of the page that shows the apps' states, as Settings › Apps does: these cases test the sheet's store, whose
// reading with tests the page's own part asks for (#3892). The closed sheet alone asks no test, proved below.
function Tested({ company, person }: { company: string, person: string }) { useCompanyApps({ company, person }, { tests: true }); return null; }
const shell = (owner = true, company = `c-${++companies}`, person = 'p-owner') => <div className="gw"><>
 <AppsSheetProvider company={company} person={person} owner={owner}>
  <Tested company={company} person={person}/>
  <AppsButton/>
 </AppsSheetProvider>
 <ToastHost/>
</></div>;
// A page that only counts the apps, as a Conversation does: no part asks for tests.
const countingShell = (owner = true, company = `c-${++companies}`, person = 'p-owner') => <div className="gw"><>
 <AppsSheetProvider company={company} person={person} owner={owner}><AppsButton/></AppsSheetProvider>
 <ToastHost/>
</></div>;
const dialog = () => document.querySelector<HTMLDialogElement>('dialog.apps-sheet')!;
const appsButton = () => document.querySelector<HTMLButtonElement>('#btn-apps')!;
// What the sheet says an app's state is: the word on its card, else its group's heading, which says it once for every card
// under it (#4458).
const told = (key: string) => {
 const card = dialog().querySelector(`[aria-labelledby="app-t-${key}"]`);
 return card?.querySelector('.app__state')?.textContent || card?.closest('.apps-sec')?.querySelector('.apps-sec__h')?.textContent;
};
const connectedHeading = () => dialog().querySelector('#apps-h-on')?.textContent;
// The sheet's leave is watched from before the press that closes it (#480): a press that takes longer than the leave
// itself on a slow machine still sees `is-closing` put on the sheet before the sheet goes. The waits for the sheet to go
// and the focus to come back allow for the whole component suite sharing one busy browser (#501), where the 190 ms leave
// and the render after it can take longer than expect's default second; so can the sheet's opening, which the same tests
// wait for.
const busyBrowser = { timeout: 5000 };
const closedBack = async (opener: HTMLElement, close: () => Promise<unknown>) => {
 let left = false;
 const watch = new MutationObserver(records => {
  if (records.some(record => record.target instanceof HTMLDialogElement && record.target.matches('.apps-sheet') && record.target.classList.contains('is-closing'))) left = true;
 });
 watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
 try {
  await close();
  await expect.poll(() => document.querySelector('dialog.apps-sheet'), busyBrowser).toBeNull();
 } finally { watch.disconnect(); }
 expect(left, 'the leave is drawn first').toBe(true);
 await expect.element(opener, busyBrowser).toHaveFocus();
};

test('the sidebar button opens the sheet with the keyboard in the search field, and the close button, Escape and a press on the backdrop each close it back to the button', async () => {
 await page.viewport(1280, 900);
 engine(items);
 const screen = await render(shell());
 await expect.element(appsButton()).toHaveAttribute('aria-haspopup', 'dialog');
 const open = async () => {
  await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
  await expect.element(screen.getByRole('dialog', { name: 'Connect apps' }), busyBrowser).toBeVisible();
  await expect.element(screen.getByRole('searchbox', { name: 'Search apps' }), busyBrowser).toHaveFocus();
 };
 await open();
 await closedBack(appsButton(), () => screen.getByRole('button', { name: 'Close', exact: true }).click());
 await open();
 await closedBack(appsButton(), () => userEvent.keyboard('{Escape}'));
 await open();
 // The backdrop is the part of the window the sheet does not cover, at the inline start.
 await closedBack(appsButton(), () => page.elementLocator(dialog()).click({ position: { x: -20, y: 20 } }));
});

test('the count on the button is the sheet\'s own, read once after the page is drawn and again when the sheet opens', async () => {
 const seen = engine(items);
 const screen = await render(shell());
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 expect(seen.reads).toBe(1);
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.element(screen.getByRole('dialog').getByRole('heading', { name: 'Connected 1' })).toBeVisible();
 expect(seen.reads).toBe(2);
});

// #3995: a Viewer's Connect apps names no count even once the apps are read.
test('a Viewer\'s Connect apps button shows no count after the apps are read', async () => {
 const seen = engine(items);
 await render(<div className="gw"><>
  <AppsSheetProvider company={`c-${++companies}`} person="p-viewer" owner={false}><AppsButton showCount={false}/><Listed company={`c-${companies}`} person="p-viewer"/></AppsSheetProvider>
  <ToastHost/>
 </></div>);
 await expect.poll(() => seen.reads).toBe(1);
 await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
 expect(appsButton().textContent).toBe('Connect apps');
 expect(appsButton().querySelector('.sb-apps__n')).toBeNull();
});

// #552: a sign-out and sign-in in another tab leaves this tab open; the next page it draws is the new person's, and the
// copy the browser held for the one before (an Owner's, with a command server's command) is neither shown nor kept.
test('when the signed-in person changes, the apps held for the one before are not shown', async () => {
 const seen = engine([{ ...items[0], state: 'connected' }, { ...items[1], state: 'connected' }, { ...items[2], state: 'connected' }]);
 const screen = await render(shell(true, 'c-handover', 'p-owner'));
 await expect.element(appsButton()).toHaveTextContent('Connect apps3 connected');
 seen.read = 'hang';
 signedIn = 'p-member';
 await screen.rerender(shell(false, 'c-handover', 'p-member'));
 await expect.poll(() => seen.reads).toBe(2);
 expect(appsButton().textContent).toBe('Connect apps');
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.element(screen.getByRole('searchbox', { name: 'Search apps' })).toHaveFocus();
 expect(dialog().querySelectorAll('.app-card, .apps-sec, .tpl-cats')).toHaveLength(0);
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => document.querySelector('dialog.apps-sheet'), busyBrowser).toBeNull();
 // The Owner signing back in reads again rather than finding their old copy.
 seen.read = items;
 signedIn = 'p-owner';
 await screen.rerender(shell(true, 'c-handover', 'p-owner'));
 // The sheet opened while the Member's read was still on its way is given that read, not a second one (#2634).
 await expect.poll(() => seen.reads).toBe(3);
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
});

test('an answer for the person before, landing after the next one signed in, is dropped, not kept', async () => {
 const answers: ((apps: AppItem[]) => void)[] = [];
 stubApps((url: string) => url.endsWith('&kept=1') ? Promise.resolve(new Response('{"kept":false}', { status: 200 })) : new Promise<Response>(resolve => answers.push(apps => resolve(new Response(JSON.stringify({ apps }), { status: 200 })))));
 const screen = await render(shell(true, 'c-late', 'p-owner'));
 await expect.poll(() => answers.length).toBe(1);
 signedIn = 'p-member';
 await screen.rerender(shell(false, 'c-late', 'p-member'));
 await expect.poll(() => answers.length).toBe(2);
 answers[0](items);
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(appsButton().textContent).toBe('Connect apps');
 answers[1]([]);
 await expect.element(appsButton()).toHaveTextContent('Connect apps0 connected');
 // Nothing of the Owner's was held: their return reads again.
 signedIn = 'p-owner';
 await screen.rerender(shell(true, 'c-late', 'p-owner'));
 await expect.poll(() => answers.length).toBe(3);
 expect(appsButton().textContent).toBe('Connect apps');
});

test('a read the Owner asked for before someone else signed in is dropped when the Owner is back, as newer reads land', async () => {
 const answers: ((apps: AppItem[]) => void)[] = [];
 stubApps((url: string) => url.endsWith('&kept=1') ? Promise.resolve(new Response('{"kept":false}', { status: 200 })) : new Promise<Response>(resolve => answers.push(apps => resolve(new Response(JSON.stringify({ apps }), { status: 200 })))));
 const screen = await render(shell(true, 'c-return', 'p-owner'));
 await expect.poll(() => answers.length).toBe(1);
 signedIn = 'p-member';
 await screen.rerender(shell(false, 'c-return', 'p-member'));
 await expect.poll(() => answers.length).toBe(2);
 signedIn = 'p-owner';
 await screen.rerender(shell(true, 'c-return', 'p-owner'));
 await expect.poll(() => answers.length).toBe(3);
 answers[2]([]);
 await expect.element(appsButton()).toHaveTextContent('Connect apps0 connected');
 answers[0](items);
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(appsButton().textContent).toBe('Connect apps0 connected');
});

// A disconnect the Owner pressed that finishes after the next person signed in still holds the Owner's reader: it reads
// nothing and drops nothing of the person now signed in.
test('a change answered for the person before neither reads for them nor drops the next one\'s apps', async () => {
 const seen = engine(items);
 const screen = await render(shell(true, 'c-stale-change', 'p-owner'));
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 seen.read = [];
 signedIn = 'p-member';
 await screen.rerender(shell(false, 'c-stale-change', 'p-member'));
 await expect.element(appsButton()).toHaveTextContent('Connect apps0 connected');
 const reads = seen.reads;
 await appsChanged({ company: 'c-stale-change', person: 'p-owner' });
 expect(seen.reads).toBe(reads);
 expect(appsButton().textContent).toBe('Connect apps0 connected');
});

test('while the apps are being read the sheet draws its head with the search field and no list', async () => {
 engine('hang');
 const screen = await render(shell());
 expect(appsButton().textContent).toBe('Connect apps');
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.element(screen.getByRole('searchbox', { name: 'Search apps' })).toHaveFocus();
 expect(dialog().querySelectorAll('.app-card, .apps-sec, .tpl-cats')).toHaveLength(0);
});

test('an Engine that cannot be read leaves the count out of the button, and the sheet says only so, as Settings does', async () => {
 engine(null);
 const screen = await render(shell());
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.element(screen.getByText(text.unreadable)).toBeVisible();
 expect(dialog().querySelectorAll('.tpl-empty')).toHaveLength(0);
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => document.querySelector('dialog.apps-sheet')).toBeNull();
 expect(appsButton().textContent).toBe('Connect apps');
});

test('an app\'s button opens its page inside the sheet with no change of address, and back returns to the list on that button', async () => {
 engine(items);
 const screen = await render(shell());
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await screen.getByRole('button', { name: 'Manage Klaviyo' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Klaviyo' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Back to all apps' })).toHaveFocus();
 await expect.element(screen.getByRole('dialog').getByRole('button', { name: 'Close', exact: true })).toBeVisible();
 expect([push, replace].map(spy => spy.mock.calls.length)).toEqual([0, 0]);
 await screen.getByRole('button', { name: 'Back to all apps' }).click();
 await expect.element(screen.getByRole('button', { name: 'Manage Klaviyo' })).toHaveFocus();
 await screen.getByRole('button', { name: 'Connect Canva' }).click();
 await screen.getByRole('button', { name: 'Cancel', exact: true }).click();
 await expect.element(screen.getByRole('button', { name: 'Connect Canva' })).toHaveFocus();
 expect([push, replace].map(spy => spy.mock.calls.length)).toEqual([0, 0]);
});

test('Disconnect in the sheet returns to the list and reads the apps again, keeping the keyboard on the app\'s button', async () => {
 const seen = engine(items, () => ({ status: 'off' }));
 const screen = await render(shell());
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await screen.getByRole('button', { name: 'Manage Klaviyo' }).click();
 await screen.getByRole('button', { name: 'Disconnect Klaviyo' }).click();
 const reads = seen.reads;
 seen.read = items.map(entry => entry.key === 'klaviyo' ? { ...entry, state: 'off' as const } : entry);
 await screen.getByRole('button', { name: 'Disconnect', exact: true }).click();
 await expect.element(screen.getByRole('button', { name: 'Connect Klaviyo' })).toHaveFocus();
 await expect.element(appsButton()).toHaveTextContent('Connect apps0 connected · 1 to reconnect');
 expect(seen.reads, 'the apps were read again').toBe(reads + 1);
 expect([refresh.mock.calls.length, replace.mock.calls.length], 'the page behind is not drawn again').toEqual([0, 0]);
});

const signingIn = (body: Record<string, string>) => body.action === 'connect' ? { url: 'https://auth.canva.example/authorize?state=s' } : { status: body.action === 'cancel' ? 'cancelled' : 'waiting' };
test('while a sign-in is being followed, back is marked unavailable and stays on the app\'s page', async () => {
 vi.stubGlobal('open', vi.fn(() => ({ opener: {}, location: { href: 'about:blank' }, close: vi.fn() })));
 engine(items, signingIn);
 const screen = await render(shell());
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await screen.getByRole('button', { name: 'Connect Canva' }).click();
 await expect.element(screen.getByRole('button', { name: 'Back to all apps' })).not.toHaveAttribute('aria-disabled');
 await screen.getByRole('button', { name: 'Connect', exact: true }).click();
 await expect.element(screen.getByText('Finish signing in to Canva in its window.')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Back to all apps' })).toHaveAttribute('aria-disabled', 'true');
 await screen.getByRole('button', { name: 'Back to all apps' }).click({ force: true });
 await expect.element(screen.getByRole('heading', { name: 'Connect Canva' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Connect Canva' })).not.toBeInTheDocument();
});

test('closing the sheet while a sign-in is followed cancels it and says so, naming the window left open', async () => {
 const opened = { opener: {}, location: { href: 'about:blank' }, close: vi.fn() };
 vi.stubGlobal('open', vi.fn(() => opened));
 const seen = engine(items, signingIn);
 const screen = await render(shell());
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await screen.getByRole('button', { name: 'Connect Canva' }).click();
 await screen.getByRole('button', { name: 'Connect', exact: true }).click();
 await expect.element(screen.getByText('Finish signing in to Canva in its window.')).toBeVisible();
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => document.querySelector('dialog.apps-sheet')).toBeNull();
 await expect.element(screen.getByText('The sign-in to Canva was cancelled. You can close its window.')).toBeVisible();
 expect(seen.steps.at(-1)).toEqual({ company: expect.any(String), agent: '3a000000-0000-0000-0000-000000000011', app: 'canva', action: 'cancel', keepalive: true });
 expect(opened.close, 'a browser lets no page close it once it shows the vendor (#4791)').not.toHaveBeenCalled();
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.element(screen.getByRole('button', { name: 'Connect Canva' })).toBeVisible();
});

test('a read that fails after a good one changes nothing: the count stays and the app\'s page stays open', async () => {
 vi.stubGlobal('open', vi.fn(() => ({ opener: {}, location: { href: 'about:blank' }, close: vi.fn() })));
 const seen = engine(items, body => body.action === 'connect' ? { url: 'https://auth.notion.example/authorize?state=s' } : { status: 'connected' });
 const screen = await render(shell());
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await screen.getByRole('button', { name: 'Reconnect Notion' }).click();
 seen.read = 'fail';
 const reads = seen.reads;
 await screen.getByRole('button', { name: 'Reconnect', exact: true }).click();
 await expect.poll(() => seen.reads, { timeout: 8000 }).toBe(reads + 1);
 await expect.element(screen.getByRole('heading', { name: 'Notion' })).toBeVisible();
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
});

test('a Member who is not the Owner opens the sheet and reads the states with no button', async () => {
 engine(items);
 const screen = await render(shell(false));
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.element(screen.getByText(text.subOther)).toBeVisible();
 await expect.element(screen.getByRole('dialog').getByText('Needs attention')).toBeVisible();
 expect(dialog().querySelectorAll('.app-card button, .app-card a')).toHaveLength(0);
});

// #1025: an unchecked card's Try again is one click to the test: the page it opens asks the Engine again and shows the result.
// #1363: it asks that app's test alone, not every app's again, so it never tests them together with the rest.
test('an app whose test never reached the Engine says it could not be checked, and its Try again runs its test alone and shows the result', async () => {
 const unchecked = items.map(entry => ['linear', 'klaviyo'].includes(entry.key) ? { ...entry, state: 'unchecked' as const, agents: entry.agents.map(agent => ({ ...agent, state: 'unchecked' as const })) } : entry);
 let lists = 0; const tests: string[] = [];
 stubApps((url: string) => {
  if (url.includes('&test=')) {
   tests.push(new URL(url, 'http://gtm.test').searchParams.get('test')!);
   return Promise.resolve(new Response(JSON.stringify({ state: 'attention', agents: [{ id: '3a000000-0000-0000-0000-000000000011', state: 'attention', reason: 'Invalid key' }] }), { status: 200 }));
  }
  if (url.endsWith('&kept=1')) return Promise.resolve(new Response('{"kept":false}', { status: 200 }));
  // The page's read of who added the app (#2519) is not the list's.
  if (url.includes('&history=')) return Promise.resolve(new Response('{"history":{"added":null,"connected":null}}', { status: 200 }));
  lists++;
  return Promise.resolve(new Response(JSON.stringify({ apps: unchecked }), { status: 200 }));
 });
 const screen = await render(shell(true, 'c-unchecked'));
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 const card = dialog().querySelector('[aria-labelledby="app-t-linear"]')!;
 expect(card.textContent).toContain(text.stateUnchecked);
 expect(card.querySelector('[aria-label="Reconnect Linear"]'), 'an unchecked app is never shown as needing a new sign-in').toBeNull();
 const listed = lists;
 await screen.getByRole('button', { name: 'Try Linear again' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Linear' })).toBeVisible();
 await expect.poll(() => tests).toEqual(['linear']);
 await expect.element(screen.getByRole('dialog').getByText('Invalid key')).toBeVisible();
 expect(dialog().querySelector('.ro-note')?.textContent).toBe(`${text.attentionNote}Invalid key`);
 expect(tests, 'Klaviyo, unchecked too, is not tested with it').toEqual(['linear']);
 expect(lists, 'the list is not read again').toBe(listed);
});

// Tab walks the sheet and then leaves the document for the browser's own controls (here the test runner's page), as a
// modal dialog does; it never reaches the drawer or the page behind.
test('on a phone the sheet opened from the drawer holds Tab, and Escape closes the sheet alone', async () => {
 await page.viewport(390, 900);
 engine(items);
 const screen = await render(<><Frame sidebar={shell()}><PageFrame title="Home"><a href="#card">A card on the page</a></PageFrame></Frame></>);
 await screen.getByRole('button', { name: 'Open menu' }).click();
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.element(screen.getByRole('searchbox', { name: 'Search apps' })).toHaveFocus();
 const stayed: string[] = [];
 for (let step = 0; step < 120; step++) { await userEvent.keyboard('{Tab}'); const at = document.activeElement; stayed.push(at === document.body ? 'left the document' : dialog().contains(at) ? 'in the sheet' : `behind it: ${at?.outerHTML.slice(0, 60)}`); }
 expect(stayed.slice(0, 11)).toEqual(Array(11).fill('in the sheet'));
 expect(new Set(stayed)).toEqual(new Set(['in the sheet', 'left the document']));
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => document.querySelector('dialog.apps-sheet')).toBeNull();
 await expect.element(appsButton()).toHaveFocus();
 expect(document.querySelector('.sidebar')!.classList.contains('is-open'), 'the drawer stays open').toBe(true);
});

test('a closed sheet on a page that only counts the apps asks no test; opening it asks the tests', async () => {
 const seen = testedEngine(answer);
 await render(countingShell(true, 'c-count-only'));
 await expect.element(appsButton()).toBeVisible();
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(seen.tests, 'a page not about apps asks no test').toEqual([]);
 expect(appsButton().textContent).toBe('Connect apps');
 await userEvent.click(appsButton());
 await expect.poll(() => seen.tests.sort()).toEqual(['klaviyo', 'notion']);
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
});

test('the next page shows the count read a moment ago, with no read of its own', async () => {
 const seen = engine(items);
 const first = await render(shell(true, 'c-kept'));
 await expect.element(first.getByRole('menuitem', { name: 'Connect apps 1 connected · 1 to reconnect' })).toBeVisible();
 await first.unmount();
 seen.read = 'hang';
 const next = await render(shell(true, 'c-kept'));
 await expect.element(next.getByRole('menuitem', { name: 'Connect apps 1 connected · 1 to reconnect' })).toBeVisible();
 expect(seen.reads, 'a read under a minute old is kept').toBe(1);
});

// #1948: the sheet reads the list again as it opens, and that list reads every app that is on as `checking`. Until an
// app's new test answers, the sheet and the count keep the state its last test gave, so an app known to be connected is
// never shown as "Checking…" again nor dropped from the count meanwhile; its new test's answer then replaces it.
const tested = (state: AppItem['state']) => ({ state, agents: [{ id: '3a000000-0000-0000-0000-000000000011', state }] });
function testedEngine(test: (app: string) => Promise<Response>) {
 const listed = items.map(entry => ['klaviyo', 'notion'].includes(entry.key) ? { ...entry, state: 'checking' as const, agents: entry.agents.map(agent => ({ ...agent, state: 'checking' as const })) } : entry);
 // `asked` is each test of this page's Companies: a retry an earlier test's page left on the real clock is answered by
 // `stubApps` before it reaches here, so it is never held, counted in `tests` or given this page's `test`.
 const seen = { lists: 0, tests: [] as string[], asked: [] as { company: string | null, app: string }[], test };
 stubApps((url: string, init?: RequestInit) => {
  if (init?.body) return Promise.resolve(new Response(JSON.stringify({ status: 'waiting' }), { status: 200 }));
  if (url.endsWith('&kept=1')) return Promise.resolve(new Response('{"kept":false}', { status: 200 }));
  const query = new URL(url, 'http://gtm.test').searchParams, app = query.get('test');
  if (app) seen.asked.push({ company: query.get('company'), app });
  if (app) { seen.tests.push(app); return seen.test(app); }
  seen.lists++;
  return Promise.resolve(new Response(JSON.stringify({ apps: listed }), { status: 200 }));
 });
 return seen;
}
const answer = (app: string) => Promise.resolve(new Response(JSON.stringify(tested(states[app])), { status: 200 }));
// A test held unanswered; each is answered (503) after its test, so none keeps a place in Settings' shared queue of four.
const unanswered: (() => void)[] = [];
const hang = () => new Promise<Response>(resolve => unanswered.push(() => resolve(new Response('{}', { status: 503 }))));
afterEach(() => { unanswered.splice(0).forEach(answer => answer()); });
test('opening the sheet reads the apps again and keeps each tested app\'s state and the count until its new test answers', async () => {
 const seen = testedEngine(answer);
 const screen = await render(shell(true, 'c-retested'));
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 const held: (() => void)[] = [];
 seen.test = app => new Promise(resolve => held.push(() => void answer(app).then(resolve)));
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.poll(() => seen.lists).toBe(2);
 await expect.poll(() => seen.tests.length).toBe(4);
 expect([told('klaviyo'), told('notion')], 'the last test\'s states while the new tests run').toEqual(['Connected 1', 'Needs attention']);
 expect(connectedHeading()).toBe('Connected 1');
 expect(appsButton().textContent).toBe('Connect apps1 connected · 1 to reconnect');
 // The new tests answer: Klaviyo now needs attention, and the sheet and the count follow them.
 states.klaviyo = 'attention';
 try {
  held.forEach(go => go());
  await expect.poll(() => told('klaviyo')).toBe('Needs attention 2');
  await expect.element(appsButton()).toHaveTextContent('Connect apps0 connected · 2 to reconnect');
 } finally { states.klaviyo = 'connected'; }
});

test('opening the sheet again before the new tests answer keeps each tested app\'s state and the count', async () => {
 const seen = testedEngine(answer);
 const screen = await render(shell(true, 'c-reopened'));
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 seen.test = hang;
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.poll(() => seen.tests.length).toBe(4);
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => dialog()).toBeNull();
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.poll(() => seen.tests.length).toBe(6);
 expect([told('klaviyo'), told('notion')], 'the last answered test\'s states, through a second read').toEqual(['Connected 1', 'Needs attention']);
 expect(connectedHeading()).toBe('Connected 1');
 expect(appsButton().textContent).toBe('Connect apps1 connected · 1 to reconnect');
});

test('after an app is changed, each app that is on reads checking again until its new test answers', async () => {
 const seen = testedEngine(answer);
 const screen = await render(shell(true, 'c-changed'));
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 seen.test = hang;
 await appsChanged({ company: 'c-changed', person: 'p-owner' });
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.poll(() => told('klaviyo')).toBe(text.stateChecking);
 // #2513: while a test has not answered, no connected number is told: neither the sidebar nor the group's heading says one.
 expect(appsButton().textContent).toBe('Connect apps');
 expect(connectedHeading()).toBe('Connected');
});

test('a test that never answers leaves its app unchecked once it is given up, not the state the last test gave', async () => {
 const seen = testedEngine(answer);
 const screen = await render(shell(true, 'c-unanswered'));
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 // Only this Company's tests are counted: an earlier test's page keeps its refused tests' retries on the real clock, and one
 // of them can land on this test's `fetch` at any moment. Two such strays are sent here, so the count never rests on luck.
 const askedHere = () => seen.asked.filter(ask => ask.company === 'c-unanswered').map(ask => ask.app);
 seen.test = () => Promise.resolve(new Response('{}', { status: 503 }));
 void fetch('/api/company-apps?company=c-earlier&test=klaviyo'); void fetch('/api/company-apps?company=c-earlier&test=notion');
 // Each app's test is asked five times more, 3 s, 10 s and then 30 s apart, before it is given up: the browser's clock is
 // moved on to each of them, and the list says when the last is given up (#2752, #2736).
 vi.useFakeTimers({ toFake: ['setTimeout'] });
 try {
  await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
  // Known end: the two apps that are on are each asked once at the first read, once as the sheet opens and five times more.
  await expect.poll(() => askedHere().length).toBe(4);
  expect(askedHere().slice(2).sort(), 'the sheet opening tests each app that is on').toEqual(['klaviyo', 'notion']);
  expect(connectedHeading()).toBe('Connected 1');
  await settled(dialog().querySelector('#apps-body')!, 'the Connect apps list', { advance: () => vi.advanceTimersToNextTimerAsync() });
  // Longer than the whole pause of the five asks again: nothing more is asked once each app is given up.
  await vi.advanceTimersByTimeAsync(300000);
 } finally { vi.useRealTimers(); }
 expect(askedHere().filter(app => app === 'klaviyo')).toHaveLength(7);
 expect(askedHere().filter(app => app === 'notion')).toHaveLength(7);
 expect(askedHere()).toHaveLength(14);
 await expect.poll(() => told('klaviyo'), busyBrowser).toBe(`${text.stateUnchecked} 2`);
 expect(appsButton().textContent).toBe('Connect apps0 connected');
});

// #2752: the list holds aria-busy="true" while the apps are read and while an app's test is still waited for, and "false" once
// the last answer is drawn.
test('the list is busy while the apps and their tests are read, and settles when the last answer is drawn', async () => {
 const seen = testedEngine(answer);
 const held: (() => void)[] = [];
 seen.test = app => new Promise(resolve => held.push(() => void answer(app).then(resolve)));
 const screen = await render(shell(true, 'c-busy'));
 // A retry an earlier test's page left on the real clock may land here at any moment (the queue run of #3108 met one): one
 // is sent, so the count of this page's own tests never rests on luck.
 void fetch('/api/company-apps?company=c-earlier&test=klaviyo');
 await screen.getByRole('menuitem', { name: /^Connect apps/ }).click();
 await expect.poll(() => held.length).toBe(4);
 const body = dialog().querySelector('#apps-body')!;
 expect(body.getAttribute('aria-busy'), 'tests still out').toBe('true');
 held.splice(0).forEach(go => go());
 await settled(body, 'the Connect apps list');
 expect(told('klaviyo')).toBe('Connected 1');
});

// #458: a card that needs a token or a declared field opens the sheet at that app's page.
function Opener() {
  const open = useAppsSheet();
  return <button type="button" onClick={() => open?.(null, 'klaviyo')}>Open Klaviyo</button>;
}
test('the sheet can open at one app\'s page from outside it', async () => {
  engine(items);
  const screen = await render(<div className="gw"><>
    <AppsSheetProvider company="c-direct" person="p-owner" owner><Opener/></AppsSheetProvider>
  </></div>);
  await screen.getByRole('button', { name: 'Open Klaviyo' }).click();
  await expect.element(screen.getByRole('heading', { name: 'Klaviyo' })).toBeVisible();
});

// #3997: a page the sheet was opened from is where closing it goes back to, the ready-made gallery after an App tile.
function OpenerAfter() {
 const open = useAppsSheet();
 return <button type="button" onClick={() => open?.(null, 'klaviyo', undefined, '/c/pq-learning/chat?new=ready&q=meta&cat=ads')}>Open Klaviyo after</button>;
}
test('the sheet opened from a page goes back to that page when it closes', async () => {
 engine(items);
 const screen = await render(<div className="gw"><>
   <AppsSheetProvider company="c-after" person="p-owner" owner><OpenerAfter/></AppsSheetProvider>
 </></div>);
 await screen.getByRole('button', { name: 'Open Klaviyo after' }).click();
 await expect.element(screen.getByRole('heading', { name: 'Klaviyo' })).toBeVisible();
 replace.mockClear();
 await screen.getByRole('button', { name: 'Close', exact: true }).click();
 await expect.poll(() => document.querySelector('dialog.apps-sheet'), busyBrowser).toBeNull();
 expect(replace).toHaveBeenCalledWith('/c/pq-learning/chat?new=ready&q=meta&cat=ads');
});

// The Agent that asked (a connect card or Connected tools of a non-main Agent) is the one picked on the app's page.
function OpenerFor({ agent }: { agent: string }) {
  const open = useAppsSheet();
  return <button type="button" onClick={() => open?.(null, 'airtable', agent)}>Open Airtable</button>;
}
test('the sheet opened for an Agent picks that Agent on the app\'s page, not the main one', async () => {
  const writer = '3a000000-0000-0000-0000-000000000012';
  engine(items.map(item => item.key !== 'airtable' ? item : { ...item, agents: [...item.agents, { id: writer, name: 'Writer', connection: 'f0000000-0000-0000-0000-000000000012', main: false, own: true, state: 'off' as const }] }));
  const screen = await render(<div className="gw"><>
    <AppsSheetProvider company="c-for-agent" person="p-owner" owner><OpenerFor agent={writer}/></AppsSheetProvider>
  </></div>);
  await screen.getByRole('button', { name: 'Open Airtable' }).click();
  await expect.element(screen.getByRole('checkbox', { name: /Writer/ })).toHaveAttribute('aria-checked', 'true');
  await expect.element(screen.getByRole('checkbox', { name: /Lead/ })).toHaveAttribute('aria-checked', 'false');
});

// #2498: a page drawn with nothing held shows the list the web process last read, at once, while the read of the Engine is
// still on its way, and the read replaces it.
test('a list the web process kept is shown at once while the Engine\'s read is held, and the read replaces it', async () => {
 const read: AppItem[] = items.map(entry => entry.key === 'canva' ? { ...entry, state: 'connected' as const, agents: entry.agents.map(agent => ({ ...agent, state: 'connected' as const })) } : entry);
 const seen = engine('hang', undefined, items);
 // The read behind a kept list waits behind Settings' reads (#3228), so it is not yet sent when the list is shown: the
 // test makes it late on purpose, and waits for it to be sent.
 const part = settingsReads.hold();
 try {
  await render(shell(true, 'c-kept-web'));
  await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 } finally { part(); }
 // Each part of the page that shows the apps asks on its own (#2634).
 await expect.poll(() => seen.reads, { message: 'the Engine\'s read, which never answers, is sent behind the kept list' }).toBeGreaterThan(0);
 expect(seen.keptAsked, 'what was kept was asked for').toBeGreaterThan(0);
 // The Engine answers: the new read replaces what was kept.
 seen.read = read;
 await appsChanged({ company: 'c-kept-web', person: 'p-owner' });
 await expect.element(appsButton()).toHaveTextContent('Connect apps2 connected · 1 to reconnect');
});

// An earlier test's page asks an app's test again on the real clock, in Settings' queue, and it can land while this test's
// Engine never answers (#3628): it is answered at once, so it leaves the queue free for the reads behind it in later tests.
test('an earlier page\'s retried app test, landing on an Engine that never answers, holds no place in Settings\' queue', async () => {
 engine('hang');
 await render(shell(true, 'c-stray'));
 void settingsReads(() => fetch('/api/company-apps?company=c-earlier&test=klaviyo'));
 await expect.poll(() => settingsReads.idle()).toBe(true);
});

test('a list the web process kept, with the read behind it failing, is tested as if it were the read', async () => {
 const listed = items.map(entry => ['klaviyo', 'notion'].includes(entry.key) ? { ...entry, state: 'checking' as const, agents: entry.agents.map(agent => ({ ...agent, state: 'checking' as const })) } : entry);
 const tests: string[] = [];
 stubApps((url: string) => {
  if (url.endsWith('&kept=1')) return Promise.resolve(new Response(JSON.stringify({ apps: listed, readAt: 1, kept: true }), { status: 200 }));
  const app = new URL(url, 'http://gtm.test').searchParams.get('test');
  if (app) { tests.push(app); return answer(app); }
  return Promise.resolve(new Response('{}', { status: 500 }));
 });
 await render(shell(true, 'c-kept-failed'));
 await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 // Each part of the page that shows the apps reads on its own (#2634), so an app may be tested once for each of them.
 await expect.poll(() => [...new Set(tests)].sort(), { message: 'each app that is on is tested, so none stays checking' }).toEqual(['klaviyo', 'notion']);
});

// A list the web process kept is no longer shown once the read behind it says this person may not read it (#2498).
test('a list the web process kept is dropped when the read behind it refuses the person', async () => {
 const refuse: ((response: Response) => void)[] = [];
 stubApps((url: string) => url.endsWith('&kept=1')
  ? Promise.resolve(new Response(JSON.stringify({ apps: items, readAt: 1, kept: true }), { status: 200 }))
  : new Promise<Response>(resolve => { refuse.push(resolve); }));
 // The read behind the kept list is not yet sent when the list is shown (#3228), here made late on purpose: only a read
 // that was sent can be refused.
 const part = settingsReads.hold();
 try {
  await render(shell(true, 'c-kept-refused'));
  await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 } finally { part(); }
 await expect.poll(() => refuse.length, { message: 'the read behind the kept list is sent' }).toBeGreaterThan(0);
 refuse.forEach(resolve => resolve(new Response('{"error":"appsNotAllowed"}', { status: 403 })));
 await expect.poll(() => appsButton().textContent?.trim()).toBe('Connect apps');
});

// An app changed while the ask for the kept list was on its way: the answer may be from before the change, so it is not shown.
test('a kept list answered after an app changed is not shown, and a read that then fails shows none', async () => {
 const waiting: ((response: Response) => void)[] = [];
 stubApps((url: string) => {
  // Only the first ask for the kept list is held; each later one answers that nothing is kept.
  if (url.endsWith('&kept=1')) return waiting.length ? Promise.resolve(new Response('{"kept":false}', { status: 200 })) : new Promise<Response>(resolve => { waiting.push(resolve); });
  return Promise.resolve(new Response('{}', { status: 500 }));
 });
 void render(shell(true, 'c-kept-changed'));
 await expect.poll(() => waiting.length).toBe(1);
 await appsChanged({ company: 'c-kept-changed', person: 'p-owner' });
 waiting[0](new Response(JSON.stringify({ apps: items, readAt: 1, kept: true }), { status: 200 }));
 // The read behind the held ask failed, so it waited for the ask: let the page draw what the store holds after both.
 await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
 expect(appsButton().textContent?.trim()).toBe('Connect apps');
});

// The Shell's read of a list it already has to show waits behind Settings' reads (#3228): while a part that shows nothing
// is still read, the Company's apps, which the page shows only on the button's count, ask nothing of the Engine. Opening the
// sheet, which shows the list, sends that read at once. Only this Company's list reads are counted: an earlier test's stray
// request can land on this `fetch`.
function listReads(company: string, kept: AppItem[] | null) {
 const seen = { reads: 0 };
 stubApps((url: string) => {
  const asked = new URL(url, 'http://gtm.test').searchParams;
  if (asked.get('kept') === '1') return Promise.resolve(new Response(JSON.stringify(kept ? { apps: kept, readAt: 1, kept: true } : { kept: false }), { status: 200 }));
  if (asked.get('company') === company && !asked.has('test')) seen.reads++;
  return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
 });
 return seen;
}
test('a kept list\'s read behind it waits while a Settings part that shows nothing is read, and opening the sheet sends it', async () => {
 const seen = listReads('c-kept-behind', items);
 const part = settingsReads.hold();
 try {
  await render(shell(true, 'c-kept-behind'));
  await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(seen.reads, 'no read of the Engine while a Settings part is still read').toBe(0);
  await userEvent.click(appsButton());
  await expect.poll(() => seen.reads, { message: 'the sheet, which shows the list, reads it at once' }).toBe(1);
 } finally { part(); }
});

test('a kept list\'s read behind it is asked once Settings\' parts are read', async () => {
 const seen = listReads('c-kept-after', items);
 const part = settingsReads.hold();
 try {
  await render(shell(true, 'c-kept-after'));
  await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
  expect(seen.reads).toBe(0);
 } finally { part(); }
 await expect.poll(() => seen.reads).toBe(1);
});

test('with nothing kept, the list is read at once even while a Settings part is read', async () => {
 const seen = listReads('c-nothing-kept', null);
 const part = settingsReads.hold();
 try {
  await render(shell(true, 'c-nothing-kept'));
  await expect.poll(() => seen.reads).toBe(1);
  await expect.element(appsButton()).toHaveTextContent('Connect apps1 connected · 1 to reconnect');
 } finally { part(); }
});
