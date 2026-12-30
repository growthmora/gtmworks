import { afterEach, expect, test, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { ExportAgent, ImportAgent } from '@/app/agent-copy';
import { CompanyHere } from '@/app/company-here';
import '@/app/tokens.css';
import '@/app/shell.css';

// #3998: the export dialog says what travels and what does not before it downloads anything; the import dialog takes an
// Agent file and, once imported, says the new Agent starts with no connected App and no active Routine and links to its
// Tools and Routines tabs. Errors the server names are said under the field.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/app/toast', () => ({ toast }));
const company = '10000000-0000-0000-0000-000000000001';
const agent = { id: '3b000000-0000-0000-0000-000000000011', name: 'Writer' };
const carried = (name: string) => {
 const transfer = new DataTransfer();
 transfer.items.add(new File(['file bytes'], name, { type: 'application/gzip' }));
 return transfer.files;
};
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); toast.mockReset(); });

test('the export dialog says what travels and what does not, and only then sends the export and saves the file', async () => {
 await page.viewport(1440, 900);
 const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:agent-file');
 const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
 let saved = '';
 const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved = this.download; });
 let answer!: (response: Response) => void;
 const fetchSpy = vi.spyOn(window, 'fetch').mockImplementation(() => new Promise<Response>(resolve => { answer = resolve; }));
 const screen = await render(<div className="gw"><ExportAgent company={company} agent={agent}/></div>);
 await screen.getByRole('button', { name: 'Export Writer' }).click();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
 await expect.element(screen.getByText('Travels: instructions, own Skills and settings.')).toBeVisible();
 await expect.element(screen.getByText('Not included: keys, sign-ins, conversations, memory, files, Company knowledge, people, Apps and Routines.')).toBeVisible();
 expect(fetchSpy).not.toHaveBeenCalled();
 await screen.getByRole('button', { name: 'Download file' }).click();
 await expect.poll(() => fetchSpy.mock.calls.length).toBe(1);
 expect(fetchSpy.mock.calls[0][0]).toBe('/api/agent-export');
 expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({ company, agent: agent.id });
 await act(async () => { answer(new Response(new Blob(['bytes'], { type: 'application/gzip' }), { status: 200, headers: { 'Content-Disposition': "attachment; filename*=UTF-8''Writer.tar.gz" } })); });
 await expect.poll(() => saved).toBe('Writer.tar.gz');
 expect(create).toHaveBeenCalled();
 expect(revoke).toHaveBeenCalled();
 expect(toast).toHaveBeenCalledWith('Exported Writer.', { icon: 'download' });
 expect(click).toHaveBeenCalled();
});

test('the import dialog chooses an Agent file, says the new Agent starts with no connected App or Routine, and links to where to connect them', async () => {
 await page.viewport(390, 844);
 const fetchSpy = vi.spyOn(window, 'fetch').mockResolvedValue(new Response(JSON.stringify({ agent: { id: '4c000000-0000-0000-0000-000000000022', name: 'Copy' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
 const screen = await render(<div className="gw"><ImportAgent slug="pq-learning" company={company}/></div>);
 await screen.getByRole('button', { name: 'Import an Agent' }).click();
 await expect.element(screen.getByRole('dialog')).toBeVisible();
 await expect.element(screen.getByText(/The Agent starts with no Apps and no Routines\./)).toBeVisible();
 const input = document.querySelector<HTMLInputElement>('#im-file')!;
 await act(async () => { input.files = carried('writer.tar.gz'); input.dispatchEvent(new Event('change', { bubbles: true })); });
 await screen.getByRole('button', { name: 'Import', exact: true }).click();
 await expect.poll(() => fetchSpy.mock.calls.length).toBe(1);
 expect(fetchSpy.mock.calls[0][0]).toBe('/api/agent-import');
 const form = fetchSpy.mock.calls[0][1]?.body as FormData;
 expect(form.get('company')).toBe(company);
 expect((form.get('file') as File).name).toBe('writer.tar.gz');
 await expect.element(screen.getByText('Imported Copy.')).toBeVisible();
 await expect.element(screen.getByText(/Copy starts with no Apps and no Routines\./)).toBeVisible();
 await expect.element(screen.getByRole('link', { name: 'Connect its Apps' })).toHaveAttribute('href', '/c/pq-learning/agents/4c000000-0000-0000-0000-000000000022/tools');
 await expect.element(screen.getByRole('link', { name: 'Add its Routines' })).toHaveAttribute('href', '/c/pq-learning/agents/4c000000-0000-0000-0000-000000000022/routines');
});

test('an export refusal and an import refusal are said under the dialog', async () => {
 await page.viewport(1440, 900);
 vi.spyOn(window, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: 'agentExportNoEngine' }), { status: 503, headers: { 'Content-Type': 'application/json' } }));
 const exported = await render(<div className="gw"><ExportAgent company={company} agent={agent}/></div>);
 await exported.getByRole('button', { name: 'Export Writer' }).click();
 await exported.getByRole('button', { name: 'Download file' }).click();
 await expect.element(exported.getByRole('alert')).toHaveTextContent('This Company has no agent engine yet, so nothing was exported.');
 await exported.unmount();
 vi.spyOn(window, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: 'agentImportTaken' }), { status: 409, headers: { 'Content-Type': 'application/json' } }));
 const imported = await render(<div className="gw"><ImportAgent slug="pq-learning" company={company}/></div>);
 await imported.getByRole('button', { name: 'Import an Agent' }).click();
 const input = document.querySelector<HTMLInputElement>('#im-file')!;
 await act(async () => { input.files = carried('writer.tar.gz'); input.dispatchEvent(new Event('change', { bubbles: true })); });
 await imported.getByRole('button', { name: 'Import', exact: true }).click();
 await expect.element(imported.getByRole('alert')).toHaveTextContent('An Agent already has this name. Nothing was changed.');
});

// #5463: a person in more than one Company is told which one the Agent goes to; in one, the box reads as before.
test('the import dialog names the Company the Agent goes to, only for a person in more than one', async () => {
 await page.viewport(1440, 900);
 for (const [name, heading] of [[null, 'Import an Agent'], ['P&Q Consultations', 'Import an Agent into P&Q Consultations'], ['Société Hope', 'Import an Agent into Société Hope']] as const) {
  const screen = await render(<CompanyHere name={name}><div className="gw"><ImportAgent slug="pq-learning" company={company}/></div></CompanyHere>);
  await screen.getByRole('button', { name: 'Import an Agent' }).click();
  await expect.element(screen.getByRole('dialog', { name: heading, exact: true })).toBeVisible();
  await screen.unmount();
 }
});
