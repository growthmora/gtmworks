import { afterEach, expect, test } from 'vitest';
import { Suspense, use, type ReactNode } from 'react';
import type {} from '@vitest/browser-playwright';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { agentRenamed, agentsRead } from '@/app/agent-renames';
import { CallableAgentsProvider, type CallableAgent } from '@/app/conversation-composer';

// #4031: the provider of the Agents a composer can call sits above every page of a Company. A Suspense boundary whose
// content the server still holds back for React's reveal (a Conversation's transcript) is drawn again in the browser by any
// context change that reaches it, and the server's copy then stays in the page beside the browser's own: the transcript
// twice (conversation-read.spec.ts). So neither the page's hydration nor a saved name (#3173) hands down a new context
// value; the composer reads the names itself.
const agents: CallableAgent[] = [{ id: 'a1', connection_id: 'c1', name: 'Lead' }, { id: 'a2', connection_id: 'c2', name: 'Reach' }];
const roots: Root[] = [];
afterEach(() => { agentsRead(agents.map(agent => agent.id)); roots.splice(0).forEach(root => root.unmount()); document.querySelectorAll('[data-streaming]').forEach(box => box.remove()); });

// The boundary's content: on the server it waits for what it reads, and is sent after the page's first bytes.
function Streamed({ waiting }: { waiting?: Promise<string> }) {
 return <p data-streamed>{waiting ? use(waiting) : 'drawn in the browser'}</p>;
}
/** The comment that opens the boundary the server drew in `box`, which React's reveal script marks. */
const boundaryOf = (box: Element) => {
 const walker = document.createTreeWalker(box, NodeFilter.SHOW_COMMENT);
 for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node as Comment).data.startsWith('$')) return node as Comment;
 return null;
};
// The boundary sits inside the page's frame, as the transcript does in the chat (app/conversation/view.tsx).
const page = (content: ReactNode) => <CallableAgentsProvider agents={agents}><main><Suspense fallback={<p data-fallback>Loading</p>}>{content}</Suspense></main></CallableAgentsProvider>;
const drawn = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));

test('neither hydration nor a saved Agent name draws a boundary again while it waits for its reveal (#4031)', async () => {
 const box = document.createElement('div'); box.dataset.streaming = '';
 box.innerHTML = renderToString(page(<Streamed waiting={new Promise<string>(() => {})}/>));
 document.body.append(box);
 // Its content has arrived and waits to be revealed: React's reveal script marks the boundary so ("$~").
 const marker = boundaryOf(box);
 expect(marker, 'the server left the boundary to come').toBeTruthy();
 marker!.data = '$~';
 const main = box.querySelector('main')!;
 roots.push(hydrateRoot(box, page(<Streamed/>), { onRecoverableError: () => {} }));
 await expect.poll(() => Object.keys(main).some(key => key.startsWith('__reactFiber')), { timeout: 4000, message: 'the page hydrated' }).toBe(true);
 await drawn();
 expect(box.querySelector('[data-streamed]'), 'hydrated: the boundary waits for the server\'s copy').toBeNull();

 agentRenamed('a2', 'Outreach');
 await drawn();
 expect(box.querySelector('[data-streamed]'), 'a name saved: the boundary still waits for the server\'s copy').toBeNull();
 expect(box.querySelector('[data-fallback]')?.textContent).toBe('Loading');
});
