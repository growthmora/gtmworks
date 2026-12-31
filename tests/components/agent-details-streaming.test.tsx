import { afterEach, expect, test, vi } from 'vitest';
import { useEffect, type ComponentProps } from 'react';
import { page } from 'vitest/browser';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { AgentDetails } from '@/app/agent-details';
import { useDetailsPanel } from '@/app/details-panel';
import type { AgentDetailsView } from '@/app/agent-details-drawn';
import { useHydrated } from '@/lib/hydrated';
import { boundaryOf } from './streaming-boundary';
import '@/app/shell.css';
import { givenTabs } from './given-tabs';

// #4171: a chat draws itself again as its page hydrates (the Team chat does, for what this tab kept of the reader's sends),
// while a tab of the details beside it still streams in. The tab is left to its streamed copy, never drawn a second time.
vi.mock('@/app/agent-details-drawn', () => import('./given-tabs'));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/pq/team/ag-1', useSearchParams: () => new URLSearchParams(), useParams: () => ({ slug: 'pq' }) }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
const roots: Root[] = [];
afterEach(() => { roots.splice(0).forEach(root => root.unmount()); document.querySelectorAll('[data-streaming]').forEach(box => box.remove()); });

const mona = { id: 'ag-1', connection_id: 'c-1', name: 'Mona', main: true };
const tabs = { activity: <p data-activity>Nothing yet</p>, tasks: null, files: null, memory: null, log: null };
let draws = 0;
function Chat({ details }: { details: Promise<AgentDetailsView> }) {
 const panel = useDetailsPanel(mona.id);
 useHydrated();
 useEffect(() => { draws++; });
 return <AgentDetails panel={panel} agent={mona} details={details} slug="pq" suggest={() => {}}/>;
}

for (const width of [1440, 390]) test(`a chat drawn again while a tab of its Agent's details streams in does not draw the tab a second time, at ${width} px`, async () => {
 await page.viewport(width, 900);
 const box = document.createElement('div'); box.dataset.streaming = ''; box.className = 'gw';
 box.innerHTML = renderToString(<Chat details={new Promise(() => {})}/>);
 document.body.append(box);
 // The tab's content has arrived and waits to be revealed: React's reveal script marks its boundary so ("$~").
 const marker = boundaryOf(box.querySelector('#dp-panel')!);
 expect(marker, 'the server left the tab to come').toBeTruthy();
 marker!.data = '$~';
 let twice = false;
 const watching = new MutationObserver(() => { twice ||= !!box.querySelector('[data-activity]'); });
 watching.observe(box, { childList: true, subtree: true });
 draws = 0;
 const read = Object.assign(Promise.resolve(givenTabs(tabs)), { status: 'fulfilled', value: givenTabs(tabs) });
 roots.push(hydrateRoot(box, <Chat details={read}/>, { onRecoverableError: () => {} }));
 await expect.poll(() => draws).toBeGreaterThan(1);
 await new Promise(done => setTimeout(done, 300));
 watching.disconnect();
 expect(twice, 'the tab is left to its streamed copy').toBe(false);
});
