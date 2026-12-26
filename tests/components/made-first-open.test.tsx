import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { MadeArea, useOpenMade, type Made, type OpenedBoard } from '@/app/artifact-area';
import type { Answer } from '@/lib/whiteboards/doc.mjs';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, prefetch() {}, refresh() {} }), usePathname: () => '/c/acme/chats', useSearchParams: () => new URLSearchParams() }));
// #5289: what a press opens beside a chat is drawn as its code arrives. React holds what replaces a Suspense boundary's fallback
// until 300 ms after it: here only turns of the browser's queue pass, a few milliseconds in all, so one held for it is not there yet.
// Each is opened once in this file, because only a first opening waits for code.
const settle = async () => { for (let turn = 0; turn < 20; turn++) await new Promise<void>(done => { const line = new MessageChannel(); line.port1.onmessage = () => { line.port1.close(); done(); }; line.port2.postMessage(null); }); };
afterEach(() => { vi.unstubAllGlobals(); });
// The files are in the browser before the press, so their code comes at once: React holds only what comes within those 300 ms.
beforeAll(async () => { await Promise.all([import('@/app/artifact-pane'), import('@/app/board-pane'), import('@/app/c/[slug]/work/whiteboards/canvas/canvas')]); });
class Socket extends EventTarget { static OPEN = 1; readyState = 1; close() {} send() {} }
const root = '00000000-0000-4000-8000-000000000001';
const board: Answer & { person: string } = { person: 'p', board: { id: 'b', company: 'c', title: null, shared: true, grows: 'right', root, seq: 1, archived: false, mine: true, maker: 'A person', edits: true, restores: false }, items: [{ id: root, seq: 1, kind: 'topic', parent: null, rank: 0, x: null, y: null, data: { title: 'Opening' } }] };
function Press({ what }: { what: Made | OpenedBoard }) { const open = useOpenMade(); return <button type="button" onClick={event => open(what, event.currentTarget)}>Open</button>; }
async function press(what: Made | OpenedBoard) {
 await page.viewport(1440, 900); vi.stubGlobal('WebSocket', Socket); vi.stubGlobal('fetch', vi.fn(async () => Response.json(board)));
 const screen = await render(<div className="convo" style={{ width: 1200, height: 800 }}><MadeArea chat="c" texts={[]} files={[]} c={key => key}><Press what={what}/></MadeArea></div>);
 (screen.getByRole('button', { name: 'Open' }).element() as HTMLElement).click();
 await settle();
}

test('what an Agent made is drawn beside the chat as its code arrives', async () => {
 await press({ card: { kind: 'artifact', type: 'page', title: 'Plan', name: 'plan.html', text: '<h1>Plan</h1>' } as never, version: 1 });
 expect(document.querySelector('#made')?.textContent).toContain('Plan');
});

test('a whiteboard is drawn beside the chat as its code arrives, and its map with it', async () => {
 await press({ board: 'b', company: 'c', slug: 'acme' });
 expect(document.querySelector('#made .wb-flow')).not.toBeNull();
});
