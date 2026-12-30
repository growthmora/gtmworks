import { beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import AllConversations, { type ListPageReader } from '@/app/c/[slug]/conversations/all-conversations';
import { conversationViewPage } from '@/lib/conversation-filter.mjs';
import type { ConversationPage } from '@/lib/all-conversations';
import '@/app/globals.css';
import '@/app/board.css';
import '@/app/all-conversations.css';

vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
// The page's address, which says which list it is of.
const address = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/saltmarsh/conversations', useSearchParams: () => new URLSearchParams(address.search) }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), deleteConversation: vi.fn(), markConversations: vi.fn() }));

// The Conversations list's filters and order (#1495; design-reference-conversation/7-conversations-list.html, group
// "Filter and sort"): the server action is stood in for by the same view the server pages (lib/conversation-filter.mjs),
// over a list of four of Nour's Conversations.
const company = '10000000-0000-0000-0000-000000000001';
const now = Date.now();
const at = (minutes: number) => new Date(now - minutes * 60000).toISOString();
const chat = (id: string, title: string, agent: [string, string], minutes: number, created: number, tokens: number | null, status: 'running' | 'waiting' | 'idle', ownerId = 'p-nour', ownerName = 'Nour', ownerPhoto: string | null = null) =>
 ({ id, title, line: '', at: at(minutes), created: at(created), tokens, status, archived: false, agent: agent[0], agentName: agent[1], ownerId, ownerName, ownerPhoto });
const mira: [string, string] = ['a-mira', 'Mira'], juno: [string, string] = ['a-juno', 'Juno'];
const list = [
 chat('cv-emails', 'Launch-week emails', mira, 2, 60 * 24 * 9, 48200, 'running'),
 chat('cv-stock', 'Stockist outreach list', juno, 30, 60, 1200, 'waiting'),
 chat('cv-shelf', 'Shelf photos', juno, 60 * 3, 60 * 24 * 2, null, 'idle'),
 chat('cv-reel', 'The brewing reel', mira, 60 * 5, 60 * 24 * 3, 9000, 'idle'),
];
const pageOfRows = (rows: typeof list, asked: object): ConversationPage => {
 const { items, ...view } = conversationViewPage(rows, { ...asked }, null, 50);
 const counts = { current: rows.filter(each => !each.archived).length, archived: rows.filter(each => each.archived).length };
 return { ...view, counts, items: items.map(({ agent, agentName, ownerId, ownerName, ownerPhoto, ...item }) => ({ ...item, owner: { id: ownerId ?? 'p-nour', name: ownerName ?? 'Nour', photo: ownerPhoto ?? null }, face: { id: agent, name: agentName } })) };
};
const pageOf = (asked: object): ConversationPage => pageOfRows(list, { me: 'p-nour', ...asked });
// The server action the page hands in, stood in for.
const listPage = vi.fn<ListPageReader>();
// Each test opens the list anew: a history entry holding a list seen before opens it as it was.
beforeEach(() => { window.history.replaceState(null, ''); listPage.mockReset(); listPage.mockImplementation(async (_company, tab, asked) => pageOf({ ...asked, show: tab })); });
// Drawn as the page draws it (app/c/[slug]/conversations/page.tsx), its toolbar a row.
const tree = (person = 'p-nour', key = 'first', tab: 'current' | 'archived' = 'current', people?: { id: string, name: string, photo: string | null }[]) => <><div className="gw"><main className="board-view board-view--page all-convos"><AllConversations key={key} slug="saltmarsh" company={company} person={person} tab={tab} first={pageOf({ show: tab })} people={people} conversationListPage={listPage}/></main></div></>;
const draw = (person?: string) => render(tree(person));
const titles = () => [...document.querySelectorAll('.cv-list .cv-t')].map(title => title.textContent);

test('a running or waiting Conversation says so where its time is; Filter narrows by Status and Agent, together and with the title search', async () => {
 const screen = await draw();
 await expect.element(screen.getByText('Running', { exact: true })).toBeVisible();
 await expect.element(screen.getByText('Waiting on you', { exact: true })).toBeVisible();
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 const panel = screen.getByRole('dialog', { name: 'Filter conversations' });
 expect(panel.getByRole('checkbox', { name: /Waiting on you/ }).element().textContent).toMatch(/1$/);
 // Each option shows its box, ticked or not (#1601).
 expect(getComputedStyle(panel.getByRole('checkbox', { name: /Waiting on you/ }).element().querySelector('.sel-box')!).visibility).toBe('visible');
 await panel.getByRole('checkbox', { name: /Waiting on you/ }).click();
 await panel.getByRole('checkbox', { name: /Idle/ }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Stockist outreach list', 'Shelf photos', 'The brewing reel']));
 await panel.getByRole('checkbox', { name: /Juno/ }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Stockist outreach list', 'Shelf photos']));
 await expect.element(panel.getByText('2 of 4 shown')).toBeVisible();
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 // The filters on are chips under the toolbar, each taken off with its ×, and Filter carries their number.
 await expect.element(screen.getByRole('button', { name: 'Remove the filter Juno' })).toBeVisible();
 await expect.element(screen.getByText('Filters on: 3')).toBeInTheDocument();
 await screen.getByRole('searchbox', { name: 'Search conversations' }).fill('shelf');
 await vi.waitFor(() => expect(titles()).toEqual(['Shelf photos']));
 expect(listPage).toHaveBeenLastCalledWith(company, 'current', expect.objectContaining({ q: 'shelf', statuses: ['waiting', 'idle'], agents: ['a-juno'] }), null);
 await screen.getByRole('searchbox', { name: 'Search conversations' }).fill('');
 await screen.getByRole('button', { name: 'Remove the filter Juno' }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Stockist outreach list', 'Shelf photos', 'The brewing reel']));
 await screen.getByRole('button', { name: 'Clear filters' }).click();
 await vi.waitFor(() => expect(titles()).toHaveLength(4));
});

test('an Administrator chooses People (Me, Everyone or chosen people) and sees whose another person\'s Conversation is, including an old one; nobody else has that choice', async () => {
 const mixed = [...list, chat('cv-old', 'Old plan of Mona', juno, 60 * 24 * 365 * 3, 60 * 24 * 365 * 3, null, 'idle', 'p-mona', 'Mona', '/api/profile/photo/p-mona?v=one')];
 listPage.mockImplementation(async (_company, tab, asked) => pageOfRows(mixed, { me: 'p-nour', ...asked, show: tab }));
 const people = [{ id: 'p-nour', name: 'Nour', photo: null }, { id: 'p-mona', name: 'Mona', photo: '/api/profile/photo/p-mona?v=one' }];
 const screen = await render(tree('p-nour', 'admin', 'current', people));
 expect(titles()).not.toContain('Old plan of Mona');
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 const panel = screen.getByRole('dialog', { name: 'Filter conversations' });
 expect(panel.getByRole('checkbox', { name: 'Me' }).element()).toHaveAttribute('aria-checked', 'true');
 expect(panel.getByRole('checkbox', { name: /Everyone/ })).toBeInTheDocument();
 await panel.getByRole('checkbox', { name: /Everyone/ }).click();
 await vi.waitFor(() => expect(titles()).toContain('Old plan of Mona'));
 const old = screen.container.querySelector('.cv-row:has(.cv-owner) .cv-owner');
 expect(old?.querySelector('.cv-owner__n')?.textContent).toBe('Mona');
 expect(old?.querySelector('img')?.getAttribute('src')).toBe('/api/profile/photo/p-mona?v=one');
 await panel.getByRole('checkbox', { name: /Mona/ }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Old plan of Mona']));
 expect(listPage).toHaveBeenLastCalledWith(company, 'current', expect.objectContaining({ everyone: false, owners: ['p-mona'] }), null);
 // Without the Administrator's People list there is no People choice.
 await screen.rerender(tree('p-nour', 'member'));
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 const memberPanel = screen.getByRole('dialog', { name: 'Filter conversations' });
 expect(memberPanel.getByRole('checkbox', { name: /Everyone/ }).query()).toBeNull();
});

test('a filter that shows nothing says so, and offers each way out that shows something', async () => {
 const screen = await draw();
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 const panel = screen.getByRole('dialog', { name: 'Filter conversations' });
 await panel.getByRole('checkbox', { name: /Running/ }).click();
 await panel.getByRole('checkbox', { name: /Juno/ }).click();
 await expect.element(screen.getByText('No conversation matches Running and Juno')).toBeVisible();
 await screen.getByRole('button', { name: 'Remove “Running” · 2 shown' }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Stockist outreach list', 'Shelf photos']));
});

test('the order is chosen from its menu, shows tokens by tokens used, and is remembered for that person in their browser', async () => {
 const screen = await draw();
 await screen.getByRole('button', { name: 'Sort: Updated' }).click();
 await screen.getByRole('menuitemradio', { name: /Most tokens/ }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Launch-week emails', 'The brewing reel', 'Stockist outreach list', 'Shelf photos']));
 await expect.element(screen.getByText('48.2K tokens')).toBeVisible();
 await screen.getByRole('button', { name: 'Sort: Most tokens' }).click();
 await screen.getByRole('menuitemradio', { name: /Created/ }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Stockist outreach list', 'Shelf photos', 'The brewing reel', 'Launch-week emails']));
 // The page opened again for the same person starts in their order; another person's starts in Updated.
 await screen.rerender(tree('p-nour', 'again'));
 await expect.element(screen.getByRole('button', { name: 'Sort: Created' })).toBeVisible();
 await vi.waitFor(() => expect(titles()).toEqual(['Stockist outreach list', 'Shelf photos', 'The brewing reel', 'Launch-week emails']));
 await screen.rerender(tree('p-other', 'someone else'));
 await expect.element(screen.getByRole('button', { name: 'Sort: Updated' })).toBeVisible();
 expect(titles()).toEqual(['Launch-week emails', 'Stockist outreach list', 'Shelf photos', 'The brewing reel']);
});

test('the page read again for another list (the address Show wrote, or a link) opens that Show and keeps the filters', async () => {
 const screen = await draw();
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 await screen.getByRole('dialog', { name: 'Filter conversations' }).getByRole('checkbox', { name: /Juno/ }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Stockist outreach list', 'Shelf photos']));
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 // An archive or a restore refreshes the server's page; the page now reads ?tab=archived.
 address.search = 'tab=archived';
 await screen.rerender(tree('p-nour', 'first', 'archived'));
 await vi.waitFor(() => expect(listPage).toHaveBeenLastCalledWith(company, 'archived', expect.objectContaining({ agents: ['a-juno'] }), null));
 address.search = '';
 await expect.element(screen.getByRole('button', { name: 'Remove the filter Juno' })).toBeVisible();
});

test('a page drawn before a Conversation\'s session was read is read again, and what the later read holds shows (#1636)', async () => {
 // The server drew the page before the stockist Conversation's session was read: it is missing, and the page says the
 // list is still being read. The next read has it.
 const before = pageOf({});
 const first = { ...before, settling: true, items: before.items.filter(item => item.id !== 'cv-stock') };
 listPage.mockImplementation(async () => pageOf({}));
 const screen = await render(<><div className="gw"><main className="board-view board-view--page all-convos"><AllConversations slug="saltmarsh" company={company} person="p-nour" tab="current" first={first} conversationListPage={listPage}/></main></div></>);
 expect(titles()).toEqual(['Launch-week emails', 'Shelf photos', 'The brewing reel']);
 await vi.waitFor(() => expect(titles()).toEqual(['Launch-week emails', 'Stockist outreach list', 'Shelf photos', 'The brewing reel']), { timeout: 5000 });
 expect(listPage).toHaveBeenCalledWith(company, 'current', expect.objectContaining({ sort: 'updated' }), null);
});

test('a list extended with Show more keeps its rows when it is read again (#1601)', async () => {
 // The server's first page holds two rows and its rows are being read again; every read of the first page holds two rows too.
 const firstTwo = (): ConversationPage => { const whole = pageOf({}); return { ...whole, items: whole.items.slice(0, 2), next: { id: 'cv-stock', at: list[1].at, created: list[1].created, tokens: list[1].tokens, archived: false }, settling: true }; };
 // Read again, the emails Conversation is found waiting on Nour.
 const readAgain = (): ConversationPage => { const page = firstTwo(); return { ...page, items: page.items.map(item => item.id === 'cv-emails' ? { ...item, status: 'waiting' as const } : item) }; };
 // The second page, read again, finds the brewing reel waiting too.
 let laterReads = 0;
 const later = (): ConversationPage => { const rest = pageOf({}).items.slice(2); return { ...pageOf({}), next: null, settling: true, items: laterReads++ ? rest.map(item => item.id === 'cv-reel' ? { ...item, status: 'waiting' as const } : item) : rest }; };
 listPage.mockImplementation(async (_company, _tab, _asked, after) => after ? later() : readAgain());
 const screen = await render(<><div className="gw"><main className="board-view board-view--page all-convos"><AllConversations slug="saltmarsh" company={company} person="p-nour" tab="current" first={firstTwo()} conversationListPage={listPage}/></main></div></>);
 await screen.getByRole('button', { name: 'Show more' }).click();
 await vi.waitFor(() => expect(titles()).toHaveLength(4));
 // The list is read again a moment later as far as it reached: every row, the ones Show more brought too, takes its status.
 await vi.waitFor(() => expect(screen.getByText('Waiting on you', { exact: true }).all()).toHaveLength(3), { timeout: 5000 });
 expect(titles()).toEqual(['Launch-week emails', 'Stockist outreach list', 'Shelf photos', 'The brewing reel']);
});

test('each server page taken in while filters are on asks again, so the newest read lands (#1601)', async () => {
 const screen = await draw();
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 await screen.getByRole('dialog', { name: 'Filter conversations' }).getByRole('checkbox', { name: /Juno/ }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Stockist outreach list', 'Shelf photos']));
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 // Two archives elsewhere refresh the server's page twice while the first read of it is still out.
 let answer: (page: ConversationPage) => void = () => {};
 const answers: ((page: ConversationPage) => void)[] = [];
 listPage.mockImplementation(() => new Promise<ConversationPage>(done => { answers.push(done); answer = done; }));
 await screen.rerender(tree('p-nour', 'first'));
 await vi.waitFor(() => expect(answers).toHaveLength(1));
 await screen.rerender(tree('p-nour', 'first'));
 await vi.waitFor(() => expect(answers).toHaveLength(2));
 const { items, ...view } = pageOf({ agents: ['a-juno'] });
 answer({ ...view, items: items.filter(item => item.id === 'cv-shelf') });
 await vi.waitFor(() => expect(titles()).toEqual(['Shelf photos']));
});

// A server two rows to a page over `rows`. Its rows count as read until Show more reads a later page: that read is
// answered from `rows` as they were, then `change` happens and the statuses are being read again, so the list's next read
// is the one that finds the change, however slow the read.
const twoAPage = (rows: typeof list, change: (rows: typeof list) => void): ListPageReader => {
 let settling = false, pending: ((rows: typeof list) => void) | null = change;
 return async (_company, tab, asked, after) => {
  const { items, ...view } = conversationViewPage(rows, { ...asked, show: tab }, after, 2);
  if (after && pending) { pending(rows); pending = null; settling = true; }
  const counts = { current: rows.filter(each => !each.archived).length, archived: rows.filter(each => each.archived).length };
  return { ...view, counts, settling, items: items.map(({ agent, agentName, ownerId, ownerName, ...item }) => ({ ...item, owner: { id: ownerId ?? 'p-nour', name: ownerName ?? 'Nour', photo: null }, face: { id: agent, name: agentName } })) };
 };
};
const extendedUnder = async (change: (rows: typeof list) => void) => {
 listPage.mockImplementation(twoAPage(list.map(row => ({ ...row })), change));
 const screen = await draw();
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 const panel = screen.getByRole('dialog', { name: 'Filter conversations' });
 await panel.getByRole('checkbox', { name: /Running/ }).click();
 await panel.getByRole('checkbox', { name: /Idle/ }).click();
 await vi.waitFor(() => expect(titles()).toEqual(['Launch-week emails', 'Shelf photos']));
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 await screen.getByRole('button', { name: 'Show more' }).click();
 return screen;
};

test('a list extended with Show more, read again, drops a row that left its status filter (#1612)', async () => {
 // Meanwhile the emails Run stops for Nour: it no longer matches Running or Idle.
 await extendedUnder(rows => { rows[0].status = 'waiting'; });
 await vi.waitFor(() => expect(titles()).toEqual(['Shelf photos', 'The brewing reel']), { timeout: 5000 });
});

test('a list extended with Show more, read again after a Conversation sorts ahead, keeps the row it moved down (#1612)', async () => {
 const screen = await extendedUnder(rows => { rows.unshift(chat('cv-new', 'Ramadan teaser', mira, 1, 1, 300, 'running')); });
 // Read again page by page as far as the list reached, whole pages: the row moved to fourth is still shown, once.
 await vi.waitFor(() => expect(titles()).toEqual(['Ramadan teaser', 'Launch-week emails', 'Shelf photos', 'The brewing reel']), { timeout: 5000 });
 await expect.element(screen.getByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
});

// A list of 24 Conversations, eight to a page, in a page as tall as a phone's.
const long = Array.from({ length: 24 }, (_, n) => chat(`cv-long-${n}`, `Chat ${n}`, mira, n + 1, 60, null, 'idle'));
const eightAPage = (rows: typeof list, asked: { show?: string, reach?: number }, after: Parameters<ListPageReader>[3]): ConversationPage => {
 const { next } = conversationViewPage(rows, asked, after, after ? 8 : Math.max(8, asked.reach ?? 0));
 const page = pageOfRows(rows, asked), from = after ? rows.findIndex(row => row.id === after.id) + 1 : 0;
 return { ...page, items: page.items.slice(from, next ? rows.findIndex(row => row.id === next.id) + 1 : undefined), next };
};
const longTree = (rows: typeof list, key = 'first') => <div className="gw" style={{ height: 400 }}><main className="board-view board-view--page all-convos" style={{ height: 400 }}><AllConversations key={key} slug="saltmarsh" company={company} person="p-nour" tab="current" first={eightAPage(rows, {}, null)} conversationListPage={listPage}/></main></div>;
const readAll = async (screen: Awaited<ReturnType<typeof render>>) => {
 for (const shown of [16, 24]) { await screen.getByRole('button', { name: 'Show more' }).click(); await vi.waitFor(() => expect(titles()).toHaveLength(shown)); }
};

test('the server\'s page read again (an archive refreshes it) leaves a list as far as Show more took it, and the reader where they were', async () => {
 let rows = long;
 listPage.mockImplementation(async (_company, tab, asked, after) => eightAPage(rows, { ...asked, show: tab }, after));
 const screen = await render(longTree(rows));
 await readAll(screen);
 const box = document.querySelector('.cvp')!; box.scrollTop = 700; const top = box.scrollTop;
 expect(top).toBeGreaterThan(500);
 rows = long.filter(row => row.id !== 'cv-long-20'); listPage.mockClear();
 await screen.rerender(longTree(rows));
 await vi.waitFor(() => expect(titles()).toEqual(rows.map(row => row.title)));
 expect(listPage).toHaveBeenCalledTimes(1);
 expect(box.scrollTop).toBe(top);
});

/** A scroll is told at the next frame. */
const told = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
test('Back to the list finds it as it was left, whatever one left it by; opened any other way it begins at its start', async () => {
 listPage.mockImplementation(async (_company, tab, asked, after) => eightAPage(long, { ...asked, show: tab }, after));
 const entry = window.history.state, address = location.href;
 try {
  const first = await render(longTree(long));
  await readAll(first);
  document.querySelector('.cvp')!.scrollTop = 700; await told(); const top = document.querySelector('.cvp')!.scrollTop;
  // Gone with nothing in it pressed, as by a tab, the side panel or a key.
  const left = window.history.state;
  await first.unmount();
  const back = await render(longTree(long, 'back'));
  expect(titles()).toHaveLength(24);
  expect(document.querySelector('.cvp')!.scrollTop).toBe(top);
  await vi.waitFor(() => expect(listPage).toHaveBeenLastCalledWith(company, 'current', expect.objectContaining({ reach: 24 }), null));
  await back.unmount();
  window.history.replaceState(entry, '');
  const again = await render(longTree(long, 'again'));
  expect(titles()).toHaveLength(8);
  expect(left).not.toEqual(entry);
  // Two lists on two entries: Back to the first finds the first, not the one seen since.
  await again.unmount(); window.history.replaceState(left, '');
  const firstAgain = await render(longTree(long, 'first again'));
  expect(titles()).toHaveLength(24);
  // An entry whose address names another list opens that one.
  await firstAgain.unmount(); window.history.replaceState(left, '', '?tab=archived');
  await render(longTree(long, 'archived'));
  expect(titles()).toHaveLength(8);
 } finally { window.history.replaceState(entry, '', address); }
});

test('Back to the list keeps the words searched for', async () => {
 const entry = window.history.state;
 try {
  const first = await draw();
  await first.getByRole('searchbox', { name: 'Search conversations' }).fill('launch'); await expect.poll(titles).toEqual(['Launch-week emails']);
  await first.unmount(); await draw();
  expect(titles()).toEqual(['Launch-week emails']); await expect.element(page.getByRole('searchbox', { name: 'Search conversations' })).toHaveValue('launch');
 } finally { window.history.replaceState(entry, ''); }
});

test('a long name keeps every count in the Filter panel, and its foot stays in sight under any number of choices', async () => {
 const many = Array.from({ length: 40 }, (_, n) => chat(`cv-${n}`, `Chat ${n}`, [`a-${n}`, n === 7 ? 'Senior International Marketing Performance and Partnerships Planner' : `Agent ${n}`], n + 1, 60, null, 'idle'));
 listPage.mockImplementation(async (_company, tab, asked) => pageOfRows(many, { me: 'p-nour', ...asked, show: tab }));
 const screen = await draw();
 await screen.getByRole('button', { name: 'Filter conversations' }).click();
 const panel = screen.getByRole('dialog', { name: 'Filter conversations' });
 await panel.getByRole('checkbox', { name: /Idle/ }).click();
 await expect.element(panel.getByText('40 of 40 shown')).toBeVisible();
 const box = panel.element().getBoundingClientRect();
 const counts = [...panel.element().querySelectorAll('.fopt__n')].map(count => count.getBoundingClientRect().right);
 expect(counts.length).toBe(43);
 expect(Math.max(...counts), 'the counts are inside the panel').toBeLessThanOrEqual(box.right);
 expect(panel.element().scrollWidth).toBeLessThanOrEqual(panel.element().clientWidth);
 for (const top of [0, panel.element().scrollHeight]) {
  panel.element().scrollTop = top;
  const foot = panel.element().querySelector('.lpop__foot')!.getBoundingClientRect();
  expect(foot.bottom, 'the foot is at the panel\'s own').toBeLessThanOrEqual(box.bottom);
  expect(foot.bottom).toBeGreaterThan(box.bottom - 8);
 }
 // The last choice, reached by the End key, is above the foot.
 await userEvent.keyboard('{End}');
 const last = document.activeElement!;
 expect(last).toBe([...panel.element().querySelectorAll('.fopt')].at(-1));
 await vi.waitFor(() => expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(panel.element().querySelector('.lpop__foot')!.getBoundingClientRect().top + 1));
});
