import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { SidebarViewProvider, agentChoices, useSidebarView } from '@/app/sidebar-view';
import { LanguageProvider } from '@/lib/i18n-client';
import { sidebarSections, sidebarView } from '@/lib/sidebar.mjs';

// #3489: two browsers of one person never put back each other's older choices. Each save names the revision its view
// was built on; one answered that another browser kept a view since (409, with that view) makes its change again on it
// and saves once more, so both browsers' choices are kept together.
const company = 'c3489000-0000-4000-8000-000000000001', person = 'a3489000-0000-4000-8000-000000000001';

function Probe() {
 const { view, change, reset } = useSidebarView();
 return <>
  <output data-view={JSON.stringify(view)}/>
  <button type="button" onClick={() => change(was => ({ ...was, conversations: { ...was.conversations, group: 'agent' } }))}>group</button>
  <button type="button" onClick={reset}>reset</button>
  {agentChoices([{ id: 'mira', name: 'Mira' }], view.conversations.agents, make => change(was => ({ ...was, conversations: { ...was.conversations, agents: make(was.conversations.agents) } })))
   .map(choice => <button key={choice.key} type="button" onClick={choice.run}>{choice.label}</button>)}
 </>;
}
const drawn = () => JSON.parse(document.querySelector('output')?.getAttribute('data-view') ?? 'null');
const draw = (initial: { known: boolean, view: unknown, revision: number }) => render(<LanguageProvider language="en">
 <SidebarViewProvider company={company} person={person} initial={initial} agents={[]} drawn={sidebarSections}><Probe/></SidebarViewProvider>
</LanguageProvider>);

/** The route as another browser left it: `kept` is the view and revision kept now; each save is recorded. */
function route(kept: { view: unknown, revision: number }) {
 const saves: { view: unknown, revision: number }[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method !== 'PUT') return Response.json(kept);
  const body = JSON.parse(String(init.body));
  saves.push({ view: body.view, revision: body.revision });
  if (body.revision !== kept.revision) return Response.json({ error: 'sidebarViewChanged', ...kept }, { status: 409 });
  kept = { view: body.view ?? {}, revision: kept.revision + 1 };
  return Response.json({ view: sidebarView(body.view), revision: kept.revision });
 });
 return { saves, kept: () => kept };
}
afterEach(() => { vi.unstubAllGlobals(); });

test('a change over a view another browser kept since is made again on that view and kept with it (#3489)', async () => {
 // This browser read the default at revision 0; the other has since kept its Conversations sorted by name.
 const server = route({ view: sidebarView({ conversations: { sort: 'name' } }), revision: 1 });
 const screen = await draw({ known: true, view: null, revision: 0 });
 await screen.getByRole('button', { name: 'group' }).click();
 await expect.poll(() => server.saves.length).toBe(2);
 expect(server.saves[0]).toEqual({ view: sidebarView({ conversations: { group: 'agent' } }), revision: 0 });
 expect(server.saves[1]).toEqual({ view: sidebarView({ conversations: { sort: 'name', group: 'agent' } }), revision: 1 });
 expect(server.kept()).toEqual({ view: sidebarView({ conversations: { sort: 'name', group: 'agent' } }), revision: 2 });
 await expect.poll(() => drawn()?.conversations).toEqual(sidebarView({ conversations: { sort: 'name', group: 'agent' } }).conversations);
 // The next change names the revision this one was kept at.
 await screen.getByRole('button', { name: 'group' }).click();
 await expect.poll(() => server.saves.length).toBe(3);
 expect(server.saves[2].revision).toBe(2);
});

test('a Reset view over a view another browser kept since stays a Reset view (#3489)', async () => {
 const server = route({ view: sidebarView({ conversations: { sort: 'name' } }), revision: 4 });
 const screen = await draw({ known: true, view: { conversations: { sort: 'created' } }, revision: 3 });
 await screen.getByRole('button', { name: 'reset' }).click();
 await expect.poll(() => server.saves.length).toBe(2);
 expect(server.saves).toEqual([{ view: null, revision: 3 }, { view: null, revision: 4 }]);
 expect(server.kept()).toEqual({ view: {}, revision: 5 });
 await expect.poll(() => drawn()).toEqual(sidebarView(null));
});

test('a view the Shell could not read is read with its revision before a change is kept on it (#3489)', async () => {
 const server = route({ view: sidebarView({ conversations: { sort: 'name' } }), revision: 7 });
 const screen = await draw({ known: false, view: null, revision: 0 });
 await screen.getByRole('button', { name: 'group' }).click();
 await expect.poll(() => server.saves.length).toBe(1);
 expect(server.saves[0]).toEqual({ view: sidebarView({ conversations: { sort: 'name', group: 'agent' } }), revision: 7 });
});

test('a save still refused after its retries reads the kept view again before the next change is sent (#3489)', async () => {
 // Another browser keeps a view on every save of this one: the revision this one names is always one behind.
 let kept = { view: sidebarView({ conversations: { sort: 'name' } }) as unknown, revision: 1 };
 const saves: number[] = []; let reads = 0;
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method !== 'PUT') { reads++; return Response.json(kept); }
  const body = JSON.parse(String(init.body)); saves.push(body.revision);
  if (saves.length > 4) { kept = { view: body.view, revision: kept.revision + 1 }; return Response.json({ view: body.view, revision: kept.revision }); }
  const answer = Response.json({ error: 'sidebarViewChanged', ...kept }, { status: 409 });
  kept = { ...kept, revision: kept.revision + 1 };
  return answer;
 });
 const screen = await draw({ known: true, view: null, revision: 0 });
 await screen.getByRole('button', { name: 'group' }).click();
 await expect.poll(() => saves.length).toBe(4);
 await screen.getByRole('button', { name: 'group' }).click();
 await expect.poll(() => saves.length).toBe(5);
 expect(reads).toBe(1);
 expect(saves[4]).toBe(kept.revision - 1);
});

test('an Agent checked in a filter over a view another browser kept since keeps the Agents that browser checked (#3489)', async () => {
 const server = route({ view: sidebarView({ conversations: { agents: ['lead'] } }), revision: 1 });
 const screen = await draw({ known: true, view: null, revision: 0 });
 await screen.getByRole('button', { name: 'Mira' }).click();
 await expect.poll(() => server.saves.length).toBe(2);
 expect(server.saves[0].view).toEqual(sidebarView({ conversations: { agents: ['mira'] } }));
 expect(server.kept().view).toEqual(sidebarView({ conversations: { agents: ['lead', 'mira'] } }));
 // Unchecked again, it leaves Lead.
 await screen.getByRole('button', { name: 'Mira' }).click();
 await expect.poll(() => server.saves.length).toBe(3);
 expect(server.kept().view).toEqual(sidebarView({ conversations: { agents: ['lead'] } }));
});
