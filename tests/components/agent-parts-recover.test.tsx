import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { userEvent } from 'vitest/browser';
import type { ComponentProps } from 'react';
import { AgentWebhooks } from '@/app/agent-webhooks';
import { AgentQuickCommands } from '@/app/agent-quick-commands';
import { AgentRoutines } from '@/app/agent-routines';
import { ToastHost } from '@/app/toast';
import '@/app/shell.css';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/agents/ag-1', useSearchParams: () => new URLSearchParams(), useParams: () => ({ slug: 'rs' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { vi.unstubAllGlobals(); });

// #4222: the parts of an Agent's page when their reads and acts go wrong: a part that could not be read is read again by its
// button, one press makes one thing, and a lost answer says it may be done and shows the list as it is now.
const lost = async (): Promise<Response> => { throw new TypeError('Failed to fetch'); };
const answers = (get: () => Response | Promise<Response>, post: (body: Record<string, unknown>) => Response | Promise<Response> = lost) => {
 const posts: Record<string, unknown>[] = []; const reads = { count: 0 };
 vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => { if (init?.method === 'POST') { const body = JSON.parse(String(init.body)) as Record<string, unknown>; posts.push(body); return post(body); } reads.count += 1; return get(); }));
 return { posts, reads };
};
const hook = { name: 'new-lead', description: '', events: [], deliver: 'log', prompt: 'Add it to Triage', url: 'https://engine.test/webhooks/new-lead', enabled: true, secretSet: true };
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map(line => line.textContent).join(' ');

test('one press on Make the webhook makes one, and a lost answer says it may be done over the list read again', async () => {
 let items: typeof hook[] = []; let settle = (_: Response) => { void _; };
 const { posts } = answers(() => Response.json({ enabled: true, items }), () => new Promise<Response>(resolve => { settle = resolve; }));
 const screen = await render(<AgentWebhooks company="co-1" agent="ag-1" owner/>);
 await screen.getByRole('button', { name: 'Add a webhook' }).click();
 await userEvent.fill(screen.getByRole('textbox', { name: 'Name' }), 'new-lead');
 await userEvent.fill(screen.getByRole('textbox', { name: 'What it should do with the event' }), 'Add it to Triage');
 const make = screen.getByRole('button', { name: 'Make the webhook' }).element() as HTMLButtonElement;
 make.click(); make.click();
 await expect.poll(() => posts.length).toBe(1);
 items = [hook]; settle(Response.json({ ok: true, item: hook, secret: 'whsec_1' }));
 await expect.element(screen.getByText('whsec_1')).toBeVisible();
 expect(posts).toHaveLength(1);
 // The network goes: a press says so, where it said nothing.
 answers(() => Response.json({ enabled: true, items: [{ ...hook, enabled: false }] }));
 await screen.getByRole('button', { name: 'Turn off' }).click();
 await expect.poll(alerts).toContain('this may be done');
 await expect.element(screen.getByRole('button', { name: 'Turn on' })).toBeEnabled();
});

test('quick commands that could not be read have Try again, which reads them', async () => {
 answers(() => Response.json({ error: 'quickCommandsFailed' }, { status: 502 }));
 const screen = await render(<AgentQuickCommands company="co-1" agent="ag-1" owner={false}/>);
 await expect.poll(alerts).toContain('could not be read now');
 answers(() => Response.json({ commands: [{ name: 'recap', target: '/plan recap' }] }));
 await screen.getByRole('button', { name: 'Try again' }).click();
 await expect.element(screen.getByText('/recap')).toBeVisible();
});

test('Routines that could not be read have Try again; one whose answer was lost says it may be made and reads the list again', async () => {
 let down = true;
 const { posts, reads } = answers(() => down ? Response.json({ error: 'routineFailed' }, { status: 502 }) : Response.json({ routines: [] }));
 const screen = await render(<><ToastHost/><AgentRoutines company="co-1" agent="ag-1" name="Lead" canManage canWrite/></>);
 await expect.poll(alerts).toContain('This agent’s routines can’t be read right now.');
 down = false;
 await screen.getByRole('button', { name: 'Try again' }).click();
 await screen.getByRole('button', { name: 'Add', exact: true }).click();
 await userEvent.fill(screen.getByRole('textbox'), 'Every day at 9am write the summary');
 const before = reads.count;
 await userEvent.keyboard('{Enter}');
 await expect.poll(alerts).toContain('No answer came, so this may be done.');
 expect(posts).toHaveLength(1);
 await expect.poll(() => reads.count).toBe(before + 1);
});

test('Routines that can never be read there, answered 404, say so with no Try again, where a failed read keeps it', async () => {
 answers(() => Response.json({ error: 'routineNotFound' }, { status: 404 }));
 const shared = await render(<AgentRoutines company="co-1" agent="ag-1" name="Lead" canManage canWrite/>);
 await expect.poll(alerts).toContain('This agent’s routines can’t be read right now.');
 expect(shared.getByRole('button', { name: 'Try again' }).elements()).toHaveLength(0);
 await shared.unmount();
 answers(() => Response.json({ error: 'routineFailed' }, { status: 502 }));
 const failed = await render(<AgentRoutines company="co-1" agent="ag-1" name="Lead" canManage canWrite/>);
 await expect.element(failed.getByRole('button', { name: 'Try again' })).toBeVisible();
});
