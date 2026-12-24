import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { CardWindow } from '@/app/card-window';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { CompanyCard } from '@/lib/company-card.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/card-window.css';

// #4210: an Agent or a Business line chosen in the Task window shows at once, and gives way to what the Task has: once the
// choice is saved, a read asked after it is believed, though someone else chose again before that read.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/work/kanban' }));
class Socket extends EventTarget { readyState = 0; close() { this.readyState = 3; } }
afterEach(() => { vi.unstubAllGlobals(); });

const company = '10000000-0000-0000-0000-000000000001';
const agents = [{ id: 'a1', name: 'Ads' }, { id: 'a2', name: 'Seo' }, { id: 'a3', name: 'Nour' }];
const lines = [{ slug: 'excel', name: 'Excel course' }, { slug: 'dubai', name: 'Dubai' }];
const lineOf = (n: number) => ({ kind: 'line', ...lines[n] }) as CompanyCard['line'];
const card = { id: 't_0a4c0001', title: 'Meta Ads', column: 'todo', archived: false, symbol: null, agent: agents[0], question: null, limit: null, line: lineOf(0), madeBy: null,
 createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
 modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [], review: null, activity: [], runs: [], files: [] } as unknown as CompanyCard;

/** The window over a Task whose writes the test answers, and whose reads say what `now` is when they are asked. */
async function open() {
 const task = { now: card, save: () => {} };
 vi.stubGlobal('WebSocket', Socket);
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method === 'PATCH') { await new Promise<void>(done => { task.save = done; }); return Response.json({}); }
  if (url.startsWith('/api/board/cards?')) return Response.json({ agents });
  return url.startsWith('/api/board/card?') ? Response.json({ card: task.now }) : Response.json({});
 });
 const screen = await render(<><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  <CardWindow company={company} id={card.id} me="p1" seen={null} writer lines={lines} cardHref={id => `#${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
 </div></LooksProvider></>);
 await expect.poll(() => screen.container.querySelector('#cw-asg')?.textContent).toBe('Ads');
 return { screen, task, shown: (id: string) => screen.container.querySelector(id)?.textContent };
}

test('an Agent chosen shows at once, and the one someone else gives the Task before the next read shows after it (#4210)', async () => {
 const { screen, task, shown } = await open();
 screen.container.querySelector<HTMLElement>('#cw-asg')!.click();
 await screen.getByRole('menuitemradio', { name: /Seo/ }).click();
 expect(shown('#cw-asg'), 'before the save is answered').toBe('Seo');
 // Saved, and given to Nour by someone else before this window reads the Task again.
 task.now = { ...card, agent: agents[2] };
 task.save();
 await expect.poll(() => shown('#cw-asg')).toBe('Nour');
});

test('a Business line chosen gives way to the one someone else moved the Task to before the next read (#4210)', async () => {
 const { screen, task, shown } = await open();
 await expect.poll(() => shown('#cw-line')).toBe('Excel course');
 screen.container.querySelector<HTMLElement>('#cw-line')!.click();
 await screen.getByRole('menuitemradio', { name: 'Dubai' }).click();
 expect(shown('#cw-line')).toBe('Dubai');
 task.now = { ...card, line: { kind: 'whole' } as CompanyCard['line'] };
 task.save();
 await expect.poll(() => shown('#cw-line')).not.toBe('Dubai');
});
