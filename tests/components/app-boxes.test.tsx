import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AppBoxes } from '@/app/conversation/app-box';
import { ChatSay, presses, setPress } from '@/app/conversation/request-box';
import type { RunStep } from '@/lib/conversations';

// #4650: one reply asked for one App twice. A sign-in begun on the first card ends after the reply went on without it: the one
// box the reply keeps for that App is the pressed card's, so the Agent is still told, once.
afterEach(() => { vi.unstubAllGlobals(); presses.clear(); });
const step = (card: string): RunStep => ({ tool: 'manage_connections', preview: null, state: 'done', apps: [{ app: 'canva', card, connected: false }] });
const show = (say: (words: string) => void) => {
 vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }));
 return render(<ChatSay value={say}><AppBoxes steps={[step('card-1'), step('card-2')]} company="co-1" agent={{ id: 'a-1', name: 'Mona' }} writer/></ChatSay>);
};

test('a sign-in begun on an earlier card of the reply is still told to the Agent, once', async () => {
 const say = vi.fn();
 setPress('card-1:canva', { at: 'connecting' });
 await show(say);
 expect(document.querySelectorAll('.app-box')).toHaveLength(1);
 expect(say).not.toHaveBeenCalled();
 setPress('card-1:canva', { at: 'connected' });
 await vi.waitFor(() => expect(say).toHaveBeenCalledOnce());
 expect(say).toHaveBeenCalledWith('Canva is connected. Carry on with what I asked.');
});

test('with no press on either card the reply keeps the last one', async () => {
 const say = vi.fn();
 await show(say);
 expect(document.querySelectorAll('.app-box')).toHaveLength(1);
 setPress('card-2:canva', { at: 'connected' });
 await vi.waitFor(() => expect(say).toHaveBeenCalledOnce());
});
