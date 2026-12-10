import { afterEach, expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { ConversationTurns } from '@/app/conversation-thread';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';

// #2064, placed by #2476: a Conversation says the Company knowledge its Agent is given as one line, the pages that hold text
// in the pages' order and the interface's language. It is a detail of the newest reply, the first row of its steps fold,
// never drawn under the thread. It is current Company knowledge, read as its own Engine-backed part after the page, never
// a claim about what a finished reply used.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/conversations/cv-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
afterEach(() => { answered = 0; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const at = '2026-06-10T10:14:00Z';
const record: ConversationRecord = {
 conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-1' },
 messages: [
  { id: 1, author: 'person', author_name: 'Omar', body: 'Write a post about the workshop', created_at: at },
  { id: 2, author: 'agent', author_name: 'Mona', body: 'Here is the post.', created_at: at,
  steps: { list: [{ tool: 'web_search', preview: 'workshop', state: 'done' }, { tool: 'read_file', preview: 'notes', state: 'done' }], seconds: 3 } },
 ],
 usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false,
};
// The knowledge read has answered once its stub did, and the page has had a moment to draw what it said.
let answered = 0;
const settled = async (reads: number) => { await expect.poll(() => answered).toBe(reads); await new Promise(done => setTimeout(done, 50)); };
const drawn = (language: 'en' | 'ar', pages: string[] | 'refused', shown: ConversationRecord = record) => {
 vi.stubGlobal('fetch', async (url: string) => url.includes('/api/settings-parts')
  ? (answered++, pages === 'refused' ? new Response(null, { status: 403 }) : Response.json({ data: { state: 'found', pages }, readAt: Date.now() }))
  : new Promise<Response>(() => {}));
 return render(<LanguageProvider language={language}><div className="gw"><div className="chat">
  <ConversationTurns slug="rs-learning" company="co-1" record={shown} writer asked={() => {}} live={{ view: null, reply: '', working: false }}/></div></div></LanguageProvider>);
};

const opening = async (screen: Awaited<ReturnType<typeof drawn>>) => { await page.elementLocator(screen.container.querySelector('.steps__toggle')!).click(); };

test('the Agent\'s current Company knowledge is the first row of the newest reply\'s opened steps, in English and Arabic', async () => {
 const en = await drawn('en', ['products', 'voice']);
 const line = en.getByText('Mona reads the Company knowledge: Brand voice and Products and prices');
 await expect.element(en.getByText('Here is the post.')).toBeVisible();
 await expect.element(line).not.toBeVisible();
 expect(en.getByRole('button', { name: /Used 2 tools/ }).element().textContent, 'the line is no tool: the count is unchanged').toContain('Used 2 tools');
 await opening(en);
 await expect.element(line).toBeVisible();
 expect(line.element().closest('li')?.parentElement, 'the first row of the fold').toBe(en.container.querySelector('.steps__list'));
 expect(line.element().closest('li')?.previousElementSibling).toBeNull();
 expect(en.container.querySelector('.turns + .bnote, .chat > .bnote'), 'nothing under the thread').toBeNull();
 await en.unmount();
 const ar = await drawn('ar', ['products', 'voice']);
 await expect.element(ar.getByText('Mona بيقرا معرفة الشركة: صوت البراند والمنتجات والأسعار')).not.toBeVisible();
 await opening(ar);
 await expect.element(ar.getByText('Mona بيقرا معرفة الشركة: صوت البراند والمنتجات والأسعار')).toBeVisible();
 await ar.unmount();
});

test('a reply with no steps fold, or an older reply, carries no knowledge line', async () => {
 const bare = await drawn('en', ['voice'], { ...record, messages: [record.messages[0], { ...record.messages[1], steps: undefined }] });
 await expect.element(bare.getByText('Here is the post.')).toBeVisible();
 await settled(1);
 expect(bare.getByText(/Company knowledge/).elements()).toHaveLength(0);
 await bare.unmount();
 const later: ConversationRecord = { ...record, messages: [...record.messages,
  { id: 3, author: 'person', author_name: 'Omar', body: 'Shorter please', created_at: at },
  { id: 4, author: 'agent', author_name: 'Mona', body: 'Shorter post.', created_at: at, steps: { list: [{ tool: 'read_file', preview: 'notes', state: 'done' }], seconds: 1 } }] };
 const two = await drawn('en', ['voice'], later);
 await expect.element(two.getByText('Shorter post.')).toBeVisible();
 await settled(2);
 expect(two.getByText(/Company knowledge/).elements(), 'only the newest reply\'s fold').toHaveLength(1);
 expect(two.getByText(/Company knowledge/).element().closest('[data-reply]')?.getAttribute('data-reply')).toBe('4');
});

test('a Company with no page that holds text, or a refused read, shows no line', async () => {
 const empty = await drawn('en', []);
 await expect.element(empty.getByText('Here is the post.')).toBeVisible();
 expect(empty.getByText(/Company knowledge/).elements()).toHaveLength(0);
 await empty.unmount();
 const refused = await drawn('en', 'refused');
 await expect.element(refused.getByText('Here is the post.')).toBeVisible();
 expect(refused.getByText(/Company knowledge/).elements()).toHaveLength(0);
});
