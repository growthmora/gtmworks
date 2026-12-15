import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { SidebarViewProvider, agentChoices, useSidebarView } from '@/app/sidebar-view';
import { LanguageProvider } from '@/lib/i18n-client';

afterEach(() => { vi.unstubAllGlobals(); });

// #3426 (the review of #3480): when the Shell could not read the person's kept view, the sidebar draws the default and
// reads the kept view again before its first save, and makes the person's changes again on it. Each change must make
// only itself on the view it is made on. An Agent ticked in the filter is added to the Agents kept there, not written
// over them with the default's list, and a read whose body cannot be read lets the next change try again.
const company = 'c3426000-0000-4000-8000-000000000001';
const person = 'a3426000-0000-4000-8000-000000000001';
const agents = [{ id: 'lead', name: 'Lead' }, { id: 'mira', name: 'Mira' }];

function server(read: () => Promise<Response>) {
 const reads = vi.fn(); const saves: unknown[] = [];
 vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  if (init?.method === 'PUT') { saves.push(JSON.parse(String(init.body)).view); return new Response('{}'); }
  if (url.startsWith('/api/sidebar/view?')) { reads(url); return read(); }
  return new Response('{}', { status: 404 });
 });
 return { reads, saves };
}
// The Conversations' Agent filter, as its view menu offers it.
function Filter() {
 const { view, change } = useSidebarView();
 const choices = agentChoices(agents, view.conversations.agents, toggle => change(was => ({ ...was, conversations: { ...was.conversations, agents: toggle(was.conversations.agents) } })));
 return <>{choices.map(choice => <button key={choice.key} type="button" aria-pressed={choice.checked} onClick={choice.run}>{choice.label}</button>)}
  <output>{view.conversations.agents.join(',')}</output></>;
}
const drawn = (failed: boolean) => render(<LanguageProvider language="en">
 <SidebarViewProvider company={company} person={person} initial={failed ? { known: false, view: null } : { known: true, view: null }} agents={agents} drawn={['agents', 'conversations']}><Filter/></SidebarViewProvider>
</LanguageProvider>);

test('after a failed read, an Agent ticked is added to the Agents the kept view filters by, which stay', async () => {
 const { reads, saves } = server(async () => new Response(JSON.stringify({ view: { conversations: { agents: ['lead'], sort: 'name' } } })));
 const screen = await drawn(true);
 await screen.getByRole('button', { name: 'Mira' }).click();
 await vi.waitFor(() => expect(saves).toHaveLength(1));
 expect(reads).toHaveBeenCalledTimes(1);
 expect(reads.mock.calls[0][0]).toContain(`person=${person}`);
 const saved = saves[0] as { conversations: { agents: string[], sort: string } };
 expect(saved.conversations.agents).toEqual(['lead', 'mira']);
 expect(saved.conversations.sort).toBe('name');
 await vi.waitFor(() => expect(screen.container.querySelector('output')?.textContent).toBe('lead,mira'));
});

test('with the view read, a change is saved at once, and no read comes first', async () => {
 const { reads, saves } = server(async () => new Response('{}', { status: 500 }));
 const screen = await drawn(false);
 await screen.getByRole('button', { name: 'Lead' }).click();
 await vi.waitFor(() => expect(saves).toHaveLength(1));
 expect(reads).not.toHaveBeenCalled();
 expect((saves[0] as { conversations: { agents: string[] } }).conversations.agents).toEqual(['lead']);
});

test('a read whose body cannot be read saves nothing, and the next change reads again', async () => {
 let answers = 0;
 const { reads, saves } = server(async () => {
  answers++;
  return answers === 1 ? new Response('not json') : new Response(JSON.stringify({ view: { conversations: { agents: ['lead'] } } }));
 });
 const screen = await drawn(true);
 await screen.getByRole('button', { name: 'Mira' }).click();
 await vi.waitFor(() => expect(reads).toHaveBeenCalledTimes(1));
 // The lock was let go: the next change (Lead ticked) reads again, and both changes are made on the kept view, which
 // already filters by Lead. Nothing was saved before it with the default's choices.
 await screen.getByRole('button', { name: 'Lead' }).click();
 await vi.waitFor(() => expect(saves.length).toBeGreaterThan(0));
 expect(reads).toHaveBeenCalledTimes(2);
 expect(saves).toHaveLength(1);
 expect((saves[0] as { conversations: { agents: string[] } }).conversations.agents).toEqual(['mira', 'lead']);
});
