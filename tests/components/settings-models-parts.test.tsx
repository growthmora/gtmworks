import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ModelsParts } from '@/app/settings-models-parts';
import { messages as appMessages } from '@/lib/i18n.mjs';
import { settingsReads } from '@/lib/settings-part-queue.mjs';
import { fakeClock, nextTask, untilDrawn } from './fake-clock';
const en = appMessages;
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #791 (ADR 0030): Settings → Models draws at once and each part the Engine backs fills in from its own read. A part
// still on its first read says so; a part whose read fails with no good read shows its own line, and the other parts
// stay; a failed read that has a last good read keeps it and says it is read again.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings' }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); for (const part of Object.keys(asks)) delete asks[part]; });

const options = [{ provider: 'anthropic', providerName: 'Anthropic', model: 'claude-opus-4-6' }];
const read = {
  signIns: { profile: 'default', profiles: ['default'], signIns: { 'openai-codex': { state: 'notConnected', flow: 'device_code' }, anthropic: { state: 'notConnected', flow: 'external' } }, accounts: [], keysOut: [] },
  keysOut: { keysOut: [] },
  models: { models: { default: { model: 'anthropic/claude-opus-4-6', options }, agents: [{ id: 'a1', name: 'Lead', own: true, choosable: true, model: 'anthropic/claude-opus-4-6', effort: null, settings: [], fallback: { model: null } }] } },
  keys: { keys: [{ provider: 'anthropic', label: 'Anthropic', set: true }], waiting: null, leftover: null, unknown: null },
  providers: { anthropic: [{ model: 'claude-opus-4-6', enabled: true }] },
  speech: { provider: null, missing: [] },
  images: { options: [], agents: { a1: { name: null } } },
} as Record<string, unknown>;
// Each part answers as `answer` says: a body, a failure, never (out until its own signal ends it, as the browser's is), or
// cut: its head came and its body never ends. `asks` counts each part's requests, so a test can wait
// for a read to be asked and answered before it checks what that read did.
const asks: Record<string, number> = {};
const settled = (part: string, count: number) => expect.poll(() => asks[part] ?? 0, { timeout: 8000 }).toBeGreaterThanOrEqual(count);
const stub = (answer: (part: string) => object | Promise<object> | 'fail' | 'never' | 'cut') => vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  const { searchParams: asked, pathname } = new URL(url, 'http://x');
  // A route that names no part (Mixture of Agents' own) is counted by its path.
  const part = asked.get('part') ?? pathname;
  // The browser's ask for what the web process kept of a part (`kept=1`, #2477) is not counted: only the part's reads are.
  if (asked.get('kept') !== '1') asks[part] = (asks[part] ?? 0) + 1;
  const given = answer(part);
  if (given === 'never') return new Promise<Response>((_, refuse) => init?.signal?.addEventListener('abort', () => refuse(init.signal!.reason)));
  if (given === 'cut') return Promise.resolve(new Response(new ReadableStream(), { status: 200 }));
  if (given === 'fail') return Promise.resolve(new Response('{"error":"settingFailed"}', { status: 502 }));
  // A read the test answers later: it holds the browser's queue of reads asked again until then, as 'never' would for good.
  if (given instanceof Promise) return given.then(body => new Response(JSON.stringify({ data: body, readAt: Date.now() }), { status: 200 }));
  return Promise.resolve(new Response(JSON.stringify({ data: given, readAt: Date.now() }), { status: 200 }));
});
const draw = (company: string, asked = 1) => render(<>
  <ModelsParts company={company} companyName="PQ Learning" owner names={{}} order={{}} defaultEffort="medium" asked={asked}/>
</>);

// #4510: what the Agents make images with takes the Engine a second or more for a Company of 18 Agents. It fills one row, so
// the models draw without it. #4749: that row waits for no other part of the screen either: speech, and Mixture of Agents,
// which is asked once the models have drawn, are still being read here when it is answered.
test('the models draw while what makes images is still being read, and that row waits for no other part', async () => {
  let answerImages = (_: object) => {}; const images = new Promise<object>(done => { answerImages = done; });
  let answerOthers = (_: object) => {}; const others = new Promise<object>(done => { answerOthers = done; });
  stub(part => part === '/api/moa' || part === 'speech' ? others : part === 'images' ? images : read[part] as object);
  await draw('10000000-0000-0000-0000-000000004510');
  const value = () => document.querySelector('#md-images-value')?.textContent;
  await expect.poll(value).toBe(en.settingsPartReading);
  await settled('/api/moa', 1);
  await settled('images', 1);
  answerImages(read.images as object);
  await expect.poll(value).toBe(en.settingsImagesNone);
  expect(asks.images).toBe(1);
  // The browser's queue of reads is the file's own: what is still held is let go before the next test.
  answerOthers({});
});

// #3884: the quota is read apart from the sign-ins and asked behind the screen's controls, never as a reason to wait
// before the accounts and the status draw; it fills the key states in when it answers. #4660: until it does, the page says
// it is checking, never that it is not sure, on the page's first drawing and on each one after it.
const quotaApart = (quota: () => Promise<object | null>, given: Record<string, unknown> = read) => {
  const withoutQuota = { ...given.signIns as object } as Record<string, unknown>;
  delete withoutQuota.keysOut;
  const seen = { asks: 0 };
  vi.stubGlobal('fetch', (url: string) => {
    const asked = new URL(url, 'http://x').searchParams;
    if (asked.get('kept') === '1') return Promise.resolve(new Response(JSON.stringify({ kept: false }), { status: 200 }));
    if (asked.get('part') === 'keysOut') {
      seen.asks++;
      return quota().then(body => body ? new Response(JSON.stringify({ data: body, readAt: Date.now() }), { status: 200 }) : new Response('{"error":"settingFailed"}', { status: 502 }));
    }
    const data = asked.get('part') === 'signIns' ? withoutQuota : given[asked.get('part')!] as object;
    return Promise.resolve(new Response(JSON.stringify({ data, readAt: Date.now() }), { status: 200 }));
  });
  return seen;
};
const held = () => { let answer: (body: object | null) => void = () => {}; const pending = new Promise<object | null>(done => { answer = done; }); return { pending, answer }; };
const heading = () => document.querySelector('#md-status-h')?.textContent;
const keyState = () => document.querySelector('#pv-row-key-anthropic-state')?.textContent;
const checking = async () => {
  // The heading alone says it: a page drawn with kept reads says «Reading…» nowhere (tests/settings-part-kept.spec.ts).
  await expect.poll(keyState).toBe('');
  await expect.poll(heading).toBe(en.settingsStatusReading);
  expect(document.querySelector('#md-status [data-state="reading"]')).not.toBeNull();
  expect(document.querySelector('#md-status-retry')).toBeNull();
  expect(document.body.textContent).not.toContain(en.providersUnsure);
  expect(document.querySelector('#pv-read-again')).toBeNull();
};

test('the quota is its own read when the sign-ins do not carry it, and reading it first is no read again', async () => {
  let quota = held();
  const seen = quotaApart(() => quota.pending);
  const screen = await draw('co-quota-apart-3884');
  await checking();
  await expect.poll(() => seen.asks, { timeout: 8000 }).toBe(1);
  await checking();
  quota.answer({ keysOut: [], agentsOut: { a1: {} } });
  await expect.poll(heading).toBe(en.settingsStatusAll);
  expect(keyState()).toBe(en.providersWorking);
  // Drawn again after a save, the quota is read again for that drawing: checking once more, not unsure.
  quota = held();
  await screen.rerender(<><ModelsParts company="co-quota-apart-3884" companyName="PQ Learning" owner names={{}} order={{}} defaultEffort="medium" asked={2}/></>);
  await expect.poll(() => seen.asks, { timeout: 8000 }).toBe(2);
  await checking();
  quota.answer({ keysOut: ['anthropic'], agentsOut: { a1: { anthropic: null } } });
  await expect.poll(keyState).toBe(en.providersLimit);
  expect(heading()).toBe(en.settingsStatusStoppedOne);
  await screen.unmount();
});

test('a first read of the quota that fails is not sure, and is said to be read again', async () => {
  const quota = held();
  quotaApart(() => quota.pending);
  await draw('co-quota-failed-4660');
  await checking();
  quota.answer(null);
  await expect.poll(heading).toBe(en.settingsStatusUnsure.replace('{0}', en.settingsStatusTheAgents));
  expect(document.querySelector('#md-status-retry')?.textContent).toBe(en.settingsStatusRetry);
  expect(keyState()).toMatch(new RegExp(`^${en.providersUnsure}`));
});

test('an Agent stopped by a removed account is said at once, while one on a key is still being checked', async () => {
  const agent = (read.models as { models: { agents: object[] } }).models.agents[0];
  const agents = [agent, { ...agent, id: 'a2', name: 'Ads', own: false, model: 'openai-codex/gpt-5' }];
  const quota = held();
  quotaApart(() => quota.pending, { ...read, models: { models: { default: { model: 'anthropic/claude-opus-4-6', options }, agents } } });
  await draw('co-quota-stopped-4660');
  await expect.poll(heading).toBe(en.settingsStatusStoppedOne);
  const states = [...document.querySelectorAll('.pvs-states > li')].map(row => [row.querySelector('.pvs-state')?.textContent, row.querySelector('.pvs-agents')?.textContent]);
  expect(states).toEqual([[en.settingsStatusAgentStopped, expect.stringContaining('Ads')], [en.settingsPartReading, expect.stringContaining('Lead')]]);
  quota.answer({ keysOut: [], agentsOut: { a1: {}, a2: {} } });
  await expect.poll(() => document.querySelectorAll('.pvs-states > li').length).toBe(1);
});

test(`a part on its first read says so while the others fill in`, async () => {
  stub(part => part === 'signIns' ? 'never' : read[part] as object);
  const screen = await draw('co-first');
  await expect.poll(() => document.querySelector('#md-default-value')?.textContent).toBe('claude-opus-4-6');
  await expect.element(screen.getByText(en.settingsPartReading).first()).toBeVisible();
});

test('a failed read with no good read shows its own line and the other parts stay', async () => {
  stub(part => part === 'models' ? 'fail' : read[part] as object);
  const screen = await draw('co-failed');
  // #2705: the status part is not sure whether the Agents answer, and Models and settings says why.
  await expect.poll(() => document.querySelector('#md-status-h')?.textContent).toBe(en.settingsStatusUnsure.replace('{0}', en.settingsStatusTheAgents));
  expect(document.querySelector('#md-status-retry')?.textContent).toBe(en.settingsStatusRetry);
  await expect.element(screen.getByRole('region', { name: en.settingsModelsAndSettings }).getByText(en.settingsModelsUnread)).toBeVisible();
  await expect.element(screen.getByText(en.settingsVoiceRow)).toBeVisible();
  await expect.element(screen.getByText(en.settingsPartReadAgain)).not.toBeInTheDocument();
});

// #2610: an Engine that is up but slow answers no sign-in. Providers says it cannot check the sign-in now and is reading it
// again, never that the Engine is not running or that the install owner can start it; once the Engine answers, the list fills in.
test('a slow Engine\'s unknown sign-ins are read again, never told as an Engine that is not running', async () => {
  let slow = true;
  stub(part => part === 'signIns' && slow ? { profile: 'default', profiles: ['default'], signIns: null } : read[part] as object);
  const screen = await draw('co-slow-2610');
  await expect.element(screen.getByRole('status').filter({ hasText: en.settingsPartReadAgain })).toBeVisible();
  expect(document.querySelector('#pv-no-profile')?.textContent).toBe(`${en.signInUnknown} ${en.tryAgain}`);
  expect(document.body.textContent).not.toContain(en.noEngine);
  slow = false;
  await expect.poll(() => document.querySelector('#pv-read-again'), { timeout: 8000 }).toBeNull();
  await expect.poll(() => document.querySelector('#pv-no-profile'), { timeout: 8000 }).toBeNull();
  expect(document.body.textContent).not.toContain(en.noEngine);
});

// #2965, #2997: a sign-in read whose key pool could not be read is a whole read of the sign-ins; the keys' quota alone is
// asked again, and the key it found out of quota is then said to be.
test('the keys\' quota whose pool was unread is read again until the pool answers', async () => {
  let pool: string[] | null = null;
  stub(part => part === 'keysOut' ? { keysOut: pool } : part === 'signIns' ? { ...read.signIns as object, keysOut: null } : read[part] as object);
  const screen = await draw('co-pool-2965');
  // #2705: a key whose pool was unread is not sure of its state, never working.
  await expect.poll(() => document.querySelector('#pv-row-key-anthropic-state')?.textContent).toMatch(new RegExp(`^${en.providersUnsure}`));
  await expect.element(screen.getByRole('status').filter({ hasText: en.settingsPartReadAgain })).toBeVisible();
  pool = ['anthropic'];
  await expect.poll(() => document.querySelector('#pv-row-key-anthropic-state')?.textContent, { timeout: 8000 }).toBe(en.providersLimit);
  await expect.poll(() => document.querySelector('#pv-read-again'), { timeout: 8000 }).toBeNull();
});

// #2997: the quota is its own read, so a pool that does not answer holds back no subscription row: an account connected
// since the last good read shows while the quota is read again.
test('an account added while the key pool fails shows at once, and only the quota is read again', async () => {
  const company = 'co-pool-2997';
  stub(part => read[part] as object);
  const first = await draw(company);
  await expect.poll(() => document.querySelector('#pv-row-key-anthropic-state')?.textContent).toBe(en.providersWorking);
  expect(document.querySelector('[id^="pv-row-sub-anthropic"]')).toBeNull();
  await first.unmount();
  const connected = { ...read.signIns as object, signIns: { 'openai-codex': { state: 'notConnected', flow: 'device_code' }, anthropic: { state: 'connected', flow: 'external' } },
    accounts: [{ provider: 'anthropic', account: 'acct-1', exhausted: false }], keysOut: null };
  stub(part => part === 'keysOut' ? { keysOut: null } : part === 'signIns' ? connected : read[part] as object);
  const again = await draw(company, 2);
  await expect.poll(() => document.querySelector('#pv-row-sub-anthropic-acct-1'), { timeout: 8000 }).not.toBeNull();
  await expect.element(again.getByRole('status').filter({ hasText: en.settingsPartReadAgain })).toBeVisible();
  // Its quota is still read again behind the list: the tree goes, so it holds no read of the next test's.
  await again.unmount();
});

// #2997: a stopped Engine's answer is definite: it replaces the list this browser kept, and says the Engine is not running.
test('a stopped Engine\'s answer replaces a kept list and says the Engine is not running', async () => {
  const company = 'co-stopped-2997';
  stub(part => read[part] as object);
  const first = await draw(company);
  await expect.poll(() => document.querySelector('#pv-row-key-anthropic-state')?.textContent).toBe(en.providersWorking);
  await first.unmount();
  stub(part => part === 'signIns' ? { profile: null, profiles: null, signIns: null, noEngine: true } : part === 'keysOut' ? { keysOut: null, noEngine: true } : read[part] as object);
  const again = await draw(company, 2);
  await expect.poll(() => document.querySelector('#sub-no-engine')?.textContent, { timeout: 8000 }).toBe(en.noEngine);
  expect(document.querySelector('#pv-read-again')).toBeNull();
  // #3109: the open tab asks again on the pause, and once the Engine is back its list replaces "isn't running".
  stub(part => read[part] as object);
  await expect.poll(() => document.querySelector('#pv-row-key-anthropic-state')?.textContent, { timeout: 8000 }).toBe(en.providersWorking);
  expect(document.querySelector('#sub-no-engine')).toBeNull();
  await again.unmount();
});

// #3109: a quota read that was good once (none out) and then fails says the list is read again, as an unread one does:
// its older marks are no answer for the keys now. A good quota read clears the line again.
test('a key quota read that fails after a good one says the list is read again', async () => {
  let quota: 'good' | 'fail' = 'good';
  stub(part => part === 'keysOut' ? quota === 'good' ? { keysOut: [] } : 'fail' : part === 'signIns' ? { ...read.signIns as object, keysOut: null } : read[part] as object);
  const screen = await draw('co-quota-3109');
  await expect.poll(() => document.querySelector('#pv-row-key-anthropic-state')?.textContent).toBe(en.providersWorking);
  expect(document.querySelector('#pv-read-again')).toBeNull();
  // The next read of the quota alone, asked by a save that draws the section again, fails.
  quota = 'fail';
  await screen.rerender(<><ModelsParts company="co-quota-3109" companyName="PQ Learning" owner names={{}} order={{}} defaultEffort="medium" asked={2}/></>);
  await expect.poll(() => document.querySelector('#pv-read-again')?.textContent, { timeout: 8000 }).toBe(`${en.settingsPartReadAgain} ${en.tryAgain}`);
  quota = 'good';
  await expect.poll(() => document.querySelector('#pv-read-again'), { timeout: 15000 }).toBeNull();
  await screen.unmount();
});

test('a failed read keeps the last good read and says it is read again', async () => {
  stub(part => read[part] as object);
  const first = await draw('co-kept');
  await expect.poll(() => document.querySelector('#md-default-value')?.textContent).toBe('claude-opus-4-6');
  await first.unmount();
  stub(part => part === 'models' ? 'fail' : read[part] as object);
  const again = await draw('co-kept', 2);
  await expect.element(again.getByRole('status').filter({ hasText: en.settingsPartReadAgain })).toBeVisible();
  expect(document.querySelector('#md-default-value')?.textContent).toBe('claude-opus-4-6');
});

// What the status part says of one Agent (#4465): the state its name is gathered under, else what the heading says of it, by
// its name or of every Agent; one neither names answers. Nothing while the part is still being read.
const agentNames: Record<string, string> = { a1: 'Lead', a2: 'Ads' };
const statusOf = (id: string) => {
  const card = document.querySelector<HTMLElement>('#md-status .pvs-card'), row = document.querySelector<HTMLElement>(`#md-status-${id}`);
  if (row || !card || card.dataset.state === 'reading') return row?.dataset.state;
  const head = card.querySelector('#md-status-h')?.textContent ?? '';
  if (card.dataset.state === 'unknown') return [en.settingsStatusTheAgents, agentNames[id]].some(name => head.includes(name)) ? 'unsure' : 'answering';
  return card.dataset.state === 'stopped' && !card.querySelector('.pvs-agent') ? 'stopped' : 'answering';
};

// #3430: an Agent's quota is its own pool's (#3406). An Agent the quota read did not name (read apart from the Models part,
// so one added between the two reads) is not sure, never judged by another Agent's pool that found the same key out.
test('an Agent the quota read did not name is not sure, never stopped by another Agent\'s pool', async () => {
  const reset = new Date(Date.now() + 2 * 3600e3).toISOString();
  const lead = { id: 'a1', name: 'Lead', own: true, choosable: true, model: 'anthropic/claude-opus-4-6', effort: null, settings: [], fallback: { model: null } };
  const models = { models: { default: { model: 'anthropic/claude-opus-4-6', options }, agents: [lead, { ...lead, id: 'a2', name: 'Ads', own: false }], limits: {} } };
  const quota = { keysOut: ['anthropic'], agentsOut: { a1: { anthropic: reset } } };
  stub(part => part === 'models' ? models : part === 'keysOut' ? quota : part === 'signIns' ? { ...read.signIns as object, ...quota } : read[part] as object);
  await draw('co-unnamed-3430');
  await expect.poll(() => statusOf('a1')).toBe('stopped');
  expect(statusOf('a2')).toBe('unsure');
});

// #3430: a quota read in which one Agent's own pool was unread says so (`agentsUnread`), and the quota alone is asked again
// while the tab is open, so that Agent reads answering once its pool answers, without a new drawing or Check now.
test('a quota read with one Agent\'s pool unread is asked again until that pool answers', async () => {
  let unread = true;
  const quota = () => unread ? { keysOut: [], agentsOut: { a1: null }, agentsUnread: true } : { keysOut: [], agentsOut: { a1: {} } };
  stub(part => part === 'keysOut' ? quota() : part === 'signIns' ? { ...read.signIns as object, ...quota() } : read[part] as object);
  await draw('co-agent-unread-3430');
  await expect.poll(() => statusOf('a1')).toBe('unsure');
  // The quota alone was asked, and answered still unread, before the pool answers: what follows is its read again.
  await settled('keysOut', 1);
  await expect.poll(() => statusOf('a1')).toBe('unsure');
  unread = false;
  await expect.poll(() => statusOf('a1'), { timeout: 8000 }).toBe('answering');
});

// #3430: while the quota alone is asked again for one Agent's unread pool, a re-read that fails leaves the sign-in read's
// answer for the others: only that Agent is not sure.
test('a failed quota re-read for one Agent\'s unread pool leaves the other Agents read', async () => {
  const lead = { id: 'a1', name: 'Lead', own: true, choosable: true, model: 'anthropic/claude-opus-4-6', effort: null, settings: [], fallback: { model: null } };
  const models = { models: { default: { model: 'anthropic/claude-opus-4-6', options }, agents: [lead, { ...lead, id: 'a2', name: 'Ads', own: false }], limits: {} } };
  stub(part => part === 'models' ? models : part === 'keysOut' ? 'fail' : part === 'signIns' ? { ...read.signIns as object, keysOut: [], agentsOut: { a1: null, a2: {} }, agentsUnread: true } : read[part] as object);
  await draw('co-quota-fail-3430');
  // The quota re-read was asked and failed before the Agents are checked.
  await settled('keysOut', 1);
  await expect.poll(() => statusOf('a2')).toBe('answering');
  expect(statusOf('a1')).toBe('unsure');
});

// #3430 (CodeRabbit on #3435): while the quota alone is asked again for one Agent's unread pool, an older quota read kept
// from before is no answer over the sign-ins' fresher one: Lead stays stopped on its cooled model and Ads not sure.
test('a kept quota read older than the sign-ins is not shown while the quota is asked again', async () => {
  const company = 'co-quota-kept-3435';
  const lead = { id: 'a1', name: 'Lead', own: true, choosable: true, model: 'anthropic/claude-opus-4-6', effort: null, settings: [], fallback: { model: null } };
  const models = { models: { default: { model: 'anthropic/claude-opus-4-6', options }, agents: [lead, { ...lead, id: 'a2', name: 'Ads', own: false }], limits: {} } };
  stub(part => part === 'models' ? models : part === 'keysOut' ? { keysOut: [], agentsOut: { a1: {}, a2: {} } } : part === 'signIns' ? { ...read.signIns as object, keysOut: null } : read[part] as object);
  const first = await draw(company);
  await expect.poll(() => statusOf('a1')).toBe('answering');
  await first.unmount();
  const reset = new Date(Date.now() + 2 * 3600e3).toISOString();
  let answer = () => {};
  const pending = new Promise<object>(done => { answer = () => done({ keysOut: [], agentsOut: { a1: {}, a2: {} } }); });
  stub(part => part === 'models' ? models : part === 'keysOut' ? pending : part === 'signIns'
    ? { ...read.signIns as object, keysOut: [], agentsOut: { a1: { 'anthropic/claude-opus-4-6': reset }, a2: null }, agentsUnread: true } : read[part] as object);
  const again = await draw(company, 2);
  await expect.poll(() => statusOf('a1')).toBe('stopped');
  expect(statusOf('a2')).toBe('unsure');
  answer();
  await again.unmount();
});

// #3435 review: the sign-in read and the quota read are kept apart per Agent, the newer known answer first. A quota read
// that answers one Agent's pool but not another's keeps the sign-ins' answer for the other; a quota re-read that fails
// leaves a newer quota answer, never the older sign-ins' one.
test('each Agent keeps the newest known answer of the sign-in read and the quota read', async () => {
  const reset = new Date(Date.now() + 2 * 3600e3).toISOString();
  const lead = { id: 'a1', name: 'Lead', own: true, choosable: true, model: 'anthropic/claude-opus-4-6', effort: null, settings: [], fallback: { model: null } };
  const models = { models: { default: { model: 'anthropic/claude-opus-4-6', options }, agents: [lead, { ...lead, id: 'a2', name: 'Ads', own: false }], limits: {} } };
  const cooled = { 'anthropic/claude-opus-4-6': reset };
  // Lead's model cooled in the sign-in read, Ads unread; the quota read answers Ads and not Lead.
  stub(part => part === 'models' ? models : part === 'keysOut' ? { keysOut: [], agentsOut: { a1: null, a2: {} }, agentsUnread: true }
    : part === 'signIns' ? { ...read.signIns as object, keysOut: [], agentsOut: { a1: cooled, a2: null }, agentsUnread: true } : read[part] as object);
  const first = await draw('co-merge-3435');
  await settled('keysOut', 1);
  await expect.poll(() => statusOf('a2')).toBe('answering');
  expect(statusOf('a1')).toBe('stopped');
  await first.unmount();
  // The quota read finds Ads' model cooled, then its re-read fails: Ads stays stopped, never the sign-ins' unread.
  for (const part of Object.keys(asks)) delete asks[part];
  stub(part => part === 'models' ? models : part === 'keysOut' ? (asks.keysOut ?? 0) <= 1 ? { keysOut: [], agentsOut: { a1: null, a2: cooled }, agentsUnread: true } : 'fail'
    : part === 'signIns' ? { ...read.signIns as object, keysOut: [], agentsOut: { a1: {}, a2: null }, agentsUnread: true } : read[part] as object);
  await draw('co-merge-fail-3435');
  await settled('keysOut', 1);
  await expect.poll(() => statusOf('a2')).toBe('stopped');
  await settled('keysOut', 2);
  await expect.poll(() => statusOf('a2')).toBe('stopped');
  expect(statusOf('a1')).toBe('answering');
});

// #3442 review: an Agent's latest known answer is kept across the quota's reads asked again, not only the last two: a
// re-read that leaves Lead unread while it answers Ads keeps Lead's cooled model from the read before, never the older
// sign-ins' answer.
test('each Agent keeps its latest known answer across the quota\'s reads asked again', async () => {
  const reset = new Date(Date.now() + 2 * 3600e3).toISOString();
  const lead = { id: 'a1', name: 'Lead', own: true, choosable: true, model: 'anthropic/claude-opus-4-6', effort: null, settings: [], fallback: { model: null } };
  const models = { models: { default: { model: 'anthropic/claude-opus-4-6', options }, agents: [lead, { ...lead, id: 'a2', name: 'Ads', own: false }], limits: {} } };
  const cooled = { 'anthropic/claude-opus-4-6': reset };
  stub(part => part === 'models' ? models
    : part === 'keysOut' ? (asks.keysOut ?? 0) <= 1 ? { keysOut: [], agentsOut: { a1: cooled, a2: null }, agentsUnread: true } : { keysOut: [], agentsOut: { a1: null, a2: {} }, agentsUnread: true }
    : part === 'signIns' ? { ...read.signIns as object, keysOut: [], agentsOut: { a1: {}, a2: null }, agentsUnread: true } : read[part] as object);
  const screen = await draw('co-latest-3442');
  await settled('keysOut', 1);
  await expect.poll(() => statusOf('a1')).toBe('stopped');
  await settled('keysOut', 2);
  await expect.poll(() => statusOf('a2')).toBe('answering');
  expect(statusOf('a1')).toBe('stopped');
  await screen.unmount();
});

// An account whose usage the models part says, `usageNow` answering each read of that part, and what its row shows.
const account = '#pv-d-sub-openai-codex-c0dex1-usage';
const spent = () => document.querySelector(`${account}-0`)?.textContent;
const refreshButton = () => document.querySelector<HTMLButtonElement>(`${account}-refresh`)!;
// A busy Refresh waits with the focus on it (aria-disabled, #3518).
const waits = () => refreshButton().getAttribute('aria-disabled') === 'true';
const drawUsage = async (company: string, usageNow: () => number | 'never' | 'cut') => {
  const accounts = [{ provider: 'openai-codex', account: 'c0dex1', exhausted: false }];
  const modelsAt = (used: number) => ({ models: { default: { model: 'openai-codex/gpt-5', options: [] }, agents: [], limits: {}, usage: { providers: {}, accounts: { c0dex1: [{ label: 'Session', used, resets: null, account: true }] } } } });
  stub(part => {
    if (part === 'models') { const now = usageNow(); return typeof now === 'number' ? modelsAt(now) : now; }
    if (part === 'signIns') return { ...read.signIns as object, signIns: { 'openai-codex': { state: 'connected', flow: 'device_code' }, anthropic: { state: 'notConnected', flow: 'external' } }, accounts };
    if (part === 'keysOut') return { keysOut: [] };
    return read[part] as object;
  });
  const screen = await draw(company);
  await expect.poll(spent).toContain('93% spent');
  return screen;
};

// #4159: Refresh reads the models part again after a pause; the first read starts the Engine's refresh and the second picks
// up the newer usage, and the row says when usage was last read.
test('Refresh reads the models part again a few seconds later and shows the newer usage', { timeout: 15000 }, async () => {
  let refreshing = false; let refreshReads = 0;
  const screen = await drawUsage('co-usage-refresh-4159', () => refreshing && ++refreshReads > 1 ? 41 : 93);
  expect(document.querySelector(`${account}-read`)?.textContent).toMatch(/^Last read /);
  expect(refreshButton().textContent).toBe(en.providersUsageRefresh);
  refreshing = true;
  refreshButton().click();
  await expect.poll(() => refreshButton().textContent).toBe(en.providersUsageRefreshing);
  expect(waits()).toBe(true);
  await expect.poll(spent, { timeout: 10000 }).toContain('41% spent');
  await expect.poll(() => refreshButton().textContent).toBe(en.providersUsageRefresh);
  expect(refreshReads).toBe(2);
  await screen.unmount();
});

// #5041: a read whose answer never comes (a phone changed network, a computer slept) held Refresh busy until a reload. The
// first here is never answered at all, the second stops in the middle of its answer.
test('Refresh whose reads are never answered keeps the last usage and can be pressed again', async () => {
  let usageNow: () => number | 'never' | 'cut' = () => 93;
  const screen = await drawUsage('co-usage-unanswered-5041', () => usageNow());
  await expect.poll(settingsReads.idle).toBe(true);
  const before = asks.models;
  usageNow = () => asks.models === before + 1 ? 'never' : 'cut';
  fakeClock();
  refreshButton().click();
  await untilDrawn(() => waits() && asks.models === before + 1, 'Refresh busy');
  // The server may need long for a slow Engine: its read is not given up on, and no second is asked beside it.
  await vi.advanceTimersByTimeAsync(55_000);
  expect(asks.models).toBe(before + 1);
  expect(waits()).toBe(true);
  await vi.advanceTimersByTimeAsync(10_000);
  await untilDrawn(() => asks.models === before + 2, 'the second read');
  await vi.advanceTimersByTimeAsync(65_000);
  await untilDrawn(() => !waits(), 'Refresh free again');
  expect(refreshButton().textContent).toBe(en.providersUsageRefresh);
  expect(spent()).toContain('93% spent');
  expect(settingsReads.idle()).toBe(true);
  usageNow = () => 41;
  refreshButton().click();
  await untilDrawn(() => !!spent()?.includes('41% spent'), 'the new usage');
  await screen.unmount();
});

test('leaving the page ends the read Refresh has out, which frees its place among the reads of Settings', async () => {
  let leaving = false;
  const screen = await drawUsage('co-usage-left-5041', () => leaving ? 'never' : 93);
  await expect.poll(settingsReads.idle).toBe(true);
  const before = asks.models; leaving = true;
  fakeClock();
  refreshButton().click();
  await untilDrawn(() => asks.models === before + 1, 'the read');
  expect(settingsReads.idle()).toBe(false);
  await screen.unmount();
  await untilDrawn(settingsReads.idle, 'the place given back');
  // Nothing is asked for the page left, the read a few seconds later included.
  await vi.advanceTimersByTimeAsync(10_000);
  await nextTask();
  expect(asks.models).toBe(before + 1);
});

test('leaving the page between the two reads of Refresh asks no second one', async () => {
  let usage = 93;
  const screen = await drawUsage('co-usage-left-between-5041', () => usage);
  await expect.poll(settingsReads.idle).toBe(true);
  const before = asks.models; usage = 41;
  fakeClock();
  refreshButton().click();
  await untilDrawn(() => !!spent()?.includes('41% spent'), 'the first read');
  await screen.unmount();
  await vi.advanceTimersByTimeAsync(10_000);
  await nextTask();
  expect(asks.models).toBe(before + 1);
});
