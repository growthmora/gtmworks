import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { ConversationFilesPart } from '@/app/agent-details-parts';
import { LanguageProvider } from '@/lib/i18n-client';
import '@/app/shell.css';

vi.mock('@/lib/link', () => ({ default: (props: { children?: unknown }) => <a {...props as object}/> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/chat', useSearchParams: () => new URLSearchParams() }));

// #1331, design-reference: filesTabHTML's rows. Opened from a Conversation, the Files tab reads that Conversation's files
// from GET /c/<slug>/files/conversation/<id> once it is shown, and draws each as the Files section's row: its name, its
// kind, its size where it has one and the day it was sent. Each opens by the thread's own file route; one that cannot be
// read now, or that is gone, says so by its name and is no link.
type File = { key: string, name: string, author: 'person' | 'agent', image: boolean, size: number | null, at: string, state: 'found' | 'notNow' | 'gone' };
const conversation = '30000000-0000-0000-0000-000000000001';
const at = new Date().toISOString();
const answer = (files: File[] | null, status = 200) => {
 const asked: string[] = [];
 vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
  asked.push(String(input));
  return files ? new Response(JSON.stringify({ files }), { status, headers: { 'Content-Type': 'application/json' } }) : new Response('Could not be read now', { status: 503 });
 }));
 return asked;
};
afterEach(() => { vi.unstubAllGlobals(); });
const drawn = (language: 'en' | 'ar' = 'en') => render(<LanguageProvider language={language}>
 <div className="gw" dir={language === 'ar' ? 'rtl' : 'ltr'}><div className="details is-open">
  <ConversationFilesPart slug="rs-learning" conversation={conversation} agentName="Lead"/>
 </div></div>
</LanguageProvider>);

test('the Conversation\'s files are listed newest first, each opening by the thread\'s own route', async () => {
 const asked = answer([
  { key: 'f2-0', name: 'report.pdf', author: 'agent', image: false, size: 2048, at, state: 'found' },
  { key: 'f2-1', name: 'cover.png', author: 'agent', image: true, size: 68, at, state: 'found' },
  { key: 'i1-0', name: 'image-1', author: 'person', image: true, size: null, at, state: 'found' },
 ]);
 const screen = await drawn();
 const section = screen.getByRole('region', { name: 'Files 3' });
 await expect.element(section).toBeVisible();
 expect(asked).toEqual([`/c/rs-learning/files/conversation/${conversation}`]);
 const rows = section.getByRole('listitem');
 await expect.element(rows.nth(0)).toHaveTextContent('report.pdfPDF · 2 KB · Today');
 await expect.element(rows.nth(1)).toHaveTextContent('cover.pngPNG · 68 B · Today');
 // A person's image has no size the session's page holds.
 await expect.element(rows.nth(2)).toHaveTextContent('image-1Image · Today');
 const pdf = section.getByRole('link', { name: 'Open report.pdf' });
 await expect.element(pdf).toHaveAttribute('href', `/c/rs-learning/files/conversation/${conversation}/f2-0`);
 await expect.element(pdf).toHaveAttribute('download', 'report.pdf');
 // A picture opens in its own tab, as its thumbnail in the thread does.
 const image = section.getByRole('link', { name: 'Open image-1' });
 await expect.element(image).toHaveAttribute('href', `/c/rs-learning/files/conversation/${conversation}/i1-0`);
 await expect.element(image).not.toHaveAttribute('download');
 await expect.element(image).toHaveAttribute('target', '_blank');
});

test('a file that cannot be read now or that is gone says so by its name, and is no link', async () => {
 answer([
  { key: 'f3-0', name: 'plan.md', author: 'agent', image: false, size: null, at, state: 'notNow' },
  { key: 'f3-1', name: 'old.csv', author: 'agent', image: false, size: null, at, state: 'gone' },
 ]);
 const screen = await drawn();
 const section = screen.getByRole('region', { name: 'Files 2' });
 await expect.element(section.getByText('plan.md can’t be read now: the work sandbox is stopped.')).toBeVisible();
 await expect.element(section.getByText('old.csv is no longer in the agent’s folder.')).toBeVisible();
 expect(section.getByRole('link').elements()).toHaveLength(0);
});

test('with no files the tab says what it lists', async () => {
 answer([]);
 const screen = await drawn();
 await expect.element(screen.getByRole('region', { name: 'Files 0' })).toBeVisible();
 await expect.element(screen.getByText('No files in this conversation yet. Files you or Lead send in it show up here.')).toBeVisible();
});

test('an Engine that cannot be read says so', async () => {
 answer(null);
 const screen = await drawn();
 await expect.element(screen.getByText('The files can’t be read right now. Try again in a minute.')).toBeVisible();
});

test('in Arabic a row reads in the catalogue\'s words', async () => {
 answer([{ key: 'i1-0', name: 'image-1', author: 'person', image: true, size: null, at, state: 'found' }]);
 const screen = await drawn('ar');
 await expect.element(screen.getByRole('region', { name: 'الملفات 1' })).toBeVisible();
 await expect.element(screen.getByRole('listitem')).toHaveTextContent('image-1صورة · النهارده');
});

test('in Arabic the empty line reads in the catalogue\'s words', async () => {
 answer([]);
 const empty = await drawn('ar');
 await expect.element(empty.getByText('مفيش ملفات في المحادثة دي لسه. الملفات اللي انت أو Lead بتبعتوها فيها بتظهر هنا.')).toBeVisible();
});
