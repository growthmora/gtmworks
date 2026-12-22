import { afterEach, expect, test } from 'vitest';
import { Suspense, use, type ReactNode } from 'react';
import type {} from '@vitest/browser-playwright';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { agentRenamed, agentsRead, useAgentRenames } from '@/app/agent-renames';
import { CallableAgentsProvider } from '@/app/conversation-composer';
import { boundaryOf } from './streaming-boundary';

// #4025: the provider of the Agents a composer calls sits above every page of a Company. A Suspense boundary whose content
// is still streaming in is drawn again in the browser by any context value that changes above it, beside the server's
// hidden copy (#172, #3535): the Activity log held its filters and its rows twice for a moment on a plain load. So neither
// the page's hydration nor a name saved meanwhile changes what the provider hands down.
const roots: Root[] = [];
afterEach(() => { agentsRead(['a1']); roots.splice(0).forEach(root => root.unmount()); document.querySelectorAll('[data-streaming]').forEach(box => box.remove()); });

const agents = [{ id: 'a1', connection_id: 'c1', name: 'Lead' }];
function Streamed({ waiting }: { waiting?: Promise<string> }) {
 return <p data-streamed>{waiting ? use(waiting) : 'drawn in the browser'}</p>;
}
// A reader outside the boundary, as the sidebar is: once it shows the rename, the rename has been drawn.
function Renames() { return <p data-renames>{useAgentRenames().a1 ?? 'none'}</p>; }
const page = (content: ReactNode) => <CallableAgentsProvider agents={agents}><Renames/><main><Suspense fallback={<p data-fallback>Loading</p>}>{content}</Suspense></main></CallableAgentsProvider>;

test('a page\'s hydration and an Agent\'s rename leave a boundary still streaming in to its streamed content (#4025)', async () => {
 const box = document.createElement('div'); box.dataset.streaming = '';
 box.innerHTML = renderToString(page(<Streamed waiting={new Promise<string>(() => {})}/>));
 document.body.append(box);
 const marker = boundaryOf(box);
 expect(marker, 'the server left the boundary to come').toBeTruthy();
 marker!.data = '$~';
 const drawn = () => new Promise(done => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 50));
 roots.push(hydrateRoot(box, page(<Streamed/>), { onRecoverableError: () => {} }));
 await drawn();
 expect(box.querySelector('[data-streamed]'), 'hydration draws the boundary no second time').toBeNull();

 agentRenamed('a1', 'Nour');
 await expect.poll(() => box.querySelector('[data-renames]')?.textContent).toBe('Nour');
 await drawn();
 expect(box.querySelector('[data-streamed]'), 'a rename draws the boundary no second time').toBeNull();
 expect(box.querySelector('[data-fallback]')?.textContent).toBe('Loading');
});
