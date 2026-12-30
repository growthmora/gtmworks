import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ChatOptions } from '@/app/conversation/chat-options';
import { holdReads } from './held-reads';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #4455 (ADR 0063): a person changes a thing while the read of it is still on its way. The change's own answer is the newest
// state, so the read asked before it, whichever of the two lands last, never takes the change back off the screen.
afterEach(() => { vi.unstubAllGlobals(); });

test.for([['last', true], ['first', false]] as const)('a chat\'s option just switched on stays on, the read asked before it landing %s', async ([name, late]) => {
 const held = holdReads();
 const drawn = (refresh: string) => <div className="gw"><ChatOptions company="co-1" conversation={`c-${name}`} writer refresh={refresh}/></div>;
 const options = (fast: boolean) => ({ model: 'm-1', provider: 'p-1', fast, showReasoning: false });
 const found = (fast: boolean) => ({ state: 'found', options: options(fast), usage: {}, models: [] });
 const screen = await render(drawn('1'));
 await (await held.nth('/api/conversation-options', 1)).answer(found(false));
 await screen.getByRole('button', { name: 'This chat’s options' }).click();
 await (await held.nth('models=1', 1)).answer(found(false));
 // A reply ended, so the row is read again while the person presses.
 await screen.rerender(drawn('2'));
 const read = await held.nth('/api/conversation-options', 3);
 const fast = screen.getByRole('switch', { name: 'Fast mode' });
 await fast.click();
 const saved = await held.nth('/api/conversation-options', 1, 'POST');
 for (const [request, body] of late ? [[saved, { state: 'saved', options: options(true) }], [read, found(false)]] as const : [[read, found(false)], [saved, { state: 'saved', options: options(true) }]] as const) await request.answer(body);
 await expect.element(fast).toHaveAttribute('aria-checked', 'true');
});

test('a chat\'s options opened at the foot of the panel are wholly in sight (#5271)', async () => {
 vi.stubGlobal('fetch', async () => Response.json({ state: 'found', options: { model: 'm-1', provider: 'p-1', fast: false, showReasoning: false }, usage: {}, models: [] }));
 const screen = await render(<div className="gw"><div data-testid="panel" style={{ height: 300, overflowY: 'auto' }}><div style={{ height: 260 }}/><ChatOptions company="co-1" conversation="c-foot" writer refresh="1"/><div style={{ height: 600 }}/></div></div>);
 await screen.getByRole('button', { name: 'This chat’s options' }).click();
 const opened = screen.getByRole('region', { name: 'This chat’s options' }).element().getBoundingClientRect(), panel = screen.getByTestId('panel').element().getBoundingClientRect();
 expect(opened.height).toBeGreaterThan(80);
 expect(opened.top).toBeGreaterThanOrEqual(panel.top);
 expect(opened.bottom).toBeLessThanOrEqual(panel.bottom + 1);
});
