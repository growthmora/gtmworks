import { afterEach, expect, test, vi } from 'vitest';
import { Suspense, use, type ReactNode } from 'react';
import type {} from '@vitest/browser-playwright';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { AgentAboutsProvider } from '@/app/agent-abouts';
import { AgentSeersProvider } from '@/app/agent-seers-client';
import { AppsSheetProvider } from '@/app/apps-sheet';
import { CallableAgentsProvider, ComposerPlaceProvider } from '@/app/composer-place';
import { ConversationLabelsProvider } from '@/app/conversation-labels';
import { FirstRunGate } from '@/app/first-run-choice';
import { Frame, PhoneTopContext } from '@/app/frame';
import { PeopleFacesProvider } from '@/app/person-face';
import { ProjectsProvider } from '@/app/projects';
import { ShellPlace } from '@/app/shell-place';
import { SidebarLive } from '@/app/sidebar-live';
import { SidebarViewProvider } from '@/app/sidebar-view';
import { LooksProvider } from '@/lib/agent-looks-client';
import { boundaryOf } from './streaming-boundary';
import shell from '@/app/shell.tsx?raw';
import layout from '@/app/c/[slug]/layout.tsx?raw';
import { readsApart } from './reads-apart';

// #4182: what a Company's layout and its Shell draw around every page hands contexts down to it. A context that changes
// while a part of the page is still streaming in, as the page hydrates or once a read lands, makes React draw that part
// again in the browser beside the server's hidden copy: every word and id of it twice for a moment. Four providers in turn
// did it (#2564, #3535, #3966, #4025), each found on `main` by whatever browser test met the two copies, up to ten of them at
// once. So every provider of the two files is held here together, before the merge: a new one joins `around`, or the
// second test fails.
vi.mock('next/navigation', () => {
 const router = { push() {}, replace() {}, refresh() {}, prefetch() {}, back() {}, forward() {} };
 const search = new URLSearchParams();
 return { usePathname: () => '/c/rs/log', useSearchParams: () => search, useSelectedLayoutSegments: () => ['log'], useRouter: () => router, useParams: () => ({ slug: 'rs' }) };
});
const roots: Root[] = [];
afterEach(() => { vi.unstubAllGlobals(); roots.splice(0).forEach(root => root.unmount()); document.querySelectorAll('[data-streaming]').forEach(box => box.remove()); });

const company = '10000000-0000-0000-0000-000000000001', person = '20000000-0000-0000-0000-000000000001', lead = '30000000-0000-0000-0000-000000000001';
const agents = [{ id: lead, connection_id: 'c1', name: 'Lead', status: 'idle' as const }];
const looks = { agents: {}, removed: {} }, faces = [{ id: person, name: 'Omar', photo: null }], states = {}, ids = [lead], none = {};
// Each provider the layout and the Shell draw around the page, the outermost first, given what the server gives it.
const around: Record<string, (page: ReactNode) => ReactNode> = {
 PeopleFacesProvider: page => <PeopleFacesProvider faces={faces}>{page}</PeopleFacesProvider>,
 AgentAboutsProvider: page => <AgentAboutsProvider company={company}>{page}</AgentAboutsProvider>,
 ShellPlace: page => <ShellPlace lead={lead} chatAgents={none}>{page}</ShellPlace>,
 LooksProvider: page => <LooksProvider looks={looks} change={null}>{page}</LooksProvider>,
 CallableAgentsProvider: page => <CallableAgentsProvider agents={agents}>{page}</CallableAgentsProvider>,
 ComposerPlaceProvider: page => <ComposerPlaceProvider place={null}>{page}</ComposerPlaceProvider>,
 AgentSeersProvider: page => <AgentSeersProvider place={null}>{page}</AgentSeersProvider>,
 SidebarLive: page => <SidebarLive company={company} person={person} agents={ids} states={states}>{page}</SidebarLive>,
 FirstRunGate: page => <FirstRunGate question={null}>{page}</FirstRunGate>,
 AppsSheetProvider: page => <AppsSheetProvider company={company} slug="rs" person={person} owner>{page}</AppsSheetProvider>,
 ConversationLabelsProvider: page => <ConversationLabelsProvider company={company} person={person}>{page}</ConversationLabelsProvider>,
 ProjectsProvider: page => <ProjectsProvider company={company} slug="rs" person={person}>{page}</ProjectsProvider>,
 SidebarViewProvider: page => <SidebarViewProvider company={company} person={person} initial={{ known: true, view: null, revision: 0 }} agents={agents} drawn={['agents', 'conversations']} admin>{page}</SidebarViewProvider>,
 PhoneTopContext: page => <PhoneTopContext value={null}>{page}</PhoneTopContext>,
 Frame: page => <Frame sidebar={<nav aria-label="Navigation"/>}>{page}</Frame>,
};

// What each read a provider makes answers, so its answer lands while the part still streams.
const answers: [string, unknown][] = [
 ['/api/conversation-labels', { labels: [{ id: 'l1', name: 'Launch', color: 'indigo' }], marks: { 'cv-1': ['l1'] } }],
 ['/api/projects', { agents: [{ agent: lead, name: 'Lead', mark: 'm1', projects: [{ id: 'p1', name: 'Launch', folder: 'launch', color: 'indigo', hidden: false, active: false, conversations: ['cv-1'] }] }] }],
 ['part=abouts', { data: { state: 'found', abouts: { [lead]: 'Keeps the team on time' } } }],
];
function Streamed({ waiting }: { waiting?: Promise<string> }) {
 return <p data-streamed>{waiting ? use(waiting) : 'drawn in the browser'}</p>;
}
const page = (content: ReactNode) => Object.values(around).reduceRight<ReactNode>((inner, wrap) => wrap(inner), <main><Suspense fallback={<p data-fallback>Loading</p>}>{content}</Suspense></main>);

test('nothing the layout and the Shell draw around a page draws a part still streaming in a second time, as the page hydrates or as their reads land (#4182)', async () => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', readsApart(async (url: string) => {
  const found = answers.find(([part]) => String(url).includes(part));
  if (!found) return new Promise<Response>(() => {});
  asked.push(found[0]);
  await new Promise(done => setTimeout(done, 50));
  return Response.json(found[1]);
 }));
 const box = document.createElement('div'); box.dataset.streaming = '';
 box.innerHTML = renderToString(page(<Streamed waiting={new Promise<string>(() => {})}/>));
 document.body.append(box);
 // Its content has arrived and waits to be revealed: React's reveal script marks the boundary so ("$~").
 const marker = boundaryOf(box);
 expect(marker, 'the server left the boundary to come').toBeTruthy();
 marker!.data = '$~';
 let twice = false;
 const watching = new MutationObserver(() => { twice ||= !!box.querySelector('[data-streamed]'); });
 watching.observe(box, { childList: true, subtree: true });
 roots.push(hydrateRoot(box, page(<Streamed/>), { onRecoverableError: () => {} }));
 for (const [part] of answers) await expect.poll(() => asked, { timeout: 4000 }).toContain(part);
 await new Promise(done => setTimeout(done, 300));
 watching.disconnect();
 expect(twice, 'the part is left to its streamed content').toBe(false);
 expect(box.querySelector('[data-fallback]')?.textContent).toBe('Loading');
});

test('every provider the layout and the Shell draw around a page is held by the test above', () => {
 const drawn = [...`${shell}\n${layout}`.matchAll(/<([A-Z]\w*(?:Provider|Context|Gate|Place|Live)|Frame)[\s>]/g)].map(([, name]) => name);
 expect([...new Set(drawn)].sort()).toEqual(Object.keys(around).sort());
});
