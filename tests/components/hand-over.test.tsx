import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { HandOver } from '@/app/hand-over';
import { handOver, type Handed } from '@/lib/hand-over-ask';
import '@/app/globals.css';

// #5150: the window's own rules, against a stubbed command route: what it offers, what it sends and what a second press sends.
// The menus, the Engine and the chats are tests/hand-over.spec.ts's.
const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
const agents = [{ id: 'mira', name: 'Mira', main: false }, { id: 'lead', name: 'Lead', main: true }];
type Sent = { conversation: string, agent?: string, text: string, sendKey: string };
const node: Handed = { kind: 'node', words: 'Print the flyers', name: 'Opening', href: '/c/rs/work/whiteboards/1' };
const reply: Handed = { kind: 'reply', words: 'Use the blue one.', href: '/c/rs/conversations/c-1', conversation: { id: 'c-1', agent: 'mira', agentName: 'Mira' } };

/** The route: the commands it lists, and the answers it gives to the sends in their order. */
function route(names: string[] | null, ...answers: (object | number | 'lost')[]) {
 const sent: Sent[] = []; const asked: string[] = []; const now = { names };
 vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
  if (init?.method !== 'POST') { asked.push(url); return now.names ? Response.json({ commands: now.names.map(name => ({ name })) }) : new Response(null, { status: 502 }); }
  sent.push(JSON.parse(String(init.body))); const answer = answers.shift() ?? { state: 'started', run: 'r-1' };
  if (answer === 'lost') throw new TypeError('Failed to fetch');
  return typeof answer === 'number' ? Response.json({ error: 'conversationHermesFailed' }, { status: answer }) : Response.json(answer);
 }));
 return { sent, asked, now };
}
const all = ['/btw', '/bg', '/goal', '/learn', '/help'];
async function opened(thing: Handed) { const screen = await render(<HandOver slug="rs" company="co-1" agents={agents} />); await expect.poll(handOver).not.toBeNull(); handOver()!(thing); await expect.element(screen.getByRole('dialog', { name: 'Hand to an Agent' })).toBeVisible(); return screen; }
const offered = () => [...document.querySelectorAll('[data-way]')].map(one => one.getAttribute('data-way'));
afterEach(() => { vi.unstubAllGlobals(); push.mockClear(); });

test('a node offers three ways, to the main Agent unless another is picked, and sends nothing before a press', async () => {
 const { sent, asked } = route(all); const screen = await opened(node);
 await expect.poll(offered).toEqual(['/bg', '/goal', '/learn']); expect(asked.at(-1)).toContain('agent=lead'); expect(sent).toEqual([]);
 await expect.element(screen.getByRole('link', { name: 'Go to it' })).toHaveAttribute('href', node.href as string);
 await expect.element(screen.getByText('Once it starts, it can’t be stopped.', { exact: false })).toBeVisible();
 await screen.getByRole('combobox', { name: 'Agent' }).selectOptions('Mira'); await expect.poll(() => asked.at(-1)).toContain('agent=mira');
 await expect.poll(offered).toEqual(['/bg', '/goal', '/learn']); await screen.getByRole('button', { name: 'Teach it to the Agent' }).click();
 await expect.poll(() => sent.length).toBe(1); expect(sent[0]).toMatchObject({ agent: 'mira' }); expect(sent[0].text).toMatch(/^\/learn [^>]*\n\n> Print the flyers$/);
 await expect.poll(() => document.querySelector('dialog')).toBeNull();
});

test('a reply goes to its own Conversation, whose side answer shows here, and the page follows a Turn it began', async () => {
 const taken = vi.fn(); const { sent } = route(all, { state: 'side', name: '/btw', question: '', answer: 'The navy one.' }); const screen = await opened({ ...reply, taken });
 await expect.poll(offered).toEqual(['/btw', '/bg', '/goal', '/learn']); expect(screen.getByRole('combobox').elements()).toEqual([]);
 await screen.getByRole('textbox', { name: 'In your words (optional)' }).fill('Which blue?'); await screen.getByRole('button', { name: 'Ask on the side' }).click();
 await expect.element(screen.getByRole('status', { name: 'Mira says' }).getByText('The navy one.')).toBeVisible(); expect(sent[0]).toMatchObject({ conversation: 'c-1' }); expect(sent[0].text).toMatch(/^\/btw Which blue\?/); expect(taken).not.toHaveBeenCalled();
 await screen.getByRole('button', { name: 'Make it a goal' }).click(); await expect.poll(() => taken.mock.calls).toEqual([['r-1']]); expect(sent[1].text).toMatch(/done when: Which blue\?$/);
});

test('a command the Role may not run is not offered, and with none the window says so', async () => {
 const { now } = route(['/bg']); const screen = await opened(node); await expect.poll(offered).toEqual(['/bg']); now.names = [];
 await screen.getByRole('combobox', { name: 'Agent' }).selectOptions('Mira'); await expect.element(screen.getByText('This Agent takes none of these commands.')).toBeVisible();
});

test('a lost answer is asked again as the same send, and changed words are a new one', async () => {
 const { sent } = route(all, 'lost', 502, { state: 'started', run: 'r-0' }, 'lost', 'lost'); const screen = await opened(node); const go = screen.getByRole('button', { name: 'Make it a goal' }); await expect.element(go).toBeEnabled();
 const words = screen.getByRole('textbox', { name: 'What it says' });
 for (const count of [1, 2]) { await go.click(); await expect.poll(() => sent.length).toBe(count); await expect.element(screen.getByRole('alert')).toBeVisible(); await expect.element(words).toHaveValue('Print the flyers'); }
 expect(sent[1]).toEqual(sent[0]);
 // Another way pressed in between, and the window closed and opened again, make it no new send.
 await screen.getByRole('button', { name: 'Do it in the background' }).click(); await expect.poll(() => sent.length).toBe(3); await expect.poll(() => document.querySelector('dialog')).toBeNull();
 handOver()!(node); await expect.element(go).toBeEnabled(); await go.click(); await expect.poll(() => sent.length).toBe(4); expect(sent[3]).toEqual(sent[0]); await expect.element(screen.getByRole('alert')).toBeVisible();
 await words.fill('Print two flyers'); await go.click(); await expect.poll(() => sent.length).toBe(5); expect(sent[4].sendKey).not.toBe(sent[0].sendKey); expect(sent[4].conversation).not.toBe(sent[0].conversation);
});

test('an Engine that cannot be read says so and is asked again, and with no words nothing can be pressed', async () => {
 const { now, asked } = route(null); const screen = await opened(node); await expect.element(screen.getByRole('alert')).toBeVisible(); expect(offered()).toEqual([]); now.names = all;
 await screen.getByRole('button', { name: 'Try again' }).click(); await expect.poll(offered).toEqual(['/bg', '/goal', '/learn']); expect(asked).toHaveLength(2);
 await screen.getByRole('textbox', { name: 'What it says' }).fill('  '); for (const one of document.querySelectorAll<HTMLButtonElement>('[data-way]')) expect(one.disabled).toBe(true);
 await userEvent.keyboard('{Escape}'); await expect.poll(() => document.querySelector('dialog')).toBeNull();
});

test('a Plan card is asked for from the frame inside the page, which hears whether there is a window', async () => {
 const ask = (detail: object) => !window.dispatchEvent(new CustomEvent('planboard:hand', { detail, cancelable: true }));
 expect(ask({ card: 'k-1', words: 'Launch' })).toBe(false); route(all); const screen = await render(<HandOver slug="rs" company="co-1" agents={agents} />); await expect.poll(handOver).not.toBeNull();
 expect(ask({ card: 'k-1', words: 'Launch', name: 'Launch' })).toBe(true); await expect.element(screen.getByRole('link', { name: 'Go to it' })).toHaveAttribute('href', '/c/rs/plan/c/k-1');
});
