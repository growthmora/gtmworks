import { afterEach, beforeEach, expect, test, vi, type Mock } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { AppsList, AppDetail, type AppItem, type AppsPlace } from '@/app/settings-apps-client';
import en from '@/lib/messages/apps.en.json';
import { apps, appSearchWords, mergedState, type AppAgent } from '@/lib/app-catalogue.mjs';
import { repository } from '../../lib/repository.mjs';

// Every address the page reads afresh, in order: a replace's own, and the address shown for each router.refresh().
const readAfresh: string[] = [];
const replace = vi.fn<(href: string) => void>(href => { readAfresh.push(href); }), refresh = vi.fn(() => { readAfresh.push(`${location.pathname}${location.search}${location.hash}`); });
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh, push: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'> & { replace?: boolean }) => <a {...Object.fromEntries(Object.entries(props).filter(([name]) => name !== 'replace'))}/> }));
vi.mock('@/app/toast', () => ({ toast }));
// #3063, #3812: Settings are a page of the Company's frame at their own address; a change draws the page again where it is
// (router.refresh()), and a move to another address is a replace there. The test page stands at Settings › Apps.
const testPage = `${location.pathname}${location.search}`;
beforeEach(() => { history.replaceState(null, '', '/c/pq-learning/settings?section=apps'); });
afterEach(async () => {
 history.replaceState(null, '', testPage);
 await new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)));
 readAfresh.length = 0; replace.mockClear(); refresh.mockClear(); toast.mockReset(); vi.unstubAllGlobals();
});
const here = () => `${location.pathname}${location.search}${location.hash}`;
// Each address read afresh, in order.
const asked = () => [...readAfresh];
const redrawn = () => asked().filter(href => href === here()).length;
const moved = (href: string) => [href];

const text: Record<string, string> = en;
// Lead keeps the Company's profile, Writer has its own, Helper has not moved and shares Lead's.
const [lead, writer, helper] = ['3a000000-0000-0000-0000-000000000011', '3a000000-0000-0000-0000-000000000021', '3a000000-0000-0000-0000-000000000041'];
const agent = (id: string, name: string, own: boolean, state: AppAgent['state']): AppAgent => ({ id, name, connection: id === writer ? 'f0000000-0000-0000-0000-000000000021' : 'f0000000-0000-0000-0000-000000000011', main: id === lead, own, state });
const states: Record<string, [AppAgent['state'], AppAgent['state']]> = { klaviyo: ['connected', 'off'], notion: ['attention', 'off'] };
const items: AppItem[] = apps.map(app => {
  const [mine, writers] = states[app.key] ?? ['off', 'off'];
  const agents = [agent(lead, 'Lead', true, mine), agent(writer, 'Writer', true, writers), agent(helper, 'Helper', false, mine)];
  return { key: app.key, name: app.name, mark: app.mark, category: app.category, source: app.source, ...(app.url ? { url: app.url } : {}), ...(app.auth ? { auth: app.auth } : {}), ...(app.care ? { care: app.care } : {}), ...(app.preset ? { preset: app.preset } : {}), ...(app.docs ? { docs: app.docs } : {}), state: mergedState(agents), agents,
    use: text[`use.${app.key}`], can: text[`can.${app.key}`] ?? text['can.app'], words: [app.name, ...[en].flatMap(words => [`use.${app.key}`, `alias.${app.key}`].map(key => (words as Record<string, string>)[key]))].join(' ') };
});
const item = (key: string) => items.find(entry => entry.key === key)!;
const settings: AppsPlace = { kind: 'address', slug: 'pq-learning' };
const company = '10000000-0000-0000-0000-000000000001';
// The answers /api/company-apps gives to the Owner's steps, in order, and every step sent to it; the apps read again
// for the sidebar's count (a GET) are answered apart and counted in `reads`.
let reads = 0;
function answers(...bodies: [number, object][]) {
  const sent: Record<string, string>[] = [];
  reads = 0;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (!init?.body && url.endsWith('&kept=1')) return Promise.resolve(new Response(JSON.stringify({ kept: false }), { status: 200 }));
    // An app's page reads who added it (#2519): that read is not the list's.
    if (!init?.body && url.includes('&history=')) return Promise.resolve(new Response(JSON.stringify({ history: { added: null, connected: null } }), { status: 200 }));
    if (!init?.body) { reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 })); }
    sent.push(JSON.parse(String(init.body))); const [status, body] = bodies.shift() ?? [200, { status: 'waiting' }]; return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  return sent;
}

test('the list groups connected apps, apps waiting for the Owner and the rest apart, and searches by an app\'s use line', async () => {
  const screen = await render(<AppsList company={company} place={settings} owner items={items} text={text}/>);
  // #1362, #4458: "Connected" counts the connected apps only; the one needing attention is counted under its own group.
  await expect.element(screen.getByRole('heading', { name: 'Connected 1' })).toBeVisible();
  await expect.element(screen.getByRole('heading', { name: 'Waiting for you 1' })).toBeVisible();
  // #2513: "Connected" holds only the app that works; the one needing attention waits for the Owner under its own group.
  const on = screen.getByRole('region', { name: /^Connected/ });
  expect(on.getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Klaviyo']);
  const waits = screen.getByRole('region', { name: /^Waiting for you/ });
  expect(waits.getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Notion']);
  await expect.element(screen.getByRole('link', { name: 'Manage Klaviyo' })).toHaveAttribute('href', '/c/pq-learning/settings?section=apps&app=klaviyo');
  await expect.element(screen.getByRole('link', { name: 'Reconnect Notion' })).toBeVisible();
  await expect.element(screen.getByRole('link', { name: 'Connect Canva' })).toBeVisible();
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('pages and databases');
  expect(screen.getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Notion']);
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('zzz');
  await expect.element(screen.getByText('No app matches “zzz”')).toBeVisible();
  await screen.getByRole('button', { name: 'Clear search' }).click();
  await screen.getByRole('button', { name: /^Analytics/ }).click();
  expect(screen.getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Amplitude', 'Better Stack', 'Datadog', 'Grafana', 'Mixpanel', 'Plaid', 'Sentry', 'Twelve Data', 'Semrush', 'Ahrefs', 'Supermetrics', 'Similarweb', 'Hootsuite listening', 'Google Analytics']);
});

// #3427: the shared search, sort and filter bar: the apps connected first in their groups or by name in one list, and
// filtered to the apps connected or not; nothing left says so with one way back.
test('the Apps list sorts by name or connected first, and filters to the apps connected or not', async () => {
  const screen = await render(<AppsList company={company} place={settings} owner items={items} text={text}/>);
  const names = () => screen.getByRole('heading', { level: 5 }).elements().map(element => element.textContent);
  await expect.element(screen.getByRole('button', { name: 'Sort: Connected first' })).toBeVisible();
  expect(names().slice(0, 2)).toEqual(['Klaviyo', 'Notion']);
  await screen.getByRole('button', { name: 'Filter: All' }).click();
  await screen.getByRole('menuitemradio', { name: 'Connected', exact: true }).click();
  await expect.poll(names).toEqual(['Klaviyo']);
  await expect.element(screen.getByRole('status').filter({ hasText: 'shown' })).toHaveTextContent(`1 of ${items.length} shown`);
  await screen.getByRole('button', { name: 'Filter: Connected' }).click();
  await screen.getByRole('menuitemradio', { name: 'Not connected' }).click();
  await expect.poll(() => names().includes('Klaviyo')).toBe(false);
  expect(names()).toContain('Notion');
  await screen.getByRole('button', { name: 'Sort: Connected first' }).click();
  await screen.getByRole('menuitemradio', { name: 'Name' }).click();
  await expect.poll(names).toEqual(items.filter(entry => entry.key !== 'klaviyo').map(entry => entry.name).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })));
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('klaviyo');
  await expect.element(screen.getByText('No app matches “klaviyo”')).toBeVisible();
  await screen.getByRole('button', { name: 'Clear search' }).click();
  await expect.poll(() => names().length).toBe(items.length);
});

// #2515: a search no App answers says what else reaches the service. The Skills come from GET /api/settings-parts
// (appSkills), asked only once the search is empty, and nothing of them is kept by the screen.
const workspace = 'Gmail, Calendar, Drive, Docs, Sheets via gws CLI or Python';
function skillsRead(agents: { id: string, name: string, skills: { name: string, description: string, shared?: boolean }[] | null }[], asked: string[] = []) {
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url);
    if (url.includes('&kept=1')) return Promise.resolve(new Response(JSON.stringify({ kept: false }), { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify({ data: { state: 'found', agents }, readAt: 1 }), { status: 200 }));
  });
  return asked;
}
const googleSkill = [{ name: 'google-workspace', description: workspace, shared: false }];

// #2706: an Administrator's "Add your own tool" sits beside the search, so the form is one press away however long the
// list; a Member who is not one has none. Its card stays at the list's end.
test('an Administrator has "Add your own tool" beside the search, opening the own-tool form', async () => {
  const screen = await render(<AppsList company="10000000-0000-0000-0000-0000000000a4" place={settings} owner items={items} text={text}/>);
  const button = screen.getByRole('link', { name: 'Add your own tool' });
  await expect.element(button).toHaveAttribute('href', '/c/pq-learning/settings?section=apps&app=own');
  expect(button.element().closest('.apps-head')).not.toBeNull();
  expect(button.element().parentElement?.querySelector('#apps-q')).not.toBeNull();
  await expect.element(screen.getByRole('link', { name: /Your own tool \(MCP\)/ })).toBeInTheDocument();
});

test('a Member who is not an Administrator has no "Add your own tool" beside the search', async () => {
  const member = await render(<AppsList company="10000000-0000-0000-0000-0000000000a4" place={settings} owner={false} items={items} text={text}/>);
  await expect.element(member.getByRole('searchbox', { name: 'Search apps' })).toBeVisible();
  expect(member.getByRole('link', { name: 'Add your own tool' }).elements()).toHaveLength(0);
});

test('an empty search lists the Skills that reach it with their Agents, and offers Your own tool (MCP)', async () => {
  const asked = skillsRead([{ id: lead, name: 'Lead', skills: googleSkill }, { id: writer, name: 'Writer', skills: googleSkill }, { id: helper, name: 'Helper', skills: [] }]);
  const screen = await render(<AppsList company="10000000-0000-0000-0000-0000000000a1" place={settings} owner items={items} text={text}/>);
  expect(asked).toEqual([]);
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('gmail');
  await expect.element(screen.getByText('No app matches “gmail”')).toBeVisible();
  await expect.element(screen.getByText(text.reachSkills)).toBeVisible();
  await expect.element(screen.getByText('google-workspace')).toBeVisible();
  await expect.element(screen.getByText(workspace)).toBeVisible();
  await expect.element(screen.getByRole('link', { name: 'Lead' })).toHaveAttribute('href', `/c/pq-learning/agents/${lead}/learning#set-h-skills`);
  await expect.element(screen.getByRole('link', { name: 'google-workspace' })).toHaveAttribute('href', `/c/pq-learning/agents/${lead}/learning#set-h-skills`);
  await expect.element(screen.getByRole('link', { name: 'Writer' })).toHaveAttribute('href', `/c/pq-learning/agents/${writer}/learning#set-h-skills`);
  expect(screen.getByRole('link', { name: 'Helper' }).elements()).toHaveLength(0);
  await expect.element(screen.getByText(text.reachOwn, { exact: false })).toBeVisible();
  // The empty answer's own way on, beside the header's (#2706): both open the same form.
  await expect.element(screen.getByRole('link', { name: 'Add your own tool' }).nth(1)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Add your own tool' }).elements().map(link => [link.id, link.getAttribute('href')])).toEqual([['apps-own', '/c/pq-learning/settings?section=apps&app=own'], ['apps-reach-own', '/c/pq-learning/settings?section=apps&app=own']]);
  expect(screen.getByText(text.reachNothing).elements()).toHaveLength(0);
  expect(asked.every(url => url.startsWith('/api/settings-parts?') && url.includes('part=appSkills'))).toBe(true);
});

test('a search no App and no Skill answers says nothing reaches it today, and still offers Your own tool (MCP)', async () => {
  skillsRead([{ id: lead, name: 'Lead', skills: googleSkill }]);
  const screen = await render(<AppsList company="10000000-0000-0000-0000-0000000000a2" place={settings} owner items={items} text={text}/>);
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('zzz');
  await expect.element(screen.getByText(text.reachNothing)).toBeVisible();
  await expect.element(screen.getByRole('link', { name: 'Add your own tool' }).nth(1)).toHaveAttribute('id', 'apps-reach-own');
  expect(screen.getByText('google-workspace').elements()).toHaveLength(0);
});

test('a Member who is not the Owner is told an Administrator adds it, with no button; an Agent that cannot be read never makes nothing reach it', async () => {
  skillsRead([{ id: lead, name: 'Lead', skills: googleSkill }, { id: writer, name: 'Writer', skills: null }]);
  const screen = await render(<AppsList company="10000000-0000-0000-0000-0000000000a3" place={settings} owner={false} items={items} text={text}/>);
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('zzz');
  await expect.element(screen.getByText(text.reachUnread)).toBeVisible();
  expect(screen.getByText(text.reachNothing).elements()).toHaveLength(0);
  await expect.element(screen.getByText(text.reachOwnAsk)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Add your own tool' }).elements()).toHaveLength(0);
});

// Every card says what the App reaches (#4458): in two or three words to an Administrator, whose App page holds the whole
// warning, and in full to a Member, who has no button to that page.
test('"ads" finds the two ad apps, and each warns that it spends money (#3236)', async () => {
  const screen = await render(<AppsList company={company} place={settings} owner items={items.map(entry => ({ ...entry, words: appSearchWords({ name: entry.name, style: entry.key, category: entry.category }, [en]) }))} text={text}/>);
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('ads');
  expect(screen.getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Meta Ads', 'TikTok Ads']);
  expect(screen.getByText(text.careMoneyShort).elements()).toHaveLength(2);
  await screen.unmount();
  for (const key of ['meta-ads', 'tiktok-ads']) {
    const page = await render(<AppDetail place={settings} company="c-1" owner item={item(key)} text={text} failed={false}/>);
    await expect.element(page.getByText(text.careMoney)).toBeVisible();
    await page.unmount();
  }
  const member = await render(<AppsList company={company} place={settings} owner={false} items={items} text={text}/>);
  await expect.element(member.getByRole('article', { name: 'TikTok Ads' }).getByText(text.careMoney)).toBeVisible();
});

test('a shared Skill links to the Skills page, and its Agents are not links', async () => {
  const shared = [{ name: 'company-knowledge', description: 'What the whole team shares.', shared: true }];
  skillsRead([{ id: lead, name: 'Lead', skills: shared }, { id: writer, name: 'Writer', skills: shared }]);
  const screen = await render(<AppsList company="10000000-0000-0000-0000-0000000000a5" place={settings} owner items={items} text={text}/>);
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('team shares');
  await expect.element(screen.getByRole('link', { name: 'company-knowledge' })).toHaveAttribute('href', '/c/pq-learning/skills');
  await expect.element(screen.getByText('Writer')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Writer' }).elements()).toHaveLength(0);
});

test('an App hidden by the open category is not a search no App answers: no Skills are offered', async () => {
  const asked = skillsRead([{ id: lead, name: 'Lead', skills: googleSkill }]);
  const screen = await render(<AppsList company="10000000-0000-0000-0000-0000000000a6" place={settings} owner items={items} text={text}/>);
  const other = (['ads', 'content', 'communication', 'analytics', 'sales'] as const).find(kind => kind !== item('klaviyo').category && items.some(entry => entry.category === kind))!;
  await screen.getByRole('button', { name: new RegExp(`^${text[`category.${other}`]}`) }).click();
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('klaviyo');
  await expect.element(screen.getByText('No app matches “klaviyo”')).toBeVisible();
  expect(document.getElementById('apps-reach')).toBeNull();
  expect(asked).toEqual([]);
});

test('a read that failed after a good one says the Skills cannot be read, not that nothing reaches it', async () => {
  skillsRead([{ id: lead, name: 'Lead', skills: googleSkill }]);
  const screen = await render(<AppsList company="10000000-0000-0000-0000-0000000000a7" place={settings} owner items={items} text={text}/>);
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('zzz');
  await expect.element(screen.getByText(text.reachNothing)).toBeVisible();
  await screen.getByRole('button', { name: 'Clear search' }).click();
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 502 })));
  await screen.getByRole('searchbox', { name: 'Search apps' }).fill('qqq');
  await expect.element(screen.getByText(text.reachUnread)).toBeVisible();
});

test('a Member who is not the Owner reads the states with no button', async () => {
  const screen = await render(<AppsList company={company} place={settings} owner={false} items={items} text={text}/>);
  // Who may connect is a limit, not help (#4458): it is read with nothing to press.
  await expect.element(screen.getByText(text.subOther)).toBeVisible();
  expect(screen.getByRole('button', { name: /^More about / }).elements()).toHaveLength(0);
  expect(screen.getByRole('link').elements()).toHaveLength(0);
});

test('Connect opens the vendor\'s window at the click, points it at the sign-in page and follows it until connected', async () => {
  const opened = { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() };
  const open = vi.fn(() => opened);
  vi.stubGlobal('open', open);
  const sent = answers([200, { url: 'https://auth.canva.example/authorize?state=s' }], [200, { status: 'waiting' }], [200, { status: 'connected' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
  await expect.element(screen.getByRole('heading', { name: 'Connect Canva' })).toBeVisible();
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  expect(open).toHaveBeenCalledWith('about:blank', '_blank');
  await expect.poll(() => opened.location.href).toBe('https://auth.canva.example/authorize?state=s');
  expect(opened.opener).toBeNull();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Finish signing in to Canva in its window.');
  await expect.poll(() => redrawn(), { timeout: 8000 }).toBe(1);
  // The read follows the web process's kept list, which is asked for first (#2498).
  await expect.poll(() => reads, { message: 'the sidebar\'s count is read again too' }).toBe(1);
  expect(sent.map(body => body.action)).toEqual(['connect', 'poll', 'poll']);
  expect(sent.every(body => body.company === 'c-1' && body.app === 'canva' && body.agent === lead)).toBe(true);
  expect(toast.mock.calls).toEqual([['Canva connected · Lead']]);
});

// A phone back from the vendor's window, or the pages switching to a new release: the sign-in goes on at the vendor, so the page
// goes on following it, where it said "The engine didn't answer" of one that then connected.
test('one lost ask about a sign-in ends nothing on the page: it goes on being followed until it is connected', async () => {
  const opened = { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('open', vi.fn(() => opened));
  const sent = answers([200, { url: 'https://auth.canva.example/authorize?state=s' }], [503, { error: 'appsFailed' }], [200, { status: 'connected' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.poll(() => sent.length, { timeout: 8000 }).toBe(2);
  await expect.element(screen.getByRole('status')).toHaveTextContent('Finish signing in to Canva in its window.');
  expect(screen.getByRole('alert').elements().filter(alert => alert.textContent)).toHaveLength(0);
  await expect.poll(() => toast.mock.calls, { timeout: 8000 }).toEqual([['Canva connected · Lead']]);
  expect(opened.close.mock.calls.length).toBe(0);
});

test('a refused connect closes the window it opened and says why, in the reader\'s words', async () => {
  const opened = { opener: {}, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('open', vi.fn(() => opened));
  answers([409, { error: 'appsBusy' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text['error.appsBusy']);
  expect((opened.close as Mock).mock.calls.length).toBe(1);
});

test('Cancel of a sign-in and the Disconnect question keep the keyboard on the control drawn in their place', async () => {
 vi.stubGlobal('open', vi.fn(() => ({ opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() })));
 answers([200, { url: 'https://auth.canva.example/a' }], [200, { status: 'cancelled' }]);
 const press = async (name: string) => { (document.querySelector<HTMLElement>(name)!).focus(); await userEvent.keyboard('{Enter}'); };
 const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
 await screen.getByRole('button', { name: 'Connect', exact: true }).click();
 await expect.poll(() => document.querySelector('#app-wait-cancel:not([disabled])')).not.toBeNull();
 await press('#app-wait-cancel');
 await expect.poll(() => document.querySelector('#app-wait-cancel')).toBeNull();
 await expect.poll(() => document.activeElement?.id).toBe('app-connect');
 await screen.unmount();
 await render(<AppDetail place={settings} company="c-1" owner item={item('klaviyo')} text={text} failed={false}/>);
 await press('#app-off');
 await expect.poll(() => document.activeElement?.id).toBe('app-off-cancel');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => document.activeElement?.id).toBe('app-off');
});

// #4791: a browser lets no page close the window once it shows the vendor, so the person is told it is theirs to close.
test('Cancel says the sign-in was cancelled and names its window, leaves that window alone, and the page is ready for a new sign-in', async () => {
  const opened = [0, 1].map(() => ({ opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() }));
  const windows = [...opened];
  vi.stubGlobal('open', vi.fn(() => windows.shift()));
  const sent = answers([200, { url: 'https://auth.canva.example/a' }], [200, { status: 'cancelled' }], [200, { url: 'https://auth.canva.example/b' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Finish signing in to Canva in its window.');
  await screen.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => toast.mock.calls).toEqual([['The sign-in to Canva was cancelled. You can close its window.', { icon: 'x' }]]);
  await expect.element(screen.getByRole('status')).not.toBeInTheDocument();
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.poll(() => opened[1].location.href).toBe('https://auth.canva.example/b');
  expect(sent.filter(body => body.action !== 'poll').map(body => body.action)).toEqual(['connect', 'cancel', 'connect']);
  expect(opened[0].close).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledTimes(1);
  // The second sign-in is still followed: leaving the page cancels it here, not in the next test.
  await screen.unmount();
});

test('Cancel says what the server answers: connected of a sign-in that had just finished, and the failure when it could not be cancelled', async () => {
  vi.stubGlobal('open', vi.fn(() => ({ opener: {}, location: { href: 'about:blank' }, close: vi.fn() })));
  answers([200, { url: 'https://auth.canva.example/a' }], [200, { status: 'connected' }], [200, { status: 'connected', agents: [writer] }], [200, { url: 'https://auth.canva.example/b' }], [503, { error: 'appsFailed' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await screen.getByRole('button', { name: 'Cancel' }).click();
  // The Agents named are the Engine's, not the ones picked here: another tab signed in for Writer.
  await expect.poll(() => toast.mock.calls).toEqual([['Canva connected · Writer']]);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await screen.getByRole('button', { name: 'Cancel' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text['error.appsFailed']);
  expect(toast).toHaveBeenCalledTimes(1);
  await expect.element(screen.getByRole('button', { name: 'Connect', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
});

test('leaving the page while Cancel is being answered cancels once and says so once', async () => {
  vi.stubGlobal('open', vi.fn(() => ({ opener: {}, location: { href: 'about:blank' }, close: vi.fn() })));
  let answer: (response: Response) => void = () => {}; const cancels: unknown[] = [];
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
    const action = init?.body ? JSON.parse(String(init.body)).action : '';
    if (action === 'cancel') { cancels.push(action); return new Promise<Response>(resolve => { answer = resolve; }); }
    return Promise.resolve(new Response(JSON.stringify(action === 'connect' ? { url: 'https://auth.canva.example/a' } : action ? { status: 'waiting' } : { apps: items, history: { added: null, connected: null } }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await screen.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => cancels.length).toBe(1);
  await screen.unmount();
  answer(new Response(JSON.stringify({ status: 'cancelled' }), { status: 200 }));
  await expect.poll(() => toast.mock.calls).toEqual([['The sign-in to Canva was cancelled. You can close its window.', { icon: 'x' }]]);
  expect(cancels).toHaveLength(1);
});

test('Disconnect asks first, naming the Agents that lose it, then turns the app off for every one and returns to the list', async () => {
  const sent = answers([200, { status: 'off' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('klaviyo')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Disconnect Klaviyo' }).click();
  await expect.element(screen.getByText('Disconnect Klaviyo? Lead can’t use it until you connect it again.')).toBeVisible();
  expect(sent).toEqual([]);
  await screen.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect.poll(() => asked()).toEqual(moved('/c/pq-learning/settings?section=apps'));
  expect(sent).toEqual([{ company: 'c-1', app: 'klaviyo', action: 'disconnect' }]);
  expect(toast.mock.calls).toEqual([['Klaviyo disconnected', { icon: 'x' }]]);
  expect(reads).toBe(1);
});

test('a connected app\'s card shows the faces of the Agents that use it', async () => {
  const screen = await render(<AppsList company={company} place={settings} owner items={items} text={text}/>);
  const card = screen.getByRole('article', { name: 'Klaviyo' });
  expect(card.element().querySelector('.app__state .fstack')?.getAttribute('aria-hidden')).toBe('true');
  expect([...card.element().querySelectorAll<HTMLElement>('.fstack .face')].map(face => face.dataset.agent)).toEqual([lead, helper]);
  expect(screen.getByRole('article', { name: 'Notion' }).element().querySelector('.fstack')).toBeNull();
});

test('who uses it: one row per Agent with its own state, and a switch only where the Owner can turn it on or off for that Agent alone', async () => {
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('klaviyo')} text={text} failed={false}/>);
  const rows = screen.getByRole('region', { name: 'Who uses it' }).getByRole('listitem');
  expect(rows.elements().map(row => row.querySelector('.panel-row__text')?.textContent)).toEqual(['Lead', 'Writer', 'HelperUses Lead’s apps until it has its own space']);
  await expect.element(screen.getByRole('switch', { name: 'Lead' })).toHaveAttribute('aria-checked', 'true');
  await expect.element(screen.getByRole('switch', { name: 'Writer' })).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByRole('switch').elements()).toHaveLength(2);
  await expect.element(screen.getByRole('link', { name: 'Done' })).toBeVisible();
  const member = await render(<AppDetail place={settings} company="c-1" owner={false} item={item('notion')} text={text} failed={false}/>);
  // With no switch to read, the list names only the Agents that use it (#4458): Writer has it off.
  expect([...member.container.querySelectorAll('.panel-row__t')].map(name => name.textContent)).toEqual(['Lead', 'Helper']);
  expect(member.container.querySelectorAll('[role="switch"], .panel-row button')).toHaveLength(0);
});

// #4458: what many Agents of a list share is said once above them, whatever their number.
test('Agents that share another\'s apps, or cannot be read, stand under one line that says it once', async () => {
  const many = Array.from({ length: 15 }, (_, at) => agent(`share-${at}`, `Sharer ${at}`, false, 'connected'));
  const unread = ['u1', 'u2'].map(id => agent(id, `Unread ${id}`, true, null));
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={{ ...item('klaviyo'), agents: [...item('klaviyo').agents.slice(0, 2), ...unread, ...many] }} text={text} failed={false}/>);
  await expect.element(screen.getByRole('list', { name: 'These use Lead’s apps until they have their own space:' })).toBeVisible();
  expect(screen.getByRole('list', { name: 'These use Lead’s apps until they have their own space:' }).getByRole('listitem').elements()).toHaveLength(15);
  expect(screen.getByRole('list', { name: text.agentsUnread }).getByRole('listitem').elements()).toHaveLength(2);
  expect(screen.container.querySelectorAll('.panel-row__d')).toHaveLength(0);
  expect(screen.getByRole('switch').elements()).toHaveLength(2);
});

test('sorted by name, Apps that all share a state say it once in the heading, and a connected one never stands under All unsaid', async () => {
  const set = (states: Record<string, AppAgent['state']>) => items.filter(entry => entry.key in states).map(entry => ({ ...entry, state: states[entry.key], agents: entry.agents.map(each => ({ ...each, state: states[entry.key] })) } as AppItem));
  const screen = await render(<AppsList company={company} place={settings} owner items={set({ notion: 'waiting', canva: 'waiting' })} text={text}/>);
  await screen.getByRole('button', { name: 'Sort: Connected first' }).click();
  await screen.getByRole('menuitemradio', { name: 'Name' }).click();
  await expect.element(screen.getByRole('heading', { name: 'Waits for a sign-in 2' })).toBeVisible();
  expect(screen.container.querySelectorAll('.app__state')).toHaveLength(0);
  await screen.rerender(<AppsList company={company} place={settings} owner items={set({ notion: 'connected', canva: 'connected' })} text={text}/>);
  await expect.element(screen.getByRole('heading', { name: 'Connected 2' })).toBeVisible();
  // No number while one of them is still checked, as in the groups (#2513); "All" is not a claim, so it keeps its own.
  await screen.rerender(<AppsList company={company} place={settings} owner items={set({ notion: 'connected', canva: 'checking' })} text={text}/>);
  await expect.element(screen.getByRole('heading', { name: 'Connected', exact: true })).toBeVisible();
  await screen.rerender(<AppsList company={company} place={settings} owner items={set({ notion: 'connected', canva: 'checking', gamma: 'waiting' })} text={text}/>);
  await expect.element(screen.getByRole('heading', { name: 'All 3' })).toBeVisible();
  await screen.rerender(<AppsList company={company} place={settings} owner items={set({ notion: 'connected', canva: 'off' })} text={text}/>);
  await expect.element(screen.getByRole('article', { name: 'Notion' }).getByText('Connected')).toBeVisible();
});

test('turning an Agent on signs in for that Agent alone, and off turns it off for it alone, each said in a toast', async () => {
  const opened = { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('open', vi.fn(() => opened));
  const sent = answers([200, { url: 'https://auth.klaviyo.example/authorize?state=s' }], [200, { status: 'connected' }], [200, { status: 'off' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('klaviyo')} text={text} failed={false}/>);
  await screen.getByRole('switch', { name: 'Writer' }).click();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Finish signing in to Klaviyo in its window.');
  await expect.element(screen.getByRole('switch', { name: 'Lead' })).toHaveAttribute('aria-disabled', 'true');
  await expect.element(screen.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect.poll(() => redrawn(), { timeout: 8000 }).toBe(1);
  expect(toast.mock.calls).toEqual([['Writer can use Klaviyo']]);
  await expect.poll(() => document.activeElement?.id).toBe(`app-ag-${writer}`);
  await screen.getByRole('switch', { name: 'Lead' }).click();
  await expect.poll(() => redrawn()).toBe(2);
  expect(toast.mock.calls[1]).toEqual(['Lead can no longer use Klaviyo', { icon: 'x' }]);
  expect(sent).toEqual([{ company: 'c-1', agent: writer, app: 'klaviyo', action: 'connect' }, { company: 'c-1', agent: writer, app: 'klaviyo', action: 'poll' },
    { company: 'c-1', agent: lead, app: 'klaviyo', action: 'disconnect' }]);
});

test('an App whose client the Company makes at the vendor says which address to name there', async () => {
  const wayBack = 'https://gtm.example/api/apps/callback/asana';
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={{ ...item('canva'), name: 'Asana', fields: [{ name: 'ASANA_CLIENT_ID', prompt: 'Client ID', required: true }], wayBack }} text={text} failed={false}/>);
  expect(document.querySelector('#app-way-back')?.textContent).toBe(`In Asana, set this as the app’s redirect URL: ${wayBack}`);
  await screen.rerender(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
  expect(document.querySelector('#app-way-back')).toBeNull();
});

test('an Agent whose sign-in needs attention gets its own Reconnect', async () => {
  const opened = { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('open', vi.fn(() => opened));
  const sent = answers([409, { error: 'appsAgentNotOwn' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('notion')} text={text} failed={false}/>);
  // Every Agent that has it needs the same thing, so the page says it once and no row does (#4458).
  await expect.element(screen.getByText(text.attentionNote)).toBeVisible();
  expect(screen.getByRole('listitem').elements()[0].querySelector('.panel-row__d')).toBeNull();
  await screen.getByRole('button', { name: 'Reconnect for Lead' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text['error.appsAgentNotOwn']);
  expect(sent).toEqual([{ company: 'c-1', agent: lead, app: 'notion', action: 'connect' }]);
  expect(opened.close).toHaveBeenCalledTimes(1);
});

// "The sign-in stopped working" sent a person to sign in again to an App whose server was down for a moment, or that has no
// sign-in at all.
test('an App that did not answer is said to have lost its sign-in only when that may be why', async () => {
  const notion = item('notion');
  const said = async (auth: AppItem['auth'], reason?: string) => {
    const agents = notion.agents.map(agent => agent.state === 'attention' ? { ...agent, ...(reason ? { reason } : {}) } : agent);
    const screen = await render(<AppDetail place={settings} company="c-1" owner item={{ ...notion, auth, agents }} text={text} failed={false}/>);
    const line = document.querySelector('.apps-detail .sov-warn[role=note] > span')?.firstChild?.textContent;
    await screen.unmount();
    return line;
  };
  expect(await said('oauth')).toBe(text.attentionNote);
  expect(await said('oauth', 'Client error 403 Forbidden')).toBe(text.attentionNote);
  expect(await said('header', 'Invalid key')).toBe(text.attentionNote);
  expect(await said('oauth', "MCP server 'notion': both Streamable HTTP and SSE transports failed (Streamable HTTP: Server returned an error response")).toBe(text.attentionSilent);
  expect(await said('oauth', "Connecting to MCP server 'notion' timed out after 30s")).toBe(text.attentionSilent);
  expect(await said('header', "MCP server 'notion': both Streamable HTTP and SSE transports failed (Streamable HTTP: Server returned an error response (HTTP 401 from POST https://mcp.example.com/mcp")).toBe(text.attentionNote);
  expect(await said('none')).toBe(text.attentionSilent);
  expect(await said('command', 'Connection closed')).toBe(text.attentionSilent);
});

// #1362: an App on its Agents that nobody signed in to yet waits for its sign-in: it is not counted connected, and it is
// never said to have stopped working.
const waitingMeta = (): AppItem => { const meta = item('meta-ads'); const agents = meta.agents.map(each => ({ ...each, state: each.own ? 'waiting' as const : each.state })); return { ...meta, agents, state: mergedState(agents) }; };
test('an App nobody signed in to yet reads Waits for a sign-in with Manage, no Sign in, and is not counted connected', async () => {
  const list = items.map(entry => entry.key === 'meta-ads' ? waitingMeta() : entry.key === 'klaviyo' || entry.key === 'notion' ? { ...entry, state: 'off' as const, agents: entry.agents.map(each => ({ ...each, state: 'off' as const })) } : entry);
  const screen = await render(<AppsList company={company} place={settings} owner items={list} text={text}/>);
  // #2513: the App that waits for its sign-in is under "Waiting for you", and nothing is under "Connected".
  expect(screen.getByRole('region', { name: /^Connected/ }).elements()).toHaveLength(0);
  const waits = screen.getByRole('region', { name: /^Waiting for you/ });
  expect(waits.getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Meta Ads']);
  expect(waits.element().querySelector('.app__state')?.textContent).toBe('Waits for a sign-in');
  // #2516: its card says it waits and opens its page; the card itself offers no Sign in.
  await expect.element(screen.getByRole('link', { name: 'Manage Meta Ads' })).toHaveTextContent('Manage');
  expect(screen.getByRole('link', { name: /^Sign in/ }).elements()).toHaveLength(0);
  expect(screen.container.textContent).not.toMatch(/Needs attention|Reconnect|Sign in/);
});
test('a server the Owner added that nobody signed in to reads Manage too, never Sign in', async () => {
  const custom: AppItem = { ...waitingMeta(), key: 'my-crm', name: 'My CRM', source: 'custom', use: '', can: '', words: 'My CRM' };
  const screen = await render(<AppsList company={company} place={settings} owner items={[custom]} text={text}/>);
  await expect.element(screen.getByRole('link', { name: 'Manage My CRM' })).toHaveTextContent('Manage');
  expect(screen.getByRole('link', { name: /^Sign in/ }).elements()).toHaveLength(0);
});
test('with one App connected and one waiting, each group counts its own', async () => {
  const list = items.map(entry => entry.key === 'meta-ads' ? waitingMeta() : entry.key === 'notion' ? { ...entry, state: 'off' as const, agents: entry.agents.map(each => ({ ...each, state: 'off' as const })) } : entry);
  const screen = await render(<AppsList company={company} place={settings} owner items={list} text={text}/>);
  await expect.element(screen.getByRole('heading', { name: 'Connected 1' })).toBeVisible();
  await expect.element(screen.getByRole('heading', { name: 'Waiting for you 1' })).toBeVisible();
});
// #4458: a state every App of the group shares is its heading, said once; Apps that differ each say their own.
test('Apps that all wait for the same thing say it once in their heading, and Apps that differ each say their own', async () => {
  const set = (states: Record<string, AppAgent['state']>) => items.map(entry => { const state = states[entry.key] ?? 'off'; return { ...entry, state, agents: entry.agents.map(each => ({ ...each, state })) }; });
  const screen = await render(<AppsList company={company} place={settings} owner items={set({ notion: 'attention', 'meta-ads': 'attention' })} text={text}/>);
  await expect.element(screen.getByRole('heading', { name: 'Needs attention 2' })).toBeVisible();
  expect(screen.container.querySelectorAll('.app__state')).toHaveLength(0);
  await screen.rerender(<AppsList company={company} place={settings} owner items={set({ notion: 'attention', 'meta-ads': 'waiting' })} text={text}/>);
  await expect.element(screen.getByRole('heading', { name: 'Waiting for you 2' })).toBeVisible();
  await expect.poll(() => [...screen.container.querySelectorAll('.app__state')].map(state => state.textContent)).toEqual(['Needs attention', 'Waits for a sign-in']);
});
test('the page of an App nobody signed in to says it waits, with Sign in for each Agent and for all, and no Engine command', async () => {
  const opened = { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('open', vi.fn(() => opened));
  const sent = answers([409, { error: 'appsAgentNotOwn' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={waitingMeta()} text={text} failed={false}/>);
  await expect.element(screen.getByText(text.waitingNote)).toBeVisible();
  // The note says it, so neither a badge nor a row does (#4458).
  expect(screen.container.querySelector('.sheet__meta .badge')).toBeNull();
  expect(screen.getByRole('listitem').elements()[0].querySelector('.panel-row__d')).toBeNull();
  await expect.element(screen.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  expect(screen.container.textContent).not.toMatch(/Needs attention|Reconnect|stopped working|hermes/);
  await screen.getByRole('button', { name: 'Sign in for Writer' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text['error.appsAgentNotOwn']);
  expect(sent).toEqual([{ company: 'c-1', agent: writer, app: 'meta-ads', action: 'connect' }]);
});

// #947, #1025: the Engine's own short reason a server refused a test stands beside the Agent it refused.
test('a refused test shows the Engine’s own short reason beside the affected Agent', async () => {
  const refused = { ...item('notion'), agents: item('notion').agents.map((agent, index) => index === 0 ? { ...agent, reason: 'Invalid key' } : agent) };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={refused} text={text} failed={false}/>);
  await expect.element(screen.getByText('Invalid key')).toBeVisible();
});

// #1025: a missing OAuth client blocks only a sign-in; checking the existing connection is still offered.
test('an unchecked app whose install has no OAuth client still offers its retry, never Reconnect', async () => {
  const meta = item('meta-ads');
  const unchecked = { ...meta, state: 'unchecked' as const, clientNeeded: { guide: 'https://example.test/meta' }, agents: meta.agents.map(agent => ({ ...agent, state: 'unchecked' as const })) };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={unchecked} text={text} failed={false}/>);
  await expect.element(screen.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
  await expect.element(screen.getByRole('button', { name: 'Reconnect', exact: true })).not.toBeInTheDocument();
});

test('who gets access: none picked is said and nothing is sent; one sign-in connects every picked Agent', async () => {
  const opened = { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('open', vi.fn(() => opened));
  const sent = answers([200, { url: 'https://auth.gamma.example/a' }], [200, { status: 'connected', agents: [lead, writer] }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('gamma')} text={text} failed={false}/>);
  const lead_ = screen.getByRole('checkbox', { name: 'Lead' }), writer_ = screen.getByRole('checkbox', { name: 'Writer' });
  await expect.element(lead_).toHaveAttribute('aria-checked', 'true');
  await expect.element(writer_).toHaveAttribute('aria-checked', 'false');
  expect(screen.getByRole('checkbox').elements()).toHaveLength(2);
  await expect.element(screen.getByRole('heading', { name: 'Who gets access 1' })).toBeVisible();
  await lead_.click();
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.element(screen.getByText('Pick at least one agent.')).toBeVisible();
  await expect.poll(() => document.activeElement).toBe(lead_.element());
  expect(sent).toEqual([]);
  await lead_.click();
  await writer_.click();
  await expect.element(screen.getByText('Pick at least one agent.')).not.toBeVisible();
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.poll(() => redrawn(), { timeout: 8000 }).toBe(1);
  expect(sent.map(body => [body.agent, body.action, body.agents])).toEqual([[lead, 'connect', [lead, writer]], [lead, 'poll', undefined]]);
  expect(window.open).toHaveBeenCalledTimes(1);
  expect(toast.mock.calls).toEqual([['Gamma connected · Lead, Writer']]);
});

// #4449: an App another Agent is signed in to is given to one more with no vendor window; one is opened only when the
// vendor no longer takes that sign-in, and a browser that blocks it then opens it first at the next press.
test('an Agent turned on while another is connected opens no window, and one that is needed after all is opened then', async () => {
  const opened = { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() };
  const open = vi.fn<() => typeof opened | null>(() => null);
  vi.stubGlobal('open', open);
  const sent = answers([200, { status: 'connected', agents: [writer] }], [200, { url: 'https://auth.klaviyo.example/a' }], [200, { status: 'cancelled' }], [200, { url: 'https://auth.klaviyo.example/b' }], [200, { status: 'connected', agents: [lead, writer] }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('klaviyo')} text={text} failed={false}/>);
  await screen.getByRole('switch', { name: 'Writer' }).click();
  await expect.poll(() => toast.mock.calls).toEqual([['Writer can use Klaviyo']]);
  expect(open).not.toHaveBeenCalled();
  await screen.getByRole('switch', { name: 'Writer' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text.popupBlocked);
  await expect.poll(() => sent.map(body => body.action)).toEqual(['connect', 'connect', 'cancel']);
  open.mockImplementation(() => opened);
  await screen.getByRole('switch', { name: 'Writer' }).click();
  await expect.poll(() => opened.location.href).toBe('https://auth.klaviyo.example/b');
  await expect.poll(() => toast.mock.calls.length, { timeout: 8000 }).toBe(2);
  expect(toast.mock.calls[1]).toEqual(['Klaviyo connected · Lead, Writer']);
});

test('no page of an app names the engine or shows a path', async () => {
  for (const words of [en] as Record<string, string>[]) for (const key of ['klaviyo', 'notion', 'canva']) for (const owner of [true, false]) {
    const screen = await render(<AppDetail place={settings} company="c-1" owner={owner} item={item(key)} text={words} failed={false}/>);
    expect(screen.container.textContent).not.toMatch(/hermes|هيرمس|هرمس|\b(co|ag)-[0-9a-f]|\/(opt|data|home|root|tmp)\/|config\.yaml|mcp_servers|profile/i);
    await screen.unmount();
  }
});

test('an Engine that cannot be read shows only that it cannot, and one that offers no app says only that', async () => {
  const unreadable = await render(<AppsList company={company} place={settings} owner items={null} text={text}/>);
  await expect.element(unreadable.getByText(text.unreadable)).toBeVisible();
  expect(document.querySelectorAll('.tpl-empty, .app-card')).toHaveLength(0);
  await unreadable.unmount();
  const none = await render(<AppsList company={company} place={settings} owner items={[]} text={text}/>);
  await expect.element(none.getByText(text.noneOffered)).toBeVisible();
  expect(document.querySelectorAll('.tpl-empty, .app-card')).toHaveLength(0);
  expect(document.body.textContent).not.toContain(text.unreadable);
});

test('while a sign-in is followed, back is marked unavailable and has no address to leave by', async () => {
  vi.stubGlobal('open', vi.fn(() => ({ opener: {}, location: { href: 'about:blank' }, close: vi.fn() })));
  answers([200, { url: 'https://auth.notion.example/authorize?state=s' }]);
  const attention = await render(<AppDetail place={settings} company="c-1" owner item={item('notion')} text={text} failed={false}/>);
  const back = attention.getByRole('link', { name: 'Back to all apps' });
  await expect.element(back).toHaveAttribute('href', '/c/pq-learning/settings?section=apps');
  await expect.element(back).not.toHaveAttribute('aria-disabled');
  await attention.getByRole('button', { name: 'Reconnect', exact: true }).click();
  await expect.element(attention.getByRole('status')).toHaveTextContent('Finish signing in to Notion in its window.');
  const held = attention.getByRole('link', { name: 'Back to all apps' });
  await expect.element(held).toHaveAttribute('aria-disabled', 'true');
  await expect.element(held).not.toHaveAttribute('href');
  await held.click({ modifiers: ['ControlOrMeta'], force: true });
  await held.click({ button: 'middle', force: true });
  await expect.element(attention.getByRole('heading', { name: 'Notion' })).toBeVisible();
  expect(replace.mock.calls).toEqual([]);
});

test('a blocked sign-in window starts no sign-in, stays on the page and says how to allow it', async () => {
  vi.stubGlobal('open', vi.fn(() => null));
  const sent = answers();
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('canva')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text.popupBlocked);
  expect(sent, 'no sign-in was started').toEqual([]);
  await expect.element(screen.getByRole('button', { name: 'Connect', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
});

// #424, #577: in the All tab every connectable app's tile shows its company's logo, a file of this install that loads;
// only the Owner's own server, which names no company, keeps a letter: the first of its name.
test('every app card in the All tab shows its company\'s logo', async () => {
  await render(<AppsList company={company} place={settings} owner items={items} text={text}/>);
  const tile = (key: string) => document.getElementById(`app-t-${key}`)?.closest('.app-card')?.querySelector('.tool-tile');
  for (const app of apps.filter(app => app.source !== 'own')) {
    const image = tile(app.key)?.querySelector<HTMLImageElement>('img.tool-logo');
    expect(image?.getAttribute('src'), app.key).toMatch(/^\/logos\/(simple|lobe|brand)\/[a-z0-9-]+\.(svg|png)$/);
    expect(tile(app.key)?.textContent, `${app.key} shows no letters`).toBe('');
  }
  // Each logo is awaited by its own load (#1560, #1948): decode() settles once the file has loaded and drawn, and is
  // refused for a file that is missing or cannot be drawn, so a broken logo fails here as soon as it is known, and one
  // that loads slowly on a runner busy with the whole component suite is not judged at the end of a poll's one second.
  const logos = [...document.querySelectorAll<HTMLImageElement>('.app-card img.tool-logo')];
  expect((await Promise.all(logos.map(image => image.decode().then(() => null, () => image.src)))).filter(Boolean)).toEqual([]);
  expect(logos.filter(image => !image.complete || image.naturalWidth === 0).map(image => image.src)).toEqual([]);
  expect(tile('notion')?.querySelector('img.tool-logo')?.getAttribute('src')).toBe('/logos/simple/notion.svg');
  expect(tile('apollo')?.querySelector('img.tool-logo')?.getAttribute('src')).toBe('/logos/brand/apollo.svg');
  expect(tile('own')?.querySelector('img')).toBeNull();
  expect(tile('own')?.textContent).toBe('Y');
  expect(tile('deepwiki')?.querySelector('img.tool-logo')?.getAttribute('src')).toBe('/logos/brand/deepwiki.svg');
});

// #458: the card that adds the Owner's own server: Test shows the tools the server lists, and Add turns a no-sign-in
// server on and returns to the list. The form talks to /api/company-servers, which checks the Owner again.
test('the own-tool card tests a server and adds it with no sign-in', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body)); sent.push(body);
      return Promise.resolve(new Response(JSON.stringify(body.action === 'test' ? { key: 'my-crm', state: 'connected', tools: ['get_records', 'create_record'] } : { key: 'my-crm', state: 'connected' }), { status: 200 }));
    }
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await expect.element(screen.getByRole('heading', { name: 'Your own tool (MCP)' })).toBeVisible();
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByText('get_records')).toBeVisible();
  await expect.element(screen.getByText('create_record')).toBeVisible();
  expect(sent[0]).toMatchObject({ company: 'c-1', agent: lead, action: 'test', name: 'My CRM', url: 'https://crm.example/mcp', kind: 'oauth' });
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ company: 'c-1', agent: lead, action: 'add', name: 'My CRM', url: 'https://crm.example/mcp', kind: 'none' });
  // #2696: the new App's own page opens, not the list's bottom.
  await expect.poll(() => asked()).toEqual(moved('/c/pq-learning/settings?section=apps&app=my-crm'));
  expect(toast.mock.calls).toEqual([['My CRM added']]);
});

// #459: a command server has no address: the Owner types its command and its arguments, one per line, and the card says
// it runs in the work sandbox. Its own page shows the command as typed.
test('the own-tool card adds a command that runs in the work sandbox, with its arguments one per line', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body)); sent.push(body);
      return Promise.resolve(new Response(JSON.stringify(body.action === 'test' ? { key: 'design-tool', state: 'connected', tools: ['make_design'] } : { key: 'design-tool', state: 'connected' }), { status: 200 }));
    }
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('Design tool');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'command');
  await expect.element(screen.getByRole('textbox', { name: /Address/ })).not.toBeInTheDocument();
  // What an argument gives away is a warning, so it stays in view.
  await expect.element(screen.getByText(text.argsNote)).toBeVisible();
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.element(screen.getByText(text.commandRequired)).toBeVisible();
  expect(sent).toEqual([]);
  await screen.getByRole('textbox', { name: /^Command/ }).fill('od');
  await screen.getByRole('textbox', { name: /Arguments/ }).fill('mcp\n\n--daemon-url\nhttp://127.0.0.1:7456\n\n');
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByText('make_design')).toBeVisible();
  expect(sent[0]).toEqual({ company: 'c-1', agent: lead, action: 'test', name: 'Design tool', kind: 'command', command: 'od', args: ['mcp', '--daemon-url', 'http://127.0.0.1:7456'], keys: [] });
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ action: 'add', kind: 'command', command: 'od' });
  await expect.poll(() => asked()).toEqual(moved('/c/pq-learning/settings?section=apps&app=design-tool'));
  expect(toast.mock.calls).toEqual([['Design tool added']]);
  await screen.unmount();
  const made: AppItem = { key: 'design-tool', name: 'design-tool', mark: 'DE', category: 'more', source: 'custom', auth: 'command', command: 'od', args: ['mcp', '--daemon-url', 'http://127.0.0.1:7456'], state: 'connected',
    use: text['use.command'], can: text['can.app'], words: 'design-tool', agents: [agent(lead, 'Lead', true, 'connected'), agent(writer, 'Writer', true, 'off')] };
  const page = await render(<AppDetail place={settings} company="c-1" owner item={made} text={text} failed={false}/>);
  await expect.element(page.getByText(text.kindCommand)).toBeVisible();
  await expect.element(page.getByText('od mcp --daemon-url http://127.0.0.1:7456')).toBeVisible();
  await page.unmount();
  // A word with a space, or an empty one, is shown quoted, so two different commands never read the same.
  const spaced = await render(<AppDetail place={settings} company="c-1" owner item={{ ...made, args: ['--name', 'my tool', ''] }} text={text} failed={false}/>);
  await expect.element(spaced.getByText("od --name 'my tool' ''")).toBeVisible();
  await spaced.unmount();
  // A Member's view carries no command (lib/company-app-items.ts keeps it for the Owner): no row is drawn.
  const member = await render(<AppDetail place={settings} company="c-1" owner={false} item={{ ...made, command: undefined, args: undefined }} text={text} failed={false}/>);
  await expect.element(member.getByText(text.kindCommand)).toBeVisible();
  await expect.element(member.getByText('od mcp')).not.toBeInTheDocument();
});

// #1021: a command server's keys are typed as rows, name and a hidden value; Test and Add send them, and the card of an
// added server lists their names only.
test('the command card takes key rows with hidden values, and an added server\'s card lists their names only', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body)); sent.push(body);
      return Promise.resolve(new Response(JSON.stringify(body.action === 'test' ? { key: 'odoo', state: 'connected', tools: ['read_records'] } : { key: 'odoo', state: 'connected' }), { status: 200 }));
    }
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('Odoo');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'command');
  await screen.getByRole('textbox', { name: /^Command/ }).fill('uvx');
  await screen.getByRole('textbox', { name: /Arguments/ }).fill('odoo-mcp');
  await screen.getByRole('button', { name: 'Add a key' }).click();
  const name = screen.getByRole('textbox', { name: 'Key name 1' }), value = screen.getByRole('textbox', { name: 'Value 1' });
  await name.fill('ODOO_API_KEY');
  const secret = 'odoo-secret-value\nsecond line';
  await value.fill(secret);
  expect((value.element() as HTMLTextAreaElement).tagName).toBe('TEXTAREA');
  expect((value.element() as HTMLTextAreaElement).value).toBe(secret);
  expect((value.element() as HTMLTextAreaElement).classList.contains('key-value')).toBe(true);
  // A second row is added and taken away again; Add keeps its row while a value is missing or a name is bad.
  await screen.getByRole('button', { name: 'Add a key' }).click();
  await screen.getByRole('button', { name: 'Remove key 2' }).click();
  expect(screen.getByRole('textbox', { name: /^Key name/ }).elements()).toHaveLength(1);
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByText('read_records')).toBeVisible();
  expect(sent[0]).toEqual({ company: 'c-1', agent: lead, action: 'test', name: 'Odoo', kind: 'command', command: 'uvx', args: ['odoo-mcp'], keys: [{ name: 'ODOO_API_KEY', value: secret }] });
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ company: 'c-1', agent: lead, action: 'add', name: 'Odoo', kind: 'command', command: 'uvx', args: ['odoo-mcp'], keys: [{ name: 'ODOO_API_KEY', value: secret }] });
  await expect.poll(() => asked()).toEqual(moved('/c/pq-learning/settings?section=apps&app=odoo'));
  await screen.unmount();
  // The card of the server that has it: the key's name, never its value.
  const made: AppItem = { key: 'odoo', name: 'odoo', mark: 'OD', category: 'more', source: 'custom', auth: 'command', command: 'uvx', args: ['odoo-mcp'], keys: ['ODOO_API_KEY'], state: 'connected',
    use: text['use.command'], can: text['can.app'], words: 'odoo', agents: [agent(lead, 'Lead', true, 'connected')] };
  const page = await render(<AppDetail place={settings} company="c-1" owner item={made} text={text} failed={false}/>);
  await expect.element(page.getByRole('heading', { name: 'Keys' })).toBeVisible();
  expect(page.container.querySelector('#app-key-ODOO_API_KEY')?.tagName).toBe('TEXTAREA');
  expect(page.container.textContent).not.toContain('odoo-secret-value');
  await page.unmount();
  // The rows' note says how the keys are kept.
  const form = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await userEvent.selectOptions(form.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'command');
  await form.getByRole('button', { name: 'Add a key' }).click();
  await expect.element(form.getByText(text.kept)).toBeVisible();
});

// #1022: each key row has an "as a file" switch; Test and Add send it, and the card of an added server marks which keys
// are files.
test('a key row can be given as a file, and the card marks which keys are files', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body)); sent.push(body);
      return Promise.resolve(new Response(JSON.stringify({ key: 'ga4', state: 'connected', tools: ['run_report'] }), { status: 200 }));
    }
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('GA4');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'command');
  await screen.getByRole('textbox', { name: /^Command/ }).fill('uvx');
  await screen.getByRole('button', { name: 'Add a key' }).click();
  await screen.getByRole('button', { name: 'Add a key' }).click();
  await screen.getByRole('textbox', { name: 'Key name 1' }).fill('GOOGLE_APPLICATION_CREDENTIALS');
  await screen.getByRole('textbox', { name: 'Value 1' }).fill('{"type":"service_account"}');
  await screen.getByRole('textbox', { name: 'Key name 2' }).fill('GA4_PROPERTY');
  await screen.getByRole('textbox', { name: 'Value 2' }).fill('123');
  const asFile = screen.getByRole('switch', { name: 'Pass as a file path 1' });
  await expect.element(asFile).toHaveAttribute('aria-checked', 'false');
  await asFile.click();
  await expect.element(asFile).toHaveAttribute('aria-checked', 'true');
  await expect.element(screen.getByText(text.keyFileNote)).toBeVisible();
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByText('run_report')).toBeVisible();
  expect(sent[0]?.keys).toEqual([{ name: 'GOOGLE_APPLICATION_CREDENTIALS', value: '{"type":"service_account"}', file: true }, { name: 'GA4_PROPERTY', value: '123' }]);
  await screen.unmount();
  const made: AppItem = { key: 'ga4', name: 'ga4', mark: 'GA', category: 'more', source: 'custom', auth: 'command', command: 'uvx', args: [], keys: ['GOOGLE_APPLICATION_CREDENTIALS', 'GA4_PROPERTY'], files: ['GOOGLE_APPLICATION_CREDENTIALS'], state: 'connected',
    use: text['use.command'], can: text['can.app'], words: 'ga4', agents: [agent(lead, 'Lead', true, 'connected')] };
  const page = await render(<AppDetail place={settings} company="c-1" owner item={made} text={text} failed={false}/>);
  expect([...page.container.querySelectorAll('textarea[id^="app-key-"]')].map(field => field.closest('label')?.querySelector('span')?.textContent)).toEqual(['GOOGLE_APPLICATION_CREDENTIALS (as a file)', 'GA4_PROPERTY']);
  await page.unmount();
});

// #1022: a value input is marked "as a file" by the picked Agents' own servers only: one Agent's file key never marks
// another's, and when the picked Agents differ the mark names the ones that take it as a file.
test('a key value input is marked as a file by the picked agents\' own servers', async () => {
  vi.stubGlobal('fetch', () => { reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 })); });
  const made: AppItem = { key: 'ga4', name: 'GA4', mark: 'GA', category: 'more', source: 'custom', auth: 'command', command: 'uvx', args: [], keys: ['TOKEN'], state: 'off',
    use: text['use.command'], can: text['can.app'], words: 'ga4', agents: [{ ...agent(lead, 'Lead', true, 'off'), keys: ['TOKEN'] }, { ...agent(writer, 'Writer', true, 'off'), keys: ['TOKEN'], files: ['TOKEN'] }] };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={made} text={text} failed={false}/>);
  const label = () => screen.container.querySelector('#app-key-TOKEN')?.closest('label')?.textContent;
  expect(label()).toBe('TOKEN');
  await screen.container.querySelector<HTMLButtonElement>(`#app-pick-${writer}`)!.click();
  await expect.poll(label).toBe('TOKEN (as a file for Writer)');
  await screen.container.querySelector<HTMLButtonElement>(`#app-pick-${lead}`)!.click();
  await expect.poll(label).toBe('TOKEN (as a file)');
});

// #1037: a keyed command server already added asks for its key values again when it is turned on for an Agent, with one
// hidden input per name the card reads, and sends nothing until every value is typed.
test('a keyed command server asks for its key values when it is turned on for an agent', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-apps' && init?.body) {
      const body = JSON.parse(String(init.body)); sent.push(body);
      return Promise.resolve(new Response(JSON.stringify({ status: 'connected' }), { status: 200 }));
    }
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const made: AppItem = { key: 'odoo', name: 'Odoo', mark: 'OD', category: 'more', source: 'custom', auth: 'command', command: 'uvx', args: ['odoo-mcp'], keys: ['ODOO_API_KEY', 'GA4_TOKEN'], state: 'off',
    use: text['use.command'], can: text['can.app'], words: 'odoo', agents: [agent(lead, 'Lead', true, 'off'), agent(writer, 'Writer', true, 'off')] };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={made} text={text} failed={false}/>);
  await expect.element(screen.getByText(text['keysAgain'])).toBeVisible();
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.element(screen.getByText(text['keysNeeded'])).toBeVisible();
  expect(sent).toEqual([]);
  const first = screen.getByRole('textbox', { name: 'Value ODOO_API_KEY' }), second = screen.getByRole('textbox', { name: 'Value GA4_TOKEN' });
  expect((first.element() as HTMLTextAreaElement).tagName).toBe('TEXTAREA');
  await first.fill('odoo-again');
  await second.fill('ga-again');
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ company: 'c-1', agent: lead, app: 'odoo', action: 'connect', keys: [{ name: 'ODOO_API_KEY', value: 'odoo-again' }, { name: 'GA4_TOKEN', value: 'ga-again' }] });
  await expect.poll(() => toast.mock.calls).toEqual([['Odoo connected · Lead']]);
  await screen.unmount();
  // An installed server's switch asks for the values too, for the one Agent whose switch is turned on.
  const installed: AppItem = { ...made, state: 'connected', agents: [agent(lead, 'Lead', true, 'connected'), agent(writer, 'Writer', true, 'off')] };
  const again = await render(<AppDetail place={settings} company="c-1" owner item={installed} text={text} failed={false}/>);
  await again.getByRole('switch', { name: 'Writer' }).click();
  await expect.element(again.getByText(text['keysNeeded'])).toBeVisible();
  expect(sent).toHaveLength(1);
  await again.getByRole('textbox', { name: 'Value ODOO_API_KEY' }).fill('switch-odoo');
  await again.getByRole('textbox', { name: 'Value GA4_TOKEN' }).fill('switch-ga');
  await again.getByRole('switch', { name: 'Writer' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ company: 'c-1', agent: writer, app: 'odoo', action: 'connect', keys: [{ name: 'ODOO_API_KEY', value: 'switch-odoo' }, { name: 'GA4_TOKEN', value: 'switch-ga' }] });
  await expect.poll(() => toast.mock.calls.at(-1)).toEqual(['Writer can use Odoo']);
  await again.unmount();
  // #1037: two Agents' servers of one name read different keys; Writer's switch asks for and sends Writer's own names.
  const apart: AppItem = { ...made, keys: ['LEAD_TOKEN'], state: 'connected', agents: [{ ...agent(lead, 'Lead', true, 'connected'), keys: ['LEAD_TOKEN'] }, { ...agent(writer, 'Writer', true, 'off'), keys: ['WRITER_TOKEN'] }] };
  const each = await render(<AppDetail place={settings} company="c-1" owner item={apart} text={text} failed={false}/>);
  await each.getByRole('textbox', { name: 'Value WRITER_TOKEN' }).fill('writer-value');
  await each.getByRole('switch', { name: 'Writer' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ agent: writer, app: 'odoo', action: 'connect', keys: [{ name: 'WRITER_TOKEN', value: 'writer-value' }] });
  await each.unmount();
  // An Agent whose own server reads no key is asked for none and sends none, whatever another Agent's reads.
  const bare: AppItem = { ...apart, agents: [{ ...agent(lead, 'Lead', true, 'connected'), keys: ['LEAD_TOKEN'] }, { ...agent(writer, 'Writer', true, 'off'), keys: [] }] };
  const none = await render(<AppDetail place={settings} company="c-1" owner item={bare} text={text} failed={false}/>);
  const before = sent.length;
  await none.getByRole('switch', { name: 'Writer' }).click();
  await expect.poll(() => sent.length).toBe(before + 1);
  expect(sent.at(-1)).toMatchObject({ agent: writer, app: 'odoo', action: 'connect' });
  expect(sent.at(-1)).not.toHaveProperty('keys');
});

// #1023: a key's value is replaced without removing the server: only the values typed are sent, to each Agent that has the
// server on and reads that key, one at a time; an Agent with it off is left for its switch, which asks for every value.
test('a rotated key is sent by name to every Agent that has the server on, and the form says what a new value does', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-apps' && init?.body) { sent.push(JSON.parse(String(init.body))); return Promise.resolve(new Response(JSON.stringify({ status: 'connected' }), { status: 200 })); }
    return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const analyst = '3a000000-0000-0000-0000-000000000031';
  const made: AppItem = { key: 'odoo', name: 'Odoo', mark: 'OD', category: 'more', source: 'custom', auth: 'command', command: 'uvx', args: ['odoo-mcp'], keys: ['ODOO_API_KEY', 'GA4_TOKEN'], state: 'connected',
    use: text['use.command'], can: text['can.app'], words: 'odoo',
    agents: [{ ...agent(lead, 'Lead', true, 'connected'), keys: ['ODOO_API_KEY', 'GA4_TOKEN'] }, { ...agent(writer, 'Writer', true, 'connected'), keys: ['ODOO_API_KEY', 'GA4_TOKEN'] }, { ...agent(analyst, 'Analyst', true, 'off'), keys: ['ODOO_API_KEY', 'GA4_TOKEN'] }] };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={made} text={text} failed={false}/>);
  await expect.element(screen.getByText(text['keysAgain'])).toBeVisible();
  await expect.element(screen.getByText(text['keysReplaceHint'])).toBeVisible();
  await screen.getByRole('button', { name: text['keysReplace'] }).click();
  await expect.element(screen.getByText(text['keysReplaceNone'])).toBeVisible();
  expect(sent).toEqual([]);
  await screen.getByRole('textbox', { name: 'Value ODOO_API_KEY' }).fill('rotated-value');
  await screen.getByRole('button', { name: text['keysReplace'] }).click();
  await expect.poll(() => sent).toEqual([
    { company: 'c-1', agent: lead, app: 'odoo', action: 'rotate', keys: [{ name: 'ODOO_API_KEY', value: 'rotated-value' }] },
    { company: 'c-1', agent: writer, app: 'odoo', action: 'rotate', keys: [{ name: 'ODOO_API_KEY', value: 'rotated-value' }] }]);
  await expect.poll(() => toast.mock.calls.at(-1)).toEqual(['New values for ODOO_API_KEY · Lead, Writer: used from each agent’s next run']);
  await expect.poll(() => (screen.getByRole('textbox', { name: 'Value ODOO_API_KEY' }).element() as HTMLTextAreaElement).value).toBe('');
  await screen.unmount();
});

// #458: a server added but not reached (an address that does not answer, a refused token) keeps the form, with the reason.
// Decision 0079: Open Design's card is the same form, filled in for a command in the work sandbox, every field editable,
// with its guide; Test and Add send what the fields hold, as for any command.
test('Open Design opens the command card filled in, with its guide, and sends what the Owner kept or changed', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body)); sent.push(body);
      return Promise.resolve(new Response(JSON.stringify(body.action === 'test' ? { key: 'open-design', state: 'connected', tools: ['list_projects'] } : { key: 'open-design', state: 'connected' }), { status: 200 }));
    }
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const args = ['/home/pn/open-design/apps/daemon/dist/cli.js', 'mcp', '--daemon-url', 'http://127.0.0.1:7456'];
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('open-design')} text={text} failed={false}/>);
  await expect.element(screen.getByRole('heading', { name: 'Connect Open Design' })).toBeVisible();
  await expect.element(screen.getByRole('textbox', { name: /Name/ })).toHaveValue('open-design');
  await expect.element(screen.getByRole('combobox', { name: 'How it connects' })).toHaveValue('command');
  await expect.element(screen.getByRole('textbox', { name: /^Command/ })).toHaveValue('node');
  await expect.element(screen.getByRole('textbox', { name: /Arguments/ })).toHaveValue(args.join('\n'));
  await expect.element(screen.getByRole('link', { name: 'First set up Open Design in the work sandbox' })).toHaveAttribute('href', `https://github.com/${repository}/blob/main/docs/open-design.md`);
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByText('list_projects')).toBeVisible();
  expect(sent[0]).toEqual({ company: 'c-1', agent: lead, action: 'test', name: 'open-design', kind: 'command', command: 'node', args, keys: [] });
  // Open Design run elsewhere: the daemon's address is the Owner's to change.
  await screen.getByRole('textbox', { name: /Arguments/ }).fill([...args.slice(0, 3), 'http://od.internal:7456'].join('\n'));
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ company: 'c-1', agent: lead, action: 'add', name: 'open-design', kind: 'command', command: 'node', args: [...args.slice(0, 3), 'http://od.internal:7456'], keys: [] });
  await expect.poll(() => toast.mock.calls).toEqual([['open-design added']]);
});

// #1024: Odoo, Google Analytics and Meta Page open the command card filled in as their guides say, every field editable,
// with a key row per name and "As a file" set for the one that wants a path; Test sends the values the Owner typed.
test('Odoo, Google Analytics and Meta Page open the command card filled in, and send the keys their guides ask for', async () => {
  const cases = [
    { key: 'odoo', name: 'Odoo', guide: `https://github.com/${repository}/blob/main/docs/odoo.md`,
      command: 'env',
      args: ['ODOO_URL=https://your-company.odoo.com', 'ODOO_YOLO=read', 'ODOO_RPC_TRANSPORT=json2', 'UV_PYTHON_PREFERENCE=only-system', '/usr/local/bin/uvx', 'mcp-server-odoo==0.9.0'],
      keys: [{ name: 'ODOO_API_KEY', file: false }], values: ['odoo-api-key'] },
    { key: 'google-analytics', name: 'Google Analytics', guide: `https://github.com/${repository}/blob/main/docs/google-analytics.md`,
      command: 'env', args: ['UV_PYTHON_PREFERENCE=only-system', '/usr/local/bin/uvx', 'analytics-mcp==1.1.0'],
      keys: [{ name: 'GOOGLE_APPLICATION_CREDENTIALS', file: true }], values: ['{"type":"service_account"}'] },
    { key: 'meta-page', name: 'Meta Page', guide: `https://github.com/${repository}/blob/main/docs/meta-page.md`,
      command: 'env',
      args: ['FB_TOOL_PACKAGES=reader,insights,moderation', 'FB_PACKAGES_READONLY=all', 'npx', '--yes', '@ivanbaev/facebook-mcp@0.8.0'],
      keys: [{ name: 'FB_PAGE_TOKEN', file: false }, { name: 'FB_PAGE_ID', file: false }], values: ['page-token', '1234567890'] }
  ] as const;
  for (const one of cases) {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url === '/api/company-servers') {
        const body = JSON.parse(String(init?.body)); sent.push(body);
        return Promise.resolve(new Response(JSON.stringify(body.action === 'test' ? { key: one.key, state: 'connected', tools: ['read_one'] } : { key: one.key, state: 'connected' }), { status: 200 }));
      }
      reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
    });
    const screen = await render(<AppDetail place={settings} company="c-1" owner item={item(one.key)} text={text} failed={false}/>);
    await expect.element(screen.getByRole('heading', { name: `Connect ${one.name}` })).toBeVisible();
    await expect.element(screen.getByRole('textbox', { name: /Name/ })).toHaveValue(one.key);
    await expect.element(screen.getByRole('combobox', { name: 'How it connects' })).toHaveValue('command');
    await expect.element(screen.getByRole('textbox', { name: /^Command/ })).toHaveValue(one.command);
    await expect.element(screen.getByRole('textbox', { name: /Arguments/ })).toHaveValue(one.args.join('\n'));
    await expect.element(screen.getByRole('link', { name: `Where to get the key for ${one.name}` })).toHaveAttribute('href', one.guide);
    for (const [at, key] of one.keys.entries()) {
      await expect.element(screen.getByRole('textbox', { name: `Key name ${at + 1}` })).toHaveValue(key.name);
      await expect.element(screen.getByRole('textbox', { name: `Value ${at + 1}` })).toHaveValue('');
      await expect.element(screen.getByRole('switch', { name: `Pass as a file path ${at + 1}` })).toHaveAttribute('aria-checked', String(key.file));
    }
    for (const [at, value] of one.values.entries()) await screen.getByRole('textbox', { name: `Value ${at + 1}` }).fill(value);
    await screen.getByRole('button', { name: 'Test' }).click();
    await expect.element(screen.getByText('read_one')).toBeVisible();
    expect(sent[0]).toEqual({ company: 'c-1', agent: lead, action: 'test', name: one.key, kind: 'command', command: one.command, args: one.args, keys: one.keys.map((key, at) => ({ name: key.name, value: one.values[at], ...(key.file ? { file: true } : {}) })) });
    await screen.unmount();
    vi.unstubAllGlobals();
  }
});

test('the own-tool card keeps its form when the engine cannot reach the server it added', async () => {
  vi.stubGlobal('fetch', (url: string) => {
    if (url === '/api/company-servers') return Promise.resolve(new Response(JSON.stringify({ key: 'my-crm', state: 'attention' }), { status: 200 }));
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('button', { name: 'Add' }).click();
  // #2608: the Agent's own line says it was added and did not answer.
  await expect.element(screen.getByText('Lead: added, but it didn’t answer the engine')).toBeVisible();
  expect(toast).not.toHaveBeenCalled();
  // The page is drawn again where it is, never moved to the App's page.
  await expect.poll(() => asked()).toEqual([here()]);
  await expect.element(screen.getByRole('heading', { name: 'Your own tool (MCP)' })).toBeVisible();
});

// #947: a test that fails shows the Engine's own reason under the fixed line, in its own direction.
test('the own-tool card shows the Engine’s own reason under the line when the server does not answer', async () => {
  const reason = 'Unsupported MCP-Protocol-Version: 2025-11-25';
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body));
      return Promise.resolve(new Response(JSON.stringify(body.action === 'test' ? { key: 'my-crm', state: 'attention', tools: [], reason } : { key: 'my-crm', state: 'attention', reason }), { status: 200 }));
    }
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('button', { name: 'Test' }).click();
  const listed = screen.getByRole('region', { name: /^Tools it lists/ });
  await expect.poll(() => listed.element().querySelector('[dir="auto"]')?.textContent).toBe(reason);
  expect(listed.element().textContent).toContain(text.toolsFailed);
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => document.getElementById(`own-result-${lead}`)?.querySelector('[dir="auto"]')?.textContent).toBe(reason);
  expect(document.getElementById(`own-result-${lead}`)?.textContent).toContain('Lead: added, but it didn’t answer the engine');
});

// #5145: a server with no way to its own service lists its tools all the same, and the Test does not pass for that.
test('a Test of a server that cannot reach its service shows its tools, and says that it could not read', async () => {
  const reason = 'Cannot connect to Odoo: the host name does not resolve';
  answers([200, { key: 'my-crm', state: 'attention', tools: ['search_records'], reason }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByText('search_records')).toBeVisible();
  await expect.poll(() => document.getElementById('own-test-unreached')?.textContent).toBe(`${text.toolsUnreached}${reason}`);
  expect(document.body.textContent).not.toContain(text.toolsFailed);
});

// #5145: with no Agent connected, the one whose server listed its tools says the most, wherever it is among the picked.
test('a Test over several Agents shows the one that listed its tools and could not reach its service', async () => {
  const reason = 'Cannot connect to Odoo: the host name does not resolve';
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const body = url === '/api/company-servers' ? JSON.parse(String(init?.body)) : null;
    return Promise.resolve(new Response(JSON.stringify(!body ? { apps: items } : body.agent === writer ? { key: 'my-crm', state: 'attention', tools: ['search_records'], reason } : { key: 'my-crm', state: 'attention', tools: [] }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('checkbox', { name: 'Writer' }).click();
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByText('search_records')).toBeVisible();
  await expect.poll(() => document.getElementById('own-test-unreached')?.textContent).toBe(`${text.toolsUnreached}${reason}`);
});

// #947: a Test over several Agents keeps the tools a connected one listed, and shows each one that did not answer with
// the Engine's own reason.
test('a Test with mixed answers keeps the tools and shows the failed Agent’s reason', async () => {
  const reason = 'Unsupported MCP-Protocol-Version: 2025-11-25';
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body)); sent.push(body);
      return Promise.resolve(new Response(JSON.stringify(body.agent === writer ? { key: 'my-crm', state: 'attention', tools: [], reason } : { key: 'my-crm', state: 'connected', tools: ['get_records'] }), { status: 200 }));
    }
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('checkbox', { name: 'Writer' }).click();
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByText('get_records')).toBeVisible();
  expect(sent.map(body => body.agent)).toEqual([lead, writer]);
  await expect.poll(() => document.getElementById(`own-test-fail-${writer}`)?.querySelector('[dir="auto"]')?.textContent).toBe(reason);
  expect(document.getElementById(`own-test-fail-${writer}`)?.textContent).toContain('It did not answer for Writer.');
});

// #947: the one-press connect of a catalogue app draws the Engine's reason under the line too.
test('a catalogue app turned on but not answered shows the Engine’s own reason under the line', async () => {
  const reason = 'Unsupported MCP-Protocol-Version: 2025-11-25';
  const sent = answers([200, { status: 'attention', reason }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('deepwiki')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  const alert = screen.getByRole('alert');
  await expect.poll(() => alert.element().querySelector('[dir="auto"]')?.textContent).toBe(reason);
  expect(alert.element().textContent).toContain(text.connectAttention);
  expect(sent).toEqual([{ company: 'c-1', app: 'deepwiki', action: 'connect', agent: lead }]);
  // The App is on for the Agent now, so the page reads it again and stops offering Connect.
  await expect.poll(redrawn).toBe(1);
});

// #458: a server the Owner added is an app like any other: its own page has the per-Agent switches and Reconnect, and
// turning it on for another Agent sends the key alone (the service reads the address from the Engine).
test('a made server has the per-Agent switches and turns on for another Agent', async () => {
  const custom: AppItem = { key: 'my-crm', name: 'my-crm', mark: 'MY', category: 'more', source: 'custom', auth: 'none', state: 'connected',
    use: text['use.custom'], can: text['can.app'], words: 'my-crm',
    agents: [agent(lead, 'Lead', true, 'connected'), agent(writer, 'Writer', true, 'off'), agent(helper, 'Helper', false, 'connected')] };
  const sent = answers([200, { status: 'connected' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={custom} text={text} failed={false}/>);
  await expect.element(screen.getByRole('switch', { name: 'Writer' })).toHaveAttribute('aria-checked', 'false');
  await expect.element(screen.getByRole('link', { name: 'Done' })).toBeVisible();
  await screen.getByRole('switch', { name: 'Writer' }).click();
  await expect.poll(() => sent.at(-1)).toEqual({ company: 'c-1', agent: writer, app: 'my-crm', action: 'connect' });
  await expect.poll(() => redrawn()).toBe(1);
  await screen.unmount();
  const attention: AppItem = { ...custom, state: 'attention', agents: [agent(lead, 'Lead', true, 'connected'), agent(writer, 'Writer', true, 'attention'), agent(helper, 'Helper', false, 'connected')] };
  const again = await render(<AppDetail place={settings} company="c-1" owner item={attention} text={text} failed={false}/>);
  await expect.element(again.getByRole('button', { name: 'Reconnect for Writer' })).toBeVisible();
});

// #458: a server the Owner added and switched off for every Agent is still in their profiles, so Remove stays.
test('a made server off for every Agent still offers Remove', async () => {
  const off: AppItem = { key: 'my-crm', name: 'my-crm', mark: 'MY', category: 'more', source: 'custom', auth: 'none', state: 'off',
    use: text['use.custom'], can: text['can.app'], words: 'my-crm', agents: [agent(lead, 'Lead', true, 'off')] };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={off} text={text} failed={false}/>);
  await expect.element(screen.getByRole('button', { name: `${text.remove} my-crm` })).toBeVisible();
});

// #458: an OAuth add keeps its Agent first until that Agent's sign-in is connected. A failed sign-in leaves it first so
// the next Add retries it, and the form finishes only when every picked Agent connected.
test('the own tool signs in once for every picked Agent, and says a sign-in that did not finish', async () => {
  let polls = 0;
  const adds: unknown[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      adds.push(JSON.parse(String(init?.body)).agents);
      return Promise.resolve(new Response(JSON.stringify({ key: 'my-oauth', url: 'https://auth.example/a' }), { status: 200 }));
    }
    if (url === '/api/company-apps') return Promise.resolve(new Response(JSON.stringify({ status: ++polls === 1 ? 'failed' : 'connected' }), { status: 200 }));
    reads++; return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const open = vi.fn(() => ({ opener: {}, location: { href: 'about:blank' }, close: vi.fn() }));
  vi.stubGlobal('open', open);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My OAuth');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://oauth.example/mcp');
  await screen.getByRole('checkbox', { name: 'Writer' }).click();
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text.signInFailed);
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => asked(), { timeout: 8000 }).toEqual(moved('/c/pq-learning/settings?section=apps&app=my-oauth'));
  expect(adds).toEqual([[lead, writer], [lead, writer]]);
  expect(open).toHaveBeenCalledTimes(2);
});

test('leaving the own tool while its sign-in is followed cancels it and says so', async () => {
  const cancelled: unknown[] = []; const opened = { opener: {}, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const cancels = init?.body && JSON.parse(String(init.body)).action === 'cancel';
    if (cancels) cancelled.push(JSON.parse(String(init.body)));
    return Promise.resolve(new Response(JSON.stringify(cancels ? { status: 'cancelled' } : url === '/api/company-servers' ? { key: 'my-oauth', url: 'https://auth.example/a' } : init?.body ? { status: 'waiting' } : { apps: items }), { status: 200 }));
  });
  vi.stubGlobal('open', vi.fn(() => opened));
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My OAuth');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://oauth.example/mcp');
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.element(screen.getByText('Finish signing in to My OAuth in its window.')).toBeVisible();
  // The name can still be typed over; the sign-in is the added server's.
  await screen.getByRole('textbox', { name: /Name/ }).fill('Other Tool');
  await expect.element(screen.getByText('Finish signing in to My OAuth in its window.')).toBeVisible();
  await screen.unmount();
  await expect.poll(() => toast.mock.calls).toEqual([['The sign-in to My OAuth was cancelled. You can close its window.', { icon: 'x' }]]);
  expect(cancelled).toEqual([{ company: 'c-1', agent: lead, app: 'my-oauth', action: 'cancel' }]);
  expect(opened.close).not.toHaveBeenCalled();
});

// #4621: a vendor that takes no public way back ends its sign-in on a page that does not open: its address is pasted here.
test('a sign-in whose last page does not open takes that page\'s address, says one that is not its own, and connects', async () => {
  const opened = { opener: {}, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('open', vi.fn(() => opened));
  const sent: Record<string, string>[] = []; let connected = false;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (!init?.body) return Promise.resolve(new Response(JSON.stringify(url.includes('&history=') ? { history: { added: null, connected: null } } : { apps: items }), { status: 200 }));
    const body = JSON.parse(String(init.body)); sent.push(body);
    if (body.action === 'connect') return Promise.resolve(new Response(JSON.stringify({ url: 'https://auth.vercel.example/authorize?state=s', paste: true }), { status: 200 }));
    if (body.action === 'finish' && !body.address.includes('state=s')) return Promise.resolve(new Response(JSON.stringify({ error: 'appsPasteWrong' }), { status: 409 }));
    if (body.action === 'finish') connected = true;
    return Promise.resolve(new Response(JSON.stringify({ status: connected ? 'connected' : 'waiting' }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('vercel')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  const field = screen.getByRole('textbox', { name: text.pasteLabel });
  await expect.element(field).toHaveFocus();
  await expect.element(screen.getByRole('status')).toHaveTextContent('Finish signing in to Vercel in its window. Its last page won’t open, and that’s expected: copy that page’s whole address and paste it here.');
  await screen.getByRole('button', { name: text.pasteDo }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text.pasteNeeded);
  expect(sent.some(body => body.action === 'finish')).toBe(false);
  await field.fill('http://127.0.0.1:47613/callback?code=c&state=old');
  await screen.getByRole('button', { name: text.pasteDo }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text['error.appsPasteWrong']);
  await expect.element(field).toHaveFocus();
  await field.fill('http://127.0.0.1:47613/callback?code=c&state=s');
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => toast.mock.calls, { timeout: 8000 }).toEqual([['Vercel connected · Lead']]);
  await expect.element(field).not.toBeInTheDocument();
  expect(sent.filter(body => body.action === 'finish').at(-1)).toEqual({ company: 'c-1', agent: lead, app: 'vercel', action: 'finish', address: 'http://127.0.0.1:47613/callback?code=c&state=s' });
  expect((opened.close as Mock).mock.calls.length, 'its last page is another site\'s: nothing here can close it').toBe(0);
  expect(location.href).not.toContain('127.0.0.1:47613');
});

test('the own tool takes its last page\'s address too, and names a vendor that accepts only apps it approved', async () => {
  const sent: Record<string, string>[] = []; let refused = true;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') { const answer = refused ? [502, { error: 'appsVendorApproves' }] as const : [200, { key: 'my-oauth', url: 'https://auth.example/a', paste: true }] as const; refused = false; return Promise.resolve(new Response(JSON.stringify(answer[1]), { status: answer[0] })); }
    if (url === '/api/company-apps' && init?.body) { const body = JSON.parse(String(init.body)); sent.push(body); return Promise.resolve(new Response(JSON.stringify({ status: sent.some(one => one.action === 'finish') ? 'connected' : 'waiting' }), { status: 200 })); }
    return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  vi.stubGlobal('open', vi.fn(() => ({ opener: {}, location: { href: 'about:blank' }, close: vi.fn() })));
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My OAuth');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://oauth.example/mcp');
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent('My OAuth refused the sign-in: it accepts sign-ins only from apps it has approved.');
  await screen.getByRole('button', { name: 'Add' }).click();
  await screen.getByRole('textbox', { name: text.pasteLabel }).fill('http://127.0.0.1:47613/callback?code=c&state=s');
  await screen.getByRole('button', { name: text.pasteDo }).click();
  await expect.poll(() => asked(), { timeout: 8000 }).toEqual(moved('/c/pq-learning/settings?section=apps&app=my-oauth'));
  expect(sent.find(body => body.action === 'finish')).toMatchObject({ agent: lead, app: 'my-oauth', address: 'http://127.0.0.1:47613/callback?code=c&state=s' });
});

// #914: Meta refuses dynamic client registration, so Meta Ads connects only with the install's own Meta app.
test('an app whose install has no client of its own opens no window and says what the install owner adds first, with the steps', async () => {
  const open = vi.fn();
  vi.stubGlobal('open', open);
  const sent = answers();
  const guide = `https://github.com/${repository}/blob/main/docs/connect-meta-ads.md`;
  const meta = { ...item('meta-ads'), clientNeeded: { guide } };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={meta} text={text} failed={false}/>);
  await expect.poll(() => document.getElementById('app-client-needed')?.textContent).toBe('Meta Ads needs this install’s own Meta Ads app. The install owner adds its ID first. See the steps');
  await expect.element(screen.getByRole('link', { name: 'See the steps' })).toHaveAttribute('href', guide);
  expect(screen.getByRole('button', { name: 'Connect', exact: true }).elements(), 'nothing to press that could only fail').toHaveLength(0);
  expect(open).not.toHaveBeenCalled();
  expect(sent).toEqual([]);
});

test('a sign-in the vendor refused says its reason, naming the app, and closes the window it opened', async () => {
  const opened = { opener: {}, location: { href: 'about:blank' }, close: vi.fn() };
  vi.stubGlobal('open', vi.fn(() => opened));
  answers([502, { error: 'appsRegistrationRefused' }]);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('meta-ads')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent('Meta Ads refused the sign-in: it needs this install’s own Meta Ads app. The install owner adds its ID first.');
  expect(screen.getByRole('alert').element().textContent).not.toMatch(/engine/i);
  expect((opened.close as Mock).mock.calls.length).toBe(1);
});

// #2513: a working App and one waiting for its sign-in sit in two groups, and the count claims no number while a test runs.
// #3042: an App still being checked stays under Connected.
test('Connected holds a working App and one being checked, Waiting for you the App that waits, and Connected gives no number while a test runs', async () => {
  const settle = (keys: string[], state: AppItem['state']) => items.map(entry => keys.includes(entry.key) ? { ...entry, state, agents: entry.agents.map(each => ({ ...each, state: each.own ? state as AppAgent['state'] : each.state })) } : entry);
  const list = settle(['notion'], 'waiting');
  const screen = await render(<AppsList company={company} place={settings} owner items={list} text={text}/>);
  expect(screen.getByRole('region', { name: /^Connected/ }).getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Klaviyo']);
  expect(screen.getByRole('region', { name: /^Waiting for you/ }).getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Notion']);
  await expect.element(screen.getByRole('heading', { name: 'Connected 1' })).toBeVisible();
  await screen.unmount();
  const running = await render(<AppsList company={company} place={settings} owner items={settle(['klaviyo'], 'checking')} text={text}/>);
  expect(running.getByRole('heading', { level: 4, name: /^Connected/ }).element().textContent, 'no number while a test runs').toBe('Connected');
  // #3042: an App still being checked waits for nothing from the person: it stays under Connected, and Waiting for you
  // holds only the App that waits, counted alone.
  expect(running.getByRole('region', { name: /^Connected/ }).getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toContain('Klaviyo');
  expect(running.getByRole('region', { name: /^Waiting for you/ }).getByRole('heading', { level: 5 }).elements().map(element => element.textContent)).toEqual(['Notion']);
  expect(running.getByRole('heading', { level: 4, name: /^Waiting for you/ }).element().querySelector('.num')?.textContent).toBe('1');
  await running.unmount();
  const checking = await render(<AppsList company={company} place={settings} owner items={items.map(entry => entry.key === 'notion' || entry.key === 'klaviyo' ? { ...entry, state: 'checking' as const } : entry)} text={text}/>);
  expect(checking.container.querySelector('#apps-h-wait'), 'no group says an App waits while every App on is still checked').toBeNull();
});

// #2513 review: the Connected heading's own number waits for the tests too, and a card that moves to another group when its
// test answers keeps the keyboard it had.
test('the Connected heading names no number while an app is checked, and a card moved by its test keeps the keyboard', async () => {
  const settle = (klaviyo: AppItem['state']) => items.map(entry => entry.key === 'klaviyo' ? { ...entry, state: klaviyo, agents: entry.agents.map(each => ({ ...each, state: each.own ? klaviyo as AppAgent['state'] : each.state })) } : entry.key === 'notion' ? { ...entry, state: 'checking' as const } : entry);
  // #3042: an App being checked sits under Connected, so the card moves when its test says it waits.
  const screen = await render(<AppsList company={company} place={settings} owner items={settle('checking')} text={text}/>);
  const heading = screen.getByRole('heading', { level: 4, name: /^Connected/ });
  await expect.element(heading).toBeVisible();
  expect(heading.element().querySelector('.num'), 'Notion and Klaviyo are still checked').toBeNull();
  const button = document.getElementById('app-btn-klaviyo') as HTMLElement;
  button.focus();
  expect(document.activeElement).toBe(button);
  await screen.rerender(<AppsList company={company} place={settings} owner items={settle('attention')} text={text}/>);
  expect(screen.getByRole('region', { name: /^Connected/ }).element().querySelector('.apps-sec__h .num'), 'Notion is still checked').toBeNull();
  await expect.poll(() => document.activeElement?.id).toBe('app-btn-klaviyo');
  expect(document.getElementById('app-btn-klaviyo')?.closest('section')?.getAttribute('aria-labelledby')).toBe('apps-h-wait');
  // A person who clicked elsewhere keeps the keyboard where it is.
  await userEvent.click(screen.getByRole('searchbox', { name: 'Search apps' }));
  await screen.rerender(<AppsList company={company} place={settings} owner items={settle('connected')} text={text}/>);
  expect(document.activeElement?.id).toBe('apps-q');
  // Nor does a click on the sheet's line under its title, which holds no focus of its own, send it back to a card.
  await screen.unmount();
  const sheet: AppsPlace = { kind: 'sheet', open: vi.fn(), back: vi.fn(), close: vi.fn() };
  const again = await render(<AppsList company={company} place={sheet} owner items={settle('connected')} text={text}/>);
  document.getElementById('app-btn-klaviyo')?.focus();
  expect(document.activeElement?.id).toBe('app-btn-klaviyo');
  await userEvent.click(document.querySelector('.apps-sub') as HTMLElement);
  expect(document.activeElement).toBe(document.body);
  await again.rerender(<AppsList company={company} place={sheet} owner items={settle('attention')} text={text}/>);
  expect(document.activeElement?.id).not.toBe('app-btn-klaviyo');
});

// #2519 (review of #2806): an App's page shows only the history read for that App; a page that changes App in place
// never shows the last App's lines, and a read again that fails leaves the lines out rather than keeping old ones.
test('an App\'s history lines are its own, and a failed read again leaves them out', async () => {
 const answer: Record<string, number> = { klaviyo: 200, notion: 200 };
 vi.stubGlobal('fetch', (url: string) => {
  const app = new URL(url, 'http://gtm.test').searchParams.get('history');
  if (app) return Promise.resolve(answer[app] === 200
   ? Response.json({ history: { added: { by: `Adder of ${app}`, at: '2026-12-01T10:00:00Z' }, connected: null } })
   : Response.json({ error: 'appsFailed' }, { status: 503 }));
  return Promise.resolve(Response.json({ apps: items }));
 });
 const page = (key: string, agents = item(key).agents) => <AppDetail place={settings} company="c-1" owner item={{ ...item(key), agents }} text={text} failed={false}/>;
 const screen = await render(page('klaviyo'));
 await expect.element(screen.getByText('Adder of klaviyo', { exact: false })).toBeVisible();
 answer.notion = 503;
 await screen.rerender(page('notion'));
 await expect.poll(() => document.querySelector('#app-added')).toBeNull();
 expect(document.body.textContent).not.toContain('Adder of klaviyo');
 await screen.rerender(page('klaviyo'));
 await expect.element(screen.getByText('Adder of klaviyo', { exact: false })).toBeVisible();
 answer.klaviyo = 503;
 await screen.rerender(page('klaviyo', item('klaviyo').agents.map(one => ({ ...one, state: 'off' as const })).map((one, at) => at === 0 ? { ...one, state: 'attention' as const } : one)));
 await expect.poll(() => document.querySelector('#app-added')).toBeNull();
});

// #2701: only the button pressed says it runs: a Test never reads "Adding…" on Add.
test('while a Test runs only Test says so, and Add keeps its own word', async () => {
  let answer: (response: Response) => void = () => {};
  vi.stubGlobal('fetch', (url: string) => {
    if (url === '/api/company-servers') return new Promise<Response>(resolve => { answer = resolve; });
    return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByRole('button', { name: 'Testing…' })).toBeVisible();
  expect(document.getElementById('own-add')?.textContent).toBe('Add');
  answer(new Response(JSON.stringify({ key: 'my-crm', state: 'connected', tools: ['a'] }), { status: 200 }));
  await expect.element(screen.getByRole('button', { name: 'Test' })).toBeVisible();
});

// #2701: a Remove or Disconnect that runs says so on its button, not "Remove" for its whole wait.
for (const [key, custom, running] of [['client-docs', true, 'Removing…'], ['klaviyo', false, 'Disconnecting…']] as const) test(`${custom ? 'Remove' : 'Disconnect'} reads ${running} while it runs`, async () => {
  let answer: (response: Response) => void = () => {};
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (init?.body) return new Promise<Response>(resolve => { answer = resolve; });
    if (url.includes('&history=')) return Promise.resolve(new Response(JSON.stringify({ history: { added: null, connected: null } }), { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const shown: AppItem = custom ? { key, name: key, mark: 'CD', category: 'more', source: 'custom', auth: 'none', state: 'connected', use: '', can: '', words: key, agents: [{ ...agent(lead, 'Lead', true, 'connected'), url: 'https://docs.example/mcp' }] } : item(key);
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={shown} text={text} failed={false}/>);
  await screen.getByRole('button', { name: new RegExp(`^${custom ? 'Remove' : 'Disconnect'} `) }).click();
  await document.getElementById('app-off-go')!.click();
  await expect.poll(() => document.getElementById('app-off-go')?.textContent).toBe(running);
  answer(new Response(JSON.stringify({ status: 'off' }), { status: 200 }));
  await expect.poll(() => asked().length).toBe(1);
});

// #2608: an Add for several Agents asks every one of them, whatever the one before answered, and ends with each Agent's
// own line: added, added but not answering, or not added; the App's page is offered.
test('an Add for several Agents goes on past a failing one and says what happened for each', async () => {
  const sent: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body)); sent.push(body.agent);
      return Promise.resolve(body.agent === lead ? new Response(JSON.stringify({ error: 'appsFailed' }), { status: 503 }) : new Response(JSON.stringify({ key: 'my-crm', state: 'unchecked' }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('checkbox', { name: 'Writer' }).click();
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.element(screen.getByText('Writer: added; the engine hasn’t tested it yet')).toBeVisible();

  expect(sent).toEqual([lead, writer]);
  expect(document.getElementById(`own-result-${lead}`)?.textContent).toBe('Lead: not added');
  // #2696: the outcome is focused, so it is where the person looks.
  await expect.poll(() => document.activeElement?.id).toBe('own-results');
  expect(screen.getByRole('alert').elements()).toHaveLength(0);
  // The page is drawn again once the Apps are read, after the outcome shows (#4361): the App opens after that.
  await expect.poll(redrawn).toBe(1);
  await screen.getByRole('button', { name: 'Open my-crm' }).click();
  expect(asked()).toEqual([here(), ...moved('/c/pq-learning/settings?section=apps&app=my-crm')]);
});

// #3042: an Agent's server that is on though its Activity line could not be written reads added, with its line missing and
// how to write it, never "not added"; the Apps are read again, since the Engine step was made, and the App's page does not
// open over the outcome. The next Add writes the line and says so.
test('an Add whose Activity line was not written says added with its line missing, reads the Apps again, and a retry says the line is written', async () => {
  const replies = [{ key: 'my-crm', state: 'connected', log: 'missing' }, { key: 'my-crm', state: 'had', log: 'written' }];
  vi.stubGlobal('fetch', (url: string) => url === '/api/company-servers'
    ? Promise.resolve(new Response(JSON.stringify(replies.shift()), { status: 200 }))
    : Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 })));
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => document.getElementById(`own-result-${lead}`)?.textContent).toBe('Lead: added, and it answered' + 'Its Activity log line wasn’t written. Write the line');
  // The page is drawn again once the Apps are read, after the outcome shows (#4361).
  await expect.poll(redrawn, { message: 'the Apps are read again' }).toBe(1);
  expect(asked(), 'the App\'s page does not open over the outcome').toEqual([here()]);
  expect(toast).not.toHaveBeenCalled();
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => document.getElementById(`own-result-${lead}`)?.textContent).toBe('Lead: already had it; its Activity log line is written now');
});

// #4458: when no Agent's Activity line was written it is said once above the outcomes, and each Agent keeps its button.
test('an Add for two Agents whose Activity lines were both not written says it once, with a button for each', async () => {
  vi.stubGlobal('fetch', (url: string) => Promise.resolve(new Response(JSON.stringify(url === '/api/company-servers' ? { key: 'my-crm', state: 'connected', log: 'missing' } : { apps: items }), { status: 200 })));
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('checkbox', { name: 'Writer' }).click();
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.element(screen.getByText(text.ownResultLogNone)).toBeVisible();
  expect(screen.getByText(text.ownResultLogMissing).elements()).toHaveLength(0);
  expect(screen.getByRole('button', { name: 'Write the line' }).elements()).toHaveLength(2);
});

// #3042: a preset (Odoo) added for two Agents, one failing, keeps each Agent's outcome when the list read after the Add
// turns its card into the added server's own and the form gives way to the App's page.
test('a preset\'s per-Agent Add results stay when its card becomes the added server\'s', async () => {
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body));
      return Promise.resolve(body.agent === writer ? new Response(JSON.stringify({ error: 'appsFailed' }), { status: 503 }) : new Response(JSON.stringify({ key: 'odoo', state: 'connected' }), { status: 200 }));
    }
    if (url.includes('&history=')) return Promise.resolve(new Response(JSON.stringify({ history: { added: null, connected: null } }), { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('odoo')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: 'Value 1' }).fill('odoo-api-key');
  await screen.getByRole('checkbox', { name: 'Writer' }).click();
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => document.getElementById(`own-result-${writer}`)?.textContent).toBe('Writer: not added');
  // The list read after the Add holds the server under Odoo's name: the card is the server's own now.
  const made: AppItem = { key: 'odoo', name: 'odoo', mark: 'OD', category: 'more', source: 'custom', auth: 'command', command: 'env', args: [], keys: ['ODOO_API_KEY'], state: 'connected',
    use: text['use.command'], can: text['can.app'], words: 'odoo', agents: [agent(lead, 'Lead', true, 'connected'), agent(writer, 'Writer', true, 'off')] };
  await screen.rerender(<AppDetail place={settings} company="c-1" owner item={made} text={text} failed={false}/>);
  await expect.element(screen.getByRole('heading', { name: 'Who uses it' })).toBeVisible();
  expect(document.getElementById(`own-result-${writer}`)?.textContent).toBe('Writer: not added');
  expect(document.getElementById(`own-result-${lead}`)?.textContent).toBe('Lead: added, and it answered');
  expect(document.getElementById('own-results-open'), 'the page is that App\'s already').toBeNull();
  // A step taken on the App's page changes what the Add's outcomes told: they go.
  await screen.getByRole('switch', { name: 'Writer' }).click();
  await expect.poll(() => document.getElementById('own-results')).toBeNull();
});

// #2607: a name another App holds is refused before anything is written, and that App's page is offered.
test('an Add under a name in use is refused and opens that App\'s page', async () => {
  vi.stubGlobal('fetch', (url: string) => url === '/api/company-servers'
    ? Promise.resolve(new Response(JSON.stringify({ error: 'appsNameTaken', key: 'client-docs' }), { status: 409 }))
    : Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 })));
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('Client Docs');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://learn.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => document.getElementById('own-err')?.textContent).toBe(`${text['error.appsNameTaken']} Open client-docs`);
  await expect.poll(() => document.activeElement?.id).toBe('own-err');
  await screen.getByRole('button', { name: 'Open client-docs' }).click();
  expect(asked()).toEqual(moved('/c/pq-learning/settings?section=apps&app=client-docs'));
});

// #2613: the name's key is shown as it is typed; a name with no English letter or digit is refused on the form, with
// words that say what a name may hold, and nothing is sent.
for (const [calls, none] of [['Saved as docs', en['error.appsNameInvalid']]] as const) test(`the form shows the key a name becomes and refuses a name with none`, async () => {
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => { if (url === '/api/company-servers') sent.push(init?.body); return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 })); });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  const name = screen.getByRole('textbox', { name: /^Name/ });
  await name.fill('مستندات العميل docs');
  await expect.poll(() => document.getElementById('own-key-hint')?.textContent).toBe(calls);
  await name.fill('مستندات العميل');
  await expect.poll(() => document.getElementById('own-key-hint')?.textContent).toBe(none);
  document.getElementById('own-url')!.focus();
  await userEvent.keyboard('https://docs.example/mcp');
  document.getElementById('own-test')!.click();
  await expect.poll(() => document.getElementById('own-err')?.textContent).toBe(none);
  expect(document.activeElement?.id).toBe('own-name');
  expect(document.getElementById('own-name')?.getAttribute('aria-invalid')).toBe('true');
  expect(sent).toEqual([]);
});

// #2696: a field the press refused is focused, so the form moves to it, and a Test's tools are moved into view.
test('a refused field is focused and the tools a Test lists are focused', async () => {
  vi.stubGlobal('fetch', (url: string) => url === '/api/company-servers'
    ? Promise.resolve(new Response(JSON.stringify({ key: 'my-crm', state: 'connected', tools: ['a', 'b'] }), { status: 200 }))
    : Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 })));
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => document.activeElement?.id).toBe('own-name');
  await screen.getByRole('textbox', { name: /^Name/ }).fill('My CRM');
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => document.activeElement?.id).toBe('own-url');
  expect(document.getElementById('own-url')?.getAttribute('aria-invalid')).toBe('true');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.poll(() => document.activeElement?.id).toBe('own-tools-sec');
});

// #2851: a Token App's page replaces the token for every Agent that has it on, each in turn, and says which took it.
test('a Token App\'s new token is sent to every Agent that has it on', async () => {
  const sent = answers([200, { status: 'connected' }], [200, { status: 'connected' }]);
  const token: AppItem = { key: 'client-kb', name: 'client-kb', mark: 'CK', category: 'more', source: 'custom', auth: 'header', state: 'connected', use: '', can: '', words: 'client-kb',
    agents: [{ ...agent(lead, 'Lead', true, 'connected'), url: 'https://kb.example/mcp' }, { ...agent(writer, 'Writer', true, 'connected'), url: 'https://kb.example/mcp' }] };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={token} text={text} failed={false}/>);
  await expect.element(screen.getByText('https://kb.example/mcp')).toBeVisible();
  await screen.getByRole('button', { name: 'Replace for every agent' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(text.tokenReplaceNone);
  expect(sent).toEqual([]);
  document.getElementById('app-token')!.focus();
  await userEvent.keyboard('new-token-wed');
  await screen.getByRole('button', { name: 'Replace for every agent' }).click();
  await expect.poll(() => toast.mock.calls).toEqual([['New token for Lead, Writer: used from each agent’s next run']]);
  expect(sent).toEqual([{ company: 'c-1', agent: lead, app: 'client-kb', action: 'rotate', token: 'new-token-wed' }, { company: 'c-1', agent: writer, app: 'client-kb', action: 'rotate', token: 'new-token-wed' }]);
});

// #2908 (#2851): an Agent whose new token the Engine has not tested yet holds it too, so the round goes on to the next; a
// server that refuses the new token stops it, so the Agents after it keep the token that works.
test('a Token App\'s replacement goes on past an untested Agent and stops at a refusal', async () => {
  const analyst = 'a-analyst';
  const sent = answers([200, { status: 'unchecked' }], [200, { status: 'attention', reason: 'token refused' }], [200, { status: 'connected' }]);
  const token: AppItem = { key: 'client-kb', name: 'client-kb', mark: 'CK', category: 'more', source: 'custom', auth: 'header', state: 'connected', use: '', can: '', words: 'client-kb',
    agents: [{ ...agent(lead, 'Lead', true, 'connected'), url: 'https://kb.example/mcp' }, { ...agent(writer, 'Writer', true, 'connected'), url: 'https://kb.example/mcp' }, { ...agent(analyst, 'Analyst', true, 'connected'), url: 'https://kb.example/mcp' }] };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={token} text={text} failed={false}/>);
  document.getElementById('app-token')!.focus();
  await userEvent.keyboard('new-token-thu');
  await screen.getByRole('button', { name: 'Replace for every agent' }).click();
  await expect.poll(() => document.querySelector('.set-err[role=alert]')?.textContent).toContain('token refused');
  expect(sent.map(body => body.agent)).toEqual([lead, writer]);
  expect(toast.mock.calls).toEqual([['New token for Lead, Writer: used from each agent’s next run']]);
});

// #2607: an App one name stands for on two Agents with two servers shows each address and who holds it.
test('an App whose Agents hold two servers under its name shows each address', async () => {
  answers();
  const split: AppItem = { key: 'rep3-docs', name: 'rep3-docs', mark: 'RD', category: 'more', source: 'custom', auth: 'none', state: 'connected', use: '', can: '', words: 'rep3-docs',
    agents: [{ ...agent(lead, 'Lead', true, 'connected'), url: 'https://learn.example/mcp' }, { ...agent(writer, 'Writer', true, 'connected'), url: 'https://wiki.example/mcp' }] };
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={split} text={text} failed={false}/>);
  await expect.element(screen.getByText(text.addressSplit)).toBeVisible();
  expect([...document.querySelectorAll('#app-address li')].map(row => row.textContent)).toEqual(['https://learn.example/mcp · Lead', 'https://wiki.example/mcp · Writer']);
});

// #3111: the App's page a preset's form became has no Add for an Agent that has the server on, so an outcome whose
// Activity line is missing carries its own step: Write the line asks the Apps route to write it for that Agent and App,
// sending no key, and the line then says it is written; a refusal is said under it.
test('a preset\'s missing Activity line is written from the App page it became, and a refusal is said', async () => {
  const posted: Record<string, unknown>[] = [];
  const records = [new Response(JSON.stringify({ error: 'appsLogNotOn' }), { status: 409 }), new Response(JSON.stringify({ log: 'written' }), { status: 200 })];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') return Promise.resolve(new Response(JSON.stringify({ key: 'odoo', state: 'connected', log: 'missing' }), { status: 200 }));
    if (url === '/api/company-apps' && init?.method === 'POST') { posted.push(JSON.parse(String(init.body))); return Promise.resolve(records.shift()!); }
    if (url.includes('&history=')) return Promise.resolve(new Response(JSON.stringify({ history: { added: null, connected: null } }), { status: 200 }));
    return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('odoo')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: 'Value 1' }).fill('odoo-api-key');
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => document.getElementById(`own-result-log-${lead}`)?.textContent).toBe(text.ownResultLogMissing);
  const made: AppItem = { key: 'odoo', name: 'odoo', mark: 'OD', category: 'more', source: 'custom', auth: 'command', command: 'env', args: [], keys: ['ODOO_API_KEY'], state: 'connected',
    use: text['use.command'], can: text['can.app'], words: 'odoo', agents: [agent(lead, 'Lead', true, 'connected')] };
  await screen.rerender(<AppDetail place={settings} company="c-1" owner item={made} text={text} failed={false}/>);
  await expect.element(screen.getByRole('heading', { name: 'Who uses it' })).toBeVisible();
  await screen.getByRole('button', { name: 'Write the line' }).click();
  await expect.poll(() => document.getElementById(`own-result-write-err-${lead}`)?.textContent).toBe('Lead doesn’t have it on anymore, so there’s no line to write.');
  await screen.getByRole('button', { name: 'Write the line' }).click();
  await expect.poll(() => document.getElementById(`own-result-log-${lead}`)?.textContent).toBe(text.ownResultLogFinished);
  expect(document.getElementById(`own-result-write-${lead}`)).toBeNull();
  expect(posted, 'the Agent and the App only, no key').toEqual([{ company: 'c-1', agent: lead, app: 'odoo', action: 'record' }, { company: 'c-1', agent: lead, app: 'odoo', action: 'record' }]);
});

// #3111: a Write the line answer that comes after a later step dismissed the outcomes never brings them back.
test('a late Write the line answer leaves outcomes a later step dismissed dismissed', async () => {
  let answer: (response: Response) => void = () => {};
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/company-servers') {
      const body = JSON.parse(String(init?.body));
      return Promise.resolve(new Response(JSON.stringify(body.action === 'test' ? { key: 'my-crm', state: 'connected', tools: [] } : { key: 'my-crm', state: 'connected', log: 'missing' }), { status: 200 }));
    }
    if (url === '/api/company-apps' && init?.method === 'POST') return new Promise<Response>(resolve => { answer = resolve; });
    return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
  });
  const screen = await render(<AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'none');
  await screen.getByRole('button', { name: 'Add' }).click();
  await screen.getByRole('button', { name: 'Write the line' }).click();
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.poll(() => document.getElementById('own-results')).toBeNull();
  answer(new Response(JSON.stringify({ log: 'written' }), { status: 200 }));
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(document.getElementById('own-results'), 'the dismissed outcomes stay dismissed').toBeNull();
});

test('an app pressed far down the list opens at its top (#4138)', async () => {
  answers();
  const page = (body: ReactNode) => <div data-testid="page" style={{ height: 300, overflowY: 'auto' }}>{body}</div>;
  const view = await render(page(<AppsList place={settings} company={company} owner items={items} text={text}/>));
  const scroller = view.getByTestId('page').element();
  scroller.scrollTop = scroller.scrollHeight;
  expect(scroller.scrollTop).toBeGreaterThan(300);
  await view.rerender(page(<AppDetail place={settings} company={company} owner item={item('notion')} text={text} failed={false}/>));
  // Its first screenful: the page is no longer where the list was left.
  await expect.poll(() => scroller.scrollTop).toBeLessThan(scroller.clientHeight);
});

// #5472: the token typed for the Owner's own server stays in its box, so the press after a Test or after a refusal sends it
// with nothing typed again; it goes from the page once the tool is added, or with the form.
const ownServer = (...replies: [number, object][]) => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url !== '/api/company-servers') return Promise.resolve(new Response(JSON.stringify({ apps: items }), { status: 200 }));
    sent.push(JSON.parse(String(init?.body))); const [status, body] = replies.shift()!;
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  });
  return sent;
};
const tokenBox = () => document.querySelector<HTMLInputElement>('#own-token')!.value;
const ownForm = <AppDetail place={settings} company="c-1" owner item={item('own')} text={text} failed={false}/>;
async function withToken(token: string) {
  const screen = await render(ownForm);
  await screen.getByRole('textbox', { name: /Name/ }).fill('My CRM');
  await screen.getByRole('textbox', { name: /Address/ }).fill('https://crm.example/mcp');
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'header');
  await userEvent.fill(document.querySelector<HTMLInputElement>('#own-token')!, token);
  return screen;
}
const kept = () => [...Object.values(localStorage), ...Object.values(sessionStorage), location.href].join(' ');

test('after a Test the token is still in its box and Add sends it; it goes once the tool is added, and with the form (#5472)', async () => {
  const sent = ownServer([200, { key: 'my-crm', state: 'connected', tools: ['a'] }], [200, { key: 'my-crm', state: 'connected' }]);
  const screen = await withToken('secret-mon');
  await screen.getByRole('button', { name: 'Test' }).click();
  await expect.element(screen.getByRole('button', { name: 'Test' })).not.toHaveAttribute('aria-disabled');
  await expect.element(screen.getByRole('region', { name: /^Tools it lists/ })).toBeVisible();
  expect(tokenBox()).toBe('secret-mon');
  await screen.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => toast.mock.calls).toEqual([['My CRM added']]);
  expect(sent.map(body => [body.action, body.token])).toEqual([['test', 'secret-mon'], ['add', 'secret-mon']]);
  expect(tokenBox()).toBe('');
  // A token typed and left: the form opened again has none, and the browser was given none to keep.
  await userEvent.fill(document.querySelector<HTMLInputElement>('#own-token')!, 'secret-left');
  expect(kept()).not.toMatch(/secret-/);
  await screen.rerender(<AppsList place={settings} company={company} owner items={items} text={text}/>);
  expect(document.querySelector('#own-token')).toBeNull();
  await screen.rerender(ownForm);
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'How it connects' }).element() as HTMLSelectElement, 'header');
  expect(tokenBox()).toBe('');
});

test('a refused Add keeps the token, and so does one that reached no Agent; one that reached an Agent does not (#5472)', async () => {
  const sent = ownServer([409, { error: 'appsNameTaken', key: 'client-docs' }], [503, { error: 'appsFailed' }],
    [503, { error: 'appsFailed' }], [200, { key: 'my-crm', state: 'unchecked' }]);
  const screen = await withToken('secret-tue');
  const add = screen.getByRole('button', { name: 'Add' });
  await add.click();
  await expect.element(screen.getByRole('button', { name: 'Open client-docs' })).toBeVisible();
  expect(tokenBox()).toBe('secret-tue');
  await add.click();
  await expect.element(screen.getByText('Lead: not added')).toBeVisible();
  expect(tokenBox()).toBe('secret-tue');
  await screen.getByRole('checkbox', { name: 'Writer' }).click();
  await add.click();
  await expect.element(screen.getByText('Writer: added; the engine hasn’t tested it yet')).toBeVisible();
  expect(sent.map(body => body.token)).toEqual(['secret-tue', 'secret-tue', 'secret-tue', 'secret-tue']);
  expect(tokenBox()).toBe('');
});
