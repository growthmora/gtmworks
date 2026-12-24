import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { PluginBoxes } from '@/app/conversation/plugin-box';
import { presses, setPress } from '@/app/conversation/request-box';
import type { PluginOffered } from '@/lib/engine/agent-plugin-offers.mjs';

// #4951: a plugin that did not run is switched off, which closes the Engine's card, and the reply may go on before the press has
// its own answer. The closed card says only that it did not run; what the Engine said of it is in that answer, so the box the
// reply keeps shows it whichever of the two comes first.
afterEach(() => { vi.unstubAllGlobals(); presses.clear(); });
const torn: PluginOffered = { id: 'torn-stamp', name: 'Torn Stamp', description: '', maintainer: '', tier: 'community', commit: 'a'.repeat(40), tools: [], skills: [], servers: [], check: null, keys: [], card: 'card-1', installed: false, why: 'broken' };
const stopped = 'It was installed but didn’t run, so it is switched off. Your agents carry on without it.';
const show = () => render(<PluginBoxes plugins={[torn]} company="co-1" agent={{ id: 'a-1', name: 'Mona' }} writer/>);
const line = () => document.querySelector('[data-box="torn-stamp"] .card__sub')?.textContent;

test('the box of a plugin that did not run says why, when the press is answered after the reply went on', async () => {
 setPress('card-1:torn-stamp', { at: 'connecting' });
 await show();
 expect(line()).toBe(stopped);
 setPress('card-1:torn-stamp', { at: 'failed', error: 'broken', why: 'no such part' });
 await vi.waitFor(() => expect(line()).toBe(`${stopped} no such part`));
 expect(document.querySelectorAll('.app-box button')).toHaveLength(0);
});

test('and when it was answered before', async () => {
 setPress('card-1:torn-stamp', { at: 'failed', error: 'broken', why: 'no such part' });
 await show();
 expect(line()).toBe(`${stopped} no such part`);
});

test('the reason of a press on another card of the same plugin is not said here', async () => {
 setPress('card-2:torn-stamp', { at: 'failed', error: 'broken', why: 'no such part' });
 await show();
 expect(line()).toBe(stopped);
});
