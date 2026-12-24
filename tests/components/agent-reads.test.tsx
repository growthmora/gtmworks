import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AgentQuickCommands } from '@/app/agent-quick-commands';
import { holdReads } from './held-reads';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #4455 (ADR 0063): a person changes a thing while the read of it is still on its way. The change's own answer is the newest
// state, so the read asked before it, whichever of the two lands last, never takes the change back off the screen.
afterEach(() => { vi.unstubAllGlobals(); });

test.for([['last', true], ['first', false]] as const)('a quick command just added stays in the list, the list asked before it landing %s', async ([, late]) => {
 const held = holdReads();
 const screen = await render(<div className="gw"><AgentQuickCommands company="co-1" agent="ag-1" owner/></div>);
 const read = await held.nth('/api/agent-quick-commands', 1);
 await screen.getByLabelText('Quick command name').fill('go');
 await screen.getByLabelText('What it runs').fill('/new');
 await screen.getByRole('button', { name: 'Add', exact: true }).click();
 const added = await held.nth('/api/agent-quick-commands', 1, 'POST');
 const before = { commands: [{ name: 'old', target: '/undo' }] }, after = { commands: [...before.commands, { name: 'go', target: '/new' }] };
 for (const [request, body] of late ? [[added, after], [read, before]] as const : [[read, before], [added, after]] as const) await request.answer(body);
 const names = () => [...document.querySelectorAll('[id^="set-quick-"] .panel-row__t')].map(row => row.textContent);
 await expect.poll(names).toEqual(['/old', '/go']);
});
