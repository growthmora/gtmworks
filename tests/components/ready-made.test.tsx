import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import ReadyMade from '@/app/ready-made';
import { askedRole, readyRoleAsk, readyRoleNames, readyRoles } from '@/lib/ready-roles';
import { roleTemplates, type RoleId } from '@/lib/role-templates.mjs';
import type { RoleMarks } from '@/lib/ready-role-marks';
import type { ProviderLimits } from '@/lib/provider-limit';
import { AppsContext } from '@/app/apps-sheet-open';
import { untilDrawn, fakeClock } from './fake-clock';

const replace = vi.fn<(href: string) => void>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, push, refresh: vi.fn(), prefetch: vi.fn() }) }));
// The composer's settings link is the app's Link, which needs Next's router; a plain link stands in.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const { toast, push } = vi.hoisted(() => ({ toast: vi.fn<(text: string, options?: { icon?: string, action?: { label: string, run: () => void } }) => void>(), push: vi.fn<(href: string) => void>() }));
vi.mock('@/app/toast', () => ({ toast }));

let answer: (response: Response) => void = () => {};
let lose: () => void = () => {};
const sent = vi.fn<(body: { conversation: string, role?: string, message?: string, sendKey?: string }) => void>();
afterEach(() => { vi.useRealTimers(); replace.mockReset(); push.mockReset(); toast.mockReset(); sent.mockReset(); vi.unstubAllGlobals(); localStorage.clear(); });
// The Company's apps as Connect apps reads them (GET /api/company-apps, app/company-apps-read.ts): none can be read unless
// a test gives them. The read is kept per Company, so a test that gives apps names a Company of its own.
const gallery = async ({ person = 'p-1', company = 'c-1', apps, marks, back = false, providerLimit = null }: { person?: string, company?: string, apps?: { key: string, state: string }[], marks?: RoleMarks | Promise<RoleMarks>, back?: boolean, providerLimit?: ProviderLimits|null } = {}) => {
 vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
  if (String(url).startsWith('/api/company-apps')) return Promise.resolve(apps && !String(url).includes('kept=1') ? Response.json({ apps: apps.map(app => ({ ...app, name: app.key, agents: [] })) }) : new Response('', { status: 404 }));
  sent(JSON.parse(String(init.body))); return new Promise<Response>((resolve, reject) => { answer = resolve; lose = () => reject(new TypeError('Failed to fetch')); });
 });
 const lead = 'Lead';
 return render(<><ReadyMade slug="rs-learning" company={company} person={person} agent="lead-1" companyName="RS Learning" lead={lead} roles={readyRoles(false)} marks={marks} back={back} providerLimit={providerLimit}/></>);
};

test('Add it asks Lead for the role and opens the Conversation once the message is sent', async () => {
 const screen = await gallery();
 await expect.element(screen.getByRole('button', { name: 'Add SEO content writer' })).toHaveTextContent('Add it');
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 expect(sent.mock.calls[0][0]).toMatchObject({ role: 'writer' });
 expect(sent.mock.calls[0][0]).not.toHaveProperty('message');
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 expect(replace.mock.calls[0][0]).toBe(`/c/rs-learning/conversations/${sent.mock.calls[0][0].conversation}`);
});

// #993: a pick sends the role's id, and the server sends Lead the role's words with its proven instructions, the
// Company's name filled in, to be the new Agent's first instructions. The cards hold no instructions: they reach the
// browser, and the instructions never do.
const ids = Object.keys(roleTemplates) as RoleId[];
const filled = (id: RoleId) => roleTemplates[id].instructions.replaceAll('{company}', 'RS Learning');

test('the message a pick sends Lead carries the role\'s words and its instructions, with the Company\'s name filled in', () => {
 for (const id of ids) {
  const asked = readyRoleAsk(id, 'RS Learning');
  const role = readyRoles(false).find(card => card.id === id)!.role;
  expect(asked.startsWith(`Make me a “${role}” agent like the ready-made one\n\n`)).toBe(true);
  expect(asked).toContain(filled(id));
  expect(asked).not.toContain('{company}');
 }
 expect(readyRoleAsk('writer', 'RS Learning')).toBe(`Make me a “SEO content writer” agent like the ready-made one\n\nMake it with these first instructions, as they are:\n\n${filled('writer')}`);
});

test('every role\'s instructions fit the make tool\'s instructions limit, and hold no limit of their own', () => {
 // INSTRUCTIONS_LIMIT in lib/engine/gtmworks-plugin/__init__.py.
 for (const id of ids) {
  expect(readyRoleAsk(id, 'x'.repeat(200)).length).toBeLessThan(20000);
  expect(roleTemplates[id]).not.toHaveProperty('limits');
  expect(roleTemplates[id].instructions).not.toMatch(/never (publish|spend|launch|merge|approve)/i);
 }
});

// ADR 0070 keeps what people write searchable: each ready-made role is found by the name a person may type in Arabic,
// in the gallery and in the one search box (#3075), though the interface is English.
test('a ready-made role is found by its Arabic name in the gallery and the one search box', () => {
 expect(readyRoles(false).filter(role => role.search.includes('محلل')).map(role => role.id)).toEqual(['numbers']);
 expect(readyRoleNames().filter(role => role.words.includes('كاتب')).map(role => role.id)).toEqual(['writer']);
});

test('the cards the browser gets hold no role\'s instructions', () => {
 for (const alone of [false, true]) {
  const cards = JSON.stringify(readyRoles(alone));
  for (const id of ids) for (const paragraph of roleTemplates[id].instructions.split('\n\n')) expect(cards).not.toContain(paragraph.slice(0, 60));
 }
});

test('the Owner\'s foot keeps "Start from scratch", which returns to Lead\'s chat', async () => {
 const screen = await gallery();
 await expect.element(screen.getByRole('button', { name: 'Start from scratch' })).toBeVisible();
 await screen.getByRole('button', { name: 'Start from scratch' }).click();
 await expect.poll(() => replace.mock.calls).toEqual([['/c/rs-learning/chat?new=agent']]);
 expect(sent).not.toHaveBeenCalled();
});

test('the Owner\'s empty search keeps "Start from scratch" too', async () => {
 const screen = await gallery();
 await screen.getByRole('searchbox', { name: 'Search ready-made agents' }).fill('zzz');
 await expect.element(screen.getByText('No ready-made agent matches “zzz”', { exact: true })).toBeVisible();
 await screen.getByRole('button', { name: 'Start from scratch' }).first().click();
 await expect.poll(() => replace.mock.calls).toEqual([['/c/rs-learning/chat?new=agent']]);
});

test('a second press or a retry asks once: the same Conversation and the same message', async () => {
 const screen = await gallery();
 const button = screen.getByRole('button', { name: 'Add SEO content writer' });
 const field = button.element() as HTMLButtonElement;
 // Two presses before the first can answer; a press while it is on its way is blocked, and a retry keeps the same ask.
 field.click(); field.click();
 await expect.poll(() => sent.mock.calls.length).toBeGreaterThan(0);
 const [first] = sent.mock.calls.map(([body]) => body);
 await expect.element(button).toBeDisabled();
 answer(new Response(JSON.stringify({ error: 'conversationFailed' }), { status: 500 }));
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Could not send the message. Try again.');
 await expect.element(button).not.toBeDisabled();
 const before = sent.mock.calls.length;
 await button.click();
 await expect.poll(() => sent.mock.calls.length).toBeGreaterThan(before);
 for (const [body] of sent.mock.calls) expect(body).toEqual(first);
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 expect(replace.mock.calls[0][0]).toBe(`/c/rs-learning/conversations/${first.conversation}`);
});

// #1012: the gallery is the Owner's alone, so nothing in it asks for a role or says a proposal waits for approval.
test('nothing in the gallery asks for a role', async () => {
 {
  const screen = await gallery();
  const words = document.querySelector('[role="dialog"]')!.textContent!;
  for (const ask of ['Ask for it', 'prepares a proposal', 'Ask Lead']) expect(words).not.toContain(ask);
  await expect.element(screen.getByRole('button', { name: 'Add SEO content writer' })).toBeVisible();
  await screen.unmount();
 }
});

test('a send still on its way when the gallery closes does not move the page that took its place', async () => {
 const screen = await gallery();
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 answer(new Response('{}', { status: 200 }));
 await new Promise(resolve => setTimeout(resolve, 100));
 expect(replace.mock.calls.map(([href]) => href)).toEqual(['/c/rs-learning/chat?new=agent']);
});

// #130: the gallery leaves with the dialog's exit (design-reference: closeModal) and the page moves only once it has run.
// The leave is timed on a fake clock (#501).

test('closing keeps the gallery and its scrim in the page while its leave runs, then the gallery is gone and the address moves once', async () => {
 const screen = await gallery();
 const dialog = screen.getByRole('dialog');
 await expect.element(dialog).toBeVisible();
 // Pressed and keyed in the page itself, so no driver round trip runs inside the leave.
 fakeClock();
 (screen.getByRole('button', { name: 'Close' }).element() as HTMLButtonElement).click();
 await vi.advanceTimersByTimeAsync(0);
 expect(dialog.element()).toHaveClass('is-closing');
 // Nothing in it can be pressed while it leaves: an Add then would ask for a role nobody sees opened.
 expect((dialog.element() as HTMLElement).inert).toBe(true);
 expect(document.querySelector('[data-slot="dialog-overlay"]')).not.toBeNull();
 // A second way out during the leave adds nothing.
 document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
 await vi.advanceTimersByTimeAsync(189);
 expect(dialog.element()).toHaveClass('is-closing');
 expect(document.querySelector('[data-slot="dialog-overlay"]')).not.toBeNull();
 expect(replace).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);
 expect(replace.mock.calls).toEqual([['/c/rs-learning/chat?new=agent']]);
 // useLeave marks the gallery gone and navigates in one callback; React draws it gone on its next render.
 await untilDrawn(() => !document.querySelector('[role="dialog"]'), 'the gallery gone');
 expect(document.querySelector('[data-slot="dialog-overlay"]')).toBeNull();
 await vi.advanceTimersByTimeAsync(1000);
 expect(replace).toHaveBeenCalledOnce();
});

// #3238: a card a new chat's "@" opened (back=chat) closes back to that chat, whose box still holds its words; every
// other opening keeps the new-agent address.
test('a gallery a new chat opened on a role closes back to that chat', async () => {
 const screen = await gallery({ back: true });
 fakeClock();
 (screen.getByRole('button', { name: 'Close' }).element() as HTMLButtonElement).click();
 await vi.advanceTimersByTimeAsync(190);
 expect(replace.mock.calls).toEqual([['/c/rs-learning/chat']]);
});

test('after Add the gallery leaves first and the new Conversation opens after it', async () => {
 const screen = await gallery();
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 fakeClock();
 answer(new Response('{}', { status: 200 }));
 await untilDrawn(() => !!document.querySelector('[role="dialog"]')?.classList.contains('is-closing'), 'the leave');
 await vi.advanceTimersByTimeAsync(189);
 expect(replace).not.toHaveBeenCalled();
 await vi.advanceTimersByTimeAsync(1);
 expect(replace.mock.calls.length).toBe(1);
 expect(replace.mock.calls[0][0]).toBe(`/c/rs-learning/conversations/${sent.mock.calls[0][0].conversation}`);
});

// #2878: the ask outlives the gallery. A send the person left is told where they land, and a role asked for opens its
// chat when the gallery is opened again instead of asking Lead a second time.
test('a send that lands after the gallery was left says Lead was asked, with the way to the chat', async () => {
 const screen = await gallery();
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 await expect.element(screen.getByRole('button', { name: 'Add SEO content writer' })).toHaveTextContent('Asking…');
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => toast.mock.calls.length).toBe(1);
 const [text, options] = toast.mock.calls[0];
 expect(text).toBe('Lead was asked to make “SEO content writer”.');
 expect(options?.action?.label).toBe('Open the chat');
 options!.action!.run();
 expect(push.mock.calls).toEqual([[`/c/rs-learning/conversations/${sent.mock.calls[0][0].conversation}`]]);
 expect(replace.mock.calls.map(([href]) => href)).toEqual(['/c/rs-learning/chat?new=agent']);
});

test('the gallery opened again after an ask opens its chat instead of asking again', async () => {
 const first = await gallery();
 await first.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 await first.unmount();
 replace.mockReset();
 const again = await gallery();
 await expect.element(again.getByRole('button', { name: 'Open the chat that asked for SEO content writer' })).toHaveTextContent('Open the chat');
 expect(again.getByRole('button', { name: 'Add SEO content writer' }).query()).toBeNull();
 await again.getByRole('button', { name: 'Open the chat that asked for SEO content writer' }).click();
 await expect.poll(() => replace.mock.calls).toEqual([[`/c/rs-learning/conversations/${sent.mock.calls[0][0].conversation}`]]);
 expect(sent).toHaveBeenCalledTimes(1);
});

test('a gallery opened again while its ask is on its way waits for it and asks nothing', async () => {
 const first = await gallery();
 await first.getByRole('button', { name: 'Add Ad critic' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 const pending = answer;
 await userEvent.keyboard('{Escape}');
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 await first.unmount();
 const again = await gallery();
 await expect.element(again.getByRole('button', { name: 'Add Ad critic' })).toBeDisabled();
 await expect.element(again.getByRole('button', { name: 'Add SEO content writer' })).toBeDisabled();
 pending(new Response('{}', { status: 200 }));
 await expect.element(again.getByRole('button', { name: 'Open the chat that asked for Ad critic' })).toBeVisible();
 await expect.element(again.getByRole('button', { name: 'Add SEO content writer' })).not.toBeDisabled();
 expect(sent).toHaveBeenCalledTimes(1);
});

test('a lost answer says Lead may have been asked, and Add it again, here or after a reload, asks with the same key', async () => {
 const first = await gallery();
 await first.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 lose();
 await expect.element(first.getByRole('alert')).toHaveTextContent('No answer came back, so Lead may have been asked to make “SEO content writer”. Open the chat to see before you add it again.');
 await expect.element(first.getByRole('button', { name: 'Open the chat that asked for SEO content writer' })).toBeVisible();
 await first.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(2);
 expect(sent.mock.calls[1][0]).toEqual(sent.mock.calls[0][0]);
 lose();
 await expect.element(first.getByRole('button', { name: 'Add SEO content writer' })).not.toBeDisabled();
 await first.unmount();
 const again = await gallery();
 await again.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(3);
 expect(sent.mock.calls[2][0]).toEqual(sent.mock.calls[0][0]);
 // Settled, so no send stays on its way into the next test.
 lose();
 await expect.element(again.getByRole('button', { name: 'Add SEO content writer' })).not.toBeDisabled();
});

test('an ask the page was reloaded during reads as maybe asked, with its chat and its key', async () => {
 localStorage.setItem('gw-ready-asks:c-1:p-1', JSON.stringify({ hook: { conversation: '11111111-1111-4111-8111-111111111111', sendKey: '22222222-2222-4222-8222-222222222222', state: 'sending', at: Date.now() } }));
 const screen = await gallery();
 await expect.element(screen.getByRole('button', { name: 'Open the chat that asked for Ad critic' })).toBeVisible();
 await expect.element(screen.getByRole('button', { name: 'Add Ad critic' })).toHaveTextContent('Add it');
 await screen.getByRole('button', { name: 'Add Ad critic' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 expect(sent.mock.calls[0][0]).toMatchObject({ conversation: '11111111-1111-4111-8111-111111111111', sendKey: '22222222-2222-4222-8222-222222222222', role: 'hook' });
 lose();
 await expect.element(screen.getByRole('button', { name: 'Add Ad critic' })).not.toBeDisabled();
});

test('a send that fails after the gallery was left says so where the person is', async () => {
 const screen = await gallery();
 await screen.getByRole('button', { name: 'Add Numbers analyst' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 await screen.getByRole('button', { name: 'Close' }).click();
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 answer(new Response(JSON.stringify({ error: 'conversationHermesFailed' }), { status: 502 }));
 await expect.poll(() => toast.mock.calls.length).toBe(1);
 expect(toast.mock.calls[0]).toEqual(['The agent engine could not be reached, so Lead was not asked to make “Numbers analyst”. Press Add it again once it is back.', { icon: 'alert' }]);
});

// #2879: the gallery has no box and the person typed nothing, so its failures never point at one.
test('a send the Engine could not take says Lead was not asked, never that a message is in a box', async () => {
 for (const [role, words] of [
  ['Add Numbers analyst', 'The agent engine could not be reached, so Lead was not asked to make “Numbers analyst”. Press Add it again once it is back.'],
 ] as const) {
  const screen = await gallery();
  await screen.getByRole('button', { name: role }).click();
  await expect.poll(() => sent.mock.calls.length).toBe(1);
  sent.mockReset();
  answer(new Response(JSON.stringify({ error: 'conversationHermesFailed' }), { status: 502 }));
  await expect.element(screen.getByRole('alert')).toHaveTextContent(words);
  await screen.unmount();
  localStorage.clear();
 }
 for (const error of ['conversationModelGone', 'conversationEngineBusy', 'conversationImageStray']) {
  const screen = await gallery();
  await screen.getByRole('button', { name: 'Add Ad critic' }).click();
  await expect.poll(() => sent.mock.calls.length).toBe(1);
  sent.mockReset();
  answer(new Response(JSON.stringify({ error }), { status: 503 }));
  await expect.poll(() => document.querySelector('[role="alert"]')?.textContent).toContain('so Lead was not asked to make “Ad critic”');
  expect(screen.getByRole('alert').element().textContent).not.toMatch(/box/i);
  await screen.unmount();
 }
});

test('an ask on its way from another tab stays on its way when this tab asks for another role', async () => {
 const other = { conversation: '11111111-1111-4111-8111-111111111111', sendKey: '22222222-2222-4222-8222-222222222222', state: 'sending', at: Date.now() };
 localStorage.setItem('gw-ready-asks:c-1:p-1', JSON.stringify({ hook: other }));
 const screen = await gallery();
 await screen.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 answer(new Response(JSON.stringify({ error: 'conversationEngineBusy' }), { status: 503 }));
 await expect.element(screen.getByRole('alert')).toBeVisible();
 expect(JSON.parse(localStorage.getItem('gw-ready-asks:c-1:p-1')!).hook).toEqual(other);
});

// #2946: the review of #2928, each finding proved here.
test('another Owner in the same browser has none of the first one\'s asks', async () => {
 const first = await gallery();
 await first.getByRole('button', { name: 'Add SEO content writer' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 answer(new Response('{}', { status: 200 }));
 await expect.poll(() => replace.mock.calls.length).toBe(1);
 await first.unmount();
 const other = await gallery({ person: 'p-2' });
 await expect.element(other.getByRole('button', { name: 'Add SEO content writer' })).toHaveTextContent('Add it');
 expect(other.getByRole('button', { name: 'Open the chat that asked for SEO content writer' }).query()).toBeNull();
});

test('a browser that will not take the write still asks once with the same key', async () => {
 const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
 try {
  const screen = await gallery({ person: 'p-full' });
  await screen.getByRole('button', { name: 'Add Ad critic' }).click();
  await expect.poll(() => sent.mock.calls.length).toBe(1);
  lose();
  await expect.element(screen.getByRole('button', { name: 'Open the chat that asked for Ad critic' })).toBeVisible();
  await screen.getByRole('button', { name: 'Add Ad critic' }).click();
  await expect.poll(() => sent.mock.calls.length).toBe(2);
  expect(sent.mock.calls[1][0]).toEqual(sent.mock.calls[0][0]);
  lose();
  await expect.element(screen.getByRole('button', { name: 'Add Ad critic' })).not.toBeDisabled();
 } finally { write.mockRestore(); }
});

test('a mark that ends while the page is open gives the role its Add it back', async () => {
 // Timed on a fake clock (#2976): a wall-clock wait in the busy suite could miss the mark before it ends.
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
 const day = 24 * 60 * 60 * 1000;
 localStorage.setItem('gw-ready-asks:c-1:p-1', JSON.stringify({ writer: { conversation: '11111111-1111-4111-8111-111111111111', sendKey: '22222222-2222-4222-8222-222222222222', state: 'asked', at: Date.now() - day + 60_000 } }));
 const screen = await gallery();
 const open = () => document.querySelector('[aria-label="Open the chat that asked for SEO content writer"]');
 await untilDrawn(() => !!open(), 'the mark');
 expect(document.querySelector('[aria-label="Add SEO content writer"]')).toBeNull();
 await vi.advanceTimersByTimeAsync(61_000);
 await untilDrawn(() => !open(), 'the mark ending');
 expect(screen.getByRole('button', { name: 'Add SEO content writer' }).element()).toHaveTextContent('Add it');
});

test('a lost answer never makes uncertain an ask another tab had taken with the same key', async () => {
 const ask = { conversation: '11111111-1111-4111-8111-111111111111', sendKey: '22222222-2222-4222-8222-222222222222' };
 localStorage.setItem('gw-ready-asks:c-1:p-1', JSON.stringify({ hook: { ...ask, state: 'sending', at: Date.now() } }));
 const screen = await gallery();
 await screen.getByRole('button', { name: 'Add Ad critic' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 // The other tab's send is answered first, and its mark written.
 localStorage.setItem('gw-ready-asks:c-1:p-1', JSON.stringify({ hook: { ...ask, state: 'asked', at: Date.now() } }));
 lose();
 await expect.poll(() => replace.mock.calls).toEqual([[`/c/rs-learning/conversations/${ask.conversation}`]]);
 expect(JSON.parse(localStorage.getItem('gw-ready-asks:c-1:p-1')!).hook.state).toBe('asked');
});

test('an answer that cannot be read says Lead may have been asked, whatever its status', async () => {
 for (const response of [new Response('<html>ok</html>', { status: 200 }), new Response('<html>Bad gateway</html>', { status: 502 })]) {
  const screen = await gallery();
  await screen.getByRole('button', { name: 'Add Numbers analyst' }).click();
  await expect.poll(() => sent.mock.calls.length).toBe(1);
  answer(response);
  await expect.poll(() => document.querySelector('[role="alert"]')?.textContent).toContain('No answer came back, so Lead may have been asked to make “Numbers analyst”.');
  await expect.element(screen.getByRole('button', { name: 'Open the chat that asked for Numbers analyst' })).toBeVisible();
  expect(replace).not.toHaveBeenCalled();
  await screen.unmount();
  localStorage.clear(); sent.mockReset();
 }
});

test('a write taken after a refused one keeps what another tab wrote meanwhile', async () => {
 const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new DOMException('full', 'QuotaExceededError'); }).mockImplementationOnce(() => { throw new DOMException('full', 'QuotaExceededError'); });
 try {
  const screen = await gallery({ person: 'p-recover' });
  await screen.getByRole('button', { name: 'Add Ad critic' }).click();
  await expect.poll(() => sent.mock.calls.length).toBe(1);
  lose();
  await expect.element(screen.getByRole('button', { name: 'Open the chat that asked for Ad critic' })).toBeVisible();
  // The browser has room again, and another tab's ask of another role is taken and written.
  const writer = { conversation: '33333333-3333-4333-8333-333333333333', sendKey: '44444444-4444-4444-8444-444444444444', state: 'asked', at: Date.now() };
  localStorage.setItem('gw-ready-asks:c-1:p-recover', JSON.stringify({ writer }));
  window.dispatchEvent(new StorageEvent('storage'));
  await expect.element(screen.getByRole('button', { name: 'Open the chat that asked for SEO content writer' })).toBeVisible();
  await screen.getByRole('button', { name: 'Add Ad critic' }).click();
  await expect.poll(() => sent.mock.calls.length).toBe(2);
  expect(sent.mock.calls[1][0]).toEqual(sent.mock.calls[0][0]);
  const kept = JSON.parse(localStorage.getItem('gw-ready-asks:c-1:p-recover')!);
  expect(kept.writer).toEqual(writer);
  expect(kept.hook).toMatchObject({ conversation: sent.mock.calls[0][0].conversation, state: 'sending' });
  lose();
  await expect.element(screen.getByRole('button', { name: 'Add Ad critic' })).not.toBeDisabled();
 } finally { write.mockRestore(); }
});

// #3075: the search box opens the gallery on one role; its name is in the search, so its card is the one shown.
test('the gallery opened on a role from the search box shows that role\'s card alone, its name in the search', async () => {
 const screen = await render(<><ReadyMade slug="rs-learning" company="c-1" person="p-1" agent="lead-1" companyName="RS Learning" lead="Lead" roles={readyRoles(false)} picked="meta"/></>);
 await expect.element(screen.getByRole('searchbox', { name: 'Search ready-made agents' })).toHaveValue('Meta ads manager');
 await expect.element(screen.getByRole('heading', { name: 'Meta ads manager' })).toBeVisible();
 await expect.element(screen.getByRole('heading', { name: 'Ad critic' })).not.toBeInTheDocument();
});

// #2983 (vault decision 0192): each category chip counts the roles the search finds, so a search that finds nothing reads 0 on
// every chip instead of the whole gallery's counts.
test('the category counts follow the search', async () => {
 const screen = await gallery();
 const chips = screen.getByRole('group', { name: 'Categories' });
 const counts = async () => (await Promise.all(['All', 'Ads', 'Content', 'Numbers', 'Code'].map(name => chips.getByRole('button', { name: new RegExp(`^${name}`) }).element().textContent)));
 await expect.poll(counts).toEqual(['All5', 'Ads2', 'Content1', 'Numbers1', 'Code1']);
 await userEvent.fill(screen.getByRole('searchbox', { name: 'Search ready-made agents' }), 'Buffer');
 await expect.poll(counts).toEqual(['All0', 'Ads0', 'Content0', 'Numbers0', 'Code0']);
 await userEvent.fill(screen.getByRole('searchbox', { name: 'Search ready-made agents' }), 'meta ads');
 await expect.poll(counts).toEqual(['All2', 'Ads1', 'Content0', 'Numbers1', 'Code0']);
});

// #2983: what the Engine holds marks a role in any browser: one asked for in a Conversation with Lead opens it and is not
// offered again, and one Lead made an Agent from opens that Agent.
test('a role the Engine holds asked for, or made, is marked and opens its chat or its Agent, with no Add it', async () => {
 const screen = await gallery({ marks: { writer: { state: 'asked', conversation: 'conv-w' }, meta: { state: 'made', conversation: 'conv-m', agent: 'agent-m', name: 'Maya' } } });
 const card = (role: string) => screen.getByRole('article', { name: role });
 await expect.element(card('SEO content writer').getByText('Asked')).toBeVisible();
 await expect.element(card('SEO content writer').getByRole('button', { name: 'Add SEO content writer' })).not.toBeInTheDocument();
 await expect.element(card('Meta ads manager').getByText('Added')).toBeVisible();
 await expect.element(card('Meta ads manager').getByRole('button', { name: 'Add Meta ads manager' })).not.toBeInTheDocument();
 await expect.element(card('Ad critic').getByRole('button', { name: 'Add Ad critic' })).toBeVisible();
 await card('Meta ads manager').getByRole('button', { name: 'Open Maya' }).click();
 await expect.poll(() => replace.mock.calls.at(-1)?.[0]).toBe('/c/rs-learning/chat/agent-m');
});

test('an ask the Engine holds opens its Conversation', async () => {
 const screen = await gallery({ marks: { writer: { state: 'asked', conversation: 'conv-w' } } });
 await screen.getByRole('button', { name: 'Open the chat that asked for SEO content writer' }).click();
 await expect.poll(() => replace.mock.calls.at(-1)?.[0]).toBe('/c/rs-learning/conversations/conv-w');
 expect(sent).not.toHaveBeenCalled();
});

// #2983 review: an App installed whose connection was not tested yet (read unchecked, then checking while Connect apps
// tests it) is not called unconnected.
test('an App tile names an App not tested yet without calling it unconnected', async () => {
 const screen = await gallery({ company: 'c-untested', apps: [{ key: 'google-analytics', state: 'unchecked' }] });
 const meta = screen.getByRole('article', { name: 'Meta ads manager' });
 await expect.element(meta.getByRole('button', { name: 'Google Analytics: open it in Connect apps' })).toBeVisible();
});

// #2983 review: a role whose every ask made an Agent since removed can be added again, the browser's memory of that ask no
// longer counting; an ask this browser made in another Conversation (after the marks were read) still does.
test('a role whose Agent was removed offers Add it again, unless this browser asked again since', async () => {
 const ask = { sendKey: '22222222-2222-4222-8222-222222222222', state: 'asked', at: Date.now() };
 localStorage.setItem('gw-ready-asks:c-1:p-1', JSON.stringify({ writer: { ...ask, conversation: 'conv-old' }, hook: { ...ask, conversation: 'conv-new' } }));
 const screen = await gallery({ marks: { writer: { state: 'removed', conversations: ['conv-old'] }, hook: { state: 'removed', conversations: ['conv-gone'] } } });
 const card = (name: string) => screen.getByRole('article', { name });
 await expect.element(card('SEO content writer').getByRole('button', { name: 'Add SEO content writer' })).toBeVisible();
 await expect.element(card('Ad critic').getByRole('button', { name: 'Open the chat that asked for Ad critic' })).toBeVisible();
});

// #3193: an ask the Engine ended without finishing (a provider's limit, its restart) made no Agent and never will. Its card
// says so, with the limit's reset when the Engine named it, over this browser's own memory of the press that asked, and
// offers Ask again, which runs that ask's row again in the same Conversation (Regenerate), once, never a new Conversation.
test('an ask the Engine ended without finishing says so and asks again once, in the same Conversation', async () => {
 const conversation = '33333333-3333-4333-8333-333333333333';
 const failedAt = Date.now() - 60_000;
 // This browser asked before the ask failed: the Engine's end says more.
 localStorage.setItem('gw-ready-asks:c-1:p-1', JSON.stringify({ meta: { conversation, sendKey: '22222222-2222-4222-8222-222222222222', state: 'asked', at: failedAt - 5_000 } }));
 const resetsAt = Date.now() + 3 * 60 * 60 * 1000;
 const screen = await gallery({ marks: { meta: { state: 'failed', conversation, row: 7, at: failedAt, cause: 'rateLimit', resetsAt }, hook: { state: 'failed', conversation: 'conv-h', row: 3, at: failedAt } } });
 const card = (name: string) => screen.getByRole('article', { name });
 const meta = card('Meta ads manager');
 // Within a day the reset is the time alone, in the reader's clock.
 await expect.poll(() => meta.getByRole('status').element().textContent).toMatch(/^Lead didn’t finish making it: its model’s provider hit its usage limit\. The limit resets at \d{1,2}:\d{2}\W+[AP]M\.$/);
 await expect.element(meta.getByText('Asked')).not.toBeInTheDocument();
 await expect.element(meta.getByRole('button', { name: 'Add Meta ads manager' })).not.toBeInTheDocument();
 await expect.poll(() => card('Ad critic').getByRole('status').element().textContent).toBe('Lead didn’t finish making it, so no agent was added.');
 await meta.getByRole('button', { name: 'Ask Lead again to make “Meta ads manager”' }).click();
 // On its way, the card says so and takes no second press.
 await expect.element(meta.getByRole('button', { name: 'Ask Lead again to make “Meta ads manager”' })).toHaveTextContent('Asking…');
 await expect.element(meta.getByRole('button', { name: 'Ask Lead again to make “Meta ads manager”' })).toBeDisabled();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 expect(sent.mock.calls[0][0]).toMatchObject({ company: 'c-1', conversation, intent: 'regenerate', row: 7 });
 expect(sent.mock.calls[0][0]).not.toHaveProperty('role');
 answer(Response.json({ conversation, run: 'turn-1', engine: true }));
 await expect.poll(() => replace.mock.calls.at(-1)?.[0]).toBe(`/c/rs-learning/conversations/${conversation}`);
 expect(sent.mock.calls.length).toBe(1);
});

// #3193 review: a refused Ask again sent nothing, so the failure still stands and Ask again is offered again; a lost one
// may have run, so the card opens the chat and its press runs the same row with the same key; an answer that the session
// no longer ends on that row lets the press go and opens the chat.
test('Ask again refused keeps the failure, lost asks again with the same key, and a moved session opens the chat', async () => {
 const conversation = '44444444-4444-4444-8444-444444444444';
 const marks: RoleMarks = { meta: { state: 'failed', conversation, row: 7, at: Date.now() - 60_000 } };
 const screen = await gallery({ marks });
 const meta = screen.getByRole('article', { name: 'Meta ads manager' });
 const again = meta.getByRole('button', { name: 'Ask Lead again to make “Meta ads manager”' });
 await again.click();
 await expect.poll(() => sent.mock.calls.length).toBe(1);
 answer(Response.json({ error: 'conversationRerunBusy' }, { status: 503 }));
 await expect.element(screen.getByRole('alert')).toHaveTextContent('The agent engine is already working on as many replies as it takes, so Lead was not asked again to make “Meta ads manager”. Press Ask again in a moment.');
 await expect.poll(() => meta.getByRole('status').element().textContent).toBe('Lead didn’t finish making it, so no agent was added.');
 await again.click();
 await expect.poll(() => sent.mock.calls.length).toBe(2);
 lose();
 await expect.element(meta.getByRole('button', { name: 'Open the chat that asked for Meta ads manager' })).toBeVisible();
 await expect.element(meta.getByRole('status')).not.toBeInTheDocument();
 await meta.getByRole('button', { name: 'Ask Lead again to make “Meta ads manager”' }).click();
 await expect.poll(() => sent.mock.calls.length).toBe(3);
 expect(sent.mock.calls[2][0]).toMatchObject({ conversation, intent: 'regenerate', row: 7, sendKey: sent.mock.calls[1][0].sendKey });
 answer(Response.json({ state: 'nothing' }));
 await expect.poll(() => replace.mock.calls.at(-1)?.[0]).toBe(`/c/rs-learning/conversations/${conversation}`);
 expect(JSON.parse(localStorage.getItem('gw-ready-asks:c-1:p-1') ?? '{}')).not.toHaveProperty('meta');
});

// #3203: a first Add it answered after the Engine already ended its Turn (a rate limit at once) is stored with the time the
// answer reached this browser, after the failure's: the failure still stands in that Conversation, since only an Ask again
// pressed on it (`failedAt`, Engine time) counts over it. A press in another Conversation newer than the mark still counts.
test('a first press answered after its Turn failed still shows the failure; one in another Conversation still opens it', async () => {
 const conversation = '55555555-5555-4555-8555-555555555555';
 const failedAt = Date.now() - 60_000;
 const press = { sendKey: '22222222-2222-4222-8222-222222222222', state: 'asked', at: failedAt + 5_000 };
 localStorage.setItem('gw-ready-asks:c-1:p-1', JSON.stringify({ meta: { ...press, conversation }, hook: { ...press, conversation: 'conv-later' } }));
 const screen = await gallery({ marks: { meta: { state: 'failed', conversation, row: 7, at: failedAt }, hook: { state: 'failed', conversation: 'conv-h', row: 3, at: failedAt } } });
 const card = (name: string) => screen.getByRole('article', { name });
 const meta = card('Meta ads manager');
 await expect.poll(() => meta.getByRole('status').element().textContent).toBe('Lead didn’t finish making it, so no agent was added.');
 await expect.element(meta.getByText('Asked')).not.toBeInTheDocument();
 await expect.element(meta.getByRole('button', { name: 'Ask Lead again to make “Meta ads manager”' })).toBeVisible();
 const hook = card('Ad critic');
 await expect.element(hook.getByRole('status')).not.toBeInTheDocument();
 await hook.getByRole('button', { name: 'Open the chat that asked for Ad critic' }).click();
 await expect.poll(() => replace.mock.calls.at(-1)?.[0]).toBe('/c/rs-learning/conversations/conv-later');
});

// #3997: the gallery says the provider's limit before a press, with its reset only when the Engine gave one.
test('the gallery says the provider limit before a press, and only the reset the Engine gave', async () => {
 const future = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
 const screen = await gallery({ providerLimit: { 'openai-codex': future } });
 await expect.element(screen.getByText(/^The Agents are at the provider’s limit until /)).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'Open Providers' })).toBeVisible();
 await screen.unmount();
 const unknown = await gallery({ company: 'c-unknown-limit', providerLimit: { 'openai-codex': null } });
 await expect.element(unknown.getByText('The Agents are at the provider’s limit.')).toBeVisible();
 expect(document.querySelector('[data-provider-limit]')?.textContent ?? '').not.toContain('until');
 await unknown.unmount();
 const past = await gallery({ company: 'c-past-limit', providerLimit: { 'openai-codex': new Date(Date.now() - 60_000).toISOString() } });
 await expect.poll(() => document.querySelector('[data-provider-limit]')).toBeNull();
 await past.unmount();
});

// #4909: the gallery opens before the Engine says which roles were asked for; it adds none until then, so a role already
// asked for is never asked twice, and marks that could not be read hold nothing back.
test('the gallery opens while its marks are on their way, and adds a role only once they are read', async () => {
 // As React hands a server page's promise over: `then` alone, which returns nothing to chain on.
 const handed = (read: Promise<RoleMarks>) => ({ then: (...then: Parameters<typeof read.then>) => { void read.then(...then); } }) as unknown as Promise<RoleMarks>;
 let land: (marks: RoleMarks) => void = () => {};
 const screen = await gallery({ company: 'c-marks-late', marks: handed(new Promise<RoleMarks>(resolve => { land = resolve; })) });
 const add = screen.getByRole('button', { name: 'Add SEO content writer' });
 await expect.element(add).toBeDisabled();
 await screen.getByRole('searchbox').fill('SEO');
 land({ writer: { state: 'asked', conversation: 'conv-1' } });
 await expect.element(screen.getByText('Asked')).toBeVisible();
 await expect.element(add).not.toBeInTheDocument();
 await expect.element(screen.getByRole('searchbox')).toHaveFocus();
 await screen.unmount();
 const unread = await gallery({ company: 'c-marks-unread', marks: handed(Promise.reject(new Error('the Engine did not answer'))) });
 await expect.element(unread.getByRole('button', { name: 'Add SEO content writer' })).toBeEnabled();
});

// #3997: an App opened from a card returns to the gallery as it was left, at its search and category.
test('an App tile opens Connect apps with the gallery address to return to', async () => {
 const open = vi.fn();
 vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
 const screen = await render(<AppsContext.Provider value={{ company: 'c-1', person: 'p-1', open }}>
  <ReadyMade slug="rs-learning" company="c-1" person="p-1" agent="lead-1" companyName="RS Learning" lead="Lead" roles={readyRoles(false)}/>
 </AppsContext.Provider>);
 await userEvent.fill(screen.getByRole('searchbox', { name: 'Search ready-made agents' }), 'meta');
 await screen.getByRole('group', { name: 'Categories' }).getByRole('button', { name: /^Ads/ }).click();
 await screen.getByRole('button', { name: 'Meta Ads: open it in Connect apps' }).click();
 await expect.poll(() => open.mock.calls.length).toBe(1);
 expect(open.mock.calls[0].slice(0, 2)).toEqual([null, 'meta-ads']);
 expect(open.mock.calls[0][3]).toBe('/c/rs-learning/chat?new=ready&q=meta&cat=ads');
});

// #2983: each App tile says whether the Company connected it, as Connect apps reads it, and names its App before the list
// is read.
test('an App tile says whether the Company connected its App', async () => {
 const unread = await gallery({ company: 'c-unread' });
 await expect.element(unread.getByRole('button', { name: 'Meta Ads: open it in Connect apps' }).first()).toBeVisible();
 unread.unmount();
 const screen = await gallery({ company: 'c-apps', apps: [{ key: 'meta-ads', state: 'connected' }, { key: 'google-analytics', state: 'off' }] });
 const meta = screen.getByRole('article', { name: 'Meta ads manager' });
 await expect.element(meta.getByRole('button', { name: 'Meta Ads is connected. Open it in Connect apps' })).toHaveClass(/is-on/);
 await expect.element(meta.getByRole('button', { name: 'Google Analytics isn’t connected. Connect it in Connect apps' })).not.toHaveClass(/is-on/);
});

// #2983: the role an ask names is read back from the opening words the Engine previews a session by, in either language,
// even when the Engine cut them just after the role's name; other words name none.
test('the opening words of an ask name its role in either language, however the Engine cut them', () => {
 for (const id of ids) {
  const ask = readyRoleAsk(id, 'RS Learning').replace(/\s+/g, ' ');
  expect(askedRole(`${ask.slice(0, 63)}...`)).toBe(id);
  const role = readyRoles(false).find(card => card.id === id)!.role;
  expect(askedRole(ask.slice(0, ask.indexOf(role) + role.length + 1))).toBe(id);
 }
 expect(askedRole('Make me a “SEO content')).toBeNull();
 expect(askedRole('Make me an agent for the blog')).toBeNull();
 expect(askedRole('')).toBeNull();
});
