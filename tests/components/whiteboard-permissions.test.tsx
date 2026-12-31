import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { AgentPermissionsPart, useBoardPermissions } from '@/app/whiteboard-permissions';
import type { BoardChoices, BoardPermission } from '@/lib/whiteboard-permissions.mjs';
import '@/app/shell.css';

// #5427 (ADR 0100): the whiteboards an Agent's Routines may use, in its "Standing permissions": what each state of a Routine says and offers,
// to the giver, to another Administrator and to a reader; what stands in the form's place when there is nothing to pick; and a refusal in its
// own words. Giving one, the phone and the bell are whiteboard-permissions.spec.ts's.
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/acme/agents/ag-1/tools' }));
afterEach(() => { vi.unstubAllGlobals(); });
const print = 'a'.repeat(64);
const permission = (more: Partial<BoardPermission> = {}): BoardPermission => ({ id: 'p-1', writes: true, given_by: 'Omar', given_at: '2026-06-10T10:05:00Z', last_used_at: null, mine: true, shared: false, board: 'b-1', title: 'Year plan', words: 'Each Sunday', routines: [{ id: 'aaaaaa', name: 'Weekly look', state: 'holds' }], ...more });
const choices = (more: Partial<BoardChoices> = {}): BoardChoices => ({ boards: [{ id: 'b-2', title: '', shared: true }], readers: ['Omar', 'Žofie'], routines: [{ id: 'aaaaaa', name: 'Weekly look', print }], ...more });
const answering = (permissions: BoardPermission[], { offered = choices(), adds = true, post = [200, {}] as [number, object] } = {}) => {
 const sent: unknown[] = [];
 vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
  if (options?.method === 'POST') { sent.push(JSON.parse(String(options.body))); return new Response(JSON.stringify(post[1]), { status: post[0] }); }
  if (!String(url).includes('/whiteboard')) return new Response(JSON.stringify({ permissions: [] }), { status: 200 });
  return new Response(JSON.stringify({ state: 'found', adds, permissions, ...String(url).includes('choices=1') ? { choices: offered } : {} }), { status: 200 });
 }));
 return sent;
};
const place = { company: 'co-1', slug: 'acme', agent: 'ag-1', name: 'Nora' };
function Section({ owner = true, adds = true }) { return <div className="gw">{useBoardPermissions({ ...place, owner, adds })}</div>; }
const said = () => document.querySelector('.bp')?.textContent ?? '';

test('a row says the board, what may be done, the Routine, the words, who gave it and that it is not used yet; the giver may take it back', async () => {
 const sent = answering([permission()]); const page = await render(<Section/>);
 await expect.element(page.getByRole('link', { name: /Whiteboard: .*Year plan/ })).toHaveAttribute('href', '/c/acme/work/whiteboards/b-1');
 for (const words of ['Read and write', 'In the Routine', 'Weekly look', 'When to act:', 'Each Sunday', 'Not used yet']) expect(said()).toContain(words);
 expect(said()).not.toContain('Changed since');
 await page.getByRole('button', { name: 'Take back: Year plan' }).click();
 await expect.poll(() => sent).toEqual([{ company: 'co-1', agent: 'ag-1', action: 'take back', permission: 'p-1' }]);
});

test('a Routine that changed says so; the giver allows it again as it is now, another Administrator only takes it back, a reader does neither', async () => {
 const changed = [{ id: 'aaaaaa', name: 'Weekly look', state: 'changed' as const, print }];
 const sent = answering([permission({ routines: changed })], { post: [409, { error: 'permissionRoutineMoved' }] }); const page = await render(<Section/>);
 await expect.element(page.getByText('Changed since you allowed it')).toBeVisible(); await page.getByRole('button', { name: 'Allow again: Weekly look' }).click();
 await expect.poll(() => sent).toEqual([{ company: 'co-1', agent: 'ag-1', action: 'again', permission: 'p-1', routine: { id: 'aaaaaa', print } }]);
 await expect.element(page.getByRole('alert')).toHaveTextContent('A Routine changed while you were here. Look at it, then try again.'); await page.unmount();
 answering([permission({ mine: false, routines: [{ id: 'aaaaaa', name: 'Weekly look', state: 'changed' }] })]); const other = await render(<Section/>);
 await expect.element(other.getByText(/Changed since .*Omar.* allowed it/)).toBeVisible(); expect(document.querySelectorAll('.bp-changed button')).toHaveLength(0); expect(document.querySelectorAll('.bp-take')).toHaveLength(1); await other.unmount();
 answering([permission({ mine: false, board: null, title: null, words: null })], { adds: true }); const reader = await render(<Section owner={false}/>);
 await expect.element(reader.getByText(/A private whiteboard of .*Omar/)).toBeVisible(); expect(document.querySelectorAll('.bp button')).toHaveLength(0);
});

test('a Routine that is deleted, or that the Engine did not name, says so and the permission can still be taken back', async () => {
 answering([permission({ routines: [{ id: 'aaaaaa', name: null, state: 'gone' }, { id: 'bbbbbb', name: null, state: 'unread' }] })]); const page = await render(<Section/>);
 await expect.element(page.getByText('A Routine that is deleted now')).toBeVisible(); expect(said()).toContain('A Routine whose name cannot be read now');
 await expect.element(page.getByRole('button', { name: 'Take back: Year plan' })).toBeEnabled();
});

test('with no Routine the form says to make one first; with no board, or an Engine that did not answer, it says that', async () => {
 for (const [offered, words] of [[{ routines: [] }, /Nora.* has no Routine yet\. Make one first/], [{ boards: [] }, /There is no whiteboard to give/], [{ routines: null }, /The Routines could not be read/]] as const) {
  answering([], { offered: choices(offered as Partial<BoardChoices>) }); const page = await render(<Section/>);
  await page.getByRole('button', { name: 'Add a whiteboard' }).click(); await expect.element(page.getByText(words)).toBeVisible(); expect(document.querySelector('.bp-form button[type=submit]')).toBeNull(); await page.unmount();
 }
 answering([], { offered: choices({ routines: [] }) }); const page = await render(<Section/>); await page.getByRole('button', { name: 'Add a whiteboard' }).click();
 await expect.element(page.getByRole('link', { name: 'Open its Routines' })).toHaveAttribute('href', '/c/acme/agents/ag-1/routines');
});

test('the form takes the focus as it opens, and Cancel gives it back to Add a whiteboard', async () => {
 answering([]); const page = await render(<Section/>); const add = page.getByRole('button', { name: 'Add a whiteboard' });
 (await vi.waitFor(() => add.element() as HTMLElement)).focus(); await userEvent.keyboard('{Enter}');
 await expect.element(page.getByRole('combobox', { name: 'Whiteboard' })).toHaveFocus();
 (page.getByRole('button', { name: 'Cancel' }).element() as HTMLElement).focus(); await userEvent.keyboard('{Enter}');
 await expect.element(add).toHaveFocus();
});

test('it is offered to nobody but an Administrator, and not for an Agent with no profile of its own; the details panel shows rows alone', async () => {
 answering([], { adds: false }); const shared = await render(<Section/>); await new Promise(done => setTimeout(done, 100)); expect(document.querySelector('.bp')).toBeNull(); await shared.unmount();
 answering([]); const reader = await render(<Section owner={false}/>); await new Promise(done => setTimeout(done, 100)); expect(document.querySelector('.bp')).toBeNull(); await reader.unmount();
 const details = await render(<div className="gw"><AgentPermissionsPart {...place} owner canRevoke/></div>); await new Promise(done => setTimeout(done, 100)); expect(document.querySelector('.sp')).toBeNull(); await details.unmount();
 answering([permission()]); const rows = await render(<div className="gw"><AgentPermissionsPart {...place} owner canRevoke/></div>);
 await expect.element(rows.getByRole('region', { name: 'Standing permissions' })).toBeVisible(); expect(document.querySelectorAll('.bp-row')).toHaveLength(1); expect(document.querySelectorAll('.bp-add')).toHaveLength(0);
});
