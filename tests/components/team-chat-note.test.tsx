import { expect, test, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render } from 'vitest-browser-react';
import TeamChat from '@/app/c/[slug]/team/[agent]/team-chat';
import { LanguageProvider } from '@/lib/i18n-client';
import type { ConversationRecord } from '@/lib/conversation-frame';
import '@/app/tokens.css';
import '@/app/shell.css';
import '@/app/globals.css';

// #2501: the note under a Team chat's thread says "Open your private chat" once, as its one link, with the Agent's name
// in it, not once in the sentence and again as the link.
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/c/rs-learning/team/ag-1', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props}/> }));
vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));

const record: ConversationRecord = { conversation: { id: 'cv-1', agent_id: null, agent_name: 'Mona', face: 'c-2' }, messages: [], usage: { input: 0, output: 0 }, pending: false, failed: false, working: null, canStop: false };
const chat = (language: 'en' | 'ar', name: string) => render(<LanguageProvider language={language}><TeamChat slug="rs-learning" company="co-1" agent={{ id: 'ag-1', name }} personName="Laila" record={record} writer={false} writing={false} more={false} nextOffset={0}/></LanguageProvider>);
const count = (text: string, part: string) => text.split(part).length - 1;

test('the Team chat note says "Open your private chat" once, as one link that holds the Agent\'s name in its own direction', async () => {
 await chat('en', 'المحتوى');
 const note = document.querySelector<HTMLElement>('.note[data-outcome=team-chat]')!;
 expect(count(note.textContent!, 'Open your private chat')).toBe(1);
 expect(note.textContent).toContain('cannot be answered here yet.');
 const links = note.querySelectorAll('a');
 expect(links).toHaveLength(1);
 expect(links[0].getAttribute('href')).toBe('/c/rs-learning/chat/ag-1');
 expect(links[0].textContent).toBe('Open your private chat with المحتوى');
 expect(links[0].querySelector('bdi')!.textContent).toBe('المحتوى');
});

test('the note speaks Egyptian Arabic and says «افتح محادثتك الخاصة» once', async () => {
 await chat('ar', 'Mona');
 const note = document.querySelector<HTMLElement>('.note[data-outcome=team-chat]')!;
 expect(count(note.textContent!, 'افتح محادثتك الخاصة')).toBe(1);
 const links = note.querySelectorAll('a');
 expect(links).toHaveLength(1);
 expect(links[0].getAttribute('href')).toBe('/c/rs-learning/chat/ag-1');
 expect(links[0].textContent).toBe('افتح محادثتك الخاصة مع Mona');
 expect(links[0].querySelector('bdi')!.textContent).toBe('Mona');
});
