import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { AgentSeersSection } from '@/app/agent-seers-section';
import type { AgentSeers } from '@/lib/agent-seers.mjs';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/settings.css';

const read = vi.hoisted(() => vi.fn<(company: string, agent: string) => Promise<AgentSeers | null>>());
vi.mock('@/app/agent-visibility-actions', () => ({ readAgentSeersPage: read }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { read.mockReset(); });

// #3994: an Agent's page names the Members who see it, to those allowed to manage access; the main Agent names every
// Member, and the list fits a phone and a computer.
const team = (on: string[]): AgentSeers => ({ seen: on.includes('p-mona') ? 'some' : 'admins', count: on.includes('p-mona') ? 1 : null, members: [
 { person: 'p-omar', name: 'Omar', role: 'owner', on: true },
 { person: 'p-sara', name: 'Sara', role: 'manager', on: on.includes('p-sara') },
 { person: 'p-mona', name: 'Mona', role: 'contributor', on: on.includes('p-mona') },
] });
const show = (agent: { id: string; name: string; is_default: boolean }) => render(<div className="gw"><div className="sov"><AgentSeersSection slug="rs-learning" company="co-1" agent={agent}/></div></div>);

test('an Agent\'s page names the Members who see it, Administrators included, and links to Members', async () => {
 read.mockResolvedValue(team(['p-mona']));
 const screen = await show({ id: 'ag-2', name: 'Ads', is_default: false });
 expect(read).toHaveBeenCalledWith('co-1', 'ag-2');
 await expect.element(screen.getByRole('heading', { name: 'Who sees this agent' })).toBeVisible();
 await expect.element(screen.getByText('Administrators and the Members chosen.')).toBeVisible();
 await expect.element(screen.getByText('Omar')).toBeVisible();
 await expect.element(screen.getByText('Mona')).toBeVisible();
 expect(screen.getByText('Sara').elements()).toEqual([]);
 await expect.element(screen.getByRole('link', { name: 'Change who sees it in Members.' })).toHaveAttribute('href', '/c/rs-learning/settings?section=members');
});

test('the main Agent is seen by everyone, and every Member is named', async () => {
 read.mockResolvedValue({ seen: 'everyone', count: null, members: [
  { person: 'p-omar', name: 'Omar', role: 'owner', on: true },
  { person: 'p-sara', name: 'Sara', role: 'manager', on: true },
  { person: 'p-mona', name: 'Mona', role: 'contributor', on: true },
 ] });
 const screen = await show({ id: 'ag-1', name: 'Lead', is_default: true });
 await expect.element(screen.getByText('Everyone in the Company sees Lead.')).toBeVisible();
 for (const name of ['Omar', 'Sara', 'Mona']) await expect.element(screen.getByText(name)).toBeVisible();
});

test('a read that fails draws nothing', async () => {
 read.mockResolvedValue(null);
 const screen = await show({ id: 'ag-2', name: 'Ads', is_default: false });
 await expect.poll(() => read.mock.calls.length).toBe(1);
 await expect.element(screen.getByRole('heading', { name: 'Who sees this agent' })).not.toBeInTheDocument();
});

for (const width of [390, 1440]) test(`who sees this Agent fits at ${width} without sideways scroll`, async () => {
 await page.viewport(width, 900);
 read.mockResolvedValue(team(['p-mona', 'p-sara']));
 const screen = await show({ id: 'ag-2', name: 'Thursday Hooks', is_default: false });
 await expect.element(screen.getByText('Omar')).toBeVisible();
 expect(await document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
});
