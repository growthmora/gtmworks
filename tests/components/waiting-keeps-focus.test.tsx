import { afterEach, expect, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import BoardOrchestration from '@/app/board-orchestration';
import { ExportAgent, ImportAgent } from '@/app/agent-copy';
import { ImportFromApp } from '@/app/conversation-import';
import { HandOver } from '@/app/hand-over';
import { PropertyDialog } from '@/app/c/[slug]/numbers/property';
import { SalesRuleDialog } from '@/app/c/[slug]/numbers/sales-rule';
import { SpendTile } from '@/app/c/[slug]/numbers/spend';
import { useAppRead } from '@/app/c/[slug]/numbers/app-read';
import { LooksProvider } from '@/lib/agent-looks-client';
import { handOver } from '@/lib/hand-over-ask';
import type { AdSpend } from '@/lib/engine/ad-spend.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

// A form's field or button that waits for its save keeps the keyboard (app/while-saving.ts): the disabled attribute takes
// the focus to the page the moment it is set, and the next Tab starts again at the top. Every write here is held until the
// test answers it.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq' }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const agent = { id: '3b000000-0000-0000-0000-000000000011', name: 'Writer' };
/** Reads answer from `reads` (by the address's path); a write is held in `writes` until the test answers it. */
function held(reads: (url: string) => unknown = () => ({})) {
 const writes: { body: string, answer: (status: number, body?: unknown) => Promise<void> }[] = [];
 vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
  if (!init?.method || init.method === 'GET') return Promise.resolve(Response.json(reads(url)));
  return new Promise<Response>(done => writes.push({ body: String(init.body), answer: async (status, body = {}) => { await act(async () => { done(Response.json(body, { status })); }); } }));
 });
 return writes;
}
const sent = (writes: unknown[], count: number) => expect.poll(() => writes.length).toBe(count);
const find = async <T extends Element = HTMLElement>(selector: string) => {
 await expect.poll(() => document.querySelector(selector)).not.toBeNull();
 return document.querySelector<T & HTMLElement>(selector)!;
};
const named = async (name: string) => {
 const all = () => [...document.querySelectorAll<HTMLElement>('button')].find(one => (one.getAttribute('aria-label') ?? one.textContent)?.trim() === name);
 await expect.poll(all).toBeTruthy();
 return all()!;
};
const press = async (element: HTMLElement, key = '{Enter}') => { element.focus(); expect(document.activeElement).toBe(element); await userEvent.keyboard(key); };
const keeps = (element: Element, when: string) => expect(document.activeElement, when).toBe(element);
const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));

test('the board’s orchestration: a choice, a switch and a description keep the keyboard while each saves', async () => {
 const ads = { id: agent.id, name: 'Ads', main: false, description: '', descriptionAuto: false };
 let description = '';
 const writes = held(() => ({ settings: { orchestrator: '', defaultAssignee: '', autoDecompose: true, autoPromoteChildren: true, orchestratorUses: null, defaultAssigneeUses: null }, agents: [{ ...ads, description }] }));
 await render(<LooksProvider looks={{ agents: {}, removed: {} }}><BoardOrchestration company={company} onClose={() => {}}/></LooksProvider>);
 const choice = await find<HTMLSelectElement>('#orch-default');
 await press(choice, '{ArrowDown}'); await sent(writes, 1);
 keeps(choice, 'a choice, while it saves');
 // A second change while the first is open is not sent, and the choice stays as it was drawn.
 const drawn = choice.value; await userEvent.keyboard('{ArrowUp}'); await frames();
 expect([writes.length, choice.value]).toEqual([1, drawn]);
 await writes[0].answer(500); await frames(); keeps(choice, 'and after a refusal');
 const tick = await find<HTMLInputElement>('.orch-check input');
 await press(tick, ' '); await sent(writes, 2); keeps(tick, 'a switch, while it saves');
 await writes[1].answer(200, { logged: true }); await frames(); keeps(tick, 'and once saved');
 const words = await find<HTMLInputElement>('.orch-agent__text');
 words.focus(); await userEvent.keyboard('Runs the ads');
 const save = await named('Save');
 await press(save); await sent(writes, 3); keeps(save, 'Save, while it saves');
 expect(words.readOnly).toBe(true);
 description = 'Runs the ads';
 await writes[2].answer(200, { logged: true, saved: { description } });
 // The Save that leaves hands the keyboard to the words it saved.
 await expect.poll(() => document.activeElement).toBe(words);
});

test('the ad accounts, the sales rule and the Analytics property keep the keyboard while they save', async () => {
 const shop = { id: '1', name: 'Corner shop', business: '', currency: 'EGP', usable: true, reason: null };
 let writes = held(url => url.startsWith('/api/numbers/accounts') ? { state: 'read', partial: false, picked: ['1'], accounts: [shop] } : { state: 'pick' });
 const Spend = () => <SpendTile company={company} period="7" owner spend={useAppRead<AdSpend>('/api/numbers/spend', company, '7')}/>;
 let screen = await render(<div className="gw"><Spend/></div>);
 await screen.getByRole('button', { name: 'Choose ad accounts' }).click();
 const account = await find<HTMLInputElement>('.ad-dlg input[type="checkbox"]');
 await press(account); await sent(writes, 1); keeps(account, 'an ad account, while the choice saves');
 await userEvent.keyboard(' '); await frames(); expect(account.checked, 'and it is not changed meanwhile').toBe(true);
 await writes[0].answer(502); keeps(account, 'and after it could not be saved');
 const keep = await find('.ad-dlg button[type="submit"]');
 await press(keep); await sent(writes, 2); keeps(keep, 'its Save, while it saves');
 await userEvent.keyboard('{Enter}'); await frames(); expect(writes, 'a second press sends nothing').toHaveLength(2);
 await screen.unmount();

 writes = held();
 screen = await render(<div className="gw"><SalesRuleDialog company={company} rule={{ sales: { filter: '[["state", "=", "sale"]]', date: 'date_order' }, leads: null }} saved={() => {}} closed={() => {}}/></div>);
 const filter = await find<HTMLTextAreaElement>('.ad-dlg textarea');
 await press(filter, '{Control>}{Enter}{/Control}'); await sent(writes, 1); keeps(filter, 'the sales filter, while Odoo counts by it');
 await writes[0].answer(200, { state: 'refused', part: 'sales', why: 'not_filter' }); keeps(filter, 'and after Odoo refused it');
 const first = await find<HTMLInputElement>('.ad-dlg input[type="radio"]:checked');
 await press(first); await sent(writes, 2); keeps(first, 'a choice of the rule, while it saves');
 await screen.unmount();

 writes = held(() => ({ state: 'read', partial: false, picked: 'p1', properties: [{ id: 'p1', name: 'Shop', account: 'Example' }] }));
 screen = await render(<div className="gw"><PropertyDialog company={company} saved={() => {}} closed={() => {}}/></div>);
 const property = await find<HTMLInputElement>('.ad-dlg input[type="radio"]');
 await press(property); await sent(writes, 1); keeps(property, 'the property, while it saves');
 await writes[0].answer(502); keeps(property, 'and after it could not be saved');
});

const carried = (name: string) => { const transfer = new DataTransfer(); transfer.items.add(new File(['bytes'], name)); return transfer.files; };
const choose = async (name: string) => {
 const input = await find<HTMLInputElement>('#im-file');
 await act(async () => { input.files = carried(name); input.dispatchEvent(new Event('change', { bubbles: true })); });
};

test('an Agent’s export and import, and a Conversation’s import, keep the keyboard on the button pressed', async () => {
 let writes = held();
 let screen = await render(<div className="gw"><ExportAgent company={company} agent={agent}/></div>);
 await screen.getByRole('button', { name: 'Export Writer' }).click();
 const download = await named('Download file');
 await press(download); await sent(writes, 1); keeps(download, 'the export, on its way');
 await writes[0].answer(503, { error: 'agentExportNoEngine' }); keeps(download, 'and after a refusal');
 await screen.unmount();

 writes = held();
 screen = await render(<div className="gw"><ImportAgent slug="pq" company={company}/></div>);
 await screen.getByRole('button', { name: 'Import an Agent' }).click();
 await choose('writer.tar.gz');
 const bring = await named('Import');
 await press(bring); await sent(writes, 1); keeps(bring, 'the import, on its way');
 await userEvent.keyboard('{Enter}'); await frames(); expect(writes, 'a second press sends nothing').toHaveLength(1);
 await writes[0].answer(409, { error: 'agentImportTaken' }); keeps(bring, 'and after a refusal');
 await press(bring); await sent(writes, 2);
 await writes[1].answer(200, { agent: { id: agent.id, name: 'Copy' } });
 // The button leaves with the form: the keyboard goes to the one drawn in its place.
 await expect.poll(() => document.activeElement?.hasAttribute('data-done')).toBe(true);
 await screen.unmount();

 writes = held();
 screen = await render(<div className="gw"><ImportFromApp slug="pq" company={company} agent={agent}/></div>);
 await screen.getByRole('button', { name: 'Continue from Claude Code or Codex' }).click();
 await choose('talk.jsonl');
 const take = await find('.import-dlg button[type="submit"]');
 await press(take); await sent(writes, 1); keeps(take, 'a Conversation, on its way in');
 await writes[0].answer(413); keeps(take, 'and after a refusal');
});

test('a hand-over’s way and Agent keep the keyboard while it is sent', async () => {
 const writes = held(() => ({ commands: [{ name: '/goal' }] }));
 await render(<HandOver slug="pq" company={company} agents={[{ id: 'mira', name: 'Mira', main: true }]}/>);
 await expect.poll(handOver).not.toBeNull();
 await act(async () => { handOver()!({ kind: 'node', words: 'Print the flyers', name: 'Opening', href: '/c/pq/work/whiteboards/1' }); });
 const way = await find('.hand-over__way');
 await press(way); await sent(writes, 1); keeps(way, 'the way pressed, while it is sent');
 await userEvent.keyboard('{Enter}'); await frames(); expect(writes, 'a second press sends nothing').toHaveLength(1);
 await writes[0].answer(502, { error: 'conversationHermesFailed' }); keeps(way, 'and after a refusal');
});
