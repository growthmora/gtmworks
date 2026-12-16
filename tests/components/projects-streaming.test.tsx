import { afterEach, expect, test, vi } from 'vitest';
import { Suspense, use, type ReactNode } from 'react';
import type {} from '@vitest/browser-playwright';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { ProjectsProvider, useProjects } from '@/app/projects';

// #3535: the projects provider sits above every page of a Company, a Conversation's transcript among them, and its read of
// the Engine's projects lands at any time while a page opens. A Suspense boundary whose content the server is still streaming
// in is drawn again in the browser by any context change that reaches it, and the server's streamed copy then stays in the
// page beside the browser's own until React's reveal takes it away (the transcript's first messages twice, conversation-wake-word
// and conversation-live-voice under the disorderly Engine). So the projects read lands for its readers without a new context
// value: the boundary waits for its streamed content, as it would with no read at all.
afterEach(() => { vi.unstubAllGlobals(); roots.splice(0).forEach(root => root.unmount()); document.querySelectorAll('[data-streaming]').forEach(box => box.remove()); });
const roots: Root[] = [];

const projects = { agents: [{ agent: 'reach', name: 'Reach', mark: 'm1', projects: [{ id: 'p1', name: 'Launch', folder: 'launch', color: 'indigo', hidden: false, active: false, conversations: ['cv-1'] }] }] };
// The read of the projects, held until the test answers it.
function projectsRead() {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => String(url).startsWith('/api/projects') ? new Promise<Response>(resolve => answers.push(resolve)) : new Promise<Response>(() => {}));
 return answers;
}
// A reader of the projects outside the boundary, as the sidebar is.
function Names() {
 const read = useProjects()?.read;
 return <p data-names>{read ? read.agents.flatMap(agent => agent.projects.map(project => project.name)).join(',') : 'none'}</p>;
}
// The boundary's content: on the server it waits for what it reads, and is streamed in after the page's first bytes.
function Streamed({ waiting }: { waiting?: Promise<string> }) {
 return <p data-streamed>{waiting ? use(waiting) : 'drawn in the browser'}</p>;
}
// The boundary sits inside the page's frame, as the transcript does in the chat (app/conversation/view.tsx): a frame that
// draws nothing new passes a changed context down to what it holds.
const page = (content: ReactNode) => <ProjectsProvider company="co-1" slug="rs"><Names/><main><Suspense fallback={<p data-fallback>Loading</p>}>{content}</Suspense></main></ProjectsProvider>;

test('a projects read that lands while a boundary still streams in leaves the boundary to its streamed content (#3535)', async () => {
 const answers = projectsRead();
 // The server's first bytes: the boundary drawn as its fallback, its content not come yet.
 const box = document.createElement('div'); box.dataset.streaming = '';
 box.innerHTML = renderToString(page(<Streamed waiting={new Promise<string>(() => {})}/>));
 document.body.append(box);
 // Its content has arrived and waits to be revealed: React's own reveal script marks the boundary so ("$~", react-dom's
 // `$RC`), and the page goes on hydrating everything else meanwhile.
 const walker = document.createTreeWalker(box, NodeFilter.SHOW_COMMENT);
 let marker: Comment | null = null;
 for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node as Comment).data.startsWith('$')) { marker = node as Comment; break; }
 expect(marker, 'the server left the boundary to come').toBeTruthy();
 marker!.data = '$~';
 roots.push(hydrateRoot(box, page(<Streamed/>), { onRecoverableError: () => {} }));
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);

 // The projects read lands: its reader outside the boundary draws it, and the boundary is not drawn again in the browser.
 for (const answer of answers.splice(0)) answer(Response.json(projects));
 await expect.poll(() => box.querySelector('[data-names]')?.textContent, { timeout: 4000 }).toBe('Launch');
 await new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)));
 expect(box.querySelector('[data-streamed]'), 'the boundary waits for its streamed content').toBeNull();
 expect(box.querySelector('[data-fallback]')?.textContent).toBe('Loading');
});

// A boundary right under the provider is not reached by its changed context: it stays waiting for its streamed content,
// and hydrates that content later. A reader of the projects inside it must then hydrate with what the server drew, not
// with the read that landed meanwhile, or React finds the server's text not matching and throws the content away (React
// error 418, conversation-list under the disorderly Engine); the read is drawn once it has hydrated.
test('a reader of the projects inside a boundary still streaming in hydrates as the server drew it, then draws the read that landed meanwhile (#3535)', async () => {
 const answers = projectsRead();
 const streamed = (content: ReactNode) => <ProjectsProvider company="co-1" slug="rs"><Suspense fallback={<p data-fallback>Loading</p>}><Names/>{content}</Suspense></ProjectsProvider>;
 // The server's HTML with the boundary's content in place, as React's reveal leaves it, still marked to be revealed ("$~").
 const box = document.createElement('div'); box.dataset.streaming = '';
 box.innerHTML = renderToString(streamed(<Streamed/>));
 document.body.append(box);
 const walker = document.createTreeWalker(box, NodeFilter.SHOW_COMMENT);
 let marker: (Comment & { _reactRetry?: () => void }) | null = null;
 for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node as Comment).data === '$') { marker = node as Comment; break; }
 expect(marker, 'the server drew the boundary').toBeTruthy();
 marker!.data = '$~';
 const mismatches: unknown[] = [];
 roots.push(hydrateRoot(box, streamed(<Streamed/>), { onRecoverableError: error => mismatches.push(error) }));
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 for (const answer of answers.splice(0)) answer(Response.json(projects));
 await new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)));
 expect(box.querySelector('[data-names]')?.textContent, 'not hydrated yet: the server\'s words').toBe('none');

 // Revealed: it hydrates as the server drew it, and then draws the read.
 marker!.data = '$';
 marker!._reactRetry?.();
 await expect.poll(() => box.querySelector('[data-names]')?.textContent, { timeout: 4000 }).toBe('Launch');
 expect(mismatches, 'the server\'s HTML matched what hydrated').toEqual([]);
 expect(box.querySelector('[data-streamed]')?.textContent).toBe('drawn in the browser');
});
