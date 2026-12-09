import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';

// #2064: a Conversation says the Company knowledge its Agent is given as one quiet line after its turns, the pages that
// hold text in the pages' order and the interface's language. It is current Company knowledge, read as its own
// Engine-backed part after the page, never a claim about what a finished reply used.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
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
const drawn = (language: 'en' | 'ar', pages: string[] | 'refused') => {
 vi.stubGlobal('fetch', async (url: string) => url.includes('/api/settings-parts')
  ? pages === 'refused' ? new Response(null, { status: 403 }) : Response.json({ data: { state: 'found', pages }, readAt: Date.now() })
  : new Promise<Response>(() => {}));
 return render(<LanguageProvider language={language}><div className="gw"><div className="chat">
  <ConversationTurns slug="rs-learning" company="co-1" record={record} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></div></LanguageProvider>);
};

test('the Agent\'s current Company knowledge is one line after the thread, in English and Arabic', async () => {
 const en = await drawn('en', ['products', 'voice']);
 const line = en.getByText('Mona reads the Company knowledge: Brand voice and Products and prices');
 await expect.element(line).toBeVisible();
 expect(line.element().closest('li'), 'never under a reply, as current knowledge is not that reply\'s').toBeNull();
 expect(line.element().closest('.turns')).toBeNull();
 const ar = await drawn('ar', ['products', 'voice']);
 await expect.element(ar.getByText('Mona بيقرا معرفة الشركة: صوت البراند والمنتجات والأسعار')).toBeVisible();
});

test('a Company with no page that holds text, or a refused read, shows no line', async () => {
 const empty = await drawn('en', []);
 await expect.element(empty.getByText('Here is the post.')).toBeVisible();
 expect(empty.getByText(/Company knowledge/).elements()).toHaveLength(0);
 empty.unmount();
 const refused = await drawn('en', 'refused');
 await expect.element(refused.getByText('Here is the post.')).toBeVisible();
 expect(refused.getByText(/Company knowledge/).elements()).toHaveLength(0);
});
