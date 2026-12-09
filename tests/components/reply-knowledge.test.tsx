import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import ConversationView, { EngineLoaded } from '@/app/c/[slug]/conversations/[id]/conversation';
import { ConversationTurns } from '@/app/conversation-thread';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';

// #2064: a reply says the Company knowledge it was given, as one quiet line under its words: the pages that hold text,
// in the pages' order and the interface's language. The Engine reports no use of an auto-loaded Skill, so the line names
// the knowledge the reply's Run was given.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.mock('@/app/conversation-archive-actions', () => ({ archiveConversations: vi.fn(), markConversations: vi.fn(async () => ({ state: 'refused' })) }));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const at = '2026-06-10T10:14:00Z';
const record: ConversationRecord = {
 conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-1' },
 messages: [
  { id: 1, author: 'person', author_name: 'Omar', body: 'Write a post about the workshop', created_at: at },
  { id: 2, author: 'agent', author_name: 'Mona', body: 'Here is the post.', created_at: at },
 ],
 usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
};
const drawn = (language: 'en' | 'ar', knowledge?: string[]) => render(<LanguageProvider language={language}><div className="gw"><div className="chat">
 <ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} knowledge={knowledge} live={{ view: null, reply: '', working: false }}/></div></div></LanguageProvider>);

test('a reply names the Company knowledge pages it was given, in their order, in English and Arabic', async () => {
 const en = await drawn('en', ['products', 'voice']);
 await expect.element(en.getByText('Company knowledge · Brand voice and Products and prices')).toBeVisible();
 expect(en.getByText(/Write a post about the workshop/).element().closest('li')?.textContent, 'not under the person\'s message').not.toContain('Company knowledge');
 const ar = await drawn('ar', ['products', 'voice']);
 await expect.element(ar.getByText('معرفة الشركة · صوت البراند والمنتجات والأسعار')).toBeVisible();
});

test('a Company with no page that holds text, or a knowledge the read did not give, shows no line', async () => {
 const empty = await drawn('en', []);
 expect(empty.getByText(/Company knowledge/).elements()).toHaveLength(0);
 const none = await drawn('en');
 expect(none.getByText(/Company knowledge/).elements()).toHaveLength(0);
});

// The page's own read (#875) carries the pages to the transcript, and a later read that gives none clears the line, rather
// than the browser keeping the pages it last saw (#2064).
test('the messages read carries the knowledge to the reply, and a read without it clears the line', async () => {
 let knowledge: string[] = ['products'];
 const page = () => Response.json({ state: 'found', messages: record.messages, nextOffset: record.messages.length, hasMore: false, ...(knowledge.length ? { knowledge } : {}) });
 vi.stubGlobal('fetch', async (url: string) => url.includes('&intent=read') ? page() : url.includes('&intent=usage') || url.includes('&intent=branches') ? Response.json({}) : new Promise<Response>(() => {}));
 const id = crypto.randomUUID();
 const frame: ConversationRecord = { ...record, conversation: { ...record.conversation, id }, messages: [] };
 const view = await render(<LanguageProvider language="en"><ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={frame.conversation} title="" writer><EngineLoaded initial={frame} team={false}/></ConversationView></LanguageProvider>);
 await expect.element(view.getByText('Company knowledge · Products and prices')).toBeVisible();
 view.unmount();
 knowledge = [];
 const second = { ...frame.conversation, id: crypto.randomUUID() };
 const cleared = await render(<LanguageProvider language="en"><ConversationView slug="rs-learning" agent={null} details={null} company="co-1" conversation={second} title="" writer><EngineLoaded initial={{ ...frame, conversation: second }} team={false}/></ConversationView></LanguageProvider>);
 await expect.element(cleared.getByText('Here is the post.')).toBeVisible();
 expect(cleared.getByText(/Company knowledge/).elements()).toHaveLength(0);
});
