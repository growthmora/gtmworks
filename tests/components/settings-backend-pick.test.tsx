import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import { PartsReader } from '@/app/settings-part-read';
import { VideosMadeWith } from '@/app/settings-tool-backends';
import { ToastHost } from '@/app/toast';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

// #3778: what every Agent makes videos with. A fresh profile makes them with nothing (docs/engine-probes/models.md M3): the
// page said it could not read it, and with a key saved it drew the first backend as the one in use, which then could not
// be picked.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/settings' }));
afterEach(() => { vi.unstubAllGlobals(); });

const json = (body: object) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
type Row = { id: string; name: string; value: string | null; unread?: true };
async function show(options: string[], agents: Row[]) {
 const sent: Record<string, unknown>[] = [];
 vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
  if (!init?.method || init.method === 'GET') return json({ data: { options: options.map(name => ({ key: name, name })), agents, readAt: Date.now() }, readAt: Date.now() });
  const body = JSON.parse(String(init.body)) as { value: string };
  sent.push(body); agents = agents.map(agent => ({ ...agent, value: body.value }));
  return json({ agents: agents.map(agent => ({ agent: agent.id, name: agent.name, outcome: 'written' })) });
 });
 // Its own Company each time: what a pick saved is held by the Company and the Agent.
 const company = crypto.randomUUID();
 return { sent, screen: await render(<div className="gw"><PartsReader person={`p-${Math.random()}`}/><VideosMadeWith company={company} asked={Date.now()}/><ToastHost/></div>) };
}
const lead: Row = { id: 'a0', name: 'Lead', value: null }, writer: Row = { id: 'a1', name: 'Writer', value: null };

test('Agents for whom no video backend was picked are not said to be unread', async () => {
 const { screen } = await show([], [lead, writer]);
 await expect.element(screen.getByText('No video backend can run now. Give one of the video keys below.')).toBeVisible();
 expect(screen.container.textContent).not.toContain('Couldn’t read');
});

test('with nothing picked yet the picker says so, and its only backend can be picked', async () => {
 const { screen, sent } = await show(['FAL'], [lead, writer]);
 const picker = screen.getByRole('combobox', { name: 'Videos are made with' });
 await expect.element(picker).toHaveDisplayValue('Nothing yet');
 await userEvent.selectOptions(picker, 'FAL');
 await expect.poll(() => sent.map(body => body.value)).toEqual(['FAL']);
 await expect.element(picker).toHaveDisplayValue('FAL');
});

test('an Agent whose profile did not answer is still named', async () => {
 const { screen } = await show(['FAL'], [{ ...lead, value: 'FAL' }, { ...writer, unread: true }]);
 await expect.element(screen.getByText('Couldn’t read what Writer makes videos with now.')).toBeVisible();
 await expect.element(screen.getByRole('combobox', { name: 'Videos are made with' })).toHaveDisplayValue('FAL');
});
