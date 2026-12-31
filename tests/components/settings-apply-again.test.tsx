import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { MixtureOfAgents } from '@/app/settings-moa';
import { VideosMadeWith, WebSearchUses } from '@/app/settings-tool-backends';
import { CompanyArchive } from '@/app/settings-company-archive';
import { ToastHost } from '@/app/toast';
import { messages as en } from '@/lib/i18n.mjs';

// A Company-wide choice that not every Agent holds can be applied to every Agent again from the screen that says so, and
// an apply the Engine did not take keeps what the person picked.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings' }));
afterEach(() => { vi.unstubAllGlobals(); });

type Sent = { value: string };
// The read of the part, and each apply answered by `apply` (its status and body).
function engine(data: object, apply: (sent: Sent) => [number, object]) {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const reply = (body: object, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (init?.method === 'POST') { const body = JSON.parse(String(init.body)) as Sent; sent.push(body); const [status, answer] = apply(body); return reply(answer, status); }
    if (new URL(url, 'http://x').searchParams.get('kept') === '1') return reply({ kept: false });
    return reply({ data: { ...data, readAt: Date.now() }, readAt: Date.now() });
  });
  return sent;
}
const written = (ids: string[], failed: string[] = []) => ({ savedAt: Date.now(), agents: ids.map(id => ({ agent: id, name: id, outcome: failed.includes(id) ? 'unreachable' : 'written' })) });
// The row is closed until pressed, and stays as it was left for the next draw of it.
async function openMoa() {
  await expect.poll(() => document.querySelector('.moa-edit')).not.toBeNull();
  const head = document.querySelector<HTMLButtonElement>('#md-moa-head')!;
  if (head.getAttribute('aria-expanded') === 'false') head.click();
}
const models = ['opus', 'gpt', 'haiku'].map(model => ({ provider: 'nous', model, providerName: 'Nous' }));
const preset = 'nous/opus → nous/gpt';

test('Mixture of Agents set another way on one Agent can be applied to every Agent', async () => {
  const sent = engine({ agents: [{ id: 'a', name: 'a', value: preset }, { id: 'b', name: 'b', value: preset }, { id: 'c', name: 'c', value: 'nous/haiku → nous/gpt' }] },
    () => [200, written(['a', 'b', 'c'], ['c'])]);
  const screen = await render(<MixtureOfAgents company="10000000-0000-0000-0000-00000000aa01" owner options={models} asked={1}/>);
  await openMoa();
  const apply = screen.getByRole('button', { name: en.moaSave });
  await expect.element(apply).toBeEnabled();
  await apply.click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'c'));
  // The line says to apply again, so the button must still take it.
  await expect.element(apply).toBeEnabled();
  await apply.click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].value).toBe(preset);
});

test('Mixture of Agents the Engine did not take keeps the models picked', async () => {
  const sent = engine({ agents: [{ id: 'a', name: 'a', value: preset }] }, () => [503, { error: 'moaFailed' }]);
  const screen = await render(<MixtureOfAgents company="10000000-0000-0000-0000-00000000aa02" owner options={models} asked={1}/>);
  await openMoa();
  const combiner = screen.getByRole('combobox', { name: en.moaCombiner });
  await combiner.selectOptions('nous/haiku');
  await screen.getByRole('button', { name: en.moaSave }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.moaError);
  await expect.element(combiner).toHaveValue('nous/haiku');
  await screen.getByRole('button', { name: en.moaSave }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].value).toBe('nous/opus → nous/haiku');
});

test('a web search backend that one Agent did not take can be applied again', async () => {
  const sent = engine({ options: [{ key: 'exa', name: 'Exa' }, { key: 'brave', name: 'Brave' }], agents: [{ id: 'a', name: 'a', value: 'exa' }, { id: 'b', name: 'b', value: 'exa' }] },
    () => [200, written(['a', 'b'], ['b'])]);
  const screen = await render(<WebSearchUses company="10000000-0000-0000-0000-00000000aa03" asked={1}/>);
  await screen.getByRole('combobox').selectOptions('brave');
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'b'));
  // The select already shows Brave: choosing it again fires nothing.
  await screen.getByRole('button', { name: en.settingsApplyEveryAgent }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].value).toBe('brave');
});

test('the auto-archive choice most Agents hold can be applied to the others', async () => {
  const data = { state: 'found', agents: [{ agent: 'a', name: 'a', value: '7' }, { agent: 'b', name: 'b', value: '7' }, { agent: 'c', name: 'c', value: 'off' }] };
  const sent = engine(data, () => [200, written(['a', 'b', 'c'])]);
  const screen = await render(<><ToastHost/><CompanyArchive company="10000000-0000-0000-0000-00000000aa04" owner asked={1}/></>);
  await screen.getByRole('button', { name: en.settingsApplyEveryAgent }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].value).toBe('7');
  await expect.poll(() => document.querySelector('#co-archive-differ')).toBeNull();
  expect(screen.getByRole('button', { name: en.settingsApplyEveryAgent }).query()).toBeNull();
});

// The key arrives on the same page: the choice must still be one press away, though the select already shows it.
test('a video backend no Agent could use yet can be applied once it can', async () => {
  let keyed = false;
  const sent = engine({ options: [{ key: 'fal', name: 'FAL' }, { key: 'xai', name: 'xAI' }], agents: [{ id: 'a', name: 'a', value: 'fal' }, { id: 'b', name: 'b', value: 'fal' }] },
    () => [200, keyed ? written(['a', 'b']) : { savedAt: Date.now(), agents: ['a', 'b'].map(id => ({ agent: id, name: id, outcome: 'missing' })) }]);
  const screen = await render(<VideosMadeWith company="10000000-0000-0000-0000-00000000aa05" asked={1}/>);
  await screen.getByRole('combobox').selectOptions('xai');
  await expect.element(screen.getByRole('alert')).toBeVisible();
  keyed = true;
  await screen.getByRole('button', { name: en.settingsApplyEveryAgent }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].value).toBe('xai');
  await expect.poll(() => screen.getByRole('button', { name: en.settingsApplyEveryAgent }).query()).toBeNull();
});
