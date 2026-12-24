import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import RecentChats from '@/app/recent-chats';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { ConversationLabelsProvider } from '@/app/conversation-labels';
import '@/app/globals.css';

// #4231: labels that could not be read are never told as none, and an act whose answer was lost is judged by the labels.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({ archive: vi.fn(), confirm: null }) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: vi.fn(), dialog: null }) }));
vi.mock('@/app/conversation-archive-actions', () => ({ markConversations: vi.fn(async () => ({ state: 'refused' })) }));
afterEach(() => { vi.unstubAllGlobals(); });

type Labels = { labels: { id: string; name: string; color: string }[]; marks: Record<string, string[]> };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Act = { act: string; id?: string; name?: string; color?: string };
// `read` and `act` answer the labels' route; every other route is not there.
const answering = (read: () => Response, act: (body: Act) => Response | Promise<Response> = () => json({}, 500)) => vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) =>
 !String(url).startsWith('/api/conversation-labels') ? json({}, 404) : init?.method === 'POST' ? act(JSON.parse(String(init.body)) as Act) : read()));
const now = new Date().toISOString();
const show = (conversations: Record<string, unknown> = {}) => render(<div className="gw"><SidebarViewProvider company="co-1" person="p-1" initial={{ known: true, view: { conversations }, revision: 1 }} agents={[]} drawn={['conversations']}>
 <ConversationLabelsProvider company="co-1" person="p-1"><RecentChats person="p-1" slug="rs" company="co-1" chats={[{ id: 'one', title: 'First plan', at: now }, { id: 'two', title: 'Second plan', at: now }]}/></ConversationLabelsProvider>
</SidebarViewProvider></div>);
const opened = async (screen: Awaited<ReturnType<typeof show>>) => {
 await userEvent.click(screen.getByRole('button', { name: 'More: First plan' }));
 await userEvent.click(screen.getByRole('menuitem', { name: 'Labels…' }));
 return screen.getByRole('dialog', { name: 'Labels' });
};
const client = { id: 'l1', name: 'Client', color: 'jade' };

test('labels that could not be read say so with Try again, and hide no Conversation of a list filtered and grouped by them', async () => {
 let down = true;
 answering(() => down ? json({ error: 'conversationLabelUnavailable' }, 503) : json({ labels: [client], marks: { one: ['l1'] } } satisfies Labels));
 const screen = await show({ group: 'label', labels: ['l1'] });
 await expect.poll(() => screen.container.querySelectorAll('.thread-row').length).toBe(2);
 expect(screen.container.textContent).not.toContain('No label');
 const dialog = await opened(screen);
 await expect.element(dialog.getByText(/Your labels couldn’t be read/)).toBeVisible();
 expect(screen.container.textContent).not.toContain('No labels yet');
 down = false;
 await userEvent.click(dialog.getByRole('button', { name: 'Try again' }));
 await expect.element(dialog.getByRole('checkbox', { name: 'Client' })).toBeChecked();
 // The filter is back with the labels it names.
 await expect.poll(() => screen.container.querySelectorAll('.thread-row').length).toBe(1);
});

test('labels that could not be read are read again by themselves', async () => {
 let reads = 0;
 answering(() => reads++ === 0 ? json({}, 503) : json({ labels: [client], marks: { one: ['l1'] } } satisfies Labels));
 const screen = await show();
 await expect.poll(() => screen.container.querySelector('.thread-label-mark')?.getAttribute('aria-label'), { timeout: 5000 }).toBe('Client');
});

test('a label whose answer was lost is there once, and says nothing failed', async () => {
 const state: Labels = { labels: [], marks: {} }; const made = vi.fn();
 answering(() => json(state), body => { made(); state.labels.push({ id: 'l1', name: body.name!, color: body.color! }); throw new TypeError('Failed to fetch'); });
 const screen = await show();
 const dialog = await opened(screen);
 await dialog.getByRole('textbox', { name: 'New label' }).fill('Client');
 await userEvent.click(dialog.getByRole('button', { name: 'Make label' }));
 await expect.element(dialog.getByRole('checkbox', { name: 'Client' })).toBeVisible();
 await expect.element(dialog.getByRole('textbox', { name: 'New label' })).toHaveValue('');
 await expect.element(dialog.getByRole('alert')).not.toBeInTheDocument();
 expect(made).toHaveBeenCalledTimes(1);
});

test('a label whose answer was lost, and that cannot be read either, says it may have saved', async () => {
 let down = false; let saved = false;
 answering(() => down ? json({}, 503) : json({ labels: saved ? [client] : [], marks: {} }), () => { down = true; throw new TypeError('Failed to fetch'); });
 const screen = await show();
 const dialog = await opened(screen);
 await dialog.getByRole('textbox', { name: 'New label' }).fill('Client');
 await userEvent.click(dialog.getByRole('button', { name: 'Make label' }));
 await expect.element(dialog.getByText('The answer was lost, so the label may have saved. Close this and look again before you repeat it.')).toBeVisible();
 // They are read again by themselves, so the dialog comes to say which.
 down = false; saved = true;
 await expect.element(dialog.getByRole('checkbox', { name: 'Client' }), { timeout: 6000 }).toBeVisible();
});

test('a new name that did not save stays in its field, and Enter saves it', async () => {
 const state: Labels = { labels: [{ ...client }], marks: {} }; let tries = 0;
 answering(() => json(state), body => { if (tries++ === 0) return json({ error: 'conversationLabelUnavailable' }, 503); state.labels[0].name = body.name!; return json(state); });
 const screen = await show();
 const dialog = await opened(screen);
 await userEvent.click(dialog.getByRole('button', { name: 'Rename Client' }));
 const field = dialog.getByRole('textbox', { name: 'Label name' });
 await field.fill('Customer');
 await userEvent.keyboard('{Enter}');
 await expect.element(dialog.getByText('The label didn’t save. Try again.')).toBeVisible();
 await expect.element(field).toHaveValue('Customer');
 await userEvent.click(field);
 await userEvent.keyboard('{Enter}');
 await expect.element(dialog.getByRole('checkbox', { name: 'Customer' })).toBeVisible();
});

test('a label deleted on the person\'s other device leaves this list when it is pressed, and deleting it here is done', async () => {
 const both: Labels = { labels: [client, { id: 'l2', name: 'Urgent', color: 'rose' }], marks: {} }; let state = both;
 answering(() => json(state), () => json({ error: 'conversationLabelRefused' }, 404));
 const dialog = await opened(await show());
 await expect.element(dialog.getByRole('checkbox', { name: 'Client' })).toBeVisible();
 state = { labels: [both.labels[1]], marks: {} };
 await userEvent.click(dialog.getByRole('checkbox', { name: 'Client' }));
 await expect.element(dialog.getByRole('alert')).toHaveTextContent('The label didn’t save. Try again.');
 await expect.element(dialog.getByRole('checkbox', { name: 'Client' })).not.toBeInTheDocument();
 state = { labels: [], marks: {} };
 await userEvent.click(dialog.getByRole('button', { name: 'Delete Urgent' }));
 await userEvent.click(dialog.getByRole('button', { name: 'Delete label' }));
 await expect.element(dialog.getByText(/No labels yet/)).toBeVisible();
 await expect.element(dialog.getByRole('alert')).not.toBeInTheDocument();
});

test('a person back at a window left open sees the labels they made meanwhile on another device', async () => {
 let state: Labels = { labels: [], marks: {} };
 answering(() => json(state));
 const dialog = await opened(await show());
 await expect.element(dialog.getByText(/No labels yet/)).toBeVisible();
 state = { labels: [client], marks: { one: ['l1'] } };
 const later = Date.now() + 60_000; const clock = vi.spyOn(Date, 'now').mockImplementation(() => later);
 try { window.dispatchEvent(new Event('focus')); } finally { clock.mockRestore(); }
 await expect.element(dialog.getByRole('checkbox', { name: 'Client' })).toBeChecked();
});
