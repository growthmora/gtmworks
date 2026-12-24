import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { AppBoxes } from '@/app/conversation/app-box';
import { ChatSay, presses, setPress } from '@/app/conversation/request-box';
import { AppsContext } from '@/app/apps-sheet-open';
import { appsChanged } from '@/app/company-apps-read';
import type { RunStep } from '@/lib/conversations';

// #4650: one reply asked for one App twice. A sign-in begun on the first card ends after the reply went on without it: the one
// box the reply keeps for that App is the pressed card's, so the Agent is still told, once.
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); presses.clear(); });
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

// #4832: a press can end on the App's own page: a command App's form, or a sign-in the box cannot finish. Nothing is said while the
// page is open; once the App is connected there the Agent is told, once, by the box pressed last alone.
for (const [app, name, source, auth] of [['odoo', 'Odoo', 'own', 'command'], ['canva', 'Canva', 'engine', 'oauth']] as const) {
 test(`${name}, finished on its own page, tells the Agent once, and an earlier box sent there says nothing`, async () => {
  const say = vi.fn(); const open = vi.fn(); const company = `co-page-${app}`; let state = 'off';
  vi.spyOn(window, 'open').mockReturnValue({ close: vi.fn(), location: { href: '' }, opener: {} } as unknown as Window);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => init?.method === 'POST' ? Response.json({ needs: 'details' })
   : Response.json(String(url).includes('who=1') ? { may: true, who: [] } : { apps: [{ key: app, name, mark: 'x', source, auth, state, use: 'x', agents: [{ id: 'a-1', name: 'Mona', connection: 'c-1', main: true, own: true, state }] }] }));
  const boxes = (card: string) => <AppBoxes steps={[{ tool: 'manage_connections', preview: null, state: 'done', apps: [{ app, card, connected: false }] }]} company={company} agent={{ id: 'a-1', name: 'Mona' }} writer/>;
  const screen = await render(<AppsContext.Provider value={{ company, person: '', open }}><ChatSay value={say}>{boxes('card-old')}{boxes('card-new')}</ChatSay></AppsContext.Provider>);
  for (const at of [0, 1]) {
   await screen.getByRole('button', { name: `Connect ${name} for Mona` }).nth(at).click();
   await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(at + 1));
  }
  expect(open).toHaveBeenLastCalledWith(null, app, 'a-1');
  await vi.waitFor(() => expect([...presses].map(([key, press]) => [key, press.at])).toEqual([[`card-new:${app}`, 'page']]));
  expect(say).not.toHaveBeenCalled();
  state = 'connected'; await appsChanged({ company, person: '' });
  await vi.waitFor(() => expect(say).toHaveBeenCalledOnce());
  expect(say).toHaveBeenCalledWith(`${name} is connected. Carry on with what I asked.`);
  expect(document.querySelectorAll('.app-box[data-state=done]')).toHaveLength(2);
  expect(presses.size).toBe(0);
 });
}
