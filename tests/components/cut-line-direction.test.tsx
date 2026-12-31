import { expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { ComponentProps } from 'react';
import AllConversations from '@/app/c/[slug]/conversations/all-conversations';
import { SidebarPerson } from '@/app/sidebar-foot';
import { conversationViewPage } from '@/lib/conversation-filter.mjs';
import { PageFrame } from '@/app/frame';
import { named } from '@/lib/bidi';
import type { ConversationPage } from '@/lib/all-conversations';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/board.css';
import '@/app/all-conversations.css';
import '@/app/agents-place.css';

vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/saltmarsh/conversations', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), deleteConversation: vi.fn(), markConversations: vi.fn() }));

// #4098: a line of a person's words too long for its place loses its end, never its start, in Arabic as in English. An
// Arabic title inside a left-to-right line was cut from the right, so it opened in the middle of a sentence.
const arabic = 'خطة محتوى لشهر رمضان مع مواعيد النشر وأسماء المسؤولين عن كل حاجة في الحملة من أولها لآخرها ومراجعة كل إعلان قبل ما ينزل بيوم';
const english = 'Plan the content for January with its publishing dates and the names of everyone who answers for each part of the campaign from its start to its end';
// Where a word of the line stands: whether it is wholly inside the box that cuts it.
const inSight = (line: Element, word: string) => {
 const text = document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode() as Text, range = document.createRange(), from = text.data.indexOf(word);
 range.setStart(text, from); range.setEnd(text, from + word.length);
 const at = range.getBoundingClientRect(), box = line.getBoundingClientRect();
 return at.left >= box.left - 1 && at.right <= box.right + 1;
};
const keepsItsStart = (line: Element, words: string) => { const each = words.split(' '); return { first: inSight(line, each[0]), last: inSight(line, each.at(-1)!) }; };

const drawn = async (title: string, line: string, name = 'Nour') => {
 const at = new Date().toISOString();
 const { items, ...view } = conversationViewPage([{ id: 'cv-1', title, line, at, created: at, tokens: null, status: 'idle', archived: false, agent: 'a-mira', agentName: 'Mira', ownerId: 'p-nour', ownerName: 'Nour', ownerPhoto: null }], { me: 'p-nour' }, null, 50);
 const first: ConversationPage = { ...view, counts: { current: 1, archived: 0 }, items: items.map(({ agent, agentName, ownerId, ownerName, ownerPhoto, ...item }) => ({ ...item, owner: { id: ownerId ?? 'p-nour', name: ownerName ?? 'Nour', photo: ownerPhoto ?? null }, face: { id: agent, name: agentName } })) };
 await render(<div dir="ltr"><div className="gw"><main className="board-view board-view--page all-convos"><AllConversations slug="saltmarsh" company="10000000-0000-0000-0000-000000000001" person="p-nour" tab="current" first={first} conversationListPage={async () => first}/></main>
  <div style={{ width: 220 }}><SidebarPerson slug="saltmarsh" person="p-nour" name={name} role="Manager"/></div></div></div>);
};

test.each([['Arabic', arabic], ['English', english]])('a long title, newest message or name in %s keeps its first word and loses its last', async (_, words) => {
 // Narrow enough for every line to be too long in the app's own fonts: at 1000 the newest message fitted once the Arabic one
 // had loaded, and was cut only in the font the browser draws until then (#4182).
 await page.viewport(800, 800);
 await drawn(words, `${words} .`, words);
 await document.fonts.ready;
 // The list draws again as it settles, so each line is read until it stands as it stays.
 for (const line of ['.cv-t', '.cv-d', '.me__name']) await vi.waitFor(() => expect([line, keepsItsStart(document.querySelector(line)!, words)]).toEqual([line, { first: true, last: false }]));
});

// #4461: many Conversations are titled by their first message's opening words, which are the row's second line too.
test.each([
 ['whole', 'Weekly numbers', 'Weekly numbers'], ['cut short', 'Landing page copy for the summer course', 'Landing page copy for the...'],
])('a row whose second line only says its title again, %s, draws the title alone', async (_, title, line) => {
 await drawn(title, line);
 await expect.poll(() => document.querySelector('.cv-t')?.textContent).toBe(title);
 expect(document.querySelector('.cv-d')).toBeNull();
});

test('a row whose first message says more than its title keeps its second line', async () => {
 await drawn('Autumn launch plan', 'Autumn launch plan: what do we post this week?');
 await expect.poll(() => document.querySelector('.cv-d')?.textContent).toBe('Autumn launch plan: what do we post this week?');
});

// The Agents list's head holds Import and Ask, which names the main Agent: a long name is cut at its own end, never past
// the page's edge, and Import keeps its words.
test.for([390, 1440])('Ask with a long Agent name stays on the page at %i px and keeps the name\'s first word', async width => {
 await page.viewport(width, 800);
 const lead = `${arabic} ${arabic} ختام`;
 await render(<div className="gw"><PageFrame title="Agents" holds={{ agents: 'list' }} actions={<><button type="button" className="ag-head-btn"><span className="ag-head-btn__t">Import an Agent</span></button><a className="ag-head-btn" href="#ask" aria-label="Ask"><span className="ag-head-btn__t">{named(() => '\u00000\u0000 help', 'ask', lead)}</span></a></>}><main/></PageFrame></div>);
 const ask = document.querySelector('a.ag-head-btn')!, imports = document.querySelector('button.ag-head-btn')!, words = imports.firstElementChild!;
 expect(ask.getBoundingClientRect().right).toBeLessThanOrEqual(width);
 expect(imports.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
 expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth);
 await document.fonts.ready;
 await vi.waitFor(() => expect(keepsItsStart(ask.querySelector('bdi')!, lead)).toEqual({ first: true, last: false }));
});
