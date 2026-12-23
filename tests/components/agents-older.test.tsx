import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useState } from 'react';
import { AgentsOlder } from '@/app/agents-older';
import { AgentQuickCommands } from '@/app/agent-quick-commands';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

// #4491: the one line for what needs a newer version of the Company's Agents, and that it goes by itself once they are
// updated. A look at the page (`visibilitychange`) asks at once, as its timer does every quarter of a minute.
const line = 'This needs the newer version of your Company’s Agents. It works by itself once they are updated.';
const look = () => document.dispatchEvent(new Event('visibilitychange'));
/** The Agents' version as the route tells it, changed by the test, and how often it was asked. */
const runs = { older: true, version: 'a', asked: 0 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const stub = (other: (url: string, init?: RequestInit) => Response = () => json({}, 502)) => {
 Object.assign(runs, { older: true, version: 'a', asked: 0 });
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (!url.startsWith('/api/agents-older')) return other(url, init);
  runs.asked++; return json({ older: runs.older, version: runs.version });
 });
};
afterEach(() => { vi.unstubAllGlobals(); });

function Two() {
 const [drawn, setDrawn] = useState(2);
 return <>{Array.from({ length: drawn }, (_, n) => <p key={n}><AgentsOlder company="c1" onUpdated={() => setDrawn(count => count - 1)}/></p>)}<output>{drawn}</output></>;
}
test('two lines of one page ask once, stay while the Agents run the same version, and go when they run another', async () => {
 stub();
 const screen = await render(<Two/>);
 await expect.poll(() => runs.asked).toBe(1);
 expect(document.querySelectorAll('[role="status"][data-agents-older]').length).toBe(2);
 expect(document.querySelector('[data-agents-older]')!.textContent).toBe(line);
 expect(document.querySelector('[role="alert"]')).toBeNull();
 look(); await expect.poll(() => runs.asked).toBe(2);
 expect(document.querySelectorAll('[data-agents-older]').length).toBe(2);
 // Updated, though the app has moved on again and still calls that version an earlier one.
 runs.version = 'b'; look();
 await expect.element(screen.getByText('0', { exact: true })).toBeVisible();
 const asked = runs.asked; look(); await expect.poll(() => runs.asked).toBe(asked);
});

test('quick commands their Agents cannot read yet say the line and offer nothing to press, then are read by themselves', async () => {
 let updated = false;
 stub(url => url.startsWith('/api/agent-quick-commands') ? updated ? json({ commands: [{ name: 'weekly', target: '/goal Write it' }] }) : json({ error: 'agentsOlder' }, 409) : json({}, 502));
 const screen = await render(<AgentQuickCommands company="c1" agent="a1" owner/>);
 await expect.element(screen.getByText(line)).toBeVisible();
 expect(document.querySelectorAll('button,input,[role="alert"]').length).toBe(0);
 await expect.poll(() => runs.asked).toBe(1);
 updated = true; runs.older = false; runs.version = 'b'; look();
 await expect.element(screen.getByText('/weekly')).toBeVisible();
 await expect.element(screen.getByText(line)).not.toBeInTheDocument();
});

test('a refused write says the line under what is there, keeps the words, and the line goes once it can be sent', async () => {
 stub((url, init) => init?.method === 'POST' ? json({ error: 'agentsOlder' }, 409) : json({ commands: [] }));
 const screen = await render(<AgentQuickCommands company="c1" agent="a1" owner/>);
 await screen.getByLabelText('Quick command name').fill('weekly'); await screen.getByLabelText('What it runs').fill('/goal Write it');
 await screen.getByRole('button', { name: 'Add' }).click();
 await expect.element(screen.getByText(line)).toBeVisible();
 await expect.element(screen.getByLabelText('Quick command name')).toHaveValue('weekly');
 await expect.poll(() => runs.asked).toBe(1);
 runs.older = false; runs.version = 'b'; look();
 await expect.element(screen.getByText(line)).not.toBeInTheDocument();
 await expect.element(screen.getByLabelText('Quick command name')).toHaveValue('weekly');
});

function Kept() { const [reads, setReads] = useState(0); return <><AgentsOlder company="c2" onUpdated={() => setReads(count => count + 1)}/><output>{reads}</output></>; }
test('a line still drawn after an update goes on asking, for the next one', async () => {
 stub();
 const screen = await render(<Kept/>);
 await expect.poll(() => runs.asked).toBe(1);
 runs.version = 'b'; look();
 await expect.element(screen.getByText('1', { exact: true })).toBeVisible();
 await expect.poll(() => runs.asked).toBeGreaterThanOrEqual(3);
 runs.version = 'c'; look();
 await expect.element(screen.getByText('2', { exact: true })).toBeVisible();
});
