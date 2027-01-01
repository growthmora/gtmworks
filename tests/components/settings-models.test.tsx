import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { forgetSaved } from '@/app/settings-saved';
import { SpeechToText, FallbackModel, ImagesMadeWith, SideJobs, AgentFallbackModel, DefaultModel, EachAgent, AgentModel, DefaultEffort, type AgentModels, type ModelOption, type CompanyImages, type SideJob } from '@/app/settings-models';
import { ToastHost } from '@/app/toast';
import { messages as appMessages } from '@/lib/i18n.mjs';
const en = appMessages;
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #29: Subscription and models as components. The Owner gives a key without it ever being drawn back and chooses the
// Company's default and each Agent's model; every Agent has sub-agents (#1055), so its Engine settings are drawn for each;
// a member reads every value and has no control.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings' }));
afterEach(() => { refresh.mockReset(); vi.unstubAllGlobals(); forgetSaved(); });

const company = '10000000-0000-0000-0000-000000000001';
const key = 'sk-or-v1-component-test-0123456789abcdef';
const options: ModelOption[] = [
  { provider: 'openrouter', providerName: 'OpenRouter', model: 'openai/gpt-5.5' },
  { provider: 'anthropic', providerName: 'Anthropic', model: 'claude-opus-4-6' },
];
const agent = (extra: Partial<AgentModels> = {}): AgentModels => ({
  id: 'a-1', name: 'Writer', own: true, choosable: true, model: 'openrouter/openai/gpt-5.5',
  options, effort: 'medium', settings: [], ...extra,
});
const stub = (body: object = { ok: true }) => {
  const sent: { url: string, body: object }[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => { sent.push({ url, body: JSON.parse(String(init.body)) as object }); return Promise.resolve(new Response(JSON.stringify(body), { status: 200 })); });
  return sent;
};
const opus = 'anthropic/claude-opus-4-6';
// What a person reads for a model (#2700): its own name, as the choice rows show it, never the Engine's provider/model id.
const opusName = 'claude-opus-4-6';
// Settings › Providers' Models and settings are closed rows (#2705): each test opens every row it draws, as a person would.
const openRows = async () => {
  for (const head of document.querySelectorAll<HTMLButtonElement>('.md-row__head[aria-expanded="false"]')) head.click();
  await expect.poll(() => document.querySelectorAll('.md-row__head[aria-expanded="false"]').length).toBe(0);
};
const renderNode = async (node: React.ReactNode) => {
  const screen = await render(<>{node}</>);
  await openRows();
  return screen;
};
// The Undo a saved Company-wide choice offers in its toast (#2705).
const undo = () => page.getByRole('button', { name: en.settingsUndo });

// #430: the Company's speech-to-text provider. Deepgram is first; the Owner picks one and pastes its key, which is sent
// once and never drawn; the provider in use can be removed; a member reads which one is in use with no control.
test('the Owner picks a speech-to-text provider with its key, Deepgram first; a member only reads it', async () => {
  const sent = stub({ provider: 'deepgram', missing: [] });
  const screen = await renderNode(<SpeechToText readAt={Date.now()} company={company} owner data={{ provider: null, keys: [], missing: [] }}/>);
  expect([...document.querySelectorAll('#md-stt .md-key')].map(row => row.id)).toEqual(['mdl-stt-row-deepgram', 'mdl-stt-row-elevenlabs', 'mdl-stt-row-openai', 'mdl-stt-row-groq']);
  await expect.element(screen.getByText(en.settingsSpeechNone)).toBeVisible();
  await expect.element(screen.getByText(en.settingsSpeechDeepgram)).toBeVisible();
  await page.elementLocator(document.querySelector('#mdl-stt-row-deepgram .link-btn')!).click();
  await screen.getByLabelText(en.settingsModelsKeyValue).fill(key);
  await screen.getByRole('button', { name: en.settingsModelsKeySave }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({ url: '/api/speech-provider', body: { company, provider: 'deepgram', intent: 'set', value: key } });
  await expect.element(screen.getByText(en.settingsSpeechInUse)).toBeVisible();
  expect(document.body.textContent).not.toContain(key);
  expect(refresh).not.toHaveBeenCalled();
  await screen.unmount();
  const used = await renderNode(<SpeechToText readAt={Date.now()} company={company} owner data={{ provider: 'deepgram', keys: ['deepgram'], missing: [{ agent: 'a-1', name: 'Writer' }] }}/>);
  await expect.element(used.getByText(en.settingsSpeechInUse)).toBeVisible();
  await expect.element(used.getByText(new RegExp(en.settingsSpeechMissing))).toBeVisible();
  await used.getByRole('button', { name: 'Remove the Deepgram Nova-3 key' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual({ url: '/api/speech-provider', body: { company, provider: 'deepgram', intent: 'remove' } });
  await used.unmount();
  await renderNode(<SpeechToText readAt={Date.now()} company={company} owner={false} data={{ provider: 'deepgram', keys: ['deepgram'], missing: [] }}/>);
  expect(document.querySelector('#md-stt input')).toBeNull();
  expect(document.querySelector('#md-stt button:not(.info__btn)')).toBeNull();
  await expect.element(page.getByText(en.settingsSpeechOwnerOnly)).toBeVisible();
  await expect.element(page.getByText(en.settingsSpeechInUse)).toBeVisible();
});

test('a provider whose key is given elsewhere is a row only when it has one, with no key form of its own', async () => {
  await renderNode(<SpeechToText readAt={Date.now()} company={company} owner data={{ provider: 'mistral', keys: ['mistral', 'xai'], missing: [] }}/>);
  expect([...document.querySelectorAll('#md-stt .md-key')].map(row => row.id)).toEqual(['deepgram', 'elevenlabs', 'openai', 'groq', 'mistral', 'xai'].map(id => `mdl-stt-row-${id}`));
  await expect.element(page.getByText(en.settingsSpeechFromProviders)).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Use xAI with its saved key' })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Turn off Mistral' })).toBeVisible();
  expect(document.querySelector('#mdl-stt-row-mistral .link-btn, #mdl-stt-row-xai .link-btn')).toBeNull();
});

test('OpenAI on its model key alone is turned off, not removed, and says so', async () => {
  const sent = stub({ provider: null, keys: [], missing: [], failed: [] });
  const screen = await renderNode(<><ToastHost/><SpeechToText readAt={Date.now()} company={company} owner data={{ provider: 'openai', keys: ['openai'], missing: [], kept: ['openai'] }}/></>);
  await screen.getByRole('button', { name: 'Turn off OpenAI' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({ url: '/api/speech-provider', body: { company, provider: 'openai', intent: 'remove' } });
  await expect.element(screen.getByText(en.settingsSpeechTurnedOff)).toBeVisible();
  expect(screen.container.textContent).not.toContain(en.settingsModelsKeyRemoved);
});

// #862: a provider whose key the Engine holds says so; the Owner switches back to it with no new key, and removing
// one that is not in use takes only its key.
test('a speech-to-text provider with a saved key is chosen again with no key, and removing it leaves the one in use', async () => {
  const sent = stub({ provider: 'deepgram', keys: ['deepgram', 'openai'], missing: [], failed: [] });
  const screen = await renderNode(<SpeechToText readAt={Date.now()} company={company} owner data={{ provider: 'openai', keys: ['deepgram', 'openai'], missing: [] }}/>);
  await expect.element(page.elementLocator(document.getElementById('mdl-stt-deepgram-state')!)).toHaveTextContent(en.settingsSpeechKeySaved);
  await expect.element(page.elementLocator(document.getElementById('mdl-stt-openai-state')!)).toHaveTextContent(en.settingsSpeechInUse);
  expect(document.getElementById('mdl-stt-elevenlabs-state')!.textContent).toBe('');
  await screen.getByRole('button', { name: 'Use Deepgram Nova-3 with its saved key' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({ url: '/api/speech-provider', body: { company, provider: 'deepgram', intent: 'set' } });
  await expect.element(page.elementLocator(document.getElementById('mdl-stt-deepgram-state')!)).toHaveTextContent(en.settingsSpeechInUse);
  await expect.element(page.elementLocator(document.getElementById('mdl-stt-openai-state')!)).toHaveTextContent(en.settingsSpeechKeySaved);
  await screen.unmount();
  const removing = stub({ provider: 'deepgram', keys: ['deepgram'], missing: [], failed: [] });
  const again = await renderNode(<SpeechToText readAt={Date.now()} company={company} owner data={{ provider: 'deepgram', keys: ['deepgram', 'openai', 'groq'], missing: [] }}/>);
  // Groq's key is its models' too, so it is removed only under Model provider keys.
  expect(document.querySelector('#mdl-stt-row-groq .btn--secondary')).toBeNull();
  await again.getByRole('button', { name: 'Remove the OpenAI key' }).click();
  await expect.poll(() => removing.length).toBe(1);
  expect(removing[0]).toEqual({ url: '/api/speech-provider', body: { company, provider: 'openai', intent: 'remove' } });
  await expect.element(page.elementLocator(document.getElementById('mdl-stt-deepgram-state')!)).toHaveTextContent(en.settingsSpeechInUse);
  await expect.element(page.elementLocator(document.getElementById('mdl-stt-openai-state')!)).not.toHaveTextContent(en.settingsSpeechKeySaved);
  await again.unmount();
  await renderNode(<SpeechToText readAt={Date.now()} company={company} owner data={{ provider: 'openai', keys: ['deepgram', 'openai'], missing: [] }}/>);
  await expect.element(page.getByText(en.settingsSpeechKeySaved)).toBeVisible();
  await expect.element(page.getByRole('button', { name: en.settingsSpeechUseLabel.replace('{0}', 'Deepgram Nova-3') })).toBeVisible();
});

test('a speech-to-text change that misses an Agent names it and says to try again, with no success toast', async () => {
  stub({ provider: 'deepgram', missing: [], failed: [{ agent: 'a-1', name: 'Writer' }] });
  const screen = await renderNode(<><ToastHost/><SpeechToText readAt={Date.now()} company={company} owner data={{ provider: 'deepgram', keys: ['deepgram'], missing: [] }}/></>);
  await screen.getByRole('button', { name: 'Remove the Deepgram Nova-3 key' }).click();
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsSpeechNotReached.replace('{0}', 'Writer'));
  expect(screen.container.textContent).not.toContain(en.settingsModelsKeyRemoved);
});

// #938: the default model is applied to every Agent like the Fallback model, and no Agent follows the Company.
const defaultLine = () => document.querySelector('#md-default-held')?.textContent;
const gpt = 'openrouter/openai/gpt-5.5';
const gptName = 'openai/gpt-5.5';
const crew = (models: (string | null)[]) => models.map((model, at) => agent({ id: `dm-${at}`, name: ['Lead', 'Writer', 'Ads'][at], model }));
test('the default model\'s closed row says what every Agent runs on, and a member reads it with no control', async () => {
  const screen = await renderNode(<DefaultModel readAt={Date.now()} company="20000000-0000-0000-0000-000000000941" owner={false} agents={crew([gpt, gpt])} options={options}/>);
  await expect.poll(() => document.querySelector('#md-default-value')?.textContent).toBe(gptName);
  // Every Agent holds it, so no line says how many hold another.
  expect(defaultLine()).toBeUndefined();
  expect(document.querySelectorAll('[role=radio]')).toHaveLength(0);
  await expect.element(screen.getByText(en.settingsModelsOwnerOnly)).toBeVisible();
  await screen.unmount();
  await renderNode(<DefaultModel readAt={Date.now()} company="20000000-0000-0000-0000-000000000942" owner={false} agents={crew([gpt, opus, gpt])} options={options}/>);
  await expect.poll(defaultLine).toBe(en.settingsDefaultDifferFew.replace('{0}', '1').replace('{1}', '3').replace('{2}', gptName));
  expect(document.body.textContent).not.toContain('Follows');
});

test('an Administrator\'s pick applies a default model to every Agent at once, with a Saved tick, Undo only back to what they all held, and an Agent not written is named', async () => {
  const engine = heldAnswer();
  const applied = '20000000-0000-0000-0000-000000000943';
  const agents = crew([gpt, gpt, opus]);
  const screen = await renderNode(<><ToastHost/><DefaultModel readAt={Date.now()} company={applied} owner agents={agents} options={options}/><EachAgent readAt={Date.now()} company={applied} owner models={{ default: { options }, agents }}/></>);
  await expect.element(screen.getByRole('radio', { name: /gpt-5.5/ })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(defaultLine).toBe(en.settingsDefaultDifferFew.replace('{0}', '1').replace('{1}', '3').replace('{2}', gptName));
  // A pick is sent at once, with no confirmation and no save bar.
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(1);
  expect(engine.sent[0]).toEqual({ url: '/api/agent-settings', method: 'POST', body: { company: applied, setting: 'model', value: opus } });
  expect(document.querySelector('dialog')).toBeNull();
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'written' }, { agent: 'dm-2', name: 'Ads', outcome: 'unchanged' }] });
  await expect.element(screen.getByText(en.settingsDefaultApplied)).toBeVisible();
  await expect.poll(() => document.querySelector('#md-default-saved')?.textContent).toBe(en.settingsSavedTick);
  await expect.poll(() => document.querySelector('#md-default-value')?.textContent).toBe(opusName);
  expect(defaultLine()).toBeUndefined();
  // Each Agent written shows the model on its own row too, with no read of the page.
  await expect.poll(() => document.getElementById('mdl-agent-dm-0-model')?.textContent).toBe(`${opusName} · ${en.settingsEffortMedium}`);
  // They held different models before, so no Undo: one model written back over all three would undo what Ads held.
  expect(document.querySelector('.toast__act')).toBeNull();
  // Now all three hold one model, so the next pick offers an Undo, and it applies that model again.
  await screen.getByRole('radio', { name: /gpt-5.5/ }).click();
  await expect.poll(() => engine.sent.length).toBe(2);
  expect(engine.sent[1].body).toEqual({ company: applied, setting: 'model', value: gpt });
  engine.answer(200, { value: gpt, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'written' }, { agent: 'dm-2', name: 'Ads', outcome: 'written' }] });
  await expect.poll(() => document.querySelector('#md-default-value')?.textContent).toBe(gptName);
  await undo().click();
  await expect.poll(() => engine.sent.length).toBe(3);
  // #3204: the Undo names the Agents its apply wrote and the model it wrote them, so only those still on it go back.
  expect(engine.sent[2].body).toEqual({ company: applied, setting: 'model', value: opus, undo: { agents: ['dm-0', 'dm-1', 'dm-2'], holds: gpt } });
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'written' }, { agent: 'dm-2', name: 'Ads', outcome: 'written' }] });
  await expect.element(screen.getByText(en.settingsUndone)).toBeVisible();
  await expect.poll(() => document.querySelector('#md-default-value')?.textContent).toBe(opusName);
  // An Agent changed alone since keeps its model: the Undo's toast names it, and it is no Agent left unwritten.
  await screen.getByRole('radio', { name: /gpt-5.5/ }).click();
  await expect.poll(() => engine.sent.length).toBe(4);
  engine.answer(200, { value: gpt, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'written' }, { agent: 'dm-2', name: 'Ads', outcome: 'written' }] });
  await expect.poll(() => document.querySelector('#md-default-value')?.textContent).toBe(gptName);
  await undo().click();
  await expect.poll(() => engine.sent.length).toBe(5);
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'written' }, { agent: 'dm-2', name: 'Ads', outcome: 'changed' }] });
  await expect.element(screen.getByText(en.settingsUndoneKept.replace('{0}', 'Ads'))).toBeVisible();
  expect(document.querySelector('.set-err')).toBeNull();
  // An Agent not written is named, and the picker keeps the value so picking it again retries it.
  await screen.getByRole('radio', { name: /gpt-5.5/ }).click();
  await expect.poll(() => engine.sent.length).toBe(6);
  engine.answer(200, { value: gpt, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'refused' }, { agent: 'dm-2', name: 'Ads', outcome: 'written' }] });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'Writer'));
  await expect.element(screen.getByRole('radio', { name: /gpt-5.5/ })).toHaveAttribute('aria-checked', 'true');
  await screen.getByRole('radio', { name: /gpt-5.5/ }).click();
  await expect.poll(() => engine.sent.length).toBe(7);
  expect(refresh).not.toHaveBeenCalled();
});

// #3218: an Undo that leaves some of its Agents unwritten is retried as the same Undo, narrowed to those Agents: never an
// ordinary apply over an Agent it kept as changed.
test('choosing the restore value again after a partly failed Undo retries the Undo on the Agents it left unwritten alone', async () => {
  const engine = heldAnswer();
  const applied = '20000000-0000-0000-0000-000000003218';
  const screen = await renderNode(<><ToastHost/><DefaultModel readAt={Date.now()} company={applied} owner agents={crew([opus, opus, opus])} options={options}/></>);
  await screen.getByRole('radio', { name: /gpt-5.5/ }).click();
  await expect.poll(() => engine.sent.length).toBe(1);
  engine.answer(200, { value: gpt, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'written' }, { agent: 'dm-2', name: 'Ads', outcome: 'written' }] });
  await undo().click();
  await expect.poll(() => engine.sent.length).toBe(2);
  expect(engine.sent[1].body).toEqual({ company: applied, setting: 'model', value: opus, undo: { agents: ['dm-0', 'dm-1', 'dm-2'], holds: gpt } });
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'unreachable' }, { agent: 'dm-2', name: 'Ads', outcome: 'changed' }] });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'Writer'));
  await expect.element(screen.getByRole('radio', { name: /claude-opus-4-6/ })).toHaveAttribute('aria-checked', 'true');
  // Choosing the restore value again is the same Undo, on Writer alone: Ads, changed since, is never written.
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(3);
  expect(engine.sent[2].body).toEqual({ company: applied, setting: 'model', value: opus, undo: { agents: ['dm-1'], holds: gpt } });
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'dm-1', name: 'Writer', outcome: 'refused' }] });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'Writer'));
  // A retry that fails as a whole is tried again under the same Agent.
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(4);
  expect(engine.sent[3].body).toEqual({ company: applied, setting: 'model', value: opus, undo: { agents: ['dm-1'], holds: gpt } });
  engine.answer(503, { error: 'engine_unreachable' });
  await expect.element(screen.getByRole('alert')).toBeVisible();
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(5);
  expect(engine.sent[4].body).toEqual({ company: applied, setting: 'model', value: opus, undo: { agents: ['dm-1'], holds: gpt } });
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'dm-1', name: 'Writer', outcome: 'refused' }] });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'Writer'));
  // Any other choice drops the Undo: it is an ordinary apply, and choosing the restore value after it is one too.
  await screen.getByRole('radio', { name: /gpt-5.5/ }).click();
  await expect.poll(() => engine.sent.length).toBe(6);
  expect(engine.sent[5].body).toEqual({ company: applied, setting: 'model', value: gpt });
  engine.answer(200, { value: gpt, savedAt: Date.now(), agents: [{ agent: 'dm-1', name: 'Writer', outcome: 'unreachable' }] });
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(7);
  expect(engine.sent[6].body).toEqual({ company: applied, setting: 'model', value: opus });
});

// #3218: the retry belongs to the setting, not to the control the Undo came from (the Providers status action and the
// Fallback row apply the same one), and a different choice drops it even when its own apply fails.
test('a partly failed Undo is retried from another control of the same setting, and a different choice that fails drops it', async () => {
  const engine = heldAnswer();
  const applied = '20000000-0000-0000-0000-000000003219';
  const both = crew([opus, opus, opus]);
  const screen = await renderNode(<><ToastHost/><DefaultModel readAt={Date.now()} company={applied} owner agents={both} options={options}/><DefaultModel readAt={Date.now()} company={applied} owner agents={both} options={options}/></>);
  const radio = (name: RegExp, control: number) => screen.getByRole('radio', { name }).nth(control);
  await radio(/gpt-5.5/, 0).click();
  await expect.poll(() => engine.sent.length).toBe(1);
  engine.answer(200, { value: gpt, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'written' }, { agent: 'dm-2', name: 'Ads', outcome: 'written' }] });
  await undo().click();
  await expect.poll(() => engine.sent.length).toBe(2);
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }, { agent: 'dm-1', name: 'Writer', outcome: 'unreachable' }, { agent: 'dm-2', name: 'Ads', outcome: 'changed' }] });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'Writer'));
  // The other control's choice of the restore value is the same Undo, on Writer alone.
  await radio(/claude-opus-4-6/, 1).click();
  await expect.poll(() => engine.sent.length).toBe(3);
  expect(engine.sent[2].body).toEqual({ company: applied, setting: 'model', value: opus, undo: { agents: ['dm-1'], holds: gpt } });
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'dm-1', name: 'Writer', outcome: 'refused' }] });
  await expect.element(radio(/gpt-5.5/, 1)).toBeEnabled();
  // Another choice that fails as a whole still drops the Undo: choosing the restore value after it is an ordinary apply.
  await radio(/gpt-5.5/, 1).click();
  await expect.poll(() => engine.sent.length).toBe(4);
  expect(engine.sent[3].body).toEqual({ company: applied, setting: 'model', value: gpt });
  engine.answer(503, { error: 'engine_unreachable' });
  await expect.element(radio(/claude-opus-4-6/, 0)).toBeEnabled();
  await expect.element(radio(/claude-opus-4-6/, 1)).toBeEnabled();
  await radio(/claude-opus-4-6/, 0).click();
  await expect.poll(() => engine.sent.length).toBe(5);
  expect(engine.sent[4].body).toEqual({ company: applied, setting: 'model', value: opus });
});

// #2705: the pickers offer only what the providers serve, by plain name, grouped by the account that serves it with that
// account's state, and a search narrows them.
test('a model picker groups the served models by account with its state, names each plainly, and searches them', async () => {
  const three = [...options, { provider: 'anthropic', providerName: 'Anthropic', model: 'claude-sonnet-4-6' }];
  const groupOf = (provider: string, name: string) => provider === 'anthropic' ? { name: 'Claude', state: en.providersLimit, dot: 'part' as const, rank: 1 } : { name, state: en.providersWorking, dot: '' as const, rank: 0 };
  const screen = await renderNode(<FallbackModel readAt={Date.now()} company="20000000-0000-0000-0000-000000002705" owner agents={crew([gpt])} options={three} groupOf={groupOf}/>);
  const heads = () => [...document.querySelectorAll<HTMLElement>('#mdl-fb-list .md-group__head')].map(head => head.textContent);
  // The default model's own account comes last: the Fallback answers when it is out.
  expect(heads()).toEqual([`Claude${en.providersLimit}`, `OpenRouter${en.providersWorking}`]);
  expect([...document.querySelectorAll('#mdl-fb-list [role=radio]')].map(radio => radio.textContent)).toEqual([`${en.settingsFallbackNone}${en.settingsFallbackNoneHint}✓`, 'claude-opus-4-6', 'claude-sonnet-4-6', 'openai/gpt-5.5']);
  expect(document.querySelector<HTMLInputElement>('#mdl-fb-find-q')?.placeholder).toBe(en.settingsModelsSearch.replace('{0}', '3'));
  const radios = () => [...document.querySelectorAll('#mdl-fb-list [role=radio]')].map(radio => radio.textContent);
  const search = screen.getByRole('searchbox', { name: en.settingsModelsSearchLabel.replace('{0}', en.settingsFallback) });
  await search.fill('sonnet');
  await expect.poll(radios).toEqual(['claude-sonnet-4-6']);
  await search.fill('nothing-like-it');
  await expect.element(screen.getByText('Nothing matches.')).toBeVisible();
  // #3427: the shared bar's sort and filter: each account's models by name, and one account's alone.
  await screen.getByRole('button', { name: 'Clear', exact: true }).click();
  await screen.getByRole('button', { name: 'Sort: As served' }).click();
  await screen.getByRole('menuitemradio', { name: 'Name' }).click();
  await expect.poll(radios).toEqual([`${en.settingsFallbackNone}${en.settingsFallbackNoneHint}✓`, 'claude-opus-4-6', 'claude-sonnet-4-6', 'openai/gpt-5.5']);
  await screen.getByRole('button', { name: 'Filter: All' }).click();
  await screen.getByRole('menuitemradio', { name: 'OpenRouter' }).click();
  await expect.poll(radios).toEqual(['openai/gpt-5.5']);
});

test('each Agent\'s model is chosen from its own profile\'s list, and there is no choice of following the Company', async () => {
  const sent = stub();
  const screen = await renderNode(<EachAgent readAt={Date.now()} company={company} owner models={{ default: { options }, agents: [agent()] }}/>);
  const field = screen.getByRole('combobox', { name: en.settingsModelsModelField.replace('{0}', 'Writer') });
  expect([...(field.element() as HTMLSelectElement).options].map(option => option.value)).toEqual(['openrouter/openai/gpt-5.5', 'anthropic/claude-opus-4-6']);
  await field.selectOptions('anthropic/claude-opus-4-6');
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({ url: '/api/agent-settings', body: { company, agent: 'a-1', setting: 'model', value: 'anthropic/claude-opus-4-6' } });
  await expect.element(page.getByText(new RegExp(en.settingsModelsShared))).not.toBeInTheDocument();
  expect(document.body.textContent).not.toContain('Follows');
});

test('every Agent has sub-agents: no switch is drawn, and the Engine\'s settings show under Advanced', async () => {
  const sent = stub();
  const settings = [
    { key: 'delegation.model', type: 'string' as const, choices: null, default: '', value: '', limits: null, label: 'settingSubagentModel' },
    { key: 'delegation.provider', type: 'string' as const, choices: null, default: '', value: '', limits: null, label: 'settingSubagentProvider' },
    { key: 'delegation.max_concurrent_children', type: 'number' as const, choices: null, default: 10, value: 10, limits: { min: 1, integer: true }, label: 'settingSubagentLimit' },
    { key: 'delegation.reasoning_effort', type: 'select' as const, choices: ['', 'low', 'high'], default: '', value: 'high', limits: null, label: 'settingSubagentEffort' },
    { key: 'delegation.max_spawn_depth', type: 'number' as const, choices: null, default: 1, value: 1, limits: { min: 1, integer: true }, label: 'settingSubagentDepth' },
  ];
  const screen = await renderNode(<EachAgent readAt={Date.now()} company={company} owner models={{ default: { options }, agents: [agent({ settings })] }}/>);
  expect(document.querySelectorAll('[role=switch]')).toHaveLength(0);
  expect(document.getElementById('mdl-sub-a-1-state')).toBeNull();
  // The Engine's sub-agent settings are rarely changed: under Advanced, closed until opened (#614).
  expect((document.getElementById('mdl-sub-a-1-advanced') as HTMLDetailsElement).open).toBe(false);
  await screen.getByText(en.settingsAdvanced, { exact: true }).click();
  await expect.element(screen.getByText(en.settingSubagentEffort)).toBeVisible();
  expect((document.getElementById('mdl-sub-a-1-max_concurrent_children') as HTMLInputElement).value).toBe('10');
  await expect.element(screen.getByText(en.settingsSubagentsAtOnce.replace('{0}', '10'))).toBeVisible();
  expect(document.getElementById('mdl-sub-a-1-effort')).not.toBeNull();
  expect(sent).toEqual([]);
});

test('a member below Owner reads every model and the sub-agent settings with no control', async () => {
  const settings = [{ key: 'delegation.max_concurrent_children', type: 'number' as const, choices: null, default: 10, value: 4, limits: { min: 1, integer: true }, label: 'settingSubagentLimit' }];
  await renderNode(<EachAgent readAt={Date.now()} company={company} owner={false} models={{ default: { options }, agents: [agent({ settings })] }}/>);
  expect(document.querySelectorAll('[role=switch]')).toHaveLength(0);
  expect(document.querySelectorAll('select')).toHaveLength(0);
  expect(document.querySelector('#mdl-sub-a-1-state')).toBeNull();
  expect(document.body.textContent).not.toContain('Follows');
  expect(document.body.textContent).not.toContain(key);
});

test('an Agent on a shared profile draws no sub-agent controls, since the server refuses every write there', async () => {
  const settings = [{ key: 'delegation.max_concurrent_children', type: 'number' as const, choices: null, default: 10, value: 4, limits: { min: 1, integer: true }, label: 'settingSubagentLimit' }];
  await renderNode(<EachAgent readAt={Date.now()} company={company} owner models={{ default: { options }, agents: [agent({ choosable: false, own: false, options: [], settings })] }}/>);
  expect(document.querySelector('#mdl-sub-a-1-advanced')).toBeNull();
  expect(document.querySelector('#mdl-sub-a-1-settings')).toBeNull();
  expect(document.querySelectorAll('select')).toHaveLength(0);
  expect(document.body.textContent).toContain(en.settingsModelsShared);
});

test('an Agent\'s "Thinks with" rows change its own profile\'s model, and an Agent on the Company profile only reads', async () => {
  const sent = stub();
  const screen = await renderNode(<AgentModel readAt={Date.now()} company={company} agent="a-1" name="Writer" model="openrouter/openai/gpt-5.5" options={options} choosable owner/>);
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toEqual({ url: '/api/agent-settings', body: { company, agent: 'a-1', setting: 'model', value: 'anthropic/claude-opus-4-6' } });
  await screen.unmount();
  await renderNode(<AgentModel readAt={Date.now()} company={company} agent="lead" name="Lead" model="openrouter/openai/gpt-5.5" options={[]} choosable={false} owner/>);
  expect(document.querySelectorAll('[role=radio]')).toHaveLength(0);
  expect(document.getElementById('set-model')?.textContent).toContain('gpt-5.5');
});

// #1545: the Engine kept the change but the Company log row the database did not take is said on the page, as a save that
// failed says it, instead of a success toast alone.
test('a save the Engine kept whose log row failed says so on the page', async () => {
  stub({ model: opus, running: opus, logged: false });
  const screen = await renderNode(<><ToastHost/><AgentModel readAt={Date.now()} company={company} agent="a-1" name="Writer" model={gpt} options={options} choosable owner/></>);
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.element(screen.getByText(en.settingNotLogged)).toBeVisible();
  expect(screen.container.textContent).not.toContain(en.settingsModelsSaved);
  await screen.unmount();
  stub({ model: opus, running: opus });
  const logged = await renderNode(<><ToastHost/><AgentModel readAt={Date.now()} company={company} agent="a-1" name="Writer" model={gpt} options={options} choosable owner/></>);
  await logged.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.element(logged.getByText(en.settingsModelsSaved)).toBeVisible();
  await logged.unmount();
});

// The warning offers the same save again: the Engine already holds the value, so the save changes nothing and completes
// the missing row.
test('a save whose log row failed offers the same save again, and says so once the row is written', async () => {
  const sent: object[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)) as object);
    const body = sent.length === 1 ? { model: opus, running: opus, logged: false } : { model: opus, running: opus };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
  const screen = await renderNode(<><ToastHost/><AgentModel readAt={Date.now()} company={company} agent="a-1" name="Writer" model={gpt} options={options} choosable owner/></>);
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.element(screen.getByText(en.settingNotLogged)).toBeVisible();
  await screen.getByRole('button', { name: en.tryAgain }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual(sent[0]);
  await expect.element(screen.getByText(en.changeSaved)).toBeVisible();
  await expect.poll(() => document.body.textContent?.includes(en.settingNotLogged)).toBe(false);
  await screen.unmount();
});

// A save overtaken by a newer one still says its row is missing: both were the Engine's, and the older one's row is not
// there. Its warning carries no retry, as its value is no longer the one the Engine holds.
test('a save overtaken by a newer one still says its log row is missing', async () => {
  const waiting: (() => void)[] = [];
  const sent: object[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)) as object);
    return new Promise<Response>(resolve => waiting.push(() => resolve(new Response(JSON.stringify(sent.length === 1 ? { model: opus, running: opus, logged: false } : { model: gpt, running: gpt }), { status: 200 }))));
  });
  const screen = await renderNode(<><ToastHost/><AgentModel readAt={Date.now()} company={company} agent="a-1" name="Writer" model={gpt} options={options} choosable owner/></>);
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => sent.length).toBe(1);
  await screen.getByRole('radio', { name: /gpt-5\.5/ }).click();
  waiting[0]();
  await expect.element(screen.getByText(en.settingNotLogged)).toBeVisible();
  expect(screen.getByRole('button', { name: en.tryAgain }).query()).toBeNull();
  await expect.poll(() => waiting.length).toBe(2);
  waiting[1]();
  await expect.element(screen.getByText(en.settingsModelsSaved)).toBeVisible();
  await screen.unmount();
});

test('the model choices are one Tab stop and the arrow keys move and select them', async () => {
 const sent = stub({ agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }] });
 const screen = await renderNode(<DefaultModel readAt={Date.now()} company="20000000-0000-0000-0000-000000000944" owner agents={crew([gpt])} options={options}/>);
 const first = screen.getByRole('radio', { name: /gpt-5.5/ });
 const second = screen.getByRole('radio', { name: /claude-opus-4-6/ });
 await expect.element(first).toHaveAttribute('aria-checked', 'true');
 expect(first.element().tabIndex).toBe(0);
 expect(second.element().tabIndex).toBe(-1);
 first.element().focus();
 await userEvent.keyboard('{ArrowDown}');
 // The Company's picker applies what the arrow selects at once (#2705).
 await expect.element(second).toHaveAttribute('aria-checked', 'true');
 expect(document.activeElement?.textContent).toContain('claude-opus-4-6');
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0].body).toEqual({ company: '20000000-0000-0000-0000-000000000944', setting: 'model', value: 'anthropic/claude-opus-4-6' });
 await screen.unmount();
 const agent = await renderNode(<AgentModel readAt={Date.now()} company={company} agent="a-1" name="Writer" model="openrouter/openai/gpt-5.5" options={options} choosable owner/>);
 const agentFirst = agent.getByRole('radio', { name: /gpt-5.5/ });
 const agentSecond = agent.getByRole('radio', { name: /claude-opus-4-6/ });
 expect(agentFirst.element().tabIndex).toBe(0);
 expect(agentSecond.element().tabIndex).toBe(-1);
 agentFirst.element().focus();
 await userEvent.keyboard('{ArrowRight}');
 await expect.poll(() => sent.length).toBe(2);
 expect(sent[1].body).toEqual({ company, agent: 'a-1', setting: 'model', value: 'anthropic/claude-opus-4-6' });
 expect(document.activeElement?.textContent).toContain('claude-opus-4-6');
});

test('a group with no model marked still gives its first choice the Tab stop and the keyboard can pick it', async () => {
 const sent = stub({ agents: [{ agent: 'dm-0', name: 'Lead', outcome: 'written' }] });
 const screen = await renderNode(<DefaultModel readAt={Date.now()} company="20000000-0000-0000-0000-000000000946" owner agents={crew([null])} options={options}/>);
 const first = screen.getByRole('radio', { name: /gpt-5.5/ });
 expect(first.element().tabIndex).toBe(0);
 expect(screen.getByRole('radio', { name: /claude-opus-4-6/ }).element().tabIndex).toBe(-1);
 first.element().focus();
 await userEvent.keyboard('{ArrowDown}');
 await expect.element(first).toHaveAttribute('aria-checked', 'true');
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0].body).toEqual({ company: '20000000-0000-0000-0000-000000000946', setting: 'model', value: 'openrouter/openai/gpt-5.5' });
 await screen.unmount();
 const agent = await renderNode(<AgentModel readAt={Date.now()} company={company} agent="a-1" name="Writer" model={null} options={options} choosable owner/>);
 const agentFirst = agent.getByRole('radio', { name: /gpt-5.5/ });
 expect(agentFirst.element().tabIndex).toBe(0);
 agentFirst.element().focus();
 await userEvent.keyboard('{ArrowDown}');
 await expect.poll(() => sent.length).toBe(2);
 expect(sent[1].body).toEqual({ company, agent: 'a-1', setting: 'model', value: 'openrouter/openai/gpt-5.5' });
});

test('each Agent in "Each agent" reads the model its profile holds and its own thinking level', async () => {
 const agents = [agent({ effort: 'high' }), agent({ id: 'a-2', name: 'Critic', model: 'anthropic/claude-opus-4-6', effort: 'low' })];
 await renderNode(<EachAgent readAt={Date.now()} company={company} owner={false} models={{ default: { options }, agents }}/>);
 expect(document.getElementById('mdl-agent-a-1-model')?.textContent).toBe(`openai/gpt-5.5 · ${en.settingsEffortHigh}`);
 expect(document.getElementById('mdl-agent-a-2-model')?.textContent).toBe(`claude-opus-4-6 · ${en.settingsEffortLow}`);
});

test('Thinking before answering is a real choice for the Owner, saved as the Company default, and it offers once to apply the new level to the agents still on the old one', async () => {
 const sent: { url: string, body: Record<string, unknown> }[] = [];
 const readAt = Date.now();
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
  sent.push({ url, body });
  if (url === '/api/company-effort') return Promise.resolve(new Response(JSON.stringify({ effort: body.effort, savedAt: Date.now() + 10 }), { status: 200 }));
  if (url === '/api/agent-settings') return Promise.resolve(new Response(JSON.stringify({ state: 'written', value: body.value, savedAt: Date.now() + 20, agents: [{ agent: body.agent, written: true }] }), { status: 200 }));
  return Promise.resolve(new Response('{}', { status: 404 }));
 });
 const crew = [agent({ id: 'a1', name: 'Lead', effort: 'medium' }), agent({ id: 'a2', name: 'Writer', effort: 'low' }), agent({ id: 'a3', name: 'Ads', effort: 'medium' })];
 const screen = await renderNode(<><ToastHost/><DefaultEffort company="20000000-0000-0000-0000-000000000961" owner effort="medium" agents={crew} readAt={readAt}/></>);
 expect(document.querySelector('#md-effort-head')?.getAttribute('aria-expanded')).toBe('true');
 expect(document.querySelector('[role=radiogroup]')).not.toBeNull();
 expect([...document.querySelectorAll('#md-effort [role=radio]')].map(control => control.id)).toEqual(['mdl-eff-low', 'mdl-eff-medium', 'mdl-eff-high']);
 // Every row drawn as a choice is a working control, never a plain list row.
 for (const control of document.querySelectorAll<HTMLButtonElement>('#md-effort [role=radio]')) {
  expect(control.tagName).toBe('BUTTON');
  expect(control.disabled).toBe(false);
 }
 await expect.element(screen.getByRole('radio', { name: new RegExp(`^${en.settingsEffortMedium}`) })).toHaveAttribute('aria-checked', 'true');
 await expect.element(screen.getByText(en.settingsEffortMediumHint)).toBeVisible();
 await screen.getByRole('radio', { name: new RegExp(`^${en.settingsEffortHigh}`) }).click();
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0]).toEqual({ url: '/api/company-effort', body: { company: '20000000-0000-0000-0000-000000000961', effort: 'high' } });
 await expect.poll(() => document.querySelector('#md-effort-value')?.textContent).toBe(en.settingsEffortHigh);
 await expect.element(screen.getByRole('radio', { name: new RegExp(`^${en.settingsEffortHigh}`) })).toHaveAttribute('aria-checked', 'true');
 await expect.element(screen.getByText(en.settingsEffortHighHint)).toBeVisible();
 // The old default was Medium: the offer lists Lead and Ads on Medium ticked, and Writer's own Low override unticked.
 await expect.poll(() => document.querySelector('#md-effort-apply-title')?.textContent).toBe(en.settingsEffortApplyOffer.replace('{0}', en.settingsEffortMedium));
 expect([...document.querySelectorAll<HTMLButtonElement>('#md-effort-apply [role=checkbox]')].map(control => [control.id, control.getAttribute('aria-checked')])).toEqual([
  ['mdl-eff-apply-a1', 'true'], ['mdl-eff-apply-a2', 'false'], ['mdl-eff-apply-a3', 'true']]);
 await screen.getByRole('button', { name: en.settingsEffortApplyTwo }).click();
 await expect.poll(() => sent.filter(request => request.url === '/api/agent-settings').length).toBe(2);
 expect(sent.filter(request => request.url === '/api/agent-settings').map(request => request.body)).toEqual([
  { company: '20000000-0000-0000-0000-000000000961', agent: 'a1', setting: 'agent.reasoning_effort', value: 'high' },
  { company: '20000000-0000-0000-0000-000000000961', agent: 'a3', setting: 'agent.reasoning_effort', value: 'high' }]);
 expect(document.querySelector('#md-effort-apply')).toBeNull();
 await expect.element(page.getByText(en.settingsEffortApplied)).toBeVisible();
 await screen.unmount();
});

test('in the apply offer an Agent override stays untouched unless chosen', async () => {
 const sent: { url: string, body: Record<string, unknown> }[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
  sent.push({ url, body });
  if (url === '/api/company-effort') return Promise.resolve(new Response(JSON.stringify({ effort: body.effort, savedAt: Date.now() + 10 }), { status: 200 }));
  return Promise.resolve(new Response(JSON.stringify({ state: 'written', value: body.value, savedAt: Date.now() + 20 }), { status: 200 }));
 });
 const crew = [agent({ id: 'a1', name: 'Lead', effort: 'medium' }), agent({ id: 'a2', name: 'Writer', effort: 'low' })];
 const screen = await renderNode(<DefaultEffort company="20000000-0000-0000-0000-000000000962" owner effort="medium" agents={crew} readAt={Date.now()}/>);
 await screen.getByRole('radio', { name: new RegExp(`^${en.settingsEffortHigh}`) }).click();
 await expect.poll(() => document.querySelector('#md-effort-apply')).not.toBeNull();
 await screen.getByRole('checkbox', { name: new RegExp(`^Writer`) }).click();
 await expect.element(screen.getByRole('checkbox', { name: new RegExp(`^Writer`) })).toHaveAttribute('aria-checked', 'true');
 await screen.getByRole('button', { name: en.settingsEffortApplyTwo }).click();
 await expect.poll(() => sent.filter(request => request.url === '/api/agent-settings').length).toBe(2);
 expect(sent.filter(request => request.url === '/api/agent-settings').map(request => request.body.agent)).toEqual(['a1', 'a2']);
 await screen.unmount();
});

test('an Agent that did not take the new thinking level stays offered, and only it is written again', async () => {
 const sent: unknown[] = [];
 let away = true;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
  if (url === '/api/company-effort') return Promise.resolve(new Response(JSON.stringify({ effort: body.effort, savedAt: Date.now() + 10 }), { status: 200 }));
  sent.push(body.agent);
  return Promise.resolve(away && body.agent === 'a2' ? new Response(JSON.stringify({ error: 'settingFailed' }), { status: 503 })
   : new Response(JSON.stringify({ state: 'written', value: body.value, savedAt: Date.now() + 20 }), { status: 200 }));
 });
 const crew = [agent({ id: 'a1', name: 'Lead', effort: 'medium' }), agent({ id: 'a2', name: 'Writer', effort: 'medium' })];
 const screen = await renderNode(<><ToastHost/><DefaultEffort company="20000000-0000-0000-0000-000000000964" owner effort="medium" agents={crew} readAt={Date.now()}/></>);
 await screen.getByRole('radio', { name: new RegExp(`^${en.settingsEffortHigh}`) }).click();
 await screen.getByRole('button', { name: en.settingsEffortApplyTwo }).click();
 await expect.element(page.getByText(en.settingsEffortApplyMissed.replace('{0}', 'Writer'))).toBeVisible();
 away = false;
 await screen.getByRole('button', { name: en.settingsEffortApplyOne }).click();
 await expect.poll(() => document.querySelector('#md-effort-apply')).toBeNull();
 expect(sent).toEqual(['a1', 'a2', 'a2']);
 await screen.unmount();
});

test('a Member who is not an Owner reads the default thinking level as a fact, never as radios or a check list', async () => {
 const screen = await renderNode(<DefaultEffort company="20000000-0000-0000-0000-000000000963" owner={false} effort="medium" agents={[]} readAt={Date.now()}/>);
 expect(document.querySelectorAll('#md-effort [role=radio]')).toHaveLength(0);
 expect(document.querySelectorAll('#md-effort [role=checkbox]')).toHaveLength(0);
 expect(document.querySelectorAll('#md-effort-body button')).toHaveLength(0);
 const fact = document.querySelector('#md-effort [data-fact=true]');
 expect(fact?.textContent).toContain(en.settingsEffortFactLabel);
 expect(fact?.textContent).toContain(en.settingsEffortMedium);
 expect(fact?.textContent).toContain(en.settingsEffortMediumHint);
 expect(document.querySelector('#md-effort-body')?.textContent).not.toContain('✓');
 await expect.element(screen.getByText(en.settingsEffortOwnerOnly)).toBeVisible();
 await screen.unmount();
});

test('a sub-agent model is one choice that saves the provider and the bare model id apart, as the Engine reads them', async () => {
 const sent = stub();
 const settings = [
  { key: 'delegation.model', type: 'string' as const, choices: null, default: '', value: 'openai/gpt-5.5', limits: null, label: 'settingSubagentModel' },
  { key: 'delegation.provider', type: 'string' as const, choices: null, default: '', value: '', limits: null, label: 'settingSubagentProvider' },
 ];
 const screen = await renderNode(<EachAgent readAt={Date.now()} company={company} owner models={{ default: { options }, agents: [agent({ settings })] }}/>);
 await screen.getByText(en.settingsAdvanced, { exact: true }).click();
 await screen.getByRole('combobox', { name: en.settingSubagentModel }).selectOptions('openrouter/openai/gpt-5.5');
 await expect.poll(() => sent.length).toBe(1);
 expect(sent[0]).toEqual({ url: '/api/agent-settings', body: { company, agent: 'a-1', settings: { 'delegation.provider': 'openrouter', 'delegation.model': 'openai/gpt-5.5' } } });
 // Changing the provider sends the model it runs on in the same request, so the Engine never holds one without the other.
 await screen.getByRole('combobox', { name: en.settingSubagentProvider }).selectOptions('anthropic');
 await expect.poll(() => sent.length).toBe(2);
 expect(sent[1].body).toEqual({ company, agent: 'a-1', settings: { 'delegation.provider': 'anthropic', 'delegation.model': 'openai/gpt-5.5' } });
 // Clearing the provider clears the pair together.
 await screen.getByRole('combobox', { name: en.settingSubagentProvider }).selectOptions('');
 await expect.poll(() => sent.length).toBe(3);
 expect(sent[2].body).toEqual({ company, agent: 'a-1', settings: { 'delegation.provider': '', 'delegation.model': '' } });
});

// #424: each provider row shows its company's logo, a file of this install, named by the provider; a provider with no
// logo in Lobe Icons keeps its first letter.
const tileOf = (row: Element | null) => {
  const tile = row?.querySelector('.tool-tile');
  return [tile?.getAttribute('aria-label'), tile?.querySelector('img.tool-logo')?.getAttribute('src') ?? tile?.textContent];
};
test('every default model group shows its provider\'s logo out of the radio\'s name', async () => {
  // Each account's group shows its provider's logo beside its name; a model's radio is named by the model alone.
  const screen = await renderNode(<DefaultModel readAt={Date.now()} company={company} owner agents={crew([null])} options={options}/>);
  expect(options.map(option => tileOf(document.getElementById(`mdl-def-g-${option.provider}`)))).toEqual([
    [null, '/logos/lobe/openrouter-color.svg'], [null, '/logos/lobe/anthropic.svg']]);
  await expect.element(screen.getByRole('radio', { name: /^openai\/gpt-5\.5/ })).toBeVisible();
  const loaded = [...document.querySelectorAll<HTMLImageElement>('img.tool-logo')];
  await expect.poll(() => loaded.every(image => image.complete && image.naturalWidth > 0)).toBe(true);
});


// #661: a choice is marked at once and its row says "Saving" while the Engine writes it; the page is never read again.
// A held answer stands in for an Engine write that takes 3 s.
const heldAnswer = () => {
  let answer: (status: number, body: object) => void = () => {};
  const sent: { url: string, method: string, body: unknown }[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    sent.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Promise<Response>(resolve => { answer = (status, body) => resolve(new Response(JSON.stringify(body), { status })); });
  });
  return { sent, answer: (status: number, body: object) => answer(status, body) };
};
test('a model choice is marked with "Saving" at once, nothing greyed, and is confirmed with no read of the page', async () => {
  const engine = heldAnswer();
  const screen = await renderNode(<AgentModel readAt={Date.now()} company={company} agent="a-saving" name="Writer" model="openrouter/openai/gpt-5.5" options={options} choosable owner/>);
  const picked = screen.getByRole('radio', { name: /claude-opus-4-6/ });
  const clicked = performance.now();
  await picked.click();
  await expect.element(picked).toHaveAttribute('aria-checked', 'true');
  await expect.element(screen.getByText(en.settingsSaving)).toBeVisible();
  expect(performance.now() - clicked).toBeLessThan(1000);
  expect(document.querySelectorAll('[role=radio]:disabled')).toHaveLength(0);
  expect(screen.getByRole('radio', { name: /gpt-5.5/ }).element().getAttribute('aria-checked')).toBe('false');
  engine.answer(200, { setting: 'model', agent: 'a-saving', model: 'anthropic/claude-opus-4-6', running: 'anthropic/claude-opus-4-6', savedAt: Date.now() });
  await expect.element(screen.getByText(en.settingsSaving)).not.toBeInTheDocument();
  await expect.element(picked).toHaveAttribute('aria-checked', 'true');
  expect(refresh).not.toHaveBeenCalled();
  // A page the router kept from before the save still shows what was saved; a page read after it shows the server's.
  await screen.unmount();
  await renderNode(<AgentModel readAt={Date.now() - 60000} company={company} agent="a-saving" name="Writer" model="openrouter/openai/gpt-5.5" options={options} choosable owner/>);
  await expect.element(page.getByRole('radio', { name: /claude-opus-4-6/ })).toHaveAttribute('aria-checked', 'true');
});

test('a model save that fails puts the row back on the old model and says why', async () => {
  const engine = heldAnswer();
  const screen = await renderNode(<AgentModel readAt={Date.now()} company={company} agent="a-failing" name="Writer" model="openrouter/openai/gpt-5.5" options={options} choosable owner/>);
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.element(screen.getByText(en.settingsSaving)).toBeVisible();
  engine.answer(502, { error: 'settingMismatch' });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsModelsError);
  await expect.element(screen.getByRole('radio', { name: /gpt-5.5/ })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('radio', { name: /claude-opus-4-6/ }).element().getAttribute('aria-checked')).toBe('false');
  expect(refresh).not.toHaveBeenCalled();
});

test('a second model choice made while the first is saving is sent after it, and the row ends on the last one', async () => {
  const answers: ((status: number, body: object) => void)[] = [];
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Promise<Response>(resolve => { answers.push((status, body) => resolve(new Response(JSON.stringify(body), { status }))); });
  });
  const three = [...options, { provider: 'openrouter', providerName: 'OpenRouter', model: 'google/gemini-3' }];
  const screen = await renderNode(<AgentModel readAt={Date.now()} company={company} agent="a-twice" name="Writer" model="openrouter/openai/gpt-5.5" options={three} choosable owner/>);
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await screen.getByRole('radio', { name: /gemini-3/ }).click();
  await expect.element(screen.getByRole('radio', { name: /gemini-3/ })).toHaveAttribute('aria-checked', 'true');
  expect(sent).toHaveLength(1);
  answers[0](200, { model: 'anthropic/claude-opus-4-6', running: 'anthropic/claude-opus-4-6', savedAt: Date.now() });
  await expect.poll(() => sent.length).toBe(2);
  await expect.element(screen.getByText(en.settingsSaving)).toBeVisible();
  answers[1](200, { model: 'openrouter/google/gemini-3', running: 'openrouter/google/gemini-3', savedAt: Date.now() + 1 });
  await expect.element(screen.getByText(en.settingsSaving)).not.toBeInTheDocument();
  await expect.element(screen.getByRole('radio', { name: /gemini-3/ })).toHaveAttribute('aria-checked', 'true');
});

// #663: speech-to-text and the Fallback model are marked at once with "Saving", held on the page, and go back on a failure.
test('a speech-to-text key shows its provider in use with "Saving" at once, and a failed save goes back with its form open', async () => {
  const engine = heldAnswer();
  const speech = '20000000-0000-0000-0000-000000000663';
  const screen = await renderNode(<SpeechToText readAt={Date.now()} company={speech} owner data={{ provider: null, keys: [], missing: [] }}/>);
  await page.elementLocator(document.querySelector('#mdl-stt-row-groq .link-btn')!).click();
  await screen.getByLabelText(en.settingsModelsKeyValue).fill(key);
  await screen.getByRole('button', { name: en.settingsModelsKeySave }).click();
  await expect.element(page.elementLocator(document.getElementById('mdl-stt-groq-state')!)).toHaveTextContent(en.settingsSaving);
  expect(document.querySelector('#mdl-stt-groq-form')).toBeNull();
  expect(document.body.textContent).not.toContain(key);
  engine.answer(502, { error: 'speechFailed' });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsModelsKeyError);
  await expect.element(screen.getByText(en.settingsSpeechNone)).toBeVisible();
  expect(document.querySelector('#mdl-stt-groq-form')).not.toBeNull();
  await screen.getByLabelText(en.settingsModelsKeyValue).fill(key);
  await screen.getByRole('button', { name: en.settingsModelsKeySave }).click();
  engine.answer(200, { provider: 'groq', keys: ['groq'], missing: [{ agent: 'a-1', name: 'Writer' }], failed: [], savedAt: Date.now() });
  await expect.element(screen.getByText(en.settingsSpeechInUse)).toBeVisible();
  await expect.element(screen.getByText(new RegExp(en.settingsSpeechMissing))).toBeVisible();
  // Removing it says "Saving" on the row it leaves.
  await screen.getByRole('button', { name: 'Turn off Groq' }).click();
  await expect.element(page.elementLocator(document.getElementById('mdl-stt-groq-state')!)).toHaveTextContent(en.settingsSaving);
  engine.answer(200, { provider: null, keys: ['groq'], missing: [], failed: [], savedAt: Date.now() });
  await expect.element(screen.getByText(en.settingsSpeechNone)).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
});

test('a failed speech-to-text key leaves another provider\'s form, opened while it saved, as it was', async () => {
  const engine = heldAnswer();
  const speech = '20000000-0000-0000-0000-000000000665';
  const screen = await renderNode(<SpeechToText readAt={Date.now()} company={speech} owner data={{ provider: null, keys: [], missing: [] }}/>);
  await page.elementLocator(document.querySelector('#mdl-stt-row-deepgram .link-btn')!).click();
  await screen.getByLabelText(en.settingsModelsKeyValue).fill(key);
  await screen.getByRole('button', { name: en.settingsModelsKeySave }).click();
  await page.elementLocator(document.querySelector('#mdl-stt-row-groq .link-btn')!).click();
  await screen.getByLabelText(en.settingsModelsKeyValue).fill('gsk-groq-component-key-0123');
  engine.answer(502, { error: 'speechFailed' });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsModelsKeyError);
  expect(document.querySelector('#mdl-stt-deepgram-form')).toBeNull();
  expect(document.querySelector('#mdl-stt-groq-form')).not.toBeNull();
  await screen.getByRole('button', { name: en.settingsModelsKeySave }).click();
  await expect.poll(() => engine.sent.length).toBe(2);
  expect(engine.sent[1].body).toEqual({ company: speech, provider: 'groq', intent: 'set', value: 'gsk-groq-component-key-0123' });
});

// #937: the Fallback model is applied to every Agent, never stored. The section reads what each Agent's profile holds:
// one value for all, or how many hold another; the Administrator picks one and applies it, a confirmation names each
// Agent whose value is written over, and an Agent not written is named after the apply.
const heldLine = () => document.querySelector('#md-fallback-held')?.textContent;
const team = (held: ({ model: string | null } | null)[]) => held.map((fallback, at) => agent({ id: `fb-${at}`, name: ['Lead', 'Writer', 'Ads', 'Notes'][at], fallback }));
test('the section says every Agent holds one Fallback model, or how many hold another, for every Role', async () => {
  const one = await renderNode(<FallbackModel readAt={Date.now()} company="20000000-0000-0000-0000-000000000937" owner={false} agents={team([{ model: opus }, { model: opus }])} options={options}/>);
  await expect.poll(() => document.querySelector('#md-fallback-value')?.textContent).toBe(opusName);
  expect(heldLine()).toBeUndefined();
  expect(document.querySelectorAll('[role=radio]')).toHaveLength(0);
  await expect.element(one.getByText(en.settingsModelsOwnerOnly)).toBeVisible();
  await one.unmount();
  const differ = await renderNode(<FallbackModel readAt={Date.now()} company="20000000-0000-0000-0000-000000000938" owner={false} agents={team([{ model: opus }, { model: null }, { model: opus }, null])} options={options}/>);
  await expect.poll(heldLine).toBe(en.settingsFallbackDifferFew.replace('{0}', '1').replace('{1}', '3').replace('{2}', opusName));
  await expect.element(differ.getByText(en.settingsFallbackUnread.replace('{0}', 'Notes'))).toBeVisible();
});

// #2610: on a slow Engine some Agents are not read; "Every agent holds None" was said of the few read.
test('while some Agents were not read, no line says "every agent", and the unread ones are named', async () => {
  const screen = await renderNode(<FallbackModel readAt={Date.now()} company="20000000-0000-0000-0000-000000002610" owner={false} agents={team([{ model: null }, null, null, { model: null }])} options={options}/>);
  await expect.poll(heldLine).toBe(en.settingsApplyAllRead.replace('{0}', en.settingsFallbackNone));
  expect(heldLine()).not.toMatch(/^Every agent:/);
  await expect.element(screen.getByText(en.settingsFallbackUnread.replace('{0}', 'Writer, Ads'))).toBeVisible();
  await screen.unmount();
});

test('an Administrator\'s Fallback pick is applied to every Agent at once, names who was not written, and Undo puts back what they all held', async () => {
  const engine = heldAnswer();
  const fallback = '20000000-0000-0000-0000-000000000939';
  const screen = await renderNode(<><ToastHost/><FallbackModel readAt={Date.now()} company={fallback} owner agents={team([{ model: null }, { model: null }, { model: opus }])} options={options}/></>);
  // The picker starts on what most Agents hold: None, which says the Agents wait until the account is back.
  await expect.element(screen.getByRole('radio', { name: new RegExp(en.settingsFallbackNone) })).toHaveAttribute('aria-checked', 'true');
  await expect.element(screen.getByText(en.settingsFallbackNoneHint)).toBeVisible();
  await expect.poll(heldLine).toBe(en.settingsFallbackDifferFew.replace('{0}', '1').replace('{1}', '3').replace('{2}', en.settingsFallbackNone));
  // A pick is sent at once.
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(1);
  expect(engine.sent[0]).toEqual({ url: '/api/fallback-model', method: 'POST', body: { company: fallback, value: opus } });
  engine.answer(200, { model: opus, savedAt: Date.now(), agents: [{ agent: 'fb-0', name: 'Lead', outcome: 'written' }, { agent: 'fb-1', name: 'Writer', outcome: 'unreachable' }, { agent: 'fb-2', name: 'Ads', outcome: 'unchanged' }] });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'Writer'));
  expect(document.querySelector('#md-fallback-saved')).toBeNull();
  // The Agents written hold it now; the one not written still holds its own, so one differs; picking again retries it.
  await expect.poll(heldLine).toBe(en.settingsFallbackDifferFew.replace('{0}', '1').replace('{1}', '3').replace('{2}', opusName));
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(2);
  engine.answer(200, { model: opus, savedAt: Date.now(), agents: [{ agent: 'fb-0', name: 'Lead', outcome: 'unchanged' }, { agent: 'fb-1', name: 'Writer', outcome: 'written' }, { agent: 'fb-2', name: 'Ads', outcome: 'unchanged' }] });
  await expect.element(screen.getByText(en.settingsFallbackApplied)).toBeVisible();
  await expect.poll(() => document.querySelector('#md-fallback-value')?.textContent).toBe(opusName);
  expect(heldLine()).toBeUndefined();
  // None for every Agent, then Undo: what they all held is applied again.
  await screen.getByRole('radio', { name: new RegExp(en.settingsFallbackNone) }).click();
  await expect.poll(() => engine.sent.length).toBe(3);
  expect(engine.sent[2].body).toEqual({ company: fallback, value: null });
  engine.answer(200, { model: null, savedAt: Date.now(), agents: ['fb-0', 'fb-1', 'fb-2'].map((agent, at) => ({ agent, name: ['Lead', 'Writer', 'Ads'][at], outcome: 'written' })) });
  await expect.poll(() => document.querySelector('#md-fallback-value')?.textContent).toBe(en.settingsFallbackNone);
  await undo().click();
  await expect.poll(() => engine.sent.length).toBe(4);
  expect(engine.sent[3].body).toEqual({ company: fallback, value: opus, undo: { agents: ['fb-0', 'fb-1', 'fb-2'], holds: null } });
  engine.answer(200, { model: opus, savedAt: Date.now(), agents: ['fb-0', 'fb-1', 'fb-2'].map((agent, at) => ({ agent, name: ['Lead', 'Writer', 'Ads'][at], outcome: 'written' })) });
  await expect.element(screen.getByText(en.settingsUndone)).toBeVisible();
  await expect.poll(() => document.querySelector('#md-fallback-value')?.textContent).toBe(opusName);
  // A refusal says why and keeps what the Agents hold.
  await screen.getByRole('radio', { name: /gpt-5.5/ }).click();
  await expect.poll(() => engine.sent.length).toBe(5);
  engine.answer(400, { error: 'settingModelNotEnabled' });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsModelsNotEnabled);
  await expect.poll(() => document.querySelector('#md-fallback-value')?.textContent).toBe(opusName);
  await expect.element(screen.getByRole('radio', { name: /claude-opus-4-6/ })).toHaveAttribute('aria-checked', 'true');
  expect(refresh).not.toHaveBeenCalled();
});

// #1131: the Company's image backend. The Engine's own route says which rows the Company can use; the section names the
// ChatGPT sign-in one in words, says what every Agent makes images with or how many use another, applies the pick to
// every Agent, and tells a Company with none what would add one.
const imageOptions: NonNullable<CompanyImages['options']> = [{ name: 'FAL.ai', chatgpt: false }, { name: 'OpenAI (Codex auth)', chatgpt: true }];
// The row as the screen draws it, its own read beside the Agents (#4510).
const imageRow = (held: ({ name: string | null } | null)[], options: CompanyImages['options']) => ({ reading: false,
  agents: held.map((_, at) => agent({ id: `img-${at}`, name: ['Lead', 'Writer', 'Ads'][at] })),
  images: { options, agents: Object.fromEntries(held.map((image, at) => [`img-${at}`, image])) } });
const imageLine = () => document.querySelector('#md-images-held')?.textContent;
test('the row says what every Agent makes images with, the picker starts on the ChatGPT sign-in, and a pick applies it to every Agent', async () => {
  const engine = heldAnswer();
  const images = '20000000-0000-0000-0000-000000001131';
  const screen = await renderNode(<><ToastHost/><ImagesMadeWith readAt={Date.now()} company={images} owner {...imageRow([{ name: null }, { name: null }], imageOptions)}/></>);
  // Nothing is held yet: the row says so, and the picker starts on the ChatGPT sign-in rather than on nothing.
  expect(document.querySelector('#md-images-value')?.textContent).toBe(en.settingsImagesNone);
  const chatgpt = screen.getByRole('radio', { name: en.settingsImagesChatgpt });
  await expect.element(chatgpt).toHaveAttribute('aria-checked', 'true');
  await chatgpt.click();
  await expect.poll(() => engine.sent.length).toBe(1);
  expect(engine.sent[0]).toEqual({ url: '/api/image-provider', method: 'POST', body: { company: images, value: 'OpenAI (Codex auth)' } });
  engine.answer(200, { image: 'OpenAI (Codex auth)', savedAt: Date.now(), agents: [{ agent: 'img-0', name: 'Lead', outcome: 'written' }, { agent: 'img-1', name: 'Writer', outcome: 'written' }] });
  await expect.element(screen.getByText(en.settingsImagesApplied)).toBeVisible();
  await expect.poll(() => document.querySelector('#md-images-value')?.textContent).toBe(en.settingsImagesChatgpt);
  expect(imageLine()).toBeUndefined();
  // The other row is a name the Engine gave, kept as it is, and picking it writes its own row.
  await screen.getByRole('radio', { name: 'FAL.ai' }).click();
  await expect.poll(() => engine.sent.length).toBe(2);
  expect(engine.sent[1]).toEqual({ url: '/api/image-provider', method: 'POST', body: { company: images, value: 'FAL.ai' } });
  engine.answer(400, { error: 'imageNotEnabled' });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsImagesNotEnabled);
  expect(refresh).not.toHaveBeenCalled();
});

test('a backend the Agents use that the Company cannot use now is shown as the current value, never offered as a choice', async () => {
  const sent = stub();
  const onlyChatgpt = imageOptions.filter(option => option.chatgpt);
  const screen = await renderNode(<ImagesMadeWith readAt={Date.now()} company="20000000-0000-0000-0000-000000001136" owner {...imageRow([{ name: 'FAL.ai' }, { name: 'FAL.ai' }], onlyChatgpt)}/>);
  // The current value stays in the row, and the picker offers only what can run.
  expect(document.querySelector('#md-images-value')?.textContent).toBe('FAL.ai');
  await expect.element(screen.getByText(en.settingsImagesUnavailableNow.replace('{0}', 'FAL.ai'))).toBeVisible();
  expect(document.querySelectorAll('#md-images [role=radio]')).toHaveLength(1);
  expect([...document.querySelectorAll('#md-images [role=radio]')].map(row => row.getAttribute('aria-checked'))).toEqual(['false']);
  await screen.getByRole('radio', { name: en.settingsImagesChatgpt }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toEqual({ company: '20000000-0000-0000-0000-000000001136', value: 'OpenAI (Codex auth)' });
  await screen.unmount();
});

test('an Agent the Engine says cannot use the applied backend is named, and no success is claimed', async () => {
  const engine = heldAnswer();
  const missing = '20000000-0000-0000-0000-000000001137';
  const screen = await renderNode(<><ToastHost/><ImagesMadeWith readAt={Date.now()} company={missing} owner {...imageRow([{ name: 'FAL.ai' }, { name: 'FAL.ai' }], imageOptions)}/></>);
  await screen.getByRole('radio', { name: en.settingsImagesChatgpt }).click();
  await expect.poll(() => engine.sent.length).toBe(1);
  engine.answer(200, { image: 'OpenAI (Codex auth)', savedAt: Date.now(), agents: [{ agent: 'img-0', name: 'Lead', outcome: 'written' }, { agent: 'img-1', name: 'Writer', outcome: 'missing' }] });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsImagesMissing.replace('{0}', 'Writer'));
  expect(document.querySelector('#md-images-saved')).toBeNull();
  await screen.unmount();
});

test('a Company with no image backend is told so, and a member reads what makes images with no control', async () => {
  const none = await renderNode(<ImagesMadeWith readAt={Date.now()} company="20000000-0000-0000-0000-000000001132" owner {...imageRow([{ name: 'OpenAI (Codex auth)' }], [])}/>);
  await expect.element(none.getByText(en.settingsImagesNoBackend)).toBeVisible();
  expect(document.querySelector('#md-images-apply')).toBeNull();
  await none.unmount();
  const arNone = await renderNode(<ImagesMadeWith readAt={Date.now()} company="20000000-0000-0000-0000-000000001133" owner {...imageRow([{ name: null }], [])}/>);
  await expect.element(arNone.getByText(en.settingsImagesNoBackend)).toBeVisible();
  await arNone.unmount();
  const member = await renderNode(<ImagesMadeWith readAt={Date.now()} company="20000000-0000-0000-0000-000000001134" owner={false}
    {...imageRow([{ name: 'OpenAI (Codex auth)' }, { name: 'FAL.ai' }], imageOptions)}/>);
  await expect.poll(imageLine).toBe(en.settingsImagesDifferTwo.replace('{0}', '1').replace('{1}', '2').replace('{2}', en.settingsImagesChatgpt));
  expect(document.querySelectorAll('#md-images [role=radio]')).toHaveLength(0);
  await expect.element(member.getByText(en.settingsImagesOwnerOnly)).toBeVisible();
  await member.unmount();
  const unread = await renderNode(<ImagesMadeWith readAt={Date.now()} company="20000000-0000-0000-0000-000000001135" owner {...imageRow([null], null)}/>);
  expect(document.querySelector('#md-images-value')?.textContent).toBe(en.settingsImagesUnreadNow);
  await expect.element(unread.getByRole('region').getByText(en.settingsImagesUnreadNow)).toBeVisible();
});

test('the row says it is being read until its own read lands, and offers nothing meanwhile', async () => {
  await renderNode(<ImagesMadeWith readAt={0} company="20000000-0000-0000-0000-000000004510" owner {...imageRow([null], null)} images={null} reading/>);
  expect(document.querySelector('#md-images-value')?.textContent).toBe(en.settingsPartReading);
  expect(document.querySelectorAll('#md-images [role=radio]')).toHaveLength(0);
  expect(imageLine()).toBeUndefined();
});
// #1262: the models of Hermes's side jobs. The jobs are the ones the Engine describes, named in its words; each says what
// every Agent uses for it, the Engine's own choice when nobody picked one, and an Administrator applies a model from the
// Company's choices, or the Engine's choice, to every Agent. A member reads each with no control.
const jobs: SideJob[] = [{ job: 'vision', name: 'Vision' }, { job: 'title_generation', name: 'Title Generation' }, { job: 'made_up_job', name: 'Made Up Job' }];
const jobTeam = (held: (Record<string, string | null> | null)[]) => held.map((sideJobs, at) => agent({ id: `job-${at}`, name: ['Lead', 'Writer', 'Ads'][at], sideJobs }));
const jobLine = (job: string) => document.querySelector(`#md-job-${job}-held`)?.textContent;
test('the side jobs the Engine describes are listed, each saying the Engine chooses until a model is applied to every Agent', async () => {
  const engine = heldAnswer();
  const company = '20000000-0000-0000-0000-000000001262';
  const none = { vision: null, title_generation: null, made_up_job: null };
  const screen = await renderNode(<><ToastHost/><SideJobs readAt={Date.now()} company={company} owner agents={jobTeam([none, { ...none, vision: opus }])} jobs={jobs} options={options}/></>);
  // The closed row says how many jobs have a model of their own.
  expect(document.querySelector('#md-jobs-value')?.textContent).toBe(en.settingsSideJobsOwn.replace('{0}', '1').replace('{1}', '3'));
  // Every job the description names is listed, a made-up one too, and one nobody picked shows the Engine's choice. Each is
  // named in words by what it does, never by the Engine's key (#2700); one gtmworks has no words for keeps the Engine's name.
  for (const name of [en.settingsSideJob_vision, en.settingsSideJob_title_generation, 'Made Up Job']) await expect.element(screen.getByRole('group', { name })).toBeVisible();
  expect(document.querySelector('#md-jobs')?.textContent).not.toMatch(/Title Generation|Vision/);
  expect(document.querySelector<HTMLSelectElement>('#md-job-title_generation-model')?.value).toBe('');
  expect(jobLine('title_generation')).toBeUndefined();
  await expect.poll(() => jobLine('vision')).toBe(en.settingsSideJobsDifferTwo.replace('{0}', '1').replace('{1}', '2').replace('{2}', en.settingsSideJobsEngineChoice));
  // A pick is sent at once, for that one job.
  const title = screen.getByRole('group', { name: en.settingsSideJob_title_generation });
  await title.getByRole('combobox', { name: en.settingsSideJobsModelField.replace('{0}', en.settingsSideJob_title_generation) }).selectOptions(opus);
  await expect.poll(() => engine.sent.length).toBe(1);
  expect(engine.sent[0]).toEqual({ url: '/api/agent-settings', method: 'POST', body: { company, sideJob: 'title_generation', value: opus } });
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'job-0', name: 'Lead', outcome: 'written' }, { agent: 'job-1', name: 'Writer', outcome: 'refused' }] });
  // The Agent whose write was not kept is named; the others hold it.
  await expect.element(title.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'Writer'));
  await expect.poll(() => jobLine('title_generation')).toBe(en.settingsSideJobsDifferTwo.replace('{0}', '1').replace('{1}', '2').replace('{2}', opusName));
  // The select says the Agents differ, so the model shown before can be chosen again: it is sent again for every Agent.
  const titleSelect = () => document.querySelector<HTMLSelectElement>('#md-job-title_generation-model')!;
  expect(titleSelect().selectedOptions[0]?.textContent).toBe(en.settingsSideJobsMixed);
  await title.getByRole('combobox').selectOptions(opus);
  await expect.poll(() => engine.sent.length).toBe(2);
  expect(engine.sent[1]).toEqual({ url: '/api/agent-settings', method: 'POST', body: { company, sideJob: 'title_generation', value: opus } });
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'job-0', name: 'Lead', outcome: 'unchanged' }, { agent: 'job-1', name: 'Writer', outcome: 'written' }] });
  await expect.poll(() => jobLine('title_generation')).toBeUndefined();
  expect(titleSelect().value).toBe(opus);
  // Leaving one to the Engine sends no model, and the job's own Saved tick shows.
  const vision = screen.getByRole('group', { name: en.settingsSideJob_vision });
  await vision.getByRole('combobox').selectOptions(opus);
  await expect.poll(() => engine.sent.length).toBe(3);
  engine.answer(200, { value: opus, savedAt: Date.now(), agents: [{ agent: 'job-0', name: 'Lead', outcome: 'written' }, { agent: 'job-1', name: 'Writer', outcome: 'unchanged' }] });
  await vision.getByRole('combobox').selectOptions('');
  await expect.poll(() => engine.sent.length).toBe(4);
  expect(engine.sent[3]).toEqual({ url: '/api/agent-settings', method: 'POST', body: { company, sideJob: 'vision', value: null } });
  engine.answer(200, { value: null, savedAt: Date.now(), agents: [{ agent: 'job-0', name: 'Lead', outcome: 'written' }, { agent: 'job-1', name: 'Writer', outcome: 'written' }] });
  await expect.element(screen.getByText(en.settingsSideJobsApplied.replace('{0}', en.settingsSideJob_vision)).first()).toBeVisible();
  await expect.element(vision.getByText(en.settingsSavedTick)).toBeVisible();
  expect(jobLine('vision')).toBeUndefined();
  // A side job the Engine no longer has says so.
  await screen.getByRole('group', { name: 'Made Up Job' }).getByRole('combobox').selectOptions(opus);
  await expect.poll(() => engine.sent.length).toBe(5);
  engine.answer(400, { error: 'settingUnknown' });
  await expect.element(screen.getByRole('group', { name: 'Made Up Job' }).getByRole('alert')).toHaveTextContent(en.settingsSideJobsGone);
  expect(refresh).not.toHaveBeenCalled();
  await screen.unmount();
});

// #5481: the Company chose a model for summing up long Conversations, its provider refused it and another did the work, and
// nothing said so.
test('a side job whose chosen model was refused says so, with the Agents it was for and the model that did the work, until another is chosen', async () => {
  const engine = heldAnswer();
  const compression: SideJob = { job: 'compression', name: 'Compression' };
  const team = [...jobTeam([{ compression: opus }, { compression: opus }, { compression: null }]), agent({ id: 'job-3', name: 'Sales', sideJobs: { compression: opus } })].map((one, at): AgentModels => ({ ...one, sideJobsRefused: at === 1 ? undefined : { compression: at ? opusName : 'gpt-6.3-astra' } }));
  const screen = await renderNode(<><ToastHost/><SideJobs readAt={Date.now()} company="20000000-0000-0000-0000-000000005481" owner agents={team} jobs={[compression]} options={options}/></>);
  const own = en.settingsSideJobsOwn.replace('{0}', '1').replace('{1}', '1');
  expect(document.querySelector('#md-jobs-value')?.textContent).toBe(en.settingsSideJobsRefusedRow.replace('{0}', own));
  const lines = () => [...document.querySelectorAll('#md-job-compression-refused p')].map(line => line.textContent);
  expect(lines()).toEqual([en.settingsSideJobsRefused.replace('{0}', opusName).replace('{1}', 'Lead').replace('{2}', 'gpt-6.3-astra'),
    en.settingsSideJobsRefusedSame.replace('{0}', opusName).replace('{1}', 'Sales')]);
  await screen.getByRole('group', { name: en.settingsSideJob_compression }).getByRole('combobox').selectOptions('');
  await expect.poll(() => engine.sent.length).toBe(1);
  engine.answer(200, { value: null, savedAt: Date.now(), agents: ['Lead', 'Writer', 'Ads', 'Sales'].map((name, at) => ({ agent: `job-${at}`, name, outcome: at === 2 ? 'unchanged' : 'written' })) });
  await expect.poll(lines).toEqual([]);
  expect(document.querySelector('#md-jobs-value')?.textContent).toBe(en.settingsSideJobsAllOwn);
  await screen.unmount();
});

test('a member reads every side job with no control, and a read that failed or found none says so', async () => {
  const member = await renderNode(<SideJobs readAt={Date.now()} company="20000000-0000-0000-0000-000000001263" owner={false}
    agents={jobTeam([{ vision: opus }, { vision: opus }])} jobs={jobs.slice(0, 1)} options={options}/>);
  expect(document.querySelector('#md-job-vision-value')?.textContent).toBe(opusName);
  expect(document.querySelectorAll('#md-jobs select, #md-jobs .set-actions button')).toHaveLength(0);
  await expect.element(member.getByText(en.settingsSideJobsOwnerOnly)).toBeVisible();
  await member.unmount();
  const unread = await renderNode(<SideJobs readAt={Date.now()} company="20000000-0000-0000-0000-000000001264" owner agents={jobTeam([null])} jobs={null} options={options}/>);
  expect(document.querySelector('#md-jobs-value')?.textContent).toBe(en.settingsSideJobsUnreadAll);
  await expect.element(unread.getByRole('region').getByText(en.settingsSideJobsUnreadAll)).toBeVisible();
  await unread.unmount();
  const none = await renderNode(<SideJobs readAt={Date.now()} company="20000000-0000-0000-0000-000000001265" owner agents={jobTeam([{}])} jobs={[]} options={options}/>);
  await expect.element(none.getByRole('region').getByText(en.settingsSideJobsNone)).toBeVisible();
  await none.unmount();
  // One Agent's profile not read now is named under each side job, never counted as holding the Engine's choice.
  const partly = await renderNode(<SideJobs readAt={Date.now()} company="20000000-0000-0000-0000-000000001266" owner agents={jobTeam([{ vision: null }, null])} jobs={jobs.slice(0, 1)} options={options}/>);
  await expect.element(partly.getByText(en.settingsSideJobsUnread.replace('{0}', 'Writer'))).toBeVisible();
  // #2610: "Every agent" is said only of every Agent; with one unread, the line speaks of the ones read.
  await expect.poll(() => jobLine('vision')).toBe(en.settingsApplyAllRead.replace('{0}', en.settingsSideJobsEngineChoice));
});

test('after an apply most Agents did not take, the picker keeps the value applied, so picking it again retries it', async () => {
  const engine = heldAnswer();
  const screen = await renderNode(<FallbackModel readAt={Date.now()} company="20000000-0000-0000-0000-000000000940" owner agents={team([{ model: null }, { model: null }, { model: null }])} options={options}/>);
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(1);
  engine.answer(200, { model: opus, savedAt: Date.now(), agents: [{ agent: 'fb-0', name: 'Lead', outcome: 'written' }, { agent: 'fb-1', name: 'Writer', outcome: 'unreachable' }, { agent: 'fb-2', name: 'Ads', outcome: 'refused' }] });
  await expect.element(screen.getByRole('alert')).toHaveTextContent(en.settingsApplyNotWritten.replace('{0}', 'Writer, Ads'));
  // Most Agents still hold None, yet the picker stays on the value applied, and picking it again sends it.
  await expect.element(screen.getByRole('radio', { name: /claude-opus-4-6/ })).toHaveAttribute('aria-checked', 'true');
  await screen.getByRole('radio', { name: /claude-opus-4-6/ }).click();
  await expect.poll(() => engine.sent.length).toBe(2);
  expect(engine.sent[1].body).toEqual({ company: '20000000-0000-0000-0000-000000000940', value: opus });
});

// #2965: a chain someone gave a profile in the Engine with several entries names each entry by its own model.
test('a Fallback chain of several entries names each model by its own name', async () => {
  const chain = `${opus}, openrouter/openai/gpt-5.5`;
  const screen = await renderNode(<AgentFallbackModel company={company} agent="fb-chain" fallback={{ model: chain }} readAt={Date.now()}/>);
  await expect.element(screen.getByText(`${opusName}, openai/gpt-5.5`)).toBeVisible();
  await screen.unmount();
  await renderNode(<FallbackModel readAt={Date.now()} company="20000000-0000-0000-0000-000000002965" owner={false} agents={team([{ model: chain }, { model: chain }])} options={options}/>);
  await expect.poll(() => document.querySelector('#md-fallback-value')?.textContent).toBe(`${opusName}, openai/gpt-5.5`);
});

test('an Agent\'s page shows the Fallback model its profile holds as a fact, None and unread too', async () => {
  const held = await renderNode(<AgentFallbackModel company={company} agent="fb-page" fallback={{ model: opus }} readAt={Date.now()}/>);
  await expect.element(held.getByText(opusName)).toBeVisible();
   expect(document.querySelectorAll('button,[role=radio]')).toHaveLength(0);
  await held.unmount();
  const none = await renderNode(<AgentFallbackModel company={company} agent="fb-none" fallback={{ model: null }} readAt={Date.now()}/>);
  await expect.element(none.getByText(en.settingsFallbackNone)).toBeVisible();
  await none.unmount();
  const unread = await renderNode(<AgentFallbackModel company={company} agent="fb-unread" fallback={null} readAt={Date.now()}/>);
  await expect.element(unread.getByText(en.settingsAgentFallbackUnread)).toBeVisible();
});

// #3020, #2997: an Owner whose model choices could not be read still sees every fact each profile holds, the sub-agent
// limit among them; only the pickers whose choices are unread say so.
test('choices that could not be read are said by their own pickers, and the sub-agent limit and each model are still drawn', async () => {
  // The Agent's own choices, read once its row is reached for, are unread too.
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ data: { models: { default: { options: [] }, agents: [{ ...agent(), options: null }] } }, readAt: Date.now() }), { status: 200 })));
  const settings = [{ key: 'delegation.max_concurrent_children', type: 'number' as const, choices: null, default: 10, value: 4, limits: { min: 1, integer: true }, label: 'settingSubagentLimit' }];
  const writer = agent({ settings, options: undefined, fallback: { model: null } });
  const screen = await renderNode(<><DefaultModel readAt={Date.now()} company={company} owner agents={[writer]} options={null}/>
    <FallbackModel readAt={Date.now()} company={company} owner agents={[writer]} options={null}/>
    <EachAgent readAt={Date.now()} company={company} owner models={{ default: { options: null }, agents: [writer] }}/></>);
  expect(document.querySelectorAll('.md-choices-unread')).toHaveLength(2);
  expect(document.getElementById('md-default-value')?.textContent).toContain('gpt-5.5');
  expect(document.querySelectorAll('#md-default [role=radio], #md-fallback [role=radio]')).toHaveLength(0);
  expect(document.getElementById('mdl-agent-a-1-model')?.textContent).toContain('gpt-5.5');
  await screen.getByText(en.settingsAdvanced, { exact: true }).click();
  expect((document.getElementById('mdl-sub-a-1-max_concurrent_children') as HTMLInputElement).value).toBe('4');
  await expect.poll(() => [...(document.getElementById('mdl-sub-a-1-model') as HTMLSelectElement).options].map(option => option.value)).toEqual(['', '-unread']);
});

test('an Agent\'s page whose own choices are unread shows the model it holds and says its choices are unread', async () => {
  await renderNode(<AgentModel readAt={Date.now()} company={company} agent="a-1" name="Writer" model="openrouter/openai/gpt-5.5" options={null} choosable owner/>);
  expect(document.querySelectorAll('[role=radio]')).toHaveLength(0);
  expect(document.getElementById('set-model')?.textContent).toContain('gpt-5.5');
  expect(document.querySelector('.md-choices-unread')?.textContent).toBe(`${en.settingsModelsUnread} ${en.tryAgain}`);
});

// #2997: the Company's first read asks no Agent's own model list; each Agent's picker reads its own once the Owner reaches
// for it, with the one Agent's part its page reads, and nothing before.
test('each Agent\'s picker reads its own choices once reached for, and none is read before', async () => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url);
    const data = { models: { default: { options: [] }, agents: [{ ...agent(), options }] } };
    return Promise.resolve(new Response(JSON.stringify({ data, readAt: Date.now() }), { status: 200 }));
  });
  const screen = await renderNode(<EachAgent readAt={Date.now()} company={company} owner asked={1} models={{ default: { options }, agents: [agent({ options: undefined }), agent({ id: 'a-2', name: 'Critic', options: undefined })] }}/>);
  const field = screen.getByRole('combobox', { name: en.settingsModelsModelField.replace('{0}', 'Writer') });
  await new Promise(done => setTimeout(done, 300));
  expect(asked).toEqual([]);
  expect([...(field.element() as HTMLSelectElement).options].map(option => option.value)).toEqual(['openrouter/openai/gpt-5.5']);
  await field.hover();
  await expect.poll(() => [...(field.element() as HTMLSelectElement).options].map(option => option.value)).toEqual(['openrouter/openai/gpt-5.5', 'anthropic/claude-opus-4-6']);
  // The first read of a drawing names it (`since`, #3216), so the server answers it with what the page's other parts asked since.
  expect(asked.filter(url => !url.includes('kept=1'))).toEqual([`/api/settings-parts?company=${company}&part=agentModel&agent=a-1&since=1`]);
});
