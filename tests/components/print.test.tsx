import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, page } from 'vitest/browser';
// Gives cdp() Playwright's session type (its send), as the config's provider does at run time.
import type {} from '@vitest/browser-playwright';
import { Frame, PageFrame } from '@/app/frame';
import { ConversationTurns } from '@/app/conversation-thread';
import { CardWindow } from '@/app/card-window';
import { PreviewDialog } from '@/app/preview-dialog';
import { PlanBoardFrame } from '@/app/c/[slug]/plan/[[...path]]/plan-frame';
import { printsFrame } from '@/app/c/[slug]/plan/[[...path]]/plan-print';
import { LooksProvider } from '@/lib/agent-looks-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import type { CompanyCard } from '@/lib/company-card.mjs';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/conversation.css';
import '@/app/print.css';

// #5419: a page printed or saved as a PDF holds the page's own content, all of it, dark on white, and none of the app
// round it. The browser is told to draw for paper, as it does when it prints.
vi.mock('next/navigation', () => ({
 useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
 usePathname: () => '/c/rs-learning/work/kanban', useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/app/shell-bell', () => ({ ShellBell: () => null }));
const paper = (on: boolean) => cdp().send('Emulation.setEmulatedMedia', { media: on ? 'print' : '' });
afterEach(async () => { vi.unstubAllGlobals(); await paper(false); await page.viewport(1440, 900); });

const the = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const shown = (element: Element) => element.checkVisibility({ visibilityProperty: true });
/** A part that runs on over the pages: nothing of it waits under a scroll of its own. */
const whole = (element: Element) => getComputedStyle(element).overflowY === 'visible' && element.scrollHeight <= element.clientHeight + 1;
const sidebar = <nav aria-label="Navigation"><a href="#chats">Chats</a></nav>;

const messages: ConversationRecord['messages'] = Array.from({ length: 30 }, (_, at) => ({
 id: at + 1, author: 'person' as const, author_name: 'Omar', body: `Message ${at + 1}`,
 created_at: new Date(Date.UTC(2026, 5, 10, 0, 0, at)).toISOString(),
}));
const record: ConversationRecord = {
 conversation: { id: 'cv-paper', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages,
 usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
};

test('a chat printed holds every message, dark on white, over as many pages as it takes, and nothing round it', async () => {
 await page.viewport(1200, 700);
 await render(<Frame sidebar={sidebar}><PageFrame title="Chat"><main className="convo-page h-full"><div className="convo"><div className="chat">
  <div className="transcript-pane"><div className="transcript"><div className="transcript__col">
   <ConversationTurns slug="rs-learning" company="co-1" record={record} writer={false} asked={() => {}} live={{ view: null, reply: '', working: false }}/>
  </div></div></div>
  <div className="composer-area"><textarea aria-label="Message"/></div>
 </div></div></main></PageFrame></Frame>);
 const transcript = the('.transcript');
 expect(whole(transcript), 'on screen the messages scroll inside the chat').toBe(false);
 expect(shown(the('.sidebar'))).toBe(true);

 await paper(true);
 const bubbles = [...document.querySelectorAll('.turns .bubble')];
 expect(bubbles.map(bubble => bubble.textContent)).toEqual(messages.map(message => message.body));
 expect(bubbles.every(shown)).toBe(true);
 expect(whole(transcript)).toBe(true);
 expect(bubbles.at(-1)!.getBoundingClientRect().bottom).toBeGreaterThan(window.innerHeight);
 for (const round of ['.sidebar', 'textarea']) expect(shown(the(round)), round).toBe(false);
 expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(255, 255, 255)');
 expect(getComputedStyle(bubbles[0]).color).toBe('rgb(0, 0, 0)');

 await paper(false);
 expect(shown(the('.sidebar'))).toBe(true);
 expect(whole(transcript)).toBe(false);
});

const card: CompanyCard = {
 id: 't_00005419', title: 'Autumn captions', column: 'todo', archived: false, symbol: null, agent: { id: 'a1', name: 'Ads' }, question: null, limit: null, line: null, madeBy: null,
 createdAt: null, completedAt: null, description: 'Three captions for the roast.', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
 modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], review: null, activity: [], runs: [], files: [],
 comments: Array.from({ length: 30 }, (_, at) => ({ id: at + 1, author: { person: 'Omar' }, body: `Comment ${at + 1}`, at: null })),
};

test('a Task open over its board prints alone, with its description and every comment', async () => {
 vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.startsWith('/api/board/card?') ? { card } : {}), { status: url.startsWith('/api/board/card?') ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
 await page.viewport(1200, 700);
 await render(<LooksProvider looks={{ agents: {}, removed: {} }}><Frame sidebar={sidebar}><PageFrame title="Kanban board"><main className="content"><div className="work-root"><div className="board-view">
  <p className="other-task">Another Task on the board</p>
  <CardWindow company="10000000-0000-0000-0000-000000000001" id={card.id} me="p1" seen={null} writer={true} cardHref={id => `#${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>
 </div></div></main></PageFrame></Frame></LooksProvider>);
 await expect.poll(() => document.querySelectorAll('.cw .lg-note').length).toBe(30);
 expect(shown(the('.other-task'))).toBe(true);

 await paper(true);
 const notes = [...document.querySelectorAll('.cw .lg-note')];
 expect(notes.every(shown)).toBe(true);
 expect(the('.cw').textContent).toContain('Three captions for the roast.');
 for (const part of ['.cw', '.cw__inner', '.cw-body', '.cw-main']) expect(whole(the(part)), part).toBe(true);
 expect(notes.at(-1)!.getBoundingClientRect().bottom).toBeGreaterThan(window.innerHeight);
 for (const round of ['.other-task', '.sidebar']) expect(shown(the(round)), round).toBe(false);
});

test('a file open large prints alone, over as many pages as it takes', async () => {
 await page.viewport(1200, 700);
 await render(<Frame sidebar={sidebar}><PageFrame title="Library"><main className="page">
  <p className="under">The list of files</p>
  <PreviewDialog title="autumn-plan.txt" onClosed={() => {}}><pre className="pv-text">{messages.map(message => `${message.body}\n\n\n`)}</pre></PreviewDialog>
 </main></PageFrame></Frame>);

 await paper(true);
 for (const part of ['.pv', '.pv__body']) expect(whole(the(part)), part).toBe(true);
 expect(the('.pv-text').getBoundingClientRect().bottom).toBeGreaterThan(window.innerHeight);
 expect(shown(the('.pv-text'))).toBe(true);
 for (const round of ['.under', '.sidebar']) expect(shown(the(round)), round).toBe(false);
 // What lies under it takes no room, so no sheet of it follows the file.
 expect(the('.app-layout').getBoundingClientRect().height).toBe(0);
});

// The Plan board's page is in a frame, which paper would cut at its edge.
const inner = (open: boolean) => `<style>body{margin:0}@media print{.board-head{display:none}}</style><div class="board-head" style="height:500px">Board</div>${open ? '<div class="card-backdrop"><div class="card-back"><div style="height:3000px">Card</div></div></div>' : ''}`;
const framed = async (open: boolean) => {
 const box = document.body.appendChild(document.createElement('iframe'));
 box.style.cssText = 'height: 200px';
 await new Promise(loaded => { box.onload = loaded; box.srcdoc = inner(open); });
 return box;
};
const printed = () => { window.dispatchEvent(new Event('beforeprint')); };
const done = () => { window.dispatchEvent(new Event('afterprint')); };

test('printing the app\'s page makes the frame as tall as an open Plan card prints, and puts it back after', async () => {
 const box = await framed(true);
 const stop = printsFrame(box);
 const inside = box.contentDocument!;
 printed();
 // As the card's own print rules leave it: without the board's head, and whole.
 expect(box.style.height).toBe('3000px');
 expect(box.style.width).toBe('186mm');
 expect(inside.body.classList.contains('printing-board')).toBe(false);
 expect([...inside.styleSheets[0].cssRules].map(rule => (rule as CSSMediaRule).media?.mediaText)).toContain('print');
 done();
 expect(box.style.cssText).toBe('height: 200px;');
 stop();
 box.remove();
});

test('a Plan board with no card open prints one sheet of the board, not a blank one', async () => {
 const box = await framed(false);
 const stop = printsFrame(box);
 printed();
 expect(box.style.height).toBe('180mm');
 expect(box.contentDocument!.body.classList.contains('printing-board')).toBe(true);
 done();
 expect(box.style.cssText).toBe('height: 200px;');
 expect(box.contentDocument!.body.classList.contains('printing-board')).toBe(false);
 stop();
 box.remove();
});

test('Ctrl+P prints the Plan board\'s own page, so it is cut into sheets as that page is', async () => {
 const box = await framed(true);
 const stop = printsFrame(box);
 const own = vi.fn();
 box.contentWindow!.print = own;
 const press = () => { const event = new KeyboardEvent('keydown', { code: 'KeyP', ctrlKey: true, cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; };
 expect(press()).toBe(true);
 expect(own).toHaveBeenCalledTimes(1);
 stop();
 expect(press()).toBe(false);
 expect(own).toHaveBeenCalledTimes(1);
 box.remove();
});

test('the Plan board\'s frame on its page is made ready for print', async () => {
 const screen = await render(<PlanBoardFrame title="Plan board" frame="/c/acme/plan" addon="/c/acme/plan/addon" page="" alone/>);
 const box = the<HTMLIFrameElement>('iframe[title="Plan board"]');
 const before = box.style.cssText;
 // Asked again until the frame has taken up its listeners, which it does after it is drawn.
 await expect.poll(() => { printed(); return box.style.width; }).toBe('186mm');
 done();
 expect(box.style.cssText).toBe(before);
 await screen.unmount();
});
