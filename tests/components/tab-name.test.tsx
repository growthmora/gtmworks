import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import Page from '@/app/page-frame';
import { publishUnread, TabTitle } from '@/app/unread-count';
import { CardWindow } from '@/app/card-window';
import { userEvent } from 'vitest/browser';
import { ChatHead, ChatMore } from '@/app/conversation/head';
import { InboxHead } from '@/app/inbox';
import { PlanBoardFrame } from '@/app/c/[slug]/plan/[[...path]]/plan-frame';
import { LooksProvider } from '@/lib/agent-looks-client';
import { OVER, TabName } from '@/app/tab-name';
import { CompanyHere } from '@/app/company-here';
import { ChatCounts } from '@/app/recent-chats';

// #5418: each browser tab names its page, and what is open over it, with the unread count in front.
const listed = vi.hoisted(() => ({ chats: undefined as { id: string, title: string }[] | undefined }));
const renaming = vi.hoisted(() => [] as { title: string }[]);
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/acme/inbox', useSearchParams: () => new URLSearchParams('view=mentions') }));
vi.mock('@/app/frame', () => ({ PageFrame: ({ children }: { children: ReactNode }) => <>{children}</>, usePageHolds: () => {} }));
vi.mock('@/app/shell-place', () => ({ PageMarks: () => null, useShellPlace: () => ({ section: 'approvals', chat: false }) }));
vi.mock('@/app/approvals-count-pill', () => ({ useWaitingCount: () => 0 }));
vi.mock('@/app/shell-bell', () => ({ ShellBell: () => null }));
vi.mock('@/app/sidebar-live', async original => ({ ...await original<typeof import('@/app/sidebar-live')>(), useSidebarChats: () => listed.chats, useAgentState: () => 'idle' }));
vi.mock('@/app/conversation/chat-view', async original => ({ ...await original<typeof import('@/app/conversation/chat-view')>(), useView: () => ({ slug: 'acme', live: { subscribe: () => () => {}, get: () => undefined }, store: { subscribe: () => () => {}, view: () => ({ title: null }), read: () => 0, titled: () => {} } }) }));
vi.mock('@/app/agent-details', () => ({ HeadBack: () => null, HeadPill: ({ title, corner }: { title: string, corner?: ReactNode }) => <><h1>{title}</h1>{corner}</> }));
vi.mock('@/app/projects', () => ({ ProjectHead: () => null, ProjectTitle: () => null }));
vi.mock('@/app/wake-word', () => ({ WakeEar: () => null }));
vi.mock('@/components/face-moments', () => ({ Greeting: () => null }));
// The head's menu acts on the server: none of it is drawn here.
vi.mock('@/app/conversation-archive-actions', () => ({ conversationSessionId: vi.fn() }));
vi.mock('@/app/conversation-archive', () => ({ useConversationArchive: () => ({}) }));
vi.mock('@/app/conversation-rename', () => ({ useConversationRename: () => ({ rename: (chat: { title: string }) => { renaming.push(chat); } }) }));
vi.mock('@/app/conversation-delete', () => ({ useConversationDelete: () => ({}) }));

beforeEach(() => { listed.chats = undefined; renaming.length = 0; document.title = 'gtmworks'; });
afterEach(() => { publishUnread(0); vi.unstubAllGlobals(); });
const tab = () => expect.poll(() => document.title);

// A Company's page as the server draws it. It awaits nothing, so it is called here as the server calls it.
const serverPage = Page;
function Drawn(props: ComponentProps<typeof Page>) {
 const made = serverPage(props); const key = JSON.stringify([props.title, props.tabName, props.crumbs]);
 const [drawn, setDrawn] = useState<{ key: string, page: ReactNode }>();
 useEffect(() => { void made.then(page => setDrawn(held => held?.key === key ? held : { key, page })); });
 return drawn?.page;
}

test('a page is named by its title, by its last crumb, or by what it asks; the count stays in front of each', async () => {
 const screen = await render(<><TabTitle/><Drawn title="All conversations">{null}</Drawn></>);
 await tab().toBe('All conversations · gtmworks');
 publishUnread(2);
 await tab().toBe('(2) All conversations · gtmworks');
 // Next writes its own title on a page move: it is written over again.
 document.title = 'gtmworks';
 await tab().toBe('(2) All conversations · gtmworks');
 await screen.rerender(<><TabTitle/><Drawn title="Skills" crumbs={[{ label: 'Skills', href: '/c/acme/skills' }, { label: 'Copywriting' }]}>{null}</Drawn></>);
 await tab().toBe('(2) Copywriting · gtmworks');
 await screen.rerender(<><TabTitle/><Drawn title="Settings" tabName="Members">{null}</Drawn></>);
 await tab().toBe('(2) Members · gtmworks');
 // A page left says nothing, and the count stays on the app's own name.
 await screen.rerender(<TabTitle/>);
 await tab().toBe('(2) gtmworks');
});

test('an open Task names the tab over its board, and the board comes back once its window is closed', async () => {
 const card = { id: 't_00000001', title: 'Meta Ads', column: 'todo', archived: false, symbol: null, agent: null, question: null, limit: null, line: null, madeBy: null,
  createdAt: null, completedAt: null, description: '', summary: null, result: null, fieldsRead: true, priority: 0, workspaceKind: null, workspacePath: null, skills: [], goalMode: false, goalMaxTurns: null,
  modelOverride: null, providerOverride: null, effort: null, blocks: 0, failures: 0, cause: null, latest: null, steps: [], waitsFor: [], waitedBy: [], childResults: [], diagnostics: [], comments: [], review: null, activity: [], runs: [], files: [] };
 vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.startsWith('/api/board/card?') ? { card } : {}), { status: url.startsWith('/api/board/card?') ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
 const board = (open: boolean) => <><TabTitle/><TabName name="Kanban"/><LooksProvider looks={{ agents: {}, removed: {} }}><div className="gw">
  {open && <CardWindow company="10000000-0000-0000-0000-000000000001" id={card.id} me="p1" seen={null} writer cardHref={id => `/c/acme/work/kanban/${id}`} fileHref={() => '#'} showCard={() => {}} onBoard={() => {}} onClose={() => {}}/>}
 </div></LooksProvider></>;
 const screen = await render(board(true));
 await tab().toBe('Meta Ads · gtmworks');
 await screen.rerender(board(false));
 await tab().toBe('Kanban · gtmworks');
});

test('what is open over a page keeps the tab when the page\'s own name changes under it', async () => {
 const open = (under: string, card: string | null) => <><TabTitle/><TabName name={under}/>{card && <TabName name={card} rank={OVER}/>}</>;
 const screen = await render(open('Kanban', 'Meta Ads'));
 expect(document.title).toBe('Meta Ads · gtmworks');
 await screen.rerender(open('Board B', 'Meta Ads'));
 expect(document.title).toBe('Meta Ads · gtmworks');
 await screen.rerender(open('Board B', null));
 expect(document.title).toBe('Board B · gtmworks');
});

test('a chat’s head, its menu and its tab are named as its row in the list is, so a rename made anywhere shows at once', async () => {
 const lead = { id: 'cv-1', agent_id: 'a1', agent_name: 'Lead', face: 'a1' } as ComponentProps<typeof ChatHead>['conversation'];
 const chat = (read = 'Ad copy') => <><TabTitle/><TabName name="Chats"/><ChatHead panel={{} as ComponentProps<typeof ChatHead>['panel']} agent={null} conversation={lead} title={read} titled unnamed={false} more={<ChatMore slug="acme" company="co" conversation={lead} title={read} unnamed={false} archived={false} changed={() => {}}/>}/></>;
 const screen = await render(chat());
 const head = () => expect.poll(() => screen.container.querySelector('h1')?.textContent);
 // What the Rename dialog opens on: an old name there would undo another tab's rename on Save.
 const offered = async () => { await userEvent.click(screen.getByRole('button', { name: 'More: this conversation' })); await userEvent.click(screen.getByRole('menuitem', { name: 'Rename' })); return renaming.at(-1)?.title; };
 const named = async (title: string) => { await head().toBe(title); await tab().toBe(`${title} · gtmworks`); expect(await offered()).toBe(title); };
 await named('Ad copy');
 // Renamed in another tab: the list's next read holds it, and the page is not drawn again.
 listed.chats = [{ id: 'cv-1', title: 'March sale' }];
 await screen.rerender(chat());
 await named('March sale');
 // A row the list draws before it holds the session says its Agent's name, which is no title: the read's stays.
 listed.chats = [{ id: 'cv-1', title: 'Lead' }];
 await screen.rerender(chat());
 await named('Ad copy');
 // A chat the list does not hold (archived, or older than its recent ones) keeps the read's.
 listed.chats = [{ id: 'cv-2', title: 'Another chat' }];
 await screen.rerender(chat());
 await named('Ad copy');
 // Renamed here: the page is drawn again with its new read, and the list's answers from before are let go.
 listed.chats = undefined;
 await screen.rerender(chat('April sale'));
 await named('April sale');
});

test('Inbox is named by what its head says', async () => {
 await render(<><TabTitle/><TabName name="Inbox"/><InboxHead slug="acme" company="co" plan drawn={0}/></>);
 await tab().toBe('Mentions · gtmworks');
});

test('the Plan board is named by the board it shows and by the card open on it', async () => {
 vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
 const screen = await render(<><TabTitle/><PlanBoardFrame title="Plan board" frame="/c/acme/plan" addon="/c/acme/plan/addon" page="/b/1" alone/></>);
 await tab().toBe('Plan board · gtmworks');
 const inner = () => screen.container.querySelector('iframe')!;
 await expect.poll(() => inner().contentDocument?.readyState === 'complete' && inner().contentWindow?.location.pathname).toBe('/c/acme/plan/addon/b/1');
 const at = inner().contentDocument!;
 at.body.innerHTML = '<div class="card-backdrop" hidden></div>';
 at.title = 'Content calendar';
 await tab().toBe('Content calendar · gtmworks');
 const backdrop = at.querySelector('.card-backdrop') as HTMLElement;
 backdrop.innerHTML = '<section class="card-window card-back"><textarea id="card-title">Launch email</textarea></section>';
 backdrop.hidden = false;
 await tab().toBe('Launch email · gtmworks');
 const field = at.querySelector('textarea')!;
 field.value = 'Launch email, again';
 field.dispatchEvent(new (inner().contentWindow as Window & typeof globalThis).Event('change', { bubbles: true }));
 await tab().toBe('Launch email, again · gtmworks');
 backdrop.hidden = true;
 await tab().toBe('Content calendar · gtmworks');
 // A board renamed while it is on screen.
 at.title = 'Editorial calendar';
 await tab().toBe('Editorial calendar · gtmworks');
 // A page that has its name by the time it has loaded changes nothing for the frame to see: it is read as it loads.
 const loaded = at.createElement('html'); loaded.innerHTML = '<head><title>Launch plan</title></head><body></body>';
 at.replaceChild(loaded, at.documentElement);
 inner().dispatchEvent(new Event('load'));
 await tab().toBe('Launch plan · gtmworks');
});

// #5463: for a person in more than one Company the title says which, between the page's name and gtmworks; a person in one
// reads it as before. A Company's layout is drawn anew for another Company, so no title ever mixes one's page with the other.
test('a person in more than one Company reads which in the title, and it changes with the Company', async () => {
 const at = (company: string | null, page: string | null) => <><TabTitle/><CompanyHere key={company} name={company}>{page && <TabName name={page}/>}</CompanyHere></>;
 const screen = await render(at(null, 'Kanban'));
 expect(document.title).toBe('Kanban · gtmworks');
 publishUnread(3);
 await screen.rerender(at('Acme', 'Inbox'));
 await tab().toBe('(3) Inbox · \u2068Acme\u2069 · gtmworks');
 publishUnread(0);
 const written: string[] = [];
 const set = Object.getOwnPropertyDescriptor(Document.prototype, 'title')!.set!;
 vi.spyOn(document, 'title', 'set').mockImplementation(title => { written.push(title); set.call(document, title); });
 await screen.rerender(at('Žofie & Co', 'Numbers'));
 await tab().toBe('Numbers · \u2068Žofie & Co\u2069 · gtmworks');
 expect(written.filter(title => title.includes('Inbox') && title.includes('Žofie') || title.includes('Numbers') && title.includes('Acme'))).toEqual([]);
 vi.restoreAllMocks();
 // A page with no name yet still says whose it is.
 await screen.rerender(at('Acme', null));
 await tab().toBe('\u2068Acme\u2069 · gtmworks');
 await screen.rerender(<TabTitle/>);
 await tab().toBe('gtmworks');
});

// #5463: the count comes from what the side panel reads, so a page whose panel draws no list of chats has it too.
test('the count follows what the side panel reads, with no list drawn: the reader\'s own unread ones', async () => {
 const chat = (id: string, more: object) => ({ id, title: id, at: new Date().toISOString(), ...more });
 const page = () => <><TabTitle/><TabName name="Inbox"/><ChatCounts person="p-1" company="co" chats={[chat('cv-1', { unread: true })]}/></>;
 const screen = await render(page());
 await tab().toBe('(1) Inbox · gtmworks');
 // What the poll read since, with another person's, which an Administrator lists and never counts.
 listed.chats = [chat('cv-1', { unread: true }), chat('cv-2', { unread: true }), chat('cv-3', { unread: true, owner: 'p-2' })];
 await screen.rerender(page());
 await tab().toBe('(2) Inbox · gtmworks');
});
