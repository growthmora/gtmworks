import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ConnectedTools, type AgentToolItem } from '@/app/connected-tools';
import { appsChanged, readApps, retestApp, useHeldApps } from '@/app/company-apps-read';
import { AppsContext } from '@/app/apps-sheet-open';
import type { AppItem } from '@/app/settings-apps-client';
import { fakeClock, nextTask, untilDrawn } from './fake-clock';
import '@/app/tokens.css';
import '@/app/shell.css';

const { toast, signInToApp } = vi.hoisted(() => ({ toast: vi.fn(), signInToApp: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/app/toast', () => ({ toast }));
vi.mock('@/app/app-sign-in', () => ({ signInToApp }));
afterEach(() => { vi.useRealTimers(); });

// #204, design-reference: activityHTML's "Connected tools" and noToolsText, worded as the reference words them.
const tools: AgentToolItem[] = [
 { key: 'canva', name: 'Canva', mark: 'Ca', state: 'connected', use: 'Agents find your designs and templates and read what’s in them.' },
 { key: 'notion', name: 'Notion', mark: 'N', state: 'turnedOff', use: 'Agents search and read your pages, databases and meeting notes.' },
 { key: 'klaviyo', name: 'Klaviyo', mark: 'K', state: 'attention', use: 'Agents read your email campaigns, flows and segments, and how each one did.' },
 { key: 'mixpanel', name: 'Mixpanel', mark: 'MP', state: 'missing', use: 'Agents query your events, funnels and cohorts to explain the numbers.' }
];
const drawn = (props: Partial<Parameters<typeof ConnectedTools>[0]>) => render(<>
 <div className="gw"><div className="details is-open"><ConnectedTools company="co-1" agent="ag-1" owner={false} tools={tools} {...props}/></div></div>
</>);
const rows = (screen: Awaited<ReturnType<typeof drawn>>) => [...screen.container.querySelectorAll('.panel-card > .panel-row')].map(row => [
 row.querySelector('.panel-row__t')?.textContent, row.querySelector('.panel-row__d')?.textContent, row.querySelector('.panel-row__meta, :scope > button')?.textContent,
 !!row.querySelector('.tool-tile'), !!row.querySelector('.panel-row__meta .gw-icon')]);

test('a reader sees each row\'s tile, name and use, ending in Connected with a check, Turned off for it, Needs attention or Not connected, and no Manage', async () => {
 const screen = await drawn({});
 await expect.element(screen.getByRole('heading', { name: 'Connected tools' })).toBeVisible();
 expect(rows(screen)).toEqual([
  ['Canva', tools[0].use, 'Connected', true, true],
  ['Notion', tools[1].use, 'Turned off for it', true, false],
  ['Klaviyo', tools[2].use, 'Needs attention', true, false],
  ['Mixpanel', `Not connected · ${tools[3].use}`, 'Not connected', true, false]
 ]);
 expect(screen.container.querySelectorAll('button')).toHaveLength(0);
});

// #1362: an app on this Agent that nobody signed in to yet waits for its sign-in; it is never said to need attention.
test('an app nobody signed in to yet reads Waits for a sign-in', async () => {
 const waiting: AgentToolItem[] = [{ key: 'meta-ads', name: 'Meta Ads', mark: 'M', state: 'waiting', use: 'x' }];
 const screen = await drawn({ tools: waiting });
 await expect.element(screen.getByText('Waits for a sign-in')).toBeVisible();
 expect(rows(screen).map(row => row[2])).toEqual(['Waits for a sign-in']);
 expect(screen.container.textContent).not.toMatch(/Needs attention|hermes/);
});
test('the Owner signs in to a waiting app from its row, on its page in the sheet for this Agent', async () => {
 const open = vi.fn();
 const screen = await render(<AppsContext.Provider value={{ company: 'co-1', person: 'p-1', open }}><>
  <div className="gw"><div className="details is-open"><ConnectedTools company="co-1" agent="ag-1" owner tools={[{ key: 'meta-ads', name: 'Meta Ads', mark: 'M', state: 'waiting', use: 'x' }]}/></div></div>
 </></AppsContext.Provider>);
 await expect.element(screen.getByText('Waits for a sign-in')).toBeVisible();
 await screen.getByRole('button', { name: 'Sign in to Meta Ads' }).click();
 expect(open).toHaveBeenCalledWith(expect.any(HTMLElement), 'meta-ads', 'ag-1');
});

test('the Owner has Manage in the heading and Connect on a row not connected; Manage turns connected rows into Disconnect and reads Done, and Done restores them', async () => {
 const screen = await drawn({ owner: true });
 const manage = screen.getByRole('button', { name: 'Manage' });
 await expect.element(manage).toHaveAttribute('aria-pressed', 'false');
 expect(rows(screen).map(row => row[2])).toEqual(['Connected', 'Turned off for it', 'Needs attention', 'Connect']);
 await manage.click();
 const done = screen.getByRole('button', { name: 'Done' });
 await expect.element(done).toHaveAttribute('aria-pressed', 'true');
 await expect.element(done).toHaveFocus();
 expect(rows(screen).map(row => row[2])).toEqual(['Disconnect', 'Disconnect', 'Disconnect', 'Connect']);
 await done.click();
 expect(rows(screen).map(row => row[2])).toEqual(['Connected', 'Turned off for it', 'Needs attention', 'Connect']);
});

test('an Agent with no app reads the empty line with its own name, with no Manage', async () => {
 const none = await drawn({ tools: [], owner: true });
 expect(none.container.querySelector('.panel-empty')?.textContent).toBe('No connected tools.');
 expect(none.container.querySelectorAll('button, .panel-row')).toHaveLength(0);
});
test('an Engine that cannot be read shows the apps\' line, with no rows and no Manage', async () => {
 const unread = await drawn({ tools: null, owner: true });
 expect(unread.container.querySelector('.panel-empty')?.textContent).toBe('The apps can’t be read right now. Try again in a minute.');
 expect(unread.container.querySelectorAll('button, .panel-row')).toHaveLength(0);
});

// A page is drawn with no read of the Engine (#201): the section draws its heading first and reads the Agent's tools
// from /api/company-apps after it.
test('drawn with no tools, the section reads this Agent\'s tools from the apps route after it is drawn', async () => {
 let answer: (response: Response) => void = () => {}; const held = new Promise<Response>(resolve => { answer = resolve; });
 const fetch = vi.spyOn(window, 'fetch').mockReturnValue(held);
 try {
  const screen = await drawn({ tools: undefined, owner: true });
  await expect.element(screen.getByRole('heading', { name: 'Connected tools' })).toBeVisible();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/company-apps?company=co-1&agent=ag-1', expect.objectContaining({ cache: 'no-store' })));
  expect(screen.container.querySelectorAll('button, .panel-row, .panel-empty')).toHaveLength(0);
  answer(new Response(JSON.stringify({ tools }), { headers: { 'Content-Type': 'application/json' } }));
  await expect.element(screen.getByRole('button', { name: 'Manage' })).toBeVisible();
  expect(rows(screen).map(row => row[2])).toEqual(['Connected', 'Turned off for it', 'Needs attention', 'Connect']);
 } finally { fetch.mockRestore(); }
});
test('a read of the tools that fails, with no good read before it, shows the apps\' line', async () => {
 const fetch = vi.spyOn(window, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }));
 try {
  const screen = await drawn({ tools: undefined, owner: true, agent: 'ag-never-read' });
  await expect.element(screen.getByText('The apps can’t be read right now. Try again in a minute.')).toBeVisible();
  // No app row is drawn; the one button reads them again.
  expect([...screen.container.querySelectorAll('button, .panel-row')].map(node => node.textContent)).toEqual(['Try again']);
 } finally { fetch.mockRestore(); }
});

// #458: an app that needs a token or a declared field is typed in the apps sheet, not connected from this row; the row
// stays Connect and no toast says it connected.
// #1362: the sheet reads its apps as it opens, before the sign-in there ends; the row takes its state from the sheet once
// it says the App is connected (#1592), so its own test never runs again.
test('after the Owner signs in on the sheet from a waiting row, the row reads Connected', async () => {
 let signedIn = false;
 const reader = { company: 'co-waiting', person: '' };
 vi.stubGlobal('fetch', (url: string) => Promise.resolve(Response.json(url.includes('&test=') ? { state: signedIn ? 'connected' : 'waiting' }
  : url.includes('agent=') ? { tools: [{ key: 'meta-ads', name: 'Meta Ads', mark: 'M', state: 'checking', use: 'x' }] }
  : { apps: [{ key: 'meta-ads', name: 'Meta Ads', mark: 'M', state: signedIn ? 'connected' : 'waiting',
   agents: [{ id: 'ag-1', name: 'Mona', connection: 'cn-1', main: true, own: true, state: signedIn ? 'connected' : 'waiting' }] }] })));
 const open = vi.fn(() => { void appsChanged(reader); });
 try {
  const screen = await render(<AppsContext.Provider value={{ company: 'co-waiting', person: '', open }}><>
   <div className="gw"><div className="details is-open"><ConnectedTools company="co-waiting" agent="ag-1" owner/></div></div>
  </></AppsContext.Provider>);
  await screen.getByRole('button', { name: 'Sign in to Meta Ads' }).click();
  await expect.poll(() => open.mock.calls.length).toBe(1);
  await expect.element(screen.getByText('Waits for a sign-in')).toBeVisible();
  signedIn = true;
  await appsChanged(reader);
  await expect.element(screen.getByText('Connected')).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Sign in to Meta Ads' })).not.toBeInTheDocument();
 } finally { vi.unstubAllGlobals(); }
});
// #1592: the sheet tests every App itself, one after another; after a hand-off the row takes the signed-in App's state
// from the sheet, and the sheet's other results cost the Agent neither a read nor a test.
test('after a sign-in from a waiting row, the row reads the sheet\'s answer and runs no test again', async () => {
 const reader = { company: 'co-sheet', person: '' };
 const sheet: Record<string, AppItem['state']> = { 'meta-ads': 'waiting', canva: 'connected', notion: 'attention' };
 let listedUntested = true;
 const asked: string[] = [];
 const listed = () => ['meta-ads', 'canva', 'notion'].map(key => ({ key, name: key, mark: 'x',
  state: listedUntested ? 'checking' : sheet[key],
  agents: [{ id: 'ag-1', name: 'Mona', connection: 'c-1', main: true, own: true, state: listedUntested ? 'checking' : sheet[key] }] }));
 vi.stubGlobal('fetch', (url: string) => {
  const value = String(url); asked.push(value);
  if (value.includes('&test=')) {
   const app = new URL(value, 'http://x').searchParams.get('test')!;
   return Promise.resolve(Response.json({ state: sheet[app], agents: [{ id: 'ag-1', state: sheet[app] }] }));
  }
  // The Agent's list holds the sheet's other two Apps: one it lacked would ask for the list too (#2697), a second read
  // that joins the row's own only when both are asked within a moment (#4681).
  if (value.includes('agent=')) return Promise.resolve(Response.json({ tools: [{ key: 'meta-ads', name: 'Meta Ads', mark: 'M', state: 'checking', use: 'x' },
   ...['canva', 'notion'].map(key => ({ key, name: key, mark: 'x', state: 'turnedOff', use: 'x' }))] }));
  return Promise.resolve(Response.json({ apps: listed() }));
 });
 const open = vi.fn(() => { void readApps(reader); });
 const SheetState = ({ app }: { app: string }) => {
  const apps = useHeldApps(reader);
  return <span data-testid={`sheet-${app}`}>{apps?.find(item => item.key === app)?.state ?? 'none'}</span>;
 };
 const rowTests = () => asked.filter(one => one.includes('agent=') && one.includes('&test=')).length;
 const reads = () => asked.filter(one => one.includes('agent=') && !one.includes('&test=')).length;
 try {
  const screen = await render(<AppsContext.Provider value={{ company: 'co-sheet', person: '', open }}><>
   <div className="gw"><div className="details is-open"><ConnectedTools company="co-sheet" agent="ag-1" owner/>
    {['meta-ads', 'canva', 'notion'].map(app => <SheetState key={app} app={app}/>)}</div></div>
  </></AppsContext.Provider>);
  await screen.getByRole('button', { name: 'Sign in to Meta Ads' }).click();
  expect(open).toHaveBeenCalledWith(expect.any(HTMLElement), 'meta-ads', 'ag-1');
  listedUntested = false;
  await expect.element(screen.getByTestId('sheet-notion')).toHaveTextContent('attention');
  await expect.element(screen.getByTestId('sheet-meta-ads')).toHaveTextContent('waiting');
  expect(rowTests(), 'the row\'s own test, from before the sheet opened').toBe(1);
  // Another App's result on the sheet moves its row, not this Agent's read.
  // A read waits a moment for others asked with it (#4510): those of the sign-in are out by then.
  await new Promise(done => setTimeout(done, 50));
  const before = reads();
  await retestApp(reader, 'canva');
  await expect.element(screen.getByTestId('sheet-canva')).toHaveTextContent('connected');
  expect(reads(), 'no read for another App\'s result').toBe(before);
  // The sheet's own test of the App says Connected: the row reads that, once, and tests nothing.
  sheet['meta-ads'] = 'connected';
  await appsChanged(reader);
  await expect.element(screen.getByText('Connected')).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Sign in to Meta Ads' })).not.toBeInTheDocument();
  await expect.poll(reads).toBe(before + 1);
  expect(rowTests(), 'no test again when the sheet says Connected').toBe(1);
 } finally { vi.unstubAllGlobals(); }
});
// #1592: an App the Owner removes on the sheet leaves its loaded list; the handed-off App's row is read once and goes.
test('after a hand-off, a custom App removed on the sheet leaves the row', async () => {
 const reader = { company: 'co-removed', person: '' };
 const tool = { key: 'my-server', name: 'My server', mark: 'MS', state: 'waiting', use: 'x' };
 const card = (state: string) => ({ key: 'my-server', name: 'My server', mark: 'MS', state,
  agents: [{ id: 'ag-1', name: 'Mona', connection: 'c-1', main: true, own: true, state }] });
 let removed = false;
 const reads: string[] = [];
 vi.stubGlobal('fetch', (url: string) => {
  const value = String(url);
  if (value.includes('&test=')) return Promise.resolve(Response.json({ state: 'waiting', agents: [{ id: 'ag-1', state: 'waiting' }] }));
  if (value.includes('agent=')) { reads.push(value); return Promise.resolve(Response.json({ tools: removed ? [] : [tool] })); }
  return Promise.resolve(Response.json({ apps: removed ? [] : [card('waiting')] }));
 });
 const open = vi.fn(() => { void readApps(reader); });
 try {
  const screen = await render(<AppsContext.Provider value={{ company: 'co-removed', person: '', open }}><>
   <div className="gw"><div className="details is-open"><ConnectedTools company="co-removed" agent="ag-1" owner/></div></div>
  </></AppsContext.Provider>);
  await screen.getByRole('button', { name: 'Sign in to My server' }).click();
  await expect.element(screen.getByText('Waits for a sign-in')).toBeVisible();
  // The sheet's own read of the App changes its state from nothing to waiting: one read, which settles first.
  await expect.poll(() => reads.length).toBe(2);
  const before = reads.length;
  removed = true;
  await appsChanged(reader);
  await expect.poll(() => screen.container.querySelectorAll('.panel-card > .panel-row').length).toBe(0);
  expect(reads.length, 'one read when the sheet drops the App').toBe(before + 1);
 } finally { vi.unstubAllGlobals(); }
});
// #2697: an App added from the Connect apps sheet (or anywhere else in this tab) shows in the Agent's open details without a
// reload: a change to the Company's Apps reads the Agent's list again.
test('an App added on the sheet while the details are open shows in its Connected tools', async () => {
 let listed: AgentToolItem[] = [tools[0]];
 const fetch = vi.spyOn(window, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
  const address = new URL(String(url), 'http://gtm.test');
  if (address.searchParams.has('agent')) return Response.json({ tools: listed });
  if (address.searchParams.has('test')) return Response.json({ state: 'connected', agents: [{ id: 'ag-1', state: 'connected' }] });
  return Response.json({ apps: listed.map(tool => ({ key: tool.key, name: tool.name, mark: tool.mark, state: 'connected',
   agents: [{ id: 'ag-1', name: 'Mona', connection: 'c-1', main: true, own: true, state: 'connected' }] })) });
 });
 try {
  const screen = await render(<AppsContext.Provider value={{ company: 'co-2697', person: '', open: vi.fn() }}><>
   <div className="gw"><div className="details is-open"><ConnectedTools company="co-2697" agent="ag-1" owner/></div></div>
  </></AppsContext.Provider>);
  await expect.poll(() => rows(screen).map(row => row[0])).toEqual(['Canva']);
  // The sheet has read the Company's Apps, as it has once opened.
  await readApps({ company: 'co-2697', person: '' });
  listed = [tools[0], { ...tools[2], key: 'own-docs', name: 'own-docs', state: 'connected' }];
  void appsChanged({ company: 'co-2697', person: '' });
  await expect.poll(() => rows(screen).map(row => row[0]), { timeout: 4000 }).toEqual(['Canva', 'own-docs']);
 } finally { fetch.mockRestore(); }
});
// #2908 review: a read of the Agent's list that still lacks the App (the Engine's read failed and an older list answered)
// is asked again on the next App change, never given up on for that App.
test('an App the Agent\'s list still lacks is asked for again on the next App change', async () => {
 let listed: AgentToolItem[] = [tools[0]]; let agentListed: AgentToolItem[] = [tools[0]];
 const fetch = vi.spyOn(window, 'fetch').mockImplementation(async (url: RequestInfo | URL) => {
  const address = new URL(String(url), 'http://gtm.test');
  if (address.searchParams.has('agent')) return Response.json({ tools: agentListed });
  if (address.searchParams.has('test')) return Response.json({ state: 'connected', agents: [{ id: 'ag-1', state: 'connected' }] });
  return Response.json({ apps: listed.map(tool => ({ key: tool.key, name: tool.name, mark: tool.mark, state: 'connected',
   agents: [{ id: 'ag-1', name: 'Mona', connection: 'c-1', main: true, own: true, state: 'connected' }] })) });
 });
 try {
  const reader = { company: 'co-2697b', person: '' };
  const screen = await render(<AppsContext.Provider value={{ company: 'co-2697b', person: '', open: vi.fn() }}><>
   <div className="gw"><div className="details is-open"><ConnectedTools company="co-2697b" agent="ag-1" owner/></div></div>
  </></AppsContext.Provider>);
  await expect.poll(() => rows(screen).map(row => row[0])).toEqual(['Canva']);
  await readApps(reader);
  listed = [tools[0], { ...tools[2], key: 'own-docs', name: 'own-docs', state: 'connected' }];
  await appsChanged(reader);
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(rows(screen).map(row => row[0])).toEqual(['Canva']);
  agentListed = listed;
  await appsChanged(reader);
  await expect.poll(() => rows(screen).map(row => row[0]), { timeout: 4000 }).toEqual(['Canva', 'own-docs']);
 } finally { fetch.mockRestore(); }
});
test('Connect on a row opens the app\'s page in the sheet when it needs a value typed there', async () => {
 signInToApp.mockReset(); signInToApp.mockResolvedValue({ state: 'manual' }); toast.mockReset();
 const screen = await drawn({ owner: true });
 await screen.getByRole('button', { name: 'Connect' }).click();
 await expect.poll(() => signInToApp.mock.calls.length).toBe(1);
 expect(signInToApp.mock.calls[0][0]).toMatchObject({ company: 'co-1', agent: 'ag-1', app: 'mixpanel', openApp: expect.any(Function) });
 await expect.element(screen.getByRole('button', { name: 'Connect' })).toBeVisible();
 expect(toast).not.toHaveBeenCalled();
});

test('Connect of an App whose vendor refuses gtmworks says which App and why, in place of "Try again"', async () => {
 signInToApp.mockReset(); signInToApp.mockResolvedValue({ error: 'connectUnregistered' });
 const screen = await drawn({ owner: true });
 await screen.getByRole('button', { name: 'Connect', exact: true }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Mixpanel refused the sign-in: it lets no new app register on its own, so it can’t be connected yet.');
});

// #4487: Connect says whether another Agent has the App on, as the Company's list has it, so no vendor window opens for a
// sign-in that is there already; the Agent's own state says nothing of that.
for (const [other, state, shared] of [['ag-2', 'connected', true], ['ag-2', 'checking', true], ['ag-2', 'waiting', false], ['ag-1', 'checking', false]] as const) test(`Connect with ${other} reading ${state} says shared: ${shared}`, async () => {
 signInToApp.mockReset(); signInToApp.mockResolvedValue({ state: 'manual' });
 const company = `co-shared-${other}-${state}`;
 vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ apps: [{ key: 'mixpanel', name: 'Mixpanel', mark: 'MP', state,
  agents: ['ag-1', 'ag-2'].map(id => ({ id, name: id, connection: id, main: id === 'ag-1', own: true, state: id === other ? state : 'off' })) }] })));
 try {
  await readApps({ company, person: '' }, { tests: false });
  const screen = await drawn({ owner: true, company });
  await screen.getByRole('button', { name: 'Connect' }).click();
  await expect.poll(() => signInToApp.mock.calls[0]?.[0]).toMatchObject({ app: 'mixpanel', shared });
 } finally { vi.unstubAllGlobals(); }
});

// #4513: nothing on a page reads the Company's list before it is shown, and Connect asks it both of these.
// #4887: a part beside the row, which reads nothing itself, says when the list's answer has reached what both draw from, so
// Connect is pressed once and only then.
test('a row that offers Connect reads the Company\'s list itself, so its Connect knows a sign-in another Agent has', async () => {
 signInToApp.mockReset(); signInToApp.mockResolvedValue({ state: 'manual' });
 const asked: string[] = [];
 vi.stubGlobal('fetch', (url: string) => { asked.push(String(url)); return Promise.resolve(Response.json({ apps: [{ key: 'mixpanel', name: 'Mixpanel', mark: 'MP', state: 'connected',
  agents: ['ag-1', 'ag-2'].map(id => ({ id, name: id, connection: id, main: id === 'ag-1', own: true, state: id === 'ag-2' ? 'connected' : 'off' })) }] })); });
 const HeldList = () => <span data-testid="held-list">{useHeldApps({ company: 'co-reads', person: '' })?.map(app => app.key).join() ?? 'none'}</span>;
 try {
  const reading = await drawn({ company: 'co-reads' });
  expect(asked, 'a person who cannot connect reads nothing for it').toEqual([]);
  await reading.unmount();
  const screen = await render(<><div className="gw"><div className="details is-open"><ConnectedTools company="co-reads" agent="ag-1" owner tools={tools}/></div></div><HeldList/></>);
  await expect.element(screen.getByTestId('held-list')).toHaveTextContent('mixpanel');
  await screen.getByRole('button', { name: 'Connect' }).click();
  await vi.waitFor(() => expect(signInToApp).toHaveBeenCalledOnce());
  expect(signInToApp.mock.calls[0][0]).toMatchObject({ app: 'mixpanel', shared: true });
 } finally { vi.unstubAllGlobals(); }
});

// #4517: a server a person added is in no catalogue, so Connect says its sign-in kind as the Company's list has it.
test('Connect says the sign-in kind the Company\'s list has for the App', async () => {
 signInToApp.mockReset(); signInToApp.mockResolvedValue({ state: 'manual' });
 vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ apps: [{ key: 'own-docs', name: 'own-docs', mark: 'OD', source: 'custom', auth: 'header', state: 'off',
  agents: [{ id: 'ag-1', name: 'Mona', connection: 'cn-1', main: true, own: true, state: 'off' }] }] })));
 try {
  await readApps({ company: 'co-kind', person: '' }, { tests: false });
  const screen = await drawn({ owner: true, company: 'co-kind', tools: [{ ...tools[3], key: 'own-docs', name: 'own-docs' }] });
  await screen.getByRole('button', { name: 'Connect' }).click();
  await expect.poll(() => signInToApp.mock.calls[0]?.[0]).toMatchObject({ app: 'own-docs', auth: 'header' });
 } finally { vi.unstubAllGlobals(); }
});

// #458: once the Owner connects that app on its page in the sheet, the sheet's store changes and the row is read again.
test('after a handoff to the sheet, a connect there is read back into the row', async () => {
 signInToApp.mockReset(); signInToApp.mockResolvedValue({ state: 'manual' });
 let connected = false;
 vi.stubGlobal('fetch', (url: string) => Promise.resolve(new Response(JSON.stringify(url.includes('agent=')
  ? { tools: [{ ...tools[3], state: connected ? 'connected' : 'missing' }] }
  : { apps: [{ key: 'mixpanel', name: 'Mixpanel', mark: 'MP', state: connected ? 'connected' : 'off',
   agents: [{ id: 'ag-1', name: 'Mona', connection: 'cn-1', main: true, own: true, state: connected ? 'connected' : 'off' }] }] }), { status: 200 })));
 try {
  const screen = await drawn({ owner: true, company: 'co-handoff', tools: undefined });
  await screen.getByRole('button', { name: 'Connect' }).click();
  await expect.poll(() => signInToApp.mock.calls.length).toBe(1);
  // The sheet says the App is off for this Agent until the sign-in there ends: the row stays Connect, as it should.
  await appsChanged({ company: 'co-handoff', person: '' });
  await expect.element(screen.getByRole('button', { name: 'Connect' })).toBeVisible();
  connected = true;
  await appsChanged({ company: 'co-handoff', person: '' });
  await expect.element(screen.getByText('Connected')).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Connect' })).not.toBeInTheDocument();
 } finally { vi.unstubAllGlobals(); }
});

// #2482: an app row's state line sits under its description, never beside it, so the description keeps the row's width
// when the line is long and a button (Sign in) is at the row's end; at the panel's narrowest no word is broken. The
// section sits in `.dp-sections`, as in the details, so its side padding narrows the column as it does there, and the
// fixture sets Tailwind's `box-sizing: border-box` reset, which the app has and a bare component does not.
const n8n = 'Connect your n8n instance’s official server with browser OAuth.';
// Each word of an element's text laid out on one line only: a word split across lines has two or more boxes.
const brokenWords = (element: Element) => {
 const words: string[] = []; const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
 for (let node = walker.nextNode(); node; node = walker.nextNode()) for (const match of node.textContent!.matchAll(/\S+/g)) {
  const range = document.createRange(); range.setStart(node, match.index!); range.setEnd(node, match.index! + match[0].length);
  if (range.getClientRects().length > 1) words.push(match[0]);
 }
 return words;
};
for (const [width] of [[280], [340]] as const) test(`at ${width}px a waiting row draws its state line under a description of at most 3 lines, with no word broken`, async () => {
 const screen = await render(<AppsContext.Provider value={{ company: 'co-1', person: 'p-1', open: vi.fn() }}><>
  <style>{'*, ::before, ::after { box-sizing: border-box; }'}</style>
  <div className="gw"><div className="details is-open" style={{ width }}><div className="dp-sections"><ConnectedTools company="co-1" agent="ag-1" owner
   tools={[{ key: 'n8n-official', name: 'n8n official', mark: 'n8', state: 'waiting', use: n8n }]}/></div></div></div>
 </></AppsContext.Provider>);
 await expect.element(screen.getByRole('button', { name: 'Sign in to n8n official' })).toBeVisible();
 const row = screen.container.querySelector('.panel-card > .panel-row')!;
 const text = row.querySelector('.panel-row__text')!; const description = row.querySelector('.panel-row__d')!.getBoundingClientRect();
 const line = row.querySelector('.panel-row__meta--wait')!; const lineBox = line.getBoundingClientRect(); const button = row.querySelector('button')!;
 expect(line.parentElement, 'the state line is in the text column').toBe(text);
 expect(button.parentElement, 'the button is at the row\'s end').toBe(row);
 expect(Math.round(description.height / parseFloat(getComputedStyle(row.querySelector('.panel-row__d')!).lineHeight)), 'description lines').toBeLessThanOrEqual(3);
 expect(lineBox.top, 'the state line is below the description').toBeGreaterThanOrEqual(description.bottom - 0.5);
 expect(brokenWords(text), 'broken words').toEqual([]);
});

// #4843: a button at a row's end is taller than the name's line, so the name's line grows to it: the button covers neither
// the end of the description under it nor the line above the row.
for (const width of [280, 340, 390]) for (const [state, name] of [['waiting', 'Sign in to Canva'], ['missing', 'Connect']] as const) test(`at ${width}px the ${name} button of a row covers neither its description nor the line above it`, async () => {
 const screen = await render(<AppsContext.Provider value={{ company: 'co-1', person: 'p-1', open: vi.fn() }}><>
  <style>{'*, ::before, ::after { box-sizing: border-box; }'}</style>
  <div className="gw"><div className="details is-open" style={{ width }}><div className="dp-sections"><ConnectedTools company="co-1" agent="ag-1" owner
   tools={[tools[0], { ...tools[0], state, use: 'Create, search and manage designs, templates, folders and brand kits.' }]}/></div></div></div>
 </></AppsContext.Provider>);
 await expect.element(screen.getByRole('button', { name, exact: true })).toBeVisible();
 const row = screen.container.querySelectorAll('.panel-card > .panel-row')[1];
 const button = row.querySelector('button')!.getBoundingClientRect(); const description = row.querySelector('.panel-row__d')!;
 const range = document.createRange(); range.selectNodeContents(description);
 const first = range.getClientRects()[0];
 expect(first.right, 'the description runs under the button').toBeGreaterThan(button.left);
 expect(first.top, 'the description starts below the button').toBeGreaterThanOrEqual(button.bottom);
 expect(button.top, 'the button starts below the row\'s top line').toBeGreaterThan(row.getBoundingClientRect().top + parseFloat(getComputedStyle(row).borderTopWidth));
});

// #4883: on the Agent's Tools tab an App's name is a link, whose side padding is not to move the name off its description's edge.
for (const width of [280, 340, 390]) test(`at ${width}px an App's name that opens the App starts where its description starts`, async () => {
 const screen = await render(<>
  <style>{'*, ::before, ::after { box-sizing: border-box; }'}</style>
  <div className="gw"><div className="details is-open" style={{ width }}><div className="dp-sections"><ConnectedTools company="co-1" agent="ag-1" owner={false} slug="acme" canOpen tools={tools}/></div></div></div>
 </>);
 await expect.element(screen.getByRole('link', { name: 'Canva' })).toBeVisible();
 const left = (node: Element) => { const range = document.createRange(); range.selectNodeContents(node); return range.getClientRects()[0].left; };
 for (const row of screen.container.querySelectorAll('.panel-card > .panel-row'))
  expect(left(row.querySelector('.panel-row__t a bdi')!), 'the name starts off its description\'s edge').toBeCloseTo(left(row.querySelector('.panel-row__d')!), 1);
});

// #770: the list shows at once; each connected app reads "Checking…", in the row's waiting style, until its own test
// answers, and one slow test holds no other row. The last good list stays while a new read fails, and is read again.
test('a connected app reads Checking… until its own test answers, and the rest of the list does not wait for it', async () => {
 let answer: (response: Response) => void = () => {};
 const listed: AgentToolItem[] = [{ ...tools[0], state: 'checking' }, tools[1], { ...tools[2], key: 'klaviyo', state: 'checking' }];
 const fetch = vi.spyOn(window, 'fetch').mockImplementation(async input => {
  const url = String(input);
  if (url.includes('&test=canva')) return new Promise<Response>(resolve => { answer = resolve; });
  if (url.includes('&test=klaviyo')) return Response.json({ state: 'attention' });
  return Response.json({ tools: listed });
 });
 try {
  const screen = await drawn({ tools: undefined, agent: 'ag-checking' });
  await expect.poll(() => rows(screen).map(row => row[2])).toEqual(['Checking…', 'Turned off for it', 'Needs attention']);
  expect(screen.container.querySelector('.panel-row__meta--wait')?.textContent).toBe('Checking…');
  answer(Response.json({ state: 'connected' }));
  await expect.poll(() => rows(screen).map(row => row[2])).toEqual(['Connected', 'Turned off for it', 'Needs attention']);
 } finally { fetch.mockRestore(); }
});

// #4843: a test whose own request fails is no answer to wait for: the row says Couldn’t check, and the next read of the
// list asks the test again.
for (const [how, company, failed] of [['is answered 500', 'co-500', async () => new Response('{}', { status: 500 })], ['gets no answer', 'co-silent', async () => { throw new TypeError('Failed to fetch'); }]] as const) test(`an App whose test's request ${how} reads Couldn’t check, and the next read of the list asks it again`, async () => {
 let failing = true; const asked: string[] = [];
 const listed: AgentToolItem[] = [{ ...tools[0], state: 'checking' }, tools[1], { ...tools[2], state: 'checking' }];
 const fetch = vi.spyOn(window, 'fetch').mockImplementation(async input => {
  const url = new URL(String(input), 'http://gtm.test');
  const app = url.searchParams.get('test');
  if (app) { asked.push(app); return app === 'canva' && failing ? failed() : Response.json({ state: 'connected' }); }
  if (url.searchParams.has('agent')) return Response.json({ tools: listed });
  // The Company's list names an App this Agent's list lacks, so the Agent's list is read again (#2697).
  return Response.json({ apps: [{ key: 'own-docs', name: 'own-docs', mark: 'OD', state: 'connected',
   agents: [{ id: 'ag-1', name: 'Mona', connection: 'c-1', main: true, own: true, state: 'connected' }] }] });
 });
 try {
  const screen = await drawn({ tools: undefined, company });
  await expect.poll(() => rows(screen).map(row => row[2])).toEqual(['Couldn’t check', 'Turned off for it', 'Connected']);
  expect(screen.container.textContent).not.toContain('Checking…');
  expect(asked, 'the failed test is not asked in a loop').toEqual(['canva', 'klaviyo']);
  failing = false;
  await readApps({ company, person: '' }, { tests: false });
  await expect.poll(() => rows(screen).map(row => row[2])).toEqual(['Connected', 'Turned off for it', 'Connected']);
  expect(asked, 'the next read asks it once more, and no App that answered').toEqual(['canva', 'klaviyo', 'canva']);
 } finally { fetch.mockRestore(); }
});

// #4835: a chat's details ask no App's test (#3892), so an App no test answered shows its name and description with no
// state line; a state the list already knows is still drawn, and Manage works on both.
for (const width of [280, 340, 390]) test(`at ${width}px a part that asks no test draws no Checking…, keeps the states it knows and the rows' layout`, async () => {
 const listed: AgentToolItem[] = [{ ...tools[0], state: 'checking' }, { key: 'custom-one', name: 'Custom one', mark: 'Cu', state: 'checking', use: 'A server a person added.' },
  { ...tools[0], key: 'known', name: 'Known', state: 'connected' }, tools[1], tools[2], { ...tools[0], key: 'waits', name: 'Waits', state: 'waiting' }, { ...tools[0], key: 'unchecked', name: 'Unchecked', state: 'unchecked' }, tools[3]];
 const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => Response.json({ tools: listed }));
 try {
  const screen = await render(<div className="gw"><div className="details is-open" style={{ width }}><div className="dp-sections">
   <ConnectedTools company="co-1" agent={`ag-no-test-${width}`} owner tests={false}/></div></div></div>);
  const states = [undefined, undefined, 'Connected', 'Turned off for it', 'Needs attention', 'Waits for a sign-in', 'Couldn’t check', 'Connect'];
  await expect.poll(() => rows(screen).map(row => row[2])).toEqual(states);
  expect(screen.container.textContent).not.toContain('Checking…');
  expect(rows(screen).slice(0, 2).map(row => row.slice(0, 2)), 'the name and description stay').toEqual([['Canva', tools[0].use], ['Custom one', 'A server a person added.']]);
  // A row with no state line keeps its tile and its text column where the other rows have theirs.
  const drawnRows = [...screen.container.querySelectorAll('.panel-card > .panel-row')];
  const place = (row: Element, part: string) => { const box = row.querySelector(part)!.getBoundingClientRect(); return [box.left, box.width]; };
  for (const part of ['.tool-tile', '.panel-row__text']) expect(place(drawnRows[0], part), part).toEqual(place(drawnRows[2], part));
  expect(drawnRows[0].getBoundingClientRect().height, 'no empty line is left').toBeLessThan(drawnRows[2].getBoundingClientRect().height);
  expect(drawnRows[1].getBoundingClientRect().height, 'the row keeps its least height').toBeGreaterThanOrEqual(48);
  await screen.getByRole('button', { name: 'Manage' }).click();
  expect(rows(screen).map(row => row[2])).toEqual([...Array(7).fill('Disconnect'), 'Connect']);
  await screen.getByRole('button', { name: 'Done' }).click();
  expect(rows(screen).map(row => row[2])).toEqual(states);
  expect(fetch.mock.calls.map(call => String(call[0])).filter(url => url.includes('test=')), 'no test is asked').toEqual([]);
 } finally { fetch.mockRestore(); }
});

test('after one good read, a read that fails keeps the last good list and is tried again without a reload', async () => {
 let failing = false;
 const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => failing ? new Response('{}', { status: 503 }) : Response.json({ tools }));
 try {
  const first = await drawn({ tools: undefined, agent: 'ag-kept' });
  await expect.poll(() => rows(first).length).toBe(4);
  await first.unmount();
  failing = true;
  const again = await drawn({ tools: undefined, agent: 'ag-kept' });
  expect(rows(again).length, 'the last good list, at once').toBe(4);
  await expect.poll(() => fetch.mock.calls.length, { timeout: 5000 }).toBeGreaterThan(2);
  expect(again.container.textContent).not.toContain('can’t be read');
  expect(rows(again).length).toBe(4);
 } finally { fetch.mockRestore(); }
});


// #5042: a read never answered (a phone changed network, a computer slept) left the section on its loading lines, or an App in
// it on "Checking…", for good.
/** Each read of the section, answered when the test says, whatever became of it. */
const unanswered = () => {
 const reads: { url: string, signal?: AbortSignal | null, answer: (response: Response) => void }[] = [];
 const fetch = vi.spyOn(window, 'fetch').mockImplementation((input, init) => new Promise<Response>(answer => { reads.push({ url: String(input), signal: init?.signal, answer }); }));
 return { reads, restore: () => fetch.mockRestore() };
};

test('a list that is never answered is given up on at its limit and asked again, and the first one\'s late answer changes nothing', async () => {
 const { reads, restore } = unanswered(); fakeClock();
 try {
  const screen = await drawn({ tools: undefined, agent: 'ag-silent-list' });
  await vi.advanceTimersByTimeAsync(10);
  expect(reads).toHaveLength(1);
  // A slow Engine's answer is still waited for.
  await vi.advanceTimersByTimeAsync(55_000);
  expect(reads[0].signal?.aborted).toBe(false);
  expect(screen.container.textContent).not.toContain('can’t be read');
  await vi.advanceTimersByTimeAsync(5000);
  await untilDrawn(() => !!screen.container.textContent?.includes('The apps can’t be read right now.'), 'the list that could not be read');
  expect(reads[0].signal?.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(2010);
  expect(reads).toHaveLength(2);
  reads[1].answer(Response.json({ tools }));
  await untilDrawn(() => rows(screen).length === 4, 'the second read\'s list');
  reads[0].answer(Response.json({ tools: [] }));
  for (let task = 0; task < 5; task++) await nextTask();
  expect(rows(screen)).toHaveLength(4);
  await screen.unmount();
 } finally { restore(); }
});

test('an App whose test is never answered stops reading Checking… at its limit, and the other rows do not wait for it', async () => {
 const { reads, restore } = unanswered(); fakeClock();
 try {
  const screen = await drawn({ tools: undefined, agent: 'ag-silent-test' });
  const states = () => rows(screen).map(row => row[2]).join();
  await vi.advanceTimersByTimeAsync(10);
  reads[0].answer(Response.json({ tools: [{ ...tools[0], state: 'checking' }, { ...tools[2], state: 'checking' }] }));
  await untilDrawn(() => reads.length === 3, 'the two tests');
  // A slow App's answer is still taken.
  await vi.advanceTimersByTimeAsync(55_000);
  expect(states()).toBe('Checking…,Checking…');
  reads.find(read => read.url.includes('&test=klaviyo'))!.answer(Response.json({ state: 'connected' }));
  await untilDrawn(() => states() === 'Checking…,Connected', 'the App that answered');
  await vi.advanceTimersByTimeAsync(5000);
  await untilDrawn(() => states() === 'Couldn’t check,Connected', 'the App whose test was given up on');
  expect(reads.find(read => read.url.includes('&test=canva'))!.signal?.aborted).toBe(true);
  await screen.unmount();
 } finally { restore(); }
});
