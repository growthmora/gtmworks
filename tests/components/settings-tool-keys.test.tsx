import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ToolKeys, type ToolKeysData } from '@/app/settings-tool-keys';
import { PartsReader } from '@/app/settings-part-read';
import { LanguageProvider } from '@/lib/i18n-client';
import { ToastHost } from '@/app/toast';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #1132: Settings → Tools' keys. The keys the Engine lists for its tools, in its own words, with whether the Company
// holds each; an Administrator enters, replaces or removes one, and its value is never drawn back.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings' }));
afterEach(() => { vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const fal = { name: 'FAL_KEY', description: 'FAL API key for image and video generation', url: 'https://fal.ai/', tools: ['image_generate', 'video_generate'], set: false, waiting: [], leftover: [] };
const exa = { name: 'EXA_API_KEY', description: 'Exa API key for AI-native web search and contents', url: 'https://exa.ai/', tools: ['web_search', 'web_extract'], set: true,
 waiting: [{ agent: 'a', name: 'Writer' }], leftover: [] };
const json = (body: object, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
function engine(read: ToolKeysData, answer: object = { name: 'FAL_KEY', agents: [{ agent: 'a', name: 'Writer', done: true }] }, status = 200) {
 const sent: Record<string, unknown>[] = [];
 let held = read;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (!init?.method || init.method === 'GET') return json({ data: held, readAt: Date.now() });
  const body = JSON.parse(String(init.body)) as Record<string, unknown>;
  sent.push(body);
  if (status === 200 && body.intent === 'set') held = { ...held, keys: held.keys!.map(key => key.name === body.name ? { ...key, set: true } : key) };
  return json(answer, status);
 });
 return sent;
}
const page = (language: 'en' | 'ar' = 'en') => render(<LanguageProvider language={language}><PartsReader person={`p-${Math.random()}`}/><ToolKeys company={company} asked={Date.now()}/><ToastHost/></LanguageProvider>);

test('each key reads as the Engine lists it, with its tools, where to get it and whether it is set, and a key a change missed names its Agent', async () => {
 engine({ keys: [fal, exa], unknown: [] });
 const screen = await page();
 await expect.element(screen.getByText('FAL_KEY')).toBeVisible();
 await expect.element(screen.getByText('FAL API key for image and video generation')).toBeVisible();
 await expect.element(screen.getByText('image_generate, video_generate')).toBeVisible();
 await expect.element(document.querySelector('#tk-fal-key-get') as HTMLElement).toHaveAttribute('href', 'https://fal.ai/');
 await expect.element(document.querySelector('#tk-fal-key-state') as HTMLElement).toHaveTextContent('No key yet');
 await expect.element(document.querySelector('#tk-exa-api-key-state') as HTMLElement).toHaveTextContent('A key is set');
 await expect.element(document.querySelector('#tk-exa-api-key-waiting') as HTMLElement).toHaveTextContent('Not on Writer yet. Save the key again.');
});

// #2518: the keys are grouped by what the Agents can do, from the tools the Engine says each one is used by.
test('the keys are grouped by what the Agents can do, each group counting its keys set, with the key\'s purpose first and its name under it', async () => {
 const keenable = { name: 'KEENABLE_API_KEY', description: 'Keenable API key for fast independent-index web search and page fetch (optional — keyless free tier works without it)', url: 'https://keenable.ai', tools: ['web_search', 'web_extract'], set: false, waiting: [], leftover: [] };
 const github = { name: 'GITHUB_TOKEN', description: 'GitHub token for Skills Hub (higher API rate limits, skill publish)', url: 'https://github.com/settings/tokens', tools: [], set: false, waiting: [], leftover: [] };
 engine({ keys: [fal, exa, keenable, github], unknown: [] });
 const screen = await page();
 await expect.element(screen.getByRole('heading', { name: 'Web search' })).toBeVisible();
 const headings = [...document.querySelectorAll('#tk-list h4')].map(one => one.textContent);
 expect(headings).toEqual(['Web search', 'Images and video', 'Other']);
 await expect.element(document.querySelector('#tk-group-web-set') as HTMLElement).toHaveTextContent('1 of 2 set');
 await expect.element(document.querySelector('#tk-group-media-set') as HTMLElement).toHaveTextContent('0 of 1 set');
 const inWeb = [...document.querySelectorAll('#tk-group-web li')].map(one => one.id);
 expect(inWeb).toEqual(['tk-exa-api-key', 'tk-keenable-api-key']);
 expect(document.querySelector('#tk-group-other #tk-github-token')).not.toBeNull();
 // A keyless tier is said in the key's own row, in the Engine's words.
 expect(document.querySelector('#tk-keenable-api-key .panel-row__t')?.textContent).toBe(keenable.description);
 await expect.element(document.querySelector('#tk-keenable-api-key code') as HTMLElement).toHaveTextContent('KEENABLE_API_KEY');
});

test('the groups are named in Arabic in Arabic', async () => {
 engine({ keys: [fal, exa], unknown: [] });
 const screen = await page('ar');
 await expect.element(screen.getByRole('heading', { name: 'البحث في النت' })).toBeVisible();
 await expect.element(screen.getByRole('heading', { name: 'الصور والفيديو' })).toBeVisible();
 await expect.element(document.querySelector('#tk-group-web-set') as HTMLElement).toHaveTextContent('1 من 1 متحطوط');
});

test('an Administrator enters a key, the field is emptied as it is sent and never filled again, and the row reads as set', async () => {
 const sent = engine({ keys: [fal], unknown: [] });
 const screen = await page();
 await screen.getByRole('button', { name: 'Give a key' }).click();
 const field = screen.getByLabelText('Paste the key');
 await field.fill('fal-test-key-0123456789');
 await screen.getByRole('button', { name: 'Save key' }).click();
 await expect.poll(() => sent).toEqual([{ company, name: 'FAL_KEY', intent: 'set', value: 'fal-test-key-0123456789' }]);
 await expect.element(screen.getByText('Key saved. It won’t be shown again.')).toBeVisible();
 await expect.element(document.querySelector('#tk-fal-key-state') as HTMLElement).toHaveTextContent('A key is set');
 expect(document.body.innerHTML).not.toContain('fal-test-key-0123456789');
});

test('a removal that missed an Agent names it, and a refusal says why', async () => {
 const sent = engine({ keys: [{ ...fal, set: true }], unknown: [] }, { name: 'FAL_KEY', agents: [{ agent: 'a', name: 'Writer', done: false }] });
 const screen = await page();
 await screen.getByRole('button', { name: 'Remove the FAL_KEY key' }).click();
 await expect.poll(() => sent).toEqual([{ company, name: 'FAL_KEY', intent: 'remove' }]);
 await expect.element(screen.getByText('The change did not reach Writer. Try again.')).toBeVisible();
 engine({ keys: [{ ...fal, set: true }], unknown: [] }, { error: 'toolKeyNotAllowed' }, 403);
 await screen.getByRole('button', { name: 'Replace key' }).click();
 await screen.getByLabelText('Paste the key').fill('fal-test-key-0123456789');
 await screen.getByRole('button', { name: 'Save key' }).click();
 await expect.element(screen.getByText('Only an Administrator changes the tools\' keys.')).toBeVisible();
});

test('a save the Engine did not confirm says so and reads the list again, never that it was refused', async () => {
 let reads = 0;
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
  if (!init?.method || init.method === 'GET') { reads++; return json({ data: { keys: [fal], unknown: [] }, readAt: Date.now() }); }
  return json({ error: 'toolKeyFailed' }, 503);
 });
 const screen = await page();
 await screen.getByRole('button', { name: 'Give a key' }).click();
 await screen.getByLabelText('Paste the key').fill('fal-test-key-0123456789');
 const before = reads;
 await screen.getByRole('button', { name: 'Save key' }).click();
 await expect.element(screen.getByText('The Engine didn\'t confirm the change. The list shows what it holds now; try again if it\'s not what you wanted.')).toBeVisible();
 await expect.poll(() => reads).toBeGreaterThan(before);
});

test('the screen\'s own words are Arabic in Arabic, and the Engine\'s words stay as the Engine writes them', async () => {
 engine({ keys: [fal], unknown: [] });
 const screen = await page('ar');
 await expect.element(screen.getByText('تجيبه منين')).toBeVisible();
 await expect.element(screen.getByText('FAL API key for image and video generation')).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'حط مفتاح' })).toBeVisible();
});

test('an Engine that cannot be read says so', async () => {
 vi.stubGlobal('fetch', () => json({ data: { keys: null, unknown: null }, readAt: Date.now() }));
 const screen = await page();
 await expect.element(screen.getByText('Couldn\'t read the Engine\'s keys. Try again shortly.')).toBeVisible();
});
