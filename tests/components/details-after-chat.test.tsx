import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page, userEvent } from 'vitest/browser';
import { renderToString } from 'react-dom/server';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { AgentDetails } from '@/app/agent-details';
import { useDetailsPanel } from '@/app/details-panel';
import type { AgentDetailsView } from '@/app/agent-details-server';
import { AgentRoutines } from '@/app/agent-routines';
import { AgentNeeds } from '@/app/agent-usage';
import { readRoutinesOf } from '@/app/agent-routines-read';
import { newChatRead, type ChatRead } from '@/app/details-after';
import '@/app/shell.css';
import { readsApart } from './reads-apart';

// #4510: the Agent's details beside a chat ask the Engine for a dozen parts. They come after the chat's own messages, only
// while the panel is open, and the two parts that show the Agent's Routines ask for them once.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs/team/ag-1', useParams: () => ({ slug: 'rs' }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));

const roots: Root[] = []; let asked: string[] = [];
beforeEach(() => { asked = []; document.cookie = 'gw-details=; path=/; max-age=0'; vi.stubGlobal('fetch', vi.fn(async (url: string) => { asked.push(String(url)); return Response.json({ routines: [] }); })); });
afterEach(() => { roots.splice(0).forEach(root => root.unmount()); document.querySelectorAll('[data-chat]').forEach(box => box.remove()); vi.unstubAllGlobals(); });
const routines = () => asked.filter(url => url.startsWith('/api/agent-routines')).length;
const mona = { id: 'ag-1', connection_id: 'c-1', name: 'Mona', main: true };
const view = { status: 'idle', tab: 'activity', tabs: { tasks: null, files: null, memory: null, log: null,
 activity: <><p data-activity>Latest</p><AgentNeeds company="co-1" agent="ag-1" slug="rs"/><AgentRoutines company="co-1" agent="ag-1" name="Mona" canManage canWrite/></> } } as unknown as AgentDetailsView;
function Chat({ chat }: { chat?: ChatRead }) {
 const panel = useDetailsPanel(mona.id);
 return <><button type="button" onClick={() => panel.toggle()}>Details</button><AgentDetails panel={panel} agent={mona} details={view} slug="rs" chat={chat}/></>;
}
const box = (html = '') => { const made = document.createElement('div'); made.dataset.chat = ''; made.className = 'gw'; made.innerHTML = html; document.body.append(made); return made; };
// The page as the server sends it, its tab drawn: this browser is no server, so its own render holds the tab back and the tab's
// part is drawn into its boundary here.
const served = (chat?: ChatRead) => renderToString(<Chat chat={chat}/>).replace(/<!--\$!-->[^]*?<!--\/\$-->/, () => `<!--$-->${renderToString(view.tabs.activity)}<!--/$-->`);
const opened = (chat?: ChatRead) => { const at = box(served(chat)); roots.push(hydrateRoot(at, <Chat chat={chat}/>)); return at; };
const reached = (chat?: ChatRead) => { const at = box(); const root = createRoot(at); roots.push(root); root.render(<Chat chat={chat}/>); return at; };
const pause = () => new Promise(done => setTimeout(done, 200));

test('on a page opened fresh the tab stands as the server drew it and asks for nothing until the chat has its messages', async () => {
 await page.viewport(1440, 900); const chat = newChatRead(); const at = opened(chat);
 await pause();
 expect(at.querySelector('[data-activity]')?.textContent, 'the server\'s copy stands').toBe('Latest');
 expect(asked, 'the chat has said nothing yet').toEqual([]);
 chat.done();
 await expect.poll(routines).toBe(1);
 await pause(); expect(routines(), 'the two parts that need the Routines asked once').toBe(1);
 expect(at.querySelectorAll('[data-activity]').length).toBe(1);
});

test('a chat reached inside the app draws the tab once it has its messages', async () => {
 await page.viewport(1440, 900); const chat = newChatRead(); const at = reached(chat);
 await pause(); expect(asked).toEqual([]);
 chat.done();
 await expect.poll(() => at.querySelector('[data-activity]')?.textContent).toBe('Latest');
 await expect.poll(routines).toBe(1);
});

test('a panel that is closed over the chat on a phone asks for nothing until it is opened', async () => {
 await page.viewport(390, 844); const chat = newChatRead(); const at = opened(chat);
 chat.done(); await pause();
 expect(asked).toEqual([]);
 expect(at.querySelector('#dp-panel')?.childElementCount, 'nothing in it stands as still loading').toBe(0);
 const details = page.getByRole('button', { name: 'Details', exact: true });
 await details.click();
 await expect.poll(routines).toBe(1);
 await userEvent.keyboard('{Escape}'); await details.click(); await pause();
 expect(routines(), 'closed and opened again it is as it was left').toBe(1);
});

test('a person who reaches for the panel is not made to wait for the chat', async () => {
 await page.viewport(1440, 900); const at = opened(newChatRead());
 await pause(); expect(asked).toEqual([]);
 at.querySelector('[data-activity]')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
 await expect.poll(routines).toBe(1);
});

test('a first read of the Routines still out is shared, and one asked after a change is always its own', async () => {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', readsApart(vi.fn(() => new Promise<Response>(done => { answers.push(done); }))));
 const first = readRoutinesOf('co-1', 'ag-9'), beside = readRoutinesOf('co-1', 'ag-9'), other = readRoutinesOf('co-1', 'ag-8');
 await expect.poll(() => answers.length, { message: 'one for the two, one for another Agent' }).toBe(2);
 const after = readRoutinesOf('co-1', 'ag-9', true);
 await expect.poll(() => answers.length, { message: 'one after the change, while the first is still out' }).toBe(3);
 answers.forEach((done, at) => done(Response.json({ routines: [{ id: `r-${at}` }] })));
 expect(await beside).toBe(await first);
 expect([await first, await other, await after].map(read => (read as { id: string }[])[0].id)).toEqual(['r-0', 'r-1', 'r-2']);
 void readRoutinesOf('co-1', 'ag-9'); await expect.poll(() => answers.length, { message: 'nothing is kept once it has answered' }).toBe(4);
});
