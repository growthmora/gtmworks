import { afterEach, expect, test, vi } from 'vitest';
import { Suspense, use, type ReactNode } from 'react';
import type {} from '@vitest/browser-playwright';
import { renderToString } from 'react-dom/server';
import { hydrateRoot, type Root } from 'react-dom/client';
import { ConversationLabelsProvider, useConversationLabels } from '@/app/conversation-labels';

// #3966: the labels provider (#3908) sits above every page of a Company, and its read of the person's labels lands at any
// time while a page opens. A Suspense boundary whose content the server still holds back for React's reveal (Settings →
// Your account's note) is drawn again in the browser by any context change that reaches it, and the server's copy then
// stays in the page beside the browser's own: every id of the note twice (settings-reveal-held.spec.ts). So the labels read
// lands for its readers without a new context value, as the projects read does (projects-streaming.test.tsx, #3535).
afterEach(() => { vi.unstubAllGlobals(); roots.splice(0).forEach(root => root.unmount()); document.querySelectorAll('[data-streaming]').forEach(box => box.remove()); });
const roots: Root[] = [];

const read = { labels: [{ id: 'l1', name: 'Launch', color: 'indigo' }], marks: { 'cv-1': ['l1'] } };
// The read of the labels, held until the test answers it.
function labelsRead() {
 const answers: ((response: Response) => void)[] = [];
 vi.stubGlobal('fetch', (url: string) => String(url).startsWith('/api/conversation-labels') ? new Promise<Response>(resolve => answers.push(resolve)) : new Promise<Response>(() => {}));
 return answers;
}
// A reader of the labels, as the sidebar's rows are.
function Names() {
 const { labels } = useConversationLabels();
 return <p data-names>{labels.length ? labels.map(label => label.name).join(',') : 'none'}</p>;
}
// The boundary's content: on the server it waits for what it reads, and is sent after the page's first bytes.
function Streamed({ waiting }: { waiting?: Promise<string> }) {
 return <p data-streamed>{waiting ? use(waiting) : 'drawn in the browser'}</p>;
}
/** The comment that opens the boundary the server drew in `box`, which React's reveal script marks. */
const boundaryOf = (box: Element) => {
 const walker = document.createTreeWalker(box, NodeFilter.SHOW_COMMENT);
 for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node as Comment).data.startsWith('$')) return node as Comment & { _reactRetry?: () => void };
 return null;
};
const page = (content: ReactNode) => <ConversationLabelsProvider company="co-1" person="p-1"><Names/><main><Suspense fallback={<p data-fallback>Loading</p>}>{content}</Suspense></main></ConversationLabelsProvider>;

test('a labels read that lands while a boundary waits for its reveal leaves the boundary to the server\'s copy (#3966)', async () => {
 const answers = labelsRead();
 // The server's first bytes: the boundary drawn as its fallback, its content not come yet.
 const box = document.createElement('div'); box.dataset.streaming = '';
 box.innerHTML = renderToString(page(<Streamed waiting={new Promise<string>(() => {})}/>));
 document.body.append(box);
 // Its content has arrived and waits to be revealed: React's reveal script marks the boundary so ("$~").
 const marker = boundaryOf(box);
 expect(marker, 'the server left the boundary to come').toBeTruthy();
 marker!.data = '$~';
 roots.push(hydrateRoot(box, page(<Streamed/>), { onRecoverableError: () => {} }));
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);

 // The labels read lands: its reader outside the boundary draws it, and the boundary is not drawn again in the browser.
 for (const answer of answers.splice(0)) answer(Response.json(read));
 await expect.poll(() => box.querySelector('[data-names]')?.textContent, { timeout: 4000 }).toBe('Launch');
 await new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)));
 expect(box.querySelector('[data-streamed]'), 'the boundary waits for the server\'s copy').toBeNull();
 expect(box.querySelector('[data-fallback]')?.textContent).toBe('Loading');
});

// A reader of the labels inside a boundary not yet hydrated hydrates with what the server drew (no labels), not with the
// read that landed meanwhile, or React finds the server's text not matching (React error 418); the read is drawn after.
test('a reader of the labels inside a boundary still waiting hydrates as the server drew it, then draws the read that landed meanwhile (#3966)', async () => {
 const answers = labelsRead();
 const streamed = (content: ReactNode) => <ConversationLabelsProvider company="co-1" person="p-1"><Suspense fallback={<p data-fallback>Loading</p>}><Names/>{content}</Suspense></ConversationLabelsProvider>;
 const box = document.createElement('div'); box.dataset.streaming = '';
 box.innerHTML = renderToString(streamed(<Streamed/>));
 document.body.append(box);
 const marker = boundaryOf(box);
 expect(marker, 'the server drew the boundary').toBeTruthy();
 marker!.data = '$~';
 const mismatches: unknown[] = [];
 roots.push(hydrateRoot(box, streamed(<Streamed/>), { onRecoverableError: error => mismatches.push(error) }));
 await expect.poll(() => answers.length, { timeout: 4000 }).toBeGreaterThan(0);
 for (const answer of answers.splice(0)) answer(Response.json(read));
 await new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn)));
 expect(box.querySelector('[data-names]')?.textContent, 'not hydrated yet: the server\'s words').toBe('none');

 // Revealed: it hydrates as the server drew it, and then draws the read.
 marker!.data = '$';
 marker!._reactRetry?.();
 await expect.poll(() => box.querySelector('[data-names]')?.textContent, { timeout: 4000 }).toBe('Launch');
 expect(mismatches, 'the server\'s HTML matched what hydrated').toEqual([]);
 expect(box.querySelector('[data-streamed]')?.textContent).toBe('drawn in the browser');
});
