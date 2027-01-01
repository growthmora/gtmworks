import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { CompanyProviders, type ProviderKeysData, type ProviderModelsData } from '@/app/settings-providers';
import { ToastHost } from '@/app/toast';
import type { ProvidersUsage } from '@/app/settings-accounts';
import type { CompanySignIns, SubscriptionAccount, SubscriptionState } from '@/lib/company-sign-in.mjs';
import type { AnsweringAgent } from '@/lib/agents-answering.mjs';
import type { Placed } from '@/lib/provider-order.mjs';
import { messages as appMessages } from '@/lib/i18n.mjs';
const en = appMessages;
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';
import '@/app/archive-confirm.css';

// Settings › Providers, Connected accounts (#617, #2705, #4040): every subscription account and key inline with its
// logo, its name, its state in words, its kind, when it is back, its usage meters, the Agents on it, its switch and
// place, its name, Sign in again or Change the key, its models, and Remove the account, which asks first and names the
// Agents that stop. The last row opens the Add an account dialog: a search box and a grid of the providers' logos.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings' }));
// No dialog is torn out of the page here: each is React's, and vitest-browser-react unmounts every tree before the next
// test. A dialog removed by hand while its close event still waited left React a node no longer on the page, and its
// removal threw NotFoundError (removeChild) into whichever test ran next (#3172).
afterEach(() => { refresh.mockReset(); vi.unstubAllGlobals(); });

const company = 'c-1';
const companyName = 'PQ Learning';
const command = `gtmworks sign-in claude --company "${companyName}"`;
const secret = 'sk-or-v1-component-test-0123456789abcdef';
const signIns = (chatgpt: SubscriptionState, claude: SubscriptionState): CompanySignIns['signIns'] =>
  ({ 'openai-codex': { state: chatgpt, flow: 'device_code' }, anthropic: { state: claude, flow: 'external' } });
const keys = (extra: Partial<ProviderKeysData> = {}): ProviderKeysData => ({
  keys: [{ provider: 'openrouter', label: 'OpenRouter', set: false }, { provider: 'anthropic', label: 'Anthropic', set: true }],
  waiting: null, leftover: null, unknown: null, ...extra,
});
type Props = { owner?: boolean, signIns?: CompanySignIns['signIns'], available?: boolean, noEngine?: boolean, keys?: ProviderKeysData | null, models?: ProviderModelsData | null,
  accounts?: SubscriptionAccount[] | null, keysOut?: string[] | null, names?: Record<string, string>, order?: Record<string, Placed> | null, agents?: AnsweringAgent[], agentsKnown?: boolean, limits?: Record<string, string> | null,
  usage?: ProvidersUsage | null, usageReadAt?: number, refreshingUsage?: boolean, onRefreshUsage?: () => void };
const tree = ({ owner = true, signIns: signed = signIns('connected', 'notConnected'), available = true, noEngine = false, keys: held = keys(), models = null, accounts = [], keysOut = [], names, order, agents = [], agentsKnown, limits = {}, usage, usageReadAt, refreshingUsage, onRefreshUsage }: Props = {}) =>
  <div className="gw"><div className="sov"><div className="sov-page sov-page--models"><>
    <CompanyProviders company={company} companyName={companyName} owner={owner} keys={held} models={models} names={names} order={order} agents={agents} agentsKnown={agentsKnown} limits={limits}
      usage={usage} usageReadAt={usageReadAt} refreshingUsage={refreshingUsage} onRefreshUsage={onRefreshUsage}
      subscriptions={{ available, signIns: signed, accounts, keysOut, noEngine }}/>
    <section className="dp-sec" id="md-below">Below</section>
  </></div></div><ToastHost/></div>;
const providers = async (props: Props = {}, width = 1440) => {
  await page.viewport(width, 900);
  return render(tree(props));
};
const rows = () => [...document.querySelectorAll<HTMLElement>('#md-providers .pv-row')].map(row => row.innerText.replace(/\s+/g, ' ').trim());
const details = () => [...document.querySelectorAll<HTMLElement>('.pv-detail')].map(detail => detail.id);
const buttons = (detail: string) => [...document.querySelectorAll(`#${detail} button`)].map(button => button.getAttribute('aria-label') || button.textContent);
// A time as Settings says it: the hour alone when it is today, the weekday and hour within the next six days, and the day
// and month with the hour further away or already past on another day (#4159).
const clock = (iso: string) => {
  const date = new Date(iso); const today = new Date();
  const days = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
  const format: Intl.DateTimeFormatOptions = days === 0 ? { hour: 'numeric', minute: '2-digit' }
    : days > 0 && days <= 6 ? { weekday: 'short', hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
  return new Intl.DateTimeFormat('en', format).format(date);
};

// #2702, #2705: a key whose usage ran out says it hit its limit, in its row and its details, as a subscription's does.
test('a key the Engine\'s pool found out of usage hit its limit, in its row and its details', async () => {
  const screen = await providers({ signIns: signIns('notConnected', 'notConnected'), keysOut: ['anthropic'] });
  expect(rows()).toEqual([`Anthropic ${en.providersLimit}`, en.providersAdd]);
  expect(document.querySelector('#pv-row-key-anthropic .pv-dot')?.classList.contains('pv-dot--out')).toBe(true);
  expect(document.querySelector('#mdl-key-anthropic-state')?.textContent).toBe(en.providersKeyOut);
  await screen.unmount();
  await providers({ signIns: signIns('notConnected', 'notConnected'), keysOut: ['anthropic'] });
  expect(rows()).toEqual([`Anthropic ${en.providersLimit}`, en.providersAdd]);
  expect(document.querySelector('#mdl-key-anthropic-state')?.textContent).toBe(en.providersKeyOut);
});

// #2705: an account that hit its limit says when it is back, in its row and inline, with how long until then; the
// Agents whose model runs on it are named.
test('an account out of usage says when it is back and names the Agents on it now', async () => {
  const soon = new Date(Date.now() + 90 * 60000).toISOString();
  await providers({ signIns: signIns('connected', 'notConnected'), accounts: [{ provider: 'openai-codex', account: '86c091', exhausted: true }], limits: { 'openai-codex': soon },
    agents: [{ id: 'a1', name: 'Lead', model: 'openai-codex/gpt-5', fallback: { model: null } }, { id: 'a2', name: 'Ads', model: 'anthropic/claude-opus-4-6', fallback: { model: null } }] });
  expect(rows()[0]).toBe(`ChatGPT ${en.providersLimitUntil.replace('{0}', clock(soon))}`);
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-kind')?.textContent).toBe(en.providersSubscription);
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-back')?.textContent).toMatch(new RegExp(`^${clock(soon)} \\(in (1 hour|2 hours|90 minutes)\\)$`));
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-agents')?.textContent).toBe('Lead');
});

// #4360: an account whose provider ended its sign-in is signed out, with no time it is back.
test('an account whose sign-in ended says so, and offers Sign in again', async () => {
  await providers({ signIns: signIns('connected', 'notConnected'), accounts: [{ provider: 'openai-codex', account: '86c091', exhausted: false, dead: true }] });
  expect(rows()[0]).toBe('ChatGPT Signed out · sign in again');
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-back')).toBeNull();
  await expect.element(page.getByRole('button', { name: 'Sign in to ChatGPT again' })).toBeVisible();
  // #4488: its Status says the same as its row, never Connected.
  expect(document.querySelector('#sub-openai-codex-86c091-state')?.textContent).toBe(en.providersSignedOut);
});

// #4488: the ChatGPT sign-in the Engine took out of its pool, refused for good, stays in the list as signed out: named and
// switched as the one account the Administrator named or switched that the pool lacks, as the bell names it.
test('a sign-in the Engine dropped stays in the list as signed out, with Sign in again and Remove', async () => {
  const dropped: CompanySignIns['signIns'] = { ...signIns('notConnected', 'notConnected')!, 'openai-codex': { state: 'notConnected', flow: 'device_code', dead: true } };
  const agents: AnsweringAgent[] = [{ id: 'a-1', name: 'Lead', model: 'openai-codex/gpt-5.5', fallback: { model: null } }];
  const fetched = vi.fn(async (...sent: [string, RequestInit]) => { void sent; return Response.json({ status: 'disconnected' }); });
  vi.stubGlobal('fetch', fetched);
  const props = { signIns: dropped, keys: keys({ keys: [] }), agents };
  const screen = await providers(props);
  expect(rows()).toEqual([`ChatGPT ${en.providersSignedOut}`, en.providersAdd]);
  expect(document.querySelector('#pv-row-sub-openai-codex .pv-dot')?.classList.contains('pv-dot--out')).toBe(true);
  expect(document.querySelector('#sub-openai-codex-state')?.textContent).toBe(en.providersSignedOut);
  await expect.element(screen.getByRole('button', { name: 'Sign in to ChatGPT again' })).toBeVisible();
  await screen.getByRole('button', { name: en.providersRemoveLabel.replace('{0}', 'ChatGPT') }).click();
  await screen.getByRole('dialog', { name: 'Remove ChatGPT?' }).getByRole('button', { name: en.providersRemove }).click();
  await vi.waitFor(() => expect(fetched).toHaveBeenCalled());
  expect(JSON.parse(String(fetched.mock.calls[0][1].body))).toEqual({ company, provider: 'openai-codex', intent: 'disconnect' });
  await screen.rerender(tree({ ...props, names: { 'openai-codex:86c091': 'Ops seat', 'openai-codex:key': 'A key' } }));
  expect(rows()[0]).toBe(`Ops seat ${en.providersSignedOut}`);
  await screen.rerender(tree({ ...props, order: { 'openai-codex:86c091': { place: null, enabled: false } } }));
  expect(rows()[0]).toBe(`ChatGPT ${en.providersOff}`);
});

// #4488: a marked account the Engine gave no state for is not known, never out.
test('an account whose state the Engine did not say is not sure', async () => {
  await providers({ signIns: signIns('connected', 'notConnected'), accounts: [{ provider: 'openai-codex', account: '86c091', exhausted: null }] });
  expect(rows()[0]).toBe(`ChatGPT ${en.providersUnsure}`);
});

// #4491: with Agents that run the version before, which cannot say it, the row says the one line in its state's place.
test('an account whose state the running Agents are too old to say shows the line for that', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ older: true, version: 'a' })));
  await providers({ signIns: signIns('connected', 'notConnected'), accounts: [{ provider: 'openai-codex', account: '86c091', exhausted: null, stateOlder: true }] });
  expect(rows()[0]).toBe('ChatGPT This needs the newer version of your Company’s Agents. It works by itself once they are updated.');
});

// #4159: the Usage row says when the usage was last read and offers Refresh for a Manager too; it only reads, so the
// button is there with no Provider change control, and says it is working while the read is under way.
test('the Usage row says when it was last read and offers Refresh to a Manager, working while it asks', async () => {
  const onRefreshUsage = vi.fn();
  const accounts = [{ provider: 'openai-codex' as const, account: '86c091', exhausted: false }];
  const usage: ProvidersUsage = { providers: {}, accounts: { '86c091': [{ label: 'Session', used: 100, resets: new Date(Date.now() + 27 * 86400000).toISOString(), account: true }] } };
  const readAt = Date.parse('2026-12-23T00:28:00Z');
  const props = { owner: false, signIns: signIns('connected', 'notConnected'), accounts, usage, usageReadAt: readAt, onRefreshUsage };
  const screen = await providers(props);
  const detail = screen.getByRole('region', { name: /^ChatGPT/ });
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-usage-read')?.textContent).toMatch(/^Last read /);
  await detail.getByRole('button', { name: en.providersUsageRefresh }).click();
  expect(onRefreshUsage).toHaveBeenCalledTimes(1);
  await screen.rerender(tree({ ...props, refreshingUsage: true }));
  const working = document.querySelector<HTMLButtonElement>('#pv-d-sub-openai-codex-86c091-usage-refresh')!;
  expect(working.textContent).toBe(en.providersUsageRefreshing);
  // It waits without dropping the focus (#3518), and a press while it does asks nothing.
  expect(working.getAttribute('aria-disabled')).toBe('true');
  working.click();
  expect(onRefreshUsage).toHaveBeenCalledTimes(1);
});

test('every connected subscription and held key shows its state and details inline, with none opened as an accordion', async () => {
  const screen = await providers({ signIns: signIns('connected', 'mainAgentOnly') });
  expect(rows()).toEqual([`ChatGPT ${en.providersWorking}`, `Claude ${en.providersPartly}`, `Anthropic ${en.providersWorking}`, en.providersAdd]);
  expect(details()).toEqual(['pv-d-sub-openai-codex', 'pv-d-sub-anthropic', 'pv-d-key-anthropic']);
  expect(document.querySelectorAll('#md-providers .pv-row[aria-expanded]')).toHaveLength(0);
  // Each inline: the Agents on it (none here) and its sign-in. A connected one has no Status of its own, being under
  // "Connected accounts", and its kind waits in Advanced (#4465).
  const detail = screen.getByRole('region', { name: /^ChatGPT/ });
  expect(document.querySelector('#pv-d-sub-openai-codex-kind')?.textContent).toBe(en.providersSubscription);
  expect(document.querySelector('#pv-d-sub-openai-codex-agents')?.textContent).toBe(en.providersRunningNone);
  expect(document.querySelector('#pv-d-sub-openai-codex-back')).toBeNull();
  expect(document.querySelector('#sub-openai-codex-state')).toBeNull();
  await expect.element(page.elementLocator(document.querySelector('#pv-d-sub-openai-codex-kind')!)).not.toBeVisible();
  // The Engine listed no account of it here, so it has no Remove: one would take every account it holds (#618); a
  // connected ChatGPT signs in again.
  expect(buttons('pv-d-sub-openai-codex')).toEqual(['Sign in to ChatGPT again', en.tryAgain]);
  // Advanced is closed until opened, and names the Provider as the Engine does.
  const advanced = document.querySelector<HTMLDetailsElement>('#pv-d-sub-openai-codex-adv');
  expect(advanced?.open).toBe(false);
  await detail.getByText(en.providersAdvanced).click();
  await expect.poll(() => advanced?.open).toBe(true);
  await expect.element(detail.getByText('openai-codex', { exact: true })).toBeVisible();
  await expect.element(detail.getByText(en.providersSubscription, { exact: true })).toBeVisible();
  // The partial sign-in says what it means and offers the command, inline too.
  expect(document.querySelector('#sub-anthropic-state')?.textContent).toBe(en.signInMainAgentOnly);
  await expect.element(screen.getByRole('region', { name: /^Claude/ }).getByText(command)).toBeVisible();
});

test('a sign-in a stopped Disconnect left in an Agent\'s own profile reads partly connected, and keeps Remove and Connect again', async () => {
  await providers({ signIns: signIns('someAgentsOnly', 'notConnected') });
  expect(rows()[0]).toBe(`ChatGPT ${en.providersPartly}`);
  expect(document.querySelector('#sub-openai-codex-state')?.textContent).toBe(en.signInSomeAgentsOnly);
  expect(buttons('pv-d-sub-openai-codex')).toEqual(['Connect ChatGPT', 'Remove ChatGPT', en.tryAgain]);
  // Its Advanced says what a subscription is, and that one account serves one Company.
  expect(document.querySelector('#pv-d-sub-openai-codex-adv .set-hint')?.textContent).toBe(`${en.signInWhat} ${en.signInOneAccount}`);
  document.body.innerHTML = '';
  await providers({ signIns: signIns('connected', 'notConnected') });
  expect(document.querySelector('#pv-d-sub-openai-codex-adv .set-hint')?.textContent).toBe(`${en.signInWhat} ${en.signInOneAccount}`);
});

test('a held key\'s row says it is a key; the Owner changes it, the value typed is sent once and never drawn, and Remove asks first', async () => {
  const sent: object[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return Promise.resolve(new Response('{}')); });
  const screen = await providers({ agents: [{ id: 'a1', name: 'Lead', model: 'anthropic/claude-opus-4-6', fallback: { model: null } }] });
  const detail = screen.getByRole('region', { name: /^Anthropic/ });
  expect(document.querySelector('#pv-d-key-anthropic-kind')?.textContent).toBe(en.providersKey);
  expect(document.querySelector('#mdl-key-anthropic-state')).toBeNull();
  await detail.getByRole('button', { name: 'Change the key of Anthropic' }).click();
  await detail.getByLabelText(en.settingsModelsKeyValue).fill(secret);
  await detail.getByRole('button', { name: en.settingsModelsKeySave }).click();
  await expect.poll(() => refresh.mock.calls.length).toBe(1);
  expect(sent).toEqual([{ company, provider: 'anthropic', intent: 'set', value: secret }]);
  await expect.poll(() => document.querySelector('#mdl-key-anthropic-value')).toBeNull();
  await expect.poll(() => document.body.innerHTML.includes(secret)).toBe(false);
  // Remove the account asks first, naming the Agent that stops answering with it; Cancel sends nothing.
  await detail.getByRole('button', { name: 'Remove Anthropic' }).click();
  const ask = screen.getByRole('dialog', { name: 'Remove Anthropic?' });
  await expect.element(ask.getByText(en.providersRemoveStopsOne)).toBeVisible();
  await expect.element(ask.getByText('Lead')).toBeVisible();
  await ask.getByRole('button', { name: en.cancel }).click();
  // The node itself, not the role: a closed dialog is hidden, and its role is gone before the close event removes it.
  await expect.poll(() => document.querySelector('dialog.cf-dlg')).toBeNull();
  expect(sent.length).toBe(1);
  await detail.getByRole('button', { name: 'Remove Anthropic' }).click();
  await screen.getByRole('dialog', { name: 'Remove Anthropic?' }).getByRole('button', { name: en.providersRemove }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual({ company, provider: 'anthropic', intent: 'remove' });
});

test('a key the Engine refused leaves the field empty with the reason, so the value typed stays nowhere on the page', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ error: 'keyFailed' }), { status: 502 })));
  const screen = await providers();
  const detail = screen.getByRole('region', { name: /^Anthropic/ });
  await detail.getByRole('button', { name: 'Change the key of Anthropic' }).click();
  await detail.getByLabelText(en.settingsModelsKeyValue).fill(secret);
  await detail.getByRole('button', { name: en.settingsModelsKeySave }).click();
  await expect.element(detail.getByRole('alert')).toHaveTextContent(en.settingsModelsKeyError);
  expect((document.getElementById('mdl-key-anthropic-value') as HTMLInputElement).value).toBe('');
  expect(document.body.innerHTML.includes(secret)).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
});

test('the Owner\'s last row opens Add an account: a search and a grid of logos; a subscription signs in, another account of one already connected, and a key is given', async () => {
  const sent: object[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return Promise.resolve(new Response('{}')); });
  const screen = await providers({ keys: keys({ waiting: [{ agent: 'a-1', name: 'Writer' }] }) });
  await screen.getByRole('button', { name: en.providersAdd }).click();
  const add = screen.getByRole('dialog', { name: en.providersAdd });
  await expect.element(add).toBeVisible();
  // Both subscriptions and each provider with no key yet, each with its logo; a held key is not offered again.
  const tiles = () => [...document.querySelectorAll<HTMLElement>('#pv-add-grid .pv-add__tile')].map(tile => tile.innerText.replace(/\s+/g, ' ').trim());
  expect(tiles()).toEqual([`ChatGPT ${en.providersSubscription}`, `Claude ${en.providersSubscription}`, `OpenRouter ${en.providersKey}`]);
  await add.getByRole('searchbox', { name: en.providersAddSearch }).fill('clau');
  await expect.poll(tiles).toEqual([`Claude ${en.providersSubscription}`]);
  await add.getByRole('searchbox', { name: en.providersAddSearch }).fill('zzz');
  await expect.element(add.getByText(en.providersAddNone)).toBeVisible();
  await add.getByRole('searchbox', { name: en.providersAddSearch }).fill('');
  // A subscription already connected is offered again: its sign-in adds another account beside the first (#618).
  await add.getByRole('button', { name: /^ChatGPT/ }).click();
  expect(document.querySelector('#add-sub-openai-codex-state')?.textContent).toBe(en.signInConnected);
  await expect.element(add.getByRole('button', { name: 'Add another ChatGPT' })).toBeVisible();
  expect(document.querySelector('#pv-add-openai-codex-step')?.textContent).toContain(en.providersAnotherAccount);
  await add.getByRole('button', { name: en.providersAddBack }).click();
  await add.getByRole('button', { name: /^Claude/ }).click();
  await expect.element(add.getByText(command)).toBeVisible();
  await add.getByRole('button', { name: en.providersAddBack }).click();
  // A key: its field opens at once; the value is sent once and never drawn back.
  await add.getByRole('button', { name: /^OpenRouter/ }).click();
  expect(document.querySelector('#mdl-key-openrouter-state')?.textContent).toBe(en.settingsModelsKeyUnset);
  await add.getByLabelText(en.settingsModelsKeyValue).fill(secret);
  await add.getByRole('button', { name: en.settingsModelsKeySave }).click();
  await expect.poll(() => refresh.mock.calls.length).toBe(1);
  expect(sent).toEqual([{ company, provider: 'openrouter', intent: 'set', value: secret }]);
  await expect.poll(() => document.body.innerHTML.includes(secret)).toBe(false);
  // An Agent made since the last key waits for it, named under the list.
  await expect.element(screen.getByText(new RegExp(en.settingsModelsKeyWaiting))).toBeVisible();
});

// Settings closes on Escape from a listener on the document: Escape in the dialog, or in Remove's question, closes that only.
test('Escape closes Add an account, and Remove\'s question, and nothing under them hears it', async () => {
  const heard = vi.fn();
  const listen = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) heard(); };
  document.addEventListener('keydown', listen);
  try {
    const screen = await providers();
    await screen.getByRole('button', { name: en.providersAdd }).click();
    await expect.poll(() => document.querySelector<HTMLDialogElement>('.pv-add')?.open).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.querySelector('.pv-add')).toBeNull();
    await screen.getByRole('button', { name: 'Remove Anthropic' }).click();
    await expect.poll(() => document.querySelector<HTMLDialogElement>('dialog.cf-dlg')?.open).toBe(true);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => document.querySelector('dialog.cf-dlg')).toBeNull();
    expect(heard).not.toHaveBeenCalled();
    await screen.unmount();
  } finally { document.removeEventListener('keydown', listen); }
});

// Anthropic is both a subscription (Claude) and a key: each is a tile of its own, and each opens its own step.
test('Claude\'s subscription and the Anthropic key are two tiles of their own, each opening its own step', async () => {
  const screen = await providers({ signIns: signIns('connected', 'notConnected'), keys: keys({ keys: [{ provider: 'anthropic', label: 'Anthropic', set: false }] }) });
  await screen.getByRole('button', { name: en.providersAdd }).click();
  expect(document.querySelectorAll('#pv-add-anthropic').length).toBe(1);
  expect(document.querySelectorAll('#pv-add-key-anthropic').length).toBe(1);
  await screen.getByRole('button', { name: /^Anthropic/ }).click();
  await expect.poll(() => document.querySelector('#pv-add-key-anthropic-step #mdl-key-anthropic-value')).not.toBeNull();
  expect(document.querySelector('#add-sub-anthropic')).toBeNull();
  await screen.getByRole('button', { name: en.providersAddBack }).click();
  await screen.getByRole('button', { name: /^Claude/ }).click();
  await expect.poll(() => document.querySelector('#pv-add-anthropic-step #add-sub-anthropic')).not.toBeNull();
  expect(document.querySelector('#mdl-key-anthropic-value')).toBeNull();
  await screen.unmount();
});

test('with nothing connected the list says so, and the last row adds the first account', async () => {
  await providers({ signIns: signIns('notConnected', 'notConnected'), keys: keys({ keys: [{ provider: 'openrouter', label: 'OpenRouter', set: false }] }) });
  expect(rows()).toEqual([en.providersAdd]);
  expect(document.getElementById('pv-none')?.textContent).toBe(en.providersNone);
  expect(document.querySelector('.pv-count')?.textContent).toBe('0');
  await page.getByRole('button', { name: en.providersAdd }).click();
  await expect.poll(() => document.querySelector('#pv-add-openai-codex')).not.toBeNull();
});

test('an account connected from the dialog closes it and shows inline once the page reads it again', async () => {
  const none = keys({ keys: [{ provider: 'openrouter', label: 'OpenRouter', set: false }] });
  const screen = await providers({ signIns: signIns('notConnected', 'notConnected'), keys: none });
  await screen.getByRole('button', { name: en.providersAdd }).click();
  await screen.getByRole('button', { name: /^OpenRouter/ }).click();
  await screen.rerender(tree({ signIns: signIns('notConnected', 'notConnected'), keys: keys({ keys: [{ provider: 'openrouter', label: 'OpenRouter', set: true }] }) }));
  await expect.poll(details).toContain('pv-d-key-openrouter');
  await expect.poll(() => document.querySelector('.pv-add')).toBeNull();
});

// A save draws Settings again from the server, which mounts the list anew (app/settings-redraw.ts): every account's
// inline details stay, and an account connected from the dialog appears inline once read.
test('a redraw that mounts the list anew keeps every inline account, and the account just connected shows in its place', async () => {
  let screen = await providers();
  expect(details()).toContain('pv-d-key-anthropic');
  await screen.unmount();
  screen = await render(tree());
  await expect.poll(details).toContain('pv-d-key-anthropic');
  await screen.unmount();
  const none = keys({ keys: [{ provider: 'openrouter', label: 'OpenRouter', set: false }] });
  screen = await render(tree({ signIns: signIns('notConnected', 'notConnected'), keys: none }));
  await screen.getByRole('button', { name: en.providersAdd }).click();
  await screen.getByRole('button', { name: /^OpenRouter/ }).click();
  await screen.unmount();
  screen = await render(tree({ signIns: signIns('notConnected', 'notConnected'), keys: keys({ keys: [{ provider: 'openrouter', label: 'OpenRouter', set: true }] }) }));
  await expect.poll(details).toContain('pv-d-key-openrouter');
  await expect.poll(() => document.querySelector('.pv-add')).toBeNull();
  await screen.unmount();
});

test('on a phone each row and its inline details sit in order under it, and nothing runs off the side', async () => {
  await providers({}, 390);
  const row = document.querySelector<HTMLElement>('#pv-row-sub-openai-codex')!.getBoundingClientRect();
  const detail = document.querySelector<HTMLElement>('#pv-d-sub-openai-codex')!.getBoundingClientRect();
  expect(detail.top).toBeGreaterThanOrEqual(row.bottom - 1);
  expect(document.querySelector<HTMLElement>('#pv-row-key-anthropic')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(detail.bottom - 1);
  expect(document.querySelector<HTMLElement>('#pv-d-key-anthropic')!.getClientRects().length).toBeGreaterThan(0);
  const panel = document.querySelector<HTMLElement>('#md-providers')!;
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
  expect(document.querySelector<HTMLElement>('#md-below')!.getClientRects().length).toBeGreaterThan(0);
});

test('a member who is not the Owner reads every account\'s state, with no control, no row to add and no command', async () => {
  {
    const messages = en;
    const screen = await providers({ owner: false, signIns: signIns('connected', 'mainAgentOnly'), keys: keys({ waiting: null }) });
    expect(document.querySelector('#pv-row-add')).toBeNull();
    for (const detail of ['pv-d-sub-openai-codex', 'pv-d-sub-anthropic', 'pv-d-key-anthropic'])
      // The models could not be read here: the way to read them again is no control of the account.
      expect(buttons(detail)).toEqual([en.tryAgain]);
    expect(document.querySelector('#md-providers code.sub-code')).toBeNull();
    expect(document.querySelector('#md-providers input')).toBeNull();
    expect(document.querySelector('#sub-anthropic-state')?.textContent).toBe(messages.signInMainAgentOnly);
    await expect.element(screen.getByText(messages.providersOwnerOnly)).toBeVisible();
    await screen.unmount();
  }
});

test('when the company\'s engine is not running, one notice says so and no Provider or control is drawn', async () => {
  { const text = en.noEngine;
    const screen = await providers({ available: false, signIns: null, noEngine: true, keys: null });
    await expect.element(screen.getByRole('note')).toHaveTextContent(text);
    expect(document.querySelectorAll('#md-providers button').length).toBe(0);
    expect(document.querySelector('#md-providers code')).toBeNull();
    await screen.unmount();
  }
});

test('an Engine without the Company\'s profile still lists the held keys, says sign-in is unavailable, and offers no subscription to add', async () => {
  const screen = await providers({ available: false, signIns: null });
  expect(rows()).toEqual([`Anthropic ${en.providersWorking}`, en.providersAdd]);
  expect(document.getElementById('pv-no-profile')?.textContent).toBe(`${en.signInNoProfile} ${en.tryAgain}`);
  await screen.getByRole('button', { name: en.providersAdd }).click();
  await expect.poll(() => document.querySelector('#pv-add-key-openrouter')).not.toBeNull();
  expect(document.querySelector('#pv-add-openai-codex')).toBeNull();
});

test('a sign-in or key read that failed is said under the list for every Role, never read as nothing connected', async () => {
  for (const owner of [true, false]) {
    const screen = await providers({ owner, signIns: null, keys: keys({ keys: null }) });
    expect(document.getElementById('pv-none')).toBeNull();
    expect(document.getElementById('pv-no-profile')?.textContent).toBe(`${en.signInUnknown} ${en.tryAgain}`);
    expect(document.getElementById('pv-keys-unread')?.textContent).toBe(`${en.settingsModelsKeyUnread} ${en.tryAgain}`);
    await screen.unmount();
  }
  await providers({ owner: false, available: false, signIns: null });
  expect(document.getElementById('pv-no-profile')?.textContent).toBe(`${en.signInNoProfile} ${en.tryAgain}`);
  expect(rows()).toEqual([`Anthropic ${en.providersWorking}`]);
});

test('a Claude subscription with an Anthropic key says the subscription is used first and the key is the paid fallback (#438)', async () => {
  { const messages = en;
    const screen = await providers({ signIns: signIns('connected', 'connected') });
    expect(document.querySelector('#pv-d-sub-anthropic #sub-anthropic-order')?.textContent).toBe(messages.signInKeyFallback);
    expect(document.querySelector('#sub-openai-codex-order')).toBeNull();
    await screen.unmount();
  }
  const screen = await providers({ signIns: signIns('connected', 'connected'), keys: keys({ keys: [{ provider: 'anthropic', label: 'Anthropic', set: false }] }) });
  expect(document.querySelector('#sub-anthropic-order')).toBeNull();
  await screen.unmount();
});

// #424: every account shows its brand's own mark, beside its name so it is not read out again; a provider with no logo
// keeps its first letter. The dialog's tiles show each provider's mark too.
test('each account shows its own brand mark, or its first letter', async () => {
  const held = [{ provider: 'openrouter', label: 'OpenRouter', set: true }, { provider: 'anthropic', label: 'Anthropic', set: true },
    { provider: 'nvidia', label: 'NVIDIA NIM', set: false }, { provider: 'moa', label: 'Mixture of Agents', set: true }];
  const screen = await providers({ signIns: signIns('connected', 'connected'), keys: keys({ keys: held }) });
  const tile = (selector: string) => { const found = document.querySelector(`${selector} .tool-tile`); return found?.querySelector('img.tool-logo')?.getAttribute('src') ?? (found?.querySelector('svg.tool-logo') ? 'svg' : found?.textContent); };
  expect(['sub-openai-codex', 'sub-anthropic', 'key-openrouter', 'key-anthropic', 'key-moa'].map(id => tile(`#pv-row-${id}`))).toEqual([
    'svg', 'svg', '/logos/lobe/openrouter-color.svg', '/logos/lobe/anthropic.svg', 'M']);
  expect([...document.querySelectorAll('.pv-list .tool-tile')].every(found => found.getAttribute('aria-hidden') === 'true')).toBe(true);
  await screen.getByRole('button', { name: en.providersAdd }).click();
  await expect.poll(() => tile('#pv-add-key-nvidia')).toBe('/logos/lobe/nvidia-color.svg');
  const loaded = [...document.querySelectorAll<HTMLImageElement>('img.tool-logo')];
  await expect.poll(() => loaded.every(image => image.complete && image.naturalWidth > 0)).toBe(true);
});

// #620, #939: each account's models, closed under its count until opened, listed with no switch for any Role.
const claudeModels: ProviderModelsData = {
  'sub-anthropic': [{ model: 'claude-opus-4-6' }, { model: 'claude-sonnet-4-6' }],
  'key-anthropic': [{ model: 'claude-opus-4-6' }],
};
const modelRows = (detail: string) => [...document.querySelectorAll<HTMLElement>(`#${detail}-models li`)].map(row => row.textContent!.replace(/\s+/g, ' ').trim());

test('each account lists its own models, closed until opened, with no switch beside one, for the Owner and a Manager', async () => {
  const sent = vi.fn(); vi.stubGlobal('fetch', sent);
  const screen = await providers({ signIns: signIns('notConnected', 'connected'), models: claudeModels });
  const models = document.querySelector<HTMLDetailsElement>('#pv-d-sub-anthropic-models-open')!;
  expect(models.open).toBe(false);
  expect(document.querySelector('#pv-d-sub-anthropic-models-h')?.textContent).toBe(en.providersModelsCount.replace('{0}', '2'));
  await screen.getByRole('region', { name: /^Claude/ }).getByText(en.providersModelsCount.replace('{0}', '2')).click();
  await expect.poll(() => models.open).toBe(true);
  expect(modelRows('pv-d-sub-anthropic')).toEqual(['claude-opus-4-6', 'claude-sonnet-4-6']);
  expect(document.querySelectorAll('#pv-d-sub-anthropic-models [role="switch"], #pv-d-sub-anthropic-models button').length).toBe(0);
  expect(document.querySelector('#pv-d-sub-anthropic')?.textContent).not.toContain(en.providersModelsHint);
  expect(modelRows('pv-d-key-anthropic')).toEqual(['claude-opus-4-6']);
  await screen.unmount();
  await providers({ owner: false, signIns: signIns('notConnected', 'connected'), models: claudeModels });
  expect(modelRows('pv-d-sub-anthropic')).toEqual(['claude-opus-4-6', 'claude-sonnet-4-6']);
  expect(document.querySelectorAll('#pv-d-sub-anthropic-models [role="switch"]').length).toBe(0);
  expect(document.querySelector('#pv-d-sub-anthropic')?.textContent).not.toContain(en.providersModelsHint);
  expect(sent).not.toHaveBeenCalled();
});

test('an account whose models could not be read says so, and one listing none says that', async () => {
  await providers({ signIns: signIns('notConnected', 'connected'), models: null });
  expect(document.querySelector('#pv-d-sub-anthropic')?.textContent).toContain(en.providersModelsUnread);
  document.body.innerHTML = '';
  await providers({ signIns: signIns('notConnected', 'connected'), models: { 'sub-anthropic': [] } });
  expect(document.querySelector('#pv-d-sub-anthropic')?.textContent).toContain(en.providersModelsNone);
});

// #643: an OpenCode Go key's models are the ones OpenCode serves it, and its details say the list is OpenCode's own.
test('an OpenCode Go key whose list OpenCode gave says its models come from OpenCode itself,; another key, or a list it did not give, does not', async () => {
  const held = keys({ keys: [{ provider: 'opencode-go', label: 'OpenCode Go', set: true }, { provider: 'anthropic', label: 'Anthropic', set: true }] });
  const models: ProviderModelsData = { 'key-opencode-go': [{ model: 'glm-5.3', served: true }], 'key-anthropic': [{ model: 'claude-opus-4-6' }] };
  {
    const screen = await providers({ signIns: signIns('notConnected', 'notConnected'), keys: held, models });
    expect(document.querySelector('#pv-d-key-opencode-go-models-served')).toBeNull();
    expect(document.querySelector('#pv-d-key-anthropic-models-served')).toBeNull();
    await screen.unmount();
  }
  // OpenCode could not be asked: the Engine's list is shown, and the line is not.
  await providers({ signIns: signIns('notConnected', 'notConnected'), keys: held, models: { ...models, 'key-opencode-go': [{ model: 'glm-5.3' }] } });
  expect(document.querySelector('#pv-d-key-opencode-go-models-served')).toBeNull();
});

// #618: each subscription account is a row of its own, two of one kind apart by the Engine's id, each named by the Owner;
// a second ChatGPT reads as its kind's name and place until it is named.
const accounts: SubscriptionAccount[] = [
  { provider: 'openai-codex', account: '86c091', exhausted: false }, { provider: 'openai-codex', account: '61b59d', exhausted: true },
  { provider: 'anthropic', account: 'c1a2u3', exhausted: false }];
test('two ChatGPT accounts and a Claude one are rows of their own beside a key, each with its own name and Remove', async () => {
  const sent: object[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return Promise.resolve(new Response('{"status":"disconnected"}')); });
  const screen = await providers({ signIns: signIns('connected', 'connected'), accounts, names: { 'openai-codex:86c091': 'ChatGPT · Said', 'anthropic:key': 'Anthropic · Team' },
    agents: [{ id: 'a1', name: 'Lead', model: 'openai-codex/gpt-5', fallback: { model: null } }] });
  expect(rows()).toEqual([`ChatGPT · Said ${en.providersWorking}`, `ChatGPT 2 ${en.providersLimit}`, `Claude ${en.providersWorking}`, `Anthropic · Team ${en.providersWorking}`, en.providersAdd]);
  // An Agent on ChatGPT is on the account the Engine reaches it through first, never on both.
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-agents')?.textContent).toBe('Lead');
  expect(document.querySelector('.pv-count')?.textContent).toBe('4');
  const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(document.querySelector('#pv-d-sub-openai-codex-61b59d-agents')?.textContent).toBe(en.providersRunningNone);
  // No Agent stops without it (Lead answers on the first account), so the question says so.
  await screen.getByRole('button', { name: 'Remove ChatGPT 2' }).click();
  const ask = screen.getByRole('dialog', { name: 'Remove ChatGPT 2?' });
  await expect.element(ask.getByText(en.providersRemoveNoneStop)).toBeVisible();
  await ask.getByRole('button', { name: en.providersRemove }).click();
  await expect.poll(() => sent).toEqual([{ company, provider: 'openai-codex', intent: 'disconnect', account: '61b59d' }]);
  await expect.poll(() => refresh.mock.calls.length).toBe(1);
  expect(document.body.innerHTML).not.toMatch(/sk-|token/);
});

// #3205: Sign in again on a named ChatGPT account checks the account it signed in to. The approval names the provider's
// accounts as the Engine lists them now: an id the list did not show is another login, added beside the named one, so the
// row says the named account still needs its sign-in, never "Signed in". The same account again adds no id.
test('Sign in again on a named ChatGPT account says when the login was another account, and the named one still needs a sign-in', async () => {
  for (const [login, listed] of [['other', ['86c091', '61b59d', 'f00ba7']], ['same', ['86c091', '61b59d']], ['unread', null]] as const) {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>; sent.push(body);
      const answer = body.intent === 'start' ? { session: 'session-3205', code: 'ABCD-1234', link: 'https://sign-in.example/device', interval: 1 } : { status: 'approved', accounts: listed };
      return Promise.resolve(new Response(JSON.stringify(answer)));
    });
    const screen = await providers({ signIns: signIns('connected', 'notConnected'), accounts: accounts.filter(row => row.provider === 'openai-codex'), names: { 'openai-codex:61b59d': 'ChatGPT · Said' } });
    await screen.getByRole('button', { name: en.providersSignInAgainLabel.replace('{0}', 'ChatGPT · Said') }).click();
    await expect.poll(() => sent.length, { timeout: 5000 }).toBe(2);
    expect(sent).toEqual([{ company, provider: 'openai-codex', intent: 'start' }, { company, provider: 'openai-codex', intent: 'poll', session: 'session-3205', account: '61b59d' }]);
    const said = () => document.querySelector('#pv-d-sub-openai-codex-61b59d [role=alert]')?.textContent ?? null;
    if (login === 'other') await expect.poll(said).toBe(en.providersSignedInOther.replace('{0}', 'ChatGPT · Said'));
    // A pool the server could not read after the approval checked nothing: the row says so, never "Signed in".
    else if (login === 'unread') await expect.poll(() => document.querySelector('#pv-d-sub-openai-codex-61b59d [role=status]')?.textContent).toBe(en.providersSignedInUnchecked.replace('{0}', 'ChatGPT · Said'));
    else { await expect.poll(() => refresh.mock.calls.length).toBe(1); expect(said()).toBeNull(); }
    await screen.unmount(); refresh.mockReset();
  }
});

// A key's switch is not given to the Engine, so its Agents go on answering on it: the page read them as stopped already, and so
// said that no Agent stops when the key was removed.
test('removing a key that is switched off names the Agents that still answer on it', async () => {
  const agents: AnsweringAgent[] = [{ id: 'a-1', name: 'Lead', model: 'anthropic/claude-opus-4-6', fallback: { model: null } }];
  const screen = await providers({ signIns: signIns('notConnected', 'notConnected'), agents, order: { 'anthropic:key': { place: null, enabled: false } } });
  await screen.getByRole('button', { name: en.providersRemoveLabel.replace('{0}', 'Anthropic') }).click();
  await expect.poll(() => document.querySelector('dialog.cf-dlg')?.textContent).toContain('Lead');
  expect(document.querySelector('dialog.cf-dlg')?.textContent).not.toContain(en.providersRemoveNoneStop);
});

// A removal the Engine carried out for some Agents only: the account left the list, and with it the only Remove there was, while
// an Agent went on spending the key.
test('a removed key that Agents still hold says whose it is, and is removed again from its own line', async () => {
  const sent: object[] = [];
  let status = 503;
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return Promise.resolve(new Response(JSON.stringify(status === 200 ? {} : { error: 'keyFailed' }), { status })); });
  const held = keys({ keys: [{ provider: 'openrouter', label: 'OpenRouter', set: false }], leftover: [{ agent: 'a-1', name: 'Writer', providers: ['openrouter'] }, { agent: 'a-2', name: 'Editor', providers: ['openrouter'] }] });
  const screen = await providers({ signIns: signIns('notConnected', 'notConnected'), keys: held });
  const line = () => document.querySelector<HTMLElement>('#pv-left-openrouter');
  expect(line()?.querySelector('span')?.textContent).toBe('The removed OpenRouter key is still held by: Writer, Editor');
  const remove = screen.getByRole('button', { name: 'Remove the OpenRouter key' });
  await remove.click();
  await expect.poll(() => line()?.querySelector('[role=alert]')?.textContent).toBeTruthy();
  status = 200;
  await remove.click();
  await expect.poll(() => line()?.querySelector('[role=alert]') ?? null).toBeNull();
  expect(sent).toEqual([{ company, provider: 'openrouter', intent: 'remove' }, { company, provider: 'openrouter', intent: 'remove' }]);
  expect(refresh.mock.calls.length).toBe(2);
  await screen.rerender(tree({ owner: false, keys: held }));
  expect(line(), 'only an Administrator is told').toBeNull();
});

// The code is typed on another page, often on a phone: one check that did not get through took the code and its link away while
// the Engine still waited for the person.
test('a lost check of a ChatGPT sign-in keeps its code and link, and the next one that gets through finishes it', async () => {
  const sent: string[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    const { intent } = JSON.parse(String(init.body)) as { intent: string }; sent.push(intent);
    if (intent === 'start') return Promise.resolve(new Response(JSON.stringify({ session: 'session-lost', code: 'ABCD-1234', link: 'https://sign-in.example/device', interval: 1 })));
    if (sent.length === 2) return Promise.reject(new TypeError('Failed to fetch'));
    if (sent.length === 3) return Promise.resolve(new Response(JSON.stringify({ error: 'signInFailed' }), { status: 503 }));
    return Promise.resolve(new Response(JSON.stringify({ status: 'approved', email: null })));
  });
  await providers({ signIns: signIns('notConnected', 'notConnected'), keys: keys({ keys: [] }) });
  await page.getByRole('button', { name: en.providersAdd }).click();
  await userEvent.click(document.querySelector('#pv-add-openai-codex')!);
  await userEvent.click(document.querySelector('#add-sub-openai-codex button')!);
  await expect.poll(() => sent.length, { timeout: 5000 }).toBe(3);
  expect(document.querySelector('.sub-code')?.textContent).toBe('ABCD-1234');
  await expect.poll(() => refresh.mock.calls.length, { timeout: 5000 }).toBe(1);
  expect(sent).toEqual(['start', 'poll', 'poll', 'poll']);
  expect(document.querySelector('.sub-code')).toBeNull();
});

test('the Owner names an account in its row, or gives back its own name with an empty one; a member reads the name only', async () => {
  const sent: { url: string, body: object }[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => { sent.push({ url, body: JSON.parse(String(init.body)) }); return Promise.resolve(new Response('{"name":"x"}')); });
  const screen = await providers({ signIns: signIns('connected', 'notConnected'), accounts: accounts.slice(0, 2), names: { 'openai-codex:86c091': 'ChatGPT · Said' } });
  const detail = screen.getByRole('region', { name: /^ChatGPT · Said/ });
  const field = detail.getByLabelText(en.providersName);
  await expect.element(field).toHaveValue('ChatGPT · Said');
  const save = detail.getByRole('button', { name: en.providersNameSave });
  await expect.element(save).toBeDisabled();
  await field.fill('  ChatGPT · Work ');
  await save.click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({ url: '/api/provider-names', body: { company, provider: 'openai-codex', account: '86c091', name: 'ChatGPT · Work' } });
  await expect.poll(() => refresh.mock.calls.length).toBe(1);
  await field.fill('');
  await save.click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].body).toEqual({ company, provider: 'openai-codex', account: '86c091', name: '' });
  expect(document.querySelector<HTMLInputElement>('#pv-name-sub-openai-codex-86c091')?.maxLength).toBe(60);
  await screen.unmount();
  {
    const member = await providers({ owner: false, signIns: signIns('connected', 'notConnected'), accounts: accounts.slice(0, 2), names: { 'openai-codex:86c091': 'ChatGPT · Said' } });
    expect(document.querySelector('#md-providers input')).toBeNull();
    expect([...document.querySelectorAll('#pv-d-sub-openai-codex-86c091 .pv-fact__v')].map(found => found.textContent)).toContain('ChatGPT · Said');
    await member.unmount();
  }
});

test('a name the database refuses says why', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"error":"providerNotAllowed"}', { status: 403 })));
  const screen = await providers({ signIns: signIns('connected', 'notConnected'), accounts: accounts.slice(0, 1) });
  const detail = screen.getByRole('region', { name: /^ChatGPT/ });
  await detail.getByLabelText(en.providersName).fill('New name');
  await detail.getByRole('button', { name: en.providersNameSave }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.providersNotAllowed);
  expect(refresh).not.toHaveBeenCalled();
});

test('two ChatGPT accounts list their kind\'s models, each in its own row with ids of its own', async () => {
  await providers({ signIns: signIns('connected', 'notConnected'), accounts: accounts.slice(0, 2), models: { 'sub-openai-codex': [{ model: 'gpt-5.4' }] } });
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-models')).not.toBeNull();
  expect(document.querySelector('#pv-d-sub-openai-codex-61b59d-models')).not.toBeNull();
  const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(modelRows('pv-d-sub-openai-codex-61b59d')).toEqual(['gpt-5.4']);
});

test('Remove says when it cannot tell which Agents would stop: the Agents or their models are not read now', async () => {
  await providers({ agents: [], agentsKnown: false });
  await page.getByRole('button', { name: 'Remove Anthropic' }).click();
  const ask = page.getByRole('dialog', { name: 'Remove Anthropic?' });
  await expect.element(ask.getByText(en.providersRemoveUnknown)).toBeVisible();
  expect(document.body.textContent).not.toContain(en.providersRemoveNoneStop);
  await ask.getByRole('button', { name: en.cancel }).click();
  // The node itself, not the role: a closed dialog is hidden, and its role is gone before the close event removes it.
  await expect.poll(() => document.querySelector('dialog.cf-dlg')).toBeNull();
});

test('a connected subscription the Engine did not list account by account has no Remove', async () => {
  await providers({ signIns: signIns('connected', 'mainAgentOnly'), accounts: null });
  expect(buttons('pv-d-sub-openai-codex')).not.toContain('Remove ChatGPT');
  // An older sign-in left on a profile is still removed from its row.
  expect(buttons('pv-d-sub-anthropic')).toContain('Remove Claude');
});

// #619: the Owner puts the accounts in order and switches one off and on again in its row; a Manager reads both.
const placeOf = (detail: string) => document.querySelector(`#${detail}-place`)?.textContent;
test('the list follows the Owner\'s order, a switched-off account says so, and a move sends the whole list once', async () => {
  const sent: { url: string, body: object }[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => { sent.push({ url, body: JSON.parse(String(init.body)) }); return Promise.resolve(new Response('{"ordered":4}')); });
  const order = { 'anthropic:key': { place: 0, enabled: true }, 'openai-codex:61b59d': { place: 1, enabled: false } };
  const screen = await providers({ signIns: signIns('connected', 'connected'), accounts, order });
  // The placed two first, in their places; the rest after them in the Engine's order.
  expect(rows()).toEqual([`Anthropic ${en.providersWorking}`, `ChatGPT 2 ${en.providersOff}`, `ChatGPT ${en.providersWorking}`, `Claude ${en.providersWorking}`, en.providersAdd]);
  expect(placeOf('pv-d-key-anthropic')).toBe('1 of 4');
  // The first cannot move up; moving it down sends every account, first to last.
  await expect.element(screen.getByRole('button', { name: 'Move Anthropic up' })).toBeDisabled();
  await screen.getByRole('button', { name: 'Move Anthropic down' }).click();
  await expect.poll(() => refresh.mock.calls.length).toBe(1);
  expect(sent).toEqual([{ url: '/api/provider-order', body: { company, intent: 'order', entries: [
    { provider: 'openai-codex', account: '61b59d' }, { provider: 'anthropic', account: 'key' }, { provider: 'openai-codex', account: '86c091' }, { provider: 'anthropic', account: 'c1a2u3' }] } }]);
  // Until the page reads that order back, a second move is not taken from the list as it was.
  const again = document.querySelector<HTMLButtonElement>('#pv-d-key-anthropic .pv-move[aria-label="Move Anthropic down"]');
  expect(again?.getAttribute('aria-disabled')).toBe('true');
  again?.click();
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(sent.length).toBe(1);
  // The switched-off ChatGPT: Use this account reads off and switching it on sends that one switch; nothing is signed in again.
  const use = screen.getByRole('switch', { name: 'Use ChatGPT 2' });
  await expect.element(use).toHaveAttribute('aria-checked', 'false');
  expect(placeOf('pv-d-sub-openai-codex-61b59d')).toBe('2 of 4');
  await use.click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual({ url: '/api/provider-order', body: { company, intent: 'switch', provider: 'openai-codex', account: '61b59d', enabled: true } });
  await expect.element(use).toHaveAttribute('aria-checked', 'true');
  expect(sent.some(call => call.url !== '/api/provider-order')).toBe(false);
  const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('the last account cannot move down, and a move to either end leaves the focus on the other button', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"ordered":2}')));
  const props = { signIns: signIns('connected', 'notConnected'), accounts: accounts.slice(0, 2), keys: keys({ keys: [] }) };
  const screen = await providers(props);
  await expect.element(screen.getByRole('button', { name: 'Move ChatGPT 2 down' })).toBeDisabled();
  await screen.getByRole('button', { name: 'Move ChatGPT 2 up' }).click();
  await expect.poll(() => refresh.mock.calls.length).toBe(1);
  // The page reads the new order, as the refresh does.
  await screen.rerender(tree({ ...props, order: { 'openai-codex:61b59d': { place: 0, enabled: true }, 'openai-codex:86c091': { place: 1, enabled: true } } }));
  expect(rows()[0]).toBe(`ChatGPT 2 ${en.providersLimit}`);
  await expect.element(screen.getByRole('button', { name: 'Move ChatGPT 2 up' })).toBeDisabled();
  await expect.poll(() => document.activeElement?.getAttribute('aria-label')).toBe('Move ChatGPT 2 down');
});

test('a switch the server refuses goes back and says why; a Manager reads the place and the switch with no control', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"error":"providerNotAllowed"}', { status: 403 })));
  const screen = await providers({ signIns: signIns('connected', 'notConnected'), accounts: accounts.slice(0, 1) });
  const use = screen.getByRole('switch', { name: en.providersUseLabel.replace('{0}', 'ChatGPT') });
  await use.click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.providersOrderNotAllowed);
  await expect.element(use).toHaveAttribute('aria-checked', 'true');
  expect(refresh).not.toHaveBeenCalled();
  await screen.unmount();
  await providers({ owner: false, signIns: signIns('connected', 'notConnected'), accounts: accounts.slice(0, 2), order: { 'openai-codex:86c091': { place: 1, enabled: false } } });
  expect(document.querySelectorAll('#md-providers [role="switch"], #md-providers .pv-move').length).toBe(0);
  // Its place is among the placed ones: the only one placed comes first, wherever its number was.
  expect(rows()[0]).toBe(`ChatGPT ${en.providersOff}`);
  expect(placeOf('pv-d-sub-openai-codex-86c091')).toBe('1 of 3');
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-place-state')?.textContent).toBe(en.providersOff);
});

test('an order the database did not answer reads as unread, never as every account on, and draws no place or switch', async () => {
  await providers({ signIns: signIns('connected', 'notConnected'), accounts: accounts.slice(0, 2), order: null });
  // The Engine's order, and no row says switched on or off.
  expect(rows()).toEqual([`ChatGPT ${en.providersWorking}`, `ChatGPT 2 ${en.providersLimit}`, `Anthropic ${en.providersWorking}`, en.providersAdd]);
  expect(document.querySelector('#pv-d-sub-openai-codex-86c091-place-unread')?.textContent).toBe(`${en.providersOrderUnread} ${en.tryAgain}`);
  expect(document.querySelectorAll('#md-providers .pv-move, #md-providers [id$="-place-switch"]').length).toBe(0);
});

// #4163: each subscription account shows the email it is signed in with under its name, or "Email not
// known"; a key has neither. The server leaves the email out for a Member, so their rows have no email line.
test('a subscription account shows its signed-in email, an unknown email says so, and a key has neither', async () => {
  const withEmails: SubscriptionAccount[] = [
    { provider: 'openai-codex', account: '86c091', exhausted: false, email: 'person@example.com' },
    { provider: 'openai-codex', account: '61b59d', exhausted: false, email: null },
    { provider: 'anthropic', account: 'c1a2u3', exhausted: false, email: 'claude@example.com' },
  ];
  await providers({ signIns: signIns('connected', 'connected'), accounts: withEmails });
  expect(rows()).toEqual([`ChatGPT person@example.com ${en.providersWorking}`, `ChatGPT 2 ${en.providersEmailUnknown} ${en.providersWorking}`,
    `Claude claude@example.com ${en.providersWorking}`, `Anthropic ${en.providersWorking}`, en.providersAdd]);
  expect(document.querySelector('#pv-row-key-anthropic-email')).toBeNull();
  document.body.innerHTML = '';
  // A Member's answer has no email property: neither line is drawn.
  await providers({ owner: false, signIns: signIns('connected', 'connected'), accounts: accounts.slice(0, 3) });
  expect(rows()).toEqual([`ChatGPT ${en.providersWorking}`, `ChatGPT 2 ${en.providersLimit}`, `Claude ${en.providersWorking}`, `Anthropic ${en.providersWorking}`]);
  expect(document.querySelector('[id$="-email"]')).toBeNull();
});

test('a long email wraps on a phone and never widens the page', async () => {
  const long = `${'a'.repeat(120)}@example.com`;
  await providers({ signIns: signIns('connected', 'notConnected'), accounts: [{ provider: 'openai-codex', account: '86c091', exhausted: false, email: long }] }, 390);
  const line = document.querySelector<HTMLElement>('#pv-row-sub-openai-codex-86c091-email');
  expect(line?.textContent).toBe(long);
  expect(line?.getAttribute('title')).toBe(long);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  expect(line?.scrollWidth).toBeLessThanOrEqual(line?.clientWidth ?? 0);
});

test('a usage read for a replaced account says it is being read until the new number lands', async () => {
  const usage: ProvidersUsage = { providers: { 'openai-codex': 'reading' }, accounts: {} };
  await providers({ signIns: signIns('connected', 'notConnected'), accounts: [{ provider: 'openai-codex', account: '86c091', exhausted: false }], usage });
  const detail = document.querySelector('#pv-d-sub-openai-codex-86c091');
  expect(detail?.querySelector('#pv-d-sub-openai-codex-86c091-usage')?.textContent).toContain(en.providersUsageReading);
  expect(detail?.querySelector('[role="meter"]')).toBeNull();
});

test('finishing a sign-in names the email that was connected, and another account names its own email', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>; sent.push(body);
    const answer = body.intent === 'start' ? { session: 'session-email', code: 'ABCD-1234', link: 'https://sign-in.example/device', interval: 1 }
      : { status: 'approved', email: 'new@example.com', accounts: ['86c091', '61b59d'], emails: { '86c091': 'old@example.com', '61b59d': 'new@example.com' } };
    return Promise.resolve(new Response(JSON.stringify(answer)));
  });
  const screen = await providers({ signIns: signIns('connected', 'notConnected'), accounts: accounts.filter(row => row.provider === 'openai-codex') });
  await screen.getByRole('button', { name: en.providersSignInAgainLabel.replace('{0}', 'ChatGPT') }).click();
  await expect.poll(() => sent.length, { timeout: 5000 }).toBe(2);
  await expect.element(page.getByText(en.signInDoneAs.replace('{0}', 'old@example.com'))).toBeVisible();
  await screen.unmount();
  refresh.mockReset();
});

// #4465: a state every account shares is said once, beside the heading; when they differ each row says its own; and one the
// status part above says already is not said again. A long list of Agents on an account is a count that opens to their names.
test('a state every account shares is said once, and the Agents on an account are a count that opens', async () => {
  const two: SubscriptionAccount[] = [{ provider: 'openai-codex', account: '86c091', exhausted: false }, { provider: 'openai-codex', account: '61b59d', exhausted: false }];
  const agents: AnsweringAgent[] = ['Lead', 'Ads', 'SEO', 'Email'].map((name, at) => ({ id: `a${at}`, name, model: 'openai-codex/gpt-5', fallback: { model: null } }));
  const seen = () => document.querySelector('#pv-row-sub-openai-codex-86c091-state')!.parentElement!.classList.contains('sr-only');
  const props = { signIns: signIns('connected', 'notConnected'), keys: keys({ keys: [] }), agents };
  const screen = await providers({ ...props, accounts: two });
  expect(document.querySelector('#pv-shared')?.textContent).toBe(en.providersWorking);
  expect(seen()).toBe(true);
  const names = screen.getByText('Lead, Ads, SEO, Email');
  await expect.element(names).not.toBeVisible();
  await screen.getByText(en.settingsModelsEachValueFew.replace('{0}', '4')).click();
  await expect.element(names).toBeVisible();
  await screen.rerender(tree({ ...props, accounts: [two[0], { ...two[1], exhausted: true }] }));
  await expect.poll(seen).toBe(false);
  expect(document.querySelector('#pv-shared')).toBeNull();
});

// #4465: a reader who may change nothing gets no empty line where a healthy account's Status was, and an account only
// partly connected still says so when the status part above is not sure the Agents answer.
test('a healthy account draws no empty line for a Manager, and "partly connected" is never left unsaid', async () => {
  const screen = await providers({ owner: false, signIns: signIns('connected', 'notConnected') });
  await expect.poll(() => details().length).toBe(2);
  expect([...document.querySelectorAll<HTMLElement>('.pv-detail .panel-row')].filter(row => row.checkVisibility() && !row.innerText.trim()).map(row => row.outerHTML)).toEqual([]);
  await screen.unmount();
  await render(<div className="gw"><div className="sov"><CompanyProviders company={company} companyName={companyName} owner keys={keys({ keys: [] })} unsureSaid
    subscriptions={{ available: true, signIns: signIns('someAgentsOnly', 'notConnected'), accounts: null, keysOut: null, noEngine: false }}/></div></div>);
  const state = () => [...document.querySelectorAll<HTMLElement>('#md-providers [id^="pv-row-"][id$="-state"]')];
  await expect.poll(() => state().map(each => each.textContent)).toEqual([en.providersPartly]);
  expect(state()[0].closest('.sr-only')).toBeNull();
});

// A provider that also needs an address gtmworks does not set (ADR 0076): a key already held can only be removed.
test('a held key of a provider that needs its own address says so, with Remove and no Change key', async () => {
  await providers({ signIns: signIns('notConnected', 'notConnected'), keys: keys({ keys: [{ provider: 'lmstudio', label: 'LM Studio', set: true, needsAddress: true }] }) });
  expect(document.querySelector('#mdl-key-row-lmstudio')?.textContent).toBe(en.providersNeedsAddress);
  expect(buttons('pv-d-key-lmstudio')).toContain(en.providersRemoveLabel.replace('{0}', 'LM Studio'));
  expect(buttons('pv-d-key-lmstudio')).not.toContain(en.providersChangeKeyLabel.replace('{0}', 'LM Studio'));
});
