import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { SidebarLive } from '@/app/sidebar-live';
import { ProjectsProvider, useProjects } from '@/app/projects';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/c/rs/home', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const visibility = (state: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); visibility('visible'); });

// A project another Member makes or changes shows in this person's sidebar without a reload (#1692): the sidebar's poll
// carries a mark of each Agent's projects, and the provider reads the projects again only when a mark it was told
// changed and differs from the one of what it drew.
type Engine = { name: string, mark: string };
function engine(first: Engine) {
 const state = { ...first, polled: first.mark };
 const reads = vi.fn(); const polls = vi.fn();
 vi.stubGlobal('fetch', async (url: string) => {
  // A poll is counted once its answer is read, so a test knows the sidebar has it.
  if (url.startsWith('/api/sidebar')) { const body = { agents: { reach: 'idle' }, projects: { reach: state.polled } }; return { ok: true, json: async () => { polls(); return body; } } as unknown as Response; }
  if (url.startsWith('/api/projects')) {
   reads();
   return new Response(JSON.stringify({ agents: [{ agent: 'reach', name: 'Reach', mark: state.mark,
    projects: [{ id: 'p1', name: state.name, folder: 'launch', color: 'indigo', hidden: false, active: false, conversations: [] }] }] }));
  }
  return new Response('{}', { status: 404 });
 });
 return { state, reads, polls };
}
function Names() {
 const projects = useProjects();
 return <ul>{projects?.read?.agents.flatMap(agent => agent.projects.map(project => <li key={project.id}>{project.name}</li>))}</ul>;
}
// A person's own act reads the projects at once (app/sidebar-projects.tsx calls `refresh` after each).
function Refresh() { const projects = useProjects(); return <button type="button" onClick={() => void projects?.refresh()}>Acted</button>; }
// One poll after another, each answered before the next is due.
async function polled(times: number, polls: ReturnType<typeof vi.fn>) {
 for (let poll = 0; poll < times; poll++) { const before = polls.mock.calls.length; await vi.advanceTimersByTimeAsync(5000); await vi.waitFor(() => expect(polls.mock.calls.length).toBe(before + 1)); await new Promise(drawn => requestAnimationFrame(drawn)); }
}
const sidebar = () => render(<>
 <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}>
  <ProjectsProvider company="co-1" slug="rs" person="p-1"><Names/><Refresh/></ProjectsProvider>
 </SidebarLive>
</>);

test('a project another Member renames shows on the next poll that carries its new mark, with one read', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { state, reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 const screen = await sidebar();
 await expect.element(screen.getByText('Launch')).toBeVisible();
 await polled(1, polls);
 expect(reads).toHaveBeenCalledTimes(1);
 // Another Member renames it: the server's read behind the poll brings the new mark.
 state.name = 'Spring launch'; state.mark = 'm2'; state.polled = 'm2';
 await polled(1, polls);
 await expect.element(screen.getByText('Spring launch')).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(2);
});

test('polls whose marks did not change read nothing', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 const screen = await sidebar();
 await expect.element(screen.getByText('Launch')).toBeVisible();
 await polled(6, polls);
 expect(reads).toHaveBeenCalledTimes(1);
});

test('a person\'s own act reads at once, and the poll\'s mark that catches up with it reads nothing again', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { state, reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 const screen = await sidebar();
 await expect.element(screen.getByText('Launch')).toBeVisible();
 await polled(1, polls);
 expect(reads).toHaveBeenCalledTimes(1);
 // The person renames it here: the provider reads at once, while the poll still carries the old mark.
 state.name = 'Mine'; state.mark = 'm2';
 await screen.getByRole('button', { name: 'Acted' }).click();
 await expect.element(screen.getByText('Mine')).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(2);
 await polled(1, polls);
 state.polled = 'm2';
 await polled(2, polls);
 expect(reads).toHaveBeenCalledTimes(2);
});

test('a tab in the background reads no projects until it shows', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 visibility('hidden');
 const screen = await sidebar();
 await vi.advanceTimersByTimeAsync(30000);
 expect(reads).not.toHaveBeenCalled();
 expect(polls).not.toHaveBeenCalled();
 visibility('visible');
 document.dispatchEvent(new Event('visibilitychange'));
 await expect.element(screen.getByText('Launch')).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(1);
});

test('a mark that changes while the first read is on its way, served before the change, reads the projects again once it lands', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { state, reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 const answered = globalThis.fetch;
 let land: () => void = () => {};
 const held = new Promise<void>(resolve => { land = resolve; });
 // The first read answers what the Engine held when it was asked, but only after a poll told of a later change.
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/projects') && reads.mock.calls.length === 0) { const first = await answered(url); await held; return first; }
  return answered(url);
 });
 const screen = await sidebar();
 await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1));
 state.name = 'Spring launch'; state.mark = 'm2'; state.polled = 'm2';
 await polled(1, polls);
 land();
 await expect.element(screen.getByText('Spring launch')).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(2);
});

test('a read for a changed mark that fails is tried again, sooner first, until it lands', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { state, reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 const answered = globalThis.fetch;
 let failing = 0;
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/projects') && failing > 0) { failing--; reads(); return new Response('{"error":"projectUnavailable"}', { status: 503 }); }
  return answered(url);
 });
 const screen = await sidebar();
 await expect.element(screen.getByText('Launch')).toBeVisible();
 await polled(1, polls);
 // The next try is set once the failed read's whole answer is in (#5020), not when it was asked: one more timer than now.
 const idle = vi.getTimerCount(); const retrySet = () => vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(idle));
 // Another Member renames it, and the first two reads for it fail; the polls keep bringing the same new mark.
 state.name = 'Spring launch'; state.mark = 'm2'; state.polled = 'm2'; failing = 2;
 await polled(1, polls);
 await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(2)); await retrySet();
 await vi.advanceTimersByTimeAsync(5000);
 await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(3)); await retrySet();
 await vi.advanceTimersByTimeAsync(10000);
 await expect.element(screen.getByText('Spring launch')).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(4);
 // Drawn, nothing more is read.
 await polled(2, polls);
 expect(reads).toHaveBeenCalledTimes(4);
});

test('a read asked first that lands last does not put the older list back', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { state, reads } = engine({ name: 'Launch', mark: 'm1' });
 const screen = await sidebar();
 await expect.element(screen.getByText('Launch')).toBeVisible();
 const answered = globalThis.fetch;
 let land: () => void = () => {};
 const held = new Promise<void>(resolve => { land = resolve; });
 // The next read answers the list as it is now ('Launch') but lands only after a later read answered the newer one.
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/projects') && reads.mock.calls.length === 1) { const older = await answered(url); await held; return older; }
  return answered(url);
 });
 await screen.getByRole('button', { name: 'Acted' }).click();
 await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
 state.name = 'Mine'; state.mark = 'm2';
 await screen.getByRole('button', { name: 'Acted' }).click();
 await expect.element(screen.getByText('Mine')).toBeVisible();
 land();
 await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(3));
 await new Promise(drawn => requestAnimationFrame(drawn));
 await expect.element(screen.getByText('Mine')).toBeVisible();
 expect(screen.container.textContent).not.toContain('Launch');
});

test('a changed mark that lands after the tab went into the background is read only once it shows', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { state, reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 const screen = await sidebar();
 await expect.element(screen.getByText('Launch')).toBeVisible();
 await polled(1, polls);
 // The poll is asked while the tab shows; its answer, with the new mark, lands once the tab is in the background.
 state.name = 'Spring launch'; state.mark = 'm2'; state.polled = 'm2';
 const answered = globalThis.fetch;
 vi.stubGlobal('fetch', async (url: string) => { const answer = await answered(url); if (url.startsWith('/api/sidebar')) visibility('hidden'); return answer; });
 await polled(1, polls);
 await vi.advanceTimersByTimeAsync(30000);
 expect(reads).toHaveBeenCalledTimes(1);
 visibility('visible');
 document.dispatchEvent(new Event('visibilitychange'));
 await expect.element(screen.getByText('Spring launch')).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(2);
});

test('a failed read stays pending when a later poll changes another Agent\'s mark to the one already drawn', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 // Two Agents: Reach's project another Member renames, Scout's the person changed themselves.
 const engine2 = { reach: { name: 'Launch', mark: 'm1' }, scout: { name: 'Scouting', mark: 's1' }, polled: { reach: 'm1', scout: 's1' } };
 const reads = vi.fn(); const polls = vi.fn();
 let failNext = false; let land: () => void = () => {};
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/sidebar')) { const body = { agents: { reach: 'idle', scout: 'idle' }, projects: { ...engine2.polled } }; return { ok: true, json: async () => { polls(); return body; } } as unknown as Response; }
  reads();
  if (failNext) { failNext = false; await new Promise<void>(resolve => { land = resolve; }); return new Response('{}', { status: 503 }); }
  return new Response(JSON.stringify({ agents: (['reach', 'scout'] as const).map(agent => ({ agent, name: agent, mark: engine2[agent].mark,
   projects: [{ id: `${agent}-1`, name: engine2[agent].name, folder: agent, color: null, hidden: false, active: false, conversations: [] }] })) }));
 });
 const screen = await sidebar();
 await expect.element(screen.getByText('Scouting')).toBeVisible();
 await polled(1, polls);
 // The person renames Scout's project: read at once, while the poll still tells Scout's old mark.
 engine2.scout = { name: 'Scouts', mark: 's2' };
 await screen.getByRole('button', { name: 'Acted' }).click();
 await expect.element(screen.getByText('Scouts')).toBeVisible();
 // Another Member renames Reach's: the poll tells it, and that read fails only after the next poll caught Scout up.
 engine2.reach = { name: 'Spring launch', mark: 'm2' }; engine2.polled = { reach: 'm2', scout: 's1' }; failNext = true;
 await polled(1, polls);
 await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(3));
 engine2.polled = { reach: 'm2', scout: 's2' };
 await polled(1, polls);
 land();
 await vi.advanceTimersByTimeAsync(5000);
 await expect.element(screen.getByText('Spring launch')).toBeVisible();
});

test('a retry that falls due while the tab is in the background waits until it shows', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { state, reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 const answered = globalThis.fetch;
 let failing = 0;
 vi.stubGlobal('fetch', async (url: string) => {
  if (url.startsWith('/api/projects') && failing > 0) { failing--; reads(); return new Response('{}', { status: 503 }); }
  return answered(url);
 });
 const screen = await sidebar();
 await expect.element(screen.getByText('Launch')).toBeVisible();
 await polled(1, polls);
 state.name = 'Spring launch'; state.mark = 'm2'; state.polled = 'm2'; failing = 1;
 await polled(1, polls);
 await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
 visibility('hidden');
 await vi.advanceTimersByTimeAsync(60000);
 expect(reads).toHaveBeenCalledTimes(2);
 visibility('visible');
 document.dispatchEvent(new Event('visibilitychange'));
 await expect.element(screen.getByText('Spring launch')).toBeVisible();
 expect(reads).toHaveBeenCalledTimes(3);
});

// #4468: an open page follows a changed Role (#4402), so the provider stays around the page of a reader whose Role has no
// projects and is switched off there: the page under it is the same page, not one drawn from nothing.
test('a Role lowered to Viewer takes the projects away and leaves the page under them as it was, and reads nothing', async () => {
 vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
 const { state, reads, polls } = engine({ name: 'Launch', mark: 'm1' });
 const as = (writer: boolean) => <SidebarLive person="p-1" company="co-1" agents={['reach']} states={{ reach: 'idle' }}>
  <ProjectsProvider company="co-1" slug="rs" person="p-1" on={writer}><Names/><input aria-label="Typed"/></ProjectsProvider>
 </SidebarLive>;
 const screen = await render(as(true));
 await expect.element(screen.getByText('Launch')).toBeVisible();
 await screen.getByRole('textbox', { name: 'Typed' }).fill('Half a sentence');
 await screen.rerender(as(false));
 await expect.element(screen.getByText('Launch')).not.toBeInTheDocument();
 await expect.element(screen.getByRole('textbox', { name: 'Typed' })).toHaveValue('Half a sentence');
 // A mark the poll changes reads nothing for a Viewer.
 state.mark = 'm2'; state.polled = 'm2';
 await polled(2, polls);
 expect(reads).toHaveBeenCalledTimes(1);
 // Raised again, the projects are read again as they are now.
 state.name = 'Spring launch';
 await screen.rerender(as(true));
 await expect.element(screen.getByText('Spring launch')).toBeVisible();
 await expect.element(screen.getByRole('textbox', { name: 'Typed' })).toHaveValue('Half a sentence');
});
