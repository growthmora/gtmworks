import { afterEach, expect, test, vi } from 'vitest';
import { useEffect, useState, type ReactNode } from 'react';
import { render } from 'vitest-browser-react';
import { AppBoxes } from '@/app/conversation/app-box';
import { SignInLine } from '@/app/conversation/card-lines';
import { SignInBox } from '@/app/conversation/sign-in-box';
import { ChatSay, presses, setPress } from '@/app/conversation/request-box';
import { AppsContext, AppsSheetShown } from '@/app/apps-sheet-open';
import { appsChanged } from '@/app/company-apps-read';
import type { RunStep } from '@/lib/conversations';
import { fakeClock, untilDrawn } from './fake-clock';

// #4650: one reply asked for one App twice. A sign-in begun on the first card ends after the reply went on without it: the one
// box the reply keeps for that App is the pressed card's, so the Agent is still told, once.
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); presses.clear(); });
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

// Asana refuses a client whose redirect URL is not gtmworks's, and only the App's own page named that address; and a refusal
// was "Try again" here, whatever the vendor said.
test('a box that asks for the Company’s own client names the address to set at the vendor, and a refusal says what the vendor did', async () => {
 const back = 'https://gtmworks.example/api/apps/callback/asana';
 const asana = { key: 'asana', name: 'Asana', mark: 'As', source: 'engine', auth: 'oauth', state: 'off', use: 'x', wayBack: back,
  fields: [{ name: 'ASANA_CLIENT_ID', prompt: 'Client ID', required: true }], agents: [{ id: 'a-1', name: 'Mona', connection: 'c-1', main: true, own: true, state: 'off' }] };
 vi.spyOn(window, 'open').mockReturnValue({ close: vi.fn(), location: { href: '' }, opener: {} } as unknown as Window);
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => init?.method === 'POST' ? Response.json({ error: 'appsVendorApproves' }, { status: 502 })
  : Response.json(String(url).includes('who=1') ? { may: true, who: [] } : { apps: [asana] }));
 const steps: RunStep[] = [{ tool: 'manage_connections', preview: null, state: 'done', apps: [{ app: 'asana', card: 'card-9', connected: false }] }];
 const screen = await render(<AppBoxes steps={steps} company="co-asana" agent={{ id: 'a-1', name: 'Mona' }} writer/>);
 await expect.element(screen.getByText(back)).toBeVisible();
 await screen.getByLabelText('Client ID').fill('123');
 await screen.getByRole('button', { name: 'Connect Asana for Mona' }).click();
 await expect.element(screen.getByRole('alert')).toHaveTextContent('Asana refused the sign-in: it accepts sign-ins only from apps it has approved.');
});

// #4832: a press can end in the apps sheet: a command App's form, or a sign-in the box cannot finish. Once the App is connected
// there the Agent is told, once. A sheet closed with nothing connected ends the press: whoever connects the App later says nothing.
for (const [app, name, source, auth] of [['odoo', 'Odoo', 'own', 'command'], ['canva', 'Canva', 'engine', 'oauth']] as const) for (const finished of [true, false]) {
 test(`${name}, sent to its own page and ${finished ? 'connected there, tells the Agent once' : 'left there, says nothing when it is connected later'}`, async () => {
  const say = vi.fn(); const company = `co-sheet-${app}-${finished}`; let state = 'off'; let setShown = (_: boolean) => {};
  vi.spyOn(window, 'open').mockReturnValue({ close: vi.fn(), location: { href: '' }, opener: {} } as unknown as Window);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => init?.method === 'POST' ? Response.json({ needs: 'details' })
   : Response.json(String(url).includes('who=1') ? { may: true, who: [] } : { apps: [{ key: app, name, mark: 'x', source, auth, state, use: 'x', agents: [{ id: 'a-1', name: 'Mona', connection: 'c-1', main: true, own: true, state }] }] }));
  function Sheet({ children }: { children: ReactNode }) {
   const [shown, set] = useState(false); useEffect(() => { setShown = set; }, []);
   return <AppsContext.Provider value={{ company, person: '', open: () => set(true) }}><AppsSheetShown.Provider value={shown}>{children}</AppsSheetShown.Provider></AppsContext.Provider>;
  }
  const steps: RunStep[] = [{ tool: 'manage_connections', preview: null, state: 'done', apps: [{ app, card: 'card-1', connected: false }] }];
  const screen = await render(<Sheet><ChatSay value={say}><AppBoxes steps={steps} company={company} agent={{ id: 'a-1', name: 'Mona' }} writer/></ChatSay></Sheet>);
  await screen.getByRole('button', { name: `Connect ${name} for Mona` }).click();
  await vi.waitFor(() => expect(presses.get(`card-1:${app}`)?.at).toBe('sheet'));
  expect(say).not.toHaveBeenCalled();
  if (!finished) { setShown(false); await vi.waitFor(() => expect(presses.size).toBe(0)); }
  state = 'connected'; await appsChanged({ company, person: '' });
  await vi.waitFor(() => expect(document.querySelectorAll('.app-box[data-state=done]')).toHaveLength(1));
  if (finished) await vi.waitFor(() => expect(say).toHaveBeenCalledWith(`${name} is connected. Carry on with what I asked.`));
  expect(say).toHaveBeenCalledTimes(finished ? 1 : 0);
  expect(presses.size).toBe(0);
 });
}

// #5068: a read never answered (a phone that changed network in the middle of it) left the box with no button for the page's
// life. Past its limit it is over: who may press is asked again, and the sign-in line's request is ended.
test('a box whose read of who may press it is never answered asks again, and can then be pressed', async () => {
 fakeClock();
 const asked: AbortSignal[] = [];
 const canva = { key: 'canva', name: 'Canva', mark: 'x', source: 'engine', auth: 'oauth', state: 'off', use: 'x', agents: [{ id: 'a-1', name: 'Mona', connection: 'c-1', main: true, own: true, state: 'off' }] };
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (!String(url).includes('who=1')) return Promise.resolve(Response.json({ apps: [canva] }));
  asked.push(init!.signal!);
  return asked.length === 1 ? new Promise(() => {}) : Promise.resolve(Response.json({ may: true, who: [] }));
 });
 await render(<AppBoxes steps={[step('card-held')]} company="co-held" agent={{ id: 'a-1', name: 'Mona' }} writer/>);
 await untilDrawn(() => asked.length === 1, 'the first read');
 expect(document.querySelector('.app-box button')).toBeNull();
 await vi.advanceTimersByTimeAsync(60_000);
 expect(asked[0].aborted).toBe(true);
 await vi.advanceTimersByTimeAsync(4000);
 await untilDrawn(() => !!document.querySelector('.app-box button[aria-label="Connect Canva for Mona"]:not(:disabled)'), 'the button');
 expect(asked).toHaveLength(2);
});

test('a sign-in line whose read is never answered ends that read at its limit', async () => {
 fakeClock();
 let held: AbortSignal | undefined;
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (!String(url).includes('agent=a-1')) return Promise.resolve(new Response('{}', { status: 503 }));
  held = init?.signal ?? undefined;
  return new Promise(() => {});
 });
 await render(<SignInLine company="co-line" signIn={{ app: 'canva', agent: { id: 'a-1', name: 'Mona' } }} rise=""/>);
 await untilDrawn(() => held !== undefined, 'the read, with a signal');
 expect(held!.aborted).toBe(false);
 await vi.advanceTimersByTimeAsync(60_000);
 expect(held!.aborted).toBe(true);
});

// Who sent the message is kept a moment after its Turn began (lib/team-chat.ts), and the box can come first: the sender was then told that
// whoever sent the message can give the code, with no field to give it in, for as long as the box waited.
test('a one-time code box that came before its message had a sender gives the sender the field once it has one, and asks no more', async () => {
 fakeClock();
 let asked = 0;
 vi.stubGlobal('fetch', async () => { asked += 1; return Response.json({ may: asked > 1, who: ['Omar'] }); });
 await render(<SignInBox company="co-1" at={{ agent: 'a-1' }} request="srq-1" writer end={null} settle={() => {}} agent="Mona" want="code" site="https://shop.example"/>);
 await untilDrawn(() => document.body.textContent!.includes('Whoever sent the message can give it'), 'who can give the code');
 expect(document.querySelector('input[name=code]')).toBeNull();
 vi.advanceTimersByTime(1000);
 await untilDrawn(() => !!document.querySelector('input[name=code]'), 'the field');
 vi.advanceTimersByTime(60_000);
 expect(asked).toBe(2);
});
