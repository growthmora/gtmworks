import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #2501 drew a note under a Team chat's thread that sent a Member to their private chat for a question or a permission
// request, as one link. Since #2083 these are answered in the Team chat itself, so the note and its link are gone, in both
// languages, for a Member who may write and for a Viewer.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));

const record: ConversationRecord = { conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
const chat = (language: 'en' | 'ar', name: string, writer: boolean) => render(<LanguageProvider language={language}><TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name }} personName="Laila" record={record} writer={writer} writing={false} more={false} nextOffset={0}/></LanguageProvider>);

for (const language of ['en', 'ar'] as const) for (const writer of [true, false]) {
 test(`${language}, ${writer ? 'a Member who may write' : 'a Viewer'}: no line under the thread sends them to a private chat`, async () => {
  await chat(language, 'Mona', writer);
  // The chat is drawn (its Agent named), so an absence below is the note's, not an empty page's.
  await expect.poll(() => document.body.textContent).toContain('Mona');
  expect(document.querySelector('.note[data-outcome=team-chat]')).toBeNull();
  // The header's pen still opens the private chat (#2080); no note under the thread links there.
  expect(document.querySelector('.note a[href="/c/rs-learning/chat/ag-1"]')).toBeNull();
  expect(document.body.textContent).not.toMatch(/Open your private chat|افتح محادثتك الخاصة/);
 });
}
