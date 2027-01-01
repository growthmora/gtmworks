import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { AgentsStatus } from '@/app/settings-providers-status';
import type { AgentModels } from '@/app/settings-models';
import { ToastHost } from '@/app/toast';
import { agentsAnswering, type AnsweringAccount } from '@/lib/agents-answering.mjs';
import { messages as appMessages } from '@/lib/i18n.mjs';
const en = appMessages;
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #2705: Settings › Providers opens on whether the Agents can answer, in one of four states, each with the one press that
// helps: all answer (Check now), some on the Fallback model (Let them wait without a fallback), some stopped (Continue
// them on a working model, with Undo, or open the account) and not sure (Try again). The Agents the heading does not speak for
// are gathered under their state, said once, stopped first (#4465).
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings' }));
afterEach(() => { vi.unstubAllGlobals(); });

const back = '2026-12-13T19:40:00.000Z';
// A time as Settings says it: the hour alone when it is today, the weekday and hour within the next six days, and the day
// and month with the hour further away or already past on another day (#4159).
const clock = (iso: string) => {
  const date = new Date(iso); const today = new Date();
  const days = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
  const format: Intl.DateTimeFormatOptions = days === 0 ? { hour: 'numeric', minute: '2-digit' }
    : days > 0 && days <= 6 ? { weekday: 'short', hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' };
  return new Intl.DateTimeFormat('en', format).format(date);
};
const agent = (id: string, name: string, model: string, fallback: string | null = null): AgentModels =>
  ({ id, name, own: true, choosable: true, model, effort: null, settings: [], fallback: { model: fallback } });
const options = [{ provider: 'anthropic', providerName: 'Anthropic', model: 'claude-opus-4-6' }, { provider: 'openai-codex', providerName: 'ChatGPT', model: 'gpt-5' }];
const names: Record<string, string> = { anthropic: 'Claude', 'openai-codex': 'ChatGPT' };
const claude = (out: boolean | null, on = true): AnsweringAccount => ({ provider: 'anthropic', on, out });
const chatgpt: AnsweringAccount = { provider: 'openai-codex', on: true, out: false };
type Draw = { company: string, agents: AgentModels[], accounts: AnsweringAccount[] | null, limits?: Record<string, string>, owner?: boolean, checkedAt?: number };
const draw = ({ company, agents, accounts, limits = {}, owner = true, checkedAt = Date.parse('2026-12-13T18:05:00Z') }: Draw, handlers = { check: vi.fn(), openAccount: vi.fn() }) => {
  const answering = agentsAnswering({ agents: agents.map(({ id, name, model, fallback }) => ({ id, name, model, fallback: fallback ?? null })), accounts, known: ['anthropic', 'openai-codex'], limits, options });
  return render(<><ToastHost/>
    <AgentsStatus company={company} owner={owner} answering={answering} unread={false} agents={agents} readAt={Date.now()} providerName={provider => provider ? names[provider] ?? provider : ''}
      keyed={() => false} checkedAt={checkedAt} check={handlers.check} openAccount={handlers.openAccount} addAccount={null}/></>);
};
const head = () => document.querySelector('#md-status-h')?.textContent;
const line = () => document.querySelector('#md-status-line')?.textContent;
const rows = () => [...document.querySelectorAll<HTMLElement>('.pvs-agent')].map(row => [row.id.replace('md-status-', ''), row.dataset.state, row.closest('[aria-label] > li')?.querySelector('.pvs-state')?.textContent]);

test('all answering: the heading says so with when it was last checked, no Agent is listed under it, and Check now reads again', async () => {
  const handlers = { check: vi.fn(), openAccount: vi.fn() };
  const screen = await draw({ company: 'c-all', agents: [agent('a1', 'Lead', 'anthropic/claude-opus-4-6'), agent('a2', 'Coder', 'openai-codex/gpt-5')], accounts: [claude(false), chatgpt] }, handlers);
  expect(head()).toBe(en.settingsStatusAll);
  expect(document.querySelector('.pvs-mark')?.classList.contains('pvs-mark--all')).toBe(true);
  expect(line()).toBe(en.settingsStatusLastCheck.replace('{0}', clock('2026-12-13T18:05:00Z')));
  expect(rows()).toEqual([]);
  await screen.getByRole('button', { name: en.settingsStatusCheck }).click();
  expect(handlers.check).toHaveBeenCalledTimes(1);
});

test('on the Fallback model: how many, on which model, until when, and Let them wait sets the Fallback model to None', async () => {
  const sent: object[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return Promise.resolve(new Response(JSON.stringify({ model: null, agents: [] }))); });
  const screen = await draw({ company: 'c-fallback', agents: [agent('a1', 'Lead', 'anthropic/claude-opus-4-6', 'openai-codex/gpt-5'), agent('a2', 'Coder', 'openai-codex/gpt-5', 'openai-codex/gpt-5')],
    accounts: [claude(true), chatgpt], limits: { anthropic: back } });
  expect(head()).toBe(en.settingsStatusAll);
  expect(document.querySelector('.pvs-mark')?.classList.contains('pvs-mark--fallback')).toBe(true);
  expect(line()).toBe(en.settingsStatusOnFallbackUntilOne.replace('{1}', 'gpt-5').replace('{2}', 'Claude').replace('{3}', clock(back)));
  expect(rows()).toEqual([['a1', 'fallback', en.settingsStatusAgentForNow.replace('{0}', 'gpt-5')]]);
  await screen.getByRole('button', { name: en.settingsStatusWait }).click();
  await expect.poll(() => sent).toEqual([{ company: 'c-fallback', value: null }]);
});

test('stopped: how many, why and when the account is back, the stopped Agents first; Continue sets the Fallback model and Undo puts it back', async () => {
  const sent: { value: string | null }[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { value: string | null };
    sent.push(body);
    return Promise.resolve(new Response(JSON.stringify({ model: body.value, savedAt: Date.now(), agents: ['a1', 'a2', 'a3'].map(id => ({ agent: id, name: id, outcome: 'written' })) })));
  });
  const handlers = { check: vi.fn(), openAccount: vi.fn() };
  const agents = [agent('a3', 'Coder', 'openai-codex/gpt-5'), agent('a1', 'Lead', 'anthropic/claude-opus-4-6'), agent('a2', 'Ads', 'anthropic/claude-opus-4-6')];
  const props = { company: 'c-stopped', agents, accounts: [claude(true), chatgpt], limits: { anthropic: back } };
  const screen = await draw(props, handlers);
  expect(head()).toBe(en.settingsStatusStoppedTwo);
  expect(document.querySelector('.pvs-mark')?.classList.contains('pvs-mark--stopped')).toBe(true);
  expect(line()).toBe(`${en.settingsStatusLimitUntil.replace('{0}', 'Claude').replace('{1}', clock(back))} ${en.settingsStatusNoFallback}`);
  expect(rows()).toEqual([['a1', 'stopped', en.settingsStatusAgentStoppedUntil.replace('{0}', clock(back))], ['a2', 'stopped', en.settingsStatusAgentStoppedUntil.replace('{0}', clock(back))]]);
  expect(document.querySelectorAll('.pvs-state')).toHaveLength(1);
  // Open the account goes to its row.
  await screen.getByRole('button', { name: en.settingsStatusOpen.replace('{0}', 'Claude') }).click();
  expect(handlers.openAccount).toHaveBeenCalledWith('anthropic');
  // Continue them on the model a working Agent runs on: the Fallback model of every Agent, at once.
  await screen.getByRole('button', { name: en.settingsStatusContinue.replace('{0}', 'gpt-5') }).click();
  await expect.poll(() => sent).toEqual([{ company: 'c-stopped', value: 'openai-codex/gpt-5' }]);
  // The status reads the Fallback model each Agent now holds: they answer on it until Claude is back.
  await screen.rerender(<><ToastHost/>
    <AgentsStatus company="c-stopped" owner answering={agentsAnswering({ agents: agents.map(({ id, name, model }) => ({ id, name, model, fallback: { model: 'openai-codex/gpt-5' } })), accounts: props.accounts, known: ['anthropic', 'openai-codex'], limits: props.limits, options })}
      unread={false} agents={agents} readAt={Date.now()} providerName={provider => provider ? names[provider] : ''} keyed={() => false} checkedAt={0} check={handlers.check} openAccount={handlers.openAccount} addAccount={null}/></>);
  expect(head()).toBe(en.settingsStatusAll);
  // Undo, in the toast, applies what they held before: no Fallback model.
  await page.getByRole('button', { name: en.settingsUndo }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual({ company: 'c-stopped', value: null, undo: { agents: ['a1', 'a2', 'a3'], holds: 'openai-codex/gpt-5' } });
  await expect.element(page.getByText(en.settingsUndone)).toBeVisible();
});

test('stopped Agents that have a Fallback model on an account that is out too are not said to have none, and Agents that held different Fallback models get no Undo', async () => {
  const sent: { value: string | null }[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { value: string | null };
    sent.push(body);
    return Promise.resolve(new Response(JSON.stringify({ model: body.value, savedAt: Date.now(), agents: ['a1', 'a2', 'a3'].map(id => ({ agent: id, name: id, outcome: 'written' })) })));
  });
  const screen = await draw({ company: 'c-held', agents: [agent('a1', 'Lead', 'anthropic/claude-opus-4-6', 'anthropic/claude-sonnet-4-6'), agent('a2', 'Ads', 'anthropic/claude-opus-4-6'),
    agent('a3', 'Coder', 'openai-codex/gpt-5')], accounts: [claude(true), chatgpt], limits: { anthropic: back } });
  expect(head()).toBe(en.settingsStatusStoppedTwo);
  expect(line()).toBe(en.settingsStatusLimitUntil.replace('{0}', 'Claude').replace('{1}', clock(back)));
  // Continue saves, and its toast offers no Undo: one value written back over all three would undo what Lead held.
  await screen.getByRole('button', { name: en.settingsStatusContinue.replace('{0}', 'gpt-5') }).click();
  await expect.poll(() => sent).toEqual([{ company: 'c-held', value: 'openai-codex/gpt-5' }]);
  await expect.poll(() => document.querySelector('.toast')).not.toBeNull();
  expect(document.querySelector('.toast__act')).toBeNull();
});

test('a Continue that reached some Agents only names the others, and Continue tries them again', async () => {
  const sent: { value: string | null }[] = [];
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { value: string | null };
    sent.push(body);
    const outcomes = sent.length === 1 ? [{ agent: 'a1', name: 'Lead', outcome: 'written' }, { agent: 'a2', name: 'Ads', outcome: 'unreachable' }]
      : [{ agent: 'a1', name: 'Lead', outcome: 'unchanged' }, { agent: 'a2', name: 'Ads', outcome: 'written' }];
    return Promise.resolve(new Response(JSON.stringify({ model: body.value, savedAt: Date.now(), agents: outcomes })));
  });
  const screen = await draw({ company: 'c-missed', agents: [agent('a1', 'Lead', 'anthropic/claude-opus-4-6'), agent('a2', 'Ads', 'anthropic/claude-opus-4-6'), agent('a3', 'Coder', 'openai-codex/gpt-5')],
    accounts: [claude(true), chatgpt], limits: { anthropic: back } });
  const go = () => screen.getByRole('button', { name: en.settingsStatusContinue.replace('{0}', 'gpt-5') }).click();
  await go();
  await expect.poll(() => document.querySelector('#md-status-missed')?.textContent).toBe(en.settingsApplyNotWritten.replace('{0}', 'Ads'));
  await go();
  await expect.poll(() => sent.length).toBe(2);
  await expect.poll(() => document.querySelector('#md-status-missed')).toBeNull();
});

test('stopped by an account switched off or removed says which, and a member gets no Continue', async () => {
  const lead = agent('a1', 'Lead', 'anthropic/claude-opus-4-6');
  const off = await draw({ company: 'c-off', agents: [lead, agent('a2', 'Coder', 'openai-codex/gpt-5')], accounts: [claude(false, false), chatgpt], owner: false });
  expect(head()).toBe(en.settingsStatusStoppedOne);
  expect(line()).toBe(`${en.settingsStatusOff.replace('{0}', 'Claude')} ${en.settingsStatusNoFallback}`);
  expect(rows()[0]).toEqual(['a1', 'stopped', en.settingsStatusAgentStopped]);
  expect(document.querySelector('#md-status-continue')).toBeNull();
  await off.unmount();
  await draw({ company: 'c-removed', agents: [lead, agent('a2', 'Coder', 'openai-codex/gpt-5')], accounts: [chatgpt] });
  expect(head()).toBe(en.settingsStatusStoppedOne);
  expect(line()).toBe(`${en.settingsStatusRemoved.replace('{0}', 'Claude')} ${en.settingsStatusNoFallback}`);
  expect(document.querySelector('#md-status-continue')?.textContent).toBe(en.settingsStatusContinue.replace('{0}', 'gpt-5'));
  expect(document.querySelector('#md-status-open')?.textContent).toBe(en.settingsStatusAddAccount.replace('{0}', 'Claude'));
});

test('not sure: the heading names who, when the last answer came, and Try again reads again', async () => {
  const handlers = { check: vi.fn(), openAccount: vi.fn() };
  const screen = await draw({ company: 'c-unsure', agents: [agent('a1', 'Lead', 'anthropic/claude-opus-4-6'), agent('a2', 'Coder', 'openai-codex/gpt-5')], accounts: [claude(null), chatgpt] }, handlers);
  expect(head()).toBe(en.settingsStatusUnsure.replace('{0}', 'Lead'));
  expect(document.querySelector('.pvs-mark')?.classList.contains('pvs-mark--unknown')).toBe(true);
  expect(line()).toBe(en.settingsStatusLastAnswer.replace('{0}', clock('2026-12-13T18:05:00Z')));
  expect(rows()).toEqual([]);
  await screen.getByRole('button', { name: en.settingsStatusRetry }).click();
  expect(handlers.check).toHaveBeenCalledTimes(1);
  await screen.unmount();
  // Accounts that could not be read leave every Agent not sure.
  await draw({ company: 'c-unread', agents: [agent('a1', 'Lead', 'anthropic/claude-opus-4-6')], accounts: null });
  expect(head()).toBe(en.settingsStatusUnsure.replace('{0}', en.settingsStatusTheAgents));
});

test('Try again leaves the keyboard on the button that takes its place once the read is answered', async () => {
  const agents = [agent('a1', 'Lead', 'anthropic/claude-opus-4-6')];
  const card = (accounts: Parameters<typeof agentsAnswering>[0]['accounts'], at = 1) => <><ToastHost/>
    <AgentsStatus company="c-kept" owner answering={agentsAnswering({ agents: agents.map(({ id, name, model }) => ({ id, name, model, fallback: null })), accounts, known: ['anthropic', 'openai-codex'], limits: {}, options })}
      unread={false} agents={agents} readAt={at} providerName={provider => provider ? names[provider] ?? provider : ''} keyed={() => false} checkedAt={0} check={() => {}} openAccount={() => {}} addAccount={null}/></>;
  const screen = await render(card(null));
  (document.querySelector('#md-status-retry') as HTMLButtonElement).focus();
  await userEvent.keyboard('{Enter}');
  // The page draws the card again while the read is out, its button still there.
  await screen.rerender(card(null, 2));
  await screen.rerender(card([claude(false)]));
  await expect.poll(() => document.activeElement?.id).toBe('md-status-check');
});

// #4360
test('an account whose sign-in ended is the reason said, with the way to it', async () => {
  const screen = await draw({ company: 'c-signed-out', agents: [agent('a1', 'Lead', 'anthropic/claude-opus-4-6')], accounts: [{ ...claude(true), dead: true }] });
  await expect.element(screen.getByText('The Claude account is signed out. Sign in again to bring them back. ' + en.settingsStatusNoFallback)).toBeVisible();
  await expect.element(screen.getByRole('button', { name: en.settingsStatusOpen.replace('{0}', 'Claude') })).toBeVisible();
});

// #4465: a state every Agent shares is the heading's own, so it is not said again under each of them.
test('every Agent stopped for one reason is said by the heading alone', async () => {
  await draw({ company: 'c-every', agents: [agent('a1', 'Lead', 'anthropic/claude-opus-4-6'), agent('a2', 'Ads', 'anthropic/claude-opus-4-6')], accounts: [claude(true)], limits: { anthropic: back } });
  expect(head()).toBe(en.settingsStatusStoppedTwo);
  expect(rows()).toEqual([]);
});

test('a long Arabic Agent name is cut inside the card on a phone, never drawn past it', async () => {
  await page.viewport(390, 844);
  const name = 'مساعد التسويق الرقمي والإعلانات المدفوعة وإدارة المحتوى على كل المنصات الاجتماعية';
  const agents = [agent('a1', name, ''), agent('a2', 'Coder', 'openai-codex/gpt-5')];
  const answering = agentsAnswering({ agents: agents.map(({ id, name, model }) => ({ id, name, model, fallback: null })), accounts: [chatgpt], known: ['anthropic', 'openai-codex'], limits: {}, options });
  await render(<div className="gw" dir="ltr"><div className="sov" style={{ width: 360 }}>
    <AgentsStatus company="c-long" owner answering={answering} unread={false} agents={agents} readAt={Date.now()} providerName={() => 'Claude'}
      keyed={() => false} checkedAt={0} check={vi.fn()} openAccount={vi.fn()} addAccount={null}/></div></div>);
  const right = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().right;
  await expect.poll(() => document.querySelector('.pvs-agent__name')).not.toBeNull();
  expect(right('.pvs-agent__name')).toBeLessThanOrEqual(right('.pvs-card'));
});
