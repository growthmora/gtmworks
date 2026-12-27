import { afterEach, expect, test, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { SavedSignIns } from '@/app/settings-sign-ins';
import { PartsReader } from '@/app/settings-part-read';
import { ToastHost } from '@/app/toast';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #5403: Settings → Saved sign-ins. What each state of the vault says, what a form sends, and what it says when the Engine did
// not do it. The server is the test's: the whole path is tests/settings-sign-ins.spec.ts.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings' }));
afterEach(() => { vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const shop = { id: 'v1', site: 'https://shop.example', name: 'ads@example.com', label: '', savedAt: '2026-12-01T09:30:00.000Z', revision: 2 };
const json = (body: object, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
/** The server: what a read finds now, and what the next write answers. */
function server(data: object) {
 const held = { data, answer: { done: 'added', site: 'https://shop.example' } as object, status: 200, sent: [] as Record<string, unknown>[], reads: 0 };
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
  if (!init?.method || init.method === 'GET') { held.reads++; return json({ data: held.data, readAt: Date.now() }); }
  held.sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
  return json(held.answer, held.status);
 });
 return held;
}
const page = () => render(<><PartsReader person={`p-${Math.random()}`}/><SavedSignIns company={company} asked={Date.now()}/><ToastHost/></>);

test('nothing saved, an Engine that does not answer and a vault that cannot be opened each say what they are, and only the first offers to add', async () => {
 for (const [data, words, adds] of [
  [{ state: 'found', signIns: [] }, 'No sign-in is saved yet.', true],
  [{ state: 'unreachable' }, 'The Engine did not answer', false],
  [{ state: 'unopened' }, 'the Engine cannot open them', false],
 ] as const) {
  server(data); const screen = await page();
  await expect.element(screen.getByText(words, { exact: false })).toBeVisible();
  expect(screen.container.querySelectorAll('form')).toHaveLength(adds ? 1 : 0);
  await screen.unmount();
 }
});

test('the site is shown as it will work before anything is sent, and a form that lacks something says so and sends nothing', async () => {
 const held = server({ state: 'found', signIns: [] }); const screen = await page();
 const site = screen.getByLabelText('Site address'); const add = screen.getByRole('button', { name: 'Add sign-in' });
 await add.click();
 await expect.element(screen.getByRole('alert')).toMatchTextContent(/Enter the address of a website/); await expect.element(site).toHaveFocus();
 await site.fill('https://Shop.Example/login?next=1');
 await expect.element(screen.getByText('Works on shop.example only.')).toBeVisible();
 await add.click();
 await expect.element(screen.getByRole('alert')).toMatchTextContent(/Enter the email or username, and the password\./);
 expect(held.sent).toEqual([]);
 await screen.getByLabelText('Email or username').fill(' ads@example.com '); await screen.getByLabelText('Password').fill(' two spaces ');
 await userEvent.keyboard('{Enter}');
 await expect.poll(() => held.sent).toEqual([{ company, intent: 'add', site: 'https://shop.example', name: 'ads@example.com', password: ' two spaces ', label: '' }]);
 // Saved: every field is empty again, and the first has the focus.
 await expect.element(screen.getByLabelText('Password')).toHaveValue(''); await expect.element(site).toHaveValue(''); await expect.element(site).toHaveFocus();
});

test('a change is sent over the sign-in as it was read; one changed meanwhile keeps what was typed and goes over the new one', async () => {
 const held = server({ state: 'found', signIns: [shop] }); const screen = await page();
 const change = screen.getByRole('button', { name: 'Change the sign-in ads@example.com for shop.example' });
 await change.click(); await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toMatchTextContent(/Fill in what you want to change\./); expect(held.sent).toEqual([]);
 await screen.getByLabelText('New password').fill('fresh');
 Object.assign(held, { answer: { error: 'changedSince' }, status: 409, data: { state: 'found', signIns: [{ ...shop, label: 'Theirs', revision: 3 }] } });
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.element(screen.getByRole('alert')).toMatchTextContent(/Someone changed this sign-in meanwhile\./);
 await expect.element(screen.getByLabelText('New password')).toHaveValue('fresh'); await expect.element(screen.getByText('Theirs')).toBeVisible();
 // Pressed again once the list was read again: it goes over the sign-in as it is now.
 Object.assign(held, { answer: { done: 'changed', site: shop.site }, status: 200 });
 await screen.getByRole('button', { name: 'Save' }).click();
 await expect.poll(() => held.sent.at(-1)).toEqual({ company, intent: 'change', id: 'v1', revision: 3, name: '', password: 'fresh', label: '' });
 await expect.element(change).toHaveFocus(); await expect.element(screen.getByLabelText('New password')).not.toBeInTheDocument();
});

test('an answer that never came is not told as done or as refused, and the list is read again', async () => {
 const held = server({ state: 'found', signIns: [shop] }); const screen = await page();
 await screen.getByRole('button', { name: 'Remove the sign-in ads@example.com for shop.example' }).click();
 const ask = screen.getByRole('group', { name: 'Remove the sign-in ads@example.com for shop.example' });
 await expect.element(ask).toMatchTextContent(/This does not sign the Agents’ browser out of shop\.example/);
 Object.assign(held, { answer: {}, status: 500 }); const reads = held.reads;
 await ask.getByRole('button', { name: 'Remove' }).click();
 await expect.element(screen.getByRole('alert')).toMatchTextContent(/The Engine did not say whether it did this\./);
 await expect.poll(() => held.reads).toBeGreaterThan(reads); await expect.element(ask).toBeVisible();
});
