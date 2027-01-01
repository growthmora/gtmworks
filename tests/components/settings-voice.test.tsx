import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { VoiceSettings } from '@/app/settings-voice';
import { ToastHost } from '@/app/toast';
import type { CompanyVoice } from '@/lib/company-speech.mjs';
import { fakeClock, untilDrawn } from './fake-clock';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #863: Settings → Voice. Hermes's own speech-to-text options for the whole Company, read by the page after it is
// drawn: the Owner changes each at once, a Manager reads them, and the choices are the ones Hermes offers the provider.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq-learning/settings' }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const voice = (over: Partial<CompanyVoice> = {}): CompanyVoice => ({ provider: 'openai', keys: ['openai', 'groq'], language: 'en', model: 'whisper-1', prompt: '', trimSilence: true,
 languages: ['', 'ar', 'en'], models: ['whisper-1', 'gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'gpt-transcribe'], live: false, liveReady: false, ...over });
const json = (body: object, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
// The route: a read answers `read`, a save answers the read with the change and `failed`.
function engine(read: CompanyVoice, failed: { agent: string | null, name: string | null }[] = []) {
 const sent: { url: string, body: Record<string, unknown> }[] = [];
 let held = read;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (!init?.method || init.method === 'GET') return json({ data: held, readAt: Date.now() });
  const body = JSON.parse(String(init.body)) as Record<string, unknown>;
  sent.push({ url, body });
  if (url === '/api/speech-provider') { held = { ...held, provider: body.provider as CompanyVoice['provider'], model: 'whisper-large-v3-turbo', models: ['whisper-large-v3-turbo', 'whisper-large-v3'] }; return json({ provider: held.provider, keys: held.keys, missing: [], failed: [], savedAt: Date.now() }); }
  const options = Object.fromEntries(Object.entries(body).filter(([name]) => name !== 'company'));
  held = { ...held, ...options, ...(typeof options.prompt === 'string' ? { prompt: options.prompt.trim() } : {}) };
  return json({ ...held, failed, savedAt: Date.now() });
 });
 return sent;
}
const voicePage = (owner = true) => render(<><VoiceSettings company={company} slug="pq-learning" owner={owner}/><ToastHost/></>);
const optionsOf = (id: string) => [...document.querySelectorAll<HTMLOptionElement>(`#${id} option`)].map(option => [option.value, option.textContent]);

// #2437: leaving Voice aborts its read, and the abort can land while the answer's body is still arriving. The page catches
// that rejection as it catches the read's own failure: none is left unhandled, which the app reports as a page error.
test('leaving Voice while its read\'s answer is still arriving leaves no unhandled rejection', async () => {
 const unhandled: unknown[] = [];
 const recordUnhandled = (event: PromiseRejectionEvent) => { unhandled.push(event.reason); event.preventDefault(); };
 window.addEventListener('unhandledrejection', recordUnhandled);
 let bodyRead = false;
 // The answer's headers are in, and its body is read until the read is aborted, then fails with the abort's reason, as
 // the browser's own body read does.
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => Promise.resolve({ ok: true, status: 200, json: () => {
  bodyRead = true;
  return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true }));
 } } as unknown as Response));
 try {
  const screen = await voicePage();
  await expect.poll(() => bodyRead).toBe(true);
  await screen.unmount();
  await new Promise(done => setTimeout(done, 50));
  expect(unhandled.map(String)).toEqual([]);
 } finally { window.removeEventListener('unhandledrejection', recordUnhandled); }
});

// #5022: a read never answered (a phone changed network, a computer slept) kept Voice on "Reading…" for good, and held its
// place among the four reads the page opens at once.
test('Voice whose read is never answered says it could not be read', async () => {
 fakeClock();
 let asked: AbortSignal | null | undefined;
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => { asked = init?.signal; return new Promise<Response>(() => {}); });
 const screen = await voicePage();
 await untilDrawn(() => !!asked, 'the read');
 // A slow Engine's answer is still waited for.
 await vi.advanceTimersByTimeAsync(55_000);
 expect(asked?.aborted).toBe(false);
 await expect.element(screen.getByText('Reading…')).toBeVisible();
 await vi.advanceTimersByTimeAsync(5000);
 await untilDrawn(() => document.body.textContent?.includes('Couldn’t read the voice settings right now.') ?? false, 'the read that failed');
});

test('the Owner sets the language to Automatic once, and the page says it saved for every Agent', async () => {
 const sent = engine(voice());
 const screen = await voicePage();
 const language = screen.getByRole('combobox', { name: 'Language' });
 await expect.element(language).toHaveValue('en');
 expect(optionsOf('vc-language')).toEqual([['', 'Automatic'], ['ar', 'Arabic'], ['en', 'English']]);
 await language.selectOptions('');
 await expect.poll(() => sent.map(item => [item.url, item.body])).toEqual([['/api/voice-settings', { company, language: '' }]]);
 await expect.element(screen.getByText('Voice settings saved.')).toBeVisible();
 await expect.element(language).toHaveValue('');
});

test('the model is the provider\'s own list, the vocabulary is saved with its own button, and the silence trim is a switch', async () => {
 const sent = engine(voice());
 const screen = await voicePage();
 await screen.getByRole('combobox', { name: 'Model' }).selectOptions('gpt-4o-transcribe');
 const words = screen.getByRole('textbox', { name: 'Vocabulary' });
 await words.fill('gtmworks, Hermes');
 await screen.getByRole('button', { name: 'Save' }).click();
 await screen.getByRole('switch', { name: 'Silence trim' }).click();
 await expect.poll(() => sent.map(item => item.body)).toEqual([{ company, model: 'gpt-4o-transcribe' }, { company, prompt: 'gtmworks, Hermes' }, { company, trimSilence: false }]);
 await expect.element(screen.getByRole('switch', { name: 'Silence trim' })).toHaveAttribute('aria-checked', 'false');
 // Hermes's own note on which providers ignore the vocabulary is the row's help.
 await screen.getByRole('button', { name: 'More about Vocabulary' }).click();
 await expect.element(screen.getByText('Sent with each recording to OpenAI and Groq.')).toBeVisible();
});

test('vocabulary whose save fails stays in its box, with Save beside it', async () => {
 engine(voice({ prompt: 'old words' }));
 const page = await voicePage();
 await page.getByRole('textbox', { name: 'Vocabulary' }).fill('ROAS, landing page, Ramadan');
 const answering = window.fetch; vi.stubGlobal('fetch', (url: string, init?: RequestInit) => init?.method ? Promise.reject(new TypeError('Failed to fetch')) : answering(url, init));
 await page.getByRole('button', { name: 'Save' }).click();
 await expect.element(page.getByRole('alert')).toBeVisible();
 await expect.element(page.getByRole('textbox', { name: 'Vocabulary' })).toHaveValue('ROAS, landing page, Ramadan');
 vi.stubGlobal('fetch', answering);
 await page.getByRole('button', { name: 'Save' }).click();
 await expect.element(page.getByText('Voice settings saved.')).toBeVisible();
 await expect.element(page.getByRole('textbox', { name: 'Vocabulary' })).toHaveValue('ROAS, landing page, Ramadan');
});

test('Transcribe with offers only the providers with a key, and a switch reads the new provider\'s models', async () => {
 const sent = engine(voice());
 const screen = await voicePage();
 await expect.element(screen.getByRole('combobox', { name: 'Transcribe with' })).toHaveValue('openai');
 expect(optionsOf('vc-provider')).toEqual([['openai', 'OpenAI'], ['groq', 'Groq']]);
 await screen.getByRole('combobox', { name: 'Transcribe with' }).selectOptions('groq');
 await expect.poll(() => sent.map(item => [item.url, item.body])).toEqual([['/api/speech-provider', { company, provider: 'groq', intent: 'set' }]]);
 await expect.poll(() => optionsOf('vc-model').map(([value]) => value)).toEqual(['whisper-large-v3-turbo', 'whisper-large-v3']);
});

// Deepgram has no Hermes model and no automatic; Arabic is Egyptian there and its other Arabic variants stay.
test('on Deepgram there is no model row, and Arabic is Egyptian beside the other Arabic variants', async () => {
 engine(voice({ provider: 'deepgram', keys: ['deepgram'], language: 'ar', model: null, models: [], languages: ['ar', 'ar-SA', 'en'] }));
 const screen = await voicePage();
 await expect.element(screen.getByRole('combobox', { name: 'Language' })).toHaveValue('ar');
 expect(optionsOf('vc-language')).toEqual([['ar', 'Arabic (Egypt)'], ['ar-SA', 'Arabic (Saudi Arabia)'], ['en', 'English']]);
 expect(screen.getByRole('combobox', { name: 'Model' }).query()).toBeNull();
});

test('a Manager reads every option with no control, and the line says only the Owner changes them', async () => {
 const sent = engine(voice({ language: '', prompt: 'gtmworks', trimSilence: false }));
 const screen = await voicePage(false);
 await expect.element(screen.getByText('Only an Administrator changes these.')).toBeVisible();
 await expect.element(screen.getByText('Automatic')).toBeVisible();
 await expect.element(screen.getByText('gtmworks')).toBeVisible();
 expect(screen.getByRole('combobox').query()).toBeNull();
 expect(screen.getByRole('switch').query()).toBeNull();
 expect(sent).toEqual([]);
});

test('an Agent a save missed is named, with no success toast', async () => {
 engine(voice(), [{ agent: 'a-2', name: 'Designer' }]);
 const screen = await voicePage();
 await screen.getByRole('combobox', { name: 'Language' }).selectOptions('ar');
 await expect.element(screen.getByText('The change did not reach Designer. Try again.', { exact: false })).toBeVisible();
 expect(screen.getByText('Voice settings saved.').query()).toBeNull();
});

test('with no speech provider holding a key, the page points the Owner to Providers', async () => {
 engine(voice({ provider: null, keys: [], model: null, models: [] }));
 const none = await voicePage();
 await expect.element(none.getByText('No speech-to-text provider has a key yet.')).toBeVisible();
 await expect.element(none.getByRole('link', { name: 'Add a key in Providers' })).toHaveAttribute('href', '/c/pq-learning/settings?section=models');
});

// #1496: the Administrator's GPT-Live switch says it is billed by the minute on the Company's own OpenAI key, is quiet
// until the Company has a speech-to-text provider and an OpenAI key, and a Manager reads it as On or Off.
test('the GPT-Live switch is quiet until the Company has a speech-to-text provider and an OpenAI key', async () => {
 const sent = engine(voice({ provider: 'groq', liveReady: false }));
 const screen = await voicePage();
 const off = screen.getByRole('switch', { name: 'GPT-Live' });
 await expect.element(off).toHaveAttribute('aria-disabled', 'true');
 await expect.element(screen.getByText('Needs a speech-to-text provider and an OpenAI key in Providers.')).toBeVisible();
 // A press does nothing: nothing is sent.
 (document.querySelector('#vc-live') as HTMLButtonElement).click();
 await expect.element(off).toHaveAttribute('aria-checked', 'false');
 expect(sent).toEqual([]);
});

test('the GPT-Live switch says it is billed by the minute on the Company\'s own key, and turns on for every Agent', async () => {
 const sent = engine(voice({ liveReady: true, trimSilence: false }));
 const screen = await voicePage();
 await expect.element(screen.getByRole('switch', { name: 'Silence trim' })).toHaveAttribute('aria-checked', 'false');
 await expect.element(screen.getByText('Talk with Agents out loud. Billed per minute on the Company’s OpenAI key.')).toBeVisible();
 (screen.getByRole('switch', { name: 'GPT-Live' }).element() as HTMLButtonElement).click();
 await expect.poll(() => sent.map(item => [item.url, item.body])).toEqual([['/api/voice-settings', { company, live: true }]]);
 await expect.element(screen.getByRole('switch', { name: 'GPT-Live' })).toHaveAttribute('aria-checked', 'true');
 await expect.element(screen.getByText('Live voice engine')).toBeVisible();
});

test('turning GPT-Live off where an Agent was missed is tried again Off, though the Company already reads Off', async () => {
 const sent = engine(voice({ liveReady: true, live: true }), [{ agent: 'a-2', name: 'Designer' }]);
 const screen = await voicePage();
 await expect.element(screen.getByRole('switch', { name: 'GPT-Live' })).toHaveAttribute('aria-checked', 'true');
 (screen.getByRole('switch', { name: 'GPT-Live' }).element() as HTMLButtonElement).click();
 await expect.element(screen.getByText('The change did not reach Designer. Try again.', { exact: false })).toBeVisible();
 await expect.element(screen.getByRole('switch', { name: 'GPT-Live' })).toHaveAttribute('aria-checked', 'false');
 (screen.getByRole('button', { name: 'Try again' }).element() as HTMLButtonElement).click();
 await expect.poll(() => sent.map(item => item.body.live)).toEqual([false, false]);
});

test('after a reload, an Agent the GPT-Live switch missed is named, and Try again sends the switch again', async () => {
 const sent = engine(voice({ liveReady: true, live: false, liveApart: [{ agent: 'a-2', name: 'Designer' }] }));
 const screen = await voicePage();
 await expect.element(screen.getByText('The change did not reach Designer. Try again.', { exact: false })).toBeVisible();
 (screen.getByRole('button', { name: 'Try again' }).element() as HTMLButtonElement).click();
 await expect.poll(() => sent.map(item => item.body)).toEqual([{ company, live: false }]);
});

test('a Manager reads GPT-Live as On, with no switch', async () => {
 engine(voice({ live: true, liveReady: true, trimSilence: true, prompt: 'manager read' }));
 await voicePage(false);
 await expect.poll(() => document.querySelector('#vc-live-row')?.textContent).toContain('On');
 expect(document.querySelector('#vc-live')).toBeNull();
});

// Nothing reads Voice again by itself, so a read that failed over a good one must not say it is being read again.
test('a Voice read that fails after a good one says it was not read, beside Try again', async () => {
 let reads = 0;
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
  if (init?.method && init.method !== 'GET') return json({ provider: 'groq', keys: ['openai', 'groq'], missed: [], savedAt: Date.now() });
  return ++reads === 1 ? json({ data: voice(), readAt: Date.now() }) : json({}, 500);
 });
 const screen = await voicePage();
 await screen.getByRole('combobox', { name: 'Transcribe with' }).selectOptions('groq');
 await expect.poll(() => [...document.querySelectorAll('p.set-hint[role="status"]')].map(node => node.textContent)).toContain('Couldn’t read the voice settings right now. Try again');
});
